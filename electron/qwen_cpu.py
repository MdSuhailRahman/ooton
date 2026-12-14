"""CPU inference for Chat-Starter's Qwen2 affine-4-bit checkpoint and MLX LoRA adapter."""
import ctypes
import json
import struct
from pathlib import Path
import numpy as np


def tensor_file(path):
    kinds = {"U32": "<u4", "F16": "<f2", "F32": "<f4"}
    with path.open("rb") as f:
        header_size = struct.unpack("<Q", f.read(8))[0]
        if header_size > 16*1024*1024:
            raise ValueError("Invalid tensor header")
        header = json.loads(f.read(header_size))
    data = np.memmap(path, mode="r", dtype=np.uint8)
    result = {}
    for key, desc in header.items():
        if key == "__metadata__":
            continue
        shape, dtype = tuple(desc["shape"]), np.dtype(kinds[desc["dtype"]])
        start, stop = desc["data_offsets"]
        if not 0 <= start <= stop <= data.size-8-header_size or stop-start != int(np.prod(shape))*dtype.itemsize:
            raise ValueError("Invalid tensor dimensions")
        result[key] = np.ndarray(shape, dtype=dtype, buffer=data, offset=8+header_size+start)
    return result


class QwenCPU:
    def __init__(self, base, adapter):
        cfg = json.loads((base/"config.json").read_text())
        quant = cfg["quantization"]
        if cfg["model_type"] != "qwen2" or quant["bits"] != 4 or quant["group_size"] != 64 or not cfg["tie_word_embeddings"]:
            raise ValueError("Incompatible Chat-Starter checkpoint")
        self.weights = {}
        for file in sorted(base.glob("*.safetensors")):
            self.weights.update(tensor_file(file))
        if not self.weights:
            raise ValueError("No local weights")
        self.adapter = tensor_file(adapter/"adapters.safetensors")
        self.scale = json.loads((adapter/"adapter_config.json").read_text())["lora_parameters"]["scale"]
        self.layers = cfg["num_hidden_layers"]
        self.heads, self.kv = cfg["num_attention_heads"], cfg["num_key_value_heads"]
        self.dim = cfg["hidden_size"]//self.heads
        self.eps = cfg["rms_norm_eps"]
        self.freq = (cfg["rope_theta"] ** (-np.arange(0, self.dim, 2, dtype=np.float32)/self.dim)).astype(np.float32)
        self.cache = [None]*self.layers
        self.position = 0
        source = Path(__file__).resolve()
        lib = next(p for p in (source.parents[2]/"qwen-affine.dylib", source.parents[1]/"dist/qwen-affine.dylib") if p.is_file())
        self.kernel = ctypes.CDLL(str(lib)).qwen_project
        self.kernel.argtypes = [ctypes.c_void_p]*5+[ctypes.c_int]*4
        self.kernel.restype = ctypes.c_int
        self.group = quant["group_size"]

    def project(self, x, name):
        x = np.ascontiguousarray(x,dtype=np.float32)
        w, s, b = (self.weights[name+tail] for tail in (".weight",".scales",".biases"))
        tokens, width = x.shape
        rows = w.shape[0]
        if (w.dtype != np.uint32 or w.shape != (rows,width//8) or width%self.group or
                s.dtype != np.float16 or b.dtype != np.float16 or s.shape != (rows,width//self.group) or b.shape != s.shape):
            raise ValueError("Invalid affine projection")
        out = np.empty((tokens,rows),np.float32)
        if self.kernel(*(a.ctypes.data for a in (x,w,s,b,out)),tokens,width,rows,self.group):
            raise RuntimeError("CPU projection failed")
        bias = self.weights.get(name+".bias")
        if bias is not None:
            out += bias
        a = self.adapter.get(name+".lora_a")
        if a is not None:
            out += ((x @ a) @ self.adapter[name+".lora_b"]) * self.scale
        return out

    def embedding(self, ids):
        name = "model.embed_tokens."
        packed = self.weights[name+"weight"][ids]
        parts = (packed[:,:,None] >> np.arange(0,32,4,dtype=np.uint32)) & 15
        group = parts.reshape(len(ids),-1,self.group).astype(np.float32)
        group *= self.weights[name+"scales"][ids,:,None]
        group += self.weights[name+"biases"][ids,:,None]
        return group.reshape(len(ids),-1)

    def norm(self, x, name):
        return x * (1 / np.sqrt(np.mean(x*x,axis=-1,keepdims=True)+self.eps)) * self.weights[name+".weight"]

    def next(self, ids, allowed=None):
        x = self.embedding(ids)
        positions=np.arange(self.position,self.position+len(ids),dtype=np.float32)
        angle=positions[:,None]*self.freq
        cos,sin=np.cos(angle)[None],np.sin(angle)[None]
        def rotate(value):
            a,b = np.split(value,2,axis=-1)
            return np.concatenate((a*cos-b*sin,b*cos+a*sin),axis=-1)
        for i in range(self.layers):
            layer = "model.layers."+str(i)+"."
            prefix=layer+"self_attn."
            u=self.norm(x,layer+"input_layernorm")
            def heads(kind, count):
                return self.project(u,prefix+kind+"_proj").reshape(len(ids),count,self.dim).transpose(1,0,2)
            q,k,v=rotate(heads("q",self.heads)),rotate(heads("k",self.kv)),heads("v",self.kv)
            previous=self.cache[i]
            if previous is not None:
                k,v=np.concatenate((previous[0],k),axis=1),np.concatenate((previous[1],v),axis=1)
            self.cache[i]=(k,v)
            repeats=self.heads//self.kv
            # Grouped query attention, without repeating the cached keys and values.
            q=q.reshape(self.kv,repeats,len(ids),self.dim)
            scores=(q @ k[:,None].swapaxes(-1,-2))*self.dim**-.5
            if len(ids)>1:
                scores[...,np.arange(k.shape[1])[None,:] > positions[:,None]]=-np.inf
            prob=np.exp(scores-scores.max(-1,keepdims=True))
            prob/=prob.sum(-1,keepdims=True)
            value=(prob @ v[:,None]).reshape(self.heads,len(ids),self.dim).transpose(1,0,2).reshape(len(ids),-1)
            x+=self.project(value,prefix+"o_proj")
            u=self.norm(x,layer+"post_attention_layernorm")
            gate=self.project(u,layer+"mlp.gate_proj")
            hidden=(gate/(1+np.exp(-np.clip(gate,-70,70))))*self.project(u,layer+"mlp.up_proj")
            x+=self.project(hidden,layer+"mlp.down_proj")
        self.position+=len(ids)
        if allowed == []:
            return 0
        last = self.norm(x[-1:],"model.norm")
        if allowed:
            scores = self.embedding(allowed) @ last[0]
            return allowed[int(scores.argmax())]
        return int(self.project(last,"model.embed_tokens")[0].argmax())


def generate_cpu(base, adapter, tokenizer, ids, max_tokens=72):
    model=QwenCPU(base,adapter)
    # Chunk prefill to bound activation memory on an 8 GB Mac.
    for start in range(0,len(ids),160):
        word=model.next(ids[start:start+160])
    out=[]
    for _ in range(max_tokens):
        if word in (tokenizer.eos_token_id,151643,151645):
            break
        out.append(word)
        word=model.next([word])
    return tokenizer.decode(out,skip_special_tokens=True).strip()
