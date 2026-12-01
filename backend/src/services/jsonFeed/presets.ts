import type { JsonFeedRules } from './types';

export type JsonFeedPreset = {
  id: string;
  name: string;
  description: string;
  /** 用于匹配 URL 的正则或子串 */
  match: RegExp;
  sampleUrl: string;
  rules: JsonFeedRules;
  defaultTitle: string;
};

/** 东方财富快讯列表（JSON / JSONP 均可） */
export const EASTMONEY_FAST_NEWS_PRESET: JsonFeedPreset = {
  id: 'eastmoney-fast-news',
  name: '东方财富快讯',
  description: 'np-weblist getFastNewsList：title / summary / showTime / code',
  match: /np-weblist\.eastmoney\.com\/comm\/web\/getFastNewsList/i,
  sampleUrl:
    'https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=50&req_trace=1&_=1',
  defaultTitle: '东方财富快讯',
  rules: {
    kind: 'json',
    version: 1,
    request: {
      method: 'GET',
      responseType: 'json',
      headers: {
        Accept: 'application/json, text/javascript, */*;q=0.1',
        Referer: 'https://finance.eastmoney.com/',
      },
      query: {
        req_trace: { mode: 'now' },
        _: { mode: 'now' },
        // 首期只拉第一页（最新）；sortEnd 用于翻旧页，定时增量应保持空串
        sortEnd: { mode: 'fixed', value: '' },
      },
    },
    listPath: '$.data.fastNewsList',
    fields: {
      title: 'title',
      description: 'summary',
      date: 'showTime',
      externalId: 'code',
      urlTemplate: 'https://finance.eastmoney.com/a/{code}.html',
    },
    pagination: { enabled: false, maxPages: 1 },
  },
};

export const JSON_FEED_PRESETS: JsonFeedPreset[] = [EASTMONEY_FAST_NEWS_PRESET];

export function findJsonFeedPresetByUrl(url: string): JsonFeedPreset | null {
  const u = String(url || '');
  return JSON_FEED_PRESETS.find((p) => p.match.test(u)) || null;
}
