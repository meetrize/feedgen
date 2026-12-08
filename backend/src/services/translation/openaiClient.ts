import axios from 'axios';
import {
  chunkArray,
  mapWithConcurrency,
  normalizeBatchText,
  parseTranslatedJsonArray,
} from './batchUtils';
import {
  getEffectiveTranslationConfig,
  type TranslationConfig,
} from './translationConfig';

const DEFAULT_BASE_URL = 'http://192.168.31.60:3921/v1';
const DEFAULT_MODEL = 'bridge__deepseek';
const MAX_TEXT_LENGTH = 8000;
/** 远程桥（如 DeepSeek 网页）默认串行 + 8s 间隔；本机 Ollama 另走高速路径 */
const DEFAULT_REMOTE_CONCURRENCY = 1;
const DEFAULT_REMOTE_MIN_INTERVAL_MS = 8000;
const DEFAULT_LOCAL_CONCURRENCY = 4;
const DEFAULT_LOCAL_MIN_INTERVAL_MS = 0;
const DEFAULT_LOCAL_GATEWAY_CONCURRENCY = 6;
/** Ollama 等小模型 JSON 批量易漏项，默认每批 5 条 */
const DEFAULT_OLLAMA_BATCH_SIZE = 5;
/** 本机/局域网网关（如 3065）能力更强，默认每批 20 条 */
const DEFAULT_LOCAL_GATEWAY_BATCH_SIZE = 20;
/**
 * 带长 reasoning 的免费/思考模型（如 hy4flash-free）：
 * 大批次易把 max_tokens 耗在 thinking 上导致 JSON 截断，改用小批。
 */
const DEFAULT_THINKING_BATCH_SIZE = 8;
const MAX_RETRIES_ON_RATE_LIMIT = 4;

type QueueItem = {
  run: () => Promise<void>;
};

class OpenAiRateLimiter {
  private active = 0;
  private queue: QueueItem[] = [];
  private lastStartedAt = 0;
  private wakeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly concurrency: number,
    private readonly minIntervalMs: number,
  ) {}

  schedule<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const item: QueueItem = {
        run: async () => {
          this.active += 1;
          this.lastStartedAt = Date.now();
          try {
            resolve(await fn());
          } catch (err) {
            reject(err);
          } finally {
            this.active -= 1;
            this.pump();
          }
        },
      };
      this.queue.push(item);
      this.pump();
    });
  }

  private pump(): void {
    if (this.active >= this.concurrency) return;
    const next = this.queue[0];
    if (!next) return;

    const wait = Math.max(0, this.minIntervalMs - (Date.now() - this.lastStartedAt));
    if (wait > 0) {
      if (this.wakeTimer) return;
      this.wakeTimer = setTimeout(() => {
        this.wakeTimer = null;
        this.pump();
      }, wait);
      return;
    }

    this.queue.shift();
    void next.run();
  }
}

function envNumber(name: string): number | null {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) ? raw : null;
}

function parseEndpoint(baseUrl: string): { host: string; port: string } | null {
  const raw = String(baseUrl || '').trim();
  if (!raw) return null;
  try {
    const u = new URL(raw.includes('://') ? raw : `http://${raw}`);
    return {
      host: (u.hostname || '').toLowerCase(),
      port: u.port || (u.protocol === 'https:' ? '443' : '80'),
    };
  } catch {
    return null;
  }
}

/** 本机 / 局域网 Ollama 或同类 OpenAI 兼容端点：无需远程桥那套严限流 */
export function isLocalOpenAiCompatibleEndpoint(baseUrl: string): boolean {
  const raw = String(baseUrl || '').trim();
  if (!raw) return false;
  const parsed = parseEndpoint(raw);
  if (!parsed) {
    return /localhost|127\.0\.0\.1|0\.0\.0\.0|::1|11434/i.test(raw);
  }
  const { host, port } = parsed;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'host.docker.internal'
  ) {
    return true;
  }
  if (port === '11434') return true;
  // 常见私网段（家里的 Ollama / 局域网桥）
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) return true;
  return false;
}

/** Ollama 默认端口：小模型，需更小批次 */
export function isOllamaOpenAiEndpoint(baseUrl: string): boolean {
  const parsed = parseEndpoint(baseUrl);
  if (!parsed) return /11434/.test(String(baseUrl || ''));
  return parsed.port === '11434';
}

