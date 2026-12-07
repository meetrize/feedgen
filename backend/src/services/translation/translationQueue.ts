import Queue from 'bull';

import { getPrisma } from '../../server';
import {
  translateAllArticlesForFeed,
  translateArticlesByIdsForFeed,
} from './articleTranslation';
import {
  hasActiveTranslationBackfillRun,
  runTranslationBackfill,
} from './translationBackfill';
import {
  parseTranslationBackfillConfig,
  TRANSLATION_BACKFILL_JOB_KEY,
  TRANSLATION_QUEUE_NAME,
} from './translationBackfillConfig';
import {
  markTranslationFailed,
  markTranslationQueued,
} from './translationProgress';

export type TranslationJobData =
  | { type: 'new_articles'; feedId: number; articleIds: number[] }
  | { type: 'feed_all'; feedId: number }
  | { type: 'backfill'; runId: number };

export { TRANSLATION_QUEUE_NAME };

const bullRedisOptions = { maxRetriesPerRequest: null };

let translationQueue: Queue.Queue<TranslationJobData>;
let isRedisAvailable = true;
let workerStarted = false;

function isTranslationQueueEnabled(): boolean {
  return process.env.TRANSLATION_QUEUE_ENABLED !== '0';
}

try {
  translationQueue = new Queue<TranslationJobData>(
    TRANSLATION_QUEUE_NAME,
    process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    {
      redis: bullRedisOptions,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    },
  );

  let redisErrorLogged = false;
  translationQueue.on('error', (error: Error) => {
    const msg = error.message || '';
    if (
      msg.includes('max retries per request') ||
      msg.includes('MaxRetriesPerRequest') ||
      msg.includes('ECONNREFUSED')
    ) {
      isRedisAvailable = false;
      if (!redisErrorLogged) {
        console.warn('[TranslationQueue] Redis 不可用，翻译入队将跳过');
        redisErrorLogged = true;
      }
      return;
    }
    console.error('[TranslationQueue] 队列错误:', msg);
  });
} catch (error: unknown) {
  console.error(
    '[TranslationQueue] 初始化失败:',
    error instanceof Error ? error.message : String(error),
  );
  translationQueue = new Queue<TranslationJobData>(
    TRANSLATION_QUEUE_NAME,
    process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    { redis: bullRedisOptions },
  );
}

