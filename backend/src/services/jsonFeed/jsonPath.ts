/**
 * 受限 JSON 路径：支持 $.a.b[0].c / a.b / title
 * 不支持过滤器表达式，足够覆盖常见新闻 API。
 */

function tokenizePath(path: string): Array<string | number> {
  const raw = String(path || '').trim();
  if (!raw || raw === '$') return [];
  let s = raw.startsWith('$.') ? raw.slice(2) : raw.startsWith('$') ? raw.slice(1) : raw;
  s = s.replace(/^\./, '');
  const tokens: Array<string | number> = [];
  const re = /([^[.\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    if (m[1] != null && m[1] !== '') tokens.push(m[1]);
    else if (m[2] != null) tokens.push(Number(m[2]));
  }
  return tokens;
}

export function getByPath(root: unknown, path: string): unknown {
  const tokens = tokenizePath(path);
  if (!tokens.length) return root;
  let cur: unknown = root;
  for (const token of tokens) {
    if (cur == null) return undefined;
    if (typeof token === 'number') {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[token];
      continue;
    }
    if (typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[token];
  }
  return cur;
}

export function asString(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** 把对象压成可点选的路径树节点（预览 UI） */
export type JsonTreeNode = {
  path: string;
  key: string;
  type: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  preview?: string;
  children?: JsonTreeNode[];
};

export function buildJsonTree(value: unknown, basePath = '$', depth = 0, maxDepth = 6): JsonTreeNode {
  const typeOf = (v: unknown): JsonTreeNode['type'] => {
    if (v == null) return 'null';
    if (Array.isArray(v)) return 'array';
    const t = typeof v;
    if (t === 'string' || t === 'number' || t === 'boolean') return t;
    return 'object';
  };

  const type = typeOf(value);
  const key = basePath === '$' ? '$' : basePath.split('.').pop()?.replace(/\[\d+\]$/, '') || basePath;
  const node: JsonTreeNode = { path: basePath, key, type };

  if (type === 'string' || type === 'number' || type === 'boolean') {
    const text = String(value);
    node.preview = text.length > 120 ? `${text.slice(0, 117)}...` : text;
    return node;
  }
  if (type === 'null') {
    node.preview = 'null';
    return node;
  }
  if (depth >= maxDepth) {
    node.preview = Array.isArray(value) ? `[${(value as unknown[]).length}]` : '{…}';
    return node;
  }

  if (Array.isArray(value)) {
    const arr = value as unknown[];
    node.preview = `[${arr.length}]`;
    // 数组只展开前 2 项作样例，避免巨树
    node.children = arr.slice(0, 2).map((item, i) => buildJsonTree(item, `${basePath}[${i}]`, depth + 1, maxDepth));
    return node;
  }

  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).slice(0, 80);
  node.children = keys.map((k) => {
    const childPath = basePath === '$' ? `$.${k}` : `${basePath}.${k}`;
    return buildJsonTree(obj[k], childPath, depth + 1, maxDepth);
  });
  return node;
}
