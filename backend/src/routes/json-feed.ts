import type { FastifyInstance } from 'fastify';

import { prisma } from '../server';
import { suggestFieldPaths, suggestListPath } from '../services/jsonFeed/heuristics';
import { buildJsonTree } from '../services/jsonFeed/jsonPath';
import {
  crawlJsonFeed,
  fetchJsonFeedPayload,
  mapItemsFromPayload,
  preparePayloadForMapping,
} from '../services/jsonFeed/jsonCrawler';
import { NORMALIZED_LIST_PATH } from '../services/jsonFeed/listTransform';
import { findJsonFeedPresetByUrl, JSON_FEED_PRESETS } from '../services/jsonFeed/presets';
import { normalizeJsonFeedRules, type JsonFeedRules } from '../services/jsonFeed/types';
import { assertCanCreatePrivateFeed } from '../services/publicFeedService';

function payloadLooksLikeResultSets(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const sets = (payload as Record<string, unknown>).ResultSets;
  return Array.isArray(sets) && sets.length > 0;
}

async function requireUserId(req: any, res: any): Promise<number | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !String(authHeader).startsWith('Bearer ')) {
    res.status(401).send({ error: 'Authentication required' });
    return null;
  }
  try {
    const decoded: any = await req.jwtVerify();
    return decoded.userId as number;
  } catch {
    res.status(401).send({ error: 'Authentication required' });
    return null;
  }
}

