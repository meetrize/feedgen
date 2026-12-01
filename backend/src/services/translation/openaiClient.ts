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
/** 小模型 JSON 批量时 20/8 条都易漏项，本机默认每批 5 条更稳 */
const DEFAULT_LOCAL_BATCH_SIZE = 5;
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

/** 本机 / 局域网 Ollama 或同类 OpenAI 兼容端点：无需远程桥那套严限流 */
export function isLocalOpenAiCompatibleEndpoint(baseUrl: string): boolean {
  const raw = String(baseUrl || '').trim();
  if (!raw) return false;
  let host = '';
  let port = '';
  try {
    const u = new URL(raw.includes('://') ? raw : `http://${raw}`);
    host = (u.hostname || '').toLowerCase();
    port = u.port || (u.protocol === 'https:' ? '443' : '80');
  } catch {
    return /localhost|127\.0\.0\.1|0\.0\.0\.0|::1|11434/i.test(raw);
  }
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

function buildLimiter(kind: 'local' | 'remote'): OpenAiRateLimiter {
  // 远程桥（DeepSeek 等）的 OPENAI_TRANSLATE_* 不能套用到本机 Ollama，否则会被 8s 间隔拖死
  if (kind === 'local') {
    const envConc = envNumber('OPENAI_TRANSLATE_LOCAL_CONCURRENCY');
    const envInterval = envNumber('OPENAI_TRANSLATE_LOCAL_MIN_INTERVAL_MS');
    const concurrency = Math.max(
      1,
      Math.min(8, envConc && envConc > 0 ? Math.floor(envConc) : DEFAULT_LOCAL_CONCURRENCY),
    );
    const minIntervalMs = Math.max(
      0,
      envInterval != null && envInterval >= 0 ? Math.floor(envInterval) : DEFAULT_LOCAL_MIN_INTERVAL_MS,
    );
    console.log(
      `[OpenAiTranslate] 本机端点限流: concurrency=${concurrency} minIntervalMs=${minIntervalMs}`,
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

const localRateLimiter = buildLimiter('local');
const remoteRateLimiter = buildLimiter('remote');

function getRateLimiter(baseUrl: string): OpenAiRateLimiter {
  return isLocalOpenAiCompatibleEndpoint(baseUrl) ? localRateLimiter : remoteRateLimiter;
}

function getLocalBatchSize(): number {
  const env = envNumber('OPENAI_TRANSLATE_LOCAL_BATCH_SIZE');
  if (env != null && env > 0) return Math.min(20, Math.max(1, Math.floor(env)));
  return DEFAULT_LOCAL_BATCH_SIZE;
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
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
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

  const url = `${baseUrl}/chat/completions`;
  let response;
  try {
    response = await axios.post(
      url,
      {
        model,
        messages: [{ role: 'user', content: buildPrompt(text) }],
        temperature: 0.1,
        max_tokens: 2048,
      },
      {
        timeout: 60000,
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
  let response;
  try {
    response = await axios.post(
      url,
      {
        model,
        messages: [{ role: 'user', content: buildBatchPrompt(texts) }],
        temperature: 0.1,
        // 本机小模型不必要过大 max_tokens，缩短生成尾延迟
        max_tokens: local
          ? Math.min(2048, Math.max(512, texts.length * 120))
          : Math.min(8192, Math.max(2048, texts.length * 180)),
      },
      {
        timeout: local ? 90000 : 120000,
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

  const concurrency = local
    ? Math.max(1, Math.min(texts.length, DEFAULT_LOCAL_CONCURRENCY))
    : 1;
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
  const local = isLocalOpenAiCompatibleEndpoint(baseUrl);
  const batchSize = local ? getLocalBatchSize() : normalized.length;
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
