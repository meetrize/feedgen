import { getPrisma } from '../../server';
import { addThemeMatchJob } from '../theme/themeMatchQueue';
import { isTranslationEnabled, textTranslateEnToZh, textTranslateEnToZhBatch } from './translateClient';
import {
  markTranslationCancelled,
  markTranslationDone,
  markTranslationFailed,
  markTranslationRunning,
  updateTranslationProgress,
} from './translationProgress';

export type TranslateBatchOptions = {
  feedId?: number;
  feedTitle?: string | null;
  jobType?: 'new_articles' | 'feed_all';
  shouldCancel?: () => boolean | Promise<boolean>;
};

export type NewArticleForTranslation = {
  id: number;
  title: string;
  description: string | null;
};

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export type TranslateArticleResult = {
  title_zh: string | null;
  description_zh: string | null;
};

export type TranslateFeedResult = {
  total: number;
  translated: number;
  failed: number;
  aborted?: boolean;
  error?: string | null;
};

function isFatalTranslationError(error: unknown): boolean {
  const err = error as { quotaExceeded?: boolean; message?: string };
  if (err?.quotaExceeded) return true;
  const msg = String(err?.message || error || '');
  return /免费额度已用尽|quota|请先在设置页配置|翻译功能已关闭/i.test(msg);
}

async function resolveFeedTranslationContext(feedId: number): Promise<{
  userId: number;
  feedTitle: string | null;
} | null> {
  const prisma = await getPrisma();
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { needs_translation: true, user_id: true, title: true },
  });
  if (!feed?.needs_translation) return null;
  if (feed.user_id == null) {
    console.warn(`[Translation] Feed ${feedId} 无所属用户，跳过翻译`);
    return null;
  }
  if (!(await isTranslationEnabled(feed.user_id))) {
    console.warn(`[Translation] 用户 ${feed.user_id} 未配置翻译，Feed ${feedId} 跳过翻译`);
    return null;
  }
  return { userId: feed.user_id, feedTitle: feed.title || null };
}

/** 按文章分块翻译并立刻回写，避免整批中断后「排队很多、成功 0/1」 */
const ARTICLE_WRITEBACK_CHUNK = 20;

/**
 * 批量翻译文章标题/摘要并回写。
 * 按文章分块（默认 20）：每块译完立即落库；进度按文章数累计。
 */
async function translateArticlesBatch(
  userId: number,
  articles: NewArticleForTranslation[],
  options?: TranslateBatchOptions,
): Promise<TranslateFeedResult> {
  if (!articles.length) {
    return { total: 0, translated: 0, failed: 0 };
  }

  const feedId = options?.feedId;
  const jobType = options?.jobType || 'new_articles';
  const reportProgress = Number.isInteger(feedId) && (feedId as number) > 0;
  const totalArticles = articles.length;

  const isCancelled = async (): Promise<boolean> => {
    if (!options?.shouldCancel) return false;
    return Boolean(await options.shouldCancel());
  };

  if (await isCancelled()) {
    if (reportProgress) {
      markTranslationCancelled({ userId, feedId: feedId as number });
    }
    return {
      total: totalArticles,
      translated: 0,
      failed: 0,
      aborted: true,
      error: '翻译已取消',
    };
  }

  if (reportProgress) {
    markTranslationRunning({
      userId,
      feedId: feedId as number,
      feedTitle: options?.feedTitle ?? null,
      jobType,
      total: totalArticles,
    });
  }

  let translated = 0;
  let failed = 0;

  for (let offset = 0; offset < articles.length; offset += ARTICLE_WRITEBACK_CHUNK) {
    if (await isCancelled()) {
      if (reportProgress) {
        markTranslationCancelled({ userId, feedId: feedId as number });
      }
      return {
        total: totalArticles,
        translated,
        failed,
        aborted: true,
        error: '翻译已取消',
      };
    }

    const slice = articles.slice(offset, offset + ARTICLE_WRITEBACK_CHUNK);
    const chunkOpts: ChunkTranslateOptions = {
      ...options,
      jobType,
    };
    if (reportProgress) {
      chunkOpts.onTextProgress = (info) => {
        const chunkShare = slice.length;
        const within =
          chunkShare <= 0 ? 0 : (info.processed / Math.max(1, info.total)) * chunkShare;
        updateTranslationProgress({
          userId,
          feedId: feedId as number,
          jobType,
          processed: Math.min(totalArticles, Math.floor(offset + within)),
          total: totalArticles,
          translatedArticles: translated,
          failedArticles: failed,
        });
      };
    }
    const chunkResult = await translateArticlesBatchChunk(userId, slice, chunkOpts);

    if (chunkResult.aborted && chunkResult.error === '翻译已取消') {
      return {
        total: totalArticles,
        translated,
        failed,
        aborted: true,
        error: '翻译已取消',
      };
    }
    if (chunkResult.aborted && chunkResult.translated === 0 && chunkResult.failed === slice.length) {
      // 致命错误：整段失败
      const fatalError = chunkResult.error || '翻译失败';
      if (reportProgress) {
        markTranslationFailed({
          userId,
          feedId: feedId as number,
          error: fatalError,
          jobType,
        });
      }
      return {
        total: totalArticles,
        translated,
        failed: failed + chunkResult.failed,
        aborted: true,
        error: fatalError,
      };
    }

    translated += chunkResult.translated;
    failed += chunkResult.failed;

    if (reportProgress) {
      updateTranslationProgress({
        userId,
        feedId: feedId as number,
        jobType,
        processed: Math.min(totalArticles, offset + slice.length),
        total: totalArticles,
        translatedArticles: translated,
        failedArticles: failed,
      });
    }
  }

  console.log(`[Translation] 批量翻译完成：成功 ${translated}/${totalArticles}，失败 ${failed}`);
  if (reportProgress) {
    markTranslationDone({
      userId,
      feedId: feedId as number,
      translatedArticles: translated,
      failedArticles: failed,
      total: totalArticles,
      jobType,
    });
  }
  return { total: totalArticles, translated, failed };
}

