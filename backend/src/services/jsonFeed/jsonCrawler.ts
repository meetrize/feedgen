import axios from 'axios';

import { withAxiosProxy } from '../proxyConfig';
import { normalizeJsonDateFormat, parseJsonFeedDate } from './dateParse';
import { applyListTransform } from './listTransform';
import { asString, getByPath } from './jsonPath';
import {
  normalizeJsonFeedRules,
  type JsonFeedArticle,
  type JsonFeedRequestConfig,
  type JsonFeedRules,
  type JsonQueryParam,
} from './types';

function stripJsonp(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return text;
  if (text.startsWith('{') || text.startsWith('[')) return text;
  const m = text.match(/^[^(]+\(\s*([\s\S]*)\s*\)\s*;?\s*$/);
  if (m?.[1]) return m[1].trim();
  return text;
}

function parseResponseBody(raw: string, responseType: 'json' | 'jsonp'): unknown {
  // Content-Type 可能谎称 form-urlencoded，正文仍按 JSON / JSONP 解析
  const body = responseType === 'jsonp' ? stripJsonp(raw) : stripJsonp(raw);
  try {
    return JSON.parse(body);
  } catch (err) {
    throw new Error(`响应不是合法 JSON：${err instanceof Error ? err.message : String(err)}`);
  }
}

function resolveQueryValue(
  param: JsonQueryParam,
  state: Record<string, string> | undefined,
  key: string,
): string {
  if (param.mode === 'now') return String(Date.now());
  if (param.mode === 'fromResponse') {
    const fromState = state?.[key];
    if (fromState != null && fromState !== '') return fromState;
    return param.value != null ? String(param.value) : '';
  }
  return param.value != null ? String(param.value) : '';
}

export function buildRequestUrl(
  baseUrl: string,
  rules: JsonFeedRules,
  state?: Record<string, string>,
): string {
  const u = new URL(baseUrl);
  if (rules.request.responseType === 'json') {
    u.searchParams.delete('callback');
    u.searchParams.delete('jsonp');
    u.searchParams.delete('cb');
  }
  const query = rules.request.query || {};
  for (const [key, param] of Object.entries(query)) {
    const value = resolveQueryValue(param, state || rules.state, key);
    u.searchParams.set(key, value);
  }
  if (rules.request.responseType === 'jsonp' && !u.searchParams.has('callback')) {
    u.searchParams.set('callback', `jQuery${Date.now()}`);
  }
  return u.toString();
}

function encodeFormBody(body: unknown): string {
  const params = new URLSearchParams();
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return params.toString();
  }
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (v == null) {
      params.set(k, '');
      continue;
    }
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      params.set(k, String(v));
      continue;
    }
    params.set(k, JSON.stringify(v));
  }
  return params.toString();
}

/** 按 contentType + bodyMode 组装 POST body 与 Content-Type */
export function buildRequestBody(request: JsonFeedRequestConfig): {
  data: string | undefined;
  contentType: string | undefined;
} {
  const method = request.method || 'GET';
  if (method !== 'POST') return { data: undefined, contentType: undefined };

  const bodyMode = request.bodyMode || (request.bodyRaw != null ? 'raw' : request.body != null ? 'json' : undefined);
  if (!bodyMode) return { data: undefined, contentType: request.contentType };

  if (bodyMode === 'raw') {
    const raw = request.bodyRaw != null ? String(request.bodyRaw) : JSON.stringify(request.body ?? {});
    return {
      data: raw,
      contentType: request.contentType || 'application/x-www-form-urlencoded; charset=UTF-8',
    };
  }

  if (bodyMode === 'form') {
    return {
      data: encodeFormBody(request.body ?? {}),
      contentType: request.contentType || 'application/x-www-form-urlencoded; charset=UTF-8',
    };
  }

  // json
  return {
    data: JSON.stringify(request.body ?? {}),
    contentType: request.contentType || 'application/json; charset=UTF-8',
  };
}

function applyUrlTemplate(template: string, item: Record<string, unknown>, externalId: string): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name: string) => {
    if (name === 'externalId' || name === 'id') return encodeURIComponent(externalId || asString(item[name]));
    const v = item[name];
    return encodeURIComponent(asString(v));
  });
}

function relativePath(path: string): string {
  const p = String(path || '').trim();
  if (p.startsWith('$.')) return p.slice(2);
  if (p.startsWith('$')) return p.slice(1).replace(/^\./, '');
  return p;
}

/**
 * 应用 listTransform 后得到可用于映射的 payload 与 listPath。
 * 预览 API 也应调用此函数，保证树与试解析一致。
 */