function buildLimiter(kind: 'local' | 'remote' | 'local_gateway'): OpenAiRateLimiter {
  // 远程桥（DeepSeek 等）的 OPENAI_TRANSLATE_* 不能套用到本机 Ollama，否则会被 8s 间隔拖死
  if (kind === 'local' || kind === 'local_gateway') {
    const envConc = envNumber('OPENAI_TRANSLATE_LOCAL_CONCURRENCY');
    const envInterval = envNumber('OPENAI_TRANSLATE_LOCAL_MIN_INTERVAL_MS');
    const defaultConc =
      kind === 'local_gateway' ? DEFAULT_LOCAL_GATEWAY_CONCURRENCY : DEFAULT_LOCAL_CONCURRENCY;
    const concurrency = Math.max(
      1,
      Math.min(12, envConc && envConc > 0 ? Math.floor(envConc) : defaultConc),
    );
    const minIntervalMs = Math.max(
      0,
      envInterval != null && envInterval >= 0 ? Math.floor(envInterval) : DEFAULT_LOCAL_MIN_INTERVAL_MS,
    );
    console.log(
      `[OpenAiTranslate] ${kind === 'local_gateway' ? '本机网关' : '本机Ollama'}限流: concurrency=${concurrency} minIntervalMs=${minIntervalMs}`,
    );
    return new OpenAiRateLimiter(concurrency, minIntervalMs);
  }
  const envConc = envNumber('OPENAI_TRANSLATE_CONCURRENCY');
  const envInterval = envNumber('OPENAI_TRANSLATE_MIN_INTERVAL_MS');
  const concurrency = Math.max(
    1,
    Math.min(3, envConc && envConc > 0 ? Math.floor(envConc) : DEFAULT_REMOTE_CONCURRENCY),
  );
  const minIntervalMs = Math.max(
    0,
    envInterval != null && envInterval >= 0 ? Math.floor(envInterval) : DEFAULT_REMOTE_MIN_INTERVAL_MS,
  );
  console.log(
    `[OpenAiTranslate] 远程端点限流: concurrency=${concurrency} minIntervalMs=${minIntervalMs}`,
  );
  return new OpenAiRateLimiter(concurrency, minIntervalMs);
}

const localOllamaRateLimiter = buildLimiter('local');
const localGatewayRateLimiter = buildLimiter('local_gateway');
const remoteRateLimiter = buildLimiter('remote');

function getRateLimiter(baseUrl: string): OpenAiRateLimiter {
  if (!isLocalOpenAiCompatibleEndpoint(baseUrl)) return remoteRateLimiter;
  return isOllamaOpenAiEndpoint(baseUrl) ? localOllamaRateLimiter : localGatewayRateLimiter;
}

/**
 * Hy4 系列可用 reasoning_effort=none 关闭思考（实测 hy4flash-free 有效）。
 * 可用 OPENAI_TRANSLATE_REASONING_EFFORT 覆盖（如 high / none）。
 */
export function supportsOpenAiReasoningEffortNone(model: string): boolean {
  const id = String(model || '').trim().toLowerCase();
  if (!id) return false;
  return /hy4|hunyuan/.test(id);
}

/** 会强制长思考且无法可靠关闭时，才缩小批次 */
export function isThinkingHeavyOpenAiModel(model: string): boolean {
  const id = String(model || '').trim().toLowerCase();
  if (!id) return false;
  // Hy4 默认走 reasoning_effort=none，不再当重思考模型
  if (supportsOpenAiReasoningEffortNone(id)) return false;
  return /thinking|reasoner|r1\b/.test(id);
}

function resolveReasoningEffort(model: string): string | null {
  const env = String(process.env.OPENAI_TRANSLATE_REASONING_EFFORT || '')
    .trim()
    .toLowerCase();
  if (env) return env;
  if (supportsOpenAiReasoningEffortNone(model)) return 'none';
  return null;
}

function withReasoningControls(
  body: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  const effort = resolveReasoningEffort(model);
  if (!effort) return body;
  return {
    ...body,
    reasoning_effort: effort,
  };
}

function getLocalBatchSize(baseUrl: string, model?: string): number {
  const env = envNumber('OPENAI_TRANSLATE_LOCAL_BATCH_SIZE');
  if (env != null && env > 0) return Math.min(40, Math.max(1, Math.floor(env)));
  if (isOllamaOpenAiEndpoint(baseUrl)) return DEFAULT_OLLAMA_BATCH_SIZE;
  if (model && isThinkingHeavyOpenAiModel(model)) return DEFAULT_THINKING_BATCH_SIZE;
  // 本机网关（3065 等）非思考模型走大批次
  return DEFAULT_LOCAL_GATEWAY_BATCH_SIZE;
}