type ChunkTranslateOptions = TranslateBatchOptions & {
  onTextProgress?: (info: {
    processed: number;
    total: number;
    chunkIndex: number;
    chunkCount: number;
  }) => void;
};

/** 单块文章：去重文案 → 调翻译 API → 立刻回写 DB */
async function translateArticlesBatchChunk(
  userId: number,
  articles: NewArticleForTranslation[],
  options?: ChunkTranslateOptions,
): Promise<TranslateFeedResult> {
  if (!articles.length) {
    return { total: 0, translated: 0, failed: 0 };
  }

  const prisma = await getPrisma();
  type FieldKind = 'title' | 'description';
  type FieldRef = { articleId: number; kind: FieldKind };

  const uniqueTexts: string[] = [];
  const textIndex = new Map<string, number>();
  const fieldRefs: Array<FieldRef & { textIndex: number }> = [];

  const remember = (articleId: number, kind: FieldKind, raw: string) => {
    const text = String(raw || '').trim();
    if (!text) return;
    let idx = textIndex.get(text);
    if (idx == null) {
      idx = uniqueTexts.length;
      uniqueTexts.push(text);
      textIndex.set(text, idx);
    }
    fieldRefs.push({ articleId, kind, textIndex: idx });
  };

  for (const article of articles) {
    remember(article.id, 'title', article.title);
    if (article.description) {
      const plain = stripHtmlTags(article.description);
      if (plain) remember(article.id, 'description', plain);
    }
  }

  if (!uniqueTexts.length) {
    return { total: articles.length, translated: 0, failed: 0 };
  }

  console.log(
    `[Translation] 用户 ${userId} 批量翻译 ${articles.length} 篇（去重后 ${uniqueTexts.length} 条文案）`,
  );

  const isCancelled = async (): Promise<boolean> => {
    if (!options?.shouldCancel) return false;
    return Boolean(await options.shouldCancel());
  };

  if (await isCancelled()) {
    return {
      total: articles.length,
      translated: 0,
      failed: 0,
      aborted: true,
      error: '翻译已取消',
    };
  }

  let translations: string[];
  try {
    const batchOpts: {
      onChunk?: (info: {
        processed: number;
        total: number;
        chunkIndex: number;
        chunkCount: number;
      }) => void;
      shouldCancel?: () => boolean | Promise<boolean>;
    } = {
      onChunk: (info) => {
        options?.onTextProgress?.(info);
      },
    };
    if (options?.shouldCancel) batchOpts.shouldCancel = options.shouldCancel;
    translations = await textTranslateEnToZhBatch(userId, uniqueTexts, batchOpts);
  } catch (error) {
    const cancelled =
      Boolean((error as { cancelled?: boolean })?.cancelled) ||
      /翻译已取消/.test(String((error as Error)?.message || error || ''));
    if (cancelled) {
      return {
        total: articles.length,
        translated: 0,
        failed: 0,
        aborted: true,
        error: '翻译已取消',
      };
    }
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[Translation] 批量翻译失败:`, message);
    if (isFatalTranslationError(error)) {
      return {
        total: articles.length,
        translated: 0,
        failed: articles.length,
        aborted: true,
        error: message,
      };
    }
    // 非致命：降级逐条，尽量多译几篇
    translations = [];
    for (let i = 0; i < uniqueTexts.length; i += 1) {
      if (await isCancelled()) {
        return {
          total: articles.length,
          translated: 0,
          failed: 0,
          aborted: true,
          error: '翻译已取消',
        };
      }
      const text = uniqueTexts[i]!;
      try {
        translations.push(await textTranslateEnToZh(userId, text));
      } catch (singleError) {
        translations.push('');
        if (isFatalTranslationError(singleError)) {
          const fatalMsg =
            singleError instanceof Error ? singleError.message : String(singleError);
          return {
            total: articles.length,
            translated: 0,
            failed: articles.length,
            aborted: true,
            error: fatalMsg,
          };
        }
      }
      options?.onTextProgress?.({
        processed: i + 1,
        total: uniqueTexts.length,
        chunkIndex: i,
        chunkCount: uniqueTexts.length,
      });
    }
  }

  if (translations.length !== uniqueTexts.length) {
    throw new Error(
      `批量翻译条数不匹配：期望 ${uniqueTexts.length}，实际 ${translations.length}`,
    );
  }

  const byArticle = new Map<number, { title_zh?: string | null; description_zh?: string | null }>();
  for (const ref of fieldRefs) {
    const zh = String(translations[ref.textIndex] || '').trim();
    if (!zh) continue;
    // 过滤明显失败文案，避免写成「已翻译」
    if (/^(Error:|RetriableError|Upgrade your plan)/i.test(zh)) continue;
    const slot = byArticle.get(ref.articleId) || {};
    if (ref.kind === 'title') {
      slot.title_zh = zh.slice(0, 500);
    } else {
      slot.description_zh = zh;
    }
    byArticle.set(ref.articleId, slot);
  }

  let translated = 0;
  let failed = 0;
  for (const article of articles) {
    const patch = byArticle.get(article.id);
    if (!patch || (!patch.title_zh && !patch.description_zh)) {
      failed += 1;
      continue;
    }
    try {
      await prisma.article.update({
        where: { id: article.id },
        data: {
          ...(patch.title_zh != null ? { title_zh: patch.title_zh } : {}),
          ...(patch.description_zh != null ? { description_zh: patch.description_zh } : {}),
          is_translated: true,
          updated_at: new Date(),
        },
      });
      translated += 1;
      try {
        await addThemeMatchJob(article.id);
      } catch (error) {
        console.warn(
          `[Translation] 文章 ${article.id} 译后主题再匹配入队失败:`,
          error instanceof Error ? error.message : String(error),
        );
      }
    } catch (error) {
      failed += 1;
      console.warn(
        `[Translation] 文章 ${article.id} 回写失败:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  console.log(
    `[Translation] 分块回写完成：成功 ${translated}/${articles.length}，失败 ${failed}`,
  );
  return { total: articles.length, translated, failed };
}

async function translateSingleArticle(
  userId: number,
  articleId: number,
  title: string,
  description: string | null,
): Promise<TranslateArticleResult> {
  const result = await translateArticlesBatch(userId, [
    { id: articleId, title, description },
  ]);
  if (result.aborted && result.translated === 0) {
    throw new Error(result.error || '翻译失败');
  }
  const prisma = await getPrisma();
  const updated = await prisma.article.findUnique({
    where: { id: articleId },
    select: { title_zh: true, description_zh: true },
  });
  return {
    title_zh: updated?.title_zh ?? null,
    description_zh: updated?.description_zh ?? null,
  };
}

export async function translateArticleForUser(
  articleId: number,
  userId: number,
): Promise<TranslateArticleResult> {
  if (!(await isTranslationEnabled(userId))) {
    throw new Error('请先在设置页配置并启用翻译服务');
  }

  const prisma = await getPrisma();
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      id: true,
      title: true,
      description: true,
      feed_id: true,
      feeds: { select: { user_id: true, needs_translation: true } },
    },
  });

  if (!article) {
    throw new Error('文章不存在');
  }
  if (!article.feeds || article.feeds.user_id !== userId) {
    throw new Error('无权限操作该文章');
  }
  if (!article.feeds.needs_translation) {
    throw new Error('该 Feed 未开启需要翻译');
  }

  return translateSingleArticle(userId, article.id, article.title, article.description);
}

