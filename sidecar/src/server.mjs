import http from 'node:http';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase, migrate, recordEvent, getEventsForDate, getSetting, setSetting, upsertDailySummary, getDailySummary } from './db/index.mjs';
import { runAgentCommand } from './agent/runner.mjs';
import { getAgentEvents, getAgentSession } from './agent/session/index.mjs';
import { callChatCompletion, getProviderAdapterStatus, isLlmConfigured } from './agent/llm/provider-adapter.mjs';
import { listTools } from './tools/registry/index.mjs';
import { getDefaultSettings, mergeSettings } from './settings/index.mjs';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function json(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, { ...JSON_HEADERS, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  if (!body.trim()) return {};
  return JSON.parse(body);
}

function getSettings(db) {
  return mergeSettings(getSetting(db, 'app') ?? {});
}

function maskApiKey(value) {
  const key = String(value ?? '');
  if (!key) return '';
  if (key.length <= 8) return '********';
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
}

function toPublicSettings(settings) {
  const model = settings.model ?? {};
  const envKeyConfigured = Boolean(process.env.LLM_API_KEY);
  const apiKeyConfigured = envKeyConfigured || Boolean(model.api_key);
  return {
    ...settings,
    model: {
      ...model,
      api_key: '',
      api_key_configured: apiKeyConfigured,
      api_key_masked: envKeyConfigured ? 'env: LLM_API_KEY' : maskApiKey(model.api_key)
    }
  };
}

function cleanSettingsPatch(patch = {}) {
  const cleaned = { ...patch };
  if (patch.model) {
    const model = { ...patch.model };
    delete model.api_key_configured;
    delete model.api_key_masked;

    if (Object.prototype.hasOwnProperty.call(model, 'api_key')) {
      const apiKey = String(model.api_key ?? '').trim();
      if (apiKey) model.api_key = apiKey;
      else delete model.api_key;
    }

    cleaned.model = model;
  }
  return cleaned;
}

function saveSettings(db, patch) {
  const current = getSettings(db);
  const cleanedPatch = cleanSettingsPatch(patch);
  const next = mergeSettings({
    ...current,
    ...cleanedPatch,
    model: { ...current.model, ...(cleanedPatch.model ?? {}) },
    reminder: { ...current.reminder, ...(cleanedPatch.reminder ?? {}) },
    privacy: { ...current.privacy, ...(cleanedPatch.privacy ?? {}) },
    file_search: { ...current.file_search, ...(cleanedPatch.file_search ?? {}) },
    shortcuts: { ...current.shortcuts, ...(cleanedPatch.shortcuts ?? {}) },
    pet: { ...current.pet, ...(cleanedPatch.pet ?? {}) }
  });
  return setSetting(db, 'app', next);
}

function maybeRecordEvent(db, settings, event, { force = false } = {}) {
  const ordinaryActivity = event.type === 'window' || event.type === 'activity';
  if (!force && ordinaryActivity && settings.privacy?.activity_recording === false) {
    return { skipped: true, reason: 'activity recording disabled' };
  }
  return recordEvent(db, event);
}

function createSummary(events, date) {
  const meaningful = events.filter((event) => event.type !== 'health');
  const counts = meaningful.reduce((acc, event) => {
    acc[event.type] = (acc[event.type] ?? 0) + 1;
    return acc;
  }, {});
  const highlights = meaningful.slice(0, 8).map((event) => event.title);
  const lines = [];
  if (meaningful.length === 0) {
    lines.push('\u4eca\u5929\u8fd8\u6ca1\u6709\u8db3\u591f\u7684\u672c\u5730\u4e8b\u4ef6\u8bb0\u5f55\u3002');
  } else {
    lines.push(`\u4eca\u5929\u8bb0\u5f55\u4e86 ${meaningful.length} \u6761\u4e8b\u4ef6\u3002`);
    if (counts.window) lines.push(`\u7a97\u53e3/\u5e94\u7528\u6d3b\u52a8 ${counts.window} \u6761\u3002`);
    if (counts.user) lines.push(`\u7528\u6237\u4e3b\u52a8\u64cd\u4f5c ${counts.user} \u6761\u3002`);
    if (counts.tool) lines.push(`\u5de5\u5177\u8c03\u7528 ${counts.tool} \u6761\u3002`);
    if (counts.reminder) lines.push(`\u63d0\u9192 ${counts.reminder} \u6761\u3002`);
  }
  return { date, title: `${date} \u4eca\u65e5\u603b\u7ed3`, text: lines.join('\n'), counts, highlights };
}

async function createSummaryWithLlm(events, date, settings) {
  const fallback = createSummary(events, date);
  if (!isLlmConfigured(settings)) return { ...fallback, llm: { used: false } };

  const compactEvents = events
    .filter((event) => event.type !== 'health')
    .slice(0, 80)
    .map((event) => ({
      type: event.type,
      source: event.source,
      title: event.title,
      start_at: event.start_at,
      metadata: event.metadata ?? {}
    }));

  const result = await callChatCompletion(
    settings,
    [
      {
        role: 'system',
        content: '你是一个温和、简洁的个人桌宠助理。请基于本地事件生成中文今日总结，包含：今天主要做了什么、可见的活动类型、一个温和建议。不要编造事件。'
      },
      {
        role: 'user',
        content: JSON.stringify({ date, events: compactEvents }, null, 2)
      }
    ],
    { temperature: 0.3, max_tokens: 700 }
  );

  if (!result.ok || !result.text) {
    return {
      ...fallback,
      llm: { used: false, error: result.error ?? 'empty response' }
    };
  }

  return {
    ...fallback,
    text: result.text,
    llm: {
      used: true,
      model: result.model,
      usage: result.usage
    }
  };
}

async function createLlmReply(input, settings) {
  const result = await callChatCompletion(
    settings,
    [
      {
        role: 'system',
        content: '你是一个常驻桌面的个人 AI 桌宠助理。回复要简短、自然、中文。你可以提醒用户：找文件请说“找文件 xxx”，打开网页请说“打开网页 https://...”，今日总结请说“今日总结”。不要声称已经执行没有实际执行的操作。'
      },
      {
        role: 'user',
        content: input
      }
    ],
    { temperature: 0.5, max_tokens: 500 }
  );

  if (!result.ok || !result.text) {
    return {
      ok: false,
      text: result.error ?? '模型调用失败',
      error_type: result.error_type ?? 'request_error',
      error: result.error ?? 'empty response'
    };
  }

  return {
    ok: true,
    text: result.text,
    model: result.model,
    usage: result.usage
  };
}

function searchFiles({ query, roots, maxResults = 20 }) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const results = [];
  const seen = new Set();
  const started = Date.now();
  const allowedRoots = (Array.isArray(roots) ? roots : [])
    .map((root) => resolve(String(root)))
    .filter((root) => existsSync(root));
  function walk(dir, depth) {
    if (results.length >= maxResults || depth > 4 || Date.now() - started > 2500) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (results.length >= maxResults || Date.now() - started > 2500) break;
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'target') continue;
      const fullPath = join(dir, entry.name);
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);
      if (entry.name.toLowerCase().includes(q)) {
        let size = null;
        try { size = statSync(fullPath).size; } catch {}
        results.push({ name: entry.name, path: fullPath, kind: entry.isDirectory() ? 'folder' : 'file', ext: entry.isDirectory() ? '' : extname(entry.name), size });
      }
      if (entry.isDirectory()) walk(fullPath, depth + 1);
    }
  }
  for (const root of allowedRoots) walk(root, 0);
  return results;
}

