import { getByPath } from './jsonPath';
import type { JsonListTransform } from './types';

const NORMALIZED_LIST_PATH = '$.__normalizedItems';

function asColNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((c, i) => {
    const s = String(c ?? '').trim();
    return s || `col_${i}`;
  });
}

function rowsToObjects(colNames: string[], content: unknown): Record<string, unknown>[] {
  if (!Array.isArray(content)) return [];
  const out: Record<string, unknown>[] = [];
  for (const row of content) {
    if (!Array.isArray(row)) continue;
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < colNames.length; i += 1) {
      obj[colNames[i]!] = row[i];
    }
    out.push(obj);
  }
  return out;
}

function pickBestResultSet(sets: unknown[]): { path: string; set: Record<string, unknown> } | null {
  let best: { path: string; set: Record<string, unknown>; score: number } | null = null;
  for (let i = 0; i < sets.length; i += 1) {
    const set = sets[i];
    if (!set || typeof set !== 'object' || Array.isArray(set)) continue;
    const o = set as Record<string, unknown>;
    const cols = asColNames(o.ColName ?? o.colName);
    const content = o.Content ?? o.content;
    if (!cols.length || !Array.isArray(content)) continue;
    const count = Number(o.Count ?? content.length) || content.length;
    const score = count * 10 + cols.length;
    if (!best || score > best.score) {
      best = { path: `$.ResultSets[${i}]`, set: o, score };
    }
  }
  return best ? { path: best.path, set: best.set } : null;
}

/**
 * 将 ResultSets 表结构转为对象数组，并挂到 payload.__normalizedItems，
 * 同时返回建议的 listPath。
 */
export function applyListTransform(
  payload: unknown,
  transform: JsonListTransform | undefined,
): { payload: unknown; listPathOverride?: string; usedResultSetPath?: string } {
  if (!transform || transform.type !== 'resultSetTable') {
    return { payload };
  }

  let resultSet: unknown;
  let usedPath = transform.resultSetPath;

  if (transform.resultSetPath) {
    resultSet = getByPath(payload, transform.resultSetPath);
  } else if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const sets = (payload as Record<string, unknown>).ResultSets;
    if (Array.isArray(sets)) {
      const best = pickBestResultSet(sets);
      if (best) {
        resultSet = best.set;
        usedPath = best.path;
      }
    }
  }

  if (!resultSet || typeof resultSet !== 'object' || Array.isArray(resultSet)) {
    throw new Error('resultSetTable：未找到有效的 ResultSet（需含 ColName + Content）');
  }

  const colNamePath = transform.colNamePath || 'ColName';
  const contentPath = transform.contentPath || 'Content';
  const colNames = asColNames(getByPath(resultSet, colNamePath));
  const content = getByPath(resultSet, contentPath);
  if (!colNames.length) {
    throw new Error('resultSetTable：ColName 为空');
  }
  const items = rowsToObjects(colNames, content);

  const base = {
    listPathOverride: NORMALIZED_LIST_PATH,
    ...(usedPath ? { usedResultSetPath: usedPath } : {}),
  };

  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const next = { ...(payload as Record<string, unknown>) };
    next.__normalizedItems = items;
    return {
      payload: next,
      ...base,
    };
  }

  return {
    payload: { __normalizedItems: items, __raw: payload },
    ...base,
  };
}

export { NORMALIZED_LIST_PATH };
