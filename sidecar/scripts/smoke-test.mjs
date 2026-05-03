import { createSidecarServer } from '../src/server.mjs';

const requestedPort = process.env.SIDECAR_PORT ? Number(process.env.SIDECAR_PORT) : 0;

async function waitForHealth(url) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < 5000) {
    try {
      const response = await fetch(url);
      const payload = await response.json();
      if (response.ok && payload.ok && payload.db === 'sqlite' && payload.agent === 'ready') {
        return payload;
      }
      lastError = new Error(`unexpected health payload: ${JSON.stringify(payload)}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError ?? new Error('health check timed out');
}

const app = createSidecarServer({ port: requestedPort });

try {
  await app.listen();
  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : requestedPort;
  const payload = await waitForHealth(`http://127.0.0.1:${actualPort}/health`);
  console.log(`smoke test passed: ${payload.service}`);
} finally {
  await app.close();
}
