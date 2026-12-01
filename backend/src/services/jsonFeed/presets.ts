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

/** 华尔街见闻直播/快讯（display_time 为秒级时间戳） */
export const WALLSTREETCN_LIVES_PRESET: JsonFeedPreset = {
  id: 'wallstreetcn-lives',
  name: '华尔街见闻快讯',
  description: 'api-one-wscn lives：title / content_text / uri / display_time(unix秒)',
  match: /api-one-wscn\.awtmt\.com\/apiv1\/content\/lives/i,
  sampleUrl:
    'https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&client=pc&limit=20&first_page=true&accept=live%2Cvip-live',
  defaultTitle: '华尔街见闻快讯',
  rules: {
    kind: 'json',
    version: 1,
    request: {
      method: 'GET',
      responseType: 'json',
      headers: {
        Accept: 'application/json',
        Referer: 'https://wallstreetcn.com/',
      },
    },
    listPath: '$.data.items',
    fields: {
      title: 'title',
      description: 'content_text',
      url: 'uri',
      date: 'display_time',
      externalId: 'id',
    },
    transforms: {
      dateFormat: 'unix',
    },
    pagination: { enabled: false, maxPages: 1 },
  },
};

/** 通达信滚动资讯（POST + raw JSON body + ResultSets 表） */
export const TONGDAXIN_ROLLING_NEWS_PRESET: JsonFeedPreset = {
  id: 'tongdaxin-rolling-news',
  name: '通达信滚动资讯',
  description: 'TQLEX tdxi_zxxwsy：POST form-urlencoded 正文为 JSON；ResultSets 表转对象',
  match: /fk\.tdx\.com\.cn\/TQLEX.*tdxi_zxxwsy/i,
  sampleUrl: 'https://fk.tdx.com.cn/TQLEX?Entry=CWServ.tdxi_zxxwsy',
  defaultTitle: '通达信滚动资讯',
  rules: {
    kind: 'json',
    version: 1,
    request: {
      method: 'POST',
      responseType: 'json',
      contentType: 'application/x-www-form-urlencoded',
      bodyMode: 'raw',
      bodyRaw: '{"Params":["1","12","50"]}',
      headers: {
        Accept: '*/*',
        Referer: 'https://www.tdx.com.cn/',
        Origin: 'https://www.tdx.com.cn',
      },
    },
    listTransform: {
      type: 'resultSetTable',
    },
    listPath: '$.__normalizedItems',
    fields: {
      title: 'Title',
      url: 'Url',
      description: 'Summary',
      date: 'Issue_date',
      author: 'Info_Src',
      externalId: 'rec_id',
    },
    pagination: { enabled: false, maxPages: 1 },
  },
};

export const JSON_FEED_PRESETS: JsonFeedPreset[] = [
  EASTMONEY_FAST_NEWS_PRESET,
  WALLSTREETCN_LIVES_PRESET,
  TONGDAXIN_ROLLING_NEWS_PRESET,
];

export function findJsonFeedPresetByUrl(url: string): JsonFeedPreset | null {
  const u = String(url || '');
  return JSON_FEED_PRESETS.find((p) => p.match.test(u)) || null;
}