/** 爬取新增文章翻译（供队列 Worker 调用） */
export async function translateNewArticlesForFeed(
  feedId: number,
  articles: NewArticleForTranslation[],
): Promise<TranslateFeedResult> {
  if (!articles.length) return { total: 0, translated: 0, failed: 0 };

  const ctx = await resolveFeedTranslationContext(feedId);
  if (!ctx) return { total: articles.length, translated: 0, failed: 0 };

  console.log(
    `[Translation] Feed ${feedId} 开始批量翻译 ${articles.length} 篇新文章（用户 ${ctx.userId}）`,
  );
  return translateArticlesBatch(ctx.userId, articles, {
    feedId,
    feedTitle: ctx.feedTitle,
    jobType: 'new_articles',
  });
}

/** 按 articleIds 加载后批量翻译（队列 new_articles） */
export async function translateArticlesByIdsForFeed(
  feedId: number,
  articleIds: number[],
  options?: { shouldCancel?: () => boolean | Promise<boolean> },
): Promise<TranslateFeedResult> {
  const uniqueIds = [...new Set(articleIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (!uniqueIds.length) return { total: 0, translated: 0, failed: 0 };

  const ctx = await resolveFeedTranslationContext(feedId);
  if (!ctx) return { total: uniqueIds.length, translated: 0, failed: 0 };

  const prisma = await getPrisma();
  // 跳过已译文章，避免重复；有多少待译就立刻翻多少
  const rows = await prisma.article.findMany({
    where: {
      feed_id: feedId,
      id: { in: uniqueIds },
      is_translated: false,
    },
    select: { id: true, title: true, description: true },
  });
  if (!rows.length) {
    return { total: 0, translated: 0, failed: 0 };
  }
  const batchOptions: TranslateBatchOptions = {
    feedId,
    feedTitle: ctx.feedTitle,
    jobType: 'new_articles',
  };
  if (options?.shouldCancel) batchOptions.shouldCancel = options.shouldCancel;
  return translateArticlesBatch(
    ctx.userId,
    rows.map((row: { id: number; title: string; description: string | null }) => ({
      id: row.id,
      title: row.title,
      description: row.description,
    })),
    batchOptions,
  );
}

/** Feed 待译文章翻译（队列 feed_all / 兼容旧同步调用）
 * 只处理尚未有中文标题的文章；1～2 篇也立刻提交，不会攒到 20 才开始。
 */
export async function translateAllArticlesForFeed(
  feedId: number,
  options?: { shouldCancel?: () => boolean | Promise<boolean> },
): Promise<TranslateFeedResult> {
  const prisma = await getPrisma();
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { needs_translation: true, user_id: true, title: true },
  });
  if (!feed) {
    throw new Error('Feed 不存在');
  }
  if (!feed.needs_translation) {
    throw new Error('该 Feed 未开启需要翻译');
  }

  const userId = feed.user_id;
  if (userId == null) {
    throw new Error('该 Feed 无所属用户，无法翻译');
  }
  if (!(await isTranslationEnabled(userId))) {
    throw new Error('请先在设置页配置并启用翻译服务');
  }

  // 仅未译文章：空闲时哪怕 1～2 篇也立即开译，批量上限只是「最多 20 条/次」而非门槛
  const articles = await prisma.article.findMany({
    where: {
      feed_id: feedId,
      is_translated: false,
    },
    select: { id: true, title: true, description: true },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
  });

  if (!articles.length) {
    console.log(`[Translation] Feed ${feedId} 无待译文章，跳过`);
    return { total: 0, translated: 0, failed: 0 };
  }

  console.log(
    `[Translation] Feed ${feedId} 待译批量翻译，共 ${articles.length} 篇（用户 ${userId}）`,
  );
  const batchOptions: TranslateBatchOptions = {
    feedId,
    feedTitle: feed.title || null,
    jobType: 'feed_all',
  };
  if (options?.shouldCancel) batchOptions.shouldCancel = options.shouldCancel;
  return translateArticlesBatch(
    userId,
    articles.map((article: { id: number; title: string; description: string | null }) => ({
      id: article.id,
      title: article.title,
      description: article.description,
    })),
    batchOptions,
  );
}