function resolveBatchMaxTokens(opts: {
  local: boolean;
  thinking: boolean;
  textCount: number;
}): number {
  const n = Math.max(1, opts.textCount);
  if (opts.thinking) {
    // thinking 常占 2k~4k，需给 JSON 正文留足空间
    return Math.min(16384, Math.max(6144, n * 700));
  }
  if (opts.local) {
    return Math.min(8192, Math.max(1024, n * 180));
  }
  return Math.min(8192, Math.max(2048, n * 180));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function resolveOpenAiBaseUrl(config: TranslationConfig): string {
  return (
    String(config.baseUrl || process.env.OPENAI_TRANSLATE_BASE_URL || DEFAULT_BASE_URL)
      .trim()
      .replace(/\/+$/, '') || DEFAULT_BASE_URL
  );
}

export function resolveOpenAiApiKey(config: TranslationConfig): string {
  return String(config.secretKey || process.env.OPENAI_TRANSLATE_API_KEY || '').trim();
}

export function resolveOpenAiModel(config: TranslationConfig): string {
  return (
    String(config.secretId || process.env.OPENAI_TRANSLATE_MODEL || DEFAULT_MODEL).trim() ||
    DEFAULT_MODEL
  );
}

function buildPrompt(text: string): string {
  return [
    'You are a professional translator.',
    'Translate the following English text into Simplified Chinese.',
    'Rules:',
    '- Output ONLY the Chinese translation',
    '- Do not add explanations, notes, labels, or quotation marks',
    '- Keep the original meaning and tone',
    '',
    'Text:',
    text,
  ].join('\n');
}

function buildBatchPrompt(texts: string[]): string {
  return [
    'You are a professional translator.',
    'Translate each English string into Simplified Chinese.',
    'Input is a JSON array of strings.',
    'Rules:',
    '- Output ONLY a JSON array of Chinese strings',
    '- Keep the same length and order as the input',
    '- Do not add explanations, markdown fences, or extra keys',
    '- Keep the original meaning and tone',
    '',
    'Input:',
    JSON.stringify(texts),
  ].join('\n');
}

function extractTranslatedText(payload: any): string {
  const message = payload?.choices?.[0]?.message;
  const content = message?.content;
  if (typeof content === 'string' && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
    if (joined) return joined;
  }
  // 部分网关（model=auto）可能把正文放在 reasoning_content
  const reasoning = message?.reasoning_content;
  if (typeof reasoning === 'string' && reasoning.trim()) {
    const fenced = reasoning.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]?.trim()) return fenced[1].trim();
    const bracket = reasoning.match(/\[[\s\S]*\]/);
    if (bracket?.[0]) return bracket[0].trim();
    // 单条翻译：取最后一行非空文本作为兜底
    const lines = reasoning
      .split('\n')
      .map((line: string) => line.trim())
      .filter(Boolean);
    if (lines.length) return lines[lines.length - 1]!;
  }
  return '';
}

function isRateLimitError(status: number, message: string): boolean {
  if (status === 429) return true;
  return /queue full|rate.?limit|too many requests|限流|频率/i.test(message);
}

async function translateOnce(config: TranslationConfig, text: string): Promise<string> {
  const baseUrl = resolveOpenAiBaseUrl(config);
  const apiKey = resolveOpenAiApiKey(config);
  const model = resolveOpenAiModel(config);
  if (!apiKey) {
    throw new Error('请先在设置页配置 OpenAI 兼容 API Key，或设置环境变量 OPENAI_TRANSLATE_API_KEY');
  }
  if (!baseUrl) {
    throw new Error('OpenAI 兼容接口地址不能为空');
  }

  const thinking = isThinkingHeavyOpenAiModel(model);
  const url = `${baseUrl}/chat/completions`;
  let response;
  try {
    response = await axios.post(
      url,
      withReasoningControls(
        {
          model,
          messages: [{ role: 'user', content: buildPrompt(text) }],
          temperature: 0.1,
          max_tokens: thinking ? 4096 : 2048,
        },
        model,
      ),
      {
        timeout: thinking ? 120000 : 60000,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        validateStatus: () => true,
        proxy: false,
      },
    );
  } catch (err: any) {
    throw new Error(`无法连接 OpenAI 兼容翻译服务（${baseUrl}）：${err?.message || err}`);
  }

  const status = response.status;
  const payload = response.data;
  if (status < 200 || status >= 300) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      (typeof payload === 'string' ? payload : '') ||
      `HTTP ${status}`;
    const err = new Error(`OpenAI 兼容翻译失败：${message}`);
    (err as any).statusCode = status;
    (err as any).rateLimited = isRateLimitError(status, String(message));
    throw err;
  }

  const translated = extractTranslatedText(payload);
  if (!translated) {
    throw new Error('OpenAI 兼容翻译返回空结果');
  }
  return translated;
}

