export type TranslationQueueStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'done'
  | 'failed'
  | 'cancelled';

export type TranslationProgress = {
  status: TranslationQueueStatus;
  feed_id: number;
  feed_title: string | null;
  job_type: 'new_articles' | 'feed_all' | null;
  /** 已处理文案条数（标题/摘要去重后） */
  processed: number;
  /** 待译文案总条数 */
  total: number;
  /** 已成功回写的文章数 */
  translated_articles: number;
  /** 失败文章数 */
  failed_articles: number;
  percent: number;
  updated_at: number;
  started_at: number | null;
  finished_at: number | null;
  error: string | null;
  user_id: number;
  message: string | null;
};

const progressByFeed = new Map<string, TranslationProgress>();
/** 每个用户最近一次活跃任务的 feedId，便于前端不指定 feed 时拉取 */
const latestFeedByUser = new Map<number, number>();

function keyOf(userId: number, feedId: number): string {
  return `${userId}:${feedId}`;
}

function clampPercent(processed: number, total: number): number {
  if (!total || total <= 0) return processed > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((processed / total) * 100)));
}

function buildMessage(progress: TranslationProgress): string {
  if (progress.status === 'queued') {
    return progress.total > 0
      ? `翻译排队中（约 ${progress.total} 条）…`
      : '翻译排队中…';
  }
  if (progress.status === 'running') {
    if (progress.total > 0) {
      return `翻译中 ${progress.processed}/${progress.total}（${progress.percent}%）`;
    }
    return '翻译中…';
  }
  if (progress.status === 'done') {
    return `翻译完成：成功 ${progress.translated_articles} 篇` +
      (progress.failed_articles > 0 ? `，失败 ${progress.failed_articles} 篇` : '');
  }
  if (progress.status === 'failed') {
    return progress.error || '翻译失败';
  }
  if (progress.status === 'cancelled') {
    return '翻译已停止';
  }
  return '';
}

function touch(progress: TranslationProgress): TranslationProgress {
  const next = { ...progress, message: buildMessage(progress) };
  progressByFeed.set(keyOf(progress.user_id, progress.feed_id), next);
  latestFeedByUser.set(progress.user_id, progress.feed_id);
  return next;
}

export function getTranslationProgress(
  userId: number,
  feedId?: number | null,
): TranslationProgress | null {
  if (feedId != null && Number.isInteger(feedId) && feedId > 0) {
    return progressByFeed.get(keyOf(userId, feedId)) || null;
  }
  const latestFeedId = latestFeedByUser.get(userId);
  if (!latestFeedId) return null;
  return progressByFeed.get(keyOf(userId, latestFeedId)) || null;
}

export function markTranslationQueued(input: {
  userId: number;
  feedId: number;
  feedTitle?: string | null;
  jobType: 'new_articles' | 'feed_all';
  total?: number;
}): TranslationProgress {
  const now = Date.now();
  const prev = progressByFeed.get(keyOf(input.userId, input.feedId));
  return touch({
    status: 'queued',
    feed_id: input.feedId,
    feed_title: input.feedTitle ?? prev?.feed_title ?? null,
    job_type: input.jobType,
    processed: 0,
    total: Math.max(0, Math.floor(input.total ?? prev?.total ?? 0)),
    translated_articles: 0,
    failed_articles: 0,
    percent: 0,
    updated_at: now,
    started_at: null,
    finished_at: null,
    error: null,
    user_id: input.userId,
    message: null,
  });
}

export function markTranslationRunning(input: {
  userId: number;
  feedId: number;
  feedTitle?: string | null;
  jobType: 'new_articles' | 'feed_all';
  total: number;
}): TranslationProgress {
  const now = Date.now();
  const prev = progressByFeed.get(keyOf(input.userId, input.feedId));
  return touch({
    status: 'running',
    feed_id: input.feedId,
    feed_title: input.feedTitle ?? prev?.feed_title ?? null,
    job_type: input.jobType,
    processed: 0,
    total: Math.max(0, Math.floor(input.total || 0)),
    translated_articles: 0,
    failed_articles: 0,
    percent: 0,
    updated_at: now,
    started_at: now,
    finished_at: null,
    error: null,
    user_id: input.userId,
    message: null,
  });
}

