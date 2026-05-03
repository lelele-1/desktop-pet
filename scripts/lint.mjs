import { readFileSync } from 'node:fs';

const files = ['src/app/main.jsx', 'src/app/styles.css', 'sidecar/src/server.mjs', 'sidecar/src/db/index.mjs'];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (text.includes('console.log(') && !file.endsWith('server.mjs')) {
    throw new Error(`unexpected console.log in ${file}`);
  }
}
console.log('lint passed');