export async function jsonFeedRoutes(fastify: FastifyInstance) {
  fastify.get('/presets', async (req: any, res: any) => {
    const userId = await requireUserId(req, res);
    if (userId == null) return;
    return {
      presets: JSON_FEED_PRESETS.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        sampleUrl: p.sampleUrl,
        defaultTitle: p.defaultTitle,
        rules: p.rules,
      })),
    };
  });

  /** 拉取 URL，返回树、启发式建议、可选试解析 */
  fastify.post('/preview', async (req: any, res: any) => {
    const userId = await requireUserId(req, res);
    if (userId == null) return;

    const body = (req.body || {}) as {
      url?: string;
      useProxy?: boolean;
      rules?: unknown;
    };
    const url = String(body.url || '').trim();
    if (!url) {
      return res.status(400).send({ error: '请提供 JSON API 地址' });
    }
    try {
      new URL(url);
    } catch {
      return res.status(400).send({ error: 'URL 不合法' });
    }

    const preset = findJsonFeedPresetByUrl(url);
    let rules = normalizeJsonFeedRules(body.rules);
    if (!rules && preset) rules = preset.rules;
    if (!rules) {
      // 最小规则：仅用于拉取；映射可后填
      const looksJsonp = /[?&]callback=/i.test(url);
      rules = {
        kind: 'json',
        version: 1,
        request: { method: 'GET', responseType: looksJsonp ? 'jsonp' : 'json' },
        listPath: '$',
        fields: { title: 'title' },
        pagination: { enabled: false, maxPages: 1 },
      };
    }

    try {
      const { payload, finalUrl } = await fetchJsonFeedPayload(url, rules, body.useProxy === true);

      // 通达信等表格式：无显式 listTransform 时自动建议 resultSetTable
      let workingRules: JsonFeedRules = { ...rules };
      if (!workingRules.listTransform && payloadLooksLikeResultSets(payload)) {
        workingRules = {
          ...workingRules,
          listTransform: { type: 'resultSetTable' },
          listPath: NORMALIZED_LIST_PATH,
        };
      }

      let preparedPayload = payload;
      let usedResultSetPath: string | undefined;
      try {
        const prepared = preparePayloadForMapping(payload, workingRules);
        preparedPayload = prepared.payload;
        usedResultSetPath = prepared.usedResultSetPath;
        if (prepared.listPath) workingRules = { ...workingRules, listPath: prepared.listPath };
      } catch {
        // 变换失败时仍展示原始树
        preparedPayload = payload;
      }

      const suggestedListPath =
        workingRules.listTransform?.type === 'resultSetTable'
          ? NORMALIZED_LIST_PATH
          : suggestListPath(preparedPayload) || workingRules.listPath;
      const suggestedFields = suggestFieldPaths(preparedPayload, suggestedListPath);
      const mergedFields: JsonFeedRules['fields'] = {
        title: workingRules.fields.title || suggestedFields.title || 'title',
      };
      const pickUrl = workingRules.fields.url || suggestedFields.url;
      if (pickUrl) mergedFields.url = pickUrl;
      if (workingRules.fields.urlTemplate) mergedFields.urlTemplate = workingRules.fields.urlTemplate;
      const pickDesc = workingRules.fields.description || suggestedFields.description;
      if (pickDesc) mergedFields.description = pickDesc;
      const pickDate = workingRules.fields.date || suggestedFields.date;
      if (pickDate) mergedFields.date = pickDate;
      const pickAuthor = workingRules.fields.author || suggestedFields.author;
      if (pickAuthor) mergedFields.author = pickAuthor;
      const pickThumb = workingRules.fields.thumbnail || suggestedFields.thumbnail;
      if (pickThumb) mergedFields.thumbnail = pickThumb;
      const pickExt = workingRules.fields.externalId || suggestedFields.externalId;
      if (pickExt) mergedFields.externalId = pickExt;

      const mergedRules: JsonFeedRules = {
        ...workingRules,
        listPath:
          workingRules.listPath && workingRules.listPath !== '$'
            ? workingRules.listPath
            : suggestedListPath,
        fields: mergedFields,
      };
      if (workingRules.listTransform) {
        mergedRules.listTransform = {
          ...workingRules.listTransform,
          ...(usedResultSetPath && !workingRules.listTransform.resultSetPath
            ? { resultSetPath: usedResultSetPath }
            : {}),
        };
      }
      const suggestedDateFormat = (suggestedFields as { dateFormat?: string }).dateFormat;
      if (suggestedDateFormat && !workingRules.transforms?.dateFormat) {
        mergedRules.transforms = {
          ...(mergedRules.transforms || {}),
          dateFormat: suggestedDateFormat as any,
        };
      }

      let articles: ReturnType<typeof mapItemsFromPayload>['articles'] = [];
      let parseError: string | null = null;
      try {
        articles = mapItemsFromPayload(payload, mergedRules, { feedUrl: url }).articles.slice(0, 20);
      } catch (err) {
        parseError = err instanceof Error ? err.message : String(err);
      }

      return {
        finalUrl,
        preset: preset
          ? { id: preset.id, name: preset.name, defaultTitle: preset.defaultTitle }
          : null,
        suggested: {
          listPath: suggestedListPath,
          fields: suggestedFields,
          listTransform: mergedRules.listTransform || null,
          rules: preset ? preset.rules : mergedRules,
        },
        rules: mergedRules,
        tree: buildJsonTree(preparedPayload),
        articles,
        parseError,
        sampleCount: articles.length,
      };
    } catch (error) {
      req.log.error(error);
      return res.status(502).send({
        error: error instanceof Error ? error.message : '拉取 JSON 失败',
      });
    }
  });

  /** 按当前映射试解析（不再次强制启发式） */
  fastify.post('/parse', async (req: any, res: any) => {
    const userId = await requireUserId(req, res);
    if (userId == null) return;

    const body = (req.body || {}) as {
      url?: string;
      useProxy?: boolean;
      rules?: unknown;
    };
    const url = String(body.url || '').trim();
    const rules = normalizeJsonFeedRules(body.rules);
    if (!url || !rules) {
      return res.status(400).send({ error: '需要 url 与完整 rules' });
    }
    try {
      const result = await crawlJsonFeed(url, rules, body.useProxy === true);
      return {
        articles: result.articles.slice(0, 30),
        nextState: result.nextState,
        finalUrl: result.finalUrl,
        count: result.articles.length,
      };
    } catch (error) {
      req.log.error(error);
      return res.status(502).send({
        error: error instanceof Error ? error.message : '解析失败',
      });
    }
  });

  /** 创建 JSON 订阅 Feed */
  fastify.post('/create', async (req: any, res: any) => {
    const userId = await requireUserId(req, res);
    if (userId == null) return;

    const body = (req.body || {}) as {
      url?: string;
      title?: string;
      faviconUrl?: string;
      groupId?: number | null;
      useProxy?: boolean;
      needsTranslation?: boolean;
      updateInterval?: number;
      rules?: unknown;
    };

    const url = String(body.url || '').trim();
    const title = String(body.title || '').trim();
    const rules = normalizeJsonFeedRules(body.rules);
    if (!url) return res.status(400).send({ error: '请提供 URL' });
    if (!title) return res.status(400).send({ error: '请提供标题' });
    if (!rules) return res.status(400).send({ error: '请提供有效的 JSON 映射规则' });
    try {
      new URL(url);
    } catch {
      return res.status(400).send({ error: 'URL 不合法' });
    }

    try {
      const guard = await assertCanCreatePrivateFeed(userId, {
        url,
        source_type: 'json',
        selector_rules: rules,
      });
      if (guard.blocked) {
        return res.status(409).send({
          error: '该源已在公开目录中，请直接订阅',
          check: guard.check,
        });
      }

      let normalizedGroupId: number | null = null;
      if (body.groupId != null) {
        const group = await prisma.userFeedGroup.findFirst({
          where: { id: Number(body.groupId), user_id: userId },
          select: { id: true },
        });
        if (!group) return res.status(404).send({ error: '分组不存在' });
        normalizedGroupId = group.id;
      }

      let nextUpdateInterval = 1800;
      if (body.updateInterval != null) {
        const n = Number(body.updateInterval);
        if (!Number.isFinite(n) || n < 60 || n > 604800) {
          return res.status(400).send({ error: '更新间隔需在 60～604800 秒之间' });
        }
        nextUpdateInterval = Math.floor(n);
      }

      const sortAgg = await prisma.feed.aggregate({
        where: { user_id: userId },
        _max: { sort_order: true },
      });
      const nextSortOrder = (sortAgg._max.sort_order ?? -1) + 1;
      const favicon = String(body.faviconUrl || '').trim();

      const created = await prisma.feed.create({
        data: {
          user_id: userId,
          title: title.slice(0, 255),
          url: url.slice(0, 500),
          favicon_url: favicon ? favicon.slice(0, 2000) : null,
          description: '',
          feed_type: 'json',
          source_type: 'json',
          selector_rules: rules as object,
          group_id: normalizedGroupId,
          sort_order: nextSortOrder,
          use_proxy: body.useProxy === true,
          needs_translation: body.needsTranslation === true,
          is_active: true,
          update_interval: nextUpdateInterval,
          created_at: new Date(),
          updated_at: new Date(),
        },
      });

      // 创建后立刻试爬一页
      let crawl: { parsed: number; newArticles: number; error?: string } | null = null;
      try {
        const { articles, nextState } = await crawlJsonFeed(url, rules, body.useProxy === true);
        let newCount = 0;
        for (const item of articles) {
          const existing = await prisma.article.findFirst({
            where: {
              feed_id: created.id,
              OR: [
                ...(item.url ? [{ url: item.url }] : []),
                ...(item.external_id
                  ? [{ url: { contains: item.external_id } }]
                  : []),
              ],
            },
            select: { id: true },
          });
          if (existing) continue;
          try {
            await prisma.article.create({
              data: {
                feed_id: created.id,
                title: item.title.slice(0, 500),
                description: item.description,
                url: item.url,
                author: item.author,
                thumbnail_url: item.thumbnail_url,
                pub_date: item.pub_date ? new Date(item.pub_date) : new Date(),
                created_at: new Date(),
                updated_at: new Date(),
              },
            });
            newCount += 1;
          } catch {
            // skip dup
          }
        }
        if (Object.keys(nextState).length) {
          await prisma.feed.update({
            where: { id: created.id },
            data: {
              selector_rules: { ...rules, state: nextState } as object,
              last_fetched_at: new Date(),
            },
          });
        } else {
          await prisma.feed.update({
            where: { id: created.id },
            data: { last_fetched_at: new Date() },
          });
        }
        crawl = { parsed: articles.length, newArticles: newCount };
      } catch (err) {
        crawl = {
          parsed: 0,
          newArticles: 0,
          error: err instanceof Error ? err.message : String(err),
        };
      }

      return { feed: created, crawl };
    } catch (error) {
      req.log.error(error);
      return res.status(500).send({
        error: error instanceof Error ? error.message : '创建失败',
      });
    }
  });
}
