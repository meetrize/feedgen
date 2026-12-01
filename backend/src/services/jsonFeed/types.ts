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

export type JsonContentType =
  | 'application/json'
  | 'application/x-www-form-urlencoded'
  | 'text/plain';

/** json: JSON.stringify(body)；raw: 原样发 bodyRaw；form: 对象编成 key=value */
export type JsonBodyMode = 'json' | 'raw' | 'form';

export type JsonFeedRequestConfig = {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  responseType: 'json' | 'jsonp';
  contentType?: JsonContentType;
  bodyMode?: JsonBodyMode;
  body?: unknown;
  bodyRaw?: string;
  query?: Record<string, JsonQueryParam>;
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

/** 通达信等 ColName + Content 行表 → 对象数组 */
export type JsonListTransform = {
  type: 'resultSetTable';
  /** 如 $.ResultSets[1]；省略则自动选 Count 最大且含 ColName+Content 的集合 */
  resultSetPath?: string;
  colNamePath?: string;
  contentPath?: string;
};

export type JsonFeedRules = {
  kind: 'json';
  version: 1;
  request: JsonFeedRequestConfig;
  listPath: string;
  fields: JsonFeedFieldPaths;
  listTransform?: JsonListTransform;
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

function normalizeContentType(raw: unknown): JsonContentType | undefined {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (!s) return undefined;
  if (s.includes('json')) return 'application/json';
  if (s.includes('x-www-form-urlencoded') || s.includes('form-urlencoded')) {
    return 'application/x-www-form-urlencoded';
  }
  if (s.includes('text/plain') || s === 'text') return 'text/plain';
  return undefined;
}

function normalizeBodyMode(raw: unknown): JsonBodyMode | undefined {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (s === 'json' || s === 'raw' || s === 'form') return s;
  return undefined;
}

function normalizeListTransform(raw: unknown): JsonListTransform | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  if (o.type !== 'resultSetTable') return undefined;
  const out: JsonListTransform = { type: 'resultSetTable' };
  if (typeof o.resultSetPath === 'string' && o.resultSetPath.trim()) {
    out.resultSetPath = o.resultSetPath.trim();
  }
  if (typeof o.colNamePath === 'string' && o.colNamePath.trim()) {
    out.colNamePath = o.colNamePath.trim();
  }
  if (typeof o.contentPath === 'string' && o.contentPath.trim()) {
    out.contentPath = o.contentPath.trim();
  }
  return out;
}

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
  const contentType = normalizeContentType(requestIn.contentType);
  if (contentType) request.contentType = contentType;
  const bodyMode = normalizeBodyMode(requestIn.bodyMode);
  if (bodyMode) request.bodyMode = bodyMode;
  if (requestIn.body !== undefined) {
    request.body = requestIn.body;
  }
  if (typeof requestIn.bodyRaw === 'string') {
    request.bodyRaw = requestIn.bodyRaw;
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
  const listTransform = normalizeListTransform((raw as JsonFeedRules).listTransform);
  if (listTransform) out.listTransform = listTransform;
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
