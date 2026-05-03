export function getProviderAdapterStatus() {
  return {
    provider: 'openai-compatible',
    base_url: process.env.LLM_BASE_URL ?? '',
    model: process.env.LLM_MODEL ?? '',
    api_key_configured: Boolean(process.env.LLM_API_KEY)
  };
}