function parseCommand(input, settings) {
  const text = String(input ?? '').trim();
  const summaryCommands = ['\u4eca\u65e5\u603b\u7ed3', '\u603b\u7ed3', '\u751f\u6210\u603b\u7ed3'];
  const reminderCommands = ['\u63d0\u9192\u6d4b\u8bd5', '\u6d4b\u8bd5\u63d0\u9192', '\u4f11\u606f\u63d0\u9192'];
  if (!text) return { kind: 'reply', text: '\u4f60\u53ef\u4ee5\u8f93\u5165\u201c\u627e\u6587\u4ef6 xxx\u201d\u201c\u6253\u5f00\u7f51\u9875 https://...\u201d\u6216\u201c\u4eca\u65e5\u603b\u7ed3\u201d\u3002' };
  if (summaryCommands.includes(text)) return { kind: 'summary' };
  if (reminderCommands.includes(text)) return { kind: 'reminder', text: '\u8be5\u4f11\u606f\u4e00\u4e0b\u5566\uff0c\u7ad9\u8d77\u6765\u6d3b\u52a8\u4e24\u5206\u949f\u3002' };
  const fileMatch = text.match(/^\u627e\u6587\u4ef6\s+(.+)$/);
  if (fileMatch) return { kind: 'file_search', query: fileMatch[1].trim(), roots: settings.file_search?.roots ?? [] };
  const urlMatch = text.match(/^(\u6253\u5f00\u7f51\u9875|\u6253\u5f00\u7f51\u5740)\s+(.+)$/);
  if (urlMatch) {
    const target = urlMatch[2].trim();
    if (/^https?:\/\//i.test(target)) return { kind: 'confirmation', message: `\u786e\u8ba4\u6253\u5f00\u7f51\u9875\uff1a${target}`, action: { type: 'open_url', target } };
    return { kind: 'reply', state: 'error', text: '\u7f51\u9875\u5730\u5740\u9700\u8981\u4ee5 http:// \u6216 https:// \u5f00\u5934\u3002' };
  }
  return { kind: 'llm_reply', text, event: { type: 'user', source: 'user', title: text } };
}

export function createSidecarServer({ host = process.env.SIDECAR_HOST ?? '127.0.0.1', port = Number(process.env.SIDECAR_PORT ?? 43117) } = {}) {
  const db = openDatabase();
  migrate(db);
  const initialSettings = getSettings(db);
  setSetting(db, 'app', initialSettings);
  recordEvent(db, { type: 'system', title: 'sidecar started', metadata: { host, port } });

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') { res.writeHead(204, JSON_HEADERS); res.end(); return; }
    const url = new URL(req.url ?? '/', `http://${host}:${port}`);
    const settings = getSettings(db);
    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        recordEvent(db, { type: 'health', title: 'sidecar health check', metadata: { user_agent: req.headers['user-agent'] ?? '' } });
        json(res, 200, { ok: true, service: 'desktop-pet-sidecar', db: 'sqlite', agent: 'ready', tools: listTools(), llm: getProviderAdapterStatus(settings), settings: toPublicSettings(settings) });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/settings') { json(res, 200, { ok: true, settings: toPublicSettings(settings) }); return; }
      if (req.method === 'POST' && url.pathname === '/llm/test') {
        const result = await callChatCompletion(
          settings,
          [
            { role: 'system', content: '你是桌宠助理，只回复一句简短中文。' },
            { role: 'user', content: '请回复：模型连接正常。' }
          ],
          { temperature: 0, max_tokens: 80 }
        );
        json(res, result.ok ? 200 : 400, {
          ok: result.ok,
          configured: isLlmConfigured(settings),
          text: result.text ?? '',
          model: result.model ?? '',
          error_type: result.error_type ?? '',
          error: result.error ?? ''
        });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/settings') {
        const body = await readJson(req);
        const next = saveSettings(db, body.settings ?? body);
        recordEvent(db, { type: 'settings', source: 'user', title: 'settings updated' });
        json(res, 200, { ok: true, settings: toPublicSettings(next) });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/events') {
        const body = await readJson(req);
        const event = maybeRecordEvent(db, settings, body.event ?? body);
        json(res, 200, { ok: true, event });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/events/today') {
        const date = url.searchParams.get('date') ?? today();
        json(res, 200, { ok: true, date, events: getEventsForDate(db, date) });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/summary/today') {
        const date = url.searchParams.get('date') ?? today();
        json(res, 200, { ok: true, summary: getDailySummary(db, date) });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/summary/generate') {
        const body = await readJson(req);
        const date = body.date ?? today();
        const events = getEventsForDate(db, date);
        const summary = upsertDailySummary(db, date, await createSummaryWithLlm(events, date, settings));
        maybeRecordEvent(db, settings, { type: 'summary', source: 'system', title: `generated summary for ${date}`, metadata: { event_count: events.length } }, { force: true });
        json(res, 200, { ok: true, summary });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/files/search') {
        const query = url.searchParams.get('q') ?? '';
        const results = searchFiles({ query, roots: settings.file_search?.roots ?? [] });
        maybeRecordEvent(db, settings, { type: 'tool', source: 'tool', title: `file search: ${query}`, metadata: { result_count: results.length } }, { force: true });
        json(res, 200, { ok: true, query, results });
        return;
      }
      const sessionEventsMatch = url.pathname.match(/^\/agent\/sessions\/([^/]+)\/events$/);
      if (req.method === 'GET' && sessionEventsMatch) {
        const session = getAgentSession(db, sessionEventsMatch[1]);
        if (!session) {
          json(res, 404, { ok: false, error: 'session not found' });
          return;
        }
        json(res, 200, { ok: true, session, events: getAgentEvents(db, session.id) });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/agent/command') {
        const body = await readJson(req);
        const input = String(body.input ?? '').trim();
        maybeRecordEvent(db, settings, { type: 'user', source: 'user', title: input || 'empty command' }, { force: true });
        const parsed = parseCommand(input, settings);
        if (parsed.event) maybeRecordEvent(db, settings, parsed.event, { force: true });
        if (parsed.kind === 'summary') {
          const date = today();
          const events = getEventsForDate(db, date);
          const summary = upsertDailySummary(db, date, await createSummaryWithLlm(events, date, settings));
          json(res, 200, { ok: true, kind: 'summary', summary });
          return;
        }
        if (parsed.kind === 'file_search') {
          const agentResult = await runAgentCommand({ db, input, settings });
          maybeRecordEvent(db, settings, { type: 'tool', source: 'tool', title: `file search: ${agentResult.query}`, metadata: { session_id: agentResult.session?.id, result_count: agentResult.results?.length ?? 0 } }, { force: true });
          json(res, 200, agentResult);
          return;
        }
        if (parsed.kind === 'reminder') maybeRecordEvent(db, settings, { type: 'reminder', source: 'system', title: parsed.text }, { force: true });
        if (parsed.kind === 'llm_reply') {
          const reply = await runAgentCommand({ db, input, settings });
          maybeRecordEvent(db, settings, {
            type: 'chat',
            source: 'system',
            title: reply.llm?.used ? 'llm reply generated' : 'agent reply generated',
            metadata: {
              session_id: reply.session?.id,
              model: reply.llm?.model ?? '',
              llm_used: Boolean(reply.llm?.used),
              error: reply.error ?? ''
            }
          }, { force: true });
          json(res, 200, reply);
          return;
        }
        json(res, 200, { ok: true, ...parsed });
        return;
      }
      json(res, 404, { ok: false, error: 'not found' });
    } catch (error) {
      json(res, 500, { ok: false, error: error?.message ?? String(error) });
    }
  });

  return {
    server, db, host, port,
    listen() { return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => { server.off('error', reject); resolve(this); }); }); },
    close() { return new Promise((resolve) => { server.close(() => { db.close(); resolve(); }); }); }
  };
}

const isEntrypoint = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (isEntrypoint) {
  const app = createSidecarServer();
  await app.listen();
  console.log(`desktop-pet-sidecar listening on http://${app.host}:${app.port}`);
  async function shutdown() { await app.close(); process.exit(0); }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
