/**
 * Provider-independent LLM client (Gemini, Groq, OpenRouter) built on fetch.
 * - Timeouts via AbortController, bounded retries with jitter
 * - Concurrency limiting (semaphore), tiny TTL cache, usage counters
 * - Never reports "configured" unless an API key actually exists
 */
export type ProviderName = 'gemini' | 'groq' | 'openrouter' | 'none';

export interface LLMConfig {
  provider: ProviderName;
  model?: string;
  keys: { gemini?: string; groq?: string; openrouter?: string };
  timeoutMs: number;
  maxRetries: number;
  concurrency: number;
}

export interface LLMRequest {
  system: string;
  user: string;
  /** Ask the provider for a JSON object response. */
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /** Cache key: identical keys within ttl reuse the answer (e.g. repeated questions). */
  cacheKey?: string;
  cacheTtlMs?: number;
}

export interface LLMResult { text: string; provider: ProviderName; model: string; latencyMs: number; cached: boolean }

export interface LLMStats {
  provider: ProviderName; model: string; configured: boolean;
  requests: number; failures: number; timeouts: number; cacheHits: number;
  promptChars: number; completionChars: number; lastError: string | null; lastSuccessAt: string | null; avgLatencyMs: number;
}

const DEFAULT_MODELS: Record<Exclude<ProviderName, 'none'>, string> = {
  gemini: 'gemini-2.0-flash',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'meta-llama/llama-3.3-70b-instruct',
};

export class LLMError extends Error {
  constructor(message: string, public readonly kind: 'not_configured' | 'timeout' | 'http' | 'parse', public readonly status?: number) {
    super(message);
  }
}

class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  constructor(private max: number) {}
  async acquire(): Promise<() => void> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    return () => {
      this.active--;
      this.queue.shift()?.();
    };
  }
}

export class LLMService {
  private sem: Semaphore;
  private cache = new Map<string, { exp: number; value: LLMResult }>();
  private stats = { requests: 0, failures: 0, timeouts: 0, cacheHits: 0, promptChars: 0, completionChars: 0, lastError: null as string | null, lastSuccessAt: null as string | null, latencySum: 0, latencyN: 0 };

  constructor(private cfg: LLMConfig) {
    this.sem = new Semaphore(Math.max(1, cfg.concurrency));
  }

  get model(): string {
    if (this.cfg.provider === 'none') return 'none';
    return this.cfg.model || DEFAULT_MODELS[this.cfg.provider];
  }

  get apiKey(): string | undefined {
    return this.cfg.provider === 'none' ? undefined : this.cfg.keys[this.cfg.provider];
  }

  /** True only when a provider is selected AND its key is present. */
  get configured(): boolean {
    return !!this.apiKey && this.apiKey.length > 8;
  }

  getStats(): LLMStats {
    const s = this.stats;
    return {
      provider: this.cfg.provider, model: this.model, configured: this.configured,
      requests: s.requests, failures: s.failures, timeouts: s.timeouts, cacheHits: s.cacheHits,
      promptChars: s.promptChars, completionChars: s.completionChars, lastError: s.lastError, lastSuccessAt: s.lastSuccessAt,
      avgLatencyMs: s.latencyN ? Math.round(s.latencySum / s.latencyN) : 0,
    };
  }