async function translateChunk(config: TranslationConfig, text: string): Promise<string> {
  const limiter = getRateLimiter(resolveOpenAiBaseUrl(config));
  return limiter.schedule(async () => {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < MAX_RETRIES_ON_RATE_LIMIT; attempt += 1) {
      try {
        return await translateOnce(config, text);
      } catch (err: any) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (err?.rateLimited && attempt < MAX_RETRIES_ON_RATE_LIMIT - 1) {
          const backoff = 4000 * (attempt + 1);
          console.warn(
            `[OpenAiTranslate] 限流/队列满，${backoff}ms 后重试 (${attempt + 1}/${MAX_RETRIES_ON_RATE_LIMIT - 1})`,
          );
          await sleep(backoff);
          continue;
        }
        throw lastError;
      }
    }
    throw lastError || new Error('OpenAI 兼容翻译失败');
  });
}

export async function openaiTranslateEnToZh(config: TranslationConfig, text: string): Promise<string> {
  const normalized = normalizeText(text);
  if (!normalized) return '';

  const chunks: string[] = [];
  let remaining = normalized;
  while (remaining.length > 0) {
    const chunk = remaining.slice(0, MAX_TEXT_LENGTH);
    remaining = remaining.slice(MAX_TEXT_LENGTH);
    chunks.push(await translateChunk(config, chunk));
  }
  return chunks.join('');
}

async function translateBatchOnce(config: TranslationConfig, texts: string[]): Promise<string[]> {
  const baseUrl = resolveOpenAiBaseUrl(config);
  const apiKey = resolveOpenAiApiKey(config);
  const model = resolveOpenAiModel(config);
  if (!apiKey) {
    throw new Error('请先在设置页配置 OpenAI 兼容 API Key，或设置环境变量 OPENAI_TRANSLATE_API_KEY');
  }
  if (!baseUrl) {
    throw new Error('OpenAI 兼容接口地址不能为空');
  }

  const url = `${baseUrl}/chat/completions`;
  const local = isLocalOpenAiCompatibleEndpoint(baseUrl);
  const thinking = isThinkingHeavyOpenAiModel(model);
  let response;
  try {
    response = await axios.post(
      url,
      withReasoningControls(
        {
          model,
          messages: [{ role: 'user', content: buildBatchPrompt(texts) }],
          temperature: 0.1,
          // 未关闭思考时，max_tokens 过小会导致 JSON 被 reasoning 截断
          max_tokens: resolveBatchMaxTokens({
            local,
            thinking,
            textCount: texts.length,
          }),
        },
        model,
      ),
      {
        timeout: thinking ? 180000 : local ? 90000 : 120000,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        validateStatus: () => true,
        // 避免系统代理把 localhost 拐走
        proxy: false,
      },
    );
  } catch (err: any) {
    throw new Error(`无法连接 OpenAI 兼容翻译服务（${baseUrl}）：${err?.message || err}`);
  }

  const status = response.status;
  const payload = response.data;
  if (status < 200 || status >= 300) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      (typeof payload === 'string' ? payload : '') ||
      `HTTP ${status}`;
    const err = new Error(`OpenAI 兼容批量翻译失败：${message}`);
    (err as any).statusCode = status;
    (err as any).rateLimited = isRateLimitError(status, String(message));
    throw err;
  }

  return parseTranslatedJsonArray(extractTranslatedText(payload), texts.length);
}

