import cron from 'node-cron';

import { prisma } from '../../server';
import {
  AI_REPORT_TICK_JOB_KEY,
  tickDueReportSchedules,
} from '../ai/reportScheduleService';
import { CALENDAR_FUTURE_SCAN_JOB_KEY } from '../calendar/futureScanConfig';
import { runFutureCalendarScan } from '../calendar/futureScanService';
import {
  DEDUP_JOB_KEY,
  enqueueDedupDay,
} from '../dedup/dedupQueue';
import { formatLocalDay } from '../dedup/dedupService';
import { FULLTEXT_JOB_KEY } from '../fulltext/fulltextConfig';
import { enqueueFulltextBackfill } from '../fulltext/fulltextQueue';
import { hasActiveTranslationBackfillRun } from '../translation/translationBackfill';
import { TRANSLATION_BACKFILL_JOB_KEY } from '../translation/translationBackfillConfig';
import { enqueueTranslateBackfill } from '../translation/translationQueue';
import { ensureBuiltinJobsSeeded } from './jobRegistry';

type ScheduledHandle = { stop: () => void };

const handles = new Map<string, ScheduledHandle>();
let started = false;
let aiReportTickRunning = false;

async function triggerCronJob(jobKey: string): Promise<void> {
  const job = await prisma.systemJob.findUnique({ where: { key: jobKey } });
  if (!job || !job.enabled) return;

  if (jobKey === DEDUP_JOB_KEY) {
    const run = await prisma.systemJobRun.create({
      data: {
        job_key: jobKey,
        status: 'queued',
        progress: 0,
        progress_text: '定时触发',
        triggered_by: 'cron',
        stats: { run_day: formatLocalDay() },
      },
    });
    await enqueueDedupDay({
      runId: run.id,
      run_day: formatLocalDay(),
      config: (job.config || {}) as any,
    });
    return;
  }

  if (jobKey === FULLTEXT_JOB_KEY) {
    const run = await prisma.systemJobRun.create({
      data: {
        job_key: jobKey,
        status: 'queued',
        progress: 0,
        progress_text: '定时补扫',
        triggered_by: 'cron',
        stats: {},
      },
    });
    await enqueueFulltextBackfill(run.id);
    return;
  }

  if (jobKey === TRANSLATION_BACKFILL_JOB_KEY) {
    if (await hasActiveTranslationBackfillRun()) {
      console.log('[JobScheduler] translation.backfill 跳过（已有运行中）');
      return;
    }
    const run = await prisma.systemJobRun.create({
      data: {
        job_key: jobKey,
        status: 'queued',
        progress: 0,
        progress_text: '定时扫尾',
        triggered_by: 'cron',
        stats: {},
      },
    });
    await enqueueTranslateBackfill(run.id);
    return;
  }

  if (jobKey === AI_REPORT_TICK_JOB_KEY) {
    if (aiReportTickRunning) return;
    aiReportTickRunning = true;
    const run = await prisma.systemJobRun.create({
      data: {
        job_key: jobKey,
        status: 'running',
        progress: 0,
        progress_text: '扫描定时报告',
        started_at: new Date(),
        triggered_by: 'cron',
        stats: {},
      },
    });
    try {
      const stats = await tickDueReportSchedules();
      await prisma.systemJobRun.update({
        where: { id: run.id },
        data: {
          status: 'success',
          progress: 100,
          progress_text: `扫描 ${stats.scanned} · 执行 ${stats.ran}`,
          finished_at: new Date(),
          stats: stats as any,
        },
      });
    } catch (err) {
      await prisma.systemJobRun.update({
        where: { id: run.id },
        data: {
          status: 'failed',
          progress_text: '扫描失败',
          finished_at: new Date(),
          error: err instanceof Error ? err.message : String(err),
        },
      });
      throw err;
    } finally {
      aiReportTickRunning = false;
    }
    return;
  }

  if (jobKey === CALENDAR_FUTURE_SCAN_JOB_KEY) {
    const run = await prisma.systemJobRun.create({
      data: {
        job_key: jobKey,
        status: 'running',
        progress: 0,
        progress_text: '扫描今日新闻日程',
        started_at: new Date(),
        triggered_by: 'cron',
        stats: {},
      },
    });
    try {
      const stats = await runFutureCalendarScan({
        runId: run.id,
        config: (job.config || {}) as any,
      });
      await prisma.systemJobRun.update({
        where: { id: run.id },
        data: {
          status: 'success',
          progress: 100,
          progress_text: stats.disabled
            ? '已禁用'
            : `扫描 ${stats.scanned} · 命中 ${stats.titleHits} · 写入 ${stats.eventsUpserted}`,
          finished_at: new Date(),
          stats: stats as any,
        },
      });
    } catch (err) {
      const busy = err && typeof err === 'object' && (err as any).code === 'SCAN_BUSY';
      await prisma.systemJobRun.update({
        where: { id: run.id },
        data: {
          status: busy ? 'cancelled' : 'failed',
          progress_text: busy ? '跳过（已有运行中）' : '扫描失败',
          finished_at: new Date(),
          error: err instanceof Error ? err.message : String(err),
        },
      });
      if (!busy) throw err;
    }
  }
}

function rescheduleOne(key: string, cronExpr: string, enabled: boolean): void {
  const existing = handles.get(key);
  if (existing) {
    existing.stop();
    handles.delete(key);
  }
  if (!enabled) return;
  if (!cronExpr || cronExpr === '—' || !cron.validate(cronExpr)) {
    console.warn(`[JobScheduler] 无效 cron，跳过 ${key}: ${cronExpr}`);
    return;
  }
  const task = cron.schedule(cronExpr, () => {
    triggerCronJob(key).catch((err) => {
      console.error(
        `[JobScheduler] 触发 ${key} 失败:`,
        err instanceof Error ? err.message : String(err),
      );
    });
  });
  handles.set(key, task);
}

/** 从 DB 重载可调度任务的 cron */
export async function reloadJobSchedules(): Promise<void> {
  const jobs = await prisma.systemJob.findMany({
    where: { enabled: true },
  });
  const activeKeys = new Set<string>();
  for (const job of jobs) {
    activeKeys.add(job.key);
    rescheduleOne(job.key, job.cron, true);
  }
  for (const [key, handle] of handles) {
    if (!activeKeys.has(key)) {
      handle.stop();
      handles.delete(key);
    }
  }
}

export async function startJobScheduler(): Promise<void> {
  if (started) return;
  if (process.env.JOB_SCHEDULER_ENABLED === '0') {
    console.log('[JobScheduler] disabled (JOB_SCHEDULER_ENABLED=0)');
    return;
  }
  started = true;
  await ensureBuiltinJobsSeeded();
  await reloadJobSchedules();
  console.log(`[JobScheduler] started, ${handles.size} cron job(s)`);
}

export function stopJobScheduler(): void {
  for (const [, h] of handles) h.stop();
  handles.clear();
  started = false;
}
