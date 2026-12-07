export const TRANSLATION_BACKFILL_JOB_KEY = 'translation.backfill';
export const TRANSLATION_QUEUE_NAME = 'translation-queue';

export type TranslationBackfillConfig = {
  /** 每轮最多补译标题/摘要的文章数；0 = 不限制（还剩多少处理多少） */
  titleLimit: number;
  /** 每轮最多补译正文的文章数 */
  fulltextLimit: number;
  /** 单篇正文翻译超时（毫秒），超时记失败并继续下一篇 */
  fulltextArticleTimeoutMs: number;
  /** 扫尾跳过过长正文（word_count），留给阅读器按需翻；0 表示不限制 */
  fulltextMaxWordCount: number;
};

export const DEFAULT_TRANSLATION_BACKFILL_CONFIG: TranslationBackfillConfig = {
  titleLimit: 0,
  fulltextLimit: 20,
  fulltextArticleTimeoutMs: 180_000,
  fulltextMaxWordCount: 1200,
};

export function parseTranslationBackfillConfig(raw: unknown): TranslationBackfillConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    titleLimit: Math.max(
      0,
      Math.min(5000, Math.floor(num(o.titleLimit, DEFAULT_TRANSLATION_BACKFILL_CONFIG.titleLimit))),
    ),
    fulltextLimit: Math.max(
      1,
      Math.min(
        100,
        Math.floor(num(o.fulltextLimit, DEFAULT_TRANSLATION_BACKFILL_CONFIG.fulltextLimit)),
      ),
    ),
    fulltextArticleTimeoutMs: Math.max(
      30_000,
      Math.min(
        15 * 60_000,
        Math.floor(
          num(
            o.fulltextArticleTimeoutMs,
            DEFAULT_TRANSLATION_BACKFILL_CONFIG.fulltextArticleTimeoutMs,
          ),
        ),
      ),
    ),
    fulltextMaxWordCount: Math.max(
      0,
      Math.min(
        50_000,
        Math.floor(
          num(o.fulltextMaxWordCount, DEFAULT_TRANSLATION_BACKFILL_CONFIG.fulltextMaxWordCount),
        ),
      ),
    ),
  };
}
