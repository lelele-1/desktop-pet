export function getProviderAdapterStatus(settings = {}) {
  const modelSettings = settings.model ?? {};
  const configuredBySettings = Boolean(modelSettings.api_key);
  return {
    provider: process.env.LLM_PROVIDER ?? modelSettings.provider ?? 'openai-compatible',
    base_url: process.env.LLM_BASE_URL ?? modelSettings.base_url ?? '',
    model: process.env.LLM_MODEL ?? modelSettings.model ?? '',
    api_key_configured: Boolean(process.env.LLM_API_KEY) || configuredBySettings
  };
}

export function getLlmRuntimeConfig(settings = {}) {
  const status = getProviderAdapterStatus(settings);
  return {
    ...status,
    base_url: (status.base_url || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    api_key: process.env.LLM_API_KEY ?? settings.model?.api_key ?? '',
    timeout_ms: Number(process.env.LLM_TIMEOUT_MS ?? 30000)
  };
}

export function isLlmConfigured(settings = {}) {
  const config = getLlmRuntimeConfig(settings);
  return Boolean(config.api_key && config.model && config.base_url);
}

function createLlmError(error_type, message, extra = {}) {
  return {
    ok: false,
    error_type,
    error: message,
    ...extra
  };
}

function validateLlmConfig(config) {
  const missing = [];
  if (!config.base_url) missing.push('base_url');
  if (!config.model) missing.push('model');
  if (!config.api_key) missing.push('api_key');
  if (missing.length > 0) {
    return createLlmError('config_missing', '\u6a21\u578b\u914d\u7f6e\u4e0d\u5b8c\u6574', {
      skipped: true,
      missing_fields: missing,
      hint: '\u8bf7\u5728\u8bbe\u7f6e\u91cc\u586b\u5199\u63a5\u53e3 URL\u3001\u6a21\u578b\u540d\u79f0\u548c API Key\u3002'
    });
  }

  try {
    new URL(config.base_url);
  } catch {
    return createLlmError('invalid_base_url', '\u63a5\u53e3 URL \u683c\u5f0f\u4e0d\u6b63\u786e', {
      hint: '\u63a5\u53e3 URL \u9700\u8981\u7c7b\u4f3c https://api.openai.com/v1\u3002'
    });
  }

  return null;
}

function parsePayload(rawBody) {
  if (!rawBody) return {};
  try {
    return JSON.parse(rawBody);
  } catch {
    return {};
  }
}

function isHtmlResponse(response, rawBody) {
  const contentType = response.headers.get('content-type') ?? '';
  return contentType.includes('text/html') || /^\s*<!doctype html/i.test(rawBody) || /^\s*<html/i.test(rawBody);
}

function canRetryWithV1(baseUrl) {
  return !/\/v1(?:\/)?$/i.test(baseUrl);
}

async function requestChatCompletion(config, messages, options, baseUrl) {
  return fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.api_key}`
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: options.temperature ?? 0.4,
      max_tokens: options.max_tokens ?? 700
    }),
    signal: options.signal
  });
}

function classifyHttpError(status, payload, statusText, rawBody = '') {
  const upstreamMessage = payload?.error?.message ?? payload?.message ?? statusText ?? '';
  const raw = rawBody || JSON.stringify(payload);
  if (status === 401 || status === 403) {
    return createLlmError('auth_error', 'API Key \u65e0\u6548\u6216\u6ca1\u6709\u6743\u9650', { status, upstream_message: upstreamMessage, raw_error: raw });
  }
  if (status === 404) {
    return createLlmError('model_or_endpoint_not_found', '\u6a21\u578b\u540d\u79f0\u6216\u63a5\u53e3\u5730\u5740\u4e0d\u5b58\u5728', { status, upstream_message: upstreamMessage, raw_error: raw });
  }
  if (status === 408 || status === 504) {
    return createLlmError('timeout', '\u6a21\u578b\u670d\u52a1\u54cd\u5e94\u8d85\u65f6', { status, upstream_message: upstreamMessage, raw_error: raw });
  }
  if (status === 429) {
    return createLlmError('rate_limited', '\u8bf7\u6c42\u592a\u9891\u7e41\u6216\u989d\u5ea6\u4e0d\u8db3', { status, upstream_message: upstreamMessage, raw_error: raw });
  }
  if (status >= 500) {
    return createLlmError('provider_error', '\u6a21\u578b\u670d\u52a1\u7aef\u5f02\u5e38', { status, upstream_message: upstreamMessage, raw_error: raw });
  }
  return createLlmError('http_error', `\u6a21\u578b\u63a5\u53e3\u8fd4\u56de\u9519\u8bef ${status}`, { status, upstream_message: upstreamMessage, raw_error: raw });
}

function classifyFetchError(error) {
  const name = error?.name ?? '';
  const message = error?.message ?? String(error);
  if (name === 'AbortError') {
    return createLlmError('timeout', '\u6a21\u578b\u8bf7\u6c42\u8d85\u65f6', { upstream_message: message, raw_error: error?.stack ?? message });
  }
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|network|connect|socket|TLS|certificate/i.test(message)) {
    return createLlmError('network_error', '\u65e0\u6cd5\u8fde\u63a5\u6a21\u578b\u63a5\u53e3', { upstream_message: message, raw_error: error?.stack ?? message });
  }
  return createLlmError('request_error', '\u6a21\u578b\u8bf7\u6c42\u5931\u8d25', { upstream_message: message, raw_error: error?.stack ?? message });
}

function textFromContentParts(parts) {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => {
      if (typeof part === 'string') return part;
      if (typeof part?.text === 'string') return part.text;
      if (typeof part?.content === 'string') return part.content;
      if (typeof part?.input_text === 'string') return part.input_text;
      if (typeof part?.output_text === 'string') return part.output_text;
      return '';
    })
    .filter(Boolean)
    .join('')
    .trim();
}

function extractAssistantText(payload) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) return payload.output_text.trim();

  const firstChoice = payload?.choices?.[0];
  const message = firstChoice?.message ?? {};
  const candidates = [
    message.content,
    message.text,
    firstChoice?.text,
    firstChoice?.delta?.content,
    payload?.message?.content,
    payload?.content,
    payload?.response
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    const fromParts = textFromContentParts(candidate);
    if (fromParts) return fromParts;
  }

  if (Array.isArray(payload?.output)) {
    const outputText = payload.output
      .map((item) => {
        if (typeof item?.content === 'string') return item.content;
        const fromParts = textFromContentParts(item?.content);
        if (fromParts) return fromParts;
        if (typeof item?.text === 'string') return item.text;
        return '';
      })
      .filter(Boolean)
      .join('')
      .trim();
    if (outputText) return outputText;
  }

  return '';
}

function classifyEmptyResponse(payload, config, rawBody = '') {
  const choice = payload?.choices?.[0] ?? {};
  const finishReason = choice.finish_reason ?? choice.finishReason ?? payload?.finish_reason ?? '';
  const message = choice.message ?? {};
  const hasToolCalls = Array.isArray(message.tool_calls) && message.tool_calls.length > 0;
  const hasReasoning = Boolean(message.reasoning_content || message.reasoning || payload?.reasoning);
  const snapshot = (rawBody || JSON.stringify(payload)).slice(0, 2000);

  if (finishReason === 'length') {
    return createLlmError('output_truncated', '\u6a21\u578b\u8f93\u51fa\u88ab\u622a\u65ad\uff0c\u6ca1\u6709\u4ea7\u751f\u53ef\u663e\u793a\u5185\u5bb9', {
      model: payload.model ?? config.model,
      finish_reason: finishReason,
      upstream_message: snapshot,
      raw_error: snapshot
    });
  }
  if (finishReason === 'content_filter') {
    return createLlmError('content_filtered', '\u6a21\u578b\u8f93\u51fa\u88ab\u5185\u5bb9\u7b56\u7565\u62e6\u622a', {
      model: payload.model ?? config.model,
      finish_reason: finishReason,
      upstream_message: snapshot,
      raw_error: snapshot
    });
  }
  if (hasToolCalls) {
    return createLlmError('tool_call_only', '\u6a21\u578b\u53ea\u8fd4\u56de\u4e86\u5de5\u5177\u8c03\u7528\uff0c\u6ca1\u6709\u76f4\u63a5\u56de\u590d\u5185\u5bb9', {
      model: payload.model ?? config.model,
      finish_reason: finishReason,
      upstream_message: snapshot,
      raw_error: snapshot
    });
  }
  if (hasReasoning) {
    return createLlmError('reasoning_without_content', '\u6a21\u578b\u53ea\u8fd4\u56de\u4e86\u63a8\u7406\u5185\u5bb9\uff0c\u6ca1\u6709\u6700\u7ec8\u56de\u590d', {
      model: payload.model ?? config.model,
      finish_reason: finishReason,
      upstream_message: snapshot,
      raw_error: snapshot
    });
  }

  return createLlmError('empty_response', '\u6a21\u578b\u8fd4\u56de\u4e86\u7a7a\u5185\u5bb9', {
    model: payload.model ?? config.model,
    finish_reason: finishReason,
    upstream_message: snapshot,
    raw_error: snapshot
  });
}

function classifyInvalidEndpoint(response, rawBody, baseUrl) {
  return createLlmError('invalid_endpoint_response', '接口返回了网页 HTML，不是模型 JSON 响应', {
    status: response.status,
    upstream_message: `base_url=${baseUrl}`,
    raw_error: rawBody
  });
}

export async function callChatCompletion(settings, messages, options = {}) {
  const config = getLlmRuntimeConfig(settings);
  const configError = validateLlmConfig(config);
  if (configError) return configError;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeout_ms);
  try {
    let usedBaseUrl = config.base_url;
    let response = await requestChatCompletion(config, messages, { ...options, signal: controller.signal }, usedBaseUrl);

    const rawBody = await response.text().catch(() => '');
    if (response.ok && isHtmlResponse(response, rawBody) && canRetryWithV1(config.base_url)) {
      usedBaseUrl = `${config.base_url}/v1`;
      response = await requestChatCompletion(config, messages, { ...options, signal: controller.signal }, usedBaseUrl);
      const retryRawBody = await response.text().catch(() => '');
      const retryPayload = parsePayload(retryRawBody);
      if (!response.ok) return classifyHttpError(response.status, retryPayload, response.statusText, retryRawBody);
      if (isHtmlResponse(response, retryRawBody)) return classifyInvalidEndpoint(response, retryRawBody, usedBaseUrl);
      const retryText = extractAssistantText(retryPayload);
      if (!retryText) return classifyEmptyResponse(retryPayload, config, retryRawBody);
      return {
        ok: true,
        model: retryPayload.model ?? config.model,
        text: retryText,
        usage: retryPayload.usage ?? null
      };
    }

    const payload = parsePayload(rawBody);
    if (!response.ok) {
      return classifyHttpError(response.status, payload, response.statusText, rawBody);
    }
    if (isHtmlResponse(response, rawBody)) return classifyInvalidEndpoint(response, rawBody, usedBaseUrl);

    const text = extractAssistantText(payload);
    if (!text) return classifyEmptyResponse(payload, config, rawBody);

    return {
      ok: true,
      model: payload.model ?? config.model,
      text,
      usage: payload.usage ?? null
    };
  } catch (error) {
    return classifyFetchError(error);
  } finally {
    clearTimeout(timeout);
  }
}

