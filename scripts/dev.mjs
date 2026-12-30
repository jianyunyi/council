import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.SOCIAL_PORT || '4319';

const daemon = spawn('go', ['run', './cmd/sociald', '-port', port], {
  cwd: rootDir,
  stdio: 'inherit',
  windowsHide: true,
});

const vite = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', '--host', '127.0.0.1', '--port', '5173'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

function shutdown() {
  daemon.kill();
  vite.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
daemon.on('exit', (code) => {
  if (code && code !== 0) process.exit(code);
});
vite.on('exit', (code) => {
  daemon.kill();
  process.exit(code ?? 0);
});
