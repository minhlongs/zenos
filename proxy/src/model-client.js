'use strict';

const { executeWithFailover } = require('./failover');

const MODEL_PROFILES = [
  {
    key: 'local_lmstudio',
    title: 'Local LLM (LM Studio / Apple Silicon)',
    kind: 'local_model',
    endpointPath: '/v1/chat/completions',
    defaultModel: 'qwen2.5-coder-14b'
  },
  {
    key: 'anthropic_compat',
    title: 'Anthropic-Compatible Local Proxy',
    kind: 'local_model',
    endpointPath: '/v1/chat/completions',
    defaultModel: 'local-llm'
  }
];

function resolveProfile(key = 'local_lmstudio') {
  const found = MODEL_PROFILES.find((p) => p.key === key);
  if (!found) throw new Error(`Unknown model profile: ${key}`);
  return found;
}

class ModelClientNotConfiguredError extends Error {
  constructor(message = 'ModelClient is not configured for production execution') {
    super(message);
    this.name = 'ModelClientNotConfiguredError';
    this.statusCode = 503;
  }
}

class ModelClient {
  constructor(options = {}) {
    this.upstreamUrls = Array.isArray(options.upstreamUrls) && options.upstreamUrls.length > 0
      ? options.upstreamUrls
      : ['http://127.0.0.1:1234'];
    this.profile = resolveProfile(options.profile || 'local_lmstudio');
    this.defaultModel = options.defaultModel || this.profile.defaultModel;
    this.timeoutMs = options.timeoutMs || 30000;
  }

  async createChatCompletion({ model, messages, temperature = 0.2, maxTokens = 2048 } = {}) {
    const payload = {
      model: model || this.defaultModel,
      messages: messages || [],
      temperature,
      max_tokens: maxTokens,
      stream: false
    };

    return executeWithFailover(this.upstreamUrls, async (baseUrl) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(`${baseUrl.replace(/\/$/, '')}${this.profile.endpointPath}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        if (!res.ok) {
          const err = new Error(`Upstream model error: HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    });
  }

  async chatCompletion(params = {}) {
    const data = await this.createChatCompletion(params);
    return data?.choices?.[0]?.message?.content || '';
  }
}

module.exports = {
  MODEL_PROFILES,
  resolveProfile,
  ModelClient,
  ModelClientNotConfiguredError
};
