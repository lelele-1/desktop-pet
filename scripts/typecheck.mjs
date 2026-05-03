import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { homedir } from 'node:os';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32', ...options });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const cargoBin = join(homedir(), '.cargo', 'bin');
const pathKey = process.platform === 'win32' ? 'Path' : 'PATH';
const currentPath = process.env[pathKey] ?? process.env.PATH ?? '';
const pathValue = existsSync(cargoBin) ? `${cargoBin}${delimiter}${currentPath}` : currentPath;
run('node', ['--check', 'sidecar/src/server.mjs']);
run('node', ['--check', 'scripts/dev.mjs']);
run('cargo', ['check', '--manifest-path', 'src-tauri/Cargo.toml'], { env: { ...process.env, [pathKey]: pathValue, PATH: pathValue } });
