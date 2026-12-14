const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (process.platform === 'darwin') {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'deepsearch-swift-'));
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  const output = path.join(__dirname, '../dist/page-assistant');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  try {
    const owner = spawnSync('xcrun',['clang','-Os','-fblocks','-fobjc-arc','-target',arch+'-apple-macos13.0','-framework','Foundation','-framework','LocalAuthentication',path.join(__dirname,'OwnerAuth.m'),'-o',path.join(__dirname,'../dist/owner-auth')],{encoding:'utf8',timeout:120000});
    if (owner.status !== 0) throw Error('The Mac verification helper could not be compiled. '+(owner.stderr || owner.error || ''));
    const reader = spawnSync('xcrun', ['swiftc', '-O', '-swift-version', '5', '-parse-as-library',
      '-target', arch+'-apple-macos13.0', '-module-cache-path', cache, path.join(__dirname,'ScreenReader.swift'),
      '-o',path.join(__dirname,'../dist/screen-reader')], {encoding:'utf8',timeout:120000});
    if (reader.status !== 0) throw Error('The Mac screen reader could not be compiled. '+(reader.stderr || reader.error || ''));
    if (arch === 'arm64') {
      const cpu = spawnSync('xcrun',['clang','-O3','-dynamiclib','-install_name','@rpath/qwen-affine.dylib','-target','arm64-apple-macos13.0',
        '-framework','Accelerate',path.join(__dirname,'qwen_affine.c'),'-o',path.join(__dirname,'../dist/qwen-affine.dylib')],{encoding:'utf8',timeout:90000});
      if (cpu.status !== 0) throw Error('The local Qwen CPU helper could not be compiled. '+(cpu.stderr || cpu.error || ''));
    }
    const result = spawnSync('xcrun', ['swiftc', '-O', '-swift-version', '5', '-parse-as-library', '-target', `${arch}-apple-macos13.0`, '-module-cache-path', cache, path.join(__dirname, 'PageAssistant.swift'), '-o', output], { encoding: 'utf8', timeout: 120000 });
    if (result.status !== 0) {
      console.warn('Page Assistant will use local text extraction. To build the Apple model helper, install the macOS Command Line Tools.');
      if (result.stderr) console.warn(result.stderr.trim());
    }
  } finally { fs.rmSync(cache, { recursive: true, force: true }); }
}
