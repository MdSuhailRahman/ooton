"""Generate a grounded lesson with the original local Qwen and its LoRA weights."""
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from qwen_reply import MODEL, literal


class LocalTutorTokenizer:
    """Use the checkpoint's tokenizer and original chat template directly on the CPU path."""
    def __init__(self, base):
        from jinja2.sandbox import ImmutableSandboxedEnvironment
        from tokenizers import Tokenizer
        self.codec = Tokenizer.from_file(str(base / "tokenizer.json"))
        config = json.loads((base / "tokenizer_config.json").read_text())
        self.template = ImmutableSandboxedEnvironment(trim_blocks=True, lstrip_blocks=True).from_string(config["chat_template"])
        self.eos_token_id = self.codec.token_to_id(config["eos_token"])

    def apply_chat_template(self, messages, *, tokenize, add_generation_prompt):
        rendered = self.template.render(messages=messages, add_generation_prompt=add_generation_prompt)
        return self.encode(rendered) if tokenize else rendered

    def encode(self, text, add_special_tokens=False):
        return self.codec.encode(text, add_special_tokens=add_special_tokens).ids

    def decode(self, ids, skip_special_tokens=False):
        return self.codec.decode(ids, skip_special_tokens=skip_special_tokens)


def local_model(root):
    hub = root / "model-cache" / "hub" / ("models--" + MODEL.replace("/", "--"))
    revision = (hub / "refs/main").read_text().strip()
    if not re.fullmatch(r"[0-9a-fA-F]{40}", revision):
        raise ValueError("Invalid local revision")
    base = hub / "snapshots" / revision
    try:
        import mlx.core as mx
    except ImportError as exc:
        if "No Metal device" not in str(exc):
            raise
        from qwen_cpu import QwenCPU
        model = QwenCPU(base, root / "adapters")
        return LocalTutorTokenizer(base), model.next, "CPU"
    from mlx_lm import load
    from mlx_lm.models.cache import make_prompt_cache
    model, tokenizer = load(str(base), adapter_path=str(root / "adapters"), tokenizer_config={"trust_remote_code": False})
    cache = make_prompt_cache(model)
    def advance(ids, allowed=None):
        logits = model(mx.array([ids]), cache=cache)[0, -1]
        if allowed == []:
            mx.eval([item.state for item in cache])
            return 0
        if allowed:
            return allowed[int(mx.argmax(logits[mx.array(allowed)]).item())]
        return int(mx.argmax(logits).item())
    return tokenizer, advance, "MLX"


class StructuredPen:
    """Force valid field boundaries and grounded choices. Qwen scores choices and writes prose."""
    def __init__(self, tokenizer, advance, messages):
        self.tokenizer = tokenizer
        self.advance = advance
        prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        self.pending = self.encode(prompt)
        self.ends = {151643, 151645, tokenizer.eos_token_id}

    def encode(self, text):
        return self.tokenizer.encode(text, add_special_tokens=False)

    def write(self, text):
        self.pending.extend(self.encode(text))

    def predict(self, choices=None):
        while len(self.pending) > 160:
            self.advance(self.pending[:160], [])
            del self.pending[:160]
        word = self.advance(self.pending, choices)
        self.pending = []
        return word

    def choice(self, options):
        if len(options) == 1:
            self.write(options[0])
            return options[0]
        # Include the closing quote so options with a shared prefix remain unambiguous.
        paths = {key: self.encode(key + '"') for key in options}
        depth = 0
        while True:
            allowed = list(dict.fromkeys(ids[depth] for ids in paths.values()))
            word = self.predict(allowed) if len(allowed) > 1 else allowed[0]
            paths = {key: ids for key, ids in paths.items() if ids[depth] == word}
            if len(paths) == 1:
                key, ids = next(iter(paths.items()))
                # The remaining tokens include the closing quote. The caller adds it.
                key_tokens = self.encode(key)
                if key_tokens[:depth] == ids[:depth]:
                    self.pending.extend(key_tokens[depth:])
                else:
                    self.pending.extend(ids[depth:-1])
                return key
            self.pending.append(word)
            depth += 1

    def phrase(self, limit, sentence=False):
        generated = []
        for _ in range(limit):
            word = self.predict()
            if word in self.ends:
                break
            piece = self.tokenizer.decode([word])
            if any(c in piece for c in ('"', '\n', '}')):
                tail = re.split('["\n}]', piece, 1)[0]
                if tail:
                    self.write(tail)
                    generated.extend(self.encode(tail))
                break
            self.pending.append(word)
            generated.append(word)
            if sentence and re.search(r'[.!?]\s*$', piece) and len(generated) >= 5:
                break
        return self.tokenizer.decode(generated, skip_special_tokens=True).strip().strip(' ,;')


def lesson(root, request):
    tokenizer, advance, backend = local_model(root)
    targets = {t["id"]: t for t in request["targets"]}
    messages = [{"role": "system", "content": request["system"]},
                {"role": "user", "content": literal(request["prompt"])}]
    pen = StructuredPen(tokenizer, advance, messages)
    pen.write('{"steps":[')
    steps, used, used_marks, used_colors = [], set(), set(), set()
    colors = {"teal": "#087E77", "indigo": "#5954CD", "amber": "#AF660F", "rose": "#C04465"}
    for index in range(request["count"]):
        pen.write((',' if index else '') + '{"target":"')
        options = [key for key in targets if key not in used] or list(targets)
        if index == 0:
            options = [key for key in options if targets[key]["kind"] in ("heading", "formula")] or options
        key = pen.choice(options)
        used.add(key)
        target = targets[key]
        # Generate the teaching sentence before choosing how to mark it.
        pen.write('","label":"')
        label = pen.phrase(8) or target["text"][:35] or target["kind"]
        pen.write('","explanation":"')
        explanation = pen.phrase(30, sentence=True)
        if not explanation:
            raise ValueError("Qwen did not produce an explanation")
        pen.write('","drawType":"')
        types = {"heading": ["underline", "circle", "callout"], "formula": ["circle", "highlight", "underline"],
                 "diagram": ["circle", "callout"], "code": ["highlight", "underline"],
                 "paragraph": ["highlight", "underline", "callout"]}[target["kind"]]
        if index and len(targets) > 1:
            types.append("arrow")
        if index == request["count"] - 1 and len(targets) > 1 and "arrow" not in used_marks:
            types = ["arrow"]
        types = [t for t in types if t not in used_marks] or types
        mark = pen.choice(types)
        used_marks.add(mark)
        pen.write('","color":"')
        color = pen.choice([c for c in colors if c not in used_colors] or list(colors))
        used_colors.add(color)
        pen.write('"}')
        step = {"target": key, "bounds": target["bounds"], "drawType": mark, "color": colors[color],
                "label": label, "explanation": explanation}
        if mark == "arrow":
            step["from"] = next((s["target"] for s in reversed(steps) if s["target"] != key),
                                next(k for k in targets if k != key))
        steps.append(step)
    return {"steps": steps, "backend": backend}


if __name__ == "__main__":
    for key in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY"):
        os.environ[key] = "1"
    try:
        print(json.dumps(lesson(Path(sys.argv[1]), json.load(sys.stdin))))
    except Exception as exc:
        print(type(exc).__name__, file=sys.stderr)
        sys.exit(1)
