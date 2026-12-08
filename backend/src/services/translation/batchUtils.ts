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

function coerceStringItems(parsed: unknown[]): string[] {
  return parsed.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (item == null) return '';
    if (typeof item === 'object' && item && 'zh' in item) {
      return String((item as { zh?: unknown }).zh ?? '').trim();
    }
    if (typeof item === 'object' && item && 'translation' in item) {
      return String((item as { translation?: unknown }).translation ?? '').trim();
    }
    return String(item).trim();
  });
}

/** 修复常见截断/脏 JSON：尾逗号、未闭合引号与方括号 */
function repairJsonArrayCandidate(raw: string): string {
  let s = String(raw || '').trim();
  if (!s) return s;
  // 去掉尾部解释文字，保留首个 [ ... ] 片段（含未闭合）
  const start = s.indexOf('[');
  if (start >= 0) s = s.slice(start);
  s = s.replace(/,\s*([\]}])/g, '$1');
  // 若字符串未闭合，补一个引号
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    }
  }
  if (inString) s += '"';
  // 丢掉最后一个不完整元素（尾部逗号后无内容）
  s = s.replace(/,\s*$/, '');
  const open = (s.match(/\[/g) || []).length;
  const close = (s.match(/\]/g) || []).length;
  if (open > close) s += ']'.repeat(open - close);
  return s;
}

function tryParseJsonArray(candidate: string): unknown[] | null {
  const attempts = [candidate, repairJsonArrayCandidate(candidate)];
  for (const attempt of attempts) {
    if (!attempt) continue;
    try {
      const parsed = JSON.parse(attempt);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * 从模型输出中解析与输入等长的 JSON 字符串数组。
 * 兼容 markdown 围栏、尾部截断、对象元素（{zh}/{translation}）。
 */
export function parseTranslatedJsonArray(raw: string, expectedLength: number): string[] {
  const text = String(raw || '').trim();
  if (!text) {
    throw new Error('批量翻译返回空结果');
  }

  const candidates: string[] = [text];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());
  // 优先取最长的方括号片段（含可能未闭合）
  const bracket = text.match(/\[[\s\S]*/);
  if (bracket?.[0]) candidates.unshift(bracket[0].trim());

  let parsed: unknown[] | null = null;
  for (const candidate of candidates) {
    parsed = tryParseJsonArray(candidate);
    if (parsed) break;
  }

  if (!parsed) {
    throw new Error('批量翻译返回格式不是 JSON 数组');
  }

  const items = coerceStringItems(parsed);
  if (items.length === expectedLength) {
    return items;
  }
  // 截断后少几条：触发上层拆批重试，而不是静默丢译
  if (items.length > 0 && items.length < expectedLength) {
    throw new Error(
      `批量翻译条数不匹配：期望 ${expectedLength}，实际 ${items.length}`,
    );
  }
  if (items.length > expectedLength) {
    return items.slice(0, expectedLength);
  }
  throw new Error(`批量翻译条数不匹配：期望 ${expectedLength}，实际 ${items.length}`);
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
