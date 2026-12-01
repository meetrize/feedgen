import axios from 'axios';

import { withAxiosProxy } from '../proxyConfig';
import { normalizeJsonDateFormat, parseJsonFeedDate } from './dateParse';
import { asString, getByPath } from './jsonPath';
import {
  normalizeJsonFeedRules,
  type JsonFeedArticle,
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
  // 去掉一次性 JSONP callback，由 responseType 决定解析方式
  if (rules.request.responseType === 'json') {
    u.searchParams.delete('callback');
    u.searchParams.delete('jsonp');
    u.searchParams.delete('cb');
  }
  const query = rules.request.query || {};
  for (const [key, param] of Object.entries(query)) {
    const value = resolveQueryValue(param, state || rules.state, key);
    // 即使空字符串也写入（如东方财富要求 sortEnd 参数存在）
    u.searchParams.set(key, value);
  }
  if (rules.request.responseType === 'jsonp' && !u.searchParams.has('callback')) {
    u.searchParams.set('callback', `jQuery${Date.now()}`);
  }
  return u.toString();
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

export function mapItemsFromPayload(
  payload: unknown,
  rules: JsonFeedRules,
  options?: { feedUrl?: string },
): { articles: JsonFeedArticle[]; nextState: Record<string, string> } {
  const listRaw = getByPath(payload, rules.listPath);
  if (!Array.isArray(listRaw)) {
    throw new Error(`listPath「${rules.listPath}」未指向数组`);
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
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'application/json, text/javascript, */*;q=0.1',
    ...(rules.request.headers || {}),
  };

  const axiosConfig = withAxiosProxy(
    {
      method,
      url: finalUrl,
      headers,
      timeout: 30000,
      responseType: 'text' as const,
      transformResponse: [(data) => data],
      validateStatus: () => true,
      data: method === 'POST' ? rules.request.body : undefined,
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
