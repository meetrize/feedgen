import { getPrisma } from '../../server';
import {
  getFulltextTranslateProgress,
  translateArticleFulltextForUser,
} from '../fulltext/fulltextTranslate';
import { translateArticlesByIdsForFeed } from './articleTranslation';
import { isTranslationEnabled } from './translateClient';
import {
  parseTranslationBackfillConfig,
  TRANSLATION_BACKFILL_JOB_KEY,
  type TranslationBackfillConfig,
} from './translationBackfillConfig';

export type TranslationBackfillStats = {
  eligibleFeeds: number;
  titleScanned: number;
  titleTranslated: number;
  titleFailed: number;
  titleAborted: boolean;
  fulltextScanned: number;
  fulltextSuccess: number;
  fulltextSkipped: number;
  fulltextFailed: number;
  cancelled: boolean;
  error?: string | null;
};

export type TranslationBackfillProgress = {
  progress: number;
  progress_text: string;
  stats: Partial<TranslationBackfillStats>;
};

type ProgressReporter = (progress: number, progress_text: string) => Promise<void>;

async function listEligiblePrivateFeeds(): Promise<Array<{ id: number; userId: number }>> {
  const prisma = await getPrisma();
  const feeds = await prisma.feed.findMany({
    where: {
      needs_translation: true,
      user_id: { not: null },
    },
    select: { id: true, user_id: true },
  });

  const eligible: Array<{ id: number; userId: number }> = [];
  const enabledCache = new Map<number, boolean>();

  for (const feed of feeds) {
    const userId = feed.user_id;
    if (userId == null) continue;
    let enabled = enabledCache.get(userId);
    if (enabled == null) {
      enabled = await isTranslationEnabled(userId);
      enabledCache.set(userId, enabled);
    }
    if (enabled) {
      eligible.push({ id: feed.id, userId });
    }
  }
  return eligible;
}

/** 标题扫尾按小块推进，避免单 Feed 几十篇卡住进度条 */
const TITLE_CHUNK_SIZE = 10;

