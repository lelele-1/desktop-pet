function cleanQuery(value = '') {
  return String(value ?? '')
    .trim()
    .replace(/^[:?,??\s]+/, '')
    .trim();
}

export function detectIntent(input = '') {
  const text = String(input ?? '').trim();
  if (!text) {
    return { intent: 'chat.reply', confidence: 1, query: '', needs_confirmation: false };
  }

  const compact = text.replace(/\s+/g, '');
  const filePrefixes = [
    '\u627e\u6587\u4ef6',
    '\u641c\u7d22\u6587\u4ef6',
    '\u67e5\u627e\u6587\u4ef6',
    '\u5e2e\u6211\u627e\u6587\u4ef6',
    '\u5e2e\u6211\u627e\u4e00\u4e0b\u6587\u4ef6',
    '\u627e\u4e00\u4e0b\u6587\u4ef6'
  ];
  for (const prefix of filePrefixes) {
    if (compact.startsWith(prefix)) {
      const query = cleanQuery(compact.slice(prefix.length));
      if (query) {
        return { intent: 'file.search', confidence: 0.96, query, needs_confirmation: false };
      }
    }
  }

  const loosePatterns = [
    /^\u627e\u6587\u4ef6\s*(.+)$/,
    /^\u641c\u7d22\u6587\u4ef6\s*(.+)$/,
    /^\u67e5\u627e\u6587\u4ef6\s*(.+)$/,
    /^\u5e2e\u6211\u627e(?:\u4e00\u4e0b)?(?:\u6587\u4ef6)?\s+(.+)$/,
    /^\u627e\u4e00\u4e0b(?:\u6587\u4ef6)?\s+(.+)$/
  ];
  for (const pattern of loosePatterns) {
    const match = text.match(pattern);
    const query = cleanQuery(match?.[1]);
    if (query) {
      return { intent: 'file.search', confidence: 0.92, query, needs_confirmation: false };
    }
  }

  return {
    intent: 'chat.reply',
    confidence: 0.75,
    query: text,
    needs_confirmation: false
  };
}

export function createIntentResult(input = '') {
  return detectIntent(input);
}