export function preparePayloadForMapping(
  payload: unknown,
  rules: JsonFeedRules,
): { payload: unknown; listPath: string; usedResultSetPath?: string } {
  if (!rules.listTransform) {
    return { payload, listPath: rules.listPath };
  }
  const transformed = applyListTransform(payload, rules.listTransform);
  return {
    payload: transformed.payload,
    listPath: transformed.listPathOverride || rules.listPath,
    ...(transformed.usedResultSetPath ? { usedResultSetPath: transformed.usedResultSetPath } : {}),
  };
}

export function mapItemsFromPayload(
  payload: unknown,
  rules: JsonFeedRules,
  options?: { feedUrl?: string },
): { articles: JsonFeedArticle[]; nextState: Record<string, string> } {
  const prepared = preparePayloadForMapping(payload, rules);
  const listRaw = getByPath(prepared.payload, prepared.listPath);
  if (!Array.isArray(listRaw)) {
    throw new Error(`listPath「${prepared.listPath}」未指向数组`);
  }

  const articles: JsonFeedArticle[] = [];
  for (const rawItem of listRaw) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
    const item = rawItem as Record<string, unknown>;
    const title = asString(getByPath(item, relativePath(rules.fields.title)));
    if (!title) continue;

    const externalId = rules.fields.externalId
      ? asString(getByPath(item, relativePath(rules.fields.externalId)))
      : '';

    let url = rules.fields.url
      ? asString(getByPath(item, relativePath(rules.fields.url)))
      : '';
    if (!url && rules.fields.urlTemplate) {
      url = applyUrlTemplate(rules.fields.urlTemplate, item, externalId);
    }
    if (!url && externalId && options?.feedUrl) {
      try {
        const host = new URL(options.feedUrl).hostname;
        url = `jsonfeed://${host}/${encodeURIComponent(externalId)}`;
      } catch {
        url = `jsonfeed:item/${encodeURIComponent(externalId)}`;
      }
    }

    const description = rules.fields.description
      ? asString(getByPath(item, relativePath(rules.fields.description)))
      : '';
    const author = rules.fields.author
      ? asString(getByPath(item, relativePath(rules.fields.author)))
      : '';
    const thumbnail = rules.fields.thumbnail
      ? asString(getByPath(item, relativePath(rules.fields.thumbnail)))
      : '';
    const dateRaw = rules.fields.date
      ? getByPath(item, relativePath(rules.fields.date))
      : undefined;
    const dateFormat = normalizeJsonDateFormat(rules.transforms?.dateFormat);
    const pub = dateRaw != null && dateRaw !== '' ? parseJsonFeedDate(dateRaw, dateFormat) : undefined;

    articles.push({
      title,
      url: url || null,
      description: description || null,
      author: author || null,
      thumbnail_url: thumbnail || null,
      pub_date: pub || null,
      external_id: externalId || null,
    });
  }

  const nextState: Record<string, string> = { ...(rules.state || {}) };
  const query = rules.request.query || {};
  for (const [key, param] of Object.entries(query)) {
    if (param.mode !== 'fromResponse' || !param.path) continue;
    const v = asString(getByPath(payload, param.path));
    if (v) nextState[key] = v;
  }

  return { articles, nextState };
}

export async function fetchJsonFeedPayload(
  feedUrl: string,
  rulesInput: JsonFeedRules | unknown,
  useProxy?: boolean,
): Promise<{ payload: unknown; finalUrl: string; rules: JsonFeedRules }> {
  const rules = normalizeJsonFeedRules(rulesInput);
  if (!rules) throw new Error('无效的 JSON 订阅规则');

  const finalUrl = buildRequestUrl(feedUrl, rules, rules.state);
  const method = rules.request.method || 'GET';
  const { data: bodyData, contentType } = buildRequestBody(rules.request);

  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'application/json, text/javascript, */*;q=0.1',
    ...(rules.request.headers || {}),
  };
  if (contentType) {
    headers['Content-Type'] = contentType;
  }

  const axiosConfig = withAxiosProxy(
    {
      method,
      url: finalUrl,
      headers,
      timeout: 30000,
      responseType: 'text' as const,
      transformResponse: [(data) => data],
      validateStatus: () => true,
      data: method === 'POST' ? bodyData : undefined,
    },
    useProxy,
  );

  const res = await axios.request(axiosConfig);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status}：${String(res.data || '').slice(0, 200)}`);
  }
  const payload = parseResponseBody(String(res.data ?? ''), rules.request.responseType);
  return { payload, finalUrl, rules };
}

export async function crawlJsonFeed(
  feedUrl: string,
  rulesInput: JsonFeedRules | unknown,
  useProxy?: boolean,
): Promise<{ articles: JsonFeedArticle[]; nextState: Record<string, string>; finalUrl: string }> {
  const { payload, finalUrl, rules } = await fetchJsonFeedPayload(feedUrl, rulesInput, useProxy);
  const { articles, nextState } = mapItemsFromPayload(payload, rules, { feedUrl });
  return { articles, nextState, finalUrl };
}
