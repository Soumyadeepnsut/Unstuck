// npm run backup — consistent copy of data/unstuck.db into data/backups/<timestamp>.db
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const server = join(resolve(import.meta.dirname, '..'), 'server')
const py = join(server, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const r = spawnSync(py, ['-m', 'app.backup', ...process.argv.slice(2)], {
  cwd: server,
  stdio: 'inherit',
})
process.exit(r.status ?? 1)