export function updateTranslationProgress(input: {
  userId: number;
  feedId: number;
  processed: number;
  total?: number;
  translatedArticles?: number;
  failedArticles?: number;
}): TranslationProgress {
  const key = keyOf(input.userId, input.feedId);
  const prev = progressByFeed.get(key);
  const now = Date.now();
  const total = Math.max(0, Math.floor(input.total ?? prev?.total ?? 0));
  const processed = Math.max(0, Math.floor(input.processed || 0));
  return touch({
    status: 'running',
    feed_id: input.feedId,
    feed_title: prev?.feed_title ?? null,
    job_type: prev?.job_type ?? null,
    processed,
    total,
    translated_articles: Math.max(
      0,
      Math.floor(input.translatedArticles ?? prev?.translated_articles ?? 0),
    ),
    failed_articles: Math.max(
      0,
      Math.floor(input.failedArticles ?? prev?.failed_articles ?? 0),
    ),
    percent: clampPercent(processed, total),
    updated_at: now,
    started_at: prev?.started_at || now,
    finished_at: null,
    error: null,
    user_id: input.userId,
    message: null,
  });
}

export function markTranslationDone(input: {
  userId: number;
  feedId: number;
  translatedArticles: number;
  failedArticles: number;
  total?: number;
}): TranslationProgress {
  const key = keyOf(input.userId, input.feedId);
  const prev = progressByFeed.get(key);
  const now = Date.now();
  const total = Math.max(0, Math.floor(input.total ?? prev?.total ?? 0));
  return touch({
    status: 'done',
    feed_id: input.feedId,
    feed_title: prev?.feed_title ?? null,
    job_type: prev?.job_type ?? null,
    processed: total || prev?.processed || 0,
    total,
    translated_articles: Math.max(0, Math.floor(input.translatedArticles || 0)),
    failed_articles: Math.max(0, Math.floor(input.failedArticles || 0)),
    percent: 100,
    updated_at: now,
    started_at: prev?.started_at || now,
    finished_at: now,
    error: null,
    user_id: input.userId,
    message: null,
  });
}

export function markTranslationFailed(input: {
  userId: number;
  feedId: number;
  error: string;
}): TranslationProgress {
  const key = keyOf(input.userId, input.feedId);
  const prev = progressByFeed.get(key);
  const now = Date.now();
  return touch({
    status: 'failed',
    feed_id: input.feedId,
    feed_title: prev?.feed_title ?? null,
    job_type: prev?.job_type ?? null,
    processed: prev?.processed || 0,
    total: prev?.total || 0,
    translated_articles: prev?.translated_articles || 0,
    failed_articles: prev?.failed_articles || 0,
    percent: prev?.percent || 0,
    updated_at: now,
    started_at: prev?.started_at || now,
    finished_at: now,
    error: String(input.error || '翻译失败').slice(0, 500),
    user_id: input.userId,
    message: null,
  });
}

export function markTranslationCancelled(input: {
  userId: number;
  feedId: number;
}): TranslationProgress {
  const key = keyOf(input.userId, input.feedId);
  const prev = progressByFeed.get(key);
  const now = Date.now();
  return touch({
    status: 'cancelled',
    feed_id: input.feedId,
    feed_title: prev?.feed_title ?? null,
    job_type: prev?.job_type ?? null,
    processed: prev?.processed || 0,
    total: prev?.total || 0,
    translated_articles: prev?.translated_articles || 0,
    failed_articles: prev?.failed_articles || 0,
    percent: prev?.percent || 0,
    updated_at: now,
    started_at: prev?.started_at || now,
    finished_at: now,
    error: null,
    user_id: input.userId,
    message: null,
  });
}
