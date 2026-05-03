export function createSession({ kind = 'system', title = '未命名任务' } = {}) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    kind,
    status: 'created',
    title,
    created_at: now,
    updated_at: now
  };
}

