/** 默认每批最多 20 条文案（上限，非门槛）；不足 20 也立刻按实际条数提交 */
export const DEFAULT_TRANSLATE_BATCH_SIZE = 20;

export function getTranslateBatchSize(): number {
  const raw = Number(process.env.TRANSLATE_BATCH_SIZE || DEFAULT_TRANSLATE_BATCH_SIZE);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TRANSLATE_BATCH_SIZE;
  return Math.min(50, Math.max(1, Math.floor(raw)));
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  const chunkSize = Math.max(1, Math.floor(size) || 1);
  if (!items.length) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export function normalizeBatchText(text: string): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 从模型输出中解析与输入等长的 JSON 字符串数组 */
export function parseTranslatedJsonArray(raw: string, expectedLength: number): string[] {
  const text = String(raw || '').trim();
  if (!text) {
    throw new Error('批量翻译返回空结果');
  }

  const candidates: string[] = [text];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());
  const bracket = text.match(/\[[\s\S]*\]/);
  if (bracket?.[0]) candidates.unshift(bracket[0]);

  let parsed: unknown = null;
  for (const candidate of candidates) {
    try {
      parsed = JSON.parse(candidate);
      break;
    } catch {
      // try next
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error('批量翻译返回格式不是 JSON 数组');
  }
  if (parsed.length !== expectedLength) {
    throw new Error(`批量翻译条数不匹配：期望 ${expectedLength}，实际 ${parsed.length}`);
  }

  return parsed.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (item == null) return '';
    return String(item).trim();
  });
}

/** 有限并发执行，保持结果顺序 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(concurrency) || 1);
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runOne(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index]!, index);
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => runOne());
  await Promise.all(runners);
  return results;
}
