import { coercePubDateForDb, isValidPubDate } from '../../utils/pubDate';

/** 日期字段解析格式：auto 自动识别时间戳/字符串 */
export type JsonDateFormat = 'auto' | 'unix' | 'unix_s' | 'unix_ms' | 'iso';

export function normalizeJsonDateFormat(raw: unknown): JsonDateFormat {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (s === 'unix' || s === 'unix_s' || s === 'unix-seconds' || s === 'epoch' || s === 'timestamp') {
    return 'unix';
  }
  if (s === 'unix_ms' || s === 'unix-ms' || s === 'epoch_ms' || s === 'timestamp_ms') {
    return 'unix_ms';
  }
  if (s === 'iso' || s === 'string' || s === 'text') return 'iso';
  return 'auto';
}

function fromUnixSeconds(sec: number, now = new Date()): Date | undefined {
  if (!Number.isFinite(sec)) return undefined;
  const d = new Date(sec * 1000);
  return isValidPubDate(d, now) ? d : undefined;
}

function fromUnixMs(ms: number, now = new Date()): Date | undefined {
  if (!Number.isFinite(ms)) return undefined;
  const d = new Date(ms);
  return isValidPubDate(d, now) ? d : undefined;
}

/** 纯数字时间戳：10 位左右为秒，13 位左右为毫秒 */
export function looksLikeUnixTimestamp(value: unknown): 'unix' | 'unix_ms' | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const n = Math.trunc(value);
    if (n >= 1e12 && n < 1e14) return 'unix_ms';
    if (n >= 1e9 && n < 1e12) return 'unix';
    return null;
  }
  const text = String(value ?? '').trim();
  if (!/^\d{9,14}$/.test(text)) return null;
  if (text.length >= 13) return 'unix_ms';
  if (text.length >= 9 && text.length <= 11) return 'unix';
  return null;
}

/**
 * 将 JSON 日期字段解析为 Date。
 * - unix / unix_s：秒级时间戳（华尔街见闻 display_time）
 * - unix_ms：毫秒时间戳
 * - iso / 字符串：走现有文本日期解析
 * - auto：先看是否像时间戳，否则按文本解析
 */
export function parseJsonFeedDate(
  raw: unknown,
  format: JsonDateFormat = 'auto',
  now = new Date(),
): Date | undefined {
  if (raw == null || raw === '') return undefined;

  const mode = format === 'auto' ? looksLikeUnixTimestamp(raw) || 'iso' : format;

  if (mode === 'unix' || mode === 'unix_s') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    return fromUnixSeconds(n, now);
  }
  if (mode === 'unix_ms') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    return fromUnixMs(n, now);
  }

  // iso / 文本；若文本其实是数字时间戳，再兜底一次
  if (typeof raw === 'number') {
    const guess = looksLikeUnixTimestamp(raw);
    if (guess === 'unix') return fromUnixSeconds(raw, now);
    if (guess === 'unix_ms') return fromUnixMs(raw, now);
  }
  const text = String(raw).trim();
  const guess = looksLikeUnixTimestamp(text);
  if (guess === 'unix') return fromUnixSeconds(Number(text), now);
  if (guess === 'unix_ms') return fromUnixMs(Number(text), now);
  return coercePubDateForDb(text, now);
}

/** 根据样例值建议 dateFormat（供预览启发式） */
export function suggestDateFormatFromSample(raw: unknown): JsonDateFormat {
  const guess = looksLikeUnixTimestamp(raw);
  if (guess === 'unix') return 'unix';
  if (guess === 'unix_ms') return 'unix_ms';
  return 'auto';
}