async function translateBatchScheduled(
  config: TranslationConfig,
  texts: string[],
): Promise<string[]> {
  const limiter = getRateLimiter(resolveOpenAiBaseUrl(config));
  return limiter.schedule(async () => {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < MAX_RETRIES_ON_RATE_LIMIT; attempt += 1) {
      try {
        return await translateBatchOnce(config, texts);
      } catch (err: any) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (err?.rateLimited && attempt < MAX_RETRIES_ON_RATE_LIMIT - 1) {
          const backoff = 4000 * (attempt + 1);
          console.warn(
            `[OpenAiTranslate] 批量限流，${backoff}ms 后重试 (${attempt + 1}/${MAX_RETRIES_ON_RATE_LIMIT - 1})`,
          );
          await sleep(backoff);
          continue;
        }
        throw lastError;
      }
    }
    throw lastError || new Error('OpenAI 兼容批量翻译失败');
  });
}

/**
 * 批量失败时：本机端点二分拆批重试，再不行并行走单条（不再整批抛给上层慢速降级）。
 * 单条走 translateChunk，仍受本机/远程限流器约束，避免与 schedule 嵌套死锁。
 */
async function translateBatchWithSplitFallback(
  config: TranslationConfig,
  texts: string[],
  local: boolean,
): Promise<string[]> {
  if (!texts.length) return [];
  if (texts.length === 1) {
    const only = texts[0]!;
    if (!only) return [''];
    return [await translateChunk(config, only)];
  }

  try {
    return await translateBatchScheduled(config, texts);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(
      `[OpenAiTranslate] 批量失败（${texts.length} 条）: ${message}；尝试拆分/单条`,
    );
  }

  if (texts.length >= 4) {
    const mid = Math.ceil(texts.length / 2);
    const left = await translateBatchWithSplitFallback(config, texts.slice(0, mid), local);
    const right = await translateBatchWithSplitFallback(config, texts.slice(mid), local);
    return [...left, ...right];
  }

  const baseUrl = resolveOpenAiBaseUrl(config);
  const singleConc = !local
    ? 1
    : isOllamaOpenAiEndpoint(baseUrl)
      ? DEFAULT_LOCAL_CONCURRENCY
      : DEFAULT_LOCAL_GATEWAY_CONCURRENCY;
  const concurrency = local ? Math.max(1, Math.min(texts.length, singleConc)) : 1;
  return mapWithConcurrency(texts, concurrency, async (text) => {
    if (!text) return '';
    try {
      return await translateChunk(config, text);
    } catch {
      return '';
    }
  });
}

/** 一批英文短文案一次请求；条数由调用方控制（通常 ≤20）。本机自动切更小批。 */
export async function openaiTranslateEnToZhBatch(
  config: TranslationConfig,
  texts: string[],
): Promise<string[]> {
  if (!texts.length) return [];
  const normalized = texts.map((text) => normalizeBatchText(text));
  if (normalized.every((text) => !text)) {
    return normalized.map(() => '');
  }

  const baseUrl = resolveOpenAiBaseUrl(config);
  const model = resolveOpenAiModel(config);
  const local = isLocalOpenAiCompatibleEndpoint(baseUrl);
  const batchSize = local ? getLocalBatchSize(baseUrl, model) : normalized.length;
  const chunks = chunkArray(normalized, batchSize);
  const out: string[] = [];

  for (const chunk of chunks) {
    const translated = await translateBatchWithSplitFallback(config, chunk, local);
    if (translated.length !== chunk.length) {
      throw new Error(`批量翻译条数不匹配：期望 ${chunk.length}，实际 ${translated.length}`);
    }
    out.push(
      ...translated.map((item, index) => (chunk[index] ? item : '')),
    );
  }
  return out;
}

export async function getOpenAiConfigOrThrow(userId: number): Promise<TranslationConfig> {
  const config = await getEffectiveTranslationConfig(userId);
  if (!config) {
    throw new Error('请先在设置页配置翻译服务');
  }
  if (!config.enabled) {
    throw new Error('翻译功能已关闭');
  }
  if (config.provider !== 'openai') {
    throw new Error('当前未选择 OpenAI 兼容翻译');
  }
  if (!resolveOpenAiApiKey(config) || !resolveOpenAiBaseUrl(config)) {
    throw new Error('OpenAI 兼容翻译未配置完整（需要地址与 API Key）');
  }
  return config;
}

export {
  DEFAULT_BASE_URL as DEFAULT_OPENAI_TRANSLATE_BASE_URL,
  DEFAULT_MODEL as DEFAULT_OPENAI_TRANSLATE_MODEL,
};