async function markQueuedForFeed(
  feedId: number,
  jobType: 'new_articles' | 'feed_all',
  totalHint?: number,
): Promise<void> {
  try {
    const prisma = await getPrisma();
    const feed = await prisma.feed.findUnique({
      where: { id: feedId },
      select: { user_id: true, title: true },
    });
    if (!feed?.user_id) return;
    const payload: {
      userId: number;
      feedId: number;
      feedTitle: string | null;
      jobType: 'new_articles' | 'feed_all';
      total?: number;
    } = {
      userId: feed.user_id,
      feedId,
      feedTitle: feed.title || null,
      jobType,
    };
    if (typeof totalHint === 'number' && Number.isFinite(totalHint) && totalHint > 0) {
      payload.total = Math.floor(totalHint);
    }
    markTranslationQueued(payload);
  } catch (error) {
    console.warn(
      `[TranslationQueue] 写入排队进度失败 feedId=${feedId}:`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function markBackfillRun(
  runId: number,
  data: {
    status?: string;
    progress?: number;
    progress_text?: string | null;
    started_at?: Date | null;
    finished_at?: Date | null;
    error?: string | null;
    stats?: unknown;
    bull_job_id?: string | null;
  },
): Promise<void> {
  const prisma = await getPrisma();
  await prisma.systemJobRun.update({
    where: { id: runId },
    data: {
      ...data,
      stats: data.stats as any,
    },
  });
}

async function isBackfillRunCancelled(runId: number): Promise<boolean> {
  const prisma = await getPrisma();
  const run = await prisma.systemJobRun.findUnique({
    where: { id: runId },
    select: { status: true },
  });
  return run?.status === 'cancelled';
}

export async function enqueueTranslateNewArticles(
  feedId: number,
  articleIds: number[],
): Promise<Queue.Job<TranslationJobData> | null> {
  if (!isTranslationQueueEnabled()) {
    console.warn('[TranslationQueue] TRANSLATION_QUEUE_ENABLED=0，跳过入队');
    return null;
  }
  if (!isRedisAvailable) {
    console.warn('[TranslationQueue] Redis 不可用，跳过新增文章翻译入队');
    return null;
  }
  if (!Number.isInteger(feedId) || feedId <= 0) return null;

  const uniqueIds = [...new Set(articleIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (!uniqueIds.length) return null;

  try {
    const job = await translationQueue.add(
      {
        type: 'new_articles',
        feedId,
        articleIds: uniqueIds,
      },
      {
        jobId: `translate-new-${feedId}-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 100,
      },
    );
    await markQueuedForFeed(feedId, 'new_articles', uniqueIds.length);
    return job;
  } catch (error) {
    console.error(
      `[TranslationQueue] 新增文章入队失败 feedId=${feedId}:`,
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

export async function enqueueTranslateFeedAll(
  feedId: number,
): Promise<Queue.Job<TranslationJobData> | null> {
  if (!isTranslationQueueEnabled()) {
    console.warn('[TranslationQueue] TRANSLATION_QUEUE_ENABLED=0，跳过入队');
    return null;
  }
  if (!isRedisAvailable) {
    console.warn('[TranslationQueue] Redis 不可用，跳过全量翻译入队');
    return null;
  }
  if (!Number.isInteger(feedId) || feedId <= 0) return null;

  const jobId = `translate-feed-${feedId}`;
  const payload: Extract<TranslationJobData, { type: 'feed_all' }> = {
    type: 'feed_all',
    feedId,
  };
  const jobOpts = {
    jobId,
    attempts: 2,
    backoff: { type: 'exponential' as const, delay: 5000 },
    removeOnComplete: 50,
    removeOnFail: 100,
  };

  try {
    try {
      const existing = await translationQueue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (state === 'completed' || state === 'failed') {
          await existing.remove();
        } else if (state === 'active' || state === 'waiting' || state === 'delayed') {
          await markQueuedForFeed(feedId, 'feed_all');
          return existing;
        }
      }
    } catch {
      // ignore lookup errors
    }

    const job = await translationQueue.add(payload, jobOpts);
    let totalHint = 0;
    try {
      const prisma = await getPrisma();
      // 排队进度按「待译」条数估算，避免把已译文章算进等待
      totalHint = await prisma.article.count({
        where: {
          feed_id: feedId,
          is_translated: false,
        },
      });
    } catch {
      // ignore
    }
    await markQueuedForFeed(feedId, 'feed_all', totalHint);
    return job;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/Job .* already exists|already exists/i.test(msg)) {
      try {
        const job = await translationQueue.add(payload, {
          ...jobOpts,
          jobId: `${jobId}-${Date.now()}`,
        });
        await markQueuedForFeed(feedId, 'feed_all');
        return job;
      } catch (retryError) {
        console.error(
          `[TranslationQueue] 全量入队失败 feedId=${feedId}:`,
          retryError instanceof Error ? retryError.message : String(retryError),
        );
        return null;
      }
    }
    console.error(`[TranslationQueue] 全量入队失败 feedId=${feedId}:`, msg);
    return null;
  }
}

export async function enqueueTranslateBackfill(
  runId: number,
): Promise<Queue.Job<TranslationJobData> | null> {
  if (!isTranslationQueueEnabled()) {
    console.warn('[TranslationQueue] TRANSLATION_QUEUE_ENABLED=0，跳过扫尾入队');
    await markBackfillRun(runId, {
      status: 'failed',
      finished_at: new Date(),
      progress_text: '翻译队列已禁用',
      error: 'TRANSLATION_QUEUE_ENABLED=0',
    });
    return null;
  }
  if (!isRedisAvailable) {
    console.warn('[TranslationQueue] Redis 不可用，跳过扫尾入队');
    await markBackfillRun(runId, {
      status: 'failed',
      finished_at: new Date(),
      progress_text: 'Redis 不可用',
      error: 'Redis 不可用',
    });
    return null;
  }
  if (!Number.isInteger(runId) || runId <= 0) return null;

  try {
    const prisma = await getPrisma();
    const jobRow = await prisma.systemJob.findUnique({
      where: { key: TRANSLATION_BACKFILL_JOB_KEY },
      select: { config: true },
    });
    parseTranslationBackfillConfig(jobRow?.config);

    const job = await translationQueue.add(
      { type: 'backfill', runId },
      {
        jobId: `translation-backfill-${runId}`,
        attempts: 1,
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    );
    await markBackfillRun(runId, {
      status: 'queued',
      bull_job_id: String(job.id),
    });
    return job;
  } catch (error) {
    await markBackfillRun(runId, {
      status: 'failed',
      finished_at: new Date(),
      progress_text: '入队失败',
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function cancelTranslationBackfillRun(runId: number): Promise<boolean> {
  const prisma = await getPrisma();
  const run = await prisma.systemJobRun.findUnique({ where: { id: runId } });
  if (!run || run.job_key !== TRANSLATION_BACKFILL_JOB_KEY) return false;
  if (run.status === 'success' || run.status === 'failed' || run.status === 'cancelled') {
    return false;
  }
  await markBackfillRun(runId, {
    status: 'cancelled',
    progress_text: '取消中…',
    finished_at: new Date(),
  });
  if (run.bull_job_id) {
    try {
      const job = await translationQueue.getJob(run.bull_job_id);
      if (job) {
        const state = await job.getState();
        if (state === 'waiting' || state === 'delayed') await job.remove();
        // active 任务靠 shouldCancel 在小块间隙退出；此处再尝试 moveToFailed 打断
        if (state === 'active') {
          try {
            await job.moveToFailed({ message: 'cancelled by admin' }, true);
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
  return true;
}

/** 回收进程中断留下的 queued/running 扫尾记录 */
export async function recoverStaleTranslationBackfillRuns(
  staleMinutes = 45,
): Promise<number> {
  const prisma = await getPrisma();
  const cutoff = new Date(Date.now() - staleMinutes * 60_000);
  const result = await prisma.systemJobRun.updateMany({
    where: {
      job_key: TRANSLATION_BACKFILL_JOB_KEY,
      status: { in: ['queued', 'running'] },
      OR: [
        { started_at: { lt: cutoff } },
        { AND: [{ started_at: null }, { created_at: { lt: cutoff } }] },
      ],
    },
    data: {
      status: 'failed',
      finished_at: new Date(),
      progress_text: '超时中止（僵尸任务回收）',
      error: `超过 ${staleMinutes} 分钟仍为 queued/running`,
    },
  });
  if (result.count) {
    console.warn(`[TranslationQueue] 回收僵尸扫尾 runs=${result.count}`);
  }
  return result.count;
}

export function startTranslationWorker(): void {
  if (workerStarted) return;
  workerStarted = true;

  if (!isTranslationQueueEnabled()) {
    console.log('[TranslationQueue] TRANSLATION_QUEUE_ENABLED=0，worker 未启动');
    return;
  }
  if (!isRedisAvailable) {
    console.warn('[TranslationQueue] Redis 不可用，worker 未启动');
    return;
  }

  void recoverStaleTranslationBackfillRuns().catch((err) => {
    console.warn(
      '[TranslationQueue] 僵尸扫尾回收失败:',
      err instanceof Error ? err.message : String(err),
    );
  });

  console.log('Starting translation worker...');
  // 翻译接口限流严，concurrency=1，批次内再批量提交
  translationQueue.process(1, async (job: Queue.Job<TranslationJobData>) => {
    const data = job.data;

    if (data.type === 'backfill') {
      const runId = data.runId;
      if (await isBackfillRunCancelled(runId)) {
        return { cancelled: true };
      }
      if (await hasActiveTranslationBackfillRun(runId)) {
        await markBackfillRun(runId, {
          status: 'cancelled',
          finished_at: new Date(),
          progress_text: '跳过（已有运行中）',
          error: '已有 queued/running 的 translation.backfill',
        });
        return { skipped: true };
      }

      await markBackfillRun(runId, {
        status: 'running',
        started_at: new Date(),
        progress: 0,
        progress_text: '开始扫尾',
      });

      try {
        const stats = await runTranslationBackfill({
          runId,
          shouldCancel: () => isBackfillRunCancelled(runId),
          onProgress: async (p) => {
            if (await isBackfillRunCancelled(runId)) return;
            await markBackfillRun(runId, {
              progress: p.progress,
              progress_text: p.progress_text,
              stats: p.stats,
            });
          },
        });

        if (stats.cancelled || (await isBackfillRunCancelled(runId))) {
          await markBackfillRun(runId, {
            status: 'cancelled',
            progress: 100,
            progress_text: '已取消',
            finished_at: new Date(),
            stats,
          });
          return stats;
        }

        await markBackfillRun(runId, {
          status: 'success',
          progress: 100,
          progress_text:
            `标题 ${stats.titleTranslated}/${stats.titleScanned}` +
            ` · 正文 ${stats.fulltextSuccess}/${stats.fulltextScanned}`,
          finished_at: new Date(),
          stats,
        });
        console.log(
          `[TranslationQueue] 扫尾完成 runId=${runId} ` +
            `title=${stats.titleTranslated}/${stats.titleScanned} ` +
            `fulltext=${stats.fulltextSuccess}/${stats.fulltextScanned}`,
        );
        return stats;
      } catch (error) {
        await markBackfillRun(runId, {
          status: 'failed',
          finished_at: new Date(),
          progress_text: '扫尾失败',
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    }

    try {
      if (data.type === 'new_articles') {
        const result = await translateArticlesByIdsForFeed(data.feedId, data.articleIds);
        console.log(
          `[TranslationQueue] 新增翻译完成 feedId=${data.feedId} ` +
            `translated=${result.translated}/${result.total} failed=${result.failed}` +
            (result.aborted ? ` aborted=${result.error || ''}` : ''),
        );
        if (result.aborted && result.translated === 0) {
          throw new Error(result.error || '翻译失败');
        }
        return result;
      }

      const result = await translateAllArticlesForFeed(data.feedId);
      console.log(
        `[TranslationQueue] 全量翻译完成 feedId=${data.feedId} ` +
          `translated=${result.translated}/${result.total} failed=${result.failed}` +
          (result.aborted ? ` aborted=${result.error || ''}` : ''),
      );
      if (result.aborted && result.translated === 0) {
        throw new Error(result.error || '翻译失败');
      }
      return result;
    } catch (error) {
      try {
        const prisma = await getPrisma();
        const feed = await prisma.feed.findUnique({
          where: { id: data.feedId },
          select: { user_id: true },
        });
        if (feed?.user_id) {
          markTranslationFailed({
            userId: feed.user_id,
            feedId: data.feedId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      } catch {
        // ignore progress write failure
      }
      throw error;
    }
  });
  console.log('Translation worker started');
}
