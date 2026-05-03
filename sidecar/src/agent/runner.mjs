import { detectIntent } from './intent/index.mjs';
import { callChatCompletion } from './llm/provider-adapter.mjs';
import { addAgentEvent, createAgentSession, getAgentEvents, updateAgentSession } from './session/index.mjs';
import { executeTool } from '../tools/registry/index.mjs';

const CHAT_SYSTEM_PROMPT = [
  '\u4f60\u662f\u4e00\u4e2a\u5e38\u9a7b\u684c\u9762\u7684\u4e2a\u4eba AI \u684c\u5ba0\u52a9\u7406\u3002',
  '\u56de\u590d\u8981\u7b80\u77ed\u3001\u81ea\u7136\u3001\u4e2d\u6587\u3002',
  '\u5f53\u524d\u9636\u6bb5\u652f\u6301\u666e\u901a\u5bf9\u8bdd\u548c\u201c\u627e\u6587\u4ef6 xxx\u201d\u3002',
  '\u4e0d\u8981\u58f0\u79f0\u5df2\u7ecf\u6267\u884c\u6ca1\u6709\u5b9e\u9645\u6267\u884c\u7684\u64cd\u4f5c\u3002'
].join('\n');

function llmFailureText(result) {
  const raw = result?.raw_error ?? result?.upstream_message ?? result?.error ?? '';
  const type = result?.error_type ?? 'request_error';
  const status = result?.status ? `HTTP ${result.status} ` : '';
  const body = raw ? String(raw) : JSON.stringify(result ?? {});
  return `RAW_ERROR ${status}${type}\n${body}`;
}
function createSessionPayload(session, events) {
  return {
    session: {
      id: session.id,
      kind: session.kind,
      status: session.status,
      title: session.title,
      input: session.input,
      summary: session.summary,
      created_at: session.created_at,
      updated_at: session.updated_at,
      completed_at: session.completed_at
    },
    events
  };
}

async function runChatTurn({ db, session, input, settings }) {
  addAgentEvent(db, session.id, {
    type: 'thinking',
    role: 'assistant',
    title: '\u51c6\u5907\u56de\u590d',
    content: '\u6b63\u5728\u8c03\u7528\u6a21\u578b\u751f\u6210\u56de\u590d'
  });

  const result = await callChatCompletion(
    settings,
    [
      { role: 'system', content: CHAT_SYSTEM_PROMPT },
      { role: 'user', content: input }
    ],
    { temperature: 0.5, max_tokens: 500 }
  );

  const llmUsed = Boolean(result.ok && result.text);
  const text = llmUsed ? result.text : llmFailureText(result);
  const state = llmUsed ? 'idle' : 'error';
  addAgentEvent(db, session.id, {
    type: 'assistant_message',
    role: 'assistant',
    title: llmUsed ? '\u56de\u590d\u5b8c\u6210' : '\u56de\u590d\u5931\u8d25',
    content: text,
    metadata: {
      llm_used: llmUsed,
      model: result.model ?? '',
      error_type: result.error_type ?? '',
      error: result.error ?? '',
      upstream_message: result.upstream_message ?? '',
      raw_error: result.raw_error ?? ''
    }
  });

  const completed = updateAgentSession(db, session.id, {
    status: llmUsed ? 'completed' : 'failed',
    summary: {
      kind: 'reply',
      text,
      llm: {
        used: llmUsed,
        model: result.model ?? '',
        error_type: result.error_type ?? '',
        error: result.error ?? '',
        upstream_message: result.upstream_message ?? '',
        raw_error: result.raw_error ?? ''
      }
    },
    completed_at: new Date().toISOString()
  });

  return {
    ok: true,
    kind: 'reply',
    state,
    text,
    llm: completed.summary.llm,
    ...createSessionPayload(completed, getAgentEvents(db, session.id))
  };
}

async function runFileSearchTurn({ db, session, query, settings }) {
  addAgentEvent(db, session.id, {
    type: 'tool_started',
    role: 'tool',
    title: '\u5f00\u59cb\u67e5\u627e\u6587\u4ef6',
    content: query,
    metadata: { tool: 'file.search' }
  });

  try {
    const toolResult = await executeTool('file.search', {
      query,
      roots: settings.file_search?.roots ?? [],
      maxResults: 20
    });
    const results = toolResult.output?.results ?? [];
    addAgentEvent(db, session.id, {
      type: 'tool_finished',
      role: 'tool',
      title: '\u6587\u4ef6\u67e5\u627e\u5b8c\u6210',
      content: `\u627e\u5230 ${results.length} \u4e2a\u5019\u9009`,
      metadata: {
        tool: 'file.search',
        query,
        result_count: results.length,
        results
      }
    });

    const text = results.length > 0
      ? `\u627e\u5230 ${results.length} \u4e2a\u5019\u9009\uff0c\u6211\u5217\u5728\u9762\u677f\u91cc\u4e86\u3002`
      : `\u6ca1\u6709\u5728\u5f53\u524d\u641c\u7d22\u76ee\u5f55\u91cc\u627e\u5230\u201c${query}\u201d\u3002`;
    addAgentEvent(db, session.id, {
      type: 'assistant_message',
      role: 'assistant',
      title: '\u67e5\u627e\u7ed3\u679c',
      content: text,
      metadata: { result_count: results.length }
    });

    const completed = updateAgentSession(db, session.id, {
      status: 'completed',
      summary: { kind: 'file_search', query, result_count: results.length },
      completed_at: new Date().toISOString()
    });

    return {
      ok: true,
      kind: 'file_search',
      query,
      results,
      text,
      ...createSessionPayload(completed, getAgentEvents(db, session.id))
    };
  } catch (error) {
    const message = error?.message ?? String(error);
    addAgentEvent(db, session.id, {
      type: 'tool_failed',
      role: 'tool',
      title: '\u6587\u4ef6\u67e5\u627e\u5931\u8d25',
      content: message,
      metadata: { tool: 'file.search', query }
    });
    const failed = updateAgentSession(db, session.id, {
      status: 'failed',
      summary: { kind: 'file_search', query, error: message },
      completed_at: new Date().toISOString()
    });
    return {
      ok: false,
      kind: 'file_search',
      query,
      results: [],
      text: '\u6587\u4ef6\u67e5\u627e\u5931\u8d25\u4e86\u3002',
      error: message,
      ...createSessionPayload(failed, getAgentEvents(db, session.id))
    };
  }
}

export async function runAgentCommand({ db, input, settings }) {
  const text = String(input ?? '').trim();
  const session = createAgentSession(db, {
    kind: 'command',
    title: text.slice(0, 40) || '\u7a7a\u547d\u4ee4',
    input: text
  });

  addAgentEvent(db, session.id, {
    type: 'user_message',
    role: 'user',
    title: '\u7528\u6237\u8f93\u5165',
    content: text
  });

  const intent = detectIntent(text);
  addAgentEvent(db, session.id, {
    type: 'thinking',
    role: 'assistant',
    title: '\u8bc6\u522b\u610f\u56fe',
    content: intent.intent,
    metadata: intent
  });

  updateAgentSession(db, session.id, { status: 'running' });

  if (intent.intent === 'file.search') {
    return runFileSearchTurn({ db, session, query: intent.query, settings });
  }

  return runChatTurn({ db, session, input: text, settings });
}
