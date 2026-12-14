import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const server = await createServer()
await server.listen()
const url = server.resolvedUrls.local[0]
const child = spawn(require('electron'), ['.'], {
  stdio: 'inherit',
  env: { ...process.env, DEEPSEARCH_DEV_URL: url },
})
const stop = () => child.kill()
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
child.once('exit', async code => {
  await server.close()
  process.exit(code ?? 0)
})