async function backfillTitles(
  feedIds: number[],
  titleLimit: number,
  stats: TranslationBackfillStats,
  report: ProgressReporter,
  shouldCancel?: () => Promise<boolean>,
): Promise<void> {
  if (!feedIds.length) return;

  const prisma = await getPrisma();
  const remainingWhere = {
    is_translated: false,
    feed_id: { in: feedIds },
  } as const;

  // 分母用真实剩余待译数；titleLimit>0 时仅限制本轮处理上限
  const remaining = await prisma.article.count({ where: remainingWhere });
  stats.titleScanned = remaining;
  if (!remaining) {
    await report(15, '补译标题/摘要（无待译）');
    return;
  }

  const take =
    titleLimit > 0 ? Math.min(remaining, titleLimit) : remaining;
  const articles = await prisma.article.findMany({
    where: remainingWhere,
    select: { id: true, feed_id: true },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    take,
  });

  const limitNote =
    titleLimit > 0 && remaining > articles.length
      ? `，本轮处理 ${articles.length}`
      : '';
  await report(15, `补译标题/摘要 0/${remaining}${limitNote}`);

  let processed = 0;
  for (let offset = 0; offset < articles.length; offset += TITLE_CHUNK_SIZE) {
    if (shouldCancel && (await shouldCancel())) {
      break;
    }

    const slice = articles.slice(offset, offset + TITLE_CHUNK_SIZE);
    const byFeed = new Map<number, number[]>();
    for (const row of slice) {
      if (row.feed_id == null) continue;
      const list = byFeed.get(row.feed_id) || [];
      list.push(row.id);
      byFeed.set(row.feed_id, list);
    }

    for (const [feedId, articleIds] of byFeed) {
      if (shouldCancel && (await shouldCancel())) {
        break;
      }
      const result = await translateArticlesByIdsForFeed(feedId, articleIds);
      stats.titleTranslated += result.translated;
      stats.titleFailed += result.failed;
      if (result.aborted) {
        stats.titleAborted = true;
        break;
      }
    }

    processed = Math.min(articles.length, offset + slice.length);
    const progress =
      15 + Math.floor((processed / Math.max(articles.length, 1)) * 35);
    const detail =
      titleLimit > 0 && remaining > articles.length
        ? `本轮 ${articles.length} · 成功 ${stats.titleTranslated} · 失败 ${stats.titleFailed}`
        : `成功 ${stats.titleTranslated} · 失败 ${stats.titleFailed}`;
    await report(progress, `补译标题/摘要 ${processed}/${remaining}（${detail}）`);

    if (stats.titleAborted) break;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function markFulltextTranslateFailed(
  articleId: number,
  message: string,
): Promise<void> {
  const prisma = await getPrisma();
  await prisma.articleFulltext.update({
    where: { article_id: articleId },
    data: {
      translation_status: 'failed',
      translation_error: message.slice(0, 2000),
      updated_at: new Date(),
    },
  });
}

/** 回收扫尾遗留的僵尸 pending，避免永久占坑 */
async function recoverStaleFulltextPending(feedIds: number[]): Promise<number> {
  if (!feedIds.length) return 0;
  const prisma = await getPrisma();
  const cutoff = new Date(Date.now() - 10 * 60_000);
  const result = await prisma.articleFulltext.updateMany({
    where: {
      translation_status: 'pending',
      updated_at: { lt: cutoff },
      article: { feed_id: { in: feedIds } },
    },
    data: {
      translation_status: 'failed',
      translation_error: '正文翻译超时中止（pending 过久）',
      updated_at: new Date(),
    },
  });
  if (result.count) {
    console.warn(`[TranslationBackfill] 回收僵尸 pending 正文=${result.count}`);
  }
  return result.count;
}

async function translateFulltextWithTimeout(
  articleId: number,
  userId: number,
  timeoutMs: number,
  onTick?: (done: number, total: number) => Promise<void>,
): Promise<Awaited<ReturnType<typeof translateArticleFulltextForUser>>> {
  let settled = false;
  const work = translateArticleFulltextForUser(articleId, userId, { auto: true }).finally(() => {
    settled = true;
  });

  const poll = (async () => {
    while (!settled) {
      await sleep(2500);
      if (settled) break;
      const p = getFulltextTranslateProgress(articleId);
      if (p?.status === 'running' && onTick) {
        await onTick(p.done, p.total);
      }
    }
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        Object.assign(new Error(`正文翻译超时（>${Math.round(timeoutMs / 1000)}s）`), {
          timedOut: true,
        }),
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([work, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    settled = true;
    await poll.catch(() => undefined);
  }
}

async function backfillFulltexts(
  feedById: Map<number, number>,
  feedIds: number[],
  config: TranslationBackfillConfig,
  stats: TranslationBackfillStats,
  report: ProgressReporter,
  shouldCancel?: () => Promise<boolean>,
): Promise<void> {
  const fulltextLimit = config.fulltextLimit;
  if (!feedIds.length || fulltextLimit <= 0) return;

  await recoverStaleFulltextPending(feedIds);

  const prisma = await getPrisma();
  const maxWords = config.fulltextMaxWordCount;
  const rows = await prisma.articleFulltext.findMany({
    where: {
      status: 'success',
      AND: [
        {
          OR: [
            { translation_status: null },
            { translation_status: 'none' },
            { translation_status: 'failed' },
          ],
        },
        ...(maxWords > 0
          ? [
              {
                OR: [{ word_count: { lte: maxWords } }, { word_count: 0 }],
              },
            ]
          : []),
      ],
      article: {
        feed_id: { in: feedIds },
      },
    },
    select: {
      article_id: true,
      word_count: true,
      article: { select: { feed_id: true } },
    },
    // 短文优先，避免长文卡住整轮进度
    orderBy: [{ word_count: 'asc' }, { updated_at: 'asc' }, { article_id: 'asc' }],
    take: fulltextLimit,
  });

  stats.fulltextScanned = rows.length;
  await report(
    55,
    rows.length ? `补译正文 0/${rows.length}` : '补译正文（无待译）',
  );

  let done = 0;
  for (const row of rows) {
    if (shouldCancel && (await shouldCancel())) {
      break;
    }
    const feedId = row.article.feed_id;
    const userId = feedId != null ? feedById.get(feedId) : undefined;
    if (userId == null) {
      stats.fulltextFailed += 1;
      done += 1;
      continue;
    }

    const progressBase = 55 + Math.floor((done / Math.max(rows.length, 1)) * 40);
    await report(
      progressBase,
      `补译正文 ${done}/${rows.length} · 正在 #${row.article_id}` +
        `（成功 ${stats.fulltextSuccess} · 跳过 ${stats.fulltextSkipped} · 失败 ${stats.fulltextFailed}）`,
    );

    try {
      const result = await translateFulltextWithTimeout(
        row.article_id,
        userId,
        config.fulltextArticleTimeoutMs,
        async (segDone, segTotal) => {
          await report(
            progressBase,
            `补译正文 ${done}/${rows.length} · #${row.article_id} 段落 ${segDone}/${segTotal}` +
              `（成功 ${stats.fulltextSuccess} · 跳过 ${stats.fulltextSkipped} · 失败 ${stats.fulltextFailed}）`,
          );
        },
      );
      if (result.translation_status === 'success') {
        stats.fulltextSuccess += 1;
      } else if (result.translation_status === 'skipped') {
        stats.fulltextSkipped += 1;
      } else if (result.translation_status === 'pending') {
        // 其它任务占用中：本轮计失败，避免空转
        stats.fulltextFailed += 1;
      } else {
        stats.fulltextFailed += 1;
      }
    } catch (error) {
      stats.fulltextFailed += 1;
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`[TranslationBackfill] 正文翻译失败 articleId=${row.article_id}:`, msg);
      if ((error as { timedOut?: boolean })?.timedOut) {
        try {
          await markFulltextTranslateFailed(row.article_id, msg);
        } catch {
          /* ignore */
        }
      }
    }

    done += 1;
    const progress = 55 + Math.floor((done / Math.max(rows.length, 1)) * 40);
    await report(
      progress,
      `补译正文 ${done}/${rows.length}` +
        `（成功 ${stats.fulltextSuccess} · 跳过 ${stats.fulltextSkipped} · 失败 ${stats.fulltextFailed}）`,
    );
  }
}

/** 定时/手动扫尾：补译私有 Feed 的标题摘要与正文 */
export async function runTranslationBackfill(options: {
  runId: number;
  config?: TranslationBackfillConfig;
  shouldCancel?: () => Promise<boolean>;
  onProgress?: (p: TranslationBackfillProgress) => Promise<void>;
}): Promise<TranslationBackfillStats> {
  const prisma = await getPrisma();
  const jobRow = await prisma.systemJob.findUnique({
    where: { key: TRANSLATION_BACKFILL_JOB_KEY },
    select: { config: true },
  });
  const config =
    options.config || parseTranslationBackfillConfig(jobRow?.config);

  const stats: TranslationBackfillStats = {
    eligibleFeeds: 0,
    titleScanned: 0,
    titleTranslated: 0,
    titleFailed: 0,
    titleAborted: false,
    fulltextScanned: 0,
    fulltextSuccess: 0,
    fulltextSkipped: 0,
    fulltextFailed: 0,
    cancelled: false,
    error: null,
  };

  const report = async (progress: number, progress_text: string) => {
    if (!options.onProgress) return;
    await options.onProgress({ progress, progress_text, stats: { ...stats } });
  };

  if (options.shouldCancel && (await options.shouldCancel())) {
    stats.cancelled = true;
    await report(100, '已取消');
    return stats;
  }

  await report(5, '筛选待译 Feed');
  const eligible = await listEligiblePrivateFeeds();
  stats.eligibleFeeds = eligible.length;
  const feedIds = eligible.map((f) => f.id);
  const feedById = new Map(eligible.map((f) => [f.id, f.userId]));

  if (!feedIds.length) {
    await report(100, '无待译 Feed');
    return stats;
  }

  await report(12, `已选 ${eligible.length} 个 Feed，开始补译标题`);
  await backfillTitles(feedIds, config.titleLimit, stats, report, options.shouldCancel);

  if (options.shouldCancel && (await options.shouldCancel())) {
    stats.cancelled = true;
    await report(100, '已取消');
    return stats;
  }

  await backfillFulltexts(
    feedById,
    feedIds,
    config,
    stats,
    report,
    options.shouldCancel,
  );

  if (options.shouldCancel && (await options.shouldCancel())) {
    stats.cancelled = true;
    await report(100, '已取消');
    return stats;
  }

  const summary =
    `标题 ${stats.titleTranslated}/${stats.titleScanned}` +
    ` · 正文 ${stats.fulltextSuccess}/${stats.fulltextScanned}` +
    (stats.titleAborted ? ' · 标题提前中止' : '');
  await report(100, summary);
  return stats;
}

/** 是否已有同 key 的 queued/running run（防叠跑） */
export async function hasActiveTranslationBackfillRun(
  excludeRunId?: number,
): Promise<boolean> {
  const prisma = await getPrisma();
  const active = await prisma.systemJobRun.findFirst({
    where: {
      job_key: TRANSLATION_BACKFILL_JOB_KEY,
      status: { in: ['queued', 'running'] },
      ...(excludeRunId != null ? { id: { not: excludeRunId } } : {}),
    },
    select: { id: true },
  });
  return !!active;
}