  async generate(req: LLMRequest): Promise<LLMResult> {
    if (!this.configured) throw new LLMError('No AI provider API key configured', 'not_configured');
    if (req.cacheKey) {
      const hit = this.cache.get(req.cacheKey);
      if (hit && hit.exp > Date.now()) {
        this.stats.cacheHits++;
        return { ...hit.value, cached: true };
      }
    }
    const release = await this.sem.acquire();
    try {
      let lastErr: unknown;
      for (let attempt = 0; attempt <= this.cfg.maxRetries; attempt++) {
        const started = Date.now();
        try {
          this.stats.requests++;
          this.stats.promptChars += req.system.length + req.user.length;
          const text = await this.call(req, req.timeoutMs ?? this.cfg.timeoutMs);
          const latencyMs = Date.now() - started;
          this.stats.completionChars += text.length;
          this.stats.lastSuccessAt = new Date().toISOString();
          this.stats.latencySum += latencyMs;
          this.stats.latencyN++;
          const value: LLMResult = { text, provider: this.cfg.provider, model: this.model, latencyMs, cached: false };
          if (req.cacheKey) {
            this.cache.set(req.cacheKey, { exp: Date.now() + (req.cacheTtlMs ?? 15_000), value });
            if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value as string);
          }
          return value;
        } catch (err) {
          lastErr = err;
          this.stats.failures++;
          if (err instanceof LLMError && err.kind === 'timeout') this.stats.timeouts++;
          this.stats.lastError = (err as Error).message.slice(0, 200);
          const retryable = err instanceof LLMError && (err.kind === 'timeout' || (err.kind === 'http' && (err.status === 429 || (err.status ?? 0) >= 500)));
          if (!retryable || attempt === this.cfg.maxRetries) break;
          await new Promise((r) => setTimeout(r, 200 * 2 ** attempt + Math.random() * 150));
        }
      }
      throw lastErr;
    } finally {
      release();
    }
  }

  /** JSON helper: extracts the first JSON object from the model output and parses it. */
  async generateJson<T>(req: LLMRequest): Promise<{ data: T; result: LLMResult }> {
    const result = await this.generate({ ...req, json: true });
    const m = result.text.match(/\{[\s\S]*\}/);
    if (!m) throw new LLMError('Model did not return JSON', 'parse');
    try {
      return { data: JSON.parse(m[0]) as T, result };
    } catch {
      throw new LLMError('Model returned malformed JSON', 'parse');
    }
  }

  private async call(req: LLMRequest, timeoutMs: number): Promise<string> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const { url, init, extract } = this.buildRequest(req, ctrl.signal);
      const res = await fetch(url, init);
      if (!res.ok) throw new LLMError(`${this.cfg.provider} HTTP ${res.status}`, 'http', res.status);
      const body = (await res.json()) as unknown;
      const text = extract(body);
      if (!text) throw new LLMError('Empty model response', 'parse');
      return text.trim();
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new LLMError(`${this.cfg.provider} timed out after ${timeoutMs}ms`, 'timeout');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private buildRequest(req: LLMRequest, signal: AbortSignal) {
    const maxTokens = req.maxTokens ?? 300;
    const temperature = req.temperature ?? 0.4;
    const key = this.apiKey as string;
    if (this.cfg.provider === 'gemini') {
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`,
        init: {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: req.system }] },
            contents: [{ role: 'user', parts: [{ text: req.user }] }],
            generationConfig: { maxOutputTokens: maxTokens, temperature, ...(req.json ? { responseMimeType: 'application/json' } : {}) },
          }),
        } as RequestInit,
        extract: (b: any) => b?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') as string,
      };
    }
    const openaiStyle = (url: string, extraHeaders: Record<string, string> = {}) => ({
      url,
      init: {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, ...extraHeaders },
        body: JSON.stringify({
          model: this.model, max_tokens: maxTokens, temperature,
          messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
          ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        }),
      } as RequestInit,
      extract: (b: any) => b?.choices?.[0]?.message?.content as string,
    });
    if (this.cfg.provider === 'groq') return openaiStyle('https://api.groq.com/openai/v1/chat/completions');
    return openaiStyle('https://openrouter.ai/api/v1/chat/completions', { 'x-title': 'CricFlux' });
  }
}

export function configFromEnv(env: Record<string, string | undefined>): LLMConfig {
  const p = (env.AI_PROVIDER ?? 'none').toLowerCase();
  const provider: ProviderName = p === 'gemini' || p === 'groq' || p === 'openrouter' ? p : 'none';
  return {
    provider,
    model: env.AI_MODEL || undefined,
    keys: { gemini: env.GEMINI_API_KEY || undefined, groq: env.GROQ_API_KEY || undefined, openrouter: env.OPENROUTER_API_KEY || undefined },
    timeoutMs: Number(env.AI_TIMEOUT_MS ?? 5000),
    maxRetries: Number(env.AI_MAX_RETRIES ?? 1),
    concurrency: Number(env.AI_CONCURRENCY ?? 4),
  };
}
