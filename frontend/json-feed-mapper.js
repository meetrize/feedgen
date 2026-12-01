(() => {
  const API_BASE = typeof API_BASE_URL !== 'undefined' ? API_BASE_URL : '/api';

  function authHeaders() {
    const token = localStorage.getItem('anonymousUserToken');
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  function $(id) {
    return document.getElementById(id);
  }

  function setMsg(text, kind) {
    const el = $('jfm-msg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'jfm-msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pathRelativeToItem(fullPath, listPath) {
    const full = String(fullPath || '');
    const list = String(listPath || '');
    // $.data.list[0].title -> title
    const prefix = list.replace(/\[\*\]$/, '') + '[0].';
    const prefixAlt = list.replace(/\[\*\]$/, '') + '[0]';
    if (full.startsWith(prefix)) return full.slice(prefix.length);
    if (full === prefixAlt) return '';
    // already relative
    if (!full.startsWith('$.')) return full;
    const m = full.match(/\[\d+\]\.(.+)$/);
    if (m) return m[1];
    return full.replace(/^\$\./, '');
  }

  let lastSuggestedRules = null;
  let activeLeafPath = '';

  function syncRequestUi() {
    const method = String($('jfm-method')?.value || 'GET').toUpperCase();
    const bodyRow = $('jfm-body-row');
    if (bodyRow) bodyRow.style.display = method === 'POST' ? 'flex' : 'none';
    const rsOn = !!$('jfm-resultset')?.checked;
    const rsPath = $('jfm-resultset-path');
    if (rsPath) rsPath.style.display = rsOn ? '' : 'none';
  }

  function readRequestFromForm(baseRequest) {
    const method = String($('jfm-method')?.value || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    const responseType = $('jfm-jsonp')?.checked ? 'jsonp' : 'json';
    const contentType = String($('jfm-content-type')?.value || '').trim();
    const bodyMode = String($('jfm-body-mode')?.value || 'raw').trim() || 'raw';
    const bodyText = String($('jfm-body')?.value || '');
    const request = {
      ...(baseRequest && typeof baseRequest === 'object' ? baseRequest : {}),
      method,
      responseType,
    };
    if (contentType) request.contentType = contentType;
    else delete request.contentType;

    if (method === 'POST') {
      request.bodyMode = bodyMode;
      if (bodyMode === 'raw') {
        request.bodyRaw = bodyText;
        delete request.body;
      } else {
        let parsed = {};
        const trimmed = bodyText.trim();
        if (trimmed) {
          try {
            parsed = JSON.parse(trimmed);
          } catch {
            parsed = { _raw: bodyText };
          }
        }
        request.body = parsed;
        delete request.bodyRaw;
      }
    } else {
      delete request.bodyMode;
      delete request.body;
      delete request.bodyRaw;
    }
    return request;
  }

  function readListTransformFromForm() {
    if (!$('jfm-resultset')?.checked) return undefined;
    const transform = { type: 'resultSetTable' };
    const path = String($('jfm-resultset-path')?.value || '').trim();
    if (path) transform.resultSetPath = path;
    return transform;
  }

  function readRulesFromForm() {
    const listPath = $('map-listPath').value.trim() || '$';
    const fields = { title: $('map-title').value.trim() || 'title' };
    const url = $('map-url').value.trim();
    const urlTemplate = $('map-urlTemplate').value.trim();
    const description = $('map-description').value.trim();
    const date = $('map-date').value.trim();
    const dateFormat = String($('map-dateFormat')?.value || 'auto').trim() || 'auto';
    const externalId = $('map-externalId').value.trim();
    const author = $('map-author').value.trim();
    const thumbnail = $('map-thumbnail').value.trim();
    if (url) fields.url = url;
    if (urlTemplate) fields.urlTemplate = urlTemplate;
    if (description) fields.description = description;
    if (date) fields.date = date;
    if (externalId) fields.externalId = externalId;
    if (author) fields.author = author;
    if (thumbnail) fields.thumbnail = thumbnail;

    const base =
      lastSuggestedRules && typeof lastSuggestedRules === 'object'
        ? lastSuggestedRules
        : {
            kind: 'json',
            version: 1,
            request: { method: 'GET', responseType: 'json' },
            pagination: { enabled: false, maxPages: 1 },
          };

    const listTransform = readListTransformFromForm();
    const out = {
      ...base,
      kind: 'json',
      version: 1,
      listPath,
      fields,
      transforms: {
        ...(base.transforms || {}),
        dateFormat,
      },
      request: readRequestFromForm(base.request),
      pagination: { enabled: false, maxPages: 1 },
    };
    if (listTransform) out.listTransform = listTransform;
    else delete out.listTransform;
    return out;
  }

  function applyRulesToForm(rules) {
    if (!rules) return;
    lastSuggestedRules = rules;
    $('map-listPath').value = rules.listPath || '';
    const f = rules.fields || {};
    $('map-title').value = f.title || '';
    $('map-url').value = f.url || '';
    $('map-urlTemplate').value = f.urlTemplate || '';
    $('map-description').value = f.description || '';
    $('map-date').value = f.date || '';
    const df = rules.transforms?.dateFormat || 'auto';
    if ($('map-dateFormat')) $('map-dateFormat').value = df;
    $('map-externalId').value = f.externalId || '';
    $('map-author').value = f.author || '';
    $('map-thumbnail').value = f.thumbnail || '';

    const req = rules.request || {};
    if ($('jfm-method')) $('jfm-method').value = req.method === 'POST' ? 'POST' : 'GET';
    if ($('jfm-content-type')) $('jfm-content-type').value = req.contentType || '';
    if ($('jfm-body-mode')) $('jfm-body-mode').value = req.bodyMode || 'raw';
    if ($('jfm-body')) {
      if (req.bodyRaw != null) {
        $('jfm-body').value = String(req.bodyRaw);
      } else if (req.body != null) {
        try {
          $('jfm-body').value = JSON.stringify(req.body, null, 2);
        } catch {
          $('jfm-body').value = String(req.body);
        }
      } else {
        $('jfm-body').value = '';
      }
    }
    if (req.responseType === 'jsonp') {
      $('jfm-jsonp').checked = true;
    } else if ($('jfm-jsonp')) {
      $('jfm-jsonp').checked = false;
    }

    const lt = rules.listTransform;
    if ($('jfm-resultset')) {
      $('jfm-resultset').checked = !!(lt && lt.type === 'resultSetTable');
    }
    if ($('jfm-resultset-path')) {
      $('jfm-resultset-path').value = (lt && lt.resultSetPath) || '';
    }
    syncRequestUi();
  }

  function renderArticles(articles) {
    const tbody = $('jfm-preview-body');
    if (!tbody) return;
    if (!articles || !articles.length) {
      tbody.innerHTML = '<tr><td colspan="3" style="color:#7a8794;">无解析结果</td></tr>';
      return;
    }
    tbody.innerHTML = articles
      .map((a) => {
        const title = escapeHtml(a.title || '');
        const url = escapeHtml(a.url || '');
        const date = escapeHtml(
          a.pub_date
            ? typeof a.pub_date === 'string'
              ? a.pub_date
              : new Date(a.pub_date).toLocaleString()
            : '',
        );
        const link = url
          ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`
          : '—';
        return `<tr><td>${title}</td><td style="word-break:break-all;">${link}</td><td>${date || '—'}</td></tr>`;
      })
      .join('');
  }

  function bindPath(path) {
    activeLeafPath = path;
    const target = $('jfm-bind-target').value;
    const listPath = $('map-listPath').value.trim();
    if (target === 'listPath') {
      // 若点的是数组元素路径，升到数组本身
      const cleaned = String(path).replace(/\[\d+\]$/, '');
      $('map-listPath').value = cleaned;
    } else {
      const rel = pathRelativeToItem(path, listPath);
      const input = $(`map-${target}`);
      if (input) input.value = rel || path.replace(/^\$\./, '');
    }
    document.querySelectorAll('.jfm-leaf').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-path') === path);
    });
  }

  function renderTree(node) {
    const root = $('jfm-tree');
    if (!root) return;
    if (!node) {
      root.textContent = '无数据';
      return;
    }

    function renderNode(n, open) {
      const typeHint = n.type === 'array' ? n.preview || '[]' : n.type === 'object' ? '' : n.preview || '';
      if (n.children && n.children.length) {
        const inner = n.children.map((c) => renderNode(c, false)).join('');
        return `<details ${open ? 'open' : ''}>
          <summary title="${escapeHtml(n.path)}"><strong>${escapeHtml(n.key)}</strong> <span style="color:#7a8794">${escapeHtml(n.type)}${typeHint ? ' ' + escapeHtml(typeHint) : ''}</span></summary>
          ${inner}
        </details>`;
      }
      return `<span class="jfm-leaf" data-path="${escapeHtml(n.path)}" title="${escapeHtml(n.path)}">${escapeHtml(n.key)}: <em style="color:#57606a">${escapeHtml(typeHint || n.type)}</em></span>`;
    }

    root.innerHTML = renderNode(node, true);
    root.querySelectorAll('.jfm-leaf').forEach((el) => {
      el.addEventListener('click', () => bindPath(el.getAttribute('data-path') || ''));
    });
  }

  async function loadPresets() {
    const headers = authHeaders();
    const box = $('jfm-presets');
    if (!box) return;
    if (!headers) {
      box.innerHTML = '<span style="color:#cf222e;font-size:13px;">请先登录后再使用 JSON 订阅</span>';
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/json-feeds/presets`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '加载预设失败');
      const presets = Array.isArray(data.presets) ? data.presets : [];
      box.innerHTML =
        '<span style="font-size:12px;color:#5c6f82;margin-right:4px;">预设：</span>' +
        presets
          .map(
            (p) =>
              `<button type="button" class="jfm-chip" data-preset-id="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`,
          )
          .join('');
      box.querySelectorAll('[data-preset-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-preset-id');
          const preset = presets.find((x) => x.id === id);
          if (!preset) return;
          $('jfm-url').value = preset.sampleUrl || '';
          if (!$('jfm-title').value.trim()) $('jfm-title').value = preset.defaultTitle || preset.name || '';
          applyRulesToForm(preset.rules);
          setMsg(`已加载预设「${preset.name}」，请点击「拉取预览」`, 'ok');
        });
      });
    } catch (err) {
      box.innerHTML = '';
      setMsg(err.message || '加载预设失败', 'err');
    }
  }

  async function fetchPreview() {
    const headers = authHeaders();
    if (!headers) {
      setMsg('请先登录', 'err');
      return;
    }
    const url = $('jfm-url').value.trim();
    if (!url) {
      setMsg('请填写 API 地址', 'err');
      return;
    }
    const btn = $('jfm-fetch');
    btn.disabled = true;
    setMsg('正在拉取…');
    try {
      const rules = readRulesFromForm();
      const res = await fetch(`${API_BASE}/json-feeds/preview`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url,
          useProxy: $('jfm-proxy').checked,
          rules,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '拉取失败');

      // 优先用服务端合并后的 rules（含自动推断的 listTransform / resultSetPath）
      if (data.rules) applyRulesToForm(data.rules);
      else if (data.suggested?.rules) applyRulesToForm(data.suggested.rules);

      if (data.preset?.defaultTitle && !$('jfm-title').value.trim()) {
        $('jfm-title').value = data.preset.defaultTitle;
      }

      renderTree(data.tree);
      renderArticles(data.articles || []);
      if (data.parseError) {
        setMsg(`已拉取结构；试解析提示：${data.parseError}`, 'err');
      } else {
        setMsg(`预览成功，解析到 ${data.sampleCount || 0} 条`, 'ok');
      }
    } catch (err) {
      setMsg(err.message || '拉取失败', 'err');
    } finally {
      btn.disabled = false;
    }
  }

  async function reparse() {
    const headers = authHeaders();
    if (!headers) {
      setMsg('请先登录', 'err');
      return;
    }
    const url = $('jfm-url').value.trim();
    const rules = readRulesFromForm();
    if (!url || !rules.fields.title) {
      setMsg('请填写 URL 与 title 映射', 'err');
      return;
    }
    setMsg('试解析中…');
    try {
      const res = await fetch(`${API_BASE}/json-feeds/parse`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url,
          useProxy: $('jfm-proxy').checked,
          rules,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '解析失败');
      lastSuggestedRules = rules;
      renderArticles(data.articles || []);
      setMsg(`试解析成功：${data.count || 0} 条`, 'ok');
    } catch (err) {
      setMsg(err.message || '解析失败', 'err');
    }
  }

  async function createFeed() {
    const headers = authHeaders();
    if (!headers) {
      setMsg('请先登录', 'err');
      return;
    }
    const url = $('jfm-url').value.trim();
    const title = $('jfm-title').value.trim();
    const rules = readRulesFromForm();
    if (!url || !title) {
      setMsg('请填写地址与标题', 'err');
      return;
    }
    if (!rules.fields.title) {
      setMsg('请映射 title 字段', 'err');
      return;
    }
    const btn = $('jfm-create');
    btn.disabled = true;
    setMsg('正在创建…');
    try {
      const res = await fetch(`${API_BASE}/json-feeds/create`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url,
          title,
          useProxy: $('jfm-proxy').checked,
          needsTranslation: $('jfm-translate').checked,
          updateInterval: 1800,
          rules,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '创建失败');
      const crawl = data.crawl;
      const crawlHint = crawl
        ? crawl.error
          ? `（首爬失败：${crawl.error}）`
          : `（已解析 ${crawl.parsed}，新增 ${crawl.newArticles}）`
        : '';
      setMsg(`创建成功${crawlHint}，正在跳转…`, 'ok');
      setTimeout(() => {
        window.location.href = 'article-reader.html';
      }, 700);
    } catch (err) {
      setMsg(err.message || '创建失败', 'err');
      btn.disabled = false;
    }
  }

  function wireClearButtons() {
    document.querySelectorAll('button[data-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-clear');
        const input = key === 'listPath' ? $('map-listPath') : $(`map-${key}`);
        if (input) input.value = '';
      });
    });
  }

  function boot() {
    $('jfm-fetch')?.addEventListener('click', fetchPreview);
    $('jfm-reparse')?.addEventListener('click', reparse);
    $('jfm-create')?.addEventListener('click', createFeed);
    $('jfm-method')?.addEventListener('change', syncRequestUi);
    $('jfm-resultset')?.addEventListener('change', syncRequestUi);
    wireClearButtons();
    syncRequestUi();
    loadPresets();

    // 支持从新增订阅入口带入 ?url=
    try {
      const params = new URLSearchParams(window.location.search);
      const url = params.get('url');
      if (url) $('jfm-url').value = url;
      const title = params.get('title');
      if (title) $('jfm-title').value = title;
    } catch {
      // ignore
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
