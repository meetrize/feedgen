import { suggestDateFormatFromSample, type JsonDateFormat } from './dateParse';
import { asString, getByPath } from './jsonPath';
import type { JsonFeedFieldPaths } from './types';

const TITLE_KEYS = /^(title|name|headline|subject|bt|newsTitle|highlight_title)$/i;
const DESC_KEYS =
  /^(summary|desc|description|content_text|contentText|content|digest|abstract|brief|intro)$/i;
const URL_KEYS = /^(url|uri|link|href|pcUrl|mobileUrl|shareUrl|detailUrl|newsUrl)$/i;
const DATE_KEYS =
  /^(display_time|displayTime|showTime|Issue_date|issue_date|pubDate|publishTime|published_at|published|timestamp|time|date|ctime|createTime|updateTime|created_at)$/i;
const ID_KEYS = /^(code|id|rec_id|newsId|articleId|uuid|guid|uniqueId)$/i;
const AUTHOR_KEYS = /^(author|source|Info_Src|media|mediaName)$/i;
const THUMB_KEYS = /^(image|img|thumbnail|thumb|pic|cover|coverUrl)$/i;

function scoreArrayAsList(arr: unknown[]): number {
  if (!arr.length) return 0;
  const sample = arr.slice(0, Math.min(8, arr.length));
  let objectish = 0;
  let withTitle = 0;
  for (const item of sample) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    objectish += 1;
    const keys = Object.keys(item as object);
    if (keys.some((k) => TITLE_KEYS.test(k))) withTitle += 1;
  }
  return objectish * 10 + withTitle * 20 + Math.min(arr.length, 50);
}

/** 在 JSON 中寻找最像「文章列表」的数组路径 */
export function suggestListPath(root: unknown): string | null {
  type Cand = { path: string; score: number };
  const cands: Cand[] = [];

  function walk(node: unknown, path: string, depth: number) {
    if (node == null || depth > 8) return;
    if (Array.isArray(node)) {
      const score = scoreArrayAsList(node);
      if (score > 0) cands.push({ path, score });
      if (node[0] != null && typeof node[0] === 'object') {
        walk(node[0], `${path}[0]`, depth + 1);
      }
      return;
    }
    if (typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const child = path === '$' ? `$.${k}` : `${path}.${k}`;
      walk(v, child, depth + 1);
    }
  }

  walk(root, '$', 0);
  cands.sort((a, b) => b.score - a.score);
  return cands[0]?.path || null;
}

function findKeyInSample(sample: Record<string, unknown>, re: RegExp): string | undefined {
  for (const k of Object.keys(sample)) {
    if (re.test(k)) return k;
  }
  return undefined;
}

export function suggestFieldPaths(
  root: unknown,
  listPath: string,
): Partial<JsonFeedFieldPaths> & { dateFormat?: JsonDateFormat } {
  const list = getByPath(root, listPath);
  if (!Array.isArray(list) || !list.length) return {};
  const first = list.find((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (!first || typeof first !== 'object') return {};
  const sample = first as Record<string, unknown>;

  const fields: Partial<JsonFeedFieldPaths> & { dateFormat?: JsonDateFormat } = {};
  const title = findKeyInSample(sample, TITLE_KEYS);
  if (title) fields.title = title;
  const description = findKeyInSample(sample, DESC_KEYS);
  if (description) fields.description = description;
  const url = findKeyInSample(sample, URL_KEYS);
  if (url) {
    const uv = asString(sample[url]);
    if (uv.startsWith('http') || uv.startsWith('/')) fields.url = url;
  }
  const date = findKeyInSample(sample, DATE_KEYS);
  if (date) {
    fields.date = date;
    fields.dateFormat = suggestDateFormatFromSample(sample[date]);
  }
  const externalId = findKeyInSample(sample, ID_KEYS);
  if (externalId) fields.externalId = externalId;
  const author = findKeyInSample(sample, AUTHOR_KEYS);
  if (author) fields.author = author;
  const thumbnail = findKeyInSample(sample, THUMB_KEYS);
  if (thumbnail) fields.thumbnail = thumbnail;

  return fields;
}
