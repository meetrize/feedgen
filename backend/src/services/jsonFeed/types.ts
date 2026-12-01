/** JSON API 订阅规则（存于 Feed.selector_rules，kind=json） */

import { normalizeJsonDateFormat, type JsonDateFormat } from './dateParse';

export type { JsonDateFormat };

export type JsonQueryParamMode = 'fixed' | 'now' | 'fromResponse';

export type JsonQueryParam = {
  mode: JsonQueryParamMode;
  /** fixed 模式的值；fromResponse 时作首次缺省 */
  value?: string;
  /** fromResponse：从整份响应取路径写入下次请求 */
  path?: string;
};

export type JsonFeedRequestConfig = {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  responseType: 'json' | 'jsonp';
  query?: Record<string, JsonQueryParam>;
  body?: unknown;
};

export type JsonFeedFieldPaths = {
  /** 相对 list item 的路径，如 title 或 $.title */
  title: string;
  url?: string;
  /** 无 url 字段时用模板，占位符 {字段名} 取 item 同名键或已映射 externalId */
  urlTemplate?: string;
  description?: string;
  date?: string;
  author?: string;
  thumbnail?: string;
  externalId?: string;
};

export type JsonFeedRules = {
  kind: 'json';
  version: 1;
  request: JsonFeedRequestConfig;
  listPath: string;
  fields: JsonFeedFieldPaths;
  transforms?: {
    /** auto | unix(秒) | unix_ms | iso */
    dateFormat?: JsonDateFormat;
  };
  pagination?: {
    enabled: boolean;
    maxPages?: number;
  };
  /** 运行时游标等（写回 DB） */
  state?: Record<string, string>;
};

export type JsonFeedArticle = {
  title: string;
  url: string | null;
  description: string | null;
  author: string | null;
  thumbnail_url: string | null;
  pub_date: Date | string | null;
  external_id: string | null;
};

export function isJsonFeedRules(value: unknown): value is JsonFeedRules {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  if (o.kind !== 'json') return false;
  if (!o.fields || typeof o.fields !== 'object') return false;
  const fields = o.fields as Record<string, unknown>;
  if (typeof fields.title !== 'string' || !fields.title.trim()) return false;
  if (typeof o.listPath !== 'string' || !o.listPath.trim()) return false;
  return true;
}

export function normalizeJsonFeedRules(raw: unknown): JsonFeedRules | null {
  if (!isJsonFeedRules(raw)) return null;
  const requestIn = (raw.request && typeof raw.request === 'object' ? raw.request : {}) as JsonFeedRequestConfig;
  const request: JsonFeedRequestConfig = {
    method: requestIn.method === 'POST' ? 'POST' : 'GET',
    responseType: requestIn.responseType === 'jsonp' ? 'jsonp' : 'json',
  };
  if (requestIn.headers && typeof requestIn.headers === 'object') {
    request.headers = requestIn.headers;
  }
  if (requestIn.query && typeof requestIn.query === 'object') {
    request.query = requestIn.query;
  }
  if (requestIn.body !== undefined) {
    request.body = requestIn.body;
  }

  const fields: JsonFeedFieldPaths = {
    title: String(raw.fields.title).trim(),
  };
  if (raw.fields.url) fields.url = String(raw.fields.url).trim();
  if (raw.fields.urlTemplate) fields.urlTemplate = String(raw.fields.urlTemplate).trim();
  if (raw.fields.description) fields.description = String(raw.fields.description).trim();
  if (raw.fields.date) fields.date = String(raw.fields.date).trim();
  if (raw.fields.author) fields.author = String(raw.fields.author).trim();
  if (raw.fields.thumbnail) fields.thumbnail = String(raw.fields.thumbnail).trim();
  if (raw.fields.externalId) fields.externalId = String(raw.fields.externalId).trim();

  const out: JsonFeedRules = {
    kind: 'json',
    version: 1,
    request,
    listPath: String(raw.listPath).trim(),
    fields,
    pagination:
      raw.pagination && typeof raw.pagination === 'object'
        ? {
            enabled: raw.pagination.enabled === true,
            maxPages: Number.isFinite(Number(raw.pagination.maxPages))
              ? Math.max(1, Math.floor(Number(raw.pagination.maxPages)))
              : 1,
          }
        : { enabled: false, maxPages: 1 },
  };
  if (raw.transforms && typeof raw.transforms === 'object') {
    const t = raw.transforms as { dateFormat?: unknown };
    out.transforms = {
      dateFormat: normalizeJsonDateFormat(t.dateFormat),
    };
  }
  if (raw.state && typeof raw.state === 'object') {
    out.state = { ...raw.state };
  }
  return out;
}
