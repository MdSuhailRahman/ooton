import { open } from 'node:fs/promises'

// Electron's v1 fuse wire. Change the four settings used here, preserving the
// remaining settings exactly as shipped in the pinned Apple silicon framework.
const sentinel = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX')
const settings = {runAsNode: 0, cookieEncryption: 1, nodeOptions: 2, nodeInspect: 3}

export async function hardenFramework(file) {
  const handle = await open(file, 'r+')
  try {
    const binary = await handle.readFile()
    const start = binary.indexOf(sentinel)
    if (start < 0 || binary.indexOf(sentinel, start + 1) >= 0) throw Error('Unexpected Electron fuse layout')
    const header = start + sentinel.length
    const length = binary[header + 1]
    const offset = header + 2
    if (binary[header] !== 1 || length < 4 || !/^[01r]+$/.test(binary.toString('ascii', offset, offset + length)))
      throw Error('Unsupported Electron fuse version or settings')
    const wire = Buffer.from(binary.subarray(offset, offset + length))
    for (const [name, index] of Object.entries(settings)) {
      if (wire[index] === 0x72) throw Error('Required Electron setting was removed: ' + name)
      wire[index] = name === 'cookieEncryption' ? 0x31 : 0x30
    }
    await handle.write(wire, 0, wire.length, offset)
    const check = Buffer.alloc(wire.length)
    await handle.read(check, 0, check.length, offset)
    if (!check.equals(wire)) throw Error('Packaged Electron fuse verification failed')
  } finally { await handle.close() }
}
