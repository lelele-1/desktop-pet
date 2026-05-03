import { createSidecarServer } from '../src/server.mjs';

const requestedPort = process.env.SIDECAR_PORT ? Number(process.env.SIDECAR_PORT) : 0;

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok || payload.ok === false) {
    throw new Error(`request failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  return payload;
}

async function waitForHealth(url) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < 5000) {
    try {
      const payload = await requestJson(url);
      if (payload.ok && payload.db === 'sqlite' && payload.agent === 'ready') {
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
  const baseUrl = `http://127.0.0.1:${actualPort}`;
  const payload = await waitForHealth(`${baseUrl}/health`);
  await requestJson(`${baseUrl}/settings`);
  await requestJson(`${baseUrl}/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: '\u4eca\u65e5\u603b\u7ed3' })
  });
  const chat = await requestJson(`${baseUrl}/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: '\u4f60\u597d' })
  });
  if (chat.kind !== 'reply' || !chat.session?.id || !Array.isArray(chat.events)) {
    throw new Error(`agent chat payload invalid: ${JSON.stringify(chat)}`);
  }
  const fileSearch = await requestJson(`${baseUrl}/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: '\u627e\u6587\u4ef6 m1' })
  });
  if (fileSearch.kind !== 'file_search' || !fileSearch.session?.id || !fileSearch.events?.some((event) => event.type === 'tool_finished')) {
    throw new Error(`agent file search payload invalid: ${JSON.stringify(fileSearch)}`);
  }
  await requestJson(`${baseUrl}/summary/today`);
  await requestJson(`${baseUrl}/files/search?q=m1`);
  console.log(`smoke test passed: ${payload.service}`);
} finally {
  await app.close();
}
