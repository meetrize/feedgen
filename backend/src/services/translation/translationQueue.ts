import Queue from 'bull';

import { getPrisma } from '../../server';
import {
  translateAllArticlesForFeed,
  translateArticlesByIdsForFeed,
} from './articleTranslation';
import {
  markTranslationFailed,
  markTranslationQueued,
} from './translationProgress';

export type TranslationJobData =
  | { type: 'new_articles'; feedId: number; articleIds: number[] }
  | { type: 'feed_all'; feedId: number };

const QUEUE_NAME = 'translation-queue';
const bullRedisOptions = { maxRetriesPerRequest: null };

let translationQueue: Queue.Queue<TranslationJobData>;
let isRedisAvailable = true;
let workerStarted = false;

function isTranslationQueueEnabled(): boolean {
  return process.env.TRANSLATION_QUEUE_ENABLED !== '0';
}

try {
  translationQueue = new Queue<TranslationJobData>(
    QUEUE_NAME,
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
    QUEUE_NAME,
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
          OR: [{ title_zh: null }, { title_zh: '' }],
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

  console.log('Starting translation worker...');
  // 翻译接口限流严，concurrency=1，批次内再批量提交
  translationQueue.process(1, async (job: Queue.Job<TranslationJobData>) => {
    const data = job.data;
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
