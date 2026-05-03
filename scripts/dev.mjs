import { spawn } from 'node:child_process';

const children = [];

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...options
  });
  children.push(child);
  child.on('exit', (code) => {
    if (code && code !== 0) {
      cleanup();
      process.exit(code);
    }
  });
  return child;
}

function cleanup() {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(0);
});

run('node', ['sidecar/src/server.mjs']);
run('npm', ['run', 'tauri:dev'], {
  env: {
    ...process.env,
    DESKTOP_PET_SKIP_SIDECAR: '1'
  }
});

