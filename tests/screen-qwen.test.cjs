const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { checkKit, installScreenQwen, observations } = require('../electron/qwen-screen.cjs');

test('Qwen requires both the trained adapter and complete offline base files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'deepsearch-kit-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const hub = path.join(root, 'model-cache/hub/models--mlx-community--Qwen2.5-1.5B-Instruct-4bit');
  const revision = 'a'.repeat(40);
  const snapshot = path.join(hub, 'snapshots', revision);
  for (const dir of [snapshot, path.join(hub, 'refs'), path.join(root, 'adapters'), path.join(root, '.venv/bin')]) {
    await fs.mkdir(dir, { recursive: true });
  }
  await fs.writeFile(path.join(root, '.venv/bin/python'), '', { mode: 0o700 });
  await fs.writeFile(path.join(hub, 'refs/main'), revision);
  for (const file of ['config.json', 'tokenizer.json', 'model.safetensors']) await fs.writeFile(path.join(snapshot, file), '');
  await fs.writeFile(path.join(root, 'adapters/adapter_config.json'), '{}');
  assert.equal(await checkKit(root), false);
  await fs.writeFile(path.join(root, 'adapters/adapters.safetensors'), '');
  assert.equal(await checkKit(root), true);
  await fs.unlink(path.join(snapshot, 'model.safetensors'));
  await fs.symlink('missing-blob', path.join(snapshot, 'model.safetensors'));
  assert.equal(await checkKit(root), false);
});

test('Qwen receives text, screen positions and measured colors, without image bytes', () => {
  const reading = {width: 640, height: 480, colors: '#000000 (75%)', labels: ['document'],
    lines: ['[middle left] Build 742'], preview: 'private preview', ocrImage: 'private full image'};
  const result = observations(reading);
  assert.match(result, /640 × 480/);
  assert.match(result, /#000000/);
  assert.match(result, /\[middle left\] Build 742/);
  assert.doesNotMatch(result, /private/);
  assert.match(observations({...reading, lines: []}), /No readable text/);
});

test('web content cannot capture, connect a model, or send a prompt', async () => {
  const handlers = new Map();
  installScreenQwen({ipcMain: {handle: (channel, handler) => handlers.set(channel, handler)}, trustedShell: () => false});
  for (const name of ['capture', 'connect', 'ask', 'status', 'cancel']) {
    const result = await handlers.get('qwen-' + name)({});
    assert.match(result.error, /Deepsearch Mac window/);
  }
});
