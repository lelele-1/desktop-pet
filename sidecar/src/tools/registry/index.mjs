import { searchFiles } from '../files/index.mjs';

const tools = new Map();

export function registerTool(tool) {
  if (!tool?.name) throw new Error('tool.name is required');
  tools.set(tool.name, {
    enabled: true,
    risk_level: 'low',
    input_schema: {},
    output_schema: {},
    execute: async () => ({}),
    ...tool
  });
}

export function getTool(name) {
  return tools.get(name) ?? null;
}

export function listTools() {
  return [...tools.values()].map(({ execute, ...tool }) => tool);
}

export async function executeTool(name, input, context = {}) {
  const tool = getTool(name);
  if (!tool) throw new Error(`tool not found: ${name}`);
  if (tool.enabled === false) throw new Error(`tool disabled: ${name}`);

  const started_at = new Date().toISOString();
  const output = await tool.execute(input ?? {}, context);
  return {
    tool: name,
    risk_level: tool.risk_level,
    started_at,
    finished_at: new Date().toISOString(),
    input: input ?? {},
    output
  };
}

registerTool({
  name: 'health.check',
  description: '?? sidecar ????',
  risk_level: 'low',
  enabled: true,
  execute: async () => ({ ok: true })
});

registerTool({
  name: 'file.search',
  description: '?????????????????',
  risk_level: 'low',
  enabled: true,
  input_schema: {
    query: 'string',
    roots: 'string[]',
    maxResults: 'number'
  },
  output_schema: {
    results: 'FileSearchResult[]'
  },
  execute: async ({ query, roots, maxResults }) => ({
    results: searchFiles({ query, roots, maxResults: maxResults ?? 20 })
  })
});
