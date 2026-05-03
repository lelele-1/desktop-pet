export function createSystemEvent(title, metadata = {}) {
  return {
    type: 'system',
    source: 'system',
    title,
    metadata,
    privacy_level: 'normal'
  };
}

