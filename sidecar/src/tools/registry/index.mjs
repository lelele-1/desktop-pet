const tools = new Map();

export function registerTool(tool) {
  tools.set(tool.name, {
    enabled: true,
    risk_level: 'low',
    ...tool
  });
}

export function listTools() {
  return [...tools.values()];
}

registerTool({
  name: 'health.check',
  description: '检查 sidecar 是否可用',
  risk_level: 'low',
  enabled: true
});

