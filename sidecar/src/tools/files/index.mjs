import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

export function searchFiles({ query, roots, maxResults = 20, maxDepth = 5, timeoutMs = 3000 } = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];

  const results = [];
  const seen = new Set();
  const started = Date.now();
  const allowedRoots = (Array.isArray(roots) ? roots : [])
    .map((root) => resolve(String(root)))
    .filter((root) => existsSync(root));

  function walk(dir, depth) {
    if (results.length >= maxResults || depth > maxDepth || Date.now() - started > timeoutMs) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= maxResults || Date.now() - started > timeoutMs) break;
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'target') continue;

      const fullPath = join(dir, entry.name);
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);

      if (entry.name.toLowerCase().includes(q)) {
        let size = null;
        let modified_at = null;
        try {
          const stat = statSync(fullPath);
          size = stat.size;
          modified_at = stat.mtime.toISOString();
        } catch {}

        results.push({
          name: entry.name,
          path: fullPath,
          kind: entry.isDirectory() ? 'folder' : 'file',
          ext: entry.isDirectory() ? '' : extname(entry.name),
          size,
          modified_at
        });
      }

      if (entry.isDirectory()) walk(fullPath, depth + 1);
    }
  }

  for (const root of allowedRoots) walk(root, 0);
  return results;
}
