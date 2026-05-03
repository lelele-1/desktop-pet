import { randomUUID } from 'node:crypto';

export function createSession({ kind = 'command', title = '?????', input = '' } = {}) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    kind,
    status: 'created',
    title,
    input,
    summary: {},
    created_at: now,
    updated_at: now,
    completed_at: null
  };
}

export function createAgentSession(db, data = {}) {
  const session = createSession(data);
  db.prepare(`
    INSERT INTO agent_sessions (
      id, kind, status, title, input, summary_json, created_at, updated_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    session.id,
    session.kind,
    session.status,
    session.title,
    session.input,
    JSON.stringify(session.summary),
    session.created_at,
    session.updated_at,
    session.completed_at
  );
  return session;
}

export function updateAgentSession(db, id, patch = {}) {
  const current = getAgentSession(db, id);
  if (!current) return null;
  const next = {
    ...current,
    ...patch,
    summary: patch.summary ?? current.summary ?? {},
    updated_at: new Date().toISOString()
  };
  db.prepare(`
    UPDATE agent_sessions
    SET status = ?, title = ?, input = ?, summary_json = ?, updated_at = ?, completed_at = ?
    WHERE id = ?
  `).run(
    next.status,
    next.title,
    next.input,
    JSON.stringify(next.summary ?? {}),
    next.updated_at,
    next.completed_at ?? null,
    id
  );
  return next;
}

export function addAgentEvent(db, sessionId, event = {}) {
  const now = new Date().toISOString();
  const row = {
    id: event.id ?? randomUUID(),
    session_id: sessionId,
    type: event.type ?? 'event',
    role: event.role ?? 'system',
    title: event.title ?? '',
    content: event.content ?? '',
    metadata: event.metadata ?? {},
    created_at: event.created_at ?? now
  };
  db.prepare(`
    INSERT INTO agent_events (
      id, session_id, type, role, title, content, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.session_id,
    row.type,
    row.role,
    row.title,
    row.content,
    JSON.stringify(row.metadata),
    row.created_at
  );
  return row;
}

export function getAgentSession(db, id) {
  const row = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(id);
  if (!row) return null;
  return {
    ...row,
    summary: JSON.parse(row.summary_json || '{}')
  };
}

export function getAgentEvents(db, sessionId) {
  return db.prepare(`
    SELECT * FROM agent_events
    WHERE session_id = ?
    ORDER BY created_at ASC
  `).all(sessionId).map((row) => ({
    ...row,
    metadata: JSON.parse(row.metadata_json || '{}')
  }));
}
