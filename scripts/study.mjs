// npm run study — laptop study mode: build the lab site, ensure an admin token, migrate the
// SQLite database (data/unstuck.db) and serve lab (/) + API (/api) on http://localhost:8000.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const server = join(root, 'server')
const envFile = join(server, '.env')
const win = process.platform === 'win32'
const py = join(server, '.venv', win ? 'Scripts/python.exe' : 'bin/python')
const PORT = process.env.PORT ?? '8000'

if (!existsSync(py)) {
  console.error(`Python environment not found at ${py}. Set it up once:
  cd server
  ${win ? 'py -3.11 -m venv .venv' : 'python3.11 -m venv .venv'}
  ${win ? '.venv/Scripts/pip' : '.venv/bin/pip'} install -e ".[dev]"`)
  process.exit(1)
}

// 1. admin token in server/.env (gitignored), generated once
const env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
let token = /^ADMIN_TOKEN=(.+)$/m.exec(env)?.[1]?.trim()
if (!token) {
  token = randomBytes(24).toString('base64url')
  writeFileSync(envFile, `${env}${env && !env.endsWith('\n') ? '\n' : ''}ADMIN_TOKEN=${token}\n`)
  console.log(`Generated an admin token and saved it to ${envFile}`)
} else console.log(`Using the admin token saved in ${envFile}`)
const vars = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split('\n')
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
)

// 2. build the lab site (served same-origin, talks to /api)
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: win, ...opts })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
run('npm', ['run', 'build', '-w', '@unstuck/lab'], { cwd: root })

// 3. migrate and serve (access log off: no client IPs are logged)
const childEnv = { ...process.env, ...vars }
run(py, ['-m', 'alembic', 'upgrade', 'head'], { cwd: server, env: childEnv, shell: false })
console.log(`
Study site:  http://localhost:${PORT}/
Database:    ${join(root, 'data', 'unstuck.db')}
Export:      curl -H "Authorization: Bearer ${token}" http://localhost:${PORT}/api/admin/export -o data/export.jsonl
Backup:      npm run backup
Share:       cloudflared tunnel --url http://localhost:${PORT}   (see docs/STUDY_LOCAL.md)
`)
const srv = spawn(
  py,
  ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', PORT, '--no-access-log'],
  { cwd: server, env: childEnv, stdio: 'inherit' },
)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => srv.kill(sig))
srv.on('exit', (code) => process.exit(code ?? 0))
