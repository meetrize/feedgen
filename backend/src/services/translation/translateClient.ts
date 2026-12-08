import { chunkArray, getTranslateBatchSize, normalizeBatchText } from './batchUtils';
import { geminiTranslateEnToZh, geminiTranslateEnToZhBatch, resolveGeminiApiKey } from './geminiClient';
import {
  indexTranslateEnToZh,
  indexTranslateEnToZhBatch,
  resolveIndexTranslateBaseUrl,
} from './indexTranslateClient';
import { mtranTranslateEnToZh, mtranTranslateEnToZhBatch } from './mtranClient';
import {
  isLocalOpenAiCompatibleEndpoint,
  isOllamaOpenAiEndpoint,
  isThinkingHeavyOpenAiModel,
  openaiTranslateEnToZh,
  openaiTranslateEnToZhBatch,
  resolveOpenAiApiKey,
  resolveOpenAiBaseUrl,
} from './openaiClient';
import { invalidateTencentClient, tencentTranslateEnToZh, tencentTranslateEnToZhBatch } from './tencentClient';
import {
  getEffectiveTranslationConfig,
  invalidateUserTranslationConfigCache,
} from './translationConfig';

export function invalidateTranslationClient(userId?: number): void {
  invalidateTencentClient(userId);
  invalidateUserTranslationConfigCache(userId);
}

export async function isTranslationEnabled(userId: number): Promise<boolean> {
  const config = await getEffectiveTranslationConfig(userId);
  if (!config || !config.enabled) return false;
  if (config.provider === 'mtran') return !!config.baseUrl;
  if (config.provider === 'gemini') return !!resolveGeminiApiKey(config);
  if (config.provider === 'openai') {
    return !!(resolveOpenAiApiKey(config) && resolveOpenAiBaseUrl(config));
  }
  if (config.provider === 'index') return !!resolveIndexTranslateBaseUrl(config);
  return !!(config.secretId && config.secretKey);
}

export async function textTranslateEnToZh(userId: number, text: string): Promise<string> {
  const config = await getEffectiveTranslationConfig(userId);
  if (!config) {
    throw new Error('请先在设置页配置翻译服务');
  }
  if (!config.enabled) {
    throw new Error('翻译功能已关闭');
  }

  if (config.provider === 'mtran') {
    return mtranTranslateEnToZh(config, text);
  }

  if (config.provider === 'gemini') {
    return geminiTranslateEnToZh(config, text);
  }

  if (config.provider === 'openai') {
    return openaiTranslateEnToZh(config, text);
  }

  if (config.provider === 'index') {
    return indexTranslateEnToZh(config, text);
  }

  if (!config.secretId || !config.secretKey) {
    throw new Error('请先在设置页配置腾讯翻译 SecretId / SecretKey');
  }
  return tencentTranslateEnToZh(userId, config, text);
}

export type TranslateBatchProgressInfo = {
  processed: number;
  total: number;
  chunkIndex: number;
  chunkCount: number;
};

/**
 * 批量英译中。自动按 TRANSLATE_BATCH_SIZE（默认 20）切块；
 * 不足一批时按实际条数一次提交。
 */
export async function textTranslateEnToZhBatch(
  userId: number,
  texts: string[],
  options?: {
    onChunk?: (info: TranslateBatchProgressInfo) => void;
    shouldCancel?: () => boolean | Promise<boolean>;
  },
): Promise<string[]> {
  if (!texts.length) return [];

  const config = await getEffectiveTranslationConfig(userId);
  if (!config) {
    throw new Error('请先在设置页配置翻译服务');
  }
  if (!config.enabled) {
    throw new Error('翻译功能已关闭');
  }

  const normalized = texts.map((text) => normalizeBatchText(text));
  // OpenAI 兼容：Ollama/思考模型用小批；普通本机网关用 TRANSLATE_BATCH_SIZE（默认 20）
  let batchSize = getTranslateBatchSize();
  if (config.provider === 'openai' && isLocalOpenAiCompatibleEndpoint(resolveOpenAiBaseUrl(config))) {
    const baseUrl = resolveOpenAiBaseUrl(config);
    const envLocal = Number(process.env.OPENAI_TRANSLATE_LOCAL_BATCH_SIZE);
    if (Number.isFinite(envLocal) && envLocal > 0) {
      batchSize = Math.min(batchSize, Math.max(1, Math.floor(envLocal)));
    } else if (isOllamaOpenAiEndpoint(baseUrl)) {
      batchSize = Math.min(batchSize, 5);
    } else if (isThinkingHeavyOpenAiModel(String(config.secretId || ''))) {
      batchSize = Math.min(batchSize, 8);
    }
  }
  const chunks = chunkArray(normalized, batchSize);
  const out: string[] = [];
  const total = normalized.length;

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    if (options?.shouldCancel && (await options.shouldCancel())) {
      const err = new Error('翻译已取消');
      (err as Error & { cancelled?: boolean }).cancelled = true;
      throw err;
    }
    const chunk = chunks[chunkIndex]!;
    let translated: string[];
    if (config.provider === 'mtran') {
      translated = await mtranTranslateEnToZhBatch(config, chunk);
    } else if (config.provider === 'gemini') {
      translated = await geminiTranslateEnToZhBatch(config, chunk);
    } else if (config.provider === 'openai') {
      translated = await openaiTranslateEnToZhBatch(config, chunk);
    } else if (config.provider === 'index') {
      translated = await indexTranslateEnToZhBatch(config, chunk);
    } else {
      if (!config.secretId || !config.secretKey) {
        throw new Error('请先在设置页配置腾讯翻译 SecretId / SecretKey');
      }
      translated = await tencentTranslateEnToZhBatch(userId, config, chunk);
    }
    if (translated.length !== chunk.length) {
      throw new Error(`批量翻译条数不匹配：期望 ${chunk.length}，实际 ${translated.length}`);
    }
    out.push(...translated);
    options?.onChunk?.({
      processed: out.length,
      total,
      chunkIndex,
      chunkCount: chunks.length,
    });
  }

  return out;
}
