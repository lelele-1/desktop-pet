import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { homedir } from 'node:os';

const children = [];
let shuttingDown = false;
const sidecarUrl = 'http://127.0.0.1:43117/health';

function withLocalToolchain(extraEnv = {}) {
  const cargoBin = join(homedir(), '.cargo', 'bin');
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH';
  const currentPath = process.env[pathKey] ?? process.env.PATH ?? '';
  const pathValue = existsSync(cargoBin)
    ? `${cargoBin}${delimiter}${currentPath}`
    : currentPath;

  return {
    ...process.env,
    [pathKey]: pathValue,
    PATH: pathValue,
    ...extraEnv
  };
}

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...options
  });
  children.push(child);
  child.on('exit', (code) => {
    if (shuttingDown) return;
    cleanup();
    process.exit(code ?? 0);
  });
  return child;
}

function cleanup() {
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
}

async function isSidecarReady() {
  try {
    const response = await fetch(sidecarUrl);
    const payload = await response.json();
    return Boolean(response.ok && payload?.ok);
  } catch {
    return false;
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

if (await isSidecarReady()) {
  console.log('reuse existing desktop-pet-sidecar on 127.0.0.1:43117');
} else {
  run('node', ['--no-warnings', 'sidecar/src/server.mjs']);
}
run('npm', ['run', 'tauri:dev'], {
  env: withLocalToolchain({
    DESKTOP_PET_SKIP_SIDECAR: '1'
  })
});
