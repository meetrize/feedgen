import {
  getEffectiveTranslationConfig,
  invalidateUserTranslationConfigCache,
  type TranslationConfig,
} from './translationConfig';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const tencentcloud = require('tencentcloud-sdk-nodejs-tmt');
const TmtClient = tencentcloud.tmt.v20180321.Client;

const MAX_TEXT_LENGTH = 5800;

const clientCache = new Map<string, InstanceType<typeof TmtClient>>();

export function invalidateTencentClient(userId?: number): void {
  if (userId == null) {
    clientCache.clear();
    invalidateUserTranslationConfigCache();
    return;
  }

  const prefix = `${userId}:`;
  for (const key of clientCache.keys()) {
    if (key.startsWith(prefix)) clientCache.delete(key);
  }
  invalidateUserTranslationConfigCache(userId);
}

function buildClient(config: TranslationConfig): InstanceType<typeof TmtClient> {
  return new TmtClient({
    credential: { secretId: config.secretId, secretKey: config.secretKey },
    region: config.region,
    profile: {
      httpProfile: { endpoint: 'tmt.tencentcloudapi.com' },
    },
  });
}

async function getClient(userId: number, config: TranslationConfig): Promise<InstanceType<typeof TmtClient>> {
  const clientKey = `${userId}:${config.secretId}:${config.secretKey}:${config.region}`;
  const cached = clientCache.get(clientKey);
  if (cached) return cached;

  const client = buildClient(config);
  clientCache.set(clientKey, client);
  return client;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export async function tencentTranslateEnToZh(userId: number, config: TranslationConfig, text: string): Promise<string> {
  const normalized = normalizeText(text);
  if (!normalized) return '';

  const client = await getClient(userId, config);
  const chunks: string[] = [];
  let remaining = normalized;

  while (remaining.length > 0) {
    const chunk = remaining.slice(0, MAX_TEXT_LENGTH);
    remaining = remaining.slice(MAX_TEXT_LENGTH);

    const response = await client.TextTranslate({
      SourceText: chunk,
      Source: 'en',
      Target: 'zh',
      ProjectId: 0,
    });

    const translated = String(response?.TargetText || '').trim();
    if (!translated) {
      throw new Error('腾讯翻译返回空结果');
    }
    chunks.push(translated);
  }

  return chunks.join('');
}

/** 腾讯云 TextTranslateBatch；调用方控制每批条数（通常 ≤20） */
export async function tencentTranslateEnToZhBatch(
  userId: number,
  config: TranslationConfig,
  texts: string[],
): Promise<string[]> {
  if (!texts.length) return [];
  const normalized = texts.map((text) => normalizeText(text));
  if (normalized.every((text) => !text)) {
    return normalized.map(() => '');
  }

  // 空串不能进 SourceTextList，先占位再填回
  const nonEmptyIndexes: number[] = [];
  const sourceList: string[] = [];
  normalized.forEach((text, index) => {
    if (!text) return;
    if (text.length > MAX_TEXT_LENGTH) {
      throw new Error(`腾讯批量翻译单条过长（>${MAX_TEXT_LENGTH}），请缩短后再试`);
    }
    nonEmptyIndexes.push(index);
    sourceList.push(text);
  });

  const client = await getClient(userId, config);
  const response = await client.TextTranslateBatch({
    SourceTextList: sourceList,
    Source: 'en',
    Target: 'zh',
    ProjectId: 0,
  });

  const targetList = Array.isArray(response?.TargetTextList) ? response.TargetTextList : [];
  if (targetList.length !== sourceList.length) {
    throw new Error(
      `腾讯批量翻译条数不匹配：期望 ${sourceList.length}，实际 ${targetList.length}`,
    );
  }

  const out = normalized.map(() => '');
  nonEmptyIndexes.forEach((originalIndex, i) => {
    out[originalIndex] = String(targetList[i] || '').trim();
  });
  return out;
}
