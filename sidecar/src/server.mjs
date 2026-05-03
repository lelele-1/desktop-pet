import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { openDatabase, migrate, recordEvent } from './db/index.mjs';
import { getProviderAdapterStatus } from './agent/llm/provider-adapter.mjs';
import { listTools } from './tools/registry/index.mjs';
import { getDefaultSettings } from './settings/index.mjs';

function json(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': 'http://127.0.0.1:1420'
  });
  res.end(body);
}

export function createSidecarServer({
  host = process.env.SIDECAR_HOST ?? '127.0.0.1',
  port = Number(process.env.SIDECAR_PORT ?? 43117)
} = {}) {
  const db = openDatabase();
  migrate(db);
  recordEvent(db, {
    type: 'system',
    title: 'sidecar started',
    metadata: { host, port }
  });

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      try {
        recordEvent(db, {
          type: 'health',
          title: 'sidecar health check',
          metadata: { user_agent: req.headers['user-agent'] ?? '' }
        });

        json(res, 200, {
          ok: true,
          service: 'desktop-pet-sidecar',
          db: 'sqlite',
          agent: 'ready',
          tools: listTools(),
          llm: getProviderAdapterStatus(),
          settings: getDefaultSettings()
        });
      } catch (error) {
        json(res, 500, {
          ok: false,
          service: 'desktop-pet-sidecar',
          error: error?.message ?? String(error)
        });
      }
      return;
    }

    json(res, 404, {
      ok: false,
      error: 'not found'
    });
  });

  return {
    server,
    db,
    host,
    port,
    listen() {
      return new Promise((resolve) => {
        server.listen(port, host, () => resolve(this));
      });
    },
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      });
    }
  };
}

const isEntrypoint = process.argv[1]
  ? import.meta.url === pathToFileURL(process.argv[1]).href
  : false;

if (isEntrypoint) {
  const app = createSidecarServer();
  await app.listen();
  console.log(`desktop-pet-sidecar listening on http://${app.host}:${app.port}`);

  async function shutdown() {
    await app.close();
    process.exit(0);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
