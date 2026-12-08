const ALL_FEED_ID = '__all__';
const ARTICLE_READER_SELECTION_STORAGE_KEY = 'article_reader_last_selection_v1';
const ARTICLE_READER_GROUP_COLLAPSE_STORAGE_KEY = 'article_reader_group_collapsed_v1';
const ARTICLE_READER_PAGE_SIZE_KEY = 'article_reader_page_size_v1';
const ARTICLE_READER_PAGE_SIZE_OPTIONS = [10, 15, 20, 25, 30, 50, 100, 500, 1000];
const ARTICLE_READER_PAGINATION_POS_KEY = 'article_reader_pagination_pos_v1';
const ARTICLE_READER_EDGE_HINT_KEY = 'article_reader_edge_hint_shown_v1';
const ARTICLE_READER_EDGE_PAGINATION_KEY = 'article_reader_edge_pagination_v1';
const ARTICLE_READER_WHEEL_PAGINATION_KEY = 'article_reader_wheel_pagination_v1';
const READER_SIDE_PANEL_OPEN_KEY = 'reader.sidePanel.open';
const READER_SIDE_PANEL_WIDTH_KEY = 'reader.sidePanel.width';
const READER_SIDE_PANEL_TAB_KEY = 'reader.sidePanel.tab';
const READER_FULLTEXT_VIEW_MODE_KEY = 'reader.fulltext.viewMode';
const READER_SIDE_PANEL_WIDTH_DEFAULT = '42%';
const READER_SIDE_PANEL_WIDTH_MIN_PX = 280;
const READER_SIDE_PANEL_WIDTH_MAX_RATIO = 0.7;
const READER_WHEEL_PAGE_COOLDOWN_MS = 600;
let sidePanelOpen = false;
let sidePanelTab = 'body';
let sidePanelWidth = READER_SIDE_PANEL_WIDTH_DEFAULT;
let sidePanelLastIframeUrl = '';
let sidePanelPreferTabOnce = null;
let sidePanelResizeState = null;
/** zh | stacked | parallel */
let fulltextViewMode = 'zh';
let fulltextTranslateInFlight = new Set();
let fulltextAutoTranslateTried = new Set();
let fulltextTranslateProgressTimers = new Map();
let readerStatusHideTimer = null;
let activeFeedId = null;
let activeGroupId = null;
let activeFeedTitle = '';
let activeScope = 'all';
let activeTagId = null;
let activeCategoryId = null;
let activeUnreadOnly = false;
/** 最低重要度星级筛选：1–5，null 表示不限 */
let activeMinStars = null;
/** 列表排序字段 / 方向 */
let activeSortBy = 'pub_date';
let activeSortDir = 'desc';
const ARTICLE_READER_MIN_STARS_KEY = 'article_reader_min_stars_v1';
const ARTICLE_READER_SORT_BY_KEY = 'article_reader_sort_by_v1';
const ARTICLE_READER_SORT_DIR_KEY = 'article_reader_sort_dir_v1';
const ARTICLE_READER_SORT_IMPORTANCE_KEY = 'article_reader_sort_importance_v1'; // 旧键兼容
const ARTICLE_READER_TAGS_COLLAPSE_STORAGE_KEY = 'article_reader_tags_collapsed_v1';
const ARTICLE_READER_CATEGORIES_COLLAPSE_STORAGE_KEY = 'article_reader_categories_collapsed_v1';
let sidebarTagsCollapsed = false;
let sidebarCategoriesCollapsed = false;
let sidebarTagsState = [];
let sidebarCategoriesState = [];
let contextMenuTag = null;
let menuState = [];
let currentArticles = [];
let activeArticleIndex = -1;
/** 列表页码（从 1 开始） */
let articleListPage = 1;
/** 每页条数 */
let articlePageSize = 20;
/** 当前筛选条件下的文章总数（用于分页） */
let articleTotalCount = 0;
let loadArticlesDepth = 0;
let contextMenuGroup = null;
let contextMenuFeed = null;
let articleActionMenuState = { index: null };
let categoryAnnotateMenuState = { index: null };
let themeAssignMenuState = { index: null };
let feedTitleAutoFillController = null;
let feedTitleAutoFillTimer = null;
const FEED_SHOW_ORIGINAL_STORAGE_KEY = 'feedgen_feed_show_original_v1';
let feedShowOriginalIds = new Set();

function loadFeedShowOriginalIds() {
  try {
    const raw = localStorage.getItem(FEED_SHOW_ORIGINAL_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((id) => Number(id)).filter((id) => Number.isFinite(id)));
  } catch {
    return new Set();
  }
}

function saveFeedShowOriginalIds() {
  localStorage.setItem(
    FEED_SHOW_ORIGINAL_STORAGE_KEY,
    JSON.stringify(Array.from(feedShowOriginalIds)),
  );
}

function isFeedShowingOriginal(feedId) {
  const id = Number(feedId);
  return Number.isFinite(id) && feedShowOriginalIds.has(id);
}

function setFeedShowingOriginal(feedId, showOriginal) {
  const id = Number(feedId);
  if (!Number.isFinite(id)) return;
  if (showOriginal) feedShowOriginalIds.add(id);
  else feedShowOriginalIds.delete(id);
  saveFeedShowOriginalIds();
}

feedShowOriginalIds = loadFeedShowOriginalIds();

function redirectToLogin() {
  localStorage.removeItem('anonymousUserToken');
  localStorage.removeItem('anonymousUserId');
  localStorage.removeItem('anonymousUsername');
  localStorage.removeItem('anonymousIsAdmin');
  window.location.href = 'login.html';
}

/** 当前登录用户是否管理员（可任意设置更新间隔等） */
function isCurrentUserAdmin() {
  try {
    if (localStorage.getItem('anonymousIsAdmin') === '1') return true;
    const username = String(localStorage.getItem('anonymousUsername') || '')
      .trim()
      .toLowerCase();
    if (username === 'admin') return true;
    const token = localStorage.getItem('anonymousUserToken');
    if (!token) return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const payload = JSON.parse(atob(b64));
    if (payload?.is_admin === true) {
      localStorage.setItem('anonymousIsAdmin', '1');
      return true;
    }
    const jwtName = String(payload?.username || '')
      .trim()
      .toLowerCase();
    return jwtName === 'admin';
  } catch {
    return false;
  }
}

function saveSidebarSelection() {
  const payload = {
    activeScope: String(activeScope || 'all'),
    activeTagId: activeTagId == null ? null : Number(activeTagId),
    activeCategoryId: activeCategoryId == null ? null : Number(activeCategoryId),
    activeUnreadOnly: !!activeUnreadOnly,
    activeFeedId: activeFeedId == null ? null : String(activeFeedId),
    activeGroupId: activeGroupId == null ? null : String(activeGroupId),
    activeFeedTitle: String(activeFeedTitle || ''),
  };
  try {
    localStorage.setItem(ARTICLE_READER_SELECTION_STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.error('saveSidebarSelection failed:', error);
  }
}

function readGroupCollapsedMap() {
  try {
    const raw = localStorage.getItem(ARTICLE_READER_GROUP_COLLAPSE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const result = {};
    Object.keys(parsed).forEach((key) => {
      if (parsed[key]) result[String(key)] = true;
    });
    return result;
  } catch (error) {
    console.error('readGroupCollapsedMap failed:', error);
    return {};
  }
}

function saveGroupCollapsedState() {
  const collapsedMap = {};
  (menuState || []).forEach((group) => {
    if (group?.id == null) return;
    if (group.collapsed) collapsedMap[String(group.id)] = true;
  });
  try {
    localStorage.setItem(ARTICLE_READER_GROUP_COLLAPSE_STORAGE_KEY, JSON.stringify(collapsedMap));
  } catch (error) {
    console.error('saveGroupCollapsedState failed:', error);
  }
}

function applyGroupCollapsedFromStorage() {
  const collapsedMap = readGroupCollapsedMap();
  (menuState || []).forEach((group) => {
    if (group?.id == null) return;
    group.collapsed = !!collapsedMap[String(group.id)];
  });
}

function readSidebarSelection() {
  try {
    const raw = localStorage.getItem(ARTICLE_READER_SELECTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const scope = String(parsed.activeScope || 'all');
    const tagIdRaw = parsed.activeTagId == null ? null : Number(parsed.activeTagId);
    const categoryIdRaw = parsed.activeCategoryId == null ? null : Number(parsed.activeCategoryId);
    return {
      activeScope: scope,
      activeTagId: Number.isFinite(tagIdRaw) ? tagIdRaw : null,
      activeCategoryId: Number.isFinite(categoryIdRaw) ? categoryIdRaw : null,
      activeUnreadOnly: !!parsed.activeUnreadOnly,
      activeFeedId: parsed.activeFeedId == null ? null : String(parsed.activeFeedId),
      activeGroupId: parsed.activeGroupId == null ? null : String(parsed.activeGroupId),
      activeFeedTitle: String(parsed.activeFeedTitle || ''),
    };
  } catch (error) {
    console.error('readSidebarSelection failed:', error);
    return null;
  }
}

function setSelectionToAllAndPersist() {
  activeScope = 'all';
  activeTagId = null;
  activeCategoryId = null;
  activeUnreadOnly = false;
  activeGroupId = null;
  activeFeedId = ALL_FEED_ID;
  activeFeedTitle = '全部文章';
  updateCurrentFeedTitle('全部文章');
  syncTagFilterChrome();
  saveSidebarSelection();
}

function applyRestoredSidebarSelection() {
  const restored = readSidebarSelection();
  if (!restored) return;
  if (restored.activeScope === 'category' && restored.activeCategoryId != null) {
    activeScope = 'category';
    activeCategoryId = restored.activeCategoryId;
    activeTagId = null;
  } else if (restored.activeScope === 'tag' && restored.activeTagId != null) {
    activeScope = 'tag';
    activeTagId = restored.activeTagId;
    activeCategoryId = null;
  } else if (restored.activeScope === 'today' || restored.activeScope === 'liked') {
    activeScope = restored.activeScope;
    activeTagId = null;
    activeCategoryId = null;
  } else {
    activeScope = 'all';
    activeTagId = null;
    activeCategoryId = null;
  }
  activeUnreadOnly = !!restored.activeUnreadOnly && activeScope === 'today';
  activeFeedId = restored.activeFeedId;
  activeGroupId = restored.activeGroupId;
  activeFeedTitle = restored.activeFeedTitle || '';
  try {
    sidebarTagsCollapsed = localStorage.getItem(ARTICLE_READER_TAGS_COLLAPSE_STORAGE_KEY) === '1';
    sidebarCategoriesCollapsed = localStorage.getItem(ARTICLE_READER_CATEGORIES_COLLAPSE_STORAGE_KEY) === '1';
  } catch (error) {
    sidebarTagsCollapsed = false;
    sidebarCategoriesCollapsed = false;
  }
}

function clearActiveScopeFilter() {
  const hadTag = activeScope === 'tag' && activeTagId != null;
  const hadCategory = activeScope === 'category' && activeCategoryId != null;
  if (!hadTag && !hadCategory) return;
  activeTagId = null;
  activeCategoryId = null;
  activeScope = 'all';
  activeFeedId = activeFeedId || ALL_FEED_ID;
  syncTagFilterChrome();
  saveSidebarSelection();
}

function clearActiveTagFilter() {
  clearActiveScopeFilter();
}

function getActiveTagMeta() {
  if (activeTagId == null) return null;
  return (
    sidebarTagsState.find((tag) => Number(tag.id) === Number(activeTagId)) ||
    userTagsVocabularyCache.find((tag) => Number(tag.id) === Number(activeTagId)) ||
    null
  );
}

function getActiveCategoryMeta() {
  if (activeCategoryId == null) return null;
  return (
    sidebarCategoriesState.find((cat) => Number(cat.id) === Number(activeCategoryId)) || null
  );
}

function syncTagFilterChrome() {
  const clearBtn = document.getElementById('article-reader-clear-tag-filter');
  const inTagScope = activeScope === 'tag' && activeTagId != null;
  const inCategoryScope = activeScope === 'category' && activeCategoryId != null;
  if (clearBtn) clearBtn.classList.toggle('hidden', !inTagScope && !inCategoryScope);
  if (inCategoryScope) {
    const cat = getActiveCategoryMeta();
    updateCurrentFeedTitle(`分类：${cat?.name || activeCategoryId}`);
  } else if (inTagScope) {
    const tag = getActiveTagMeta();
    updateCurrentFeedTitle(`主题：${tag?.name || activeTagId}`);
  }
  syncQuickScopeButtons();
  renderSidebarCategories();
  renderSidebarTags();
}

async function selectCategoryFilter(categoryId, categoryName) {
  const id = Number(categoryId);
  if (!Number.isFinite(id)) return;
  resetArticleListPage();
  activeCategoryId = id;
  activeScope = 'category';
  activeTagId = null;
  activeUnreadOnly = false;
  activeFeedTitle = `分类：${categoryName || id}`;
  syncTagFilterChrome();
  saveSidebarSelection();
  await loadArticles();
}

async function selectTagFilter(tagId, tagName) {
  const id = Number(tagId);
  if (!Number.isFinite(id)) return;
  resetArticleListPage();
  activeTagId = id;
  activeCategoryId = null;
  activeScope = 'tag';
  activeUnreadOnly = false;
  activeFeedTitle = `主题：${tagName || id}`;
  syncTagFilterChrome();
  saveSidebarSelection();
  await loadArticles();
}

function clampThemeImportanceUi(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 5) return 3;
  return n;
}

function readSidebarTagsCollapsed() {
  try {
    return localStorage.getItem(ARTICLE_READER_TAGS_COLLAPSE_STORAGE_KEY) === '1';
  } catch (error) {
    return false;
  }
}

function saveSidebarTagsCollapsed() {
  try {
    localStorage.setItem(ARTICLE_READER_TAGS_COLLAPSE_STORAGE_KEY, sidebarTagsCollapsed ? '1' : '0');
  } catch (error) {
    console.error('saveSidebarTagsCollapsed failed:', error);
  }
}

function renderSidebarTags() {
  const listEl = document.getElementById('article-reader-tags-list');
  const section = document.getElementById('article-reader-tags-section');
  const chevron = document.getElementById('article-reader-tags-chevron');
  if (!listEl || !section) return;

  section.classList.toggle('is-collapsed', !!sidebarTagsCollapsed);
  if (chevron) {
    const icon = chevron.querySelector('[data-lucide]');
    if (icon) icon.setAttribute('data-lucide', sidebarTagsCollapsed ? 'chevron-right' : 'chevron-down');
    chevron.setAttribute('aria-expanded', sidebarTagsCollapsed ? 'false' : 'true');
    chevron.setAttribute('aria-label', sidebarTagsCollapsed ? '展开主题列表' : '折叠主题列表');
    chevron.setAttribute('title', sidebarTagsCollapsed ? '展开主题列表' : '折叠主题列表');
  }

  const tags = Array.isArray(sidebarTagsState) ? sidebarTagsState.slice() : [];
  tags.sort((a, b) => {
    const ia = clampThemeImportanceUi(b.importance) - clampThemeImportanceUi(a.importance);
    if (ia !== 0) return ia;
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
  });

  if (!tags.length) {
    listEl.innerHTML = '<div class="article-reader-tags-empty">暂无主题，点击右上角 + 添加</div>';
    if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
    return;
  }

  listEl.innerHTML = tags
    .map((tag) => {
      const tagId = Number(tag.id);
      const importance = clampThemeImportanceUi(tag.importance);
      const activeClass = activeScope === 'tag' && Number(activeTagId) === tagId ? ' active' : '';
      const dotStyle = tagChipInlineStyle(tag.color) || 'background:#adb5bd;';
      const count = Number.isFinite(Number(tag.article_count)) ? Math.max(0, Number(tag.article_count)) : 0;
      return `<div class="article-reader-theme-cloud-item">
        <button type="button" class="article-reader-tag-btn importance-${importance}${activeClass}" data-tag-select-id="${tagId}" data-tag-name="${escapeHtml(String(tag.name || ''))}" title="${escapeHtml(String(tag.name || ''))}（重要度 ${importance}）">
          <span class="article-reader-tag-dot" style="${dotStyle}"></span>
          <span class="article-reader-tag-name">${escapeHtml(String(tag.name || ''))}</span>
          <span class="article-reader-tag-count">${escapeHtml(String(count))}</span>
        </button>
        <button type="button" class="article-reader-tag-more-btn" data-tag-menu-id="${tagId}" aria-label="主题操作" title="主题操作">⋮</button>
      </div>`;
    })
    .join('');

  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();

  listEl.querySelectorAll('[data-tag-select-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tagId = Number(btn.getAttribute('data-tag-select-id'));
      const tagName = btn.getAttribute('data-tag-name') || '';
      if (!Number.isFinite(tagId)) return;
      await selectTagFilter(tagId, tagName);
    });
  });

  listEl.querySelectorAll('[data-tag-menu-id]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const tagId = Number(btn.getAttribute('data-tag-menu-id'));
      const tag = sidebarTagsState.find((item) => Number(item.id) === tagId);
      if (!tag) return;
      const rect = btn.getBoundingClientRect();
      openTagContextMenu(rect.right, rect.bottom + 4, tag);
    });
    btn.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const tagId = Number(btn.getAttribute('data-tag-menu-id'));
      const tag = sidebarTagsState.find((item) => Number(item.id) === tagId);
      if (!tag) return;
      openTagContextMenu(event.clientX, event.clientY, tag);
    });
  });

  listEl.querySelectorAll('[data-tag-select-id]').forEach((btn) => {
    btn.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const tagId = Number(btn.getAttribute('data-tag-select-id'));
      const tag = sidebarTagsState.find((item) => Number(item.id) === tagId);
      if (!tag) return;
      openTagContextMenu(event.clientX, event.clientY, tag);
    });
  });
}

async function loadSidebarTags() {
  const headers = authHeaders();
  const listEl = document.getElementById('article-reader-tags-list');
  if (!listEl) return;
  if (!headers) {
    sidebarTagsState = [];
    listEl.innerHTML = '<div class="article-reader-tags-empty">登录后可用</div>';
    return;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/tags`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '加载主题失败');
    sidebarTagsState = Array.isArray(data.tags) ? data.tags : [];
    userTagsVocabularyCache = sidebarTagsState;
    if (activeScope === 'tag' && activeTagId != null) {
      const exists = sidebarTagsState.some((tag) => Number(tag.id) === Number(activeTagId));
      if (!exists) {
        clearActiveScopeFilter();
        await loadArticles();
      }
    }
    renderSidebarTags();
  } catch (error) {
    console.error('loadSidebarTags failed:', error);
    listEl.innerHTML = '<div class="article-reader-tags-empty">主题加载失败</div>';
  }
}

function readSidebarCategoriesCollapsed() {
  try {
    return localStorage.getItem(ARTICLE_READER_CATEGORIES_COLLAPSE_STORAGE_KEY) === '1';
  } catch (error) {
    return false;
  }
}

function saveSidebarCategoriesCollapsed() {
  try {
    localStorage.setItem(ARTICLE_READER_CATEGORIES_COLLAPSE_STORAGE_KEY, sidebarCategoriesCollapsed ? '1' : '0');
  } catch (error) {
    console.error('saveSidebarCategoriesCollapsed failed:', error);
  }
}

function renderSidebarCategories() {
  const listEl = document.getElementById('article-reader-categories-list');
  const section = document.getElementById('article-reader-categories-section');
  const chevron = document.getElementById('article-reader-categories-chevron');
  if (!listEl || !section) return;

  section.classList.toggle('is-collapsed', !!sidebarCategoriesCollapsed);
  if (chevron) {
    const icon = chevron.querySelector('[data-lucide]');
    if (icon) icon.setAttribute('data-lucide', sidebarCategoriesCollapsed ? 'chevron-right' : 'chevron-down');
    chevron.setAttribute('aria-expanded', sidebarCategoriesCollapsed ? 'false' : 'true');
    chevron.setAttribute('aria-label', sidebarCategoriesCollapsed ? '展开分类列表' : '折叠分类列表');
    chevron.setAttribute('title', sidebarCategoriesCollapsed ? '展开分类列表' : '折叠分类列表');
  }

  const categories = Array.isArray(sidebarCategoriesState) ? sidebarCategoriesState : [];
  if (!categories.length) {
    listEl.innerHTML = '<div class="article-reader-categories-empty">暂无分类</div>';
    if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
    return;
  }

  listEl.innerHTML = categories
    .map((cat) => {
      const categoryId = Number(cat.id);
      const activeClass =
        activeScope === 'category' && Number(activeCategoryId) === categoryId ? ' active' : '';
      const dotStyle = tagChipInlineStyle(cat.color) || 'background:#6c8ebf;';
      return `<button type="button" class="article-reader-category-btn${activeClass}" data-category-select-id="${categoryId}" data-category-name="${escapeHtml(String(cat.name || ''))}">
        <span class="article-reader-category-dot" style="${dotStyle}"></span>
        <span class="article-reader-category-name">${escapeHtml(String(cat.name || cat.code || ''))}</span>
      </button>`;
    })
    .join('');

  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();

  listEl.querySelectorAll('[data-category-select-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const categoryId = Number(btn.getAttribute('data-category-select-id'));
      const categoryName = btn.getAttribute('data-category-name') || '';
      if (!Number.isFinite(categoryId)) return;
      await selectCategoryFilter(categoryId, categoryName);
    });
  });
}

async function loadSidebarCategories() {
  const headers = authHeaders();
  const listEl = document.getElementById('article-reader-categories-list');
  if (!listEl) return;
  if (!headers) {
    sidebarCategoriesState = [];
    listEl.innerHTML = '<div class="article-reader-categories-empty">登录后可用</div>';
    return;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/classification/categories`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '加载分类失败');
    sidebarCategoriesState = Array.isArray(data.categories) ? data.categories : [];
    if (activeScope === 'category' && activeCategoryId != null) {
      const exists = sidebarCategoriesState.some((cat) => Number(cat.id) === Number(activeCategoryId));
      if (!exists) {
        clearActiveScopeFilter();
        await loadArticles();
      }
    }
    renderSidebarCategories();
  } catch (error) {
    console.error('loadSidebarCategories failed:', error);
    listEl.innerHTML = '<div class="article-reader-categories-empty">分类加载失败</div>';
  }
}

function initSidebarCategoriesUi() {
  sidebarCategoriesCollapsed = readSidebarCategoriesCollapsed();
  const chevron = document.getElementById('article-reader-categories-chevron');
  if (chevron && chevron.dataset.bound !== '1') {
    chevron.dataset.bound = '1';
    chevron.addEventListener('click', () => {
      sidebarCategoriesCollapsed = !sidebarCategoriesCollapsed;
      saveSidebarCategoriesCollapsed();
      renderSidebarCategories();
    });
  }
}

let themeRematchPollTimer = null;
let themeRematchProgressCache = new Map();

function stopThemeRematchPolling() {
  if (themeRematchPollTimer) {
    clearInterval(themeRematchPollTimer);
    themeRematchPollTimer = null;
  }
}

function formatThemeRematchProgressText(progress) {
  if (!progress || progress.status === 'idle') return '';
  if (progress.status === 'queued') return '排队中…';
  if (progress.status === 'running') {
    const total = Number(progress.total) || 0;
    const scanned = Number(progress.scanned) || 0;
    const percent = Number(progress.percent) || 0;
    if (total > 0) return `关联中 ${percent}%（${scanned}/${total}）`;
    return `关联中…已扫 ${scanned} 篇`;
  }
  if (progress.status === 'done') {
    const matched = Number(progress.matched) || 0;
    const scanned = Number(progress.scanned) || 0;
    return `已完成：扫 ${scanned} 篇，命中 ${matched}`;
  }
  if (progress.status === 'failed') {
    return `失败：${progress.error || '未知错误'}`;
  }
  return '';
}

function updateThemeRematchMenuUi(progress) {
  const menu = document.getElementById('article-reader-tag-context-menu');
  if (!menu || menu.classList.contains('hidden')) return;
  const progressEl = menu.querySelector('[data-theme-rematch-progress]');
  const rematchBtn = menu.querySelector('[data-action="rematch"]');
  const text = formatThemeRematchProgressText(progress);
  const busy = progress && (progress.status === 'queued' || progress.status === 'running');
  if (progressEl instanceof HTMLElement) {
    if (text) {
      progressEl.textContent = text;
      progressEl.classList.remove('hidden');
      progressEl.classList.toggle('is-running', !!busy);
      progressEl.classList.toggle('is-done', progress?.status === 'done');
      progressEl.classList.toggle('is-failed', progress?.status === 'failed');
    } else {
      progressEl.classList.add('hidden');
      progressEl.textContent = '';
    }
  }
  if (rematchBtn instanceof HTMLElement) {
    rematchBtn.disabled = !!busy;
    rematchBtn.textContent = busy ? '关联进行中…' : '关联全部文章';
  }
}

async function fetchThemeRematchProgress(tagId) {
  const headers = authHeaders();
  if (!headers || !Number.isFinite(tagId)) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/tags/${tagId}/rematch`, {
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    const progress = data.progress || null;
    if (progress) themeRematchProgressCache.set(tagId, progress);
    return progress;
  } catch (error) {
    return null;
  }
}

function startThemeRematchPolling(tagId) {
  stopThemeRematchPolling();
  const id = Number(tagId);
  if (!Number.isFinite(id)) return;
  themeRematchPollTimer = setInterval(async () => {
    if (!contextMenuTag || Number(contextMenuTag.id) !== id) {
      stopThemeRematchPolling();
      return;
    }
    const progress = await fetchThemeRematchProgress(id);
    updateThemeRematchMenuUi(progress);
    if (progress && (progress.status === 'done' || progress.status === 'failed')) {
      stopThemeRematchPolling();
      loadSidebarTags().catch(() => {});
      if (progress.status === 'done') {
        showMsg(formatThemeRematchProgressText(progress), false);
      }
    }
  }, 1000);
}

function ensureTagContextMenu() {
  let menu = document.getElementById('article-reader-tag-context-menu');
  if (menu && menu.querySelector('[data-theme-rematch-progress]')) return menu;
  if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
  menu = document.createElement('div');
  menu.id = 'article-reader-tag-context-menu';
  menu.className = 'article-reader-group-context-menu hidden';
  menu.innerHTML = `
    <div class="article-reader-theme-rematch-progress hidden" data-theme-rematch-progress></div>
    <button type="button" class="article-reader-group-context-item" data-action="edit">编辑</button>
    <button type="button" class="article-reader-group-context-item" data-action="rematch">关联全部文章</button>
    <button type="button" class="article-reader-group-context-item" data-action="color">改色</button>
    <button type="button" class="article-reader-group-context-item danger" data-action="delete">删除</button>
  `;
  document.body.appendChild(menu);

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const actionBtn = target.closest('[data-action]');
    if (!(actionBtn instanceof HTMLElement)) return;
    const action = actionBtn.getAttribute('data-action');
    if (!action || !contextMenuTag) return;
    const selectedTag = { ...contextMenuTag };
    if (action === 'rematch') {
      event.stopPropagation();
      await rematchSidebarTheme(selectedTag, { keepMenuOpen: true });
      return;
    }
    closeTagContextMenu();
    if (action === 'edit') {
      openThemeEditor(selectedTag);
    } else if (action === 'color') {
      await editSidebarTagColor(selectedTag);
    } else if (action === 'delete') {
      await deleteSidebarTag(selectedTag);
    }
  });
  return menu;
}

function closeTagContextMenu() {
  const menu = document.getElementById('article-reader-tag-context-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  stopThemeRematchPolling();
  contextMenuTag = null;
}

async function openTagContextMenu(clientX, clientY, tag) {
  const menu = ensureTagContextMenu();
  closeGroupContextMenu();
  closeFeedContextMenu();
  contextMenuTag = {
    id: Number(tag.id),
    name: String(tag.name || ''),
    color: tag.color == null ? null : String(tag.color),
    importance: clampThemeImportanceUi(tag.importance),
    keywords: Array.isArray(tag.keywords) ? tag.keywords.slice() : [],
  };
  const cached = themeRematchProgressCache.get(Number(tag.id));
  updateThemeRematchMenuUi(cached || null);
  menu.classList.remove('hidden');
  const maxLeft = Math.max(8, window.innerWidth - menu.offsetWidth - 8);
  const maxTop = Math.max(8, window.innerHeight - menu.offsetHeight - 8);
  menu.style.left = `${Math.min(clientX, maxLeft)}px`;
  menu.style.top = `${Math.min(clientY, maxTop)}px`;

  const progress = await fetchThemeRematchProgress(Number(tag.id));
  if (contextMenuTag && Number(contextMenuTag.id) === Number(tag.id)) {
    updateThemeRematchMenuUi(progress);
    if (progress && (progress.status === 'queued' || progress.status === 'running')) {
      startThemeRematchPolling(tag.id);
    }
  }
}

let themeEditorState = {
  mode: 'create',
  tagId: null,
  keywords: [],
};

function renderThemeEditorKeywords() {
  const chipsEl = document.getElementById('article-reader-theme-editor-keywords');
  if (!chipsEl) return;
  const keywords = Array.isArray(themeEditorState.keywords) ? themeEditorState.keywords : [];
  if (!keywords.length) {
    chipsEl.innerHTML = '<span class="article-reader-tags-empty">暂无关键词</span>';
    return;
  }
  chipsEl.innerHTML = keywords
    .map(
      (kw, index) =>
        `<button type="button" class="article-reader-theme-keyword-chip" data-keyword-index="${index}" title="点击移除">${escapeHtml(String(kw))}<span aria-hidden="true">×</span></button>`,
    )
    .join('');
  chipsEl.querySelectorAll('[data-keyword-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = Number(btn.getAttribute('data-keyword-index'));
      if (!Number.isFinite(index)) return;
      themeEditorState.keywords.splice(index, 1);
      renderThemeEditorKeywords();
    });
  });
}

function addThemeEditorKeyword(raw) {
  const keyword = String(raw || '').trim().slice(0, 80);
  if (!keyword) return;
  const norm = keyword.replace(/\s+/g, '').toLowerCase();
  if (norm.length < 2) {
    showMsg('关键词至少 2 个字符', true);
    return;
  }
  const exists = themeEditorState.keywords.some(
    (item) => String(item).replace(/\s+/g, '').toLowerCase() === norm,
  );
  if (exists) return;
  if (themeEditorState.keywords.length >= 40) {
    showMsg('单个主题最多 40 个关键词', true);
    return;
  }
  themeEditorState.keywords.push(keyword);
  renderThemeEditorKeywords();
}

function closeThemeEditor() {
  const overlay = document.getElementById('article-reader-theme-editor-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  themeEditorState = { mode: 'create', tagId: null, keywords: [] };
}

function openThemeEditor(tag) {
  const overlay = document.getElementById('article-reader-theme-editor-overlay');
  const titleEl = document.getElementById('article-reader-theme-editor-title');
  const nameEl = document.getElementById('article-reader-theme-editor-name');
  const importanceEl = document.getElementById('article-reader-theme-editor-importance');
  const colorEl = document.getElementById('article-reader-theme-editor-color');
  const keywordInput = document.getElementById('article-reader-theme-editor-keyword-input');
  if (!overlay || !nameEl || !importanceEl) return;

  const editing = tag && Number.isFinite(Number(tag.id));
  themeEditorState = {
    mode: editing ? 'edit' : 'create',
    tagId: editing ? Number(tag.id) : null,
    keywords: editing && Array.isArray(tag.keywords) ? tag.keywords.map(String) : [],
  };
  if (titleEl) titleEl.textContent = editing ? '编辑主题' : '添加主题';
  nameEl.value = editing ? String(tag.name || '') : '';
  importanceEl.value = String(clampThemeImportanceUi(editing ? tag.importance : 3));
  if (colorEl) colorEl.value = editing && tag.color ? String(tag.color) : '';
  if (keywordInput) keywordInput.value = '';
  renderThemeEditorKeywords();
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  nameEl.focus();
}

async function saveThemeEditor(event) {
  if (event) event.preventDefault();
  const headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return;
  }
  const nameEl = document.getElementById('article-reader-theme-editor-name');
  const importanceEl = document.getElementById('article-reader-theme-editor-importance');
  const colorEl = document.getElementById('article-reader-theme-editor-color');
  const cleanName = String(nameEl?.value || '').trim();
  if (!cleanName) {
    showMsg('主题名称不能为空', true);
    return;
  }
  const importance = clampThemeImportanceUi(importanceEl?.value);
  const colorRaw = String(colorEl?.value || '').trim();
  if (colorRaw && normalizeTagColor(colorRaw) === undefined) {
    showMsg('颜色格式无效，须为 #RGB 或 #RRGGBB', true);
    return;
  }
  const body = {
    name: cleanName,
    importance,
    keywords: themeEditorState.keywords.slice(),
    color: colorRaw || null,
  };
  const saveBtn = document.getElementById('article-reader-theme-editor-save');
  if (saveBtn) saveBtn.disabled = true;
  try {
    const isEdit = themeEditorState.mode === 'edit' && Number.isFinite(themeEditorState.tagId);
    const url = isEdit
      ? `${API_BASE_URL}/feed-subscriptions/tags/${themeEditorState.tagId}`
      : `${API_BASE_URL}/feed-subscriptions/tags`;
    const res = await fetch(url, {
      method: isEdit ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || (isEdit ? '主题更新失败' : '主题创建失败'));
    if (isEdit && activeScope === 'tag' && Number(activeTagId) === Number(themeEditorState.tagId)) {
      activeFeedTitle = `主题：${cleanName}`;
      syncTagFilterChrome();
    }
    closeThemeEditor();
    const rematchQueued = !!data.rematch_queued;
    if (rematchQueued) {
      showMsg(
        isEdit
          ? '主题已更新，正在全量关联历史文章…'
          : '主题已创建，正在全量关联历史文章…',
        false,
      );
      // 后台关联完成后刷新侧栏计数
      setTimeout(() => {
        loadSidebarTags().catch(() => {});
      }, 2500);
      setTimeout(() => {
        loadSidebarTags().catch(() => {});
      }, 8000);
    } else {
      showMsg(isEdit ? '主题已更新' : '主题已创建', false);
    }
    await loadSidebarTags();
  } catch (error) {
    showMsg(error.message || '主题保存失败', true);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

async function rematchSidebarTheme(tag, opts) {
  const headers = authHeaders();
  if (!headers) return;
  const tagId = Number(tag?.id);
  if (!Number.isFinite(tagId)) return;
  const keepMenuOpen = !!(opts && opts.keepMenuOpen);
  const keywords = Array.isArray(tag.keywords) ? tag.keywords : [];
  if (!keywords.length) {
    const fromState = sidebarTagsState.find((item) => Number(item.id) === tagId);
    if (!Array.isArray(fromState?.keywords) || !fromState.keywords.length) {
      showMsg('该主题尚无关键词，请先编辑添加关键词', true);
      if (keepMenuOpen) closeTagContextMenu();
      openThemeEditor(fromState || tag);
      return;
    }
  }
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/tags/${tagId}/rematch`, {
      method: 'POST',
      headers,
      body: '{}',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '关联任务启动失败');
    if (data.progress) themeRematchProgressCache.set(tagId, data.progress);
    showMsg(data.message || '已开始全量关联文章', false);
    if (keepMenuOpen) {
      updateThemeRematchMenuUi(data.progress || { status: 'queued', scanned: 0, total: 0, matched: 0, percent: 0 });
      startThemeRematchPolling(tagId);
    } else {
      startThemeRematchPolling(tagId);
    }
  } catch (error) {
    showMsg(error.message || '关联任务启动失败', true);
  }
}

async function suggestThemeKeywordsWithAi() {
  const headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return;
  }
  const nameEl = document.getElementById('article-reader-theme-editor-name');
  const name = String(nameEl?.value || '').trim();
  if (!name) {
    showMsg('请先填写主题名称', true);
    return;
  }
  const btn = document.getElementById('article-reader-theme-ai-keywords-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '补充中…';
  }
  try {
    const res = await fetch(`${API_BASE_URL}/ai/theme-keywords`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name,
        existing_keywords: themeEditorState.keywords.slice(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      redirectToLogin();
      return;
    }
    if (!res.ok) throw new Error(data.error || 'AI 补充失败');
    const suggested = Array.isArray(data.keywords) ? data.keywords : [];
    let added = 0;
    for (const item of suggested) {
      const before = themeEditorState.keywords.length;
      addThemeEditorKeyword(item);
      if (themeEditorState.keywords.length > before) added += 1;
    }
    showMsg(added ? `已补充 ${added} 个关键词` : '没有新的关键词可补充', false);
  } catch (error) {
    showMsg(error.message || 'AI 补充失败', true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'AI 补充';
    }
  }
}

function initThemeEditorUi() {
  const overlay = document.getElementById('article-reader-theme-editor-overlay');
  const form = document.getElementById('article-reader-theme-editor-form');
  const closeBtn = document.getElementById('article-reader-theme-editor-close');
  const cancelBtn = document.getElementById('article-reader-theme-editor-cancel');
  const addBtn = document.getElementById('article-reader-theme-editor-keyword-add');
  const keywordInput = document.getElementById('article-reader-theme-editor-keyword-input');
  const aiBtn = document.getElementById('article-reader-theme-ai-keywords-btn');
  if (form && form.dataset.bound !== '1') {
    form.dataset.bound = '1';
    form.addEventListener('submit', saveThemeEditor);
  }
  if (closeBtn && closeBtn.dataset.bound !== '1') {
    closeBtn.dataset.bound = '1';
    closeBtn.addEventListener('click', closeThemeEditor);
  }
  if (cancelBtn && cancelBtn.dataset.bound !== '1') {
    cancelBtn.dataset.bound = '1';
    cancelBtn.addEventListener('click', closeThemeEditor);
  }
  if (overlay && overlay.dataset.bound !== '1') {
    overlay.dataset.bound = '1';
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) closeThemeEditor();
    });
  }
  if (addBtn && addBtn.dataset.bound !== '1') {
    addBtn.dataset.bound = '1';
    addBtn.addEventListener('click', () => {
      addThemeEditorKeyword(keywordInput?.value);
      if (keywordInput) keywordInput.value = '';
      keywordInput?.focus();
    });
  }
  if (keywordInput && keywordInput.dataset.bound !== '1') {
    keywordInput.dataset.bound = '1';
    keywordInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addThemeEditorKeyword(keywordInput.value);
        keywordInput.value = '';
      }
    });
  }
  if (aiBtn && aiBtn.dataset.bound !== '1') {
    aiBtn.dataset.bound = '1';
    aiBtn.addEventListener('click', () => {
      suggestThemeKeywordsWithAi();
    });
  }
}

async function editSidebarTagColor(tag) {
  const headers = authHeaders();
  if (!headers) return;
  const tagId = Number(tag?.id);
  if (!Number.isFinite(tagId)) return;
  const newColor = window.prompt('主题颜色（#RGB 或 #RRGGBB，留空清除）', String(tag.color || ''));
  if (newColor === null) return;
  const trimmed = newColor.trim();
  const body = trimmed ? { color: trimmed } : { color: null };
  if (trimmed && normalizeTagColor(trimmed) === undefined) {
    showMsg('颜色格式无效，须为 #RGB 或 #RRGGBB', true);
    return;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/tags/${tagId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '主题颜色更新失败');
    showMsg('主题颜色已更新', false);
    await loadSidebarTags();
  } catch (error) {
    showMsg(error.message || '主题颜色更新失败', true);
  }
}

async function deleteSidebarTag(tag) {
  const headers = authHeaders();
  if (!headers) return;
  const tagId = Number(tag?.id);
  if (!Number.isFinite(tagId)) return;
  const ok = window.confirm(`确定删除主题「${tag.name || tagId}」吗？将移除所有文章上的该主题关联。`);
  if (!ok) return;
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/tags/${tagId}`, {
      method: 'DELETE',
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '主题删除失败');
    if (activeScope === 'tag' && Number(activeTagId) === tagId) {
      clearActiveTagFilter();
      resetArticleListPage();
      activeFeedId = ALL_FEED_ID;
      activeGroupId = null;
      activeFeedTitle = '全部文章';
      updateCurrentFeedTitle('全部文章');
      saveSidebarSelection();
      await loadArticles();
    }
    showMsg('主题已删除', false);
    await loadSidebarTags();
  } catch (error) {
    showMsg(error.message || '主题删除失败', true);
  }
}

function initSidebarTagsUi() {
  sidebarTagsCollapsed = readSidebarTagsCollapsed();
  const chevron = document.getElementById('article-reader-tags-chevron');
  if (chevron && chevron.dataset.bound !== '1') {
    chevron.dataset.bound = '1';
    chevron.addEventListener('click', () => {
      sidebarTagsCollapsed = !sidebarTagsCollapsed;
      saveSidebarTagsCollapsed();
      renderSidebarTags();
    });
  }
  const addBtn = document.getElementById('article-reader-theme-add-btn');
  if (addBtn && addBtn.dataset.bound !== '1') {
    addBtn.dataset.bound = '1';
    addBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!authHeaders()) {
        redirectToLogin();
        return;
      }
      openThemeEditor(null);
    });
  }
  const clearBtn = document.getElementById('article-reader-clear-tag-filter');
  if (clearBtn && clearBtn.dataset.bound !== '1') {
    clearBtn.dataset.bound = '1';
    clearBtn.addEventListener('click', async () => {
      clearActiveScopeFilter();
      activeFeedId = activeFeedId || ALL_FEED_ID;
      activeGroupId = null;
      activeFeedTitle = '全部文章';
      updateCurrentFeedTitle('全部文章');
      saveSidebarSelection();
      resetArticleListPage();
      await loadArticles();
    });
  }
  ensureTagContextMenu();
  initThemeEditorUi();
}

function faviconUrlFromSite(feedUrl) {
  const raw = String(feedUrl || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return `${u.origin}/favicon.ico`;
  } catch {
    return '';
  }
}

/** 尝试加载 favicon URL，确认资源可访问 */
function probeFaviconUrl(faviconUrl) {
  const url = String(faviconUrl || '').trim();
  if (!url) return Promise.resolve(false);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.referrerPolicy = 'no-referrer';
    img.src = `${url}${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;
    setTimeout(() => finish(false), 5000);
  });
}

function buildFeedFaviconMarkup(feedData, opts) {
  const customText = String(feedData?.favicon_custom_text || feedData?.faviconCustomText || '').trim().slice(0, 2);
  const customBg = String(feedData?.favicon_custom_bg || feedData?.faviconCustomBg || '').trim() || '#2874a6';
  const directUrl = String(feedData?.favicon_url || feedData?.faviconUrl || '').trim();
  const fallbackUrl = faviconUrlFromSite(feedData?.url || '');
  const finalUrl = directUrl || fallbackUrl;
  const feedName = String(feedData?.title || feedData?.tooltip || (opts && opts.tooltip) || '').trim();
  const feedId = Number(
    feedData?.id ?? feedData?.feed_id ?? feedData?.feedId ?? (opts && (opts.feedId ?? opts.feed_id)),
  );
  const dataNameAttr = feedName ? ` data-feed-name="${escapeHtml(feedName)}"` : '';
  const dataIdAttr = Number.isFinite(feedId) && feedId > 0 ? ` data-feed-id="${feedId}"` : '';
  const openFeed = !!(opts && opts.openFeed) && Number.isFinite(feedId) && feedId > 0;
  const openFeedClass = openFeed ? ' article-reader-favicon-cell--open-feed' : '';
  const openFeedAttrs = openFeed
    ? ' role="button" tabindex="0" aria-label="查看该 Feed 全部文章"'
    : '';
  const dataAttr = `${dataNameAttr}${dataIdAttr}${openFeedAttrs}`;
  if (finalUrl) {
    return `<span class="article-reader-favicon-cell${openFeedClass}"${dataAttr}><img src="${escapeHtml(finalUrl)}" alt="favicon" loading="lazy" referrerpolicy="no-referrer"></span>`;
  }
  const text = (customText || String(feedData?.title || 'F').trim().slice(0, 1) || 'F').toUpperCase();
  return `<span class="article-reader-favicon-cell${openFeedClass}" style="background:${escapeHtml(customBg)};color:#fff;"${dataAttr}>${escapeHtml(text)}</span>`;
}

function resolveFeedById(feedId) {
  const targetId = Number(feedId);
  if (!Number.isFinite(targetId)) return null;
  for (const group of menuState) {
    const feeds = Array.isArray(group?.feeds) ? group.feeds : [];
    const hit = feeds.find((item) => Number(item?.id) === targetId);
    if (hit) return hit;
  }
  return null;
}

function selectFeedById(feedId, feedTitle = '') {
  const id = Number(feedId);
  if (!Number.isFinite(id) || id <= 0) return false;
  resetArticleListPage();
  activeScope = 'all';
  activeTagId = null;
  activeCategoryId = null;
  activeUnreadOnly = false;
  activeFeedId = id;
  activeGroupId = null;
  const resolvedTitle =
    String(feedTitle || '').trim() || String(resolveFeedById(id)?.title || '').trim();
  activeFeedTitle = resolvedTitle;
  updateCurrentFeedTitle(activeFeedTitle || `Feed #${activeFeedId}`);
  syncQuickScopeButtons();
  syncTagFilterChrome();
  saveSidebarSelection();
  renderMenu();
  loadArticles();
  return true;
}

function markArticleReadLocalByIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= currentArticles.length) return;
  const article = currentArticles[index];
  if (!article || article.is_read) return;
  article.is_read = true;
  const list = document.getElementById('article-reader-list');
  if (!list) return;
  const item = list.querySelector(`.article-reader-item[data-article-index="${index}"]`);
  if (item) item.classList.add('is-read');
}

async function markArticleAsRead(articleId) {
  if (!Number.isFinite(articleId)) return;
  const token = localStorage.getItem('anonymousUserToken');
  if (!token) return;
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/${articleId}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '标记已读失败');
    }
  } catch (error) {
    console.error('markArticleAsRead failed:', error);
  }
}

async function markArticleAsUnread(articleId) {
  if (!Number.isFinite(articleId)) return false;
  const token = localStorage.getItem('anonymousUserToken');
  if (!token) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/${articleId}/read`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '标记未读失败');
    return true;
  } catch (error) {
    showMsg(error.message || '标记未读失败', true);
    return false;
  }
}

function markArticleUnreadLocalByIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= currentArticles.length) return;
  const article = currentArticles[index];
  if (!article || !article.is_read) return;
  article.is_read = false;
  const list = document.getElementById('article-reader-list');
  if (!list) return;
  const item = list.querySelector(`.article-reader-item[data-article-index="${index}"]`);
  if (item) item.classList.remove('is-read');
}

function updateArticleAiCategoryInList(articleIndex, aiCategory) {
  const article = currentArticles[articleIndex];
  if (!article) return;
  article.ai_category = aiCategory || null;

  const list = document.getElementById('article-reader-list');
  if (!list) return;
  const item = list.querySelector(`.article-reader-item[data-article-index="${articleIndex}"]`);
  if (!item) return;

  let tagsWrap = item.querySelector('.article-reader-item-tags');
  const financeChips = buildFinanceChipsHtml(article.finance_instruments, 3);
  const tagInner = buildArticleListTagsInnerHtml(article.tags);
  const aiChip = buildArticleListAiCategoryChip(article.ai_category);
  if (!financeChips && !aiChip && !tagInner) {
    if (tagsWrap) tagsWrap.remove();
    return;
  }
  const html = `${financeChips}${aiChip}${tagInner}`;
  if (tagsWrap) {
    tagsWrap.innerHTML = html;
  } else {
    tagsWrap = document.createElement('div');
    tagsWrap.className = 'article-reader-item-tags';
    tagsWrap.innerHTML = html;
    if (!placeArticleListTagsWrap(item, tagsWrap)) return;
  }

  tagsWrap.querySelectorAll('[data-category-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const categoryId = Number(chip.getAttribute('data-category-filter-id'));
      const categoryName = chip.getAttribute('data-category-name') || '';
      if (!Number.isFinite(categoryId)) return;
      await selectCategoryFilter(categoryId, categoryName);
    });
  });
  tagsWrap.querySelectorAll('[data-finance-kline-url]').forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openFinanceKlineFromChip(chip);
    });
  });
  scheduleHydrateFinanceChipQuotes(tagsWrap);
}

async function annotateArticleCategory(articleId, categoryId) {
  const headers = authHeaders();
  if (!headers) throw new Error('请先登录');
  const res = await fetch(`${API_BASE_URL}/classification/annotate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ article_id: articleId, category_id: categoryId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '标注失败');
  return data;
}

function closeCategoryAnnotateMenu() {
  const menu = document.getElementById('article-reader-category-annotate-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  categoryAnnotateMenuState = { index: null };
}

function ensureCategoryAnnotateMenu() {
  let menu = document.getElementById('article-reader-category-annotate-menu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'article-reader-category-annotate-menu';
  menu.className = 'article-reader-group-context-menu article-reader-category-annotate-menu hidden';
  menu.style.position = 'fixed';
  menu.style.minWidth = '148px';
  menu.innerHTML = '<div class="article-reader-category-annotate-title">选择正确分类</div><div class="article-reader-category-annotate-list"></div>';
  document.body.appendChild(menu);

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest('[data-category-annotate-id]');
    if (!btn) return;
    const categoryId = Number(btn.getAttribute('data-category-annotate-id'));
    const idx = Number(categoryAnnotateMenuState.index);
    if (!Number.isFinite(categoryId) || !Number.isFinite(idx) || !currentArticles[idx]) return;
    const article = currentArticles[idx];
    const articleId = Number(article.id);
    if (!Number.isFinite(articleId)) {
      showMsg('文章 ID 无效', true);
      return;
    }

    closeCategoryAnnotateMenu();
    try {
      const data = await annotateArticleCategory(articleId, categoryId);
      updateArticleAiCategoryInList(idx, data.ai_category || null);
      const name = data.ai_category?.name || '新分类';
      showMsg(`已修正为「${name}」`, false);
    } catch (error) {
      showMsg(error.message || '标注失败', true);
    }
  });
  return menu;
}

function resolveMenuAnchorRect(anchor) {
  if (anchor instanceof HTMLElement) return anchor.getBoundingClientRect();
  if (anchor && typeof anchor.left === 'number' && typeof anchor.top === 'number') {
    return anchor;
  }
  return { left: 8, right: 8, top: 8, bottom: 8, width: 0, height: 0 };
}

async function openCategoryAnnotateMenu(anchor, articleIndex) {
  const idx = Number(articleIndex);
  if (!Number.isFinite(idx) || !currentArticles[idx]) return;
  if (!authHeaders()) {
    showMsg('请先登录后再修正分类', true);
    return;
  }

  if (!sidebarCategoriesState.length) {
    await loadSidebarCategories();
  }
  const categories = sidebarCategoriesState || [];
  if (!categories.length) {
    showMsg('暂无可用分类', true);
    return;
  }

  const menu = ensureCategoryAnnotateMenu();
  const listEl = menu.querySelector('.article-reader-category-annotate-list');
  if (!listEl) return;

  const currentCategoryId = Number(currentArticles[idx]?.ai_category?.id);
  listEl.innerHTML = categories
    .map((cat) => {
      const categoryId = Number(cat.id);
      if (!Number.isFinite(categoryId)) return '';
      const dotStyle = tagChipInlineStyle(cat.color) || 'background:#6c8ebf;';
      const activeMark =
        Number.isFinite(currentCategoryId) && currentCategoryId === categoryId ? ' ✓' : '';
      return `<button type="button" class="article-reader-group-context-item article-reader-category-annotate-item" data-category-annotate-id="${categoryId}">
        <span class="article-reader-category-annotate-dot" style="${dotStyle}"></span>
        <span>${escapeHtml(String(cat.name || cat.code || ''))}${activeMark}</span>
      </button>`;
    })
    .join('');

  categoryAnnotateMenuState = { index: idx };
  menu.classList.remove('hidden');

  const rect = resolveMenuAnchorRect(anchor);
  const menuWidth = menu.offsetWidth || 160;
  const menuHeight = menu.offsetHeight || 220;
  const left = Math.min(Math.max(8, rect.right - menuWidth), window.innerWidth - menuWidth - 8);
  const top = Math.min(Math.max(8, rect.bottom + 6), window.innerHeight - menuHeight - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function updateArticleTagsInList(articleIndex, tags) {
  const article = currentArticles[articleIndex];
  if (!article) return;
  article.tags = Array.isArray(tags) ? tags : [];

  const list = document.getElementById('article-reader-list');
  if (!list) return;
  const item = list.querySelector(`.article-reader-item[data-article-index="${articleIndex}"]`);
  if (!item) return;

  let tagsWrap = item.querySelector('.article-reader-item-tags');
  const financeChips = buildFinanceChipsHtml(article.finance_instruments, 3);
  const tagInner = buildArticleListTagsInnerHtml(article.tags);
  const aiChip = buildArticleListAiCategoryChip(article.ai_category);
  if (!financeChips && !aiChip && !tagInner) {
    if (tagsWrap) tagsWrap.remove();
    return;
  }
  const html = `${financeChips}${aiChip}${tagInner}`;
  if (tagsWrap) {
    tagsWrap.innerHTML = html;
  } else {
    tagsWrap = document.createElement('div');
    tagsWrap.className = 'article-reader-item-tags';
    tagsWrap.innerHTML = html;
    if (!placeArticleListTagsWrap(item, tagsWrap)) return;
  }

  tagsWrap.querySelectorAll('[data-category-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const categoryId = Number(chip.getAttribute('data-category-filter-id'));
      const categoryName = chip.getAttribute('data-category-name') || '';
      if (!Number.isFinite(categoryId)) return;
      await selectCategoryFilter(categoryId, categoryName);
    });
  });
  tagsWrap.querySelectorAll('[data-tag-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const tagId = Number(chip.getAttribute('data-tag-filter-id'));
      const tagName = chip.getAttribute('data-tag-name') || '';
      if (!Number.isFinite(tagId)) return;
      await selectTagFilter(tagId, tagName);
    });
  });
  tagsWrap.querySelectorAll('[data-finance-kline-url]').forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openFinanceKlineFromChip(chip);
    });
  });
  scheduleHydrateFinanceChipQuotes(tagsWrap);
}

function closeThemeAssignMenu() {
  const menu = document.getElementById('article-reader-theme-assign-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  themeAssignMenuState = { index: null };
}

function ensureThemeAssignMenu() {
  let menu = document.getElementById('article-reader-theme-assign-menu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'article-reader-theme-assign-menu';
  menu.className =
    'article-reader-group-context-menu article-reader-theme-assign-menu article-reader-category-annotate-menu hidden';
  menu.style.position = 'fixed';
  menu.style.minWidth = '180px';
  menu.innerHTML =
    '<div class="article-reader-category-annotate-title">设置主题</div><div class="article-reader-theme-assign-list"></div>';
  document.body.appendChild(menu);

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest('[data-theme-assign-id]');
    if (!btn) return;
    event.stopPropagation();
    const tagId = Number(btn.getAttribute('data-theme-assign-id'));
    const idx = Number(themeAssignMenuState.index);
    if (!Number.isFinite(tagId) || !Number.isFinite(idx) || !currentArticles[idx]) return;
    const article = currentArticles[idx];
    const articleId = Number(article.id);
    if (!Number.isFinite(articleId)) {
      showMsg('文章 ID 无效', true);
      return;
    }
    const headers = authHeaders();
    if (!headers) {
      redirectToLogin();
      return;
    }

    const currentTags = Array.isArray(article.tags) ? article.tags : [];
    const already = currentTags.some((t) => Number(t.id) === tagId);
    btn.disabled = true;
    try {
      let tags;
      if (already) {
        const res = await fetch(
          `${API_BASE_URL}/feed-subscriptions/articles/${articleId}/tags/${tagId}`,
          { method: 'DELETE', headers: { Authorization: headers.Authorization } },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '取消主题失败');
        tags = Array.isArray(data.tags)
          ? data.tags
          : currentTags.filter((t) => Number(t.id) !== tagId);
      } else {
        const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/${articleId}/tags`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ tag_id: tagId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '设置主题失败');
        tags = Array.isArray(data.tags) ? data.tags : currentTags;
      }
      updateArticleTagsInList(idx, tags);
      refreshThemeAssignMenuChecks(idx);
      await loadSidebarTags();
      showMsg(already ? '已取消主题' : '已设置主题', false);
    } catch (error) {
      showMsg(error.message || '设置主题失败', true);
    } finally {
      btn.disabled = false;
    }
  });
  return menu;
}

function refreshThemeAssignMenuChecks(articleIndex) {
  const menu = document.getElementById('article-reader-theme-assign-menu');
  if (!menu || menu.classList.contains('hidden')) return;
  const article = currentArticles[articleIndex];
  if (!article) return;
  const assigned = new Set(
    (Array.isArray(article.tags) ? article.tags : []).map((t) => Number(t.id)).filter(Number.isFinite),
  );
  menu.querySelectorAll('[data-theme-assign-id]').forEach((btn) => {
    const tagId = Number(btn.getAttribute('data-theme-assign-id'));
    const check = btn.querySelector('.article-reader-theme-assign-check');
    if (check) check.textContent = assigned.has(tagId) ? '✓' : '';
  });
}

async function openThemeAssignMenu(anchor, articleIndex) {
  const idx = Number(articleIndex);
  if (!Number.isFinite(idx) || !currentArticles[idx]) return;
  if (!authHeaders()) {
    showMsg('请先登录后再设置主题', true);
    return;
  }

  if (!sidebarTagsState.length) {
    await loadSidebarTags();
  }
  const themes = Array.isArray(sidebarTagsState) ? sidebarTagsState : [];
  if (!themes.length) {
    showMsg('暂无主题，请先在左侧添加', true);
    openThemeEditor(null);
    return;
  }

  const menu = ensureThemeAssignMenu();
  const listEl = menu.querySelector('.article-reader-theme-assign-list');
  if (!listEl) return;

  const assigned = new Set(
    (Array.isArray(currentArticles[idx].tags) ? currentArticles[idx].tags : [])
      .map((t) => Number(t.id))
      .filter(Number.isFinite),
  );

  listEl.innerHTML = themes
    .map((tag) => {
      const tagId = Number(tag.id);
      if (!Number.isFinite(tagId)) return '';
      const dotStyle = tagChipInlineStyle(tag.color) || 'background:#adb5bd;';
      const checked = assigned.has(tagId) ? '✓' : '';
      return `<button type="button" class="article-reader-group-context-item article-reader-theme-assign-item" data-theme-assign-id="${tagId}">
        <span class="article-reader-theme-assign-check">${checked}</span>
        <span class="article-reader-theme-assign-dot" style="${dotStyle}"></span>
        <span>${escapeHtml(String(tag.name || ''))}</span>
      </button>`;
    })
    .join('');

  themeAssignMenuState = { index: idx };
  menu.classList.remove('hidden');

  const rect = resolveMenuAnchorRect(anchor);
  const menuWidth = menu.offsetWidth || 180;
  const menuHeight = menu.offsetHeight || 220;
  const left = Math.min(Math.max(8, rect.right - menuWidth), window.innerWidth - menuWidth - 8);
  const top = Math.min(Math.max(8, rect.bottom + 6), window.innerHeight - menuHeight - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function isReaderMobilePortraitLayout() {
  const layout = document.querySelector('.article-reader-layout');
  return !!(layout && layout.classList.contains('is-reader-mobile-portrait'));
}

/** 竖屏三点菜单内：展示本篇全部主题/股票/分类标签 */
function buildArticleActionMenuTagsHtml(article) {
  if (!article) return '';
  const financeChips = buildFinanceChipsHtml(article.finance_instruments, 20);
  const aiChip = buildArticleListAiCategoryChip(article.ai_category);
  const tags = Array.isArray(article.tags) ? article.tags : [];
  const themeChips = tags
    .map((tag) => {
      const tagId = Number(tag.id);
      if (!Number.isFinite(tagId)) return '';
      const name = String(tag.name || '');
      const style = tagChipInlineStyle(tag.color);
      return `<button type="button" class="article-reader-list-tag-chip" data-tag-filter-id="${tagId}" data-tag-name="${escapeHtml(name)}" style="${style}" title="${escapeHtml(name)}">${escapeHtml(name)}</button>`;
    })
    .filter(Boolean)
    .join('');
  if (!financeChips && !aiChip && !themeChips) return '';
  return `${financeChips}${aiChip}${themeChips}`;
}

function bindArticleActionMenuTagChips(container) {
  if (!(container instanceof HTMLElement)) return;
  container.querySelectorAll('[data-tag-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const tagId = Number(chip.getAttribute('data-tag-filter-id'));
      const tagName = chip.getAttribute('data-tag-name') || '';
      if (!Number.isFinite(tagId)) return;
      closeArticleActionMenu();
      await selectTagFilter(tagId, tagName);
    });
  });
  container.querySelectorAll('[data-category-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const categoryId = Number(chip.getAttribute('data-category-filter-id'));
      const categoryName = chip.getAttribute('data-category-name') || '';
      if (!Number.isFinite(categoryId)) return;
      closeArticleActionMenu();
      await selectCategoryFilter(categoryId, categoryName);
    });
  });
  container.querySelectorAll('[data-finance-kline-url]').forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openFinanceKlineFromChip(chip);
      closeArticleActionMenu();
    });
  });
  scheduleHydrateFinanceChipQuotes(container);
}

function ensureArticleActionMenu() {
  let menu = document.getElementById('article-reader-article-action-menu');
  if (
    menu &&
    menu.querySelector('[data-action="fetch-fulltext"]') &&
    menu.querySelector('[data-action="show-fulltext"]') &&
    menu.querySelector('[data-action-tags]') &&
    menu.querySelector('[data-action-meta]')
  ) {
    return menu;
  }
  if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
  menu = document.createElement('div');
  menu.id = 'article-reader-article-action-menu';
  menu.className = 'article-reader-group-context-menu hidden';
  menu.style.position = 'fixed';
  menu.style.minWidth = '140px';
  menu.innerHTML = `
    <div class="article-reader-action-menu-tags hidden" data-action-tags></div>
    <div class="article-reader-action-menu-meta hidden" data-action-meta></div>
    <button type="button" class="article-reader-group-context-item hidden" data-action="show-fulltext">显示正文</button>
    <div class="article-reader-action-menu-divider hidden" data-action-tags-divider></div>
    <button type="button" class="article-reader-group-context-item" data-action="toggle-like">标记喜欢</button>
    <button type="button" class="article-reader-group-context-item" data-action="toggle-read">标记为已读</button>
    <button type="button" class="article-reader-group-context-item" data-action="open-link">打开原文</button>
    <button type="button" class="article-reader-group-context-item" data-action="fetch-fulltext">爬取正文</button>
    <button type="button" class="article-reader-group-context-item hidden" data-action="translate-article">执行翻译</button>
    <button type="button" class="article-reader-group-context-item article-reader-assign-theme-entry hidden" data-action="assign-themes">设置主题</button>
    <button type="button" class="article-reader-group-context-item article-reader-annotate-category-entry hidden" data-action="annotate-category">修正 AI 分类</button>
    <button type="button" class="article-reader-group-context-item" data-action="ai-summary">AI 总结</button>
    <button type="button" class="article-reader-group-context-item" data-action="voice-read">语音朗读</button>
  `;
  document.body.appendChild(menu);

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    // 标签区点击由 bindArticleActionMenuTagChips 处理
    if (target.closest('[data-action-tags]')) return;
    const actionBtn = target.closest('[data-action]');
    if (!(actionBtn instanceof HTMLElement)) return;
    const action = actionBtn.getAttribute('data-action');
    const idx = Number(articleActionMenuState.index);
    if (!action || !Number.isFinite(idx) || !currentArticles[idx]) return;
    const article = currentArticles[idx];
    const submenuAnchorRect = actionBtn.getBoundingClientRect();
    closeArticleActionMenu();

    if (action === 'toggle-like') {
      const articleId = Number(article.id);
      if (!Number.isFinite(articleId)) return;
      const nextLiked = !article.is_liked;
      const ok = await toggleArticleLike(articleId, nextLiked);
      if (!ok) return;
      article.is_liked = nextLiked;
      if (activeScope === 'liked' && !nextLiked) {
        await loadArticles();
        await refreshQuickScopeCounts();
        return;
      }
      // 更新对应的文章项上的喜欢按钮状态（如果存在）
      const list = document.getElementById('article-reader-list');
      if (list) {
        const item = list.querySelector(`.article-reader-item[data-article-index="${idx}"]`);
        if (item) {
          const likeBtn = item.querySelector(`[data-article-like-toggle="${idx}"]`);
          if (likeBtn) {
            likeBtn.classList.toggle('active', nextLiked);
            likeBtn.textContent = nextLiked ? '★' : '☆';
            likeBtn.setAttribute('aria-label', nextLiked ? '取消喜欢' : '标记喜欢');
          }
        }
      }
      await refreshQuickScopeCounts();
      showMsg(nextLiked ? '已标记喜欢' : '已取消喜欢', false);
      return;
    }
    if (action === 'toggle-read') {
      const articleId = Number(article.id);
      if (article.is_read) {
        markArticleUnreadLocalByIndex(idx);
        if (!Number.isFinite(articleId)) {
          showMsg('标记未读失败：文章ID无效', true);
          markArticleReadLocalByIndex(idx);
          return;
        }
        const ok = await markArticleAsUnread(articleId);
        if (!ok) {
          markArticleReadLocalByIndex(idx);
          return;
        }
        showMsg('已标记为未读', false);
      } else {
        markArticleReadLocalByIndex(idx);
        if (Number.isFinite(articleId)) await markArticleAsRead(articleId);
        showMsg('已标记为已读', false);
      }
      return;
    }
    if (action === 'open-link') {
      const articleUrl = String(article.url || '').trim();
      if (!articleUrl) {
        showMsg('当前文章无原文链接', true);
        return;
      }
      window.open(articleUrl, '_blank', 'noopener');
      return;
    }
    if (action === 'show-fulltext') {
      const hasFulltext =
        article.fulltext_status === 'success' || !!String(article.fulltext_html || '').trim();
      if (!hasFulltext) {
        showMsg('当前文章暂无正文', true);
        return;
      }
      const articleId = Number(article.id);
      if (Number.isFinite(articleId)) {
        markArticleReadLocalByIndex(idx);
        markArticleAsRead(articleId);
      }
      await openSidePanelForArticle(idx, 'body');
      return;
    }
    if (action === 'fetch-fulltext') {
      await triggerArticleFulltextFetch(article, idx);
      return;
    }
    if (action === 'translate-article') {
      await triggerArticleTranslation(article, idx);
      return;
    }
    if (action === 'assign-themes') {
      await openThemeAssignMenu(submenuAnchorRect, idx);
      return;
    }
    if (action === 'annotate-category') {
      await openCategoryAnnotateMenu(submenuAnchorRect, idx);
      return;
    }
    if (action === 'ai-summary') {
      var oneItem = await buildInsightItemFromArticleAsync(article);
      if (!oneItem || !oneItem.title) {
        showMsg('当前文章无标题', true);
        return;
      }
      runBuiltinInsightRecipe('summary', {
        items: [oneItem],
        scope_label: '单篇文章',
        label: '简报总结',
        articleId: article.id,
        scope_key: 'article:' + Number(article.id),
      });
      return;
    }
    if (action === 'voice-read') {
      showMsg('语音朗读功能暂未实现', false);
    }
  });
  return menu;
}

function closeArticleActionMenu() {
  const menu = document.getElementById('article-reader-article-action-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  menu.classList.remove('is-mobile-sheet');
  menu.style.width = '';
  menu.style.maxWidth = '';
  menu.style.minWidth = '140px';
  articleActionMenuState = { index: null };
}

function openArticleActionMenu(anchorEl, articleIndex) {
  if (!(anchorEl instanceof HTMLElement)) return;
  const idx = Number(articleIndex);
  if (!Number.isFinite(idx) || !currentArticles[idx]) return;
  const menu = ensureArticleActionMenu();
  const article = currentArticles[idx];
  const mobilePortrait = isReaderMobilePortraitLayout();
  const toggleReadBtn = menu.querySelector('[data-action="toggle-read"]');
  const toggleLikeBtn = menu.querySelector('[data-action="toggle-like"]');
  const fetchFulltextBtn = menu.querySelector('[data-action="fetch-fulltext"]');
  const showFulltextBtn = menu.querySelector('[data-action="show-fulltext"]');
  const translateBtn = menu.querySelector('[data-action="translate-article"]');
  const assignThemesBtn = menu.querySelector('[data-action="assign-themes"]');
  const annotateBtn = menu.querySelector('[data-action="annotate-category"]');
  const tagsEl = menu.querySelector('[data-action-tags]');
  const metaEl = menu.querySelector('[data-action-meta]');
  const tagsDivider = menu.querySelector('[data-action-tags-divider]');
  const feedData = resolveFeedById(getArticleFeedId(article));
  if (toggleReadBtn instanceof HTMLElement) {
    toggleReadBtn.textContent = article.is_read ? '标记为未读' : '标记为已读';
  }
  if (toggleLikeBtn instanceof HTMLElement) {
    toggleLikeBtn.textContent = article.is_liked ? '取消喜欢' : '标记喜欢';
  }
  if (fetchFulltextBtn instanceof HTMLElement) {
    const hasUrl = !!String(article.url || '').trim();
    fetchFulltextBtn.disabled = !hasUrl;
    if (!hasUrl) {
      fetchFulltextBtn.textContent = '无原文链接';
    } else if (article.fulltext_status === 'success') {
      fetchFulltextBtn.textContent = '重新爬取正文';
    } else if (article.fulltext_status === 'pending') {
      fetchFulltextBtn.textContent = '爬取正文（进行中）';
    } else {
      fetchFulltextBtn.textContent = '爬取正文';
    }
  }
  if (translateBtn instanceof HTMLElement) {
    translateBtn.classList.toggle('hidden', !(feedData && feedData.needsTranslation === true));
    translateBtn.disabled = false;
    translateBtn.textContent = '执行翻译';
  }
  if (assignThemesBtn instanceof HTMLElement) {
    assignThemesBtn.classList.toggle('hidden', !authHeaders());
  }
  if (annotateBtn instanceof HTMLElement) {
    annotateBtn.classList.toggle('hidden', !authHeaders());
  }

  const hasFulltext =
    article.fulltext_status === 'success' || !!String(article.fulltext_html || '').trim();
  if (showFulltextBtn instanceof HTMLElement) {
    showFulltextBtn.classList.toggle('hidden', !(mobilePortrait && hasFulltext));
  }

  // 竖屏：行内标签 / 正文按钮 / 抓取时间收进菜单
  let hasMobileExtra = false;
  if (tagsEl instanceof HTMLElement) {
    const tagsHtml = mobilePortrait ? buildArticleActionMenuTagsHtml(article) : '';
    if (tagsHtml) {
      tagsEl.innerHTML = `<div class="article-reader-action-menu-tags-label">标签</div><div class="article-reader-action-menu-tags-list">${tagsHtml}</div>`;
      tagsEl.classList.remove('hidden');
      bindArticleActionMenuTagChips(tagsEl);
      hasMobileExtra = true;
    } else {
      tagsEl.innerHTML = '';
      tagsEl.classList.add('hidden');
    }
  }
  if (metaEl instanceof HTMLElement) {
    if (mobilePortrait) {
      const timeValue = article.created_at || article.createdAt || article.created_time || article.pub_date;
      const addedTime = formatFriendlyAddedTime(timeValue) || '未知时间';
      metaEl.innerHTML = `<div class="article-reader-action-menu-meta-row"><span class="article-reader-action-menu-meta-label">抓取时间</span><span class="article-reader-action-menu-meta-value">${escapeHtml(addedTime)}</span></div>`;
      metaEl.classList.remove('hidden');
      hasMobileExtra = true;
    } else {
      metaEl.innerHTML = '';
      metaEl.classList.add('hidden');
    }
  }
  if (mobilePortrait && hasFulltext) hasMobileExtra = true;
  if (tagsDivider) tagsDivider.classList.toggle('hidden', !hasMobileExtra);

  articleActionMenuState = { index: idx };
  menu.classList.toggle('is-mobile-sheet', mobilePortrait);
  menu.classList.remove('hidden');

  if (mobilePortrait) {
    const menuWidth = Math.round(window.innerWidth * 0.7);
    menu.style.width = `${menuWidth}px`;
    menu.style.minWidth = `${menuWidth}px`;
    menu.style.maxWidth = `${menuWidth}px`;
    // 先显示再量高度，垂直大致居中并避开边缘
    const menuHeight = menu.offsetHeight || 240;
    const left = Math.round((window.innerWidth - menuWidth) / 2);
    const top = Math.min(
      Math.max(12, Math.round((window.innerHeight - menuHeight) / 2)),
      window.innerHeight - menuHeight - 12,
    );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  } else {
    menu.style.width = '';
    menu.style.maxWidth = '';
    menu.style.minWidth = '140px';
    const rect = anchorEl.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 150;
    const menuHeight = menu.offsetHeight || 180;
    const left = Math.min(Math.max(8, rect.right - menuWidth), window.innerWidth - menuWidth - 8);
    const top = Math.min(Math.max(8, rect.bottom + 6), window.innerHeight - menuHeight - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }
}

async function triggerArticleFulltextFetch(article, idx) {
  const headers = authHeaders();
  if (!headers) {
    showMsg('请先登录', true);
    return;
  }
  const articleId = Number(article?.id);
  if (!Number.isFinite(articleId)) {
    showMsg('文章 ID 无效', true);
    return;
  }
  const articleUrl = String(article?.url || '').trim();
  if (!articleUrl) {
    showMsg('当前文章无原文链接，无法爬取正文', true);
    return;
  }

  showMsg('正在爬取正文，请稍候…', false);
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/${articleId}/fulltext`, {
      method: 'POST',
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '爬取正文失败');

    const status = String(data.status || data.fulltext_status || '');
    article.fulltext_status = status || article.fulltext_status;
    if (data.fulltext_html) article.fulltext_html = data.fulltext_html;
    if (data.fulltext_word_count != null) article.fulltext_word_count = data.fulltext_word_count;

    if (currentArticles[idx]?.id === article.id) {
      currentArticles[idx].fulltext_status = article.fulltext_status;
      if (article.fulltext_html) currentArticles[idx].fulltext_html = article.fulltext_html;
      if (article.fulltext_word_count != null) {
        currentArticles[idx].fulltext_word_count = article.fulltext_word_count;
      }
    }

    renderArticles(currentArticles, {
      preserveSelection: true,
      prevActiveArticleId: article.id,
    });

    if (status === 'success') {
      showMsg(
        data.fulltext_word_count
          ? `正文爬取成功（约 ${data.fulltext_word_count} 字）`
          : '正文爬取成功',
        false,
      );
      const nextIdx = currentArticles.findIndex((a) => String(a?.id) === String(articleId));
      if (nextIdx >= 0) await openSidePanelForArticle(nextIdx, 'body');
      return;
    }

    const errHint = data.error ? `：${data.error}` : '';
    if (status === 'blocked') {
      showMsg(`正文爬取被拦截${errHint}`, true);
    } else if (status === 'skipped') {
      showMsg(`正文已跳过${errHint}`, true);
    } else {
      showMsg(`正文爬取失败${errHint}`, true);
    }
  } catch (error) {
    showMsg(error.message || '爬取正文失败', true);
  }
}

async function triggerArticleTranslation(article, idx) {
  const headers = authHeaders();
  if (!headers) return;
  const articleId = Number(article?.id);
  if (!Number.isFinite(articleId)) {
    showMsg('文章 ID 无效', true);
    return;
  }

  showMsg('正在翻译当前文章…', false, { busy: true, indeterminate: true, persist: true });
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/${articleId}/translate`, {
      method: 'POST',
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '翻译失败');

    article.title_zh = data.title_zh ?? article.title_zh ?? null;
    article.description_zh = data.description_zh ?? article.description_zh ?? null;

    renderArticles(currentArticles, {
      preserveSelection: true,
      prevActiveArticleId: article.id,
    });
    if (activeArticleIndex === idx || currentArticles[activeArticleIndex]?.id === article.id) {
      const activeArticle = currentArticles.find((a) => String(a?.id) === String(article.id)) || article;
      updateDetailPane(activeArticle);
    }
    showMsg('翻译完成', false, { complete: true, autoHideMs: 3600 });
  } catch (error) {
    showMsg(error.message || '翻译失败', true, { autoHideMs: 8000 });
  }
}

async function toggleArticleLike(articleId, shouldLike) {
  if (!Number.isFinite(articleId)) return false;
  const token = localStorage.getItem('anonymousUserToken');
  if (!token) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/${articleId}/like`, {
      method: shouldLike ? 'POST' : 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '喜欢状态更新失败');
    return true;
  } catch (error) {
    showMsg(error.message || '喜欢状态更新失败', true);
    return false;
  }
}

function authHeaders() {
  const token = localStorage.getItem('anonymousUserToken');
  if (!token) return null;
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

let userTagsVocabularyCache = [];

function normalizeTagColor(color) {
  if (color === undefined) return undefined;
  const raw = String(color ?? '').trim();
  if (!raw) return null;
  if (/^#[0-9a-fA-F]{3}$/.test(raw) || /^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  return undefined;
}

function tagChipInlineStyle(color) {
  const raw = String(color || '').trim();
  if (/^#[0-9a-fA-F]{3}$/.test(raw) || /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return `background:${raw};border-color:${raw};color:#fff;`;
  }
  return '';
}

function buildArticleListAiCategoryChip(aiCategory) {
  if (!aiCategory || aiCategory.id == null) return '';
  const categoryId = Number(aiCategory.id);
  if (!Number.isFinite(categoryId)) return '';
  const name = String(aiCategory.name || aiCategory.code || '');
  const dotStyle = tagChipInlineStyle(aiCategory.color) || 'background:#6c8ebf;';
  return `<button type="button" class="ai-category-chip" data-category-filter-id="${categoryId}" data-category-name="${escapeHtml(name)}" title="${escapeHtml(name)}">
    <span class="ai-category-chip-dot" style="${dotStyle}"></span>
    <span class="ai-category-chip-name">${escapeHtml(name)}</span>
  </button>`;
}

/** 列表卡片标题下 Tag chips 内部 HTML（最多 3 个，超出 +N） */
function buildArticleListTagsInnerHtml(tags) {
  const list = Array.isArray(tags) ? tags : [];
  if (!list.length) return '';
  const maxShow = 3;
  const visible = list.slice(0, maxShow);
  const extra = list.length - visible.length;
  const chips = visible
    .map((tag) => {
      const tagId = Number(tag.id);
      if (!Number.isFinite(tagId)) return '';
      const name = String(tag.name || '');
      const style = tagChipInlineStyle(tag.color);
      return `<button type="button" class="article-reader-list-tag-chip" data-tag-filter-id="${tagId}" data-tag-name="${escapeHtml(name)}" style="${style}" title="${escapeHtml(name)}">${escapeHtml(name)}</button>`;
    })
    .filter(Boolean)
    .join('');
  const more =
    extra > 0 ? `<span class="article-reader-list-tag-overflow" title="还有 ${extra} 个主题">+${extra}</span>` : '';
  return `${chips}${more}`;
}

/** 市场徽记文案 */
function financeMarketBadge(market) {
  const m = String(market || '').toLowerCase();
  if (m === 'cn' || m === 'a') return 'A';
  if (m === 'hk') return 'HK';
  if (m === 'us') return 'US';
  if (m === 'fund') return 'F';
  if (m === 'index') return 'IDX';
  return (m || '?').slice(0, 3).toUpperCase();
}

/** 格式化涨跌幅文案（A 股惯例：红涨绿跌由 CSS 着色） */
function formatFinanceChangePercent(pct) {
  if (pct == null || !Number.isFinite(Number(pct))) return '';
  const n = Number(pct);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

function financeChangePercentClass(pct) {
  if (pct == null || !Number.isFinite(Number(pct))) return 'is-flat';
  const n = Number(pct);
  if (n > 0) return 'is-up';
  if (n < 0) return 'is-down';
  return 'is-flat';
}

/** 按当前浏览器入口改写 K 线地址后新标签打开（公网 :53076 / 局域网·本机 :8765） */
function openFinanceKlineFromChip(chip) {
  if (!(chip instanceof Element)) return;
  const stored = chip.getAttribute('data-finance-kline-url') || '';
  const chart =
    chip.getAttribute('data-finance-chart') ||
    chip.getAttribute('data-finance-symbol') ||
    '';
  const url =
    typeof resolveKlineOpenUrl === 'function'
      ? resolveKlineOpenUrl(stored, chart)
      : stored;
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** 列表/详情金融产品 chips（位于 AI 分类左侧）；右侧为涨跌幅槽，异步补齐 */
function buildFinanceChipsHtml(instruments, maxShow) {
  const list = Array.isArray(instruments) ? instruments : [];
  if (!list.length) return '';
  const limit = Number.isFinite(maxShow) && maxShow > 0 ? maxShow : 3;
  const visible = list.slice(0, limit);
  const extra = list.length - visible.length;
  const chips = visible
    .map((inst) => {
      const id = Number(inst.id);
      if (!Number.isFinite(id)) return '';
      const name = String(inst.name || inst.symbol || '');
      const shortName = name.length > 6 ? `${name.slice(0, 6)}…` : name;
      const symbol = String(inst.symbol || '');
      const chart = String(inst.chart_symbol || symbol);
      const url = String(inst.kline_url || '');
      const market = String(inst.market || '');
      const title = `${name} · ${symbol} · ${market}`;
      const badge = financeMarketBadge(market);
      const pct =
        inst.change_percent != null && Number.isFinite(Number(inst.change_percent))
          ? Number(inst.change_percent)
          : null;
      const pctText = pct != null ? formatFinanceChangePercent(pct) : '';
      const pctClass = pct != null ? financeChangePercentClass(pct) : 'is-pending';
      return `<button type="button" class="finance-chip" data-finance-kline-url="${escapeHtml(url)}" data-finance-id="${id}" data-finance-market="${escapeHtml(market)}" data-finance-symbol="${escapeHtml(symbol)}" data-finance-chart="${escapeHtml(chart)}" title="${escapeHtml(title)}">
        <span class="finance-chip-badge" data-market="${escapeHtml(market)}">${escapeHtml(badge)}</span>
        <span class="finance-chip-name">${escapeHtml(shortName)}</span>
        <span class="finance-chip-pct ${pctClass}"${pctText ? '' : ' hidden'}>${escapeHtml(pctText)}</span>
      </button>`;
    })
    .filter(Boolean)
    .join('');
  const more =
    extra > 0
      ? `<span class="article-reader-list-tag-overflow" title="还有 ${extra} 个金融产品">+${extra}</span>`
      : '';
  return `${chips}${more}`;
}

/** 进程内短缓存，避免翻页重复打 quotes */
const financeQuoteClientCache = new Map();
const FINANCE_QUOTE_CLIENT_TTL_MS = 45_000;
let financeQuoteHydrateTimer = null;
let financeQuoteHydrateSeq = 0;

function financeQuoteCacheKey(market, chartOrSymbol) {
  return `${String(market || '').toLowerCase()}|${String(chartOrSymbol || '').toLowerCase()}`;
}

function readFinanceQuoteClientCache(market, chart, symbol) {
  const now = Date.now();
  for (const code of [chart, symbol]) {
    if (!code) continue;
    const hit = financeQuoteClientCache.get(financeQuoteCacheKey(market, code));
    if (hit && hit.expiresAt > now) return hit;
  }
  return null;
}

function writeFinanceQuoteClientCache(quote) {
  const pct =
    quote.change_percent != null && Number.isFinite(Number(quote.change_percent))
      ? Number(quote.change_percent)
      : null;
  // 有涨跌幅用 45s；空结果短缓存，避免美股/港股偶发 miss 后长时间不重试
  const expiresAt = Date.now() + (pct != null ? FINANCE_QUOTE_CLIENT_TTL_MS : 8_000);
  const payload = { change_percent: pct, expiresAt };
  const market = String(quote.market || '');
  const codes = new Set(
    [quote.chart_symbol, quote.symbol]
      .map((c) => String(c || '').trim())
      .filter(Boolean),
  );
  // 美股：同时挂上大写 ticker，兼容大小写不一致
  for (const code of [...codes]) {
    if (/^[A-Za-z]/.test(code)) codes.add(code.toUpperCase());
  }
  for (const code of codes) {
    financeQuoteClientCache.set(financeQuoteCacheKey(market, code), payload);
  }
}

function applyFinanceQuoteToChip(chip, changePercent) {
  const pctEl = chip.querySelector('.finance-chip-pct');
  if (!pctEl) return;
  if (changePercent == null || !Number.isFinite(Number(changePercent))) {
    pctEl.textContent = '';
    pctEl.className = 'finance-chip-pct is-flat';
    pctEl.hidden = true;
    return;
  }
  const n = Number(changePercent);
  pctEl.textContent = formatFinanceChangePercent(n);
  pctEl.className = `finance-chip-pct ${financeChangePercentClass(n)}`;
  pctEl.hidden = false;
}

/** 文章列表/详情渲染后异步补齐涨跌幅，不阻塞首屏 */
function scheduleHydrateFinanceChipQuotes(root) {
  if (financeQuoteHydrateTimer) {
    clearTimeout(financeQuoteHydrateTimer);
    financeQuoteHydrateTimer = null;
  }
  financeQuoteHydrateTimer = setTimeout(() => {
    financeQuoteHydrateTimer = null;
    void hydrateFinanceChipQuotes(root || document);
  }, 0);
}

async function hydrateFinanceChipQuotes(root) {
  const scope = root && root.querySelectorAll ? root : document;
  const chips = [...scope.querySelectorAll('.finance-chip[data-finance-chart], .finance-chip[data-finance-symbol]')];
  if (!chips.length) return;

  const seq = ++financeQuoteHydrateSeq;
  const needFetch = [];
  const seen = new Set();

  for (const chip of chips) {
    const market = chip.getAttribute('data-finance-market') || '';
    const symbol = chip.getAttribute('data-finance-symbol') || '';
    const chart = chip.getAttribute('data-finance-chart') || symbol;
    const cached = readFinanceQuoteClientCache(market, chart, symbol);
    if (cached) {
      applyFinanceQuoteToChip(chip, cached.change_percent);
      continue;
    }
    const dedupe = financeQuoteCacheKey(market, chart || symbol);
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    needFetch.push({ market, symbol, chart_symbol: chart });
  }

  if (!needFetch.length) return;

  const headers = authHeaders();
  if (!headers) return;

  let quotes = [];
  try {
    const res = await fetch(`${API_BASE_URL}/finance/quotes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ items: needFetch }),
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    quotes = Array.isArray(data.quotes) ? data.quotes : [];
  } catch {
    return;
  }

  if (seq !== financeQuoteHydrateSeq) return;

  for (const q of quotes) {
    writeFinanceQuoteClientCache(q);
  }

  for (const chip of chips) {
    const market = chip.getAttribute('data-finance-market') || '';
    const symbol = chip.getAttribute('data-finance-symbol') || '';
    const chart = chip.getAttribute('data-finance-chart') || symbol;
    const cached = readFinanceQuoteClientCache(market, chart, symbol);
    if (cached) applyFinanceQuoteToChip(chip, cached.change_percent);
  }
}

/** 列表卡片标题后：金融产品 → AI 类别 → 用户 Tag（与标题同行、不换行） */
function buildArticleListTagsHtml(tags, aiCategory, financeInstruments) {
  const financeChips = buildFinanceChipsHtml(financeInstruments, 3);
  const aiChip = buildArticleListAiCategoryChip(aiCategory);
  const tagInner = buildArticleListTagsInnerHtml(tags);
  if (!financeChips && !aiChip && !tagInner) return '';
  return `<div class="article-reader-item-tags">${financeChips}${aiChip}${tagInner}</div>`;
}

/** 将标签容器挂到标题行（紧跟标题文字，简述之前） */
function placeArticleListTagsWrap(item, tagsWrap) {
  const titleLine = item.querySelector('.article-reader-item-title-line');
  if (!titleLine) return false;
  const titleEl = titleLine.querySelector('.article-reader-item-title');
  if (titleEl) titleEl.insertAdjacentElement('afterend', tagsWrap);
  else {
    const summaryEl = titleLine.querySelector('.article-reader-item-inline-summary');
    const actionsEl = titleLine.querySelector('.article-reader-item-title-actions');
    if (summaryEl) titleLine.insertBefore(tagsWrap, summaryEl);
    else if (actionsEl) titleLine.insertBefore(tagsWrap, actionsEl);
    else titleLine.appendChild(tagsWrap);
  }
  return true;
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value == null ? '' : String(value);
  return div.innerHTML;
}

/** 用于原生 title 提示，避免属性过长 */
function clipTextForTooltip(value, maxLen) {
  const s = String(value == null ? '' : value);
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen)}…`;
}

let summaryTipEl = null;

function ensureSummaryTipElement() {
  if (summaryTipEl) return summaryTipEl;
  summaryTipEl = document.createElement('div');
  summaryTipEl.id = 'article-reader-summary-tip';
  summaryTipEl.className = 'article-reader-summary-tip';
  summaryTipEl.setAttribute('role', 'tooltip');
  summaryTipEl.style.display = 'none';
  document.body.appendChild(summaryTipEl);
  return summaryTipEl;
}

function showArticleSummaryTip(anchor, fullText) {
  const tip = ensureSummaryTipElement();
  tip.textContent = fullText;
  tip.style.display = 'block';
  tip.style.visibility = 'hidden';
  const pad = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.min(420, vw - 16);
  tip.style.maxWidth = `${maxW}px`;
  const r = anchor.getBoundingClientRect();
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(pad, Math.min(left, vw - tw - pad));
  let top = r.bottom + 6;
  if (top + th > vh - pad && r.top > th + 12) {
    top = r.top - th - 6;
  }
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.style.position = 'fixed';
  tip.style.zIndex = '100050';
  tip.style.visibility = 'visible';
}

function hideArticleSummaryTip() {
  if (summaryTipEl) {
    summaryTipEl.style.display = 'none';
    summaryTipEl.textContent = '';
  }
}

function initFeedFaviconTooltip() {
  const list = document.getElementById('article-reader-list');
  if (!list || list.dataset.feedFaviconTooltip === '1') return;
  list.dataset.feedFaviconTooltip = '1';

  const tip = document.createElement('div');
  tip.className = 'article-reader-feed-name-tip';
  tip.style.display = 'none';
  document.body.appendChild(tip);

  let hideTimer = null;

  function show(el, text) {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    tip.textContent = text;
    tip.style.display = 'block';
    tip.style.visibility = 'hidden';
    tip.style.position = 'fixed';
    tip.style.zIndex = '100050';
    const r = el.getBoundingClientRect();
    const pad = 6;
    tip.style.maxWidth = Math.min(280, window.innerWidth - 16) + 'px';
    tip.style.left = Math.max(pad, Math.min(r.left, window.innerWidth - tip.offsetWidth - pad)) + 'px';
    tip.style.top = (r.bottom + 4) + 'px';
    if (tip.offsetTop + tip.offsetHeight > window.innerHeight - pad) {
      tip.style.top = (r.top - tip.offsetHeight - 4) + 'px';
    }
    tip.style.visibility = 'visible';
  }

  function hide() {
    hideTimer = setTimeout(function () { tip.style.display = 'none'; }, 80);
  }

  list.addEventListener('mouseover', function (e) {
    const el = (e.target instanceof Element ? e.target : e.target.parentElement)?.closest?.('.article-reader-favicon-cell[data-feed-name]');
    if (!el || !list.contains(el)) return;
    const name = el.getAttribute('data-feed-name');
    if (name) show(el, name);
  }, true);

  list.addEventListener('mouseout', function (e) {
    const el = (e.target instanceof Element ? e.target : e.target.parentElement)?.closest?.('.article-reader-favicon-cell[data-feed-name]');
    if (!el || !list.contains(el)) return;
    const to = e.relatedTarget;
    if (to instanceof Node && el.contains(to)) return;
    hide();
  }, true);

  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
}

function initArticleSummaryTipDelegation() {
  const list = document.getElementById('article-reader-list');
  if (!list || list.dataset.summaryTipDelegation === '1') return;
  list.dataset.summaryTipDelegation = '1';

  list.addEventListener(
    'mouseover',
    (e) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      const el = (t instanceof Element ? t : t.parentElement)?.closest('.article-reader-item-inline-summary');
      if (!el || !list.contains(el)) return;
      const from = e.relatedTarget;
      if (from instanceof Node && el.contains(from)) return;
      const full = el.getAttribute('data-full-summary');
      if (!full) return;
      showArticleSummaryTip(el, full);
    },
    true
  );

  list.addEventListener(
    'mouseout',
    (e) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      const el = (t instanceof Element ? t : t.parentElement)?.closest('.article-reader-item-inline-summary');
      if (!el || !list.contains(el)) return;
      const to = e.relatedTarget;
      if (to instanceof Node && el.contains(to)) return;
      hideArticleSummaryTip();
    },
    true
  );

  window.addEventListener(
    'scroll',
    () => {
      hideArticleSummaryTip();
    },
    true
  );
  window.addEventListener('resize', hideArticleSummaryTip);
}

let fulltextTipEl = null;
let fulltextTipHideTimer = null;
let fulltextTipSeq = 0;
let fulltextTipAnchor = null;

function ensureFulltextTipElement() {
  if (fulltextTipEl) return fulltextTipEl;
  fulltextTipEl = document.createElement('div');
  fulltextTipEl.id = 'article-reader-fulltext-tip';
  fulltextTipEl.className = 'article-reader-fulltext-tip';
  fulltextTipEl.setAttribute('role', 'tooltip');
  fulltextTipEl.style.display = 'none';
  document.body.appendChild(fulltextTipEl);

  fulltextTipEl.addEventListener('mouseenter', () => {
    if (fulltextTipHideTimer) {
      clearTimeout(fulltextTipHideTimer);
      fulltextTipHideTimer = null;
    }
  });
  fulltextTipEl.addEventListener('mouseleave', () => {
    scheduleHideArticleFulltextTip();
  });
  return fulltextTipEl;
}

function getPreferredFulltextHtml(article) {
  const zh = String(article?.fulltext_html_zh || '').trim();
  if (zh && String(article?.fulltext_translation_status || '') === 'success') return zh;
  return String(article?.fulltext_html || '').trim();
}

function positionArticleFulltextTip(anchor) {
  const tip = ensureFulltextTipElement();
  tip.style.visibility = 'hidden';
  tip.style.display = 'block';
  const pad = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const r = anchor.getBoundingClientRect();
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let left = r.left;
  left = Math.max(pad, Math.min(left, vw - tw - pad));
  let top = r.bottom + 6;
  if (top + th > vh - pad && r.top > th + 12) {
    top = r.top - th - 6;
  }
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.style.position = 'fixed';
  tip.style.visibility = 'visible';
}

function showArticleFulltextTipLoading(anchor) {
  const tip = ensureFulltextTipElement();
  tip.classList.add('is-loading');
  tip.textContent = '加载正文…';
  fulltextTipAnchor = anchor;
  positionArticleFulltextTip(anchor);
}

function showArticleFulltextTipHtml(anchor, html) {
  const tip = ensureFulltextTipElement();
  tip.classList.remove('is-loading');
  const safe = sanitizeArticleHtml(html);
  if (!safe.trim()) {
    tip.classList.add('is-loading');
    tip.textContent = '暂无正文内容';
  } else {
    tip.innerHTML = safe;
  }
  fulltextTipAnchor = anchor;
  positionArticleFulltextTip(anchor);
}

function hideArticleFulltextTip() {
  if (fulltextTipHideTimer) {
    clearTimeout(fulltextTipHideTimer);
    fulltextTipHideTimer = null;
  }
  fulltextTipSeq += 1;
  fulltextTipAnchor = null;
  if (fulltextTipEl) {
    fulltextTipEl.style.display = 'none';
    fulltextTipEl.classList.remove('is-loading');
    fulltextTipEl.innerHTML = '';
  }
}

function scheduleHideArticleFulltextTip() {
  if (fulltextTipHideTimer) clearTimeout(fulltextTipHideTimer);
  fulltextTipHideTimer = setTimeout(() => {
    hideArticleFulltextTip();
  }, 120);
}

function canShowFulltextHoverTip() {
  return typeof window !== 'undefined'
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

async function previewFulltextOnHover(btn) {
  if (!(btn instanceof Element) || !canShowFulltextHoverTip()) return;
  const idx = parseInt(btn.getAttribute('data-read-fulltext'), 10);
  if (!Number.isFinite(idx) || !currentArticles[idx]) return;
  if (fulltextTipHideTimer) {
    clearTimeout(fulltextTipHideTimer);
    fulltextTipHideTimer = null;
  }
  hideArticleSummaryTip();

  const seq = ++fulltextTipSeq;
  const article = currentArticles[idx];
  let html = getPreferredFulltextHtml(article);
  if (!html) {
    showArticleFulltextTipLoading(btn);
    await ensureArticleFulltextLoaded(article);
    if (seq !== fulltextTipSeq) return;
    html = getPreferredFulltextHtml(article);
  }
  if (seq !== fulltextTipSeq) return;
  if (!html) {
    showArticleFulltextTipHtml(btn, '');
    return;
  }
  showArticleFulltextTipHtml(btn, html);
}

function initArticleFulltextTipDelegation() {
  const list = document.getElementById('article-reader-list');
  if (!list || list.dataset.fulltextTipDelegation === '1') return;
  list.dataset.fulltextTipDelegation = '1';

  list.addEventListener(
    'mouseover',
    (e) => {
      if (!canShowFulltextHoverTip()) return;
      const t = e.target;
      if (!(t instanceof Node)) return;
      const el = (t instanceof Element ? t : t.parentElement)?.closest('[data-read-fulltext]');
      if (!el || !list.contains(el)) return;
      const from = e.relatedTarget;
      if (from instanceof Node && el.contains(from)) return;
      previewFulltextOnHover(el);
    },
    true
  );

  list.addEventListener(
    'mouseout',
    (e) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      const el = (t instanceof Element ? t : t.parentElement)?.closest('[data-read-fulltext]');
      if (!el || !list.contains(el)) return;
      const to = e.relatedTarget;
      if (to instanceof Node && el.contains(to)) return;
      if (to instanceof Node && fulltextTipEl && fulltextTipEl.contains(to)) return;
      scheduleHideArticleFulltextTip();
    },
    true
  );

  window.addEventListener(
    'scroll',
    () => {
      hideArticleFulltextTip();
    },
    true
  );
  window.addEventListener('resize', hideArticleFulltextTip);
}

function getArticleFeedId(article) {
  const raw = article?.feed_id ?? article?.feedId ?? article?.subscription_feed_id;
  const id = Number(raw);
  return Number.isFinite(id) ? id : null;
}

function getArticleDisplayTitle(article) {
  if (isFeedShowingOriginal(getArticleFeedId(article))) {
    return String(article?.title || '无标题');
  }
  const zh = String(article?.title_zh || '').trim();
  if (zh) return zh;
  return String(article?.title || '无标题');
}

function getArticleDisplayDescription(article) {
  // 优先展示已抓取的原文正文
  const fulltext = String(article?.fulltext_html || '').trim();
  if (fulltext) return fulltext;
  if (isFeedShowingOriginal(getArticleFeedId(article))) {
    return article?.description || article?.content || '';
  }
  const zh = String(article?.description_zh || '').trim();
  if (zh) return zh;
  return article?.description || article?.content || '';
}

function applyArticleFulltextDetailFields(article, detail) {
  if (!article || !detail) return article;
  if (detail.fulltext_html) article.fulltext_html = detail.fulltext_html;
  if (detail.fulltext_status) article.fulltext_status = detail.fulltext_status;
  if (detail.fulltext_word_count != null) article.fulltext_word_count = detail.fulltext_word_count;
  if (detail.fulltext_html_zh != null) article.fulltext_html_zh = detail.fulltext_html_zh;
  if (detail.fulltext_translation_status != null) {
    article.fulltext_translation_status = detail.fulltext_translation_status;
  }
  if (detail.fulltext_translation_error != null) {
    article.fulltext_translation_error = detail.fulltext_translation_error;
  }
  if (detail.fulltext_translation_segments != null) {
    article.fulltext_translation_segments = detail.fulltext_translation_segments;
  }
  if (typeof detail.needs_translation === 'boolean') {
    article.needs_translation = detail.needs_translation;
  }
  if (detail.content && !article.content) article.content = detail.content;
  return article;
}

async function ensureArticleFulltextLoaded(article) {
  if (!article || !article.id) return article;
  const hasEn = !!String(article.fulltext_html || '').trim();
  const hasZhMeta =
    article.fulltext_translation_status != null ||
    !!String(article.fulltext_html_zh || '').trim();
  // 已有正文且已拉过翻译元数据则跳过；仅英文正文时仍补拉翻译字段
  if (hasEn && hasZhMeta) return article;
  // 仅在已标记 success 时拉大字段
  if (article.fulltext_status !== 'success' && !hasEn) return article;
  const headers = authHeaders();
  if (!headers) return article;
  try {
    const res = await fetch(
      `${API_BASE_URL}/feed-subscriptions/articles/${article.id}`,
      { headers },
    );
    if (!res.ok) return article;
    const data = await res.json().catch(() => ({}));
    applyArticleFulltextDetailFields(article, data.article || {});
  } catch (e) {
    console.warn('ensureArticleFulltextLoaded failed', e);
  }
  return article;
}

function readFulltextViewModePref() {
  try {
    const raw = localStorage.getItem(READER_FULLTEXT_VIEW_MODE_KEY);
    if (raw === 'zh' || raw === 'stacked' || raw === 'parallel') return raw;
  } catch {
    /* ignore */
  }
  return 'zh';
}

function saveFulltextViewModePref(mode) {
  try {
    localStorage.setItem(READER_FULLTEXT_VIEW_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}

function syncFulltextViewModeButtons() {
  document.querySelectorAll('[data-fulltext-view]').forEach((btn) => {
    const mode = btn.getAttribute('data-fulltext-view');
    const active = mode === fulltextViewMode;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('active', active);
  });
}

function setFulltextViewMode(mode) {
  const next = mode === 'stacked' || mode === 'parallel' ? mode : 'zh';
  fulltextViewMode = next;
  saveFulltextViewModePref(next);
  syncFulltextViewModeButtons();
  const article =
    activeArticleIndex >= 0 && currentArticles[activeArticleIndex]
      ? currentArticles[activeArticleIndex]
      : null;
  if (article) updateSidePanel(article, { skipTabResolve: true });
}

function articleNeedsTranslation(article) {
  if (!article) return false;
  if (typeof article.needs_translation === 'boolean') return article.needs_translation;
  const feed = resolveFeedById(getArticleFeedId(article));
  return !!(feed && feed.needsTranslation === true);
}

function setFulltextTranslateStatus(text, isError = false, progress = null) {
  const el = document.getElementById('article-reader-fulltext-translate-status');
  if (!el) return;
  const textEl = el.querySelector('.article-reader-fulltext-translate-status-text');
  const barEl = el.querySelector('.article-reader-fulltext-translate-mini-bar');
  const fillEl = el.querySelector('.article-reader-fulltext-translate-mini-bar-fill');
  if (textEl) textEl.textContent = text || '';
  else el.textContent = text || '';

  const done = Number(progress?.done);
  const total = Number(progress?.total);
  const percent = Number(progress?.percent);
  const hasProgress =
    Number.isFinite(total) && total > 0 && (Number.isFinite(done) || Number.isFinite(percent));
  const pct = hasProgress
    ? Math.max(
        0,
        Math.min(
          100,
          Number.isFinite(percent)
            ? percent
            : Math.round((Math.max(0, done) / total) * 100),
        ),
      )
    : 0;

  el.classList.toggle('is-error', !!isError && !!text);
  el.classList.toggle('is-busy', !!hasProgress && !isError);
  if (barEl) {
    barEl.classList.toggle('hidden', !hasProgress);
    if (fillEl) fillEl.style.width = hasProgress ? `${pct}%` : '0%';
  }
}

function syncFulltextTranslateChrome(article, progress = null) {
  const toolbar = document.getElementById('article-reader-fulltext-toolbar');
  const btn = document.getElementById('article-reader-fulltext-translate-btn');
  if (!toolbar || !btn) return;

  const hasFulltext = !!String(article?.fulltext_html || '').trim();
  toolbar.classList.toggle('hidden', !hasFulltext);
  if (!hasFulltext) {
    setFulltextTranslateStatus('');
    return;
  }

  syncFulltextViewModeButtons();
  const status = String(article.fulltext_translation_status || '');
  const translating = fulltextTranslateInFlight.has(String(article.id));
  btn.disabled = translating;
  if (status === 'success' && String(article.fulltext_html_zh || '').trim()) {
    btn.textContent = '重新翻译';
  } else {
    btn.textContent = '翻译正文';
  }

  if (translating || (progress && progress.status === 'running')) {
    const done = Number(progress?.done);
    const total = Number(progress?.total);
    if (Number.isFinite(done) && Number.isFinite(total) && total > 0) {
      setFulltextTranslateStatus(`翻译中 ${done}/${total}`, false, progress);
    } else {
      setFulltextTranslateStatus('翻译中…', false, progress);
    }
  } else if (status === 'pending') {
    setFulltextTranslateStatus('翻译排队中…');
  } else if (status === 'failed') {
    setFulltextTranslateStatus(article.fulltext_translation_error || '翻译失败', true);
  } else if (status === 'skipped') {
    setFulltextTranslateStatus(article.fulltext_translation_error || '已跳过翻译');
  } else if (status === 'success') {
    setFulltextTranslateStatus('已翻译');
  } else {
    setFulltextTranslateStatus('');
  }
}

function stopFulltextTranslateProgressPolling(articleId) {
  const key = String(articleId);
  const timer = fulltextTranslateProgressTimers.get(key);
  if (timer) {
    clearInterval(timer);
    fulltextTranslateProgressTimers.delete(key);
  }
}

function applyFulltextTranslateProgress(article, progress) {
  if (!article || !progress) return;
  const done = Number(progress.done) || 0;
  const total = Number(progress.total) || 0;
  const percent = Number(progress.percent);
  const pct =
    Number.isFinite(percent) && percent >= 0
      ? Math.min(100, percent)
      : total > 0
        ? Math.min(100, Math.round((done / total) * 100))
        : 0;

  if (progress.status === 'running' || progress.status === 'idle') {
    const label =
      total > 0 ? `正在翻译正文 ${done}/${total}` : '正在翻译正文…';
    showMsg(label, false, {
      busy: true,
      progress: { done, total, percent: pct },
      persist: true,
    });
    syncFulltextTranslateChrome(article, progress);
    return;
  }

  if (progress.status === 'success') {
    showMsg(total > 0 ? `正文翻译完成（${total} 段）` : '正文翻译完成', false, {
      complete: true,
      progress: { done: total || 1, total: total || 1, percent: 100 },
      autoHideMs: 3600,
    });
    syncFulltextTranslateChrome(article, progress);
    return;
  }

  if (progress.status === 'failed') {
    showMsg(progress.error || '正文翻译失败', true, {
      autoHideMs: 6000,
    });
    syncFulltextTranslateChrome(article, progress);
  }
}

function startFulltextTranslateProgressPolling(article) {
  if (!article?.id) return;
  const articleId = Number(article.id);
  const key = String(articleId);
  stopFulltextTranslateProgressPolling(key);

  const pollOnce = async () => {
    const headers = authHeaders();
    if (!headers) return null;
    try {
      const res = await fetch(
        `${API_BASE_URL}/feed-subscriptions/articles/${articleId}/fulltext/translate/progress`,
        { headers },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      // 主请求已结束后，忽略迟到的 running 进度，避免盖掉「翻译完成」提示
      if (!fulltextTranslateInFlight.has(key) && data.status === 'running') return data;
      applyFulltextTranslateProgress(article, data);
      return data;
    } catch {
      return null;
    }
  };

  void pollOnce();
  const timer = setInterval(() => {
    void pollOnce();
  }, 900);
  fulltextTranslateProgressTimers.set(key, timer);
}

function renderFulltextBodyHtml(article) {
  const enHtml = sanitizeArticleHtml(article.fulltext_html || '');
  const zhHtml = sanitizeArticleHtml(article.fulltext_html_zh || '');
  const hasZh = !!zhHtml.trim();
  const segments = Array.isArray(article.fulltext_translation_segments)
    ? article.fulltext_translation_segments
    : [];

  if (fulltextViewMode === 'zh') {
    if (hasZh) return { html: zhHtml, emptyHint: '' };
    return {
      html: enHtml,
      emptyHint: '<p class="article-reader-side-panel-empty-hint">尚未翻译正文，先显示英文原文。可点击「翻译正文」。</p>',
    };
  }

  if (fulltextViewMode === 'stacked') {
    if (!hasZh) {
      return {
        html: `<div class="article-reader-fulltext-section-label">原文</div>${enHtml}`,
        emptyHint:
          '<p class="article-reader-side-panel-empty-hint">尚未翻译；仅显示英文。可点击「翻译正文」。</p>',
      };
    }
    return {
      html:
        `<div class="article-reader-fulltext-section-label">原文</div>${enHtml}` +
        `<hr class="article-reader-fulltext-stacked-sep" />` +
        `<div class="article-reader-fulltext-section-label">中文</div>${zhHtml}`,
      emptyHint: '',
    };
  }

  // parallel
  if (segments.length) {
    const rows = segments
      .map((seg) => {
        const en = escapeHtml(String(seg?.en || '').trim());
        const zh = escapeHtml(String(seg?.zh || '').trim());
        if (!en && !zh) return '';
        return (
          `<div class="article-reader-fulltext-parallel-row">` +
          `<p class="article-reader-fulltext-parallel-en">${en}</p>` +
          `<p class="article-reader-fulltext-parallel-zh">${zh || '（无译文）'}</p>` +
          `</div>`
        );
      })
      .filter(Boolean)
      .join('');
    return { html: rows || enHtml, emptyHint: '' };
  }

  if (hasZh) {
    return {
      html:
        `<div class="article-reader-fulltext-section-label">原文</div>${enHtml}` +
        `<hr class="article-reader-fulltext-stacked-sep" />` +
        `<div class="article-reader-fulltext-section-label">中文</div>${zhHtml}`,
      emptyHint:
        '<p class="article-reader-side-panel-empty-hint">暂无段落对照数据，已回退为上下双语。</p>',
    };
  }

  return {
    html: enHtml,
    emptyHint:
      '<p class="article-reader-side-panel-empty-hint">尚未翻译，无法段落对照。可点击「翻译正文」。</p>',
  };
}

async function translateArticleFulltext(article, options = {}) {
  if (!article?.id) return null;
  const articleId = Number(article.id);
  if (!Number.isFinite(articleId)) return null;
  const key = String(articleId);
  if (fulltextTranslateInFlight.has(key)) return null;

  const headers = authHeaders();
  if (!headers) {
    showMsg('请先登录', true);
    return null;
  }

  fulltextTranslateInFlight.add(key);
  syncFulltextTranslateChrome(article);
  showMsg('正在翻译正文…', false, {
    busy: true,
    indeterminate: true,
    persist: true,
  });
  startFulltextTranslateProgressPolling(article);
  try {
    const res = await fetch(
      `${API_BASE_URL}/feed-subscriptions/articles/${articleId}/fulltext/translate`,
      {
        method: 'POST',
        headers: {
          Authorization: headers.Authorization,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          force: options.force === true,
          auto: options.auto === true,
        }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '正文翻译失败');

    article.fulltext_translation_status = data.translation_status || article.fulltext_translation_status;
    article.fulltext_html_zh = data.body_html_zh ?? article.fulltext_html_zh;
    article.fulltext_translation_segments =
      data.translation_segments ?? article.fulltext_translation_segments;
    article.fulltext_translation_error = data.error || null;

    const idx = currentArticles.findIndex((a) => String(a?.id) === key);
    if (idx >= 0) {
      currentArticles[idx].fulltext_translation_status = article.fulltext_translation_status;
      currentArticles[idx].fulltext_html_zh = article.fulltext_html_zh;
      currentArticles[idx].fulltext_translation_segments = article.fulltext_translation_segments;
      currentArticles[idx].fulltext_translation_error = article.fulltext_translation_error;
    }

    if (data.translation_status === 'success') {
      const totalSeg = Array.isArray(data.translation_segments)
        ? data.translation_segments.length
        : Number(data.progress?.total) || 0;
      showMsg(totalSeg > 0 ? `正文翻译完成（${totalSeg} 段）` : '正文翻译完成', false, {
        complete: true,
        progress:
          totalSeg > 0 ? { done: totalSeg, total: totalSeg, percent: 100 } : null,
        autoHideMs: 3600,
      });
    } else if (data.progress) {
      applyFulltextTranslateProgress(article, data.progress);
    } else if (data.translation_status === 'skipped') {
      showMsg(data.error || '已跳过翻译', false, { complete: true, autoHideMs: 4200 });
    } else if (data.translation_status === 'pending') {
      showMsg('正文正在翻译中…', false, { busy: true, indeterminate: true, persist: true });
    } else if (data.translation_status === 'failed') {
      showMsg(data.error || '正文翻译失败', true, { autoHideMs: 6000 });
    }

    if (
      activeArticleIndex >= 0 &&
      String(currentArticles[activeArticleIndex]?.id) === key
    ) {
      updateSidePanel(currentArticles[activeArticleIndex], { skipTabResolve: true });
    }
    return data;
  } catch (error) {
    const msg = error.message || '正文翻译失败';
    showMsg(msg, true, { autoHideMs: 7000 });
    setFulltextTranslateStatus(msg, true);
    return null;
  } finally {
    stopFulltextTranslateProgressPolling(key);
    fulltextTranslateInFlight.delete(key);
    syncFulltextTranslateChrome(article);
  }
}

function maybeAutoTranslateFulltext(article) {
  if (!article?.id) return;
  if (sidePanelTab !== 'body' || !sidePanelOpen) return;
  if (!String(article.fulltext_html || '').trim()) return;
  if (String(article.fulltext_html_zh || '').trim() && article.fulltext_translation_status === 'success') {
    return;
  }
  if (!articleNeedsTranslation(article)) return;
  const key = String(article.id);
  if (fulltextAutoTranslateTried.has(key) || fulltextTranslateInFlight.has(key)) return;
  fulltextAutoTranslateTried.add(key);
  void translateArticleFulltext(article, { auto: true, silent: true });
}

function buildFeedLangTag(feed) {
  if (!feed || feed.needsTranslation !== true) return '';
  return '<span class="article-reader-feed-lang-tag" title="英文源，已开启翻译">en</span>';
}

function stripHtmlTags(value) {
  const div = document.createElement('div');
  div.innerHTML = value == null ? '' : String(value);
  return (div.textContent || div.innerText || '').trim();
}

function sanitizeArticleHtml(value) {
  const template = document.createElement('template');
  template.innerHTML = value == null ? '' : String(value);

  template.content.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach((el) => {
    el.remove();
  });

  template.content.querySelectorAll('*').forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      const val = String(attr.value || '').trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        return;
      }
      if ((name === 'href' || name === 'src') && val.startsWith('javascript:')) {
        el.removeAttribute(attr.name);
      }
    });
  });
  return template.innerHTML;
}

function formatFriendlyAddedTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = Date.now();
  const diffMs = Math.max(0, now - date.getTime());
  const minuteMs = 60 * 1000;
  const hourMs = 60 * minuteMs;
  const dayMs = 24 * hourMs;
  const yearMs = 365 * dayMs;

  if (diffMs < hourMs) {
    const minutes = Math.max(1, Math.floor(diffMs / minuteMs));
    return `${minutes}分钟前`;
  }
  if (diffMs < dayMs) {
    const hours = Math.max(1, Math.floor(diffMs / hourMs));
    return `${hours}小时前`;
  }
  if (diffMs < yearMs) {
    const days = Math.max(1, Math.floor(diffMs / dayMs));
    return `${days}天前`;
  }
  return date.toLocaleDateString();
}

function formatShortAddedTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = Date.now();
  const diffMs = Math.max(0, now - date.getTime());
  const minuteMs = 60 * 1000;
  const hourMs = 60 * minuteMs;
  const dayMs = 24 * hourMs;
  const monthMs = 30 * dayMs;
  const yearMs = 365 * dayMs;

  if (diffMs < minuteMs) return '刚刚';
  if (diffMs < hourMs) return Math.floor(diffMs / minuteMs) + 's';
  if (diffMs < dayMs) return Math.floor(diffMs / hourMs) + 'h';
  if (diffMs < monthMs) return Math.floor(diffMs / dayMs) + 'd';
  if (diffMs < yearMs) return Math.floor(diffMs / monthMs) + 'm';
  return date.toLocaleDateString();
}

function showMsg(text, isError, options = {}) {
  const el = document.getElementById('article-reader-msg');
  if (!el) return;

  const textEl = el.querySelector('.article-reader-status-dock-text');
  const metaEl = el.querySelector('.article-reader-status-dock-meta');
  const iconEl = el.querySelector('.article-reader-status-dock-icon');
  const barEl = el.querySelector('.article-reader-status-dock-bar');
  const fillEl = el.querySelector('.article-reader-status-dock-bar-fill');

  if (readerStatusHideTimer) {
    clearTimeout(readerStatusHideTimer);
    readerStatusHideTimer = null;
  }

  const message = String(text || '').trim();
  if (!message) {
    el.classList.remove('is-visible', 'is-busy', 'ok', 'error');
    el.hidden = true;
    if (textEl) textEl.textContent = '';
    if (metaEl) {
      metaEl.textContent = '';
      metaEl.classList.add('hidden');
    }
    if (barEl) {
      barEl.classList.add('hidden');
      barEl.classList.remove('is-indeterminate');
    }
    if (fillEl) fillEl.style.width = '0%';
    return;
  }

  const busy = options.busy === true;
  const indeterminate = options.indeterminate === true;
  const complete = options.complete === true;
  const progress = options.progress || null;
  const done = Number(progress?.done);
  const total = Number(progress?.total);
  const percentRaw = Number(progress?.percent);
  const hasProgress =
    Number.isFinite(total) && total > 0 && (Number.isFinite(done) || Number.isFinite(percentRaw));
  const percent = hasProgress
    ? Math.max(
        0,
        Math.min(
          100,
          Number.isFinite(percentRaw)
            ? percentRaw
            : Math.round((Math.max(0, done) / total) * 100),
        ),
      )
    : 0;
  const inProgress = !complete && !isError && (!!busy || !!indeterminate || !!hasProgress);

  if (textEl) textEl.textContent = message;
  else el.textContent = message;

  if (metaEl) {
    if (complete && hasProgress) {
      metaEl.textContent = `全部完成 · ${total} 段`;
      metaEl.classList.remove('hidden');
    } else if (hasProgress && !complete) {
      metaEl.textContent = `${Math.max(0, done || 0)} / ${total} · ${percent}%`;
      metaEl.classList.remove('hidden');
    } else {
      metaEl.textContent = '';
      metaEl.classList.add('hidden');
    }
  }

  if (iconEl) {
    iconEl.textContent = isError ? '!' : complete || (!busy && !indeterminate && !inProgress) ? '✓' : '…';
  }

  if (barEl) {
    const showBar = inProgress || (complete && hasProgress);
    barEl.classList.toggle('hidden', !showBar);
    barEl.classList.toggle('is-indeterminate', !!indeterminate && !hasProgress && !complete);
    if (fillEl) {
      fillEl.style.width = hasProgress
        ? `${complete ? 100 : percent}%`
        : indeterminate
          ? '36%'
          : busy
            ? '18%'
            : '0%';
    }
    barEl.setAttribute('aria-valuenow', String(hasProgress ? (complete ? 100 : percent) : 0));
  }

  el.hidden = false;
  el.classList.add('is-visible');
  el.classList.toggle('error', !!isError);
  el.classList.toggle('ok', !isError && (complete || (!busy && !indeterminate && !inProgress)));
  el.classList.toggle('is-busy', inProgress);

  const autoHideMs =
    options.persist === true
      ? 0
      : Number.isFinite(Number(options.autoHideMs))
        ? Number(options.autoHideMs)
        : isError
          ? 6500
          : complete
            ? 3600
            : inProgress
              ? 0
              : 3200;
  if (autoHideMs > 0) {
    readerStatusHideTimer = setTimeout(() => {
      el.classList.remove('is-visible', 'is-busy', 'ok', 'error');
      el.hidden = true;
    }, autoHideMs);
  }
}

function updateCurrentFeedTitle(text) {
  const current = document.getElementById('article-reader-current-feed');
  if (!current) return;
  const label = text || '全部文章';
  const textEl = current.querySelector('.current-feed-text');
  if (textEl) textEl.textContent = label;
  else current.textContent = label;
  current.setAttribute('title', label);
}

function syncTitleFilterMenu() {
  syncToolbarScopeFilterButtons();
}

function getActiveToolbarScopeFilterKey() {
  const inQuickScope =
    activeFeedId === ALL_FEED_ID &&
    !activeGroupId &&
    activeScope !== 'liked' &&
    activeScope !== 'tag' &&
    activeScope !== 'category';
  if (!inQuickScope) return null;
  if (activeScope === 'today' && activeUnreadOnly) return 'today-unread';
  if (activeScope === 'today') return 'today';
  return 'all';
}

function syncToolbarScopeFilterButtons() {
  const key = getActiveToolbarScopeFilterKey() || 'all';
  const meta = {
    all: { tip: '范围：全部', icon: 'list-checks', label: '全部' },
    today: { tip: '范围：今天', icon: 'clock', label: '今天' },
    'today-unread': { tip: '范围：未读', icon: 'mail', label: '未读' },
  };
  const current = meta[key] || meta.all;

  document.querySelectorAll('#reader-scope-menu [data-title-filter]').forEach((btn) => {
    const active = btn.getAttribute('data-title-filter') === key;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  const trigger = document.getElementById('reader-scope-menu-btn');
  if (trigger) {
    trigger.setAttribute('data-tip', current.tip);
    trigger.setAttribute('aria-label', current.tip);
    trigger.classList.toggle('active', key !== 'all');
    let icon = trigger.querySelector('[data-scope-icon]');
    if (!icon) icon = trigger.querySelector('.toolbar-icon');
    if (icon) {
      const host = document.createElement('i');
      host.className = 'toolbar-icon';
      host.setAttribute('data-lucide', current.icon);
      host.setAttribute('data-scope-icon', '');
      icon.replaceWith(host);
      if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
    }
  }
}

async function applyScopeFilter(filter) {
  const nextFilter = filter || 'all';
  resetArticleListPage();
  activeScope = nextFilter === 'today' || nextFilter === 'today-unread' ? 'today' : 'all';
  activeTagId = null;
  activeCategoryId = null;
  activeUnreadOnly = nextFilter === 'today-unread';
  activeFeedId = ALL_FEED_ID;
  activeGroupId = null;
  activeFeedTitle = activeUnreadOnly ? '今日未读' : activeScope === 'today' ? '今天文章' : '全部文章';
  updateCurrentFeedTitle(activeFeedTitle);
  syncToolbarScopeFilterButtons();
  syncTagFilterChrome();
  saveSidebarSelection();
  syncQuickScopeButtons();
  renderMenu();
  await loadArticles();
}

function closeReaderScopeMenu() {
  const menu = document.getElementById('reader-scope-menu');
  const btn = document.getElementById('reader-scope-menu-btn');
  if (menu) menu.classList.add('hidden');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('is-open');
  }
}

function closeReaderStarsMenu() {
  const menu = document.getElementById('reader-stars-menu');
  const btn = document.getElementById('reader-stars-menu-btn');
  if (menu) menu.classList.add('hidden');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('is-open');
  }
}

function closeReaderToolbarMenusExcept(exceptId) {
  if (exceptId !== 'reader-scope-menu') closeReaderScopeMenu();
  if (exceptId !== 'reader-stars-menu') closeReaderStarsMenu();
  if (exceptId !== 'reader-sort-menu') closeReaderSortMenu();
  if (exceptId !== 'reader-ai-menu' && typeof closeReaderAiMenu === 'function') {
    try {
      closeReaderAiMenu();
    } catch {
      /* ignore */
    }
  }
  if (exceptId !== 'reader-layout-menu') {
    const layoutMenu = document.getElementById('reader-layout-menu');
    const layoutBtn = document.getElementById('reader-layout-btn');
    if (layoutMenu) layoutMenu.classList.add('hidden');
    if (layoutBtn) layoutBtn.setAttribute('aria-expanded', 'false');
  }
  if (exceptId !== 'reader-settings-menu') {
    const settingsMenu = document.getElementById('reader-settings-menu');
    const settingsBtn = document.getElementById('reader-settings-btn');
    if (settingsMenu) settingsMenu.classList.add('hidden');
    if (settingsBtn) settingsBtn.setAttribute('aria-expanded', 'false');
  }
}

function openReaderScopeMenu() {
  const menu = document.getElementById('reader-scope-menu');
  const btn = document.getElementById('reader-scope-menu-btn');
  if (!menu || !btn) return;
  closeReaderToolbarMenusExcept('reader-scope-menu');
  menu.classList.remove('hidden');
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('is-open');
  syncToolbarScopeFilterButtons();
  if (typeof positionReaderToolbarMenu === 'function') positionReaderToolbarMenu(menu, btn);
  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
}

function openReaderStarsMenu() {
  const menu = document.getElementById('reader-stars-menu');
  const btn = document.getElementById('reader-stars-menu-btn');
  if (!menu || !btn) return;
  closeReaderToolbarMenusExcept('reader-stars-menu');
  if (typeof hideToolbarTip === 'function') hideToolbarTip();
  menu.classList.remove('hidden');
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('is-open');
  syncImportanceFilterUi();
  if (typeof positionReaderToolbarMenu === 'function') positionReaderToolbarMenu(menu, btn);
}

function initToolbarScopeFilterButtons() {
  const btn = document.getElementById('reader-scope-menu-btn');
  const menu = document.getElementById('reader-scope-menu');
  if (!btn || !menu || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';

  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (menu.classList.contains('hidden')) openReaderScopeMenu();
    else closeReaderScopeMenu();
  });

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const item = target.closest('[data-title-filter]');
    if (!item || !menu.contains(item)) return;
    event.preventDefault();
    event.stopPropagation();
    const filter = item.getAttribute('data-title-filter') || 'all';
    closeReaderScopeMenu();
    await applyScopeFilter(filter);
  });

  document.addEventListener('click', (event) => {
    if (menu.classList.contains('hidden')) return;
    const t = event.target;
    if (t instanceof Node && (menu.contains(t) || btn.contains(t))) return;
    closeReaderScopeMenu();
  });

  syncToolbarScopeFilterButtons();
}

function getToolbarTipText(el) {
  if (!(el instanceof HTMLElement)) return '';
  // 仅 data-tip；勿回退 aria-label，否则菜单按钮无 tip 时仍会弹出遮挡层
  return String(el.getAttribute('data-tip') || '').trim();
}

function hideToolbarTip() {
  const tip = document.querySelector('.article-reader-toolbar-tip');
  if (!(tip instanceof HTMLElement)) return;
  tip.style.display = 'none';
  tip.textContent = '';
}

function initToolbarTooltips() {
  const scopeRoot = document.querySelector('.article-reader-content-head');
  if (!scopeRoot || scopeRoot.dataset.toolbarTipsBound === '1') return;
  scopeRoot.dataset.toolbarTipsBound = '1';

  const tip = document.createElement('div');
  tip.className = 'article-reader-toolbar-tip';
  tip.style.display = 'none';
  document.body.appendChild(tip);

  let activeEl = null;
  const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function positionTip(el, text) {
    tip.textContent = text;
    tip.style.display = 'block';
    tip.style.visibility = 'hidden';
    const rect = el.getBoundingClientRect();
    const pad = 6;
    tip.style.maxWidth = Math.min(280, window.innerWidth - 16) + 'px';
    tip.style.left = Math.max(pad, Math.min(rect.left + rect.width / 2 - tip.offsetWidth / 2, window.innerWidth - tip.offsetWidth - pad)) + 'px';
    tip.style.top = (rect.bottom + 6) + 'px';
    if (tip.offsetTop + tip.offsetHeight > window.innerHeight - pad) {
      tip.style.top = (rect.top - tip.offsetHeight - 6) + 'px';
    }
    tip.style.visibility = 'visible';
  }

  function hideTip() {
    activeEl = null;
    tip.style.display = 'none';
    tip.textContent = '';
  }

  scopeRoot.addEventListener('mouseover', (event) => {
    // 触屏/粗指针不展示 tip，避免点击后残留遮挡下拉菜单
    if (!canHover()) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const el = target.closest('[data-tip]');
    if (!el || !scopeRoot.contains(el)) return;
    if (el.getAttribute('aria-expanded') === 'true') return;
    const from = event.relatedTarget;
    if (from instanceof Node && el.contains(from)) return;
    const text = getToolbarTipText(el);
    if (!text) return;
    activeEl = el;
    positionTip(el, text);
  }, true);

  scopeRoot.addEventListener('mouseout', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const el = target.closest('[data-tip]');
    if (!el || !scopeRoot.contains(el)) return;
    const to = event.relatedTarget;
    if (to instanceof Node && el.contains(to)) return;
    if (activeEl === el) hideTip();
  }, true);

  scopeRoot.addEventListener('pointerdown', hideTip, true);
  window.addEventListener('scroll', hideTip, true);
  window.addEventListener('resize', hideTip);
}

function formatDateTimeForDisplay(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString();
}

function formatUnreadCountText(count) {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count > 1000) return '1000+';
  return String(count);
}

// 左侧快捷筛选（全部 / 今天 / 喜欢）计数数字统一样式：略小、略淡
const ARTICLE_READER_MENU_COUNT_STYLE =
  'margin-left:6px;font-size:0.78em;color:#a8b4c2;font-weight:500;letter-spacing:0.01em;';

function updateAllButtonLabel(totalCount) {
  const allBtn = document.getElementById('reader-all-btn');
  if (!allBtn) return;
  const countText = formatUnreadCountText(totalCount);
  const ariaLabel = `全部文章 ${countText}`;
  allBtn.innerHTML = `<span class="article-reader-filter-label"><span class="nav-icon"><i data-lucide="list-checks"></i></span><span>全部文章<span class="article-reader-menu-count-num" style="${ARTICLE_READER_MENU_COUNT_STYLE}">${escapeHtml(countText)}</span></span></span>`;
  allBtn.setAttribute('aria-label', ariaLabel);
  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
}

function updateScopeButtonCountLabel(type, count) {
  const btn = document.getElementById(type === 'today' ? 'reader-today-btn' : 'reader-liked-btn');
  if (!btn) return;
  const prefix = type === 'today' ? '今天' : '喜欢';
  const icon = type === 'today' ? 'clock' : 'star';
  const countText = formatUnreadCountText(count);
  const ariaLabel = `${prefix} ${countText}`;
  btn.innerHTML = `<span class="article-reader-filter-label"><span class="nav-icon"><i data-lucide="${icon}"></i></span><span>${escapeHtml(prefix)}<span class="article-reader-menu-count-num" style="${ARTICLE_READER_MENU_COUNT_STYLE}">${escapeHtml(countText)}</span></span></span>`;
  btn.setAttribute('aria-label', ariaLabel);
  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
}

async function refreshQuickScopeCounts() {
  const headers = authHeaders();
  if (!headers) return;
  try {
    const statsRes = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/stats`, { headers });
    const stats = await statsRes.json().catch(() => ({}));
    if (!statsRes.ok) return;
    const todayCount = Number(stats.today_count || 0);
    const likedCount = Number(stats.liked_count || 0);
    updateScopeButtonCountLabel('today', Number.isFinite(todayCount) ? todayCount : 0);
    updateScopeButtonCountLabel('liked', Number.isFinite(likedCount) ? likedCount : 0);
  } catch (error) {
    console.error('refreshQuickScopeCounts failed:', error);
  }
}

function syncQuickScopeButtons() {
  const allBtn = document.getElementById('reader-all-btn');
  const todayBtn = document.getElementById('reader-today-btn');
  const likedBtn = document.getElementById('reader-liked-btn');
  syncToolbarScopeFilterButtons();
  if (allBtn) {
    allBtn.classList.toggle('active', activeScope === 'all');
  }
  if (todayBtn) {
    todayBtn.classList.toggle('active', activeScope === 'today' && !activeUnreadOnly);
  }
  if (likedBtn) {
    likedBtn.classList.toggle('active', activeScope === 'liked');
  }
}

async function refreshUnreadCount() {
  const headers = authHeaders();
  if (!headers) return;
  try {
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles/stats`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    const totalCount = Number(data.total_count || 0);
    updateAllButtonLabel(Number.isFinite(totalCount) ? totalCount : 0);
    await refreshQuickScopeCounts();
  } catch (error) {
    console.error('refreshUnreadCount failed:', error);
  }
}

function ensureToolbarRefreshBtn() {
  const refreshBtn = document.getElementById('reader-refresh-icon-btn');
  if (!(refreshBtn instanceof HTMLButtonElement) || refreshBtn.dataset.bound === '1') return;
  refreshBtn.dataset.bound = '1';
  refreshBtn.addEventListener('click', async () => {
    await performReaderDataRefresh({ silent: false, playSound: false });
  });
}

function createDialogMask() {
  const mask = document.createElement('div');
  mask.style.position = 'fixed';
  mask.style.inset = '0';
  mask.style.background = 'rgba(15, 23, 42, 0.42)';
  mask.style.display = 'flex';
  mask.style.alignItems = 'center';
  mask.style.justifyContent = 'center';
  mask.style.zIndex = '10000';
  return mask;
}

function decodeHtmlEntities(value) {
  const textarea = document.createElement('textarea');
  textarea.innerHTML = String(value || '');
  return String(textarea.value || '');
}

function nodeLocalName(node) {
  if (!node || node.nodeType !== 1) return '';
  return String(node.localName || node.nodeName || '').toLowerCase();
}

function extractTitleFromXmlText(xmlText) {
  const text = String(xmlText || '').trim();
  if (!text) return '';
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(text, 'text/xml');
  if (xmlDoc.querySelector('parsererror')) return '';

  const roots = Array.from(xmlDoc.getElementsByTagName('*')).filter((el) => {
    const name = nodeLocalName(el);
    return name === 'channel' || name === 'feed';
  });

  for (const root of roots) {
    const titleChild = Array.from(root.children || []).find((child) => nodeLocalName(child) === 'title');
    const title = String(titleChild?.textContent || '').trim();
    if (title) return title;
  }

  const allTitles = Array.from(xmlDoc.getElementsByTagName('*')).filter((el) => nodeLocalName(el) === 'title');
  for (const titleNode of allTitles) {
    const title = String(titleNode.textContent || '').trim();
    if (title) return title;
  }
  return '';
}

function extractTitleByRegex(xmlLikeText) {
  const text = String(xmlLikeText || '');
  if (!text) return '';
  const patterns = [
    /<channel\b[\s\S]*?<title\b[^>]*>([\s\S]*?)<\/title>/i,
    /<feed\b[\s\S]*?<title\b[^>]*>([\s\S]*?)<\/title>/i,
    /<title\b[^>]*>([\s\S]*?)<\/title>/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match || !match[1]) continue;
    const title = String(match[1]).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').trim();
    if (title) return title;
  }
  return '';
}

function getFeedSiteRootUrl(feedUrl) {
  try {
    const parsed = new URL(feedUrl);
    return `${parsed.protocol}//${parsed.hostname}/`;
  } catch {
    return '';
  }
}

function extractFaviconSiteHostname(input) {
  if (window.FeedFavicon && typeof window.FeedFavicon.extractSiteHostname === 'function') {
    return window.FeedFavicon.extractSiteHostname(input);
  }
  const raw = String(input || '').trim();
  if (!raw) return '';
  try {
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return raw.replace(/^\/+/, '').split(/[/?#]/)[0].trim().toLowerCase();
  }
}

function buildDomesticFaviconUrl(provider, domainOrUrl) {
  if (window.FeedFavicon && typeof window.FeedFavicon.buildDomesticFaviconUrl === 'function') {
    return window.FeedFavicon.buildDomesticFaviconUrl(provider, domainOrUrl);
  }
  const host = extractFaviconSiteHostname(domainOrUrl);
  if (!host) return '';
  if (String(provider || '').trim().toLowerCase() === 'favicon.run') {
    return `https://favicon.run/favicon?domain=${encodeURIComponent(host)}&sz=256`;
  }
  return `https://a.favicon.im/${host}`;
}

function detectFaviconProviderFromUrl(faviconUrl) {
  if (window.FeedFavicon && typeof window.FeedFavicon.detectFaviconProviderFromUrl === 'function') {
    return window.FeedFavicon.detectFaviconProviderFromUrl(faviconUrl);
  }
  return 'favicon.im';
}

function extractDomainFromFaviconUrl(faviconUrl) {
  if (window.FeedFavicon && typeof window.FeedFavicon.extractDomainFromFaviconUrl === 'function') {
    return window.FeedFavicon.extractDomainFromFaviconUrl(faviconUrl);
  }
  return '';
}

/** 添加/修改 Feed 弹窗共用：主域名 + 国内 Favicon 服务下拉 */
function buildFaviconServiceFieldsHtml(prefix) {
  const domainId = `${prefix}-favicon-domain`;
  const providerId = `${prefix}-favicon-provider`;
  const faviconId = `${prefix}-favicon-input`;
  return `
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">网站主域名</label>
    <div style="display:flex;gap:8px;align-items:center;">
      <input id="${domainId}" type="text" placeholder="如 www.bbc.co.uk，也可粘贴完整网址" style="flex:1;min-width:0;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;">
      <select id="${providerId}" title="Favicon 服务" style="flex:0 0 138px;height:34px;padding:0 8px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;background:#fff;">
        <option value="favicon.im">favicon.im</option>
        <option value="favicon.run">favicon.run</option>
      </select>
    </div>
    <p style="margin:4px 0 0;font-size:12px;color:#7a8794;">填好域名后自动生成下方 Favicon 链接；完整网址会自动提取主域名</p>
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">Favicon 地址</label>
    <input id="${faviconId}" type="url" placeholder="根据域名与服务自动生成，也可手动修改" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;">
  `;
}

function bindFaviconServiceFields({ domainInput, providerSelect, faviconInput, seedUrl = '', existingFaviconUrl = '' } = {}) {
  if (
    !(domainInput instanceof HTMLInputElement) ||
    !(providerSelect instanceof HTMLSelectElement) ||
    !(faviconInput instanceof HTMLInputElement)
  ) {
    return { syncFromSeedUrl() {} };
  }

  let autoSyncedFavicon = '';

  function syncFaviconUrl({ force = false } = {}) {
    const host = extractFaviconSiteHostname(domainInput.value);
    if (!host) {
      if (force || !faviconInput.value.trim() || faviconInput.value.trim() === autoSyncedFavicon) {
        faviconInput.value = '';
        autoSyncedFavicon = '';
      }
      return '';
    }
    const nextUrl = buildDomesticFaviconUrl(providerSelect.value, host);
    const current = faviconInput.value.trim();
    if (force || !current || current === autoSyncedFavicon) {
      faviconInput.value = nextUrl;
      autoSyncedFavicon = nextUrl;
    }
    return nextUrl;
  }

  function normalizeDomainField() {
    const host = extractFaviconSiteHostname(domainInput.value);
    if (host) domainInput.value = host;
    return host;
  }

  function syncFromSeedUrl(url, { forceDomain = false, forceFavicon = false } = {}) {
    const host = extractFaviconSiteHostname(url);
    if (!host) return;
    if (forceDomain || !domainInput.value.trim()) {
      domainInput.value = host;
    }
    syncFaviconUrl({ force: forceFavicon || !faviconInput.value.trim() });
  }

  const fromFaviconDomain = extractDomainFromFaviconUrl(existingFaviconUrl);
  const fromSeedHost = extractFaviconSiteHostname(seedUrl);
  const initialDomain = fromFaviconDomain || fromSeedHost;
  if (initialDomain) domainInput.value = initialDomain;

  const detectedProvider = detectFaviconProviderFromUrl(existingFaviconUrl);
  providerSelect.value = detectedProvider;

  const existing = String(existingFaviconUrl || '').trim();
  if (existing) {
    faviconInput.value = existing;
    autoSyncedFavicon = existing;
  } else if (initialDomain) {
    syncFaviconUrl({ force: true });
  }

  domainInput.addEventListener('input', () => {
    syncFaviconUrl();
  });
  domainInput.addEventListener('blur', () => {
    normalizeDomainField();
    syncFaviconUrl({ force: true });
  });
  providerSelect.addEventListener('change', () => {
    syncFaviconUrl({ force: true });
  });

  return { syncFromSeedUrl, syncFaviconUrl, normalizeDomainField };
}

function findFaviconFromHtml(html, baseUrl) {
  if (window.FeedFavicon && typeof window.FeedFavicon.findFaviconFromHtml === 'function') {
    return window.FeedFavicon.findFaviconFromHtml(html, baseUrl);
  }
  return '';
}

function fetchSiteHtmlForFavicon(siteRootUrl, signal) {
  return fetch(`${API_BASE_URL}/page-renderer/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      url: siteRootUrl,
      waitForTimeout: 12000,
    }),
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'favicon 解析失败');
    return String(data.html || '');
  });
}

function extractFeedTitleFromRenderedHtml(html) {
  const rawHtml = String(html || '').trim();
  if (!rawHtml) return '';

  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(rawHtml, 'text/html');
  const candidates = [];

  // 结构1：Chromium XML Viewer 包裹的原始 XML。
  const xmlViewerNode = htmlDoc.querySelector('#webkit-xml-viewer-source-xml');
  if (xmlViewerNode) {
    candidates.push(String(xmlViewerNode.textContent || ''));
    candidates.push(String(xmlViewerNode.innerHTML || ''));
  }

  // 结构2：<pre> 内放置转义 XML 文本（如 &lt;rss&gt;...）。
  const preNode = htmlDoc.querySelector('pre');
  if (preNode) {
    candidates.push(String(preNode.textContent || ''));
    candidates.push(decodeHtmlEntities(String(preNode.innerHTML || '')));
  }

  candidates.push(rawHtml);

  for (const candidateRaw of candidates) {
    const candidate = String(candidateRaw || '').trim();
    if (!candidate) continue;
    const decodedCandidate = decodeHtmlEntities(candidate);
    const parsedTitle = extractTitleFromXmlText(decodedCandidate) || extractTitleByRegex(decodedCandidate);
    if (parsedTitle) return parsedTitle;
  }
  return '';
}

function openAddFeedTypeChooser() {
  const headers = authHeaders();
  if (!headers) {
    showMsg('请先登录后再添加订阅', true);
    return;
  }
  const mask = createDialogMask();
  const dialog = document.createElement('div');
  dialog.style.width = 'min(420px, calc(100vw - 32px))';
  dialog.style.background = '#fff';
  dialog.style.borderRadius = '10px';
  dialog.style.padding = '16px';
  dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
  dialog.innerHTML = `
    <h3 style="margin:0 0 8px;font-size:16px;color:#1f3344;">新增订阅</h3>
    <p style="margin:0 0 14px;font-size:13px;color:#5c6f82;">选择订阅源类型</p>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button type="button" data-type="rss" style="text-align:left;border:1px solid #d0d7de;background:#fff;border-radius:8px;padding:12px;cursor:pointer;">
        <div style="font-weight:600;color:#1f3344;">RSS / Atom</div>
        <div style="font-size:12px;color:#7a8794;margin-top:4px;">标准 Feed 地址</div>
      </button>
      <button type="button" data-type="visual" style="text-align:left;border:1px solid #d0d7de;background:#fff;border-radius:8px;padding:12px;cursor:pointer;">
        <div style="font-weight:600;color:#1f3344;">网页可视化解析</div>
        <div style="font-size:12px;color:#7a8794;margin-top:4px;">用 CSS 选择器从网页抽取列表</div>
      </button>
      <button type="button" data-type="json" style="text-align:left;border:1px solid #d0d7de;background:#fff;border-radius:8px;padding:12px;cursor:pointer;">
        <div style="font-weight:600;color:#1f3344;">JSON API</div>
        <div style="font-size:12px;color:#7a8794;margin-top:4px;">映射 JSON/JSONP 接口字段（如东方财富快讯）</div>
      </button>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:14px;">
      <button type="button" data-act="cancel" style="border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:6px;padding:6px 10px;cursor:pointer;">取消</button>
    </div>
  `;
  mask.appendChild(dialog);
  document.body.appendChild(mask);
  const close = () => {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
  };
  dialog.querySelector('[data-act="cancel"]')?.addEventListener('click', close);
  dialog.querySelector('[data-type="rss"]')?.addEventListener('click', () => {
    close();
    openAddFeedDialog();
  });
  dialog.querySelector('[data-type="visual"]')?.addEventListener('click', () => {
    close();
    window.location.href = 'visual-parser.html';
  });
  dialog.querySelector('[data-type="json"]')?.addEventListener('click', () => {
    close();
    window.location.href = 'json-feed-mapper.html';
  });
}

function openAddFeedDialog() {
  const headers = authHeaders();
  if (!headers) {
    showMsg('请先登录后再添加订阅', true);
    return;
  }

  const mask = createDialogMask();
  const dialog = document.createElement('div');
  dialog.style.width = 'min(560px, calc(100vw - 32px))';
  dialog.style.background = '#fff';
  dialog.style.borderRadius = '10px';
  dialog.style.padding = '16px';
  dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
  dialog.innerHTML = `
    <h3 style="margin:0 0 12px;font-size:16px;color:#1f3344;">新增 RSS / Atom 订阅</h3>
    <label style="display:block;margin:0 0 6px;color:#4c6072;font-size:13px;">Feed 地址</label>
    <input id="reader-feed-url-input" type="url" placeholder="https://example.com/rss.xml" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;">
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">Feed 标题</label>
    <input id="reader-feed-title-input" type="text" placeholder="自动解析后可手动修改" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;">
    ${buildFaviconServiceFieldsHtml('reader-feed')}
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">选择分组</label>
    <div style="display:flex;gap:8px;align-items:center;">
      <select id="reader-feed-group-select" style="flex:1;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;background:#fff;">
        <option value="">未分组</option>
      </select>
      <button type="button" data-act="add-group" style="min-width:34px;height:34px;border:1px solid #0969da;background:#fff;color:#0969da;border-radius:6px;cursor:pointer;" title="新增分组" aria-label="新增分组">+</button>
    </div>
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">是否经过代理</label>
    <div style="display:flex;flex-wrap:wrap;gap:12px 16px;align-items:center;">
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:#1f3344;cursor:pointer;">
        <input type="radio" name="reader-feed-use-proxy" value="0" checked> 不需要
      </label>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:#1f3344;cursor:pointer;">
        <input type="radio" name="reader-feed-use-proxy" value="1"> 需要通过代理（127.0.0.1:7890）
      </label>
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin:12px 0 0;font-size:13px;color:#1f3344;cursor:pointer;">
      <input type="checkbox" id="reader-feed-needs-translation" />
      英文源需要翻译（爬取后自动将标题和简介译为中文）
    </label>
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">更新间隔</label>
    <div style="position:relative;padding-top:24px;">
      <div style="position:absolute;left:0;top:0;font-size:12px;color:#0969da;font-weight:600;">VIP 专享（&lt;1800 秒）</div>
      <input id="reader-feed-interval" type="range" min="60" max="7200" step="60" value="1800" style="width:100%;accent-color:#1f6feb;">
      <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:12px;color:#7a8794;">
        <span>60 秒</span>
        <span id="reader-feed-interval-value" style="color:#1f3344;font-weight:600;">1800 秒</span>
        <span>7200 秒</span>
      </div>
      <div id="reader-feed-vip-track" style="position:absolute;left:0;top:29px;height:4px;background:#0b3b8a;border-radius:999px;pointer-events:none;"></div>
    </div>
    <p id="reader-feed-dialog-msg" style="margin:8px 0 0;min-height:18px;font-size:12px;color:#7a8794;"></p>
    <div id="reader-public-feed-panel" style="display:none;margin-top:12px;padding:12px;border:1px solid #e4eaf0;border-radius:10px;background:#f8fbfe;"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
      <button type="button" data-act="cancel" style="border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:6px;padding:6px 10px;cursor:pointer;">取消</button>
      <button type="button" data-act="confirm" style="border:1px solid #0969da;background:#0969da;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;">确认订阅</button>
    </div>
  `;
  mask.appendChild(dialog);
  document.body.appendChild(mask);

  const urlInput = dialog.querySelector('#reader-feed-url-input');
  const titleInput = dialog.querySelector('#reader-feed-title-input');
  const faviconDomainInput = dialog.querySelector('#reader-feed-favicon-domain');
  const faviconProviderSelect = dialog.querySelector('#reader-feed-favicon-provider');
  const faviconInput = dialog.querySelector('#reader-feed-favicon-input');
  const groupSelect = dialog.querySelector('#reader-feed-group-select');
  const addGroupBtn = dialog.querySelector('button[data-act="add-group"]');
  const intervalInput = dialog.querySelector('#reader-feed-interval');
  const intervalValueEl = dialog.querySelector('#reader-feed-interval-value');
  const vipTrackEl = dialog.querySelector('#reader-feed-vip-track');
  const msgEl = dialog.querySelector('#reader-feed-dialog-msg');
  const publicPanel = dialog.querySelector('#reader-public-feed-panel');
  const confirmBtn = dialog.querySelector('button[data-act="confirm"]');
  const cancelBtn = dialog.querySelector('button[data-act="cancel"]');
  if (
    !(urlInput instanceof HTMLInputElement) ||
    !(titleInput instanceof HTMLInputElement) ||
    !(faviconDomainInput instanceof HTMLInputElement) ||
    !(faviconProviderSelect instanceof HTMLSelectElement) ||
    !(faviconInput instanceof HTMLInputElement) ||
    !(groupSelect instanceof HTMLSelectElement) ||
    !(addGroupBtn instanceof HTMLButtonElement) ||
    !(intervalInput instanceof HTMLInputElement) ||
    !(intervalValueEl instanceof HTMLElement) ||
    !(vipTrackEl instanceof HTMLElement) ||
    !(msgEl instanceof HTMLElement) ||
    !(confirmBtn instanceof HTMLButtonElement) ||
    !(cancelBtn instanceof HTMLButtonElement)
  ) {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
    return;
  }

  const faviconFields = bindFaviconServiceFields({
    domainInput: faviconDomainInput,
    providerSelect: faviconProviderSelect,
    faviconInput,
  });

  function renderIntervalHint(rawValue) {
    const value = ensureValidIntervalValue(rawValue);
    intervalInput.value = String(value);
    intervalValueEl.textContent = `${value} 秒`;
    const vipPercent = getVipTrackPercent(Math.min(1800, value), Number(intervalInput.min), Number(intervalInput.max));
    vipTrackEl.style.width = `${vipPercent}%`;
  }

  renderIntervalHint(1800);

  let vipPromptLock = false;
  intervalInput.addEventListener('input', async () => {
    renderIntervalHint(intervalInput.value);
    const intervalValue = ensureValidIntervalValue(intervalInput.value);
    if (intervalValue >= 1800 || vipPromptLock) return;
    vipPromptLock = true;
    const shouldUpgrade = await createUpgradeMembershipConfirmDialog();
    intervalInput.value = '1800';
    renderIntervalHint(1800);
    if (shouldUpgrade) {
      window.location.href = 'membership.html';
    }
    vipPromptLock = false;
  });

  function closeDialog() {
    if (feedTitleAutoFillController) {
      feedTitleAutoFillController.abort();
      feedTitleAutoFillController = null;
    }
    if (feedTitleAutoFillTimer) {
      clearTimeout(feedTitleAutoFillTimer);
      feedTitleAutoFillTimer = null;
    }
    if (mask.parentNode) mask.parentNode.removeChild(mask);
  }

  async function autoFillTitleByFeedUrl(feedUrl) {
    if (feedTitleAutoFillController) {
      feedTitleAutoFillController.abort();
    }
    feedTitleAutoFillController = new AbortController();
    msgEl.textContent = '正在解析标题...';
    try {
      // 通过后端渲染接口代理拉取标题，规避浏览器跨域限制
      const res = await fetch(`${API_BASE_URL}/page-renderer/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: feedTitleAutoFillController.signal,
        body: JSON.stringify({
          url: feedUrl,
          waitForTimeout: 20000,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '自动解析失败');
      const html = String(data.html || '');
      let parsedTitle = extractFeedTitleFromRenderedHtml(html);
      if (!parsedTitle) {
        parsedTitle = String(data.title || '').trim();
      }
      if (parsedTitle && !titleInput.value.trim()) {
        titleInput.value = parsedTitle;
      } else if (parsedTitle && titleInput.value.trim()) {
        // 用户已填写时不强覆盖，减少误改
      } else if (!titleInput.value.trim()) {
        titleInput.value = feedUrl;
      }
      msgEl.textContent = parsedTitle ? '已自动解析标题，可继续修改' : '未解析到标题，请手动填写';
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      msgEl.textContent = '自动解析失败，请手动填写标题';
    } finally {
      feedTitleAutoFillController = null;
    }
  }

  function autoFillFaviconByFeedUrl(feedUrl) {
    if (!feedUrl) return;
    faviconFields.syncFromSeedUrl(feedUrl, {
      forceDomain: !faviconDomainInput.value.trim(),
      forceFavicon: !faviconInput.value.trim(),
    });
  }

  async function loadGroupsForSelect(selectedGroupId) {
    try {
      const res = await fetch(`${API_BASE_URL}/feed-subscriptions`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '加载分组失败');
      const groups = Array.isArray(data.groups) ? data.groups : [];
      groupSelect.innerHTML = '<option value="">未分组</option>';
      groups.forEach((group) => {
        const id = Number(group?.id);
        const name = String(group?.name || '').trim();
        if (!Number.isFinite(id) || !name) return;
        const option = document.createElement('option');
        option.value = String(id);
        option.textContent = name;
        groupSelect.appendChild(option);
      });
      if (selectedGroupId != null && selectedGroupId !== '') {
        groupSelect.value = String(selectedGroupId);
      }
    } catch (error) {
      console.error('loadGroupsForSelect failed:', error);
      msgEl.textContent = '分组加载失败，默认将订阅到未分组';
    }
  }

  async function createGroupAndSelect() {
    const nextName = window.prompt('请输入新分组名称', '');
    if (nextName == null) return;
    const cleanName = String(nextName).trim();
    if (!cleanName) {
      msgEl.textContent = '分组名称不能为空';
      return;
    }
    addGroupBtn.disabled = true;
    addGroupBtn.textContent = '...';
    try {
      const res = await fetch(`${API_BASE_URL}/feed-subscriptions/groups`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: cleanName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '创建分组失败');
      const newGroupId = data?.group?.id;
      await loadGroupsForSelect(newGroupId);
      msgEl.textContent = '分组已创建并选中';
    } catch (error) {
      msgEl.textContent = error.message || '创建分组失败';
    } finally {
      addGroupBtn.disabled = false;
      addGroupBtn.textContent = '+';
    }
  }

  addGroupBtn.addEventListener('click', createGroupAndSelect);
  loadGroupsForSelect();

  let lastCheckSourceMatch = 'none';
  let matchedPublicFeed = null;

  async function checkSourceForUrl(feedUrl) {
    if (!feedUrl || !(publicPanel instanceof HTMLElement)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/feeds/check-source`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: feedUrl, source_type: 'native' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return;
      lastCheckSourceMatch = data.match || 'none';
      matchedPublicFeed = data.public_feed || null;
      if (data.match === 'public' && data.public_feed) {
        const pf = data.public_feed;
        const faviconMarkup = window.FeedFavicon
          ? window.FeedFavicon.buildFeedFaviconMarkup(pf)
          : '';
        publicPanel.style.display = 'block';
        publicPanel.innerHTML = `
          <div style="display:flex;gap:12px;align-items:flex-start;">
            ${faviconMarkup}
            <div style="flex:1;min-width:0;">
              <div style="font-weight:600;color:#1e3a4c;">该源已在公开目录中</div>
              <div style="font-size:13px;color:#5c6f82;margin-top:4px;">${escapeHtml(pf.title)} · ${Number(pf.subscriber_count || 0)} 人订阅</div>
              <p style="font-size:12px;color:#7a8794;margin:8px 0 0;">无需重复爬取，可直接订阅公开源。</p>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:10px;">
            <button type="button" id="reader-public-feed-subscribe-btn" style="border:1px solid #0969da;background:#0969da;color:#fff;border-radius:6px;padding:6px 12px;cursor:pointer;">
              ${data.already_subscribed ? '已订阅 ✓' : '一键订阅'}
            </button>
          </div>
        `;
        confirmBtn.style.display = 'none';
        const subBtn = publicPanel.querySelector('#reader-public-feed-subscribe-btn');
        if (subBtn instanceof HTMLButtonElement) {
          subBtn.disabled = !!data.already_subscribed;
          subBtn.addEventListener('click', async () => {
            subBtn.disabled = true;
            try {
              const subRes = await fetch(`${API_BASE_URL}/public-subscriptions`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  public_feed_id: pf.id,
                  group_id: groupSelect.value ? Number(groupSelect.value) : null,
                  needs_translation: dialog.querySelector('#reader-feed-needs-translation')?.checked === true,
                }),
              });
              const subData = await subRes.json().catch(() => ({}));
              if (!subRes.ok) throw new Error(subData.error || '订阅失败');
              closeDialog();
              showMsg('已订阅公开源', false);
              await loadMenu();
              await loadArticles();
            } catch (error) {
              msgEl.textContent = error.message || '订阅失败';
              subBtn.disabled = false;
            }
          });
        }
        msgEl.textContent = '';
        return;
      }
      if (data.match === 'pending') {
        publicPanel.style.display = 'block';
        publicPanel.innerHTML = '<div style="color:#856404;font-size:13px;">同源申请审核中，通过后将进入公开目录。</div>';
        confirmBtn.style.display = 'none';
        return;
      }
      publicPanel.style.display = 'none';
      publicPanel.innerHTML = '';
      confirmBtn.style.display = '';
      lastCheckSourceMatch = 'none';
      matchedPublicFeed = null;
    } catch (error) {
      console.error('check-source failed', error);
    }
  }

  urlInput.addEventListener('keyup', () => {
    const feedUrl = urlInput.value.trim();
    if (feedTitleAutoFillTimer) {
      clearTimeout(feedTitleAutoFillTimer);
      feedTitleAutoFillTimer = null;
    }
    if (!feedUrl) {
      msgEl.textContent = '';
      if (publicPanel instanceof HTMLElement) {
        publicPanel.style.display = 'none';
        publicPanel.innerHTML = '';
      }
      confirmBtn.style.display = '';
      return;
    }
    autoFillFaviconByFeedUrl(feedUrl);
    feedTitleAutoFillTimer = setTimeout(() => {
      checkSourceForUrl(feedUrl).then(() => {
        if (lastCheckSourceMatch === 'none') {
          autoFillTitleByFeedUrl(feedUrl);
        }
      });
    }, 500);
  });

  cancelBtn.addEventListener('click', closeDialog);
  // 仅允许「取消 / 确认订阅」关闭，避免误点遮罩丢失已填内容

  confirmBtn.addEventListener('click', async () => {
    const feedUrl = urlInput.value.trim();
    const feedTitle = titleInput.value.trim();
    const faviconUrl = faviconInput.value.trim();
    const updateInterval = ensureValidIntervalValue(intervalInput.value);
    if (!feedUrl) {
      msgEl.textContent = '请先输入 Feed 地址';
      return;
    }
    if (!feedTitle) {
      msgEl.textContent = '请填写 Feed 标题';
      return;
    }
    if (lastCheckSourceMatch === 'public' || lastCheckSourceMatch === 'pending') {
      msgEl.textContent = lastCheckSourceMatch === 'pending' ? '同源审核中，暂不可创建私有源' : '请使用上方一键订阅公开源';
      return;
    }
    if (updateInterval < 1800) {
      msgEl.textContent = '小于 1800 秒的更新间隔为高级会员专享';
      return;
    }
    confirmBtn.disabled = true;
    confirmBtn.textContent = '提交中...';
    msgEl.textContent = '';
    try {
      const selectedGroupIdValue = String(groupSelect.value || '').trim();
      const selectedGroupId = selectedGroupIdValue ? Number(selectedGroupIdValue) : null;
      const useProxyInput = dialog.querySelector('input[name="reader-feed-use-proxy"]:checked');
      const useProxy = useProxyInput instanceof HTMLInputElement && useProxyInput.value === '1';
      const needsTranslationEl = dialog.querySelector('#reader-feed-needs-translation');
      const needsTranslation = needsTranslationEl instanceof HTMLInputElement && needsTranslationEl.checked;
      const res = await fetch(`${API_BASE_URL}/feed-subscriptions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          feedTitle,
          feedUrl,
          faviconUrl,
          groupId: Number.isFinite(selectedGroupId) ? selectedGroupId : null,
          sourceType: 'native',
          useProxy,
          needsTranslation,
          updateInterval,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 && data.check && data.check.match === 'public') {
          await checkSourceForUrl(feedUrl);
          throw new Error(data.error || '该源已在公开目录中');
        }
        throw new Error(data.error || '添加订阅失败');
      }
      closeDialog();
      showMsg('Feed 订阅添加成功', false);
      await loadMenu();
      await loadArticles();
      await refreshUnreadCount();
    } catch (error) {
      msgEl.textContent = error.message || '添加订阅失败';
      confirmBtn.disabled = false;
      confirmBtn.textContent = '确认订阅';
    }
  });
}

window.openAddFeedDialog = openAddFeedDialog;
window.openAddFeedTypeChooser = openAddFeedTypeChooser;

function ensureGroupContextMenu() {
  let menu = document.getElementById('article-reader-group-context-menu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'article-reader-group-context-menu';
  menu.className = 'article-reader-group-context-menu hidden';
  menu.innerHTML = `
    <button type="button" class="article-reader-group-context-item" data-action="rename">修改</button>
    <button type="button" class="article-reader-group-context-item danger" data-action="delete">删除</button>
  `;
  document.body.appendChild(menu);

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const action = target.getAttribute('data-action');
    if (!action || !contextMenuGroup) return;
    const selectedGroup = { ...contextMenuGroup };
    closeGroupContextMenu();
    if (action === 'rename') {
      await editGroup(selectedGroup);
    } else if (action === 'delete') {
      await deleteGroup(selectedGroup.id, selectedGroup.name);
    }
  });
  return menu;
}

function closeGroupContextMenu() {
  const menu = document.getElementById('article-reader-group-context-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  contextMenuGroup = null;
}

function openGroupContextMenu(clientX, clientY, groupId, groupName, groupIcon) {
  const menu = ensureGroupContextMenu();
  closeFeedContextMenu();
  contextMenuGroup = {
    id: groupId,
    name: groupName,
    icon: String(groupIcon || '').trim() || 'folder',
  };
  menu.classList.remove('hidden');
  const maxLeft = Math.max(8, window.innerWidth - menu.offsetWidth - 8);
  const maxTop = Math.max(8, window.innerHeight - menu.offsetHeight - 8);
  menu.style.left = `${Math.min(clientX, maxLeft)}px`;
  menu.style.top = `${Math.min(clientY, maxTop)}px`;
}

function feedContextMenuItemMarkup(action, label, icon, { danger = false, hidden = false } = {}) {
  const classes = ['article-reader-group-context-item'];
  if (danger) classes.push('danger');
  if (hidden) classes.push('hidden');
  return `<button type="button" class="${classes.join(' ')}" data-action="${action}"><span class="nav-icon"><i data-lucide="${icon}"></i></span><span data-menu-label>${label}</span></button>`;
}

function setContextMenuItemLabel(btn, text) {
  if (!(btn instanceof HTMLElement)) return;
  const label = btn.querySelector('[data-menu-label]');
  if (label) {
    label.textContent = text;
    return;
  }
  btn.textContent = text;
}

function ensureFeedContextMenu() {
  let menu = document.getElementById('article-reader-feed-context-menu');
  if (
    menu &&
    menu.querySelector('[data-action="move-up"] [data-lucide]') &&
    menu.querySelector('[data-action="pin-top"] [data-lucide]') &&
    menu.querySelector('[data-action="translate"] [data-lucide]') &&
    menu.querySelector('[data-action="toggle-original"] [data-lucide]')
  ) {
    return menu;
  }
  if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
  menu = document.createElement('div');
  menu.id = 'article-reader-feed-context-menu';
  menu.className = 'article-reader-group-context-menu hidden';
  menu.innerHTML = [
    feedContextMenuItemMarkup('pin-top', '置顶', 'pin'),
    feedContextMenuItemMarkup('move-up', '上移一位', 'arrow-up'),
    feedContextMenuItemMarkup('move-down', '下移一位', 'arrow-down'),
    feedContextMenuItemMarkup('info', '查看信息', 'info'),
    feedContextMenuItemMarkup('crawl', '开始爬取', 'radar'),
    feedContextMenuItemMarkup('translate', '执行翻译', 'languages', { hidden: true }),
    feedContextMenuItemMarkup('toggle-original', '显示原文', 'file-text', { hidden: true }),
    feedContextMenuItemMarkup('rename', '修改', 'pencil'),
    feedContextMenuItemMarkup('delete', '删除', 'trash-2', { danger: true }),
  ].join('');
  document.body.appendChild(menu);

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const actionBtn = target.closest('[data-action]');
    if (!(actionBtn instanceof HTMLElement) || !menu.contains(actionBtn)) return;
    const action = actionBtn.getAttribute('data-action');
    if (!action || !contextMenuFeed) return;
    const selectedFeed = { ...contextMenuFeed };
    closeFeedContextMenu();
    if (action === 'pin-top') {
      await pinFeedToTopInMenu(selectedFeed.id);
    } else if (action === 'move-up') {
      await moveFeedInMenu(selectedFeed.id, 'up');
    } else if (action === 'move-down') {
      await moveFeedInMenu(selectedFeed.id, 'down');
    } else if (action === 'info') {
      await showFeedInfoDialog(selectedFeed);
    } else if (action === 'crawl') {
      await triggerFeedCrawl(selectedFeed.id, selectedFeed.title);
    } else if (action === 'translate') {
      await triggerFeedTranslation(selectedFeed);
    } else if (action === 'toggle-original') {
      toggleFeedShowOriginal(selectedFeed);
    } else if (action === 'rename') {
      await editFeed(selectedFeed);
    } else if (action === 'delete') {
      await deleteFeed(selectedFeed);
    }
  });
  return menu;
}

function closeFeedContextMenu() {
  const menu = document.getElementById('article-reader-feed-context-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  contextMenuFeed = null;
}

async function triggerFeedCrawl(feedId, feedTitle) {
  const label = String(feedTitle || '').trim() || `Feed #${feedId}`;
  void CrawlLogDialog.runCrawl(feedId, {
    title: `爬取 · ${label}`,
    showMsg,
    onComplete: async () => {
      await loadMenu();
      // 爬取可能已入队异步翻译，开始轮询顶栏进度
      startTranslationQueuePolling(feedId);
    },
  });
}

function syncFeedContextMenuTranslationState(feedData) {
  const menu = document.getElementById('article-reader-feed-context-menu');
  if (!menu || !feedData) return;
  const translateBtn = menu.querySelector('[data-action="translate"]');
  const toggleBtn = menu.querySelector('[data-action="toggle-original"]');
  const showTranslationActions = feedData.needsTranslation === true;
  if (translateBtn instanceof HTMLButtonElement) {
    translateBtn.classList.toggle('hidden', !showTranslationActions);
    translateBtn.disabled = false;
    setContextMenuItemLabel(translateBtn, '执行翻译');
  }
  if (toggleBtn instanceof HTMLButtonElement) {
    toggleBtn.classList.toggle('hidden', !showTranslationActions);
    setContextMenuItemLabel(
      toggleBtn,
      isFeedShowingOriginal(feedData.id) ? '显示中文' : '显示原文'
    );
  }
}

let translationQueuePollTimer = null;
let translationQueuePollFeedId = null;
let translationQueueHideTimer = null;
let translationQueueLastStatus = '';
let translationQueueLastFeedId = null;

function formatTranslationQueueText(progress) {
  if (!progress) return '';
  if (progress.message) return String(progress.message);
  const status = String(progress.status || '');
  const processed = Number(progress.processed) || 0;
  const total = Number(progress.total) || 0;
  const feedTitle = String(progress.feed_title || '').trim();
  const prefix = feedTitle ? `「${feedTitle}」` : '';
  if (status === 'queued') {
    return total > 0 ? `${prefix}翻译排队中（约 ${total} 条）…` : `${prefix}翻译排队中…`;
  }
  if (status === 'running') {
    return total > 0
      ? `${prefix}翻译中 ${processed}/${total}（${Number(progress.percent) || 0}%）`
      : `${prefix}翻译中…`;
  }
  if (status === 'done') {
    const ok = Number(progress.translated_articles) || 0;
    const fail = Number(progress.failed_articles) || 0;
    return `${prefix}翻译完成：成功 ${ok} 篇${fail > 0 ? `，失败 ${fail} 篇` : ''}`;
  }
  if (status === 'failed') {
    return progress.error || `${prefix}翻译失败`;
  }
  if (status === 'cancelled') {
    return `${prefix}翻译已停止`;
  }
  return '';
}

function renderTranslationQueueStatus(progress) {
  const el = document.getElementById('reader-translation-queue-status');
  if (!el) return;
  const textEl = el.querySelector('.reader-translation-queue-text');
  const barEl = el.querySelector('.reader-translation-queue-bar');
  const fillEl = el.querySelector('.reader-translation-queue-bar-fill');
  const stopBtn = document.getElementById('reader-translation-queue-stop-btn');
  if (translationQueueHideTimer) {
    clearTimeout(translationQueueHideTimer);
    translationQueueHideTimer = null;
  }

  if (!progress || !progress.status || progress.status === 'idle') {
    el.classList.remove('is-visible', 'is-error', 'is-done', 'is-cancelled', 'can-stop');
    if (textEl) textEl.textContent = '';
    if (barEl) barEl.classList.add('hidden');
    if (fillEl) fillEl.style.width = '0%';
    if (stopBtn instanceof HTMLButtonElement) stopBtn.disabled = false;
    return;
  }

  const progressFeedId = Number(progress.feed_id);
  if (Number.isFinite(progressFeedId) && progressFeedId > 0) {
    translationQueueLastFeedId = progressFeedId;
  }

  const text = formatTranslationQueueText(progress);
  if (textEl) textEl.textContent = text;
  el.title = text;
  el.classList.add('is-visible');
  el.classList.toggle('is-error', progress.status === 'failed');
  el.classList.toggle('is-done', progress.status === 'done');
  el.classList.toggle('is-cancelled', progress.status === 'cancelled');
  const canStop = progress.status === 'queued' || progress.status === 'running';
  el.classList.toggle('can-stop', canStop);
  if (stopBtn instanceof HTMLButtonElement && !canStop) {
    stopBtn.disabled = false;
  }
  if (canStop && window.lucide && typeof window.lucide.createIcons === 'function' && stopBtn) {
    window.lucide.createIcons({ nodes: [stopBtn] });
  }

  const total = Number(progress.total) || 0;
  const percent = Math.max(0, Math.min(100, Number(progress.percent) || 0));
  const showBar =
    progress.status === 'queued' ||
    progress.status === 'running' ||
    (progress.status === 'done' && total > 0);
  if (barEl) {
    barEl.classList.toggle('hidden', !showBar);
    if (fillEl) {
      if (progress.status === 'queued' && percent <= 0) fillEl.style.width = '12%';
      else if (progress.status === 'done') fillEl.style.width = '100%';
      else fillEl.style.width = `${percent || (progress.status === 'running' ? 8 : 0)}%`;
    }
  }

  if (progress.status === 'done' || progress.status === 'failed' || progress.status === 'cancelled') {
    translationQueueHideTimer = setTimeout(() => {
      el.classList.remove('is-visible', 'is-error', 'is-done', 'is-cancelled', 'can-stop');
    }, progress.status === 'failed' ? 10000 : 6000);
  }
}

function stopTranslationQueuePolling() {
  if (translationQueuePollTimer) {
    clearInterval(translationQueuePollTimer);
    translationQueuePollTimer = null;
  }
}

async function fetchTranslationQueueProgress(feedId) {
  const headers = authHeaders();
  if (!headers) return null;
  const id = Number(feedId);
  const url =
    Number.isFinite(id) && id > 0
      ? `${API_BASE_URL}/feeds/${id}/translate/progress`
      : `${API_BASE_URL}/feeds/translation/progress`;
  try {
    const res = await fetch(url, { headers: { Authorization: headers.Authorization } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    return data.progress || null;
  } catch {
    return null;
  }
}

function startTranslationQueuePolling(feedId) {
  const id = Number(feedId);
  translationQueuePollFeedId = Number.isFinite(id) && id > 0 ? id : null;
  stopTranslationQueuePolling();

  const tick = async () => {
    const progress = await fetchTranslationQueueProgress(translationQueuePollFeedId);
    if (!progress) return;
    // 翻译排队状态只显示在顶部条，不再占用页面底部 status-dock
    renderTranslationQueueStatus(progress);

    const status = String(progress.status || '');
    if (status !== translationQueueLastStatus) {
      translationQueueLastStatus = status;
      if (status === 'done') {
        if (
          translationQueuePollFeedId &&
          String(activeFeedId || '') === String(translationQueuePollFeedId)
        ) {
          void loadArticles({ silent: true });
        }
      }
    }

    if (status === 'done' || status === 'failed' || status === 'cancelled') {
      stopTranslationQueuePolling();
    }
  };

  void tick();
  translationQueuePollTimer = setInterval(tick, 1500);
}

async function cancelTranslationQueueTask() {
  const headers = authHeaders();
  if (!headers) return;

  const stopBtn = document.getElementById('reader-translation-queue-stop-btn');
  const feedId =
    Number(translationQueuePollFeedId) ||
    Number(translationQueueLastFeedId) ||
    0;
  if (!Number.isFinite(feedId) || feedId <= 0) {
    renderTranslationQueueStatus({
      status: 'failed',
      error: '无法确定要停止的翻译任务',
      processed: 0,
      total: 0,
      percent: 0,
    });
    return;
  }

  if (stopBtn instanceof HTMLButtonElement) stopBtn.disabled = true;
  try {
    const res = await fetch(`${API_BASE_URL}/feeds/${feedId}/translate/cancel`, {
      method: 'POST',
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || '停止翻译失败');

    if (data.progress) {
      renderTranslationQueueStatus(data.progress);
    } else {
      renderTranslationQueueStatus({
        status: data.cancelled ? 'cancelled' : 'failed',
        feed_id: feedId,
        message: data.message || (data.cancelled ? '翻译已停止' : '当前没有可停止的翻译任务'),
        error: data.cancelled ? null : data.message || '当前没有可停止的翻译任务',
        processed: 0,
        total: 0,
        percent: 0,
      });
    }

    const status = String(data.progress?.status || (data.cancelled ? 'cancelled' : ''));
    if (status === 'queued' || status === 'running') {
      // worker 尚在退出，继续轮询至终态
      startTranslationQueuePolling(feedId);
    } else {
      stopTranslationQueuePolling();
    }
  } catch (error) {
    renderTranslationQueueStatus({
      status: 'failed',
      feed_id: feedId,
      error: error.message || '停止翻译失败',
      processed: 0,
      total: 0,
      percent: 0,
    });
  } finally {
    if (stopBtn instanceof HTMLButtonElement) stopBtn.disabled = false;
  }
}

function bindTranslationQueueStopButton() {
  const stopBtn = document.getElementById('reader-translation-queue-stop-btn');
  if (!(stopBtn instanceof HTMLButtonElement) || stopBtn.dataset.bound === '1') return;
  stopBtn.dataset.bound = '1';
  stopBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void cancelTranslationQueueTask();
  });
}

async function triggerFeedTranslation(feedData) {
  const headers = authHeaders();
  if (!headers) return;
  const feedId = Number(feedData?.id);
  if (!Number.isFinite(feedId)) return;

  const label = String(feedData.title || '').trim() || `Feed #${feedId}`;
  // 入队过程只更新顶部排队状态，不弹底部进度条
  renderTranslationQueueStatus({
    status: 'queued',
    feed_title: label,
    message: `正在将「${label}」加入翻译队列…`,
    processed: 0,
    total: 0,
    percent: 0,
  });
  try {
    const res = await fetch(`${API_BASE_URL}/feeds/${feedId}/translate`, {
      method: 'POST',
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || '翻译入队失败');
    if (data.progress) {
      renderTranslationQueueStatus(data.progress);
    } else {
      renderTranslationQueueStatus({
        status: 'queued',
        feed_title: label,
        message:
          data.message ||
          (data.queued === true
            ? '已加入翻译队列，待译有多少译多少'
            : '翻译任务已提交'),
        processed: 0,
        total: 0,
        percent: 0,
      });
    }
    startTranslationQueuePolling(feedId);
  } catch (error) {
    renderTranslationQueueStatus({
      status: 'failed',
      feed_title: label,
      error: error.message || '翻译入队失败',
      processed: 0,
      total: 0,
      percent: 0,
    });
  }
}

function toggleFeedShowOriginal(feedData) {
  const feedId = Number(feedData?.id);
  if (!Number.isFinite(feedId)) return;
  const nextShowOriginal = !isFeedShowingOriginal(feedId);
  setFeedShowingOriginal(feedId, nextShowOriginal);
  showMsg(nextShowOriginal ? '已切换为显示原文' : '已切换为显示中文', false);

  if (String(activeFeedId || '') === String(feedId)) {
    renderArticles(currentArticles, {
      preserveSelection: true,
      prevActiveArticleId: currentArticles[activeArticleIndex]?.id,
    });
    const activeArticle = currentArticles[activeArticleIndex];
    if (activeArticle) updateDetailPane(activeArticle);
  } else if (bulletinActive) {
    void refreshBulletinCards();
  }
}

function findFeedMenuContext(feedId) {
  const targetId = Number(feedId);
  if (!Number.isFinite(targetId)) return null;
  for (const group of menuState) {
    const feeds = sortFeedsInMenuOrder(group.feeds || []);
    const idx = feeds.findIndex((f) => Number(f?.id) === targetId);
    if (idx >= 0) return { group, feeds, idx };
  }
  return null;
}

function syncFeedContextMenuMoveState(feedId) {
  const menu = document.getElementById('article-reader-feed-context-menu');
  if (!menu) return;
  const pinBtn = menu.querySelector('[data-action="pin-top"]');
  const upBtn = menu.querySelector('[data-action="move-up"]');
  const downBtn = menu.querySelector('[data-action="move-down"]');
  const ctx = findFeedMenuContext(feedId);
  const atTop = !ctx || ctx.idx <= 0;
  const atBottom = !ctx || ctx.idx >= ctx.feeds.length - 1;
  if (pinBtn instanceof HTMLButtonElement) pinBtn.disabled = atTop;
  if (upBtn instanceof HTMLButtonElement) upBtn.disabled = atTop;
  if (downBtn instanceof HTMLButtonElement) downBtn.disabled = atBottom;
}

function resolveMenuFeedById(feedId) {
  const targetId = Number(feedId);
  if (!Number.isFinite(targetId)) return null;
  for (const group of menuState || []) {
    const feed = (group.feeds || []).find((item) => Number(item?.id) === targetId);
    if (feed) return feed;
  }
  return null;
}

function isPublicMenuFeed(feed) {
  if (!feed) return false;
  if (feed.source === 'public') return true;
  const id = Number(feed.id);
  return Number.isFinite(id) && id < 0;
}

function resolvePublicSubscriptionId(feed) {
  if (!feed) return null;
  const fromField = Number(feed.publicSubscriptionId);
  if (Number.isFinite(fromField) && fromField > 0) return fromField;
  const id = Number(feed.id);
  if (Number.isFinite(id) && id < 0) return -id;
  return null;
}

async function updateMenuFeedPlacementApi(feed, { groupId, sortOrder }, headers) {
  const payload = {};
  if (groupId !== undefined) {
    payload.group_id = groupId == null || groupId === '' || groupId === 'ungrouped' ? null : Number(groupId);
    if (payload.group_id != null && !Number.isFinite(payload.group_id)) {
      throw new Error('目标分组无效');
    }
  }
  if (sortOrder !== undefined) {
    payload.sort_order = Math.floor(Number(sortOrder));
  }

  if (isPublicMenuFeed(feed)) {
    const subId = resolvePublicSubscriptionId(feed);
    if (!Number.isFinite(subId)) throw new Error('公开订阅无效');
    const res = await fetch(`${API_BASE_URL}/public-subscriptions/${subId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '排序更新失败');
    return;
  }

  const feedId = Number(feed?.id ?? feed);
  if (!Number.isFinite(feedId) || feedId <= 0) throw new Error('Feed 无效');
  const res = await fetch(`${API_BASE_URL}/feeds/${feedId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '排序更新失败');
}

async function updateFeedSortOrderApi(feedId, sortOrder, headers) {
  const feed = resolveMenuFeedById(feedId) || { id: feedId };
  await updateMenuFeedPlacementApi(feed, { sortOrder }, headers);
}

async function persistGroupOrderApi(orderedGroupIds, headers) {
  const res = await fetch(`${API_BASE_URL}/feed-subscriptions/groups/reorder`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ordered_ids: orderedGroupIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '分组排序更新失败');
  return data.groups || [];
}

function normalizeGroupIdForMenu(groupId) {
  if (groupId == null || groupId === '' || groupId === 'ungrouped') return null;
  const n = Number(groupId);
  return Number.isFinite(n) ? n : null;
}

async function persistFeedsOrderForGroups(groupIds, headers) {
  const targetIds = new Set((groupIds || []).map((id) => String(id)));
  const updates = [];
  for (const group of menuState || []) {
    if (!targetIds.has(String(group.id))) continue;
    const nextGroupId = normalizeGroupIdForMenu(group.id);
    (group.feeds || []).forEach((feed, index) => {
      const nextOrder = index * 10;
      const prevGroupId = feed.groupId == null || feed.groupId === '' ? null : Number(feed.groupId);
      const groupChanged = (prevGroupId == null && nextGroupId != null) ||
        (prevGroupId != null && nextGroupId == null) ||
        (prevGroupId != null && nextGroupId != null && Number(prevGroupId) !== Number(nextGroupId));
      const orderChanged = Number(feed.sortOrder) !== nextOrder;
      feed.groupId = nextGroupId;
      feed.sortOrder = nextOrder;
      if (groupChanged || orderChanged) {
        updates.push({ feed, groupId: nextGroupId, sortOrder: nextOrder });
      }
    });
  }
  if (!updates.length) return;
  await Promise.all(
    updates.map((item) =>
      updateMenuFeedPlacementApi(item.feed, { groupId: item.groupId, sortOrder: item.sortOrder }, headers)
    )
  );
}

function groupNeedsSortOrderNormalize(feeds) {
  const list = Array.isArray(feeds) ? feeds : [];
  if (list.length < 2) return false;
  const orders = list.map((f) => Number(f?.sortOrder ?? f?.sort_order ?? 0));
  if (new Set(orders).size !== orders.length) return true;
  for (let i = 1; i < list.length; i += 1) {
    if (orders[i] === orders[i - 1]) return true;
  }
  return false;
}

async function pinFeedToTopInMenu(feedId) {
  const headers = authHeaders();
  if (!headers) return;

  const ctx = findFeedMenuContext(feedId);
  if (!ctx) {
    showMsg('未找到该 Feed', true);
    return;
  }

  let feeds = ctx.feeds.map((f) => ({ ...f }));
  let idx = feeds.findIndex((f) => Number(f.id) === Number(feedId));
  if (idx < 0) return;
  if (idx === 0) {
    showMsg('已在最上方', true);
    return;
  }

  try {
    if (groupNeedsSortOrderNormalize(feeds)) {
      feeds = feeds.map((f, i) => ({ ...f, sortOrder: i * 10 }));
      await Promise.all(feeds.map((f) => updateFeedSortOrderApi(f.id, f.sortOrder, headers)));
      idx = feeds.findIndex((f) => Number(f.id) === Number(feedId));
    }

    const [movedFeed] = feeds.splice(idx, 1);
    feeds.unshift(movedFeed);

    const updates = [];
    feeds.forEach((f, i) => {
      const newOrder = i * 10;
      if (Number(f.sortOrder) !== newOrder) {
        f.sortOrder = newOrder;
        updates.push({ id: f.id, sortOrder: newOrder });
      }
    });

    if (!updates.length) {
      feeds.forEach((f, i) => {
        updates.push({ id: f.id, sortOrder: i * 10 });
      });
    }

    await Promise.all(updates.map((item) => updateFeedSortOrderApi(item.id, item.sortOrder, headers)));
    showMsg('已置顶', false);
    await loadMenu();
  } catch (error) {
    showMsg(error.message || '置顶失败', true);
  }
}

async function moveFeedInMenu(feedId, direction) {
  const headers = authHeaders();
  if (!headers) return;

  const ctx = findFeedMenuContext(feedId);
  if (!ctx) {
    showMsg('未找到该 Feed', true);
    return;
  }

  let feeds = ctx.feeds.map((f) => ({ ...f }));
  let idx = feeds.findIndex((f) => Number(f.id) === Number(feedId));
  if (idx < 0) return;

  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0) {
    showMsg('已在最上方', true);
    return;
  }
  if (targetIdx >= feeds.length) {
    showMsg('已在最下方', true);
    return;
  }

  try {
    if (groupNeedsSortOrderNormalize(feeds)) {
      feeds = feeds.map((f, i) => ({ ...f, sortOrder: i * 10 }));
      await Promise.all(feeds.map((f) => updateFeedSortOrderApi(f.id, f.sortOrder, headers)));
      idx = feeds.findIndex((f) => Number(f.id) === Number(feedId));
    }

    [feeds[idx], feeds[targetIdx]] = [feeds[targetIdx], feeds[idx]];

    const updates = [];
    feeds.forEach((f, i) => {
      const newOrder = i * 10;
      if (Number(f.sortOrder) !== newOrder) {
        f.sortOrder = newOrder;
        updates.push({ id: f.id, sortOrder: newOrder });
      }
    });

    if (!updates.length) {
      updates.push(
        { id: feeds[targetIdx].id, sortOrder: targetIdx * 10 },
        { id: feeds[idx].id, sortOrder: idx * 10 },
      );
    }

    await Promise.all(updates.map((item) => updateFeedSortOrderApi(item.id, item.sortOrder, headers)));
    showMsg(direction === 'up' ? '已上移一位' : '已下移一位', false);
    await loadMenu();
  } catch (error) {
    showMsg(error.message || '调整排序失败', true);
  }
}

function openFeedContextMenu(clientX, clientY, feedData) {
  const menu = ensureFeedContextMenu();
  closeGroupContextMenu();
  contextMenuFeed = { ...feedData };
  syncFeedContextMenuMoveState(feedData.id);
  syncFeedContextMenuTranslationState(feedData);
  if (typeof window.refreshLucideIcons === 'function') {
    window.refreshLucideIcons();
  } else if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons({ nodes: [menu] });
  }
  menu.classList.remove('hidden');
  const maxLeft = Math.max(8, window.innerWidth - menu.offsetWidth - 8);
  const maxTop = Math.max(8, window.innerHeight - menu.offsetHeight - 8);
  menu.style.left = `${Math.min(clientX, maxLeft)}px`;
  menu.style.top = `${Math.min(clientY, maxTop)}px`;
}

async function fetchFeedArticleCount(feedId) {
  const headers = authHeaders();
  if (!headers || !Number.isFinite(Number(feedId))) return 0;
  try {
    const params = new URLSearchParams();
    params.set('feedId', String(feedId));
    params.set('limit', '1000');
    const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles?${params.toString()}`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return 0;
    const articles = Array.isArray(data.articles) ? data.articles : [];
    return articles.length;
  } catch (error) {
    console.error('fetchFeedArticleCount failed:', error);
    return 0;
  }
}

async function showFeedInfoDialog(feedData) {
  const articleCount = await fetchFeedArticleCount(feedData.id);
  const mask = createDialogMask();
  const dialog = document.createElement('div');
  dialog.style.width = 'min(580px, calc(100vw - 32px))';
  dialog.style.background = '#fff';
  dialog.style.borderRadius = '10px';
  dialog.style.padding = '16px';
  dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
  dialog.innerHTML = `
    <h3 style="margin:0 0 14px;font-size:16px;color:#1f3344;">Feed 信息</h3>
    <div style="display:grid;grid-template-columns:130px minmax(0,1fr);gap:8px 10px;font-size:13px;color:#314658;line-height:1.5;">
      <strong>名称</strong><span>${escapeHtml(feedData.title || '未命名 Feed')}</span>
      <strong>URL</strong><span style="word-break:break-all;">${escapeHtml(feedData.url || '—')}</span>
      <strong>分组</strong><span>${escapeHtml(feedData.groupName || '未分组')}</span>
      <strong>添加日期</strong><span>${escapeHtml(formatDateTimeForDisplay(feedData.createdAt))}</span>
      <strong>最近更新日期</strong><span>${escapeHtml(formatDateTimeForDisplay(feedData.updatedAt))}</span>
      <strong>文章数</strong><span>${escapeHtml(articleCount >= 1000 ? '1000+' : String(articleCount))}</span>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:16px;">
      <button type="button" data-act="close" style="border:1px solid #0969da;background:#0969da;color:#fff;border-radius:6px;padding:6px 12px;cursor:pointer;">关闭</button>
    </div>
  `;
  mask.appendChild(dialog);
  document.body.appendChild(mask);
  const closeBtn = dialog.querySelector('button[data-act="close"]');
  const closeDialog = () => {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
  };
  if (closeBtn) closeBtn.addEventListener('click', closeDialog);
  mask.addEventListener('click', (event) => {
    if (event.target === mask) closeDialog();
  });
}

function createUpgradeMembershipConfirmDialog() {
  return new Promise((resolve) => {
    const mask = createDialogMask();
    const dialog = document.createElement('div');
    dialog.style.width = 'min(430px, calc(100vw - 32px))';
    dialog.style.background = '#fff';
    dialog.style.borderRadius = '10px';
    dialog.style.padding = '16px';
    dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
    dialog.innerHTML = `
      <h3 style="margin:0 0 10px;font-size:16px;color:#1f3344;">高级会员功能</h3>
      <p style="margin:0 0 12px;color:#4c6072;line-height:1.6;">
        小于 1800 秒的更新间隔为高级会员专享功能。是否现在前往会员页面？
      </p>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" data-act="cancel" style="border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:6px;padding:6px 10px;cursor:pointer;">取消</button>
        <button type="button" data-act="confirm" style="border:1px solid #0969da;background:#0969da;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;">去开通会员</button>
      </div>
    `;
    mask.appendChild(dialog);
    document.body.appendChild(mask);

    function done(ok) {
      if (mask.parentNode) mask.parentNode.removeChild(mask);
      resolve(ok);
    }

    mask.addEventListener('click', (event) => {
      if (event.target === mask) done(false);
    });
    const cancelBtn = dialog.querySelector('button[data-act="cancel"]');
    const confirmBtn = dialog.querySelector('button[data-act="confirm"]');
    if (cancelBtn) cancelBtn.addEventListener('click', () => done(false));
    if (confirmBtn) confirmBtn.addEventListener('click', () => done(true));
  });
}

function ensureValidIntervalValue(value) {
  const next = Number(value);
  if (!Number.isFinite(next)) return 1800;
  return Math.min(604800, Math.max(60, Math.floor(next)));
}

function getVipTrackPercent(value, min, max) {
  if (!(max > min)) return 0;
  const safeValue = Math.min(max, Math.max(min, value));
  return ((safeValue - min) / (max - min)) * 100;
}

const SITE_COOKIES_STORAGE_KEY = 'feedgen_visual_parser_site_cookies';

function listSavedSiteCookies() {
  try {
    const raw = localStorage.getItem(SITE_COOKIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return [];
    return Object.entries(parsed)
      .map(([hostname, value]) => {
        if (typeof value === 'string' && value.trim()) {
          return { hostname, cookie: value.trim(), sourceUrl: '', savedAt: '' };
        }
        if (value && typeof value === 'object' && typeof value.cookie === 'string' && value.cookie.trim()) {
          return {
            hostname,
            cookie: value.cookie.trim(),
            sourceUrl: String(value.sourceUrl || '').trim(),
            savedAt: String(value.savedAt || '').trim(),
          };
        }
        return null;
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function formatSavedCookieOptionLabel(item) {
  const host = String(item?.hostname || '').trim() || '未知站点';
  const sourceUrl = String(item?.sourceUrl || '').trim();
  if (sourceUrl) {
    const shortUrl = sourceUrl.length > 64 ? `${sourceUrl.slice(0, 64)}…` : sourceUrl;
    return `${host} · ${shortUrl}`;
  }
  return `${host}（本地已保存 Cookie）`;
}

function hostnameFromUrl(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

async function editFeed(feedData) {
  const headers = authHeaders();
  if (!headers) return;

  const mask = createDialogMask();
  const dialog = document.createElement('div');
  dialog.style.width = 'min(600px, calc(100vw - 32px))';
  dialog.style.background = '#fff';
  dialog.style.borderRadius = '10px';
  dialog.style.padding = '16px';
  dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
  dialog.innerHTML = `
    <h3 style="margin:0 0 12px;font-size:16px;color:#1f3344;">修改 Feed</h3>
    <label style="display:block;margin:0 0 6px;color:#4c6072;font-size:13px;">Feed 名称</label>
    <input id="reader-feed-edit-name" type="text" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;">
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">Feed 地址</label>
    <div id="reader-feed-edit-url" style="width:100%;min-height:34px;padding:8px 10px;border:1px solid #e4eaf0;border-radius:6px;box-sizing:border-box;background:#f8fbfe;color:#1f3344;font-size:13px;line-height:1.4;word-break:break-all;"></div>
    ${buildFaviconServiceFieldsHtml('reader-feed-edit')}
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">登录 Cookie</label>
    <select id="reader-feed-edit-cookie" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;background:#fff;">
      <option value="">不修改当前 Cookie</option>
      <option value="__clear__">清除 Cookie</option>
    </select>
    <p id="reader-feed-edit-cookie-hint" style="margin:4px 0 0;font-size:12px;color:#7a8794;">可选择智能网页解析里已保存的站点 Cookie（带网址标识，避免选错）</p>
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">分组</label>
    <select id="reader-feed-edit-group" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;background:#fff;">
      <option value="">未分组</option>
    </select>
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">是否经过代理</label>
    <div style="display:flex;flex-wrap:wrap;gap:12px 16px;align-items:center;">
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:#1f3344;cursor:pointer;">
        <input type="radio" name="reader-feed-edit-use-proxy" value="0" checked> 不需要
      </label>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:#1f3344;cursor:pointer;">
        <input type="radio" name="reader-feed-edit-use-proxy" value="1"> 需要通过代理（127.0.0.1:7890）
      </label>
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin:12px 0 0;font-size:13px;color:#1f3344;cursor:pointer;">
      <input type="checkbox" id="reader-feed-edit-needs-translation" />
      英文源需要翻译（爬取后自动将标题和简介译为中文）
    </label>
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">更新间隔</label>
    <div style="position:relative;padding-top:24px;">
      <div id="reader-feed-edit-interval-hint" style="position:absolute;left:0;top:0;font-size:12px;color:#0969da;font-weight:600;">VIP 专享（&lt;1800 秒）</div>
      <input id="reader-feed-edit-interval" type="range" min="60" max="7200" step="60" value="1800" style="width:100%;accent-color:#1f6feb;">
      <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:12px;color:#7a8794;">
        <span>60 秒</span>
        <span id="reader-feed-edit-interval-value" style="color:#1f3344;font-weight:600;">1800 秒</span>
        <span>7200 秒</span>
      </div>
      <div id="reader-feed-edit-vip-track" style="position:absolute;left:0;top:29px;height:4px;background:#0b3b8a;border-radius:999px;pointer-events:none;"></div>
    </div>
    <p id="reader-feed-edit-msg" style="margin:10px 0 0;min-height:18px;font-size:12px;color:#7a8794;"></p>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
      <button type="button" data-act="cancel" style="border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:6px;padding:6px 10px;cursor:pointer;">取消</button>
      <button type="button" data-act="confirm" style="border:1px solid #0969da;background:#0969da;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;">保存修改</button>
    </div>
  `;
  mask.appendChild(dialog);
  document.body.appendChild(mask);

  const nameInput = dialog.querySelector('#reader-feed-edit-name');
  const urlEl = dialog.querySelector('#reader-feed-edit-url');
  const faviconDomainInput = dialog.querySelector('#reader-feed-edit-favicon-domain');
  const faviconProviderSelect = dialog.querySelector('#reader-feed-edit-favicon-provider');
  const faviconInput = dialog.querySelector('#reader-feed-edit-favicon-input');
  const cookieSelect = dialog.querySelector('#reader-feed-edit-cookie');
  const cookieHintEl = dialog.querySelector('#reader-feed-edit-cookie-hint');
  const groupSelect = dialog.querySelector('#reader-feed-edit-group');
  const intervalInput = dialog.querySelector('#reader-feed-edit-interval');
  const intervalValueEl = dialog.querySelector('#reader-feed-edit-interval-value');
  const vipTrackEl = dialog.querySelector('#reader-feed-edit-vip-track');
  const msgEl = dialog.querySelector('#reader-feed-edit-msg');
  const confirmBtn = dialog.querySelector('button[data-act="confirm"]');
  const cancelBtn = dialog.querySelector('button[data-act="cancel"]');
  if (
    !(nameInput instanceof HTMLInputElement) ||
    !(urlEl instanceof HTMLElement) ||
    !(faviconDomainInput instanceof HTMLInputElement) ||
    !(faviconProviderSelect instanceof HTMLSelectElement) ||
    !(faviconInput instanceof HTMLInputElement) ||
    !(cookieSelect instanceof HTMLSelectElement) ||
    !(cookieHintEl instanceof HTMLElement) ||
    !(groupSelect instanceof HTMLSelectElement) ||
    !(intervalInput instanceof HTMLInputElement) ||
    !(intervalValueEl instanceof HTMLElement) ||
    !(vipTrackEl instanceof HTMLElement) ||
    !(msgEl instanceof HTMLElement) ||
    !(confirmBtn instanceof HTMLButtonElement) ||
    !(cancelBtn instanceof HTMLButtonElement)
  ) {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
    return;
  }

  function closeDialog() {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
  }

  async function loadGroupsForSelect() {
    try {
      const res = await fetch(`${API_BASE_URL}/feed-subscriptions`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '加载分组失败');
      const groups = Array.isArray(data.groups) ? data.groups : [];
      groupSelect.innerHTML = '<option value="">未分组</option>';
      groups.forEach((group) => {
        const id = Number(group?.id);
        const name = String(group?.name || '').trim();
        if (!Number.isFinite(id) || !name) return;
        const option = document.createElement('option');
        option.value = String(id);
        option.textContent = name;
        groupSelect.appendChild(option);
      });
    } catch (error) {
      msgEl.textContent = error.message || '分组加载失败';
    }
  }

  const allowAnyInterval = isCurrentUserAdmin();
  const intervalHintEl = dialog.querySelector('#reader-feed-edit-interval-hint');
  if (intervalHintEl instanceof HTMLElement) {
    if (allowAnyInterval) {
      intervalHintEl.textContent = '管理员可任意设置更新间隔';
      intervalHintEl.style.color = '#1a7f37';
    } else {
      intervalHintEl.textContent = 'VIP 专享（<1800 秒）';
    }
  }

  function renderIntervalHint(rawValue) {
    const value = ensureValidIntervalValue(rawValue);
    intervalInput.value = String(value);
    intervalValueEl.textContent = `${value} 秒`;
    const vipPercent = getVipTrackPercent(Math.min(1800, value), Number(intervalInput.min), Number(intervalInput.max));
    vipTrackEl.style.width = `${vipPercent}%`;
    vipTrackEl.style.display = allowAnyInterval ? 'none' : '';
  }

  const initialName = String(feedData.title || '').trim();
  const initialFavicon = String(feedData.favicon_url || '').trim();
  const feedSiteUrl = String(feedData.url || '').trim();
  const feedHost = hostnameFromUrl(feedSiteUrl);
  const initialGroupId = feedData.groupId == null ? '' : String(feedData.groupId);
  const initialInterval = ensureValidIntervalValue(feedData.updateInterval || 1800);
  const initialUseProxy = feedData.useProxy === true;
  const initialNeedsTranslation = feedData.needsTranslation === true;
  const savedCookies = listSavedSiteCookies().sort((a, b) => {
    const score = (item) => {
      const host = String(item.hostname || '').toLowerCase();
      if (!feedHost) return 2;
      if (host === feedHost) return 0;
      if (host.endsWith('.' + feedHost) || feedHost.endsWith('.' + host)) return 1;
      return 2;
    };
    return score(a) - score(b);
  });

  nameInput.value = initialName;
  if (feedSiteUrl) {
    urlEl.innerHTML = `<a href="${escapeHtml(feedSiteUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0969da;text-decoration:none;word-break:break-all;">${escapeHtml(feedSiteUrl)}</a>`;
  } else {
    urlEl.textContent = '暂无地址';
  }
  bindFaviconServiceFields({
    domainInput: faviconDomainInput,
    providerSelect: faviconProviderSelect,
    faviconInput,
    seedUrl: feedSiteUrl,
    existingFaviconUrl: initialFavicon,
  });
  cookieSelect.innerHTML = '<option value="">不修改当前 Cookie</option><option value="__clear__">清除 Cookie</option>';
  savedCookies.forEach((item) => {
    const option = document.createElement('option');
    option.value = item.hostname;
    option.textContent = formatSavedCookieOptionLabel(item);
    cookieSelect.appendChild(option);
  });
  if (feedHost && savedCookies.some((item) => item.hostname === feedHost)) {
    cookieSelect.value = feedHost;
  }
  cookieHintEl.textContent = savedCookies.length
    ? `共 ${savedCookies.length} 条本地 Cookie；优先展示与当前 Feed 同域名的项`
    : '暂无本地 Cookie。请先在智能网页解析中登录并点「保存Cookie」';
  intervalInput.value = String(initialInterval);
  renderIntervalHint(initialInterval);
  await loadGroupsForSelect();
  if (initialGroupId) groupSelect.value = initialGroupId;
  dialog.querySelectorAll('input[name="reader-feed-edit-use-proxy"]').forEach((input) => {
    if (!(input instanceof HTMLInputElement)) return;
    input.checked = input.value === (initialUseProxy ? '1' : '0');
  });
  const needsTranslationEl = dialog.querySelector('#reader-feed-edit-needs-translation');
  if (needsTranslationEl instanceof HTMLInputElement) {
    needsTranslationEl.checked = initialNeedsTranslation;
  }

  let vipPromptLock = false;
  intervalInput.addEventListener('input', async () => {
    renderIntervalHint(intervalInput.value);
    if (allowAnyInterval) return;
    const intervalValue = ensureValidIntervalValue(intervalInput.value);
    if (intervalValue >= 1800 || vipPromptLock) return;
    vipPromptLock = true;
    const shouldUpgrade = await createUpgradeMembershipConfirmDialog();
    intervalInput.value = '1800';
    renderIntervalHint(1800);
    if (shouldUpgrade) {
      window.location.href = 'membership.html';
    }
    vipPromptLock = false;
  });

  cancelBtn.addEventListener('click', closeDialog);

  confirmBtn.addEventListener('click', async () => {
    const cleanName = String(nameInput.value || '').trim();
    const nextFavicon = String(faviconInput.value || '').trim();
    const selectedGroupValue = String(groupSelect.value || '').trim();
    const nextGroupId = selectedGroupValue ? Number(selectedGroupValue) : null;
    const nextInterval = ensureValidIntervalValue(intervalInput.value);
    const useProxyInput = dialog.querySelector('input[name="reader-feed-edit-use-proxy"]:checked');
    const nextUseProxy = useProxyInput instanceof HTMLInputElement && useProxyInput.value === '1';
    const needsTranslationInput = dialog.querySelector('#reader-feed-edit-needs-translation');
    const nextNeedsTranslation = needsTranslationInput instanceof HTMLInputElement && needsTranslationInput.checked;
    const cookieChoice = String(cookieSelect.value || '').trim();
    let nextAuthCookie = undefined;
    if (cookieChoice === '__clear__') {
      nextAuthCookie = null;
    } else if (cookieChoice) {
      const matched = savedCookies.find((item) => item.hostname === cookieChoice);
      if (!matched?.cookie) {
        msgEl.textContent = '所选 Cookie 不存在或已失效，请重新选择';
        return;
      }
      nextAuthCookie = matched.cookie;
    }
    if (!cleanName) {
      msgEl.textContent = 'Feed 名称不能为空';
      return;
    }
    if (!allowAnyInterval && nextInterval < 1800) {
      msgEl.textContent = '小于 1800 秒的更新间隔为高级会员专享';
      return;
    }
    confirmBtn.disabled = true;
    confirmBtn.textContent = '保存中...';
    msgEl.textContent = '';
    try {
      const payload = {
        name: cleanName,
        favicon_url: nextFavicon || null,
        group_id: Number.isFinite(nextGroupId) ? nextGroupId : null,
        update_interval: nextInterval,
        use_proxy: nextUseProxy,
        needs_translation: nextNeedsTranslation,
      };
      if (nextAuthCookie !== undefined) {
        payload.auth_cookie = nextAuthCookie;
      }
      const res = await fetch(`${API_BASE_URL}/feeds/${feedData.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Feed 修改失败');
      if (String(activeFeedId || '') === String(feedData.id)) {
        activeFeedTitle = cleanName;
        updateCurrentFeedTitle(cleanName);
      }
      closeDialog();
      showMsg('Feed 已修改', false);
      await loadMenu();
      await loadArticles();
      await refreshUnreadCount();
    } catch (error) {
      msgEl.textContent = error.message || 'Feed 修改失败';
      confirmBtn.disabled = false;
      confirmBtn.textContent = '保存修改';
    }
  });
}

async function renameFeed(feedData) {
  // 兼容历史调用，统一走新版“修改 Feed”弹窗。
  await editFeed(feedData);
  try {
    await loadMenu();
    await loadArticles();
  } catch (error) {
    console.error('renameFeed compatibility refresh failed:', error);
  }
}

async function deleteFeed(feedData) {
  const headers = authHeaders();
  if (!headers) return;
  const ok = window.confirm(`确定删除 Feed「${feedData.title || `#${feedData.id}`}」吗？此操作不可恢复。`);
  if (!ok) return;
  try {
    const res = await fetch(`${API_BASE_URL}/feeds/${feedData.id}`, {
      method: 'DELETE',
      headers: { Authorization: headers.Authorization },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Feed 删除失败');
    if (String(activeFeedId || '') === String(feedData.id)) {
      activeGroupId = null;
      activeFeedId = ALL_FEED_ID;
      activeFeedTitle = '全部文章';
      updateCurrentFeedTitle('全部文章');
    }
    showMsg('Feed 已删除', false);
    await loadMenu();
    await loadArticles();
    await refreshUnreadCount();
  } catch (error) {
    showMsg(error.message || 'Feed 删除失败', true);
  }
}

function askDeleteGroupMode(groupName) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.style.position = 'fixed';
    mask.style.inset = '0';
    mask.style.background = 'rgba(15, 23, 42, 0.45)';
    mask.style.display = 'flex';
    mask.style.alignItems = 'center';
    mask.style.justifyContent = 'center';
    mask.style.zIndex = '10000';

    const dialog = document.createElement('div');
    dialog.style.width = 'min(520px, calc(100vw - 32px))';
    dialog.style.background = '#fff';
    dialog.style.borderRadius = '10px';
    dialog.style.padding = '18px 16px 14px';
    dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
    dialog.innerHTML = `
      <h3 style="margin:0 0 10px;font-size:16px;color:#1f3344;">删除分组确认</h3>
      <p style="margin:0 0 14px;color:#4c6072;line-height:1.6;">
        请选择“${escapeHtml(groupName || '')}”的删除方式：
      </p>
      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
        <button type="button" data-delete-mode="cancel" style="border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:6px;padding:6px 10px;cursor:pointer;">取消</button>
        <button type="button" data-delete-mode="keep-feeds" style="border:1px solid #0969da;background:#fff;color:#0969da;border-radius:6px;padding:6px 10px;cursor:pointer;">仅删除分组名称，保留 feeds</button>
        <button type="button" data-delete-mode="delete-all" style="border:1px solid #cf222e;background:#cf222e;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;">删除分组和所有 feeds</button>
      </div>
    `;
    mask.appendChild(dialog);
    document.body.appendChild(mask);

    function done(mode) {
      if (mask.parentNode) {
        mask.parentNode.removeChild(mask);
      }
      resolve(mode);
    }

    mask.addEventListener('click', (event) => {
      if (event.target === mask) done('cancel');
    });

    dialog.querySelectorAll('button[data-delete-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        done(btn.getAttribute('data-delete-mode') || 'cancel');
      });
    });
  });
}

const GROUP_ICON_OPTIONS = [
  'folder',
  'folders',
  'star',
  'bookmark',
  'rss',
  'globe',
  'newspaper',
  'bell',
  'heart',
  'tag',
  'layers',
  'layout-grid',
  'book-open',
  'zap',
  'flame',
  'coffee',
  'code',
  'briefcase',
  'home',
  'inbox',
];

function groupLucideIconMarkup(iconName) {
  const name = String(iconName || 'folder').trim();
  return `<span class="nav-icon"><i data-lucide="${escapeHtml(name)}"></i></span>`;
}

async function editGroup(groupData) {
  const headers = authHeaders();
  if (!headers) return;
  const groupId = groupData?.id;
  if (!groupId) return;

  const initialName = String(groupData.name || '').trim();
  const initialIcon = String(groupData.icon || '').trim() || 'folder';
  let selectedIcon = GROUP_ICON_OPTIONS.includes(initialIcon) ? initialIcon : 'folder';

  const mask = createDialogMask();
  const dialog = document.createElement('div');
  dialog.style.width = 'min(420px, calc(100vw - 32px))';
  dialog.style.background = '#fff';
  dialog.style.borderRadius = '10px';
  dialog.style.padding = '16px';
  dialog.style.boxShadow = '0 18px 50px rgba(15, 23, 42, 0.28)';
  dialog.innerHTML = `
    <h3 style="margin:0 0 12px;font-size:16px;color:#1f3344;">修改分组</h3>
    <label style="display:block;margin:0 0 6px;color:#4c6072;font-size:13px;">组名</label>
    <input id="reader-group-edit-name" type="text" placeholder="请输入分组名称" maxlength="100" style="width:100%;height:34px;padding:0 10px;border:1px solid #d0d7de;border-radius:6px;box-sizing:border-box;">
    <label style="display:block;margin:12px 0 6px;color:#4c6072;font-size:13px;">图标</label>
    <div id="reader-group-icon-picker" class="header-group-icon-picker"></div>
    <p id="reader-group-edit-msg" style="margin:8px 0 0;min-height:18px;font-size:12px;color:#7a8794;"></p>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
      <button type="button" data-act="cancel" style="border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:6px;padding:6px 10px;cursor:pointer;">取消</button>
      <button type="button" data-act="confirm" style="border:1px solid #0969da;background:#0969da;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;">保存</button>
    </div>
  `;
  mask.appendChild(dialog);
  document.body.appendChild(mask);

  const nameInput = dialog.querySelector('#reader-group-edit-name');
  const pickerEl = dialog.querySelector('#reader-group-icon-picker');
  const msgEl = dialog.querySelector('#reader-group-edit-msg');
  const confirmBtn = dialog.querySelector('button[data-act="confirm"]');
  const cancelBtn = dialog.querySelector('button[data-act="cancel"]');
  if (
    !(nameInput instanceof HTMLInputElement) ||
    !(pickerEl instanceof HTMLElement) ||
    !(msgEl instanceof HTMLElement) ||
    !(confirmBtn instanceof HTMLButtonElement) ||
    !(cancelBtn instanceof HTMLButtonElement)
  ) {
    mask.remove();
    return;
  }

  function closeDialog() {
    mask.remove();
  }

  function renderIconPicker() {
    pickerEl.innerHTML = GROUP_ICON_OPTIONS.map((icon) => {
      const selected = icon === selectedIcon ? ' selected' : '';
      return `<button type="button" class="header-group-icon-option${selected}" data-icon="${escapeHtml(icon)}" title="${escapeHtml(icon)}" aria-label="${escapeHtml(icon)}">${groupLucideIconMarkup(icon)}</button>`;
    }).join('');
    if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
    pickerEl.querySelectorAll('.header-group-icon-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedIcon = btn.getAttribute('data-icon') || 'folder';
        renderIconPicker();
      });
    });
  }

  nameInput.value = initialName;
  renderIconPicker();
  cancelBtn.addEventListener('click', closeDialog);
  mask.addEventListener('click', (event) => {
    if (event.target === mask) closeDialog();
  });

  confirmBtn.addEventListener('click', async () => {
    const cleanName = nameInput.value.trim();
    if (!cleanName) {
      msgEl.textContent = '分组名称不能为空';
      return;
    }
    const nameUnchanged = cleanName === initialName;
    const iconUnchanged = selectedIcon === initialIcon;
    if (nameUnchanged && iconUnchanged) {
      closeDialog();
      return;
    }
    confirmBtn.disabled = true;
    confirmBtn.textContent = '保存中...';
    msgEl.textContent = '';
    try {
      const res = await fetch(`${API_BASE_URL}/feed-subscriptions/groups/${groupId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: cleanName, icon: selectedIcon }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '分组修改失败');
      closeDialog();
      showMsg('分组已修改', false);
      if (String(activeGroupId) === String(groupId)) {
        activeFeedTitle = cleanName;
        updateCurrentFeedTitle(`分组：${cleanName}`);
      }
      await loadMenu();
      await loadArticles();
    } catch (error) {
      msgEl.textContent = error.message || '分组修改失败';
      confirmBtn.disabled = false;
      confirmBtn.textContent = '保存';
    }
  });

  nameInput.focus();
  nameInput.select();
}

async function deleteGroup(groupId, groupName) {
  const headers = authHeaders();
  if (!headers) return;
  const deleteHeaders = { Authorization: headers.Authorization };
  const deleteMode = await askDeleteGroupMode(groupName);
  if (deleteMode === 'cancel') return;

  const activeGroup = menuState.find((item) => String(item.id) === String(groupId));
  const targetFeeds = Array.isArray(activeGroup?.feeds) ? activeGroup.feeds : [];

  try {
    if (deleteMode === 'delete-all') {
      for (const feed of targetFeeds) {
        const feedId = Number(feed?.id);
        if (!Number.isFinite(feedId)) continue;
        const feedRes = await fetch(`${API_BASE_URL}/feeds/${feedId}`, {
          method: 'DELETE',
          headers: deleteHeaders,
        });
        const feedData = await feedRes.json().catch(() => ({}));
        if (!feedRes.ok) {
          throw new Error(feedData.error || `删除 Feed #${feedId} 失败`);
        }
      }
    }

    const groupRes = await fetch(`${API_BASE_URL}/feed-subscriptions/groups/${groupId}`, {
      method: 'DELETE',
      headers: deleteHeaders,
    });
    const groupData = await groupRes.json().catch(() => ({}));
    if (!groupRes.ok) throw new Error(groupData.error || '分组删除失败');

    if (String(activeGroupId || '') === String(groupId)) {
      activeGroupId = null;
      activeFeedId = ALL_FEED_ID;
      activeFeedTitle = '全部文章';
      updateCurrentFeedTitle('全部文章');
    }
    if (deleteMode === 'delete-all') {
      showMsg('分组及其所有 feeds（含文章）已删除', false);
    } else {
      showMsg('分组已删除，原分组 feeds 已移到未分组', false);
    }
    await loadMenu();
    await loadArticles();
  } catch (error) {
    showMsg(error.message || '分组删除失败', true);
  }
}

function updateTopNavUserInfo() {
  const userInfoEl = document.getElementById('user-info');
  if (!userInfoEl) return;
  const token = localStorage.getItem('anonymousUserToken');
  const userId = localStorage.getItem('anonymousUserId');
  const username = (localStorage.getItem('anonymousUsername') || '').trim();

  if (!token || !userId) {
    userInfoEl.innerHTML = `
      <a href="register.html" id="register-link" class="user-nav-lucide" title="注册" aria-label="注册"><span class="nav-icon"><i data-lucide="user-plus"></i></span></a>
      <a href="login.html" id="login-link" class="user-nav-lucide" title="登录" aria-label="登录"><span class="nav-icon"><i data-lucide="user"></i></span></a>
    `;
    if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
    return;
  }

  const safeName = escapeHtml(username || '已登录用户');
  userInfoEl.innerHTML = `<span class="guest-nav-label">当前用户（<a href="profile.html" class="guest-username guest-username-link">${safeName}</a>）</span><a href="profile.html" class="user-nav-lucide" title="个人中心" aria-label="个人中心"><span class="nav-icon"><i data-lucide="user"></i></span></a><a href="#" id="logout-link" class="user-nav-lucide" title="注销" aria-label="注销"><span class="nav-icon"><i data-lucide="log-out"></i></span></a>`;
  const logoutLink = document.getElementById('logout-link');
  if (logoutLink) {
    logoutLink.addEventListener('click', (e) => {
      e.preventDefault();
      localStorage.removeItem('anonymousUserToken');
      localStorage.removeItem('anonymousUserId');
      localStorage.removeItem('anonymousUsername');
      localStorage.removeItem('anonymousIsAdmin');
      localStorage.removeItem('feedgen_auto_login');
      window.location.href = 'login.html';
    });
  }
  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
}

function compareFeedsBySortOrder(a, b) {
  const orderA = Number(a?.sortOrder ?? a?.sort_order ?? 0);
  const orderB = Number(b?.sortOrder ?? b?.sort_order ?? 0);
  const safeA = Number.isFinite(orderA) ? orderA : 0;
  const safeB = Number.isFinite(orderB) ? orderB : 0;
  if (safeA !== safeB) return safeA - safeB;
  const idA = Number(a?.id);
  const idB = Number(b?.id);
  if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) return idA - idB;
  return String(a?.title || '').localeCompare(String(b?.title || ''), 'zh-CN');
}

function sortFeedsInMenuOrder(feeds) {
  return [...(Array.isArray(feeds) ? feeds : [])].sort(compareFeedsBySortOrder);
}

function compareGroupsBySortOrder(a, b) {
  const orderA = Number(a?.sortOrder ?? a?.sort_order ?? 0);
  const orderB = Number(b?.sortOrder ?? b?.sort_order ?? 0);
  const safeA = Number.isFinite(orderA) ? orderA : 0;
  const safeB = Number.isFinite(orderB) ? orderB : 0;
  if (safeA !== safeB) return safeA - safeB;
  const idA = Number(a?.id);
  const idB = Number(b?.id);
  if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) return idA - idB;
  return String(a?.name || '').localeCompare(String(b?.name || ''), 'zh-CN');
}

function buildMenuState(groups, feeds, crawlByFeedId, publicSubscriptions) {
  const crawlMap = crawlByFeedId instanceof Map ? crawlByFeedId : new Map();
  const groupMap = new Map();
  (groups || []).forEach((g) => {
    groupMap.set(g.id, {
      id: g.id,
      name: g.name,
      icon: String(g.icon || '').trim() || null,
      sortOrder: Number.isFinite(Number(g.sort_order)) ? Number(g.sort_order) : 0,
      feeds: [],
      collapsed: false,
    });
  });

  const ungrouped = { id: 'ungrouped', name: '未分组', sortOrder: Number.MAX_SAFE_INTEGER, feeds: [], collapsed: false };
  (feeds || []).forEach((feed) => {
    if (!feed) return;
    const crawl = crawlMap.get(feed.id);
    const lastCrawlFinishedAt = crawl?.stats?.last_finished_at || null;
    const feedItem = {
      id: feed.id,
      title: feed.title || `Feed#${feed.id}`,
      articleCount: Number(feed.article_count ?? feed.articleCount ?? 0),
      url: feed.url || feed.feed_url || '',
      description: feed.description || '',
      updateInterval: feed.update_interval || 1800,
      favicon_url: feed.favicon_url || null,
      favicon_custom_text: feed.favicon_custom_text || null,
      favicon_custom_bg: feed.favicon_custom_bg || null,
      groupId: feed.group_id ?? null,
      sortOrder: Number.isFinite(Number(feed.sort_order)) ? Number(feed.sort_order) : 0,
      useProxy: feed.use_proxy === true,
      needsTranslation: feed.needs_translation === true,
      createdAt: feed.created_at || feed.createdAt || null,
      updatedAt: feed.updated_at || feed.updatedAt || feed.last_updated_at || null,
      lastStatus: crawl?.stats?.last_status || null,
      lastFailureReason: crawl?.stats?.last_failure_reason || null,
      lastFailureMessage: crawl?.stats?.last_failure_message || null,
      antiBotStatus: crawl?.anti_bot_status || 'normal',
      lastCrawlFinishedAt,
      lastFetchedAt: feed.last_fetched_at || lastCrawlFinishedAt || null,
      cooldownUntil: crawl?.strategy?.cooldown_until || null,
      lastNewArticlesCount:
        crawl?.stats?.last_new_articles_count == null
          ? null
          : Math.max(0, Number(crawl.stats.last_new_articles_count) || 0),
    };
    if (feed.group_id != null && groupMap.has(feed.group_id)) {
      groupMap.get(feed.group_id).feeds.push(feedItem);
    } else {
      ungrouped.feeds.push(feedItem);
    }
  });

  (publicSubscriptions || []).forEach((sub) => {
    if (!sub || !sub.public_feed) return;
    const pf = sub.public_feed;
    const feedItem = {
      id: -Number(sub.id),
      publicSubscriptionId: Number(sub.id),
      source: 'public',
      title: sub.custom_title || pf.title || `公开源#${pf.id}`,
      articleCount: Number(sub.article_count ?? 0),
      url: pf.url || '',
      description: pf.description || '',
      updateInterval: Number(pf.update_interval) || 1800,
      favicon_url: pf.favicon_url || null,
      groupId: sub.group_id ?? null,
      sortOrder: Number.isFinite(Number(sub.sort_order)) ? Number(sub.sort_order) : 0,
      useProxy: false,
      needsTranslation: sub.needs_translation === true,
      createdAt: sub.created_at || null,
      updatedAt: sub.updated_at || null,
      lastStatus: null,
      lastFailureReason: null,
      lastFailureMessage: null,
      antiBotStatus: 'normal',
      lastCrawlFinishedAt: pf.last_fetched_at || null,
      lastFetchedAt: pf.last_fetched_at || null,
      lastNewArticlesCount: null,
    };
    if (sub.group_id != null && groupMap.has(sub.group_id)) {
      groupMap.get(sub.group_id).feeds.push(feedItem);
    } else {
      ungrouped.feeds.push(feedItem);
    }
  });

  const result = Array.from(groupMap.values()).sort(compareGroupsBySortOrder);
  if (ungrouped.feeds.length) result.push(ungrouped);
  return result.map((g) => ({ ...g, feeds: sortFeedsInMenuOrder(g.feeds) }));
}

function formatCrawlElapsedShort(iso) {
  if (iso == null || iso === '') return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const diffMs = Math.max(0, Date.now() - then.getTime());
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}S`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}h`;
  const day = Math.floor(hour / 24);
  if (day < 30) return `${day}d`;
  const month = Math.floor(day / 30);
  if (month < 12) return `${month}mo`;
  const year = Math.floor(day / 365);
  return `${Math.max(1, year)}y`;
}

function buildFeedCrawlMetaTag(feed) {
  // 不再展示「上次爬取 X 前」；仅在有明确新增篇数时显示 +N
  const rawCount = feed?.lastNewArticlesCount;
  if (rawCount == null) return '';
  const count = Math.max(0, Number(rawCount) || 0);
  const countText = count > 0 ? `+${count}` : '0';
  const countClass = count === 0 ? 'is-zero-new' : 'has-new';
  const titleAttr = ` title="${escapeHtml(`上次新增 ${count} 篇`)}"`;
  return `<span class="article-reader-feed-crawl-meta"${titleAttr} data-new-count="${String(count)}"><span class="article-reader-feed-crawl-new ${countClass}">${escapeHtml(countText)}</span></span>`;
}

/** 取最近一次抓取锚点（成功或失败），与调度器 last_fetched_at 对齐，并兼容历史 finished_at */
function resolveFeedCrawlAnchorMs(feedOrAttrs) {
  const candidates = [];
  const pushIso = (iso) => {
    if (!iso) return;
    const t = new Date(iso).getTime();
    if (Number.isFinite(t)) candidates.push(t);
  };
  if (feedOrAttrs && typeof feedOrAttrs === 'object' && !('getAttribute' in feedOrAttrs)) {
    pushIso(feedOrAttrs.lastFetchedAt);
    pushIso(feedOrAttrs.lastCrawlFinishedAt);
  } else if (feedOrAttrs && typeof feedOrAttrs.getAttribute === 'function') {
    pushIso(feedOrAttrs.getAttribute('data-last-fetched-at'));
    pushIso(feedOrAttrs.getAttribute('data-last-finished-at'));
  }
  if (!candidates.length) return null;
  return Math.max(...candidates);
}

/**
 * 距下次爬取剩余毫秒（对齐后端 scheduleCrawlJobs）：
 * next = max(锚点 + update_interval, cooldown_until)
 */
function getFeedNextCrawlAtMs(feedOrAttrs) {
  const intervalSec = Math.max(
    60,
    Number(
      feedOrAttrs?.updateInterval ??
        (typeof feedOrAttrs?.getAttribute === 'function'
          ? feedOrAttrs.getAttribute('data-update-interval')
          : null),
    ) || 1800,
  );
  const anchorMs = resolveFeedCrawlAnchorMs(feedOrAttrs);
  let nextAt = anchorMs == null ? null : anchorMs + intervalSec * 1000;

  let cooldownIso = null;
  if (feedOrAttrs && typeof feedOrAttrs === 'object' && !('getAttribute' in feedOrAttrs)) {
    cooldownIso = feedOrAttrs.cooldownUntil || null;
  } else if (feedOrAttrs && typeof feedOrAttrs.getAttribute === 'function') {
    cooldownIso = feedOrAttrs.getAttribute('data-cooldown-until') || null;
  }
  if (cooldownIso) {
    const cd = new Date(cooldownIso).getTime();
    if (Number.isFinite(cd)) {
      nextAt = nextAt == null ? cd : Math.max(nextAt, cd);
    }
  }
  return nextAt;
}

function getFeedNextCrawlRemainingMs(feedOrAttrs) {
  const nextAt = getFeedNextCrawlAtMs(feedOrAttrs);
  if (nextAt == null) return 0;
  return nextAt - Date.now();
}

function formatNextCrawlCountdown(remainingMs) {
  const ms = Math.max(0, Number(remainingMs) || 0);
  const totalMin = Math.floor(ms / 60000);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function buildFeedNextCrawlCountdown(feed) {
  const remainingMs = getFeedNextCrawlRemainingMs(feed);
  const label = formatNextCrawlCountdown(remainingMs);
  const due = remainingMs <= 0;
  const intervalSec = Math.max(60, Number(feed?.updateInterval) || 1800);
  const lastIso = feed?.lastFetchedAt || feed?.lastCrawlFinishedAt || '';
  const finishedIso = feed?.lastCrawlFinishedAt || '';
  const cooldownIso = feed?.cooldownUntil || '';
  const tip = due
    ? '已到下次爬取时间'
    : cooldownIso && new Date(cooldownIso).getTime() > Date.now()
      ? `距下次爬取 ${label}（冷却至 ${new Date(cooldownIso).toLocaleString('zh-CN')}）`
      : `距下次爬取 ${label}（间隔 ${Math.round(intervalSec / 60)} 分钟）`;
  return `<span class="article-reader-feed-next-crawl${due ? ' is-due' : ''}" title="${escapeHtml(tip)}" data-last-fetched-at="${escapeHtml(String(lastIso))}" data-last-finished-at="${escapeHtml(String(finishedIso))}" data-update-interval="${escapeHtml(String(intervalSec))}" data-cooldown-until="${escapeHtml(String(cooldownIso))}"><span class="article-reader-feed-next-crawl-time">${escapeHtml(label)}</span></span>`;
}

function refreshFeedCrawlMetaLabels() {
  document.querySelectorAll('.article-reader-feed-next-crawl[data-update-interval]').forEach((el) => {
    const remainingMs = getFeedNextCrawlRemainingMs(el);
    const due = remainingMs <= 0;
    const label = formatNextCrawlCountdown(remainingMs);
    const timeEl = el.querySelector('.article-reader-feed-next-crawl-time');
    if (timeEl) timeEl.textContent = label;
    el.classList.toggle('is-due', due);
    const intervalSec = Math.max(60, Number(el.getAttribute('data-update-interval')) || 1800);
    const cooldownIso = el.getAttribute('data-cooldown-until') || '';
    el.title = due
      ? '已到下次爬取时间'
      : cooldownIso && new Date(cooldownIso).getTime() > Date.now()
        ? `距下次爬取 ${label}（冷却至 ${new Date(cooldownIso).toLocaleString('zh-CN')}）`
        : `距下次爬取 ${label}（间隔 ${Math.round(intervalSec / 60)} 分钟）`;
  });
}

function ensureFeedCrawlMetaRefresh() {
  if (window.__readerCrawlMetaRefreshBound) return;
  window.__readerCrawlMetaRefreshBound = true;
  setInterval(refreshFeedCrawlMetaLabels, 15000);
}

function buildFeedCrawlFailTag(feed) {
  const anti = feed?.antiBotStatus || 'normal';
  const status = feed?.lastStatus;
  const reason = feed?.lastFailureReason || '';
  const message = feed?.lastFailureMessage || '';
  const tipText = message || (reason && reason !== '—' ? reason : '');

  let show = false;
  let label = '';
  if (anti !== 'normal') {
    show = true;
    label = reason && reason !== '—' ? reason : anti;
  } else if (status === 'failed') {
    show = true;
    label = reason && reason !== '—' ? reason : '失败';
  }
  if (!show) return '';

  const titleAttr = tipText ? ` title="${escapeHtml(tipText)}"` : '';
  return `<span class="article-reader-feed-crawl-tag"${titleAttr}>${escapeHtml(label)}</span>`;
}

function ensureMenuDragBound() {
  const wrap = document.getElementById('article-reader-menu');
  if (!wrap || wrap.dataset.dragBound === '1') return;
  wrap.dataset.dragBound = '1';

  let dragKind = null; // 'group' | 'feed'
  let dragGroupEl = null;
  let dragFeedEl = null;
  let dragFeedId = null;
  let dragSourceGroupId = null;
  let placeholderEl = null;
  let dragRafId = null;
  let lastClientY = 0;
  let suppressClickUntil = 0;

  function clearPlaceholder() {
    if (placeholderEl && placeholderEl.parentNode) {
      placeholderEl.parentNode.removeChild(placeholderEl);
    }
    placeholderEl = null;
  }

  function createPlaceholder(kind) {
    const el = document.createElement('div');
    el.className =
      kind === 'group'
        ? 'article-reader-menu-drop-placeholder is-group'
        : 'article-reader-menu-drop-placeholder is-feed';
    el.setAttribute('data-menu-drop-placeholder', kind);
    return el;
  }

  function cleanupDragClasses() {
    wrap.querySelectorAll('.is-menu-dragging, .is-menu-drop-target').forEach((el) => {
      el.classList.remove('is-menu-dragging', 'is-menu-drop-target');
    });
  }

  function resetDragState() {
    if (dragRafId) {
      cancelAnimationFrame(dragRafId);
      dragRafId = null;
    }
    clearPlaceholder();
    cleanupDragClasses();
    dragKind = null;
    dragGroupEl = null;
    dragFeedEl = null;
    dragFeedId = null;
    dragSourceGroupId = null;
  }

  function getSortableGroupEls() {
    return Array.from(wrap.querySelectorAll('.article-reader-group[data-group-sortable="1"]'));
  }

  function placeGroupPlaceholder(targetGroupEl, before) {
    if (!placeholderEl || !targetGroupEl || !targetGroupEl.parentNode) return;
    if (before) {
      targetGroupEl.parentNode.insertBefore(placeholderEl, targetGroupEl);
    } else {
      targetGroupEl.parentNode.insertBefore(placeholderEl, targetGroupEl.nextSibling);
    }
  }

  function placeFeedPlaceholder(feedsContainer, targetFeedEl, before) {
    if (!placeholderEl || !feedsContainer) return;
    if (!targetFeedEl) {
      feedsContainer.appendChild(placeholderEl);
      return;
    }
    if (before) {
      feedsContainer.insertBefore(placeholderEl, targetFeedEl);
    } else {
      feedsContainer.insertBefore(placeholderEl, targetFeedEl.nextSibling);
    }
  }

  function findGroupDropTarget(clientY) {
    const groups = getSortableGroupEls().filter((el) => el !== dragGroupEl);
    if (!groups.length) return null;
    let closest = null;
    let closestDist = Infinity;
    groups.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      const dist = Math.abs(clientY - mid);
      if (dist < closestDist) {
        closestDist = dist;
        closest = { el, before: clientY < mid };
      }
    });
    return closest;
  }

  function findFeedDropTarget(clientX, clientY) {
    const groupEls = Array.from(wrap.querySelectorAll('.article-reader-group[data-group-id]'));
    let hostGroup = null;
    for (const groupEl of groupEls) {
      const rect = groupEl.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom && clientX >= rect.left && clientX <= rect.right) {
        hostGroup = groupEl;
        break;
      }
    }
    if (!hostGroup) {
      let closest = null;
      let closestDist = Infinity;
      groupEls.forEach((groupEl) => {
        const rect = groupEl.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        const dist = Math.abs(clientY - mid);
        if (dist < closestDist) {
          closestDist = dist;
          closest = groupEl;
        }
      });
      hostGroup = closest;
    }
    if (!hostGroup) return null;

    const groupId = hostGroup.getAttribute('data-group-id');
    const feedsContainer = hostGroup.querySelector('.article-reader-group-feeds');
    if (!feedsContainer) return null;

    // 折叠分组：放到末尾
    if (hostGroup.classList.contains('collapsed')) {
      return { groupId, feedsContainer, targetFeedEl: null, before: false, expand: true };
    }

    const feedButtons = Array.from(
      feedsContainer.querySelectorAll('.article-reader-feed-btn:not(.is-menu-dragging)')
    );
    if (!feedButtons.length) {
      return { groupId, feedsContainer, targetFeedEl: null, before: false, expand: false };
    }

    let closest = null;
    let closestDist = Infinity;
    feedButtons.forEach((btn) => {
      const rect = btn.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      const dist = Math.abs(clientY - mid);
      if (dist < closestDist) {
        closestDist = dist;
        closest = { el: btn, before: clientY < mid };
      }
    });
    return {
      groupId,
      feedsContainer,
      targetFeedEl: closest?.el || null,
      before: closest ? closest.before : false,
      expand: false,
    };
  }

  function extractFeedFromMenuState(feedId) {
    for (let i = 0; i < menuState.length; i += 1) {
      const group = menuState[i];
      const feeds = Array.isArray(group.feeds) ? group.feeds : [];
      const idx = feeds.findIndex((f) => String(f?.id) === String(feedId));
      if (idx >= 0) {
        const [feed] = feeds.splice(idx, 1);
        return { feed, fromGroupId: group.id };
      }
    }
    return null;
  }

  function ensureUngroupedGroup() {
    let ungrouped = menuState.find((g) => String(g.id) === 'ungrouped');
    if (ungrouped) return ungrouped;
    ungrouped = {
      id: 'ungrouped',
      name: '未分组',
      sortOrder: Number.MAX_SAFE_INTEGER,
      feeds: [],
      collapsed: false,
    };
    menuState.push(ungrouped);
    return ungrouped;
  }

  function removeEmptyUngrouped() {
    const idx = menuState.findIndex((g) => String(g.id) === 'ungrouped');
    if (idx < 0) return;
    if (!Array.isArray(menuState[idx].feeds) || menuState[idx].feeds.length === 0) {
      menuState.splice(idx, 1);
    }
  }

  async function commitGroupReorderFromDom() {
    const headers = authHeaders();
    if (!headers) return;

    const sortableEls = getSortableGroupEls();
    const orderedIds = sortableEls
      .map((el) => Number(el.getAttribute('data-group-id')))
      .filter((id) => Number.isFinite(id));
    if (!orderedIds.length) return;

    const ungrouped = menuState.find((g) => String(g.id) === 'ungrouped') || null;
    const groupById = new Map(
      menuState.filter((g) => String(g.id) !== 'ungrouped').map((g) => [String(g.id), g])
    );
    const nextGroups = orderedIds
      .map((id, index) => {
        const group = groupById.get(String(id));
        if (!group) return null;
        group.sortOrder = index * 10;
        return group;
      })
      .filter(Boolean);
    if (ungrouped) nextGroups.push(ungrouped);
    menuState = nextGroups;
    renderMenu();

    try {
      await persistGroupOrderApi(orderedIds, headers);
      showMsg('分组顺序已更新', false);
    } catch (error) {
      showMsg(error.message || '分组排序失败', true);
      await loadMenu();
    }
  }

  async function commitFeedDrop({ feedId, sourceGroupId, targetGroupId, insertIndex, expand }) {
    const headers = authHeaders();
    if (!headers) return;

    const extracted = extractFeedFromMenuState(feedId);
    if (!extracted?.feed) {
      await loadMenu();
      return;
    }

    let targetGroup = menuState.find((g) => String(g.id) === String(targetGroupId));
    if (!targetGroup && String(targetGroupId) === 'ungrouped') {
      targetGroup = ensureUngroupedGroup();
    }
    if (!targetGroup) {
      // 回滚：把 feed 放回原处
      const source = menuState.find((g) => String(g.id) === String(extracted.fromGroupId || sourceGroupId));
      if (source) source.feeds.push(extracted.feed);
      showMsg('目标分组不存在', true);
      renderMenu();
      return;
    }

    if (expand) targetGroup.collapsed = false;

    const feeds = Array.isArray(targetGroup.feeds) ? targetGroup.feeds : [];
    const safeIndex = Math.max(0, Math.min(insertIndex, feeds.length));
    const nextGroupId = normalizeGroupIdForMenu(targetGroup.id);
    extracted.feed.groupId = nextGroupId;
    feeds.splice(safeIndex, 0, extracted.feed);
    targetGroup.feeds = feeds;
    removeEmptyUngrouped();

    const affected = new Set([String(extracted.fromGroupId), String(targetGroup.id)]);
    renderMenu();

    try {
      await persistFeedsOrderForGroups(Array.from(affected), headers);
      const movedGroup = String(extracted.fromGroupId) !== String(targetGroup.id);
      showMsg(movedGroup ? '已移动到新分组' : 'Feed 顺序已更新', false);
    } catch (error) {
      showMsg(error.message || 'Feed 排序失败', true);
      await loadMenu();
    }
  }

  wrap.addEventListener('dragstart', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const feedBtn = target.closest('.article-reader-feed-btn[data-menu-drag="feed"]');
    if (feedBtn && wrap.contains(feedBtn)) {
      dragKind = 'feed';
      dragFeedEl = feedBtn;
      dragFeedId = feedBtn.getAttribute('data-feed-id');
      const groupEl = feedBtn.closest('.article-reader-group');
      dragSourceGroupId = groupEl ? groupEl.getAttribute('data-group-id') : null;
      feedBtn.classList.add('is-menu-dragging');
      placeholderEl = createPlaceholder('feed');
      if (feedBtn.parentNode) {
        feedBtn.parentNode.insertBefore(placeholderEl, feedBtn.nextSibling);
      }
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', `feed:${dragFeedId}`);
      }
      return;
    }

    const groupHandle = target.closest('[data-menu-drag="group"]');
    if (groupHandle && wrap.contains(groupHandle)) {
      const groupEl = groupHandle.closest('.article-reader-group');
      if (!groupEl || groupEl.getAttribute('data-group-sortable') !== '1') return;
      dragKind = 'group';
      dragGroupEl = groupEl;
      groupEl.classList.add('is-menu-dragging');
      placeholderEl = createPlaceholder('group');
      if (groupEl.parentNode) {
        groupEl.parentNode.insertBefore(placeholderEl, groupEl.nextSibling);
      }
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', `group:${groupEl.getAttribute('data-group-id') || ''}`);
      }
    }
  });

  wrap.addEventListener('dragover', (event) => {
    if (!dragKind) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    lastClientY = event.clientY;
    const clientX = event.clientX;

    if (dragRafId) return;
    dragRafId = requestAnimationFrame(() => {
      dragRafId = null;
      if (!dragKind || !placeholderEl) return;

      if (dragKind === 'group') {
        const target = findGroupDropTarget(lastClientY);
        if (target) placeGroupPlaceholder(target.el, target.before);
        return;
      }

      const target = findFeedDropTarget(clientX, lastClientY);
      if (!target) return;
      wrap.querySelectorAll('.is-menu-drop-target').forEach((el) => el.classList.remove('is-menu-drop-target'));
      const host = target.feedsContainer.closest('.article-reader-group');
      if (host) host.classList.add('is-menu-drop-target');
      placeFeedPlaceholder(target.feedsContainer, target.targetFeedEl, target.before);
    });
  });

  wrap.addEventListener('drop', async (event) => {
    if (!dragKind) return;
    event.preventDefault();
    suppressClickUntil = Date.now() + 400;

    if (dragKind === 'group') {
      if (placeholderEl && dragGroupEl && placeholderEl.parentNode) {
        placeholderEl.parentNode.insertBefore(dragGroupEl, placeholderEl);
      }
      resetDragState();
      await commitGroupReorderFromDom();
      return;
    }

    if (dragKind === 'feed') {
      const target = findFeedDropTarget(event.clientX, event.clientY);
      if (!target) {
        resetDragState();
        return;
      }

      // 根据 placeholder 在目标容器中的位置计算插入下标
      let insertIndex = 0;
      if (placeholderEl && placeholderEl.parentNode === target.feedsContainer) {
        const children = Array.from(target.feedsContainer.children);
        insertIndex = children
          .filter((el) => el === placeholderEl || el.classList?.contains('article-reader-feed-btn'))
          .indexOf(placeholderEl);
        if (insertIndex < 0) insertIndex = target.feedsContainer.querySelectorAll('.article-reader-feed-btn').length;
      } else if (target.targetFeedEl) {
        const buttons = Array.from(target.feedsContainer.querySelectorAll('.article-reader-feed-btn'));
        const idx = buttons.indexOf(target.targetFeedEl);
        insertIndex = target.before ? idx : idx + 1;
      } else {
        insertIndex = target.feedsContainer.querySelectorAll('.article-reader-feed-btn').length;
      }

      // 同一容器内拖到自身占位时，需排除被拖元素本身
      if (
        String(target.groupId) === String(dragSourceGroupId) &&
        dragFeedEl &&
        dragFeedEl.parentNode === target.feedsContainer
      ) {
        const buttons = Array.from(target.feedsContainer.querySelectorAll('.article-reader-feed-btn'));
        const fromIndex = buttons.indexOf(dragFeedEl);
        if (fromIndex >= 0 && insertIndex > fromIndex) insertIndex -= 1;
      }

      const payload = {
        feedId: dragFeedId,
        sourceGroupId: dragSourceGroupId,
        targetGroupId: target.groupId,
        insertIndex: Math.max(0, insertIndex),
        expand: !!target.expand,
      };
      resetDragState();
      await commitFeedDrop(payload);
    }
  });

  wrap.addEventListener('dragend', () => {
    if (!dragKind) return;
    suppressClickUntil = Date.now() + 400;
    resetDragState();
  });

  wrap.addEventListener(
    'click',
    (event) => {
      if (Date.now() > suppressClickUntil) return;
      const t = event.target;
      if (!(t instanceof HTMLElement)) return;
      if (t.closest('.article-reader-feed-btn') || t.closest('.article-reader-group-name')) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );
}

function renderMenu() {
  const wrap = document.getElementById('article-reader-menu');
  syncQuickScopeButtons();
  if (!menuState.length) {
    wrap.innerHTML = '<div class="article-reader-menu-empty">暂无分组和订阅</div>';
    return;
  }

  wrap.innerHTML = menuState
    .map((group, groupIdx) => {
      const groupActiveClass = String(activeGroupId || '') === String(group.id) ? ' active' : '';
      const groupArticleCount = (group.feeds || []).reduce((sum, feed) => {
        const count = Number(feed?.articleCount ?? 0);
        return sum + (Number.isFinite(count) ? Math.max(0, count) : 0);
      }, 0);
      const feedsHtml = group.feeds
        .map((feed) => {
          const activeClass = String(feed.id) === String(activeFeedId) && !activeGroupId ? ' active' : '';
          const articleCountText = Number.isFinite(Number(feed.articleCount)) ? String(Math.max(0, Number(feed.articleCount))) : '0';
          const feedSource = feed.source === 'public' ? 'public' : 'private';
          const publicSubId = feed.publicSubscriptionId != null ? String(feed.publicSubscriptionId) : '';
          return `<button type="button" class="article-reader-feed-btn${activeClass}" draggable="true" data-menu-drag="feed" data-feed-id="${feed.id}" data-feed-source="${feedSource}" data-public-subscription-id="${escapeHtml(publicSubId)}" data-feed-title="${escapeHtml(feed.title)}" data-feed-url="${escapeHtml(feed.url || '')}" data-feed-favicon-url="${escapeHtml(feed.favicon_url || '')}" data-feed-description="${escapeHtml(feed.description || '')}" data-feed-update-interval="${escapeHtml(String(feed.updateInterval || 1800))}" data-feed-sort-order="${escapeHtml(String(feed.sortOrder ?? 0))}" data-feed-use-proxy="${feed.useProxy ? '1' : '0'}" data-feed-needs-translation="${feed.needsTranslation ? '1' : '0'}" data-feed-group-id="${escapeHtml(feed.groupId == null ? '' : String(feed.groupId))}" data-feed-group-name="${escapeHtml(group.name || '')}" data-feed-created-at="${escapeHtml(feed.createdAt || '')}" data-feed-updated-at="${escapeHtml(feed.updatedAt || '')}">
            <span class="article-reader-feed-btn-inner">
              <span class="article-reader-drag-handle" title="拖动排序" aria-hidden="true"><i data-lucide="grip-vertical"></i></span>
              ${buildFeedFaviconMarkup(feed)}
              <span class="article-reader-feed-btn-text">
                <span class="article-reader-feed-btn-title">${escapeHtml(feed.title)}</span>
                ${feed.source === 'public' ? '<span class="article-reader-feed-crawl-tag" title="公开源订阅">公开</span>' : ''}
                ${buildFeedLangTag(feed)}
                ${buildFeedNextCrawlCountdown(feed)}
                ${buildFeedCrawlMetaTag(feed)}
                ${buildFeedCrawlFailTag(feed)}
              </span>
              <span class="article-reader-feed-article-count" style="margin-left:auto;flex:0 0 auto;color:#7a8794;font-size:12px;">${escapeHtml(articleCountText)}</span>
            </span>
          </button>`;
        })
        .join('');
      const groupClass = group.collapsed ? ' collapsed' : '';
      const chevronIcon = group.collapsed ? 'chevron-right' : 'chevron-down';
      const canDragGroup = group.id !== 'ungrouped';
      return `
        <div class="article-reader-group${groupClass}" data-group-index="${groupIdx}" data-group-id="${escapeHtml(group.id)}" data-group-sortable="${canDragGroup ? '1' : '0'}">
          <div class="article-reader-group-toggle">
            ${
              canDragGroup
                ? '<span class="article-reader-drag-handle article-reader-group-drag-handle" draggable="true" data-menu-drag="group" title="拖动分组排序" aria-hidden="true"><i data-lucide="grip-vertical"></i></span>'
                : ''
            }
            <button type="button" class="article-reader-group-chevron-btn" data-group-index="${groupIdx}" aria-label="${group.collapsed ? '展开分组' : '折叠分组'}" title="${group.collapsed ? '展开分组' : '折叠分组'}">
              <span class="nav-icon"><i data-lucide="${chevronIcon}"></i></span>
            </button>
            <button type="button" class="article-reader-group-name${groupActiveClass}" data-group-id="${escapeHtml(group.id)}" data-group-name="${escapeHtml(group.name)}" style="display:flex;align-items:center;gap:6px;min-width:0;">
              ${
                group.id !== 'ungrouped' && group.icon
                  ? `<span class="nav-icon" style="flex:0 0 auto;"><i data-lucide="${escapeHtml(group.icon)}"></i></span>`
                  : group.id !== 'ungrouped'
                    ? `<span class="nav-icon" style="flex:0 0 auto;"><i data-lucide="folder"></i></span>`
                    : ''
              }
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(group.name)}</span>
              <span class="article-reader-group-article-count" style="flex:0 0 auto;color:#7a8794;font-size:12px;">${escapeHtml(String(groupArticleCount))}</span>
            </button>
          </div>
          <div class="article-reader-group-feeds" data-group-id="${escapeHtml(group.id)}" data-menu-drop="feeds">${feedsHtml}</div>
        </div>
      `;
    })
    .join('');

  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
  ensureMenuDragBound();

  wrap.querySelectorAll('.article-reader-group-chevron-btn').forEach((el) => {
    el.addEventListener('click', (event) => {
      event.stopPropagation();
      const idx = parseInt(el.getAttribute('data-group-index'), 10);
      if (!Number.isFinite(idx) || !menuState[idx]) return;
      menuState[idx].collapsed = !menuState[idx].collapsed;
      saveGroupCollapsedState();
      renderMenu();
    });
  });

  wrap.querySelectorAll('.article-reader-group-name').forEach((el) => {
    el.addEventListener('click', () => {
      const groupId = el.getAttribute('data-group-id');
      const groupName = el.getAttribute('data-group-name') || '';
      if (!groupId) return;
      resetArticleListPage();
      activeScope = 'all';
      activeTagId = null;
      activeCategoryId = null;
      activeUnreadOnly = false;
      activeGroupId = groupId;
      activeFeedId = null;
      activeFeedTitle = groupName;
      updateCurrentFeedTitle(`分组：${groupName}`);
      syncTagFilterChrome();
      saveSidebarSelection();
      renderMenu();
      loadArticles();
    });

    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const groupId = el.getAttribute('data-group-id');
      const groupName = el.getAttribute('data-group-name') || '';
      // 未分组为前端虚拟分组，不提供改名/删除
      if (!groupId || groupId === 'ungrouped') return;
      const groupItem = menuState.find((g) => String(g?.id) === String(groupId));
      const groupIcon = groupItem?.icon || 'folder';
      openGroupContextMenu(event.clientX, event.clientY, groupId, groupName, groupIcon);
    });
  });

  wrap.querySelectorAll('.article-reader-feed-btn').forEach((el) => {
    el.addEventListener('click', () => {
      const id = parseInt(el.getAttribute('data-feed-id'), 10);
      if (!Number.isFinite(id)) return;
      selectFeedById(id, el.getAttribute('data-feed-title') || '');
    });

    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const id = parseInt(el.getAttribute('data-feed-id'), 10);
      if (!Number.isFinite(id)) return;
      openFeedContextMenu(event.clientX, event.clientY, {
        id,
        title: el.getAttribute('data-feed-title') || '',
        url: el.getAttribute('data-feed-url') || '',
        favicon_url: el.getAttribute('data-feed-favicon-url') || '',
        description: el.getAttribute('data-feed-description') || '',
        updateInterval: Number(el.getAttribute('data-feed-update-interval') || 1800),
        sortOrder: Number(el.getAttribute('data-feed-sort-order') || 0),
        useProxy: el.getAttribute('data-feed-use-proxy') === '1',
        needsTranslation: el.getAttribute('data-feed-needs-translation') === '1',
        groupId: el.getAttribute('data-feed-group-id') || null,
        groupName: el.getAttribute('data-feed-group-name') || '未分组',
        createdAt: el.getAttribute('data-feed-created-at') || null,
        updatedAt: el.getAttribute('data-feed-updated-at') || null,
      });
    });
  });

  renderSidebarTags();
}

async function loadMenu() {
  const headers = authHeaders();
  if (!headers) { redirectToLogin(); return; }
  const [subRes, crawlRes] = await Promise.all([
    fetch(`${API_BASE_URL}/feed-subscriptions`, { headers }),
    fetch(`${API_BASE_URL}/crawler-strategies`, { headers }).catch(() => null),
  ]);
  if (subRes.status === 401) { redirectToLogin(); return; }
  const data = await subRes.json();
  if (!subRes.ok) throw new Error(data.error || '加载分组菜单失败');

  const crawlByFeedId = new Map();
  if (crawlRes && crawlRes.ok) {
    const crawlData = await crawlRes.json().catch(() => ({}));
    (crawlData.items || []).forEach((item) => {
      if (item && item.id != null) crawlByFeedId.set(item.id, item);
    });
  }

  menuState = buildMenuState(data.groups || [], data.feeds || [], crawlByFeedId, data.public_subscriptions || []);
  applyGroupCollapsedFromStorage();
  const activeGroupExists =
    activeGroupId != null && menuState.some((group) => String(group?.id) === String(activeGroupId));
  const activeFeedExists =
    activeFeedId === ALL_FEED_ID ||
    (activeFeedId != null &&
      menuState.some((group) => Array.isArray(group?.feeds) && group.feeds.some((feed) => String(feed?.id) === String(activeFeedId))));
  if (activeGroupId && !activeGroupExists) {
    setSelectionToAllAndPersist();
  } else if (activeFeedId && !activeFeedExists) {
    setSelectionToAllAndPersist();
  } else if (!activeFeedId && !activeGroupId) {
    setSelectionToAllAndPersist();
  } else {
    if (activeGroupId) {
      const group = menuState.find((item) => String(item?.id) === String(activeGroupId));
      updateCurrentFeedTitle(group ? `分组：${group.name}` : '全部文章');
    } else if (activeScope === 'category' && activeCategoryId != null) {
      const cat = getActiveCategoryMeta();
      updateCurrentFeedTitle(`主题：${cat?.name || activeCategoryId}`);
    } else if (activeScope === 'tag' && activeTagId != null) {
      const tag = getActiveTagMeta();
      updateCurrentFeedTitle(`主题：${tag?.name || activeTagId}`);
    } else if (activeFeedId === ALL_FEED_ID) {
      updateCurrentFeedTitle(activeScope === 'today' ? (activeUnreadOnly ? '今日未读' : '今天文章') : activeScope === 'liked' ? '喜欢的文章' : '全部文章');
    } else {
      const feed = resolveFeedById(activeFeedId);
      updateCurrentFeedTitle(feed?.title || activeFeedTitle || `Feed #${activeFeedId}`);
    }
  }
  renderMenu();
  ensureFeedCrawlMetaRefresh();
  await refreshUnreadCount();
  await Promise.all([loadSidebarCategories(), loadSidebarTags()]);
  syncTagFilterChrome();
}

function readStoredArticlePageSize() {
  try {
    const raw = localStorage.getItem(ARTICLE_READER_PAGE_SIZE_KEY);
    const n = Number(raw);
    if (ARTICLE_READER_PAGE_SIZE_OPTIONS.includes(n)) return n;
  } catch (error) {
    console.error('readStoredArticlePageSize failed:', error);
  }
  return 20;
}

function resetArticleListPage() {
  articleListPage = 1;
}

function articleSearchKeyword() {
  const el = document.getElementById('reader-search-input');
  const raw = el && 'value' in el ? String(el.value || '').trim().toLowerCase() : '';
  return raw;
}

function filterArticlesByKeyword(articles, keyword) {
  if (!keyword) return Array.isArray(articles) ? articles : [];
  const list = Array.isArray(articles) ? articles : [];
  return list.filter((a) => {
    const blob = [
      a.title,
      a.description,
      a.content,
      a.author,
      a.feed_title,
      String(a.url || ''),
    ]
      .map((x) => String(x || '').toLowerCase())
      .join('\n');
    return blob.indexOf(keyword) !== -1;
  });
}

/** 根据当前左侧选中状态设置文章接口的 feed / 分组参数（不含分页与 scope） */
function applyArticleScopeQueryParams(params) {
  const isGroupMode = !!activeGroupId;
  if (isGroupMode) {
    if (String(activeGroupId) === 'ungrouped') {
      params.set('ungrouped', '1');
    } else {
      const gid = Number(activeGroupId);
      if (Number.isFinite(gid)) params.set('groupId', String(gid));
    }
  } else if (activeFeedId != null && activeFeedId !== ALL_FEED_ID) {
    if (Number(activeFeedId) < 0) {
      params.set('publicSubscriptionId', String(-Number(activeFeedId)));
    } else {
      params.set('feedId', String(activeFeedId));
    }
  }
  // categoryId 与 tagId、scope=liked 互斥：有 categoryId 时按 AI 类别筛选
  if (activeScope === 'category' && activeCategoryId != null && Number.isFinite(Number(activeCategoryId))) {
    params.set('categoryId', String(activeCategoryId));
    params.set('scope', 'all');
  } else if (activeScope === 'tag' && activeTagId != null && Number.isFinite(Number(activeTagId))) {
    // tagId 与 scope=liked 互斥：有 tagId 时按标签筛选，忽略 scope=liked
    params.set('tagId', String(activeTagId));
    params.set('scope', 'all');
  } else {
    params.set('scope', activeScope === 'tag' || activeScope === 'category' ? 'all' : activeScope || 'all');
  }
  if (activeUnreadOnly) params.set('unread', '1');
  if (activeMinStars != null && Number.isInteger(activeMinStars) && activeMinStars >= 1 && activeMinStars <= 5) {
    params.set('minStars', String(activeMinStars));
  }
  const sortBy = String(activeSortBy || 'pub_date');
  const sortDir = activeSortDir === 'asc' ? 'asc' : 'desc';
  params.set('sortBy', sortBy);
  params.set('sortDir', sortDir);
  if (isReaderDedupeDisplayEnabled()) params.set('dedupe', '1');
}

const ARTICLE_READER_IMPORTANCE_THEME_KEY = 'article_reader_importance_theme_v1';
const IMPORTANCE_THEME_OPTIONS = new Set(['off', 'blue', 'red', 'spectrum']);
let activeImportanceTheme = 'blue';

function normalizeImportanceTheme(value) {
  const v = String(value || '').trim().toLowerCase();
  return IMPORTANCE_THEME_OPTIONS.has(v) ? v : 'blue';
}

function readImportanceTheme() {
  try {
    return normalizeImportanceTheme(localStorage.getItem(ARTICLE_READER_IMPORTANCE_THEME_KEY) || 'blue');
  } catch {
    return 'blue';
  }
}

function saveImportanceTheme(theme) {
  activeImportanceTheme = normalizeImportanceTheme(theme);
  try {
    localStorage.setItem(ARTICLE_READER_IMPORTANCE_THEME_KEY, activeImportanceTheme);
  } catch {
    /* ignore */
  }
}

function applyImportanceThemeToList() {
  const list = document.getElementById('article-reader-list');
  if (!list) return;
  list.setAttribute('data-importance-theme', normalizeImportanceTheme(activeImportanceTheme));
}

function syncImportanceThemeSettingsMenu() {
  const menu = document.getElementById('reader-settings-menu');
  if (!menu) return;
  const current = normalizeImportanceTheme(activeImportanceTheme);
  menu.querySelectorAll('[data-importance-theme]').forEach((btn) => {
    const theme = normalizeImportanceTheme(btn.getAttribute('data-importance-theme'));
    const on = theme === current;
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}

function getArticleImportanceStars(article) {
  const stars = Number(article?.importance?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return 0;
  return stars;
}

function buildImportanceRowAttrs(article) {
  const stars = getArticleImportanceStars(article);
  if (!stars) {
    return { className: '', titleHint: '' };
  }
  const score = article?.importance?.score != null ? Number(article.importance.score) : null;
  const titleHint =
    score != null && Number.isFinite(score)
      ? `重要度 ${stars}/5（${score}）`
      : `重要度 ${stars}/5`;
  return {
    className: ` importance-${stars}`,
    titleHint,
  };
}

const ARTICLE_SORT_FIELDS = new Set([
  'importance',
  'pub_date',
  'created_at',
  'updated_at',
  'title',
  'author',
]);

function normalizeArticleSortBy(value) {
  const v = String(value || '').trim().toLowerCase();
  return ARTICLE_SORT_FIELDS.has(v) ? v : 'pub_date';
}

function normalizeArticleSortDir(value) {
  return String(value || '').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';
}

function loadImportanceFilterPrefs() {
  try {
    const rawStars = localStorage.getItem(ARTICLE_READER_MIN_STARS_KEY);
    if (rawStars != null && rawStars !== '') {
      const n = Number(rawStars);
      if (Number.isInteger(n) && n >= 1 && n <= 5) activeMinStars = n;
    }

    const savedBy = localStorage.getItem(ARTICLE_READER_SORT_BY_KEY);
    const savedDir = localStorage.getItem(ARTICLE_READER_SORT_DIR_KEY);
    if (savedBy) {
      activeSortBy = normalizeArticleSortBy(savedBy);
      activeSortDir = normalizeArticleSortDir(savedDir || 'desc');
    } else if (localStorage.getItem(ARTICLE_READER_SORT_IMPORTANCE_KEY) === '1') {
      // 兼容旧开关：曾开启「按重要度排序」
      activeSortBy = 'importance';
      activeSortDir = 'desc';
    } else {
      activeSortBy = 'pub_date';
      activeSortDir = 'desc';
    }
  } catch {
    /* ignore */
  }
}

function saveImportanceFilterPrefs() {
  try {
    if (activeMinStars == null) localStorage.removeItem(ARTICLE_READER_MIN_STARS_KEY);
    else localStorage.setItem(ARTICLE_READER_MIN_STARS_KEY, String(activeMinStars));
    localStorage.setItem(ARTICLE_READER_SORT_BY_KEY, normalizeArticleSortBy(activeSortBy));
    localStorage.setItem(ARTICLE_READER_SORT_DIR_KEY, normalizeArticleSortDir(activeSortDir));
    // 清理旧键，避免下次误读
    localStorage.removeItem(ARTICLE_READER_SORT_IMPORTANCE_KEY);
  } catch {
    /* ignore */
  }
}

function syncImportanceFilterUi() {
  const selected = activeMinStars == null ? 0 : Number(activeMinStars);
  const menu = document.getElementById('reader-stars-menu');
  if (menu) {
    const allBtn = menu.querySelector('[data-star="all"]');
    if (allBtn) {
      const allOn = selected <= 0;
      allBtn.classList.toggle('active', allOn);
      allBtn.classList.toggle('is-active', allOn);
      allBtn.setAttribute('aria-checked', allOn ? 'true' : 'false');
    }
    menu.querySelectorAll('[data-star]:not([data-star="all"])').forEach((btn) => {
      const star = Number(btn.getAttribute('data-star'));
      const on = Number.isFinite(star) && selected > 0 && star === selected;
      btn.classList.toggle('active', on);
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  const trigger = document.getElementById('reader-stars-menu-btn');
  const badge = document.getElementById('reader-stars-menu-badge');
  if (trigger) {
    const starLabels = ['', '一星', '二星', '三星', '四星', '五星'];
    const tip = selected > 0 ? `重要度：${starLabels[selected] || `${selected}星`}` : '重要度：全部';
    // 不用 data-tip：手机点击后 tip 会盖住下拉菜单
    trigger.removeAttribute('data-tip');
    trigger.setAttribute('aria-label', tip);
    trigger.classList.toggle('active', selected > 0);
  }
  if (badge) {
    if (selected > 0) {
      badge.textContent = String(selected);
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '';
      badge.classList.add('hidden');
    }
  }
  syncReaderSortMenuUi();
}

function closeReaderSortMenu() {
  const menu = document.getElementById('reader-sort-menu');
  const btn = document.getElementById('reader-sort-menu-btn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function openReaderSortMenu() {
  const menu = document.getElementById('reader-sort-menu');
  const btn = document.getElementById('reader-sort-menu-btn');
  if (!menu || !btn) return;
  closeReaderToolbarMenusExcept('reader-sort-menu');
  menu.classList.remove('hidden');
  btn.setAttribute('aria-expanded', 'true');
  syncReaderSortMenuUi();
  if (typeof positionReaderToolbarMenu === 'function') positionReaderToolbarMenu(menu, btn);
}

function syncReaderSortMenuUi() {
  const menu = document.getElementById('reader-sort-menu');
  const btn = document.getElementById('reader-sort-menu-btn');
  if (!menu) return;
  const sortBy = normalizeArticleSortBy(activeSortBy);
  const sortDir = normalizeArticleSortDir(activeSortDir);
  menu.querySelectorAll('[data-sort-by][data-sort-dir]').forEach((el) => {
    const by = normalizeArticleSortBy(el.getAttribute('data-sort-by'));
    const dir = normalizeArticleSortDir(el.getAttribute('data-sort-dir'));
    const active = by === sortBy && dir === sortDir;
    el.classList.toggle('active', active);
    el.setAttribute('aria-checked', active ? 'true' : 'false');
  });
  if (btn) {
    const labelMap = {
      importance: '重要度',
      pub_date: '发布时间',
      created_at: '入库时间',
      updated_at: '更新时间',
      title: '标题',
      author: '作者',
    };
    const tip = `${labelMap[sortBy] || sortBy} · ${sortDir === 'asc' ? '升序' : '降序'}`;
    btn.setAttribute('data-tip', `排序：${tip}`);
    btn.setAttribute('title', `排序：${tip}`);
    btn.classList.toggle('active', !(sortBy === 'pub_date' && sortDir === 'desc'));
  }
}

function ensureImportanceFilterEvents() {
  const btn = document.getElementById('reader-stars-menu-btn');
  const menu = document.getElementById('reader-stars-menu');
  if (btn && menu && btn.dataset.bound !== '1') {
    btn.dataset.bound = '1';
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (menu.classList.contains('hidden')) openReaderStarsMenu();
      else closeReaderStarsMenu();
    });

    menu.addEventListener('click', async (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const item = target.closest('[data-star]');
      if (!item || !menu.contains(item)) return;
      event.preventDefault();
      event.stopPropagation();
      const raw = item.getAttribute('data-star');
      if (raw === 'all') {
        activeMinStars = null;
      } else {
        const star = Number(raw);
        if (!Number.isInteger(star) || star < 1 || star > 5) return;
        activeMinStars = activeMinStars === star ? null : star;
      }
      saveImportanceFilterPrefs();
      syncImportanceFilterUi();
      closeReaderStarsMenu();
      articleListPage = 1;
      await loadArticles();
    });

    document.addEventListener('click', (event) => {
      if (menu.classList.contains('hidden')) return;
      const t = event.target;
      if (t instanceof Node && (menu.contains(t) || btn.contains(t))) return;
      closeReaderStarsMenu();
    });
  }
  ensureReaderSortMenu();
}

function ensureReaderSortMenu() {
  const btn = document.getElementById('reader-sort-menu-btn');
  const menu = document.getElementById('reader-sort-menu');
  if (!btn || !menu || btn.dataset.sortMenuBound === '1') return;
  btn.dataset.sortMenuBound = '1';

  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (menu.classList.contains('hidden')) openReaderSortMenu();
    else closeReaderSortMenu();
  });

  menu.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const item = target.closest('[data-sort-by][data-sort-dir]');
    if (!item || !menu.contains(item)) return;
    event.preventDefault();
    event.stopPropagation();
    activeSortBy = normalizeArticleSortBy(item.getAttribute('data-sort-by'));
    activeSortDir = normalizeArticleSortDir(item.getAttribute('data-sort-dir'));
    saveImportanceFilterPrefs();
    syncReaderSortMenuUi();
    closeReaderSortMenu();
    articleListPage = 1;
    await loadArticles();
  });

  document.addEventListener('click', (event) => {
    if (menu.classList.contains('hidden')) return;
    const t = event.target;
    if (t instanceof Node && (menu.contains(t) || btn.contains(t))) return;
    closeReaderSortMenu();
  });

  syncReaderSortMenuUi();
}

function getPaginationWindow(current, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pageSet = new Set([1, totalPages, current, current - 1, current + 1, current - 2, current + 2]);
  const sorted = [...pageSet].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) out.push(null);
    out.push(p);
    prev = p;
  }
  return out;
}

function renderArticlePaginationBar(total, page, pageSize, opts) {
  const nav = document.getElementById('article-reader-pagination');
  if (!nav) return;
  const searchMode = !!(opts && opts.searchMode);
  if (total <= 0) {
    nav.classList.add('hidden');
    nav.innerHTML = '';
    return;
  }
  nav.classList.remove('hidden');
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const windowItems = getPaginationWindow(safePage, totalPages);
  const sizeOptions = ARTICLE_READER_PAGE_SIZE_OPTIONS
    .map((n) => `<option value="${n}"${n === pageSize ? ' selected' : ''}>${n}</option>`)
    .join('');
  const pageButtons = windowItems
    .map((p) => {
      if (p === null) return '<span class="article-reader-page-ellipsis" aria-hidden="true">…</span>';
      const active = p === safePage ? ' is-active' : '';
      return `<button type="button" class="article-reader-page-btn${active}" data-article-page="${p}">${p}</button>`;
    })
    .join('');
  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(total, safePage * pageSize);
  const searchHint = searchMode ? ' · 全库搜索' : '';
  nav.innerHTML = `
    <div class="article-reader-pagination-meta">
      <div class="article-reader-pagination-size">
        <span class="article-reader-pagination-size-label">每页</span>
        <select id="reader-page-size-select" aria-label="每页条数">${sizeOptions}</select>
        <span class="article-reader-pagination-size-label">条</span>
      </div>
      <div class="article-reader-pagination-info">共 ${total} 条，第 ${startIdx}–${endIdx} 条${searchHint}</div>
      <div class="article-reader-pagination-mobile-info">${safePage}/${totalPages} 页</div>
    </div>
    <div class="article-reader-pagination-float">
      <button type="button" class="article-reader-pagination-drag-handle" data-article-pagination-drag-handle="1" aria-label="拖动分页按钮" title="拖动分页按钮">
        <span class="article-reader-pagination-drag-handle-icon"><i data-lucide="grip-vertical"></i></span>
      </button>
      <div class="article-reader-pagination-pages">
        <button type="button" class="article-reader-page-btn article-reader-page-btn-nav" data-article-page-nav="prev" aria-label="上一页" title="上一页" ${safePage <= 1 ? ' disabled' : ''}><span class="article-reader-page-btn-icon"><i data-lucide="arrow-big-left"></i></span><span class="article-reader-page-btn-text">上一页</span></button>
        <div class="article-reader-page-panel-anchor">
          <button type="button" class="article-reader-page-btn article-reader-page-btn-nav article-reader-page-btn-mobile-indicator" data-article-page-panel-toggle="1" aria-label="分页设置，当前第 ${safePage} 页，共 ${totalPages} 页" title="分页设置">${safePage}/${totalPages}</button>
          <div id="article-reader-mobile-page-panel" class="article-reader-mobile-page-panel hidden">
            <label class="article-reader-mobile-page-field article-reader-page-panel-field-size">
              <span>每页条数</span>
              <select id="reader-page-size-select-mobile" aria-label="每页条数">${sizeOptions}</select>
            </label>
            <div class="article-reader-mobile-page-jump">
              <input id="reader-page-jump-input-mobile" type="number" min="1" max="${totalPages}" value="${safePage}" inputmode="numeric" aria-label="跳转页码">
              <button type="button" class="article-reader-mobile-page-jump-btn article-reader-page-jump-icon-btn" data-article-page-jump="1" aria-label="跳转" title="跳转"><span class="article-reader-page-jump-btn-icon"><i data-lucide="arrow-right"></i></span></button>
            </div>
          </div>
        </div>
        <button type="button" class="article-reader-page-btn article-reader-page-btn-nav" data-article-page-nav="next" aria-label="下一页" title="下一页" ${safePage >= totalPages ? ' disabled' : ''}><span class="article-reader-page-btn-icon"><i data-lucide="arrow-big-right"></i></span><span class="article-reader-page-btn-text">下一页</span></button>
        <span class="article-reader-page-numbers-desktop">${pageButtons}</span>
      </div>
    </div>
  `;
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
  applyMobilePaginationPosition(nav);
  syncReaderPageEdgeZones();
}

function isMobilePaginationViewport() {
  return window.matchMedia('(max-width: 896px)').matches;
}

function getPaginationSafeInsets() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);visibility:hidden;pointer-events:none;';
  document.body.appendChild(probe);
  const style = window.getComputedStyle(probe);
  const top = Number.parseFloat(style.paddingTop) || 0;
  const right = Number.parseFloat(style.paddingRight) || 0;
  const bottom = Number.parseFloat(style.paddingBottom) || 0;
  const left = Number.parseFloat(style.paddingLeft) || 0;
  document.body.removeChild(probe);
  return { top, right, bottom, left };
}

function loadMobilePaginationPosition() {
  try {
    const raw = localStorage.getItem(ARTICLE_READER_PAGINATION_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const xPct = Number(parsed && parsed.xPct);
    const yPct = Number(parsed && parsed.yPct);
    if (!Number.isFinite(xPct) || !Number.isFinite(yPct)) return null;
    return {
      xPct: Math.min(100, Math.max(0, xPct)),
      yPct: Math.min(100, Math.max(0, yPct)),
    };
  } catch (error) {
    console.error('load pagination position failed:', error);
    return null;
  }
}

function saveMobilePaginationPosition(nav) {
  if (!nav || !isMobilePaginationViewport()) return;
  const rect = nav.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const vw = window.innerWidth || document.documentElement.clientWidth || 1;
  const vh = window.innerHeight || document.documentElement.clientHeight || 1;
  const payload = {
    xPct: (rect.left / vw) * 100,
    yPct: (rect.top / vh) * 100,
  };
  try {
    localStorage.setItem(ARTICLE_READER_PAGINATION_POS_KEY, JSON.stringify(payload));
  } catch (error) {
    console.error('save pagination position failed:', error);
  }
}

function clampMobilePaginationPosition(left, top, nav) {
  const rect = nav.getBoundingClientRect();
  const width = rect.width || nav.offsetWidth || 0;
  const height = rect.height || nav.offsetHeight || 0;
  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  const inset = getPaginationSafeInsets();
  const minLeft = inset.left + 8;
  const minTop = inset.top + 8;
  const maxLeft = Math.max(minLeft, vw - width - inset.right - 8);
  const maxTop = Math.max(minTop, vh - height - inset.bottom - 8);
  return {
    left: Math.min(maxLeft, Math.max(minLeft, left)),
    top: Math.min(maxTop, Math.max(minTop, top)),
  };
}

function applyMobilePaginationPosition(nav) {
  if (!nav) return;
  if (!isMobilePaginationViewport()) {
    nav.classList.remove('is-user-positioned', 'is-dragging');
    nav.style.left = '';
    nav.style.top = '';
    return;
  }
  const saved = loadMobilePaginationPosition();
  if (!saved) {
    nav.classList.remove('is-user-positioned');
    nav.style.left = '';
    nav.style.top = '';
    return;
  }
  const vw = window.innerWidth || document.documentElement.clientWidth || 1;
  const vh = window.innerHeight || document.documentElement.clientHeight || 1;
  const targetLeft = (saved.xPct / 100) * vw;
  const targetTop = (saved.yPct / 100) * vh;
  nav.classList.add('is-user-positioned');
  const clamped = clampMobilePaginationPosition(targetLeft, targetTop, nav);
  nav.style.left = `${clamped.left}px`;
  nav.style.top = `${clamped.top}px`;
}

let mobilePaginationDragBound = false;
let mobilePaginationResizeBound = false;
function ensureMobilePaginationDrag() {
  const nav = document.getElementById('article-reader-pagination');
  if (!nav) return;

  if (!mobilePaginationResizeBound) {
    mobilePaginationResizeBound = true;
    window.addEventListener('resize', () => {
      applyMobilePaginationPosition(nav);
    });
  }

  if (mobilePaginationDragBound) return;
  mobilePaginationDragBound = true;

  let dragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let activePointerId = null;

  function finishDrag(pointerId) {
    if (!dragging) return;
    dragging = false;
    nav.classList.remove('is-dragging');
    if (Number.isFinite(pointerId)) {
      try {
        nav.releasePointerCapture(pointerId);
      } catch (error) {
        /* ignore */
      }
    }
    activePointerId = null;
    saveMobilePaginationPosition(nav);
  }

  nav.addEventListener('pointerdown', (event) => {
    if (!isMobilePaginationViewport()) return;
    const handle = event.target instanceof HTMLElement ? event.target.closest('[data-article-pagination-drag-handle]') : null;
    if (!handle) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = nav.getBoundingClientRect();
    dragging = true;
    activePointerId = event.pointerId;
    dragOffsetX = event.clientX - rect.left;
    dragOffsetY = event.clientY - rect.top;
    nav.classList.add('is-user-positioned', 'is-dragging');
    nav.style.right = 'auto';
    nav.style.bottom = 'auto';
    const clamped = clampMobilePaginationPosition(rect.left, rect.top, nav);
    nav.style.left = `${clamped.left}px`;
    nav.style.top = `${clamped.top}px`;
    try {
      nav.setPointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
  });

  nav.addEventListener('pointermove', (event) => {
    if (!dragging || event.pointerId !== activePointerId) return;
    event.preventDefault();
    const nextLeft = event.clientX - dragOffsetX;
    const nextTop = event.clientY - dragOffsetY;
    const clamped = clampMobilePaginationPosition(nextLeft, nextTop, nav);
    nav.style.left = `${clamped.left}px`;
    nav.style.top = `${clamped.top}px`;
  });

  nav.addEventListener('pointerup', (event) => {
    if (event.pointerId !== activePointerId) return;
    finishDrag(event.pointerId);
  });

  nav.addEventListener('pointercancel', (event) => {
    if (event.pointerId !== activePointerId) return;
    finishDrag(event.pointerId);
  });
}

function getArticlePaginationMeta() {
  const total = Number.isFinite(articleTotalCount) ? articleTotalCount : 0;
  const pageSize = articlePageSize;
  const totalPages = total > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const page = Math.min(Math.max(1, articleListPage), totalPages);
  return { page, pageSize, total, totalPages };
}

function goToArticlePage(nextPage, options = {}) {
  if (bulletinActive) return false;
  if (!activeFeedId && !activeGroupId) return false;
  if (articleTotalCount <= 0) return false;
  const { totalPages } = getArticlePaginationMeta();
  const targetPage = Math.min(Math.max(1, Math.trunc(nextPage)), totalPages);
  if (targetPage === articleListPage) return false;
  articleListPage = targetPage;
  loadArticles(options);
  return true;
}

function isReaderFormFieldFocused() {
  const active = document.activeElement;
  if (!active || active === document.body) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (active.isContentEditable) return true;
  return false;
}

function isReaderDetailIframeFocused() {
  if (!isSidePanelIframeTab()) return false;
  const active = document.activeElement;
  return active instanceof HTMLIFrameElement && active.id === 'article-reader-detail-frame';
}

function isReaderBlockingOverlayOpen() {
  const panelIds = [
    'reader-search-popup',
    'reader-layout-menu',
    'reader-settings-menu',
    'reader-ai-menu',
    'reader-sort-menu',
    'reader-scope-menu',
    'reader-stars-menu',
    'article-reader-group-context-menu',
    'article-reader-feed-context-menu',
    'article-reader-tag-context-menu',
    'article-reader-article-action-menu',
    'article-reader-category-annotate-menu',
    'article-reader-theme-assign-menu',
    'article-reader-mobile-page-panel',
  ];
  for (let i = 0; i < panelIds.length; i += 1) {
    const el = document.getElementById(panelIds[i]);
    if (el && !el.classList.contains('hidden')) return true;
  }
  if (document.querySelector('.bulletin-customize-overlay')) return true;
  const themeEditorOverlay = document.getElementById('article-reader-theme-editor-overlay');
  if (themeEditorOverlay && !themeEditorOverlay.classList.contains('hidden')) return true;
  const aiOverlay = document.getElementById('reader-ai-insight-overlay');
  if (aiOverlay && !aiOverlay.classList.contains('hidden')) return true;
  if (isReaderShortcutsHelpOpen()) return true;
  return false;
}

function shouldIgnoreReaderShortcuts() {
  if (bulletinActive) return true;
  if (!activeFeedId && !activeGroupId) return true;
  if (articleTotalCount <= 0) return true;
  if (loadArticlesDepth > 0) return true;
  if (isReaderFormFieldFocused()) return true;
  if (isReaderBlockingOverlayOpen()) return true;
  if (isReaderDetailIframeFocused()) return true;
  return false;
}

function isReaderDetailPaneFocused() {
  if (!isSidePanelOpen() || isSidePanelIframeTab()) return false;
  const detail = document.getElementById('article-reader-detail');
  if (!detail) return false;
  const active = document.activeElement;
  if (!active) return false;
  if (active === detail) return true;
  return detail.contains(active) && !(active instanceof HTMLIFrameElement);
}

function scrollReaderDetailPane(direction) {
  const detail = document.getElementById('article-reader-detail');
  if (!detail) return;
  const step = Math.max(120, Math.floor(detail.clientHeight * 0.85));
  detail.scrollBy({ top: direction * step, behavior: 'smooth' });
}

function focusReaderListFromDetail() {
  const detailFrame = document.getElementById('article-reader-detail-frame');
  if (detailFrame instanceof HTMLIFrameElement) {
    detailFrame.blur();
  }
  const list = document.getElementById('article-reader-list');
  if (list) {
    if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
    list.focus({ preventScroll: true });
  }
  scrollActiveArticleIntoView();
}

function activateArticleAtIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= currentArticles.length) return;
  const article = currentArticles[index];
  const articleId = article ? Number(article.id) : NaN;
  if (article && Number.isFinite(articleId)) {
    markArticleReadLocalByIndex(index);
    markArticleAsRead(articleId);
  }
  if (isSidePanelOpen()) {
    selectArticleByIndex(index);
    scrollActiveArticleIntoView();
    return;
  }
  if (isTitleOnlyLayout()) {
    activeArticleIndex = index;
    const list = document.getElementById('article-reader-list');
    const item = list?.querySelector(`.article-reader-item[data-article-index="${index}"]`);
    // 无简介时不展开，避免空描述 margin 把行高撑高
    if (item?.querySelector('.article-reader-item-inline-summary')) {
      item.classList.toggle('is-title-expanded');
    }
    return;
  }
  if (article?.url) {
    window.open(article.url, '_blank', 'noopener');
  } else {
    showMsg('当前文章无原文链接', true);
  }
}

function handleReaderOpenArticleKey(event) {
  if (event.key !== 'Enter' && event.key !== 'o' && event.key !== 'O') return false;
  if (shouldIgnoreReaderShortcuts()) return false;
  if (!currentArticles.length) return false;
  event.preventDefault();
  const idx = activeArticleIndex >= 0 ? activeArticleIndex : 0;
  activateArticleAtIndex(idx);
  return true;
}

function handleReaderDetailScrollKey(event) {
  if (event.key !== ' ' && event.code !== 'Space') return false;
  if (!isReaderDetailPaneFocused()) return false;
  event.preventDefault();
  scrollReaderDetailPane(event.shiftKey ? -1 : 1);
  return true;
}

function readReaderEdgePaginationEnabled() {
  try {
    const raw = localStorage.getItem(ARTICLE_READER_EDGE_PAGINATION_KEY);
    if (raw === '0') return false;
    return true;
  } catch (error) {
    return true;
  }
}

function saveReaderEdgePaginationEnabled(enabled) {
  try {
    localStorage.setItem(ARTICLE_READER_EDGE_PAGINATION_KEY, enabled ? '1' : '0');
  } catch (error) {
    console.error('save edge pagination setting failed:', error);
  }
}

function syncReaderEdgePaginationMenu() {
  const menu = document.getElementById('reader-layout-menu');
  if (!menu) return;
  const enabled = readReaderEdgePaginationEnabled();
  menu.querySelectorAll('.article-reader-edge-pagination-option').forEach((btn) => {
    const value = btn.getAttribute('data-edge-pagination');
    btn.classList.toggle('active', (value === '1') === enabled);
  });
}

function ensureReaderEdgePaginationMenu() {
  const menu = document.getElementById('reader-layout-menu');
  if (!menu || menu.dataset.edgePaginationBound === '1') return;
  menu.dataset.edgePaginationBound = '1';
  menu.querySelectorAll('.article-reader-edge-pagination-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.getAttribute('data-edge-pagination');
      saveReaderEdgePaginationEnabled(value === '1');
      syncReaderEdgePaginationMenu();
      syncReaderPageEdgeZones();
    });
  });
  syncReaderEdgePaginationMenu();
}

function shouldShowReaderPageEdges() {
  if (!readReaderEdgePaginationEnabled()) return false;
  if (bulletinActive) return false;
  if (!activeFeedId && !activeGroupId) return false;
  if (articleTotalCount <= 0) return false;
  if (isReaderBlockingOverlayOpen()) return false;
  const { totalPages } = getArticlePaginationMeta();
  return totalPages > 1;
}

function maybeShowReaderPageEdgeHint() {
  try {
    if (localStorage.getItem(ARTICLE_READER_EDGE_HINT_KEY)) return;
    localStorage.setItem(ARTICLE_READER_EDGE_HINT_KEY, '1');
  } catch (error) {
    /* ignore */
  }
  showMsg('点击列表左右边缘可翻页', false);
}

function syncReaderPageEdgeZones() {
  const wrap = document.querySelector('.article-reader-list-wrap');
  const left = document.getElementById('article-reader-page-edge-left');
  const right = document.getElementById('article-reader-page-edge-right');
  const nav = document.getElementById('article-reader-pagination');
  if (!wrap || !left || !right) return;
  const show = shouldShowReaderPageEdges();
  const { page, totalPages } = getArticlePaginationMeta();
  left.classList.toggle('hidden', !show);
  right.classList.toggle('hidden', !show);
  wrap.classList.toggle('has-page-edges', show);
  wrap.classList.toggle('has-visible-pagination', show && !!(nav && !nav.classList.contains('hidden')));
  left.disabled = !show || page <= 1;
  right.disabled = !show || page >= totalPages;
  left.classList.toggle('is-disabled', left.disabled);
  right.classList.toggle('is-disabled', right.disabled);
  if (show) maybeShowReaderPageEdgeHint();
}

let readerPageEdgeBound = false;
let readerWheelPageLockUntil = 0;
function ensureReaderPageEdgeEvents() {
  const left = document.getElementById('article-reader-page-edge-left');
  const right = document.getElementById('article-reader-page-edge-right');
  if (!left || !right) return;
  syncReaderPageEdgeZones();
  if (readerPageEdgeBound) return;
  readerPageEdgeBound = true;
  left.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!shouldShowReaderPageEdges()) return;
    const { page } = getArticlePaginationMeta();
    goToArticlePage(page - 1);
  });
  right.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!shouldShowReaderPageEdges()) return;
    const { page } = getArticlePaginationMeta();
    goToArticlePage(page + 1);
  });
}

function ensureReaderDetailPaneFocus() {
  const detail = document.getElementById('article-reader-detail');
  if (!detail || detail.dataset.readerDetailFocusBound === '1') return;
  detail.dataset.readerDetailFocusBound = '1';
  detail.addEventListener('click', (event) => {
    if (!isSidePanelOpen() || isSidePanelIframeTab()) return;
    if (event.target instanceof HTMLAnchorElement) return;
    if (event.target instanceof HTMLButtonElement) return;
    detail.focus({ preventScroll: true });
  });
}

function syncReaderDetailIframeHint(article) {
  const hint = document.getElementById('article-reader-detail-iframe-hint');
  if (!hint) return;
  hint.classList.toggle('hidden', !(isSidePanelIframeTab() && !!article));
}

function readReaderWheelPaginationEnabled() {
  try {
    return localStorage.getItem(ARTICLE_READER_WHEEL_PAGINATION_KEY) === '1';
  } catch (error) {
    return false;
  }
}

function saveReaderWheelPaginationEnabled(enabled) {
  try {
    localStorage.setItem(ARTICLE_READER_WHEEL_PAGINATION_KEY, enabled ? '1' : '0');
  } catch (error) {
    console.error('save wheel pagination setting failed:', error);
  }
}

function syncReaderWheelPaginationMenu() {
  const menu = document.getElementById('reader-layout-menu');
  if (!menu) return;
  const enabled = readReaderWheelPaginationEnabled();
  menu.querySelectorAll('.article-reader-wheel-pagination-option').forEach((btn) => {
    const value = btn.getAttribute('data-wheel-pagination');
    btn.classList.toggle('active', (value === '1') === enabled);
  });
}

function ensureReaderWheelPaginationMenu() {
  const menu = document.getElementById('reader-layout-menu');
  if (!menu || menu.dataset.wheelPaginationBound === '1') return;
  menu.dataset.wheelPaginationBound = '1';
  menu.querySelectorAll('.article-reader-wheel-pagination-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.getAttribute('data-wheel-pagination');
      saveReaderWheelPaginationEnabled(value === '1');
      syncReaderWheelPaginationMenu();
    });
  });
  syncReaderWheelPaginationMenu();
}

function canUseReaderPageNavigation() {
  if (bulletinActive) return false;
  if (!activeFeedId && !activeGroupId) return false;
  if (articleTotalCount <= 0) return false;
  if (loadArticlesDepth > 0) return false;
  if (isReaderFormFieldFocused()) return false;
  if (isReaderBlockingOverlayOpen()) return false;
  if (isReaderDetailIframeFocused()) return false;
  return true;
}

function getReaderListScrollContainer() {
  const list = document.getElementById('article-reader-list');
  const readingLayout = document.querySelector('.article-reader-reading-layout');
  if (isSidePanelOpen() && list) return list;
  return readingLayout;
}

function handleReaderWheelPagination(event) {
  if (!readReaderWheelPaginationEnabled()) return;
  if (!canUseReaderPageNavigation()) return;
  const container = getReaderListScrollContainer();
  if (!container) return;
  const detail = document.getElementById('article-reader-detail');
  if (
    event.target instanceof Node &&
    detail &&
    detail.contains(event.target) &&
    !container.contains(event.target)
  ) {
    return;
  }
  const readingLayout = document.querySelector('.article-reader-reading-layout');
  if (!(event.target instanceof Node) || !readingLayout || !readingLayout.contains(event.target)) return;

  const threshold = 2;
  const atTop = container.scrollTop <= threshold;
  const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - threshold;
  const { page, totalPages } = getArticlePaginationMeta();
  if (Date.now() < readerWheelPageLockUntil) return;

  if (event.deltaY > 0 && atBottom && page < totalPages) {
    event.preventDefault();
    readerWheelPageLockUntil = Date.now() + READER_WHEEL_PAGE_COOLDOWN_MS;
    goToArticlePage(page + 1);
    return;
  }
  if (event.deltaY < 0 && atTop && page > 1) {
    event.preventDefault();
    readerWheelPageLockUntil = Date.now() + READER_WHEEL_PAGE_COOLDOWN_MS;
    goToArticlePage(page - 1);
  }
}

let readerWheelPaginationBound = false;
function ensureReaderWheelPagination() {
  const layout = document.querySelector('.article-reader-reading-layout');
  if (!layout || readerWheelPaginationBound) return;
  readerWheelPaginationBound = true;
  layout.addEventListener('wheel', handleReaderWheelPagination, { passive: false, capture: true });
}

function handleReaderMousePageNavigation(event) {
  if (event.button !== 3 && event.button !== 4) return;
  if (!canUseReaderPageNavigation()) return;
  event.preventDefault();
  const { page, totalPages } = getArticlePaginationMeta();
  if (event.button === 3 && page > 1) {
    goToArticlePage(page - 1);
    return;
  }
  if (event.button === 4 && page < totalPages) {
    goToArticlePage(page + 1);
  }
}

let readerMousePageNavBound = false;
function ensureReaderMousePageNavigation() {
  if (readerMousePageNavBound) return;
  readerMousePageNavBound = true;
  document.addEventListener('auxclick', handleReaderMousePageNavigation);
}

function isReaderShortcutsHelpOpen() {
  const overlay = document.getElementById('article-reader-shortcuts-help');
  return !!overlay && !overlay.classList.contains('hidden');
}

function closeReaderShortcutsHelp() {
  const overlay = document.getElementById('article-reader-shortcuts-help');
  if (overlay) overlay.classList.add('hidden');
}

function buildReaderShortcutsHelpMarkup() {
  return `
    <div class="article-reader-shortcuts-help-panel" role="dialog" aria-modal="true" aria-label="键盘快捷键">
      <div class="article-reader-shortcuts-help-header">
        <h2 class="article-reader-shortcuts-help-title">键盘与鼠标快捷键</h2>
        <button type="button" class="article-reader-shortcuts-help-close" aria-label="关闭">×</button>
      </div>
      <div class="article-reader-shortcuts-help-body">
        <table class="article-reader-shortcuts-help-table">
          <thead><tr><th scope="col">按键</th><th scope="col">作用</th></tr></thead>
          <tbody>
            <tr><td><kbd>J</kbd> / <kbd>↓</kbd></td><td>下一条；末条时进入下一页</td></tr>
            <tr><td><kbd>K</kbd> / <kbd>↑</kbd></td><td>上一条；首条时进入上一页</td></tr>
            <tr><td><kbd>[</kbd> <kbd>]</kbd> / <kbd>←</kbd> <kbd>→</kbd></td><td>上一页 / 下一页</td></tr>
            <tr><td><kbd>Home</kbd> / <kbd>End</kbd></td><td>当前页首条 / 末条</td></tr>
            <tr><td><kbd>Enter</kbd> / <kbd>O</kbd></td><td>打开或展开当前文章</td></tr>
            <tr><td><kbd>Space</kbd></td><td>分列布局详情区：向下滚一屏（<kbd>Shift</kbd> 向上）</td></tr>
            <tr><td><kbd>/</kbd></td><td>聚焦搜索</td></tr>
            <tr><td><kbd>?</kbd></td><td>显示 / 关闭本帮助</td></tr>
            <tr><td><kbd>Esc</kbd></td><td>关闭菜单；原文 iframe 内回到列表</td></tr>
            <tr><td>鼠标侧键</td><td>后退键上一页，前进键下一页</td></tr>
            <tr><td>列表左右边缘</td><td>点击翻页（多页时显示）</td></tr>
          </tbody>
        </table>
        <p class="article-reader-shortcuts-help-note">边缘点击翻页、滚轮边界翻页均可在布局菜单中开关（滚轮默认关闭，边缘默认开启）。</p>
      </div>
    </div>
  `;
}

function openReaderShortcutsHelp() {
  let overlay = document.getElementById('article-reader-shortcuts-help');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'article-reader-shortcuts-help';
    overlay.className = 'article-reader-shortcuts-help hidden';
    overlay.innerHTML = buildReaderShortcutsHelpMarkup();
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) closeReaderShortcutsHelp();
    });
    const closeBtn = overlay.querySelector('.article-reader-shortcuts-help-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => closeReaderShortcutsHelp());
    }
  }
  overlay.classList.remove('hidden');
}

function toggleReaderShortcutsHelp() {
  if (isReaderShortcutsHelpOpen()) closeReaderShortcutsHelp();
  else openReaderShortcutsHelp();
}

function isReaderFeedPanelResizerFocused() {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.classList.contains('article-reader-feed-panel-resizer');
}

function handleReaderShortcutsHelpKey(event) {
  if (event.key === '?' || (event.shiftKey && event.key === '/')) {
    if (isReaderFormFieldFocused()) return false;
    event.preventDefault();
    toggleReaderShortcutsHelp();
    return true;
  }
  return false;
}

function handleReaderKeyboardShortcuts(event) {
  if (event.key === '/') {
    focusReaderSearchInput(event);
    return;
  }
  if (handleReaderShortcutsHelpKey(event)) return;
  if (handleReaderDetailScrollKey(event)) return;
  if (handleReaderOpenArticleKey(event)) return;
  if (shouldIgnoreReaderShortcuts()) return;

  const { page, totalPages } = getArticlePaginationMeta();

  if (event.key === 'Home') {
    if (!currentArticles.length) return;
    event.preventDefault();
    navigateArticleToIndex(0);
    return;
  }
  if (event.key === 'End') {
    if (!currentArticles.length) return;
    event.preventDefault();
    navigateArticleToIndex(currentArticles.length - 1);
    return;
  }

  if (event.key === 'j' || event.key === 'J' || event.key === 'ArrowDown') {
    event.preventDefault();
    navigateArticle(1);
    return;
  }
  if (event.key === 'k' || event.key === 'K' || event.key === 'ArrowUp') {
    event.preventDefault();
    navigateArticle(-1);
    return;
  }

  if (event.key === '[') {
    if (page <= 1) return;
    event.preventDefault();
    goToArticlePage(page - 1);
    return;
  }
  if (event.key === ']') {
    if (page >= totalPages) return;
    event.preventDefault();
    goToArticlePage(page + 1);
    return;
  }
  if (event.key === 'ArrowLeft') {
    if (isReaderFeedPanelResizerFocused()) return;
    if (page <= 1) return;
    event.preventDefault();
    goToArticlePage(page - 1);
    return;
  }
  if (event.key === 'ArrowRight') {
    if (isReaderFeedPanelResizerFocused()) return;
    if (page >= totalPages) return;
    event.preventDefault();
    goToArticlePage(page + 1);
  }
}

function focusReaderSearchInput(event) {
  if (bulletinActive) return;
  if (isReaderFormFieldFocused()) return;
  event.preventDefault();
  const mobileMq = window.matchMedia('(max-width: 896px)');
  const portraitMq = window.matchMedia('(orientation: portrait)');
  if (mobileMq.matches || portraitMq.matches) {
    const mobileSearchBtn = document.getElementById('reader-mobile-search-btn');
    const searchPopup = document.getElementById('reader-search-popup');
    const popupInput = document.getElementById('reader-search-popup-input');
    if (mobileSearchBtn && searchPopup && searchPopup.classList.contains('hidden')) {
      mobileSearchBtn.click();
    }
    if (popupInput instanceof HTMLInputElement) {
      popupInput.focus();
      popupInput.select();
    }
    return;
  }
  const searchInput = document.getElementById('reader-search-input');
  if (searchInput instanceof HTMLInputElement) {
    searchInput.focus();
    searchInput.select();
  }
}

function scrollActiveArticleIntoView() {
  if (activeArticleIndex < 0) return;
  const list = document.getElementById('article-reader-list');
  if (!list) return;
  const item = list.querySelector(`.article-reader-item[data-article-index="${activeArticleIndex}"]`);
  if (item && typeof item.scrollIntoView === 'function') {
    item.scrollIntoView({ block: 'nearest' });
  }
}

function navigateArticleToIndex(index) {
  if (bulletinActive || !currentArticles.length) return false;
  const clamped = Math.min(Math.max(0, Math.trunc(index)), currentArticles.length - 1);
  selectArticleByIndex(clamped);
  scrollActiveArticleIntoView();
  return true;
}

function navigateArticle(delta) {
  if (bulletinActive || !currentArticles.length) return false;
  const len = currentArticles.length;
  const { page, totalPages } = getArticlePaginationMeta();
  const currentIndex = activeArticleIndex;

  if (currentIndex < 0) {
    const targetIndex = delta > 0 ? 0 : len - 1;
    selectArticleByIndex(targetIndex);
    scrollActiveArticleIntoView();
    return true;
  }

  const nextIndex = currentIndex + delta;
  if (nextIndex >= 0 && nextIndex < len) {
    selectArticleByIndex(nextIndex);
    scrollActiveArticleIntoView();
    return true;
  }

  if (delta > 0 && nextIndex >= len && page < totalPages) {
    goToArticlePage(page + 1, { selectAfterLoad: 'first' });
    return true;
  }
  if (delta < 0 && nextIndex < 0 && page > 1) {
    goToArticlePage(page - 1, { selectAfterLoad: 'last' });
    return true;
  }
  return false;
}

let articleReaderPaginationBound = false;
function ensureArticleReaderPaginationEvents() {
  const nav = document.getElementById('article-reader-pagination');
  if (!nav) return;
  ensureMobilePaginationDrag();
  if (articleReaderPaginationBound) return;
  articleReaderPaginationBound = true;
  nav.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    if (target.id !== 'reader-page-size-select' && target.id !== 'reader-page-size-select-mobile') return;
    const n = Number(target.value);
    if (!ARTICLE_READER_PAGE_SIZE_OPTIONS.includes(n)) return;
    articlePageSize = n;
    articleListPage = 1;
    try {
      localStorage.setItem(ARTICLE_READER_PAGE_SIZE_KEY, String(n));
    } catch (error) {
      console.error('persist page size failed:', error);
    }
    loadArticles();
  });
  nav.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const pageAttr = target.getAttribute('data-article-page');
    if (pageAttr) {
      const p = Number(pageAttr);
      if (!Number.isFinite(p)) return;
      goToArticlePage(p);
      return;
    }
    if (target.closest('[data-article-page-panel-toggle]')) {
      const panel = document.getElementById('article-reader-mobile-page-panel');
      if (panel) panel.classList.toggle('hidden');
      return;
    }
    if (target.closest('[data-article-page-jump]')) {
      const input = document.getElementById('reader-page-jump-input-mobile');
      const max = input instanceof HTMLInputElement ? Number(input.max) : 1;
      const value = input instanceof HTMLInputElement ? Number(input.value) : NaN;
      if (!Number.isFinite(value)) return;
      const maxPage = Number.isFinite(max) && max > 0 ? max : 1;
      goToArticlePage(Math.min(Math.max(1, Math.trunc(value)), maxPage));
      return;
    }
    const navAttr = target.getAttribute('data-article-page-nav');
    if (navAttr === 'prev') {
      goToArticlePage(articleListPage - 1);
    } else if (navAttr === 'next') {
      goToArticlePage(articleListPage + 1);
    }
  });
}

const PUB_DATE_FUTURE_SKEW_MS = 5 * 60 * 1000;

/** 与后端一致：无发布时间或未来时间回退入库时间 */
function getArticleSortTime(article) {
  const createdTime = article?.created_at ? new Date(article.created_at).getTime() : NaN;
  const pubTime = article?.pub_date ? new Date(article.pub_date).getTime() : NaN;
  if (Number.isFinite(pubTime)) {
    if (pubTime > Date.now() + PUB_DATE_FUTURE_SKEW_MS) {
      return Number.isFinite(createdTime) ? createdTime : Date.now();
    }
    return pubTime;
  }
  if (Number.isFinite(createdTime)) return createdTime;
  return 0;
}

function sortArticlesByPublishTimeDesc(articles) {
  return [...(Array.isArray(articles) ? articles : [])].sort((a, b) => {
    const diff = getArticleSortTime(b) - getArticleSortTime(a);
    if (diff !== 0) return diff;
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
}

function renderArticles(articles, options = {}) {
  if (bulletinActive) return;
  const preserveSelection = !!options.preserveSelection;
  const prevActiveArticleId = options.prevActiveArticleId;
  const list = document.getElementById('article-reader-list');
  const empty = document.getElementById('article-reader-empty');
  // 排序由后端 sortBy/sortDir 完成，保持接口返回顺序
  const sortedArticles = Array.isArray(articles) ? articles : [];
  currentArticles = sortedArticles;
  if (!sortedArticles.length) {
    list.classList.add('hidden');
    list.innerHTML = '';
    empty.classList.remove('hidden');
    activeArticleIndex = -1;
    if (isSidePanelOpen()) updateSidePanel(null, { skipTabResolve: true });
    syncReaderPageEdgeZones();
    return;
  }

  empty.classList.add('hidden');
  list.classList.remove('hidden');
  list.innerHTML = sortedArticles
    .map((a, idx) => {
      const readClass = a.is_read ? ' is-read' : '';
      const pubDate = a.pub_date ? new Date(a.pub_date).toLocaleString() : '未知时间';
      const desc = getArticleDisplayDescription(a);
      const descText = stripHtmlTags(desc);
      const shortDesc = descText.length > 220 ? `${descText.slice(0, 220)}...` : descText;
      // 标题行简述由 CSS 吃满剩余宽度并 ellipsis；内容多给一些以便有空位时铺满
      const inlineDesc =
        descText.length > 160 ? `${descText.slice(0, 160).trimEnd()}…` : descText;
      const hasInlineSummary = !!inlineDesc.trim();
      const summaryTooltip = clipTextForTooltip(descText, 8000);
      const rawTitle = getArticleDisplayTitle(a);
      const titleTooltip = clipTextForTooltip(rawTitle, 2000);
      const inlineSummaryHtml = hasInlineSummary
        ? `<span class="article-reader-item-inline-summary" data-full-summary="${escapeHtml(summaryTooltip)}">${escapeHtml(inlineDesc)}</span>`
        : '';
      const titleStackClass = `article-reader-item-title-stack${hasInlineSummary ? '' : ' article-reader-item-title-stack--no-summary'}`;
      const timeValue = a.created_at || a.createdAt || a.created_time || a.pub_date;
      const addedTime = formatFriendlyAddedTime(timeValue);
      const shortTime = formatShortAddedTime(timeValue);
      const hasFulltext = a.fulltext_status === 'success';
      const titleActionBtns = [
        hasFulltext
          ? `<button type="button" class="article-reader-title-icon-btn" data-read-fulltext="${idx}" aria-label="显示正文"><i data-lucide="file-text"></i></button>`
          : '',
      ].filter(Boolean).join('');
      const titleActionsHtml = titleActionBtns
        ? `<span class="article-reader-item-title-actions">${titleActionBtns}</span>`
        : '';
      const likedClass = a.is_liked ? ' active' : '';
      const likedText = a.is_liked ? '★' : '☆';
      const feedId = a.feed_id ?? a.feedId ?? a.subscription_feed_id;
      const feedData = resolveFeedById(feedId);
      const faviconHtml = buildFeedFaviconMarkup(
        {
          id: feedId,
          title: a.feed_title || feedData?.title || 'F',
          url: feedData?.url || '',
          favicon_url: feedData?.favicon_url || null,
          favicon_custom_text: feedData?.favicon_custom_text || null,
          favicon_custom_bg: feedData?.favicon_custom_bg || null,
        },
        { openFeed: true },
      );
      const listTagsHtml = buildArticleListTagsHtml(a.tags, a.ai_category, a.finance_instruments);
      const importanceAttrs = buildImportanceRowAttrs(a);
      const rowTitle = importanceAttrs.titleHint
        ? `${importanceAttrs.titleHint} · ${titleTooltip}`
        : titleTooltip;
      const articleTitleAttr = importanceAttrs.titleHint
        ? ` title="${escapeHtml(importanceAttrs.titleHint)}"`
        : '';
      return `
        <article class="article-reader-item${readClass}${importanceAttrs.className}" data-article-index="${idx}"${articleTitleAttr}>
          <div class="article-reader-item-title-row">
            ${faviconHtml}
            <div class="${titleStackClass}">
              <div class="article-reader-item-title-line">
                <h3 class="article-reader-item-title" title="${escapeHtml(rowTitle)}">${escapeHtml(rawTitle)}</h3>
                ${listTagsHtml}
                ${inlineSummaryHtml}
                ${titleActionsHtml}
              </div>
            </div>
            <div class="article-reader-item-title-row-trail">
              <span class="article-reader-item-time"><span class="article-reader-item-time-full">${escapeHtml(addedTime)}</span><span class="article-reader-item-time-short">${escapeHtml(shortTime)}</span></span>
              <button type="button" class="article-reader-like-btn-inline${likedClass}" data-article-like-toggle="${idx}" aria-label="${a.is_liked ? '取消喜欢' : '标记喜欢'}">${likedText}</button>
              <button type="button" class="article-reader-like-btn-inline article-reader-item-action-btn" data-article-action-menu="${idx}" aria-label="更多操作" title="更多操作">
                <i data-lucide="ellipsis-vertical"></i>
              </button>
            </div>
          </div>
          <div class="article-reader-item-meta">
            <span>Feed：${escapeHtml(a.feed_title || '')}</span>
            <span>发布时间：${escapeHtml(pubDate)}</span>
            <span>作者：${escapeHtml(a.author || '未知')}</span>
          </div>
          <p class="article-reader-item-desc">${escapeHtml(shortDesc)}</p>
        </article>
      `;
    })
    .join('');

  applyImportanceThemeToList();
  bindArticleItemEvents();
  initFeedFaviconTooltip();
  initArticleSummaryTipDelegation();
  initArticleFulltextTipDelegation();
  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();

  const selectAfterLoad = options.selectAfterLoad;
  if (selectAfterLoad === 'first') {
    selectArticleByIndex(0);
    scrollActiveArticleIntoView();
    return;
  }
  if (selectAfterLoad === 'last') {
    selectArticleByIndex(Math.max(0, sortedArticles.length - 1));
    scrollActiveArticleIntoView();
    return;
  }
  if (Number.isInteger(selectAfterLoad) && selectAfterLoad >= 0) {
    selectArticleByIndex(Math.min(selectAfterLoad, sortedArticles.length - 1));
    scrollActiveArticleIntoView();
    return;
  }

  if (isSidePanelOpen()) {
    if (preserveSelection && prevActiveArticleId != null) {
      const idx = sortedArticles.findIndex((a) => String(a?.id) === String(prevActiveArticleId));
      selectArticleByIndex(idx >= 0 ? idx : 0);
    } else {
      selectArticleByIndex(0);
    }
  } else if (preserveSelection && prevActiveArticleId != null) {
    const idx = sortedArticles.findIndex((a) => String(a?.id) === String(prevActiveArticleId));
    activeArticleIndex = idx >= 0 ? idx : -1;
    if (list && activeArticleIndex >= 0) {
      list.querySelectorAll('.article-reader-item').forEach((item) => {
        const itemIndex = parseInt(item.getAttribute('data-article-index'), 10);
        item.classList.toggle('active', itemIndex === activeArticleIndex);
      });
    }
  } else {
    activeArticleIndex = -1;
  }
}

function isSidePanelOpen() {
  return !!sidePanelOpen;
}

/** @deprecated 兼容旧调用，等同 isSidePanelOpen */
function isColumnsLayout() {
  return isSidePanelOpen();
}

function isSidePanelIframeTab() {
  return isSidePanelOpen() && sidePanelTab === 'iframe';
}

/** @deprecated 兼容旧调用，等同 isSidePanelIframeTab */
function isColumnsIframeLayout() {
  return isSidePanelIframeTab();
}

function isTitleOnlyLayout() {
  const list = document.getElementById('article-reader-list');
  return !!list && list.classList.contains('layout-title-only');
}

function readSidePanelOpenPref() {
  try {
    return localStorage.getItem(READER_SIDE_PANEL_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function saveSidePanelOpenPref(open) {
  try {
    localStorage.setItem(READER_SIDE_PANEL_OPEN_KEY, open ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function readSidePanelTabPref() {
  try {
    const tab = localStorage.getItem(READER_SIDE_PANEL_TAB_KEY);
    return tab === 'iframe' ? 'iframe' : 'body';
  } catch {
    return 'body';
  }
}

function saveSidePanelTabPref(tab) {
  try {
    localStorage.setItem(READER_SIDE_PANEL_TAB_KEY, tab === 'iframe' ? 'iframe' : 'body');
  } catch {
    /* ignore */
  }
}

function readSidePanelWidthPref() {
  try {
    const raw = localStorage.getItem(READER_SIDE_PANEL_WIDTH_KEY);
    if (!raw) return READER_SIDE_PANEL_WIDTH_DEFAULT;
    if (/^\d+(\.\d+)?%$/.test(raw) || /^\d+(\.\d+)?px$/.test(raw)) return raw;
  } catch {
    /* ignore */
  }
  return READER_SIDE_PANEL_WIDTH_DEFAULT;
}

function saveSidePanelWidthPref(width) {
  try {
    localStorage.setItem(READER_SIDE_PANEL_WIDTH_KEY, width);
  } catch {
    /* ignore */
  }
}

/** 已知会拒绝 iframe 嵌入的站点（X-Frame-Options / CSP frame-ancestors） */
const IFRAME_BLOCKED_HOST_SUFFIXES = [
  'zhihu.com',
  'bloomberg.com',
  'bloomberg.co.jp',
  'weibo.com',
  'weibo.cn',
  'toutiao.com',
  'x.com',
  'twitter.com',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'linkedin.com',
  'bilibili.com',
  'xiaohongshu.com',
  'douyin.com',
  'tiktok.com',
  'wsj.com',
  'ft.com',
  'nytimes.com',
  'reuters.com',
  'economist.com',
  'xueqiu.com',
  'caixin.com',
  'thepaper.cn',
  'jiemian.com',
  'sspai.com',
  'openai.com',
  'chatgpt.com',
  'baidu.com',
];

function getArticleUrlHostname(url) {
  try {
    return new URL(String(url || '').trim()).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isUrlLikelyIframeBlocked(url) {
  const host = getArticleUrlHostname(url);
  if (!host) return false;
  return IFRAME_BLOCKED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

function syncIframeEmbedFallback(article) {
  const wrap = document.getElementById('article-reader-detail-frame-wrap');
  const fallback = document.getElementById('article-reader-iframe-fallback');
  const openBtn = document.getElementById('article-reader-iframe-fallback-open');
  const bodyBtn = document.getElementById('article-reader-iframe-fallback-body');
  const detailFrame = document.getElementById('article-reader-detail-frame');
  if (!wrap || !fallback) return false;

  const url = String(article?.url || '').trim();
  const blocked = !!(url && isUrlLikelyIframeBlocked(url));
  wrap.classList.toggle('is-iframe-blocked', blocked);
  fallback.classList.toggle('hidden', !blocked);

  if (blocked) {
    if (detailFrame) {
      detailFrame.removeAttribute('src');
      sidePanelLastIframeUrl = '';
    }
    if (openBtn instanceof HTMLAnchorElement) {
      openBtn.href = url;
      openBtn.classList.remove('hidden');
    }
    if (bodyBtn instanceof HTMLButtonElement) {
      const hasBody =
        article?.fulltext_status === 'success' || !!String(article?.fulltext_html || '').trim();
      bodyBtn.classList.toggle('hidden', !hasBody);
    }
  }
  return blocked;
}

function resolveDefaultSidePanelTab(article) {
  if (sidePanelPreferTabOnce === 'body' || sidePanelPreferTabOnce === 'iframe') {
    const tab = sidePanelPreferTabOnce;
    sidePanelPreferTabOnce = null;
    return tab;
  }
  if (article && article.fulltext_status === 'success') return 'body';
  if (article && article.url) return 'iframe';
  return 'body';
}

function syncReaderSidePanelMenu() {
  const btn = document.getElementById('reader-side-panel-toggle');
  if (!btn) return;
  btn.setAttribute('aria-checked', sidePanelOpen ? 'true' : 'false');
  btn.classList.toggle('active', !!sidePanelOpen);
}

function syncSidePanelDomChrome() {
  const content = document.querySelector('.article-reader-content');
  const splitter = document.getElementById('article-reader-splitter');
  if (content) {
    content.classList.toggle('is-side-panel-open', !!sidePanelOpen);
    content.classList.remove('is-columns-layout', 'is-columns-iframe-layout');
    content.style.setProperty('--reader-side-panel-width', sidePanelWidth || READER_SIDE_PANEL_WIDTH_DEFAULT);
  }
  if (splitter) splitter.classList.toggle('hidden', !sidePanelOpen);
  syncReaderSidePanelMenu();
  syncSidePanelTabsDom();
}

function syncSidePanelTabsDom() {
  document.querySelectorAll('[data-side-panel-tab]').forEach((btn) => {
    const tab = btn.getAttribute('data-side-panel-tab');
    const active = tab === sidePanelTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const bodyPane = document.getElementById('article-reader-side-panel-body');
  const iframePane = document.getElementById('article-reader-side-panel-iframe');
  if (bodyPane) bodyPane.classList.toggle('hidden', sidePanelTab !== 'body');
  if (iframePane) iframePane.classList.toggle('hidden', sidePanelTab !== 'iframe');
}

async function setSidePanelTab(tab, options = {}) {
  const next = tab === 'iframe' ? 'iframe' : 'body';
  sidePanelTab = next;
  if (options.persist !== false) saveSidePanelTabPref(next);
  syncSidePanelTabsDom();
  const article =
    activeArticleIndex >= 0 && currentArticles[activeArticleIndex]
      ? currentArticles[activeArticleIndex]
      : null;
  updateSidePanel(article, { skipTabResolve: true });
  if (next === 'body' && article && article.fulltext_status === 'success') {
    const selectedId = article.id;
    await ensureArticleFulltextLoaded(article);
    if (currentArticles[activeArticleIndex]?.id === selectedId) {
      updateSidePanel(currentArticles[activeArticleIndex], { skipTabResolve: true });
    }
  }
}

function setSidePanelOpen(open, options = {}) {
  const next = !!open;
  const changed = next !== sidePanelOpen;
  sidePanelOpen = next;
  if (options.persist !== false) saveSidePanelOpenPref(next);
  if (options.tab === 'body' || options.tab === 'iframe') {
    sidePanelPreferTabOnce = options.tab;
    sidePanelTab = options.tab;
    if (options.persist !== false) saveSidePanelTabPref(options.tab);
  }
  syncSidePanelDomChrome();
  if (next) {
    if (!options.deferContent) {
      const article =
        activeArticleIndex >= 0 && currentArticles[activeArticleIndex]
          ? currentArticles[activeArticleIndex]
          : null;
      if (!article && currentArticles.length && options.selectFirst !== false) {
        void selectArticleByIndex(0);
      } else {
        updateSidePanel(article, { skipTabResolve: !!options.tab });
      }
    }
  } else {
    const detailFrame = document.getElementById('article-reader-detail-frame');
    if (detailFrame) {
      detailFrame.removeAttribute('src');
      sidePanelLastIframeUrl = '';
    }
  }
  if (changed) syncReaderPageEdgeZones();
  return sidePanelOpen;
}

function toggleReaderSidePanel() {
  return setSidePanelOpen(!sidePanelOpen);
}

window.toggleReaderSidePanel = toggleReaderSidePanel;
window.setReaderSidePanelOpen = setSidePanelOpen;
window.syncReaderSidePanelMenu = syncReaderSidePanelMenu;

function updateSidePanel(article, options = {}) {
  const detailTitle = document.getElementById('article-reader-detail-title');
  const detailDesc = document.getElementById('article-reader-detail-desc');
  const detailLink = document.getElementById('article-reader-detail-link');
  const detailFrame = document.getElementById('article-reader-detail-frame');
  if (!detailTitle || !detailDesc || !detailLink || !detailFrame) return;

  if (!options.skipTabResolve) {
    sidePanelTab = resolveDefaultSidePanelTab(article);
    saveSidePanelTabPref(sidePanelTab);
    syncSidePanelTabsDom();
  }

  if (!article) {
    detailTitle.textContent = '原文面板';
    detailDesc.textContent = '请选择左侧文章查看正文。';
    detailDesc.classList.add('is-empty-state');
    detailDesc.classList.remove('has-fulltext');
    detailLink.classList.add('hidden');
    detailFrame.removeAttribute('src');
    sidePanelLastIframeUrl = '';
    const toolbar = document.getElementById('article-reader-fulltext-toolbar');
    if (toolbar) toolbar.classList.add('hidden');
    setFulltextTranslateStatus('');
    syncIframeEmbedFallback(null);
    syncReaderDetailIframeHint(null);
    return;
  }

  detailTitle.textContent = getArticleDisplayTitle(article);
  const hasFulltextHtml = !!String(article.fulltext_html || '').trim();
  const toolbar = document.getElementById('article-reader-fulltext-toolbar');
  if (toolbar) toolbar.classList.toggle('hidden', !hasFulltextHtml);

  if (hasFulltextHtml) {
    const rendered = renderFulltextBodyHtml(article);
    detailDesc.innerHTML = rendered.html + (rendered.emptyHint || '');
    detailDesc.classList.add('has-fulltext');
    detailDesc.classList.remove('is-empty-state');
    syncFulltextTranslateChrome(article);
    if (sidePanelTab === 'body' && sidePanelOpen) {
      maybeAutoTranslateFulltext(article);
    }
  } else if (article.fulltext_status === 'pending') {
    detailDesc.textContent = '正文抓取中…完成后可在此阅读。也可切换到「原文」标签查看网页。';
    detailDesc.classList.add('is-empty-state');
    detailDesc.classList.remove('has-fulltext');
    syncFulltextTranslateChrome(article);
  } else if (article.fulltext_status === 'success') {
    detailDesc.textContent = '正在加载正文…';
    detailDesc.classList.add('is-empty-state');
    detailDesc.classList.remove('has-fulltext');
    syncFulltextTranslateChrome(article);
  } else {
    const fallback = sanitizeArticleHtml(getArticleDisplayDescription(article));
    if (fallback && !String(article.fulltext_html || '').trim()) {
      // description 可能是摘要 HTML；无 fulltext 时仍展示摘要，并提示可看原文
      detailDesc.innerHTML =
        fallback +
        '<p class="article-reader-side-panel-empty-hint">尚未抓取全文。可切换到「原文」标签，或等待正文抓取任务完成。</p>';
      detailDesc.classList.remove('has-fulltext');
      detailDesc.classList.add('is-empty-state');
    } else {
      detailDesc.textContent = '尚未抓取正文。可切换到「原文」标签查看网页，或在管理端触发正文抓取任务。';
      detailDesc.classList.add('is-empty-state');
      detailDesc.classList.remove('has-fulltext');
    }
    syncFulltextTranslateChrome(article);
  }

  if (article.url) {
    detailLink.href = article.url;
    detailLink.classList.remove('hidden');
    const blocked = syncIframeEmbedFallback(article);
    if (sidePanelTab === 'iframe' && sidePanelOpen && !blocked) {
      if (sidePanelLastIframeUrl !== article.url) {
        detailFrame.src = article.url;
        sidePanelLastIframeUrl = article.url;
      }
    }
  } else {
    detailLink.classList.add('hidden');
    syncIframeEmbedFallback(null);
    if (sidePanelLastIframeUrl) {
      detailFrame.removeAttribute('src');
      sidePanelLastIframeUrl = '';
    }
  }

  syncReaderDetailIframeHint(article);
}

function updateDetailPane(article) {
  updateSidePanel(article);
}

async function openSidePanelForArticle(index, tab) {
  if (!Number.isInteger(index) || index < 0 || index >= currentArticles.length) return;
  const preferred = tab === 'iframe' ? 'iframe' : 'body';
  sidePanelPreferTabOnce = preferred;
  setSidePanelOpen(true, { tab: preferred, deferContent: true });
  await selectArticleByIndex(index);
  const detail = document.getElementById('article-reader-detail');
  if (detail) detail.focus({ preventScroll: true });
}

function bindReaderSidePanelControls() {
  const closeBtn = document.getElementById('article-reader-side-panel-close');
  if (closeBtn && closeBtn.dataset.sidePanelBound !== '1') {
    closeBtn.dataset.sidePanelBound = '1';
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      setSidePanelOpen(false);
      focusReaderListFromDetail();
    });
  }

  const fallbackBodyBtn = document.getElementById('article-reader-iframe-fallback-body');
  if (fallbackBodyBtn && fallbackBodyBtn.dataset.sidePanelBound !== '1') {
    fallbackBodyBtn.dataset.sidePanelBound = '1';
    fallbackBodyBtn.addEventListener('click', () => {
      void setSidePanelTab('body');
    });
  }

  document.querySelectorAll('[data-fulltext-view]').forEach((btn) => {
    if (btn.dataset.fulltextViewBound === '1') return;
    btn.dataset.fulltextViewBound = '1';
    btn.addEventListener('click', () => {
      setFulltextViewMode(btn.getAttribute('data-fulltext-view') || 'zh');
    });
  });

  const translateBtn = document.getElementById('article-reader-fulltext-translate-btn');
  if (translateBtn && translateBtn.dataset.fulltextTranslateBound !== '1') {
    translateBtn.dataset.fulltextTranslateBound = '1';
    translateBtn.addEventListener('click', async () => {
      const article =
        activeArticleIndex >= 0 && currentArticles[activeArticleIndex]
          ? currentArticles[activeArticleIndex]
          : null;
      if (!article) {
        showMsg('请先选择文章', true);
        return;
      }
      if (!String(article.fulltext_html || '').trim()) {
        showMsg('请先抓取正文再翻译', true);
        return;
      }
      const force = article.fulltext_translation_status === 'success';
      await translateArticleFulltext(article, { force, auto: false });
    });
  }

  document.querySelectorAll('[data-side-panel-tab]').forEach((btn) => {
    if (btn.dataset.sidePanelBound === '1') return;
    btn.dataset.sidePanelBound = '1';
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-side-panel-tab');
      setSidePanelTab(tab === 'iframe' ? 'iframe' : 'body');
    });
  });

  const splitter = document.getElementById('article-reader-splitter');
  const content = document.querySelector('.article-reader-content');
  if (splitter && content && splitter.dataset.sidePanelBound !== '1') {
    splitter.dataset.sidePanelBound = '1';
    const onMove = (event) => {
      if (!sidePanelResizeState) return;
      const layout = document.querySelector('.article-reader-reading-layout');
      if (!layout) return;
      const rect = layout.getBoundingClientRect();
      const clientX = event.touches ? event.touches[0].clientX : event.clientX;
      const fromRight = rect.right - clientX;
      const min = READER_SIDE_PANEL_WIDTH_MIN_PX;
      const max = Math.max(min + 40, Math.floor(rect.width * READER_SIDE_PANEL_WIDTH_MAX_RATIO));
      const widthPx = Math.min(max, Math.max(min, fromRight - 5));
      sidePanelWidth = `${widthPx}px`;
      content.style.setProperty('--reader-side-panel-width', sidePanelWidth);
    };
    const onUp = () => {
      if (!sidePanelResizeState) return;
      sidePanelResizeState = null;
      content.classList.remove('is-side-panel-resizing');
      saveSidePanelWidthPref(sidePanelWidth);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onUp);
    };
    const onDown = (event) => {
      if (!sidePanelOpen) return;
      if (window.matchMedia && window.matchMedia('(max-width: 896px)').matches) return;
      event.preventDefault();
      sidePanelResizeState = { startX: event.touches ? event.touches[0].clientX : event.clientX };
      content.classList.add('is-side-panel-resizing');
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp);
    };
    splitter.addEventListener('mousedown', onDown);
    splitter.addEventListener('touchstart', onDown, { passive: false });
    splitter.addEventListener('keydown', (event) => {
      if (!sidePanelOpen) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const layout = document.querySelector('.article-reader-reading-layout');
      if (!layout) return;
      const rect = layout.getBoundingClientRect();
      let current = parseFloat(sidePanelWidth);
      if (String(sidePanelWidth).endsWith('%')) current = (current / 100) * rect.width;
      if (!Number.isFinite(current)) current = rect.width * 0.42;
      const delta = event.key === 'ArrowLeft' ? 24 : -24;
      const min = READER_SIDE_PANEL_WIDTH_MIN_PX;
      const max = Math.max(min + 40, Math.floor(rect.width * READER_SIDE_PANEL_WIDTH_MAX_RATIO));
      const widthPx = Math.min(max, Math.max(min, current + delta));
      sidePanelWidth = `${widthPx}px`;
      content.style.setProperty('--reader-side-panel-width', sidePanelWidth);
      saveSidePanelWidthPref(sidePanelWidth);
    });
  }
}

function initReaderSidePanel() {
  sidePanelWidth = readSidePanelWidthPref();
  sidePanelTab = readSidePanelTabPref();
  sidePanelOpen = readSidePanelOpenPref();
  fulltextViewMode = readFulltextViewModePref();
  bindReaderSidePanelControls();
  syncFulltextViewModeButtons();
  syncSidePanelDomChrome();
  if (sidePanelOpen) {
    const article =
      activeArticleIndex >= 0 && currentArticles[activeArticleIndex]
        ? currentArticles[activeArticleIndex]
        : null;
    updateSidePanel(article, { skipTabResolve: true });
  }
}

async function selectArticleByIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= currentArticles.length) return;
  activeArticleIndex = index;
  const list = document.getElementById('article-reader-list');
  if (list) {
    list.querySelectorAll('.article-reader-item').forEach((item) => {
      const itemIndex = parseInt(item.getAttribute('data-article-index'), 10);
      item.classList.toggle('active', itemIndex === activeArticleIndex);
    });
  }
  const article = currentArticles[activeArticleIndex];
  updateSidePanel(article);
  // 成功抓取过正文时按需拉 body（列表不含大字段）
  if (article && !article.fulltext_html && article.fulltext_status === 'success') {
    const selectedId = article.id;
    await ensureArticleFulltextLoaded(article);
    if (currentArticles[activeArticleIndex]?.id === selectedId) {
      updateSidePanel(currentArticles[activeArticleIndex], { skipTabResolve: true });
    }
  }
}

function bindArticleItemEvents() {
  const list = document.getElementById('article-reader-list');
  if (!list) return;
  list.querySelectorAll('.article-reader-favicon-cell--open-feed[data-feed-id]').forEach((favicon) => {
    const openFeed = (event) => {
      event.stopPropagation();
      event.preventDefault();
      const feedId = parseInt(favicon.getAttribute('data-feed-id'), 10);
      const feedTitle =
        favicon.getAttribute('data-feed-name') ||
        resolveFeedById(feedId)?.title ||
        '';
      selectFeedById(feedId, feedTitle);
    };
    favicon.addEventListener('click', openFeed);
    favicon.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      openFeed(event);
    });
  });
  list.querySelectorAll('[data-read-fulltext]').forEach((btn) => {
    btn.addEventListener('click', async (event) => {
      event.stopPropagation();
      event.preventDefault();
      hideArticleFulltextTip();
      const idx = parseInt(btn.getAttribute('data-read-fulltext'), 10);
      if (!Number.isFinite(idx) || !currentArticles[idx]) return;
      const article = currentArticles[idx];
      const hasFulltext =
        article.fulltext_status === 'success' || !!String(article.fulltext_html || '').trim();
      if (!hasFulltext) {
        showMsg('当前文章暂无正文', true);
        return;
      }
      const articleId = Number(article.id);
      if (Number.isFinite(articleId)) {
        markArticleReadLocalByIndex(idx);
        markArticleAsRead(articleId);
      }
      await openSidePanelForArticle(idx, 'body');
    });
  });
  list.querySelectorAll('[data-tag-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (event) => {
      event.stopPropagation();
      event.preventDefault();
      const tagId = Number(chip.getAttribute('data-tag-filter-id'));
      const tagName = chip.getAttribute('data-tag-name') || '';
      if (!Number.isFinite(tagId)) return;
      await selectTagFilter(tagId, tagName);
    });
  });
  list.querySelectorAll('[data-category-filter-id]').forEach((chip) => {
    chip.addEventListener('click', async (event) => {
      event.stopPropagation();
      event.preventDefault();
      const categoryId = Number(chip.getAttribute('data-category-filter-id'));
      const categoryName = chip.getAttribute('data-category-name') || '';
      if (!Number.isFinite(categoryId)) return;
      await selectCategoryFilter(categoryId, categoryName);
    });
  });
  list.querySelectorAll('[data-finance-kline-url]').forEach((chip) => {
    chip.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      openFinanceKlineFromChip(chip);
    });
  });
  list.querySelectorAll('.article-reader-like-btn-inline').forEach((likeBtn) => {
    if (likeBtn.hasAttribute('data-article-action-menu')) return;
    likeBtn.addEventListener('click', async (event) => {
      event.stopPropagation();
      const idx = parseInt(likeBtn.getAttribute('data-article-like-toggle'), 10);
      if (!Number.isFinite(idx) || !currentArticles[idx]) return;
      const article = currentArticles[idx];
      const articleId = Number(article.id);
      if (!Number.isFinite(articleId)) return;
      const nextLiked = !article.is_liked;
      const ok = await toggleArticleLike(articleId, nextLiked);
      if (!ok) return;
      article.is_liked = nextLiked;
      if (activeScope === 'liked' && !nextLiked) {
        await loadArticles();
        await refreshQuickScopeCounts();
        return;
      }
      likeBtn.classList.toggle('active', nextLiked);
      likeBtn.textContent = nextLiked ? '★' : '☆';
      likeBtn.setAttribute('aria-label', nextLiked ? '取消喜欢' : '标记喜欢');
      await refreshQuickScopeCounts();
    });
  });
  list.querySelectorAll('[data-article-action-menu]').forEach((actionBtn) => {
    actionBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      const idx = parseInt(actionBtn.getAttribute('data-article-action-menu'), 10);
      if (!Number.isFinite(idx)) return;
      if (articleActionMenuState.index === idx) {
        closeArticleActionMenu();
        return;
      }
      openArticleActionMenu(actionBtn, idx);
    });
  });
  list.querySelectorAll('.article-reader-item').forEach((item) => {
    item.addEventListener('click', (event) => {
      // 操作按钮/链接已自行 stopPropagation；此处只处理整行选中
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          'button, a, [data-tag-filter-id], [data-category-filter-id], [data-finance-kline-url], [data-article-like-toggle], [data-article-action-menu], [data-read-fulltext], .article-reader-favicon-cell--open-feed',
        )
      ) {
        return;
      }
      const idx = parseInt(item.getAttribute('data-article-index'), 10);
      if (!Number.isFinite(idx)) return;
      const article = currentArticles[idx];
      const articleId = article ? Number(article.id) : NaN;

      if (article && Number.isFinite(articleId)) {
        markArticleReadLocalByIndex(idx);
        markArticleAsRead(articleId);
      }
      // 点击标题：默认打开外部原文链接
      const clickedTitle =
        event.target instanceof HTMLElement &&
        event.target.closest('.article-reader-item-title');
      if (clickedTitle) {
        const url = String(article?.url || '').trim();
        if (url) {
          window.open(url, '_blank', 'noopener,noreferrer');
        } else {
          showMsg('当前文章无原文链接', true);
        }
        return;
      }
      // 原文面板打开时：点行即选中并刷新右侧内容（含仅标题布局）
      if (isSidePanelOpen()) {
        void selectArticleByIndex(idx);
        return;
      }
      if (isTitleOnlyLayout()) {
        // 无简介时不展开，避免空描述 margin 把行高撑高
        if (item.querySelector('.article-reader-item-inline-summary')) {
          item.classList.toggle('is-title-expanded');
        }
        return;
      }
      activeArticleIndex = idx;
    });
  });
  scheduleHydrateFinanceChipQuotes(list);
}

async function loadArticles(options = {}) {
  if (bulletinActive) return;
  const silent = !!options.silent;
  const headers = authHeaders();
  const authMsg = document.getElementById('article-reader-auth-msg');
  const loading = document.getElementById('article-reader-loading');
  const readingLayout = document.querySelector('.article-reader-reading-layout');
  const list = document.getElementById('article-reader-list');
  const prevScrollTop = silent ? (readingLayout?.scrollTop || list?.scrollTop || 0) : 0;
  const selectAfterLoad = options.selectAfterLoad;
  const prevActiveArticleId =
    silent && !selectAfterLoad && activeArticleIndex >= 0 && currentArticles[activeArticleIndex]
      ? currentArticles[activeArticleIndex].id
      : null;
  if (!headers) { redirectToLogin(); return; }
  authMsg.classList.add('hidden');
  const topLevel = loadArticlesDepth === 0;
  if (topLevel && !silent) loading.classList.remove('hidden');
  if (!silent) showMsg('');
  loadArticlesDepth += 1;

  try {
    if (!activeFeedId && !activeGroupId) {
      articleTotalCount = 0;
      renderArticles([]);
      const nav = document.getElementById('article-reader-pagination');
      if (nav) {
        nav.classList.add('hidden');
        nav.innerHTML = '';
      }
      return;
    }

    const keyword = articleSearchKeyword();
    const searchMode = !!keyword;

    let attempt = 0;
    while (attempt < 4) {
      attempt += 1;
      const params = new URLSearchParams();
      if (searchMode) {
        // 搜索时忽略今天/标签/类别等筛选，在当前 Feed/分组范围内全库匹配
        const isGroupMode = !!activeGroupId;
        if (isGroupMode) {
          if (String(activeGroupId) === 'ungrouped') {
            params.set('ungrouped', '1');
          } else {
            const gid = Number(activeGroupId);
            if (Number.isFinite(gid)) params.set('groupId', String(gid));
          }
        } else if (activeFeedId != null && activeFeedId !== ALL_FEED_ID) {
          params.set('feedId', String(activeFeedId));
        }
        params.set('scope', 'all');
        params.set('q', keyword);
      } else {
        applyArticleScopeQueryParams(params);
      }
      params.set('limit', String(articlePageSize));
      params.set('offset', String((articleListPage - 1) * articlePageSize));

      const res = await fetch(`${API_BASE_URL}/feed-subscriptions/articles?${params.toString()}`, { headers });
      if (res.status === 401) { redirectToLogin(); return; }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载文章失败');

      let articles = Array.isArray(data.articles) ? data.articles : [];
      let total = Number(data.total);
      if (!Number.isFinite(total)) total = articles.length;

      if (!searchMode && total > 0) {
        const totalPages = Math.max(1, Math.ceil(total / articlePageSize));
        if (articleListPage > totalPages) {
          articleListPage = totalPages;
          continue;
        }
      }

      articleTotalCount = total;
      renderArticles(articles, {
        preserveSelection: silent && !selectAfterLoad,
        prevActiveArticleId,
        selectAfterLoad,
      });
      renderArticlePaginationBar(total, articleListPage, articlePageSize, { searchMode });
      ensureArticleReaderPaginationEvents();
      if (silent) {
        if (readingLayout) readingLayout.scrollTop = prevScrollTop;
        else if (list) list.scrollTop = prevScrollTop;
      }
      break;
    }
  } catch (error) {
    if (!silent) showMsg(error.message || '加载文章失败', true);
    articleTotalCount = 0;
    const nav = document.getElementById('article-reader-pagination');
    if (nav) {
      nav.classList.add('hidden');
      nav.innerHTML = '';
    }
  } finally {
    loadArticlesDepth -= 1;
    if (loadArticlesDepth === 0) loading.classList.add('hidden');
  }
}

window.articleReaderOnSearchInput = () => {
  resetArticleListPage();
  loadArticles();
};

// ========== 语音朗读 ==========
var voiceAudioCtx = null;
var voicePlaying = false;
var voiceAbortCtrl = null;
var voiceAudioEl = null;
var voiceAudioObjectUrl = null;
var voicePaused = false;
var voiceOverlayEl = null;
var voiceSeekDragging = false;
var voiceAwaitingUserPlay = false;
var VOICE_SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

function formatVoiceTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  var m = Math.floor(seconds / 60);
  var s = Math.floor(seconds % 60);
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function updateVoiceSeekBar() {
  if (!voiceAudioEl || !voiceOverlayEl || voiceOverlayEl.style.display === 'none') return;
  var seekBar = document.getElementById('voice-reader-seek-bar');
  if (!seekBar) return;
  var dur = voiceAudioEl.duration;
  var cur = voiceAudioEl.currentTime;
  if (!Number.isFinite(dur) || dur <= 0) return;
  if (!voiceSeekDragging) {
    seekBar.max = dur;
    seekBar.value = cur;
  }
  var curLabel = document.getElementById('voice-reader-time-current');
  var durLabel = document.getElementById('voice-reader-time-duration');
  if (curLabel) curLabel.textContent = formatVoiceTime(cur);
  if (durLabel) durLabel.textContent = formatVoiceTime(dur);
}

function ensureVoiceOverlay() {
  if (voiceOverlayEl) return voiceOverlayEl;

  var mask = document.createElement('div');
  mask.id = 'voice-reader-overlay';
  mask.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.42);display:flex;align-items:center;justify-content:center;z-index:100000;';

  var panel = document.createElement('div');
  panel.style.cssText = 'background:#fff;border-radius:12px;padding:20px 24px;box-shadow:0 18px 50px rgba(15,23,42,0.28);min-width:280px;max-width:min(480px,calc(100vw-32px));text-align:center;';

  var msgEl = document.createElement('p');
  msgEl.id = 'voice-reader-overlay-msg';
  msgEl.style.cssText = 'margin:0 0 16px;font-size:0.95rem;color:#1f3344;line-height:1.5;max-height:160px;overflow:auto;word-break:break-word;';

  var btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;gap:10px;justify-content:center;';

  var pauseBtn = document.createElement('button');
  pauseBtn.id = 'voice-reader-pause-btn';
  pauseBtn.type = 'button';
  pauseBtn.style.cssText = 'border:1px solid #d0d7de;background:#fff;color:#1f3344;border-radius:8px;padding:8px 18px;cursor:pointer;font-size:0.9rem;display:inline-flex;align-items:center;gap:6px;';
  pauseBtn.innerHTML = '<i data-lucide="pause"></i><span>暂停</span>';

  var stopBtn = document.createElement('button');
  stopBtn.id = 'voice-reader-stop-btn';
  stopBtn.type = 'button';
  stopBtn.style.cssText = 'border:1px solid #cf222e;background:#cf222e;color:#fff;border-radius:8px;padding:8px 18px;cursor:pointer;font-size:0.9rem;display:inline-flex;align-items:center;gap:6px;';
  stopBtn.innerHTML = '<i data-lucide="square"></i><span>停止</span>';

  btnRow.appendChild(pauseBtn);
  btnRow.appendChild(stopBtn);

  var seekRow = document.createElement('div');
  seekRow.style.cssText = 'margin-top:14px;display:flex;align-items:center;gap:8px;';

  var timeCurrent = document.createElement('span');
  timeCurrent.id = 'voice-reader-time-current';
  timeCurrent.style.cssText = 'font-size:0.78rem;color:#7a8794;min-width:38px;text-align:right;font-variant-numeric:tabular-nums;';
  timeCurrent.textContent = '0:00';

  var seekBar = document.createElement('input');
  seekBar.id = 'voice-reader-seek-bar';
  seekBar.type = 'range';
  seekBar.min = '0';
  seekBar.max = '100';
  seekBar.value = '0';
  seekBar.step = '0.1';
  seekBar.style.cssText = 'flex:1;min-width:0;height:6px;accent-color:#0969da;cursor:pointer;';

  var timeDuration = document.createElement('span');
  timeDuration.id = 'voice-reader-time-duration';
  timeDuration.style.cssText = 'font-size:0.78rem;color:#7a8794;min-width:38px;font-variant-numeric:tabular-nums;';
  timeDuration.textContent = '0:00';

  seekRow.appendChild(timeCurrent);
  seekRow.appendChild(seekBar);
  seekRow.appendChild(timeDuration);

  panel.appendChild(msgEl);
  panel.appendChild(btnRow);
  panel.appendChild(seekRow);
  mask.appendChild(panel);

  seekBar.addEventListener('input', function () {
    voiceSeekDragging = true;
    var curLabel = document.getElementById('voice-reader-time-current');
    if (curLabel) curLabel.textContent = formatVoiceTime(Number(seekBar.value));
  });

  seekBar.addEventListener('change', function () {
    voiceSeekDragging = false;
    if (voiceAudioEl && Number.isFinite(Number(seekBar.value))) {
      voiceAudioEl.currentTime = Number(seekBar.value);
    }
  });

  seekBar.addEventListener('pointerdown', function () {
    voiceSeekDragging = true;
  });

  seekBar.addEventListener('pointerup', function () {
    voiceSeekDragging = false;
    if (voiceAudioEl && Number.isFinite(Number(seekBar.value))) {
      voiceAudioEl.currentTime = Number(seekBar.value);
    }
  });

  pauseBtn.addEventListener('click', function () {
    if (voicePaused) {
      resumeVoiceRead();
    } else {
      pauseVoiceRead();
    }
  });

  stopBtn.addEventListener('click', function () {
    stopVoiceRead();
  });

  document.body.appendChild(mask);
  voiceOverlayEl = mask;
  return mask;
}

function showVoiceOverlay(message) {
  var overlay = ensureVoiceOverlay();
  var msgEl = document.getElementById('voice-reader-overlay-msg');
  if (msgEl) msgEl.textContent = message;
  var seekBar = document.getElementById('voice-reader-seek-bar');
  if (seekBar) {
    seekBar.value = '0';
    seekBar.max = '100';
  }
  var curLabel = document.getElementById('voice-reader-time-current');
  var durLabel = document.getElementById('voice-reader-time-duration');
  if (curLabel) curLabel.textContent = '0:00';
  if (durLabel) durLabel.textContent = '0:00';
  voiceSeekDragging = false;
  overlay.style.display = 'flex';
}

function hideVoiceOverlay() {
  if (voiceOverlayEl) {
    voiceOverlayEl.style.display = 'none';
  }
  voiceSeekDragging = false;
}

function updatePauseBtnState(paused) {
  var btn = document.getElementById('voice-reader-pause-btn');
  if (!btn) return;
  var span = btn.querySelector('span');
  var icon = btn.querySelector('i');
  if (paused) {
    if (icon) icon.setAttribute('data-lucide', 'play');
    if (span) span.textContent = '播放';
  } else {
    if (icon) icon.setAttribute('data-lucide', 'pause');
    if (span) span.textContent = '暂停';
  }
  if (typeof window.refreshLucideIcons === 'function') window.refreshLucideIcons();
}

function pauseVoiceRead() {
  if (voiceAudioEl) {
    voiceAudioEl.pause();
    voicePaused = true;
    updatePauseBtnState(true);
    showMsg('已暂停朗读', false);
    var msgEl = document.getElementById('voice-reader-overlay-msg');
    if (msgEl) msgEl.textContent = '已暂停朗读 — 点击播放继续';
  }
}

function prepareVoiceAudioElement() {
  if (!voiceAudioEl) voiceAudioEl = new Audio();
  voiceAudioEl.muted = false;
  voiceAudioEl.defaultMuted = false;
  voiceAudioEl.volume = 1;
  return voiceAudioEl;
}

function unlockVoiceAudioPlayback() {
  try {
    var AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioContextCtor) {
      if (!voiceAudioCtx || voiceAudioCtx.state === 'closed') {
        voiceAudioCtx = new AudioContextCtor();
      }
      if (voiceAudioCtx.state === 'suspended') {
        voiceAudioCtx.resume().catch(function () {});
      }
    }
  } catch (e) {}

  try {
    var unlockAudio = new Audio(VOICE_SILENT_WAV);
    unlockAudio.volume = 0.01;
    unlockAudio.play().catch(function () {});
    prepareVoiceAudioElement();
  } catch (e) {}
}

function clearVoiceAudioObjectUrl() {
  if (!voiceAudioObjectUrl) return;
  try { URL.revokeObjectURL(voiceAudioObjectUrl); } catch (e) {}
  voiceAudioObjectUrl = null;
}

function resumeVoiceRead() {
  if (!voiceAudioEl) return;
  prepareVoiceAudioElement();
  voiceAudioEl.play().then(function () {
    voicePaused = false;
    voiceAwaitingUserPlay = false;
    updatePauseBtnState(false);
    showMsg('正在朗读…', false);
    var msgEl = document.getElementById('voice-reader-overlay-msg');
    if (msgEl) msgEl.textContent = '正在朗读…';
  }).catch(function (err) {
    console.error('Voice resume error:', err);
    showMsg(err && err.message ? err.message : '播放失败，请再次点击播放', true);
  });
}

var VOICE_TTS_SPEED = 1.2;
var VOICE_TTS_MAX_CHARS = 800;

function getVoiceTtsApiUrl() {
  if (typeof TTS_API_BASE_URL !== 'undefined' && TTS_API_BASE_URL) {
    return String(TTS_API_BASE_URL).replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && window.location.hostname) {
    return window.location.protocol + '//' + window.location.hostname + ':52492';
  }
  return 'http://127.0.0.1:52492';
}

function splitTextForVoiceTts(text, maxChars) {
  var limit = maxChars || VOICE_TTS_MAX_CHARS;
  var parts = String(text || '').split('\n').map(function (line) {
    return line.trim();
  }).filter(Boolean);
  if (!parts.length) return [];

  var chunks = [];
  var current = '';
  for (var i = 0; i < parts.length; i++) {
    var piece = parts[i];
    var next = current ? current + '，\n' + piece : piece;
    if (next.length > limit && current) {
      chunks.push(current);
      current = piece;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function collectTitlesForVoice() {
  var articles = currentArticles;
  if (!articles || !articles.length) return '';
  var seen = {};
  var titles = [];
  for (var i = 0; i < articles.length; i++) {
    var t = String(articles[i].title || '').trim();
    if (t && !seen[t]) {
      seen[t] = true;
      titles.push(t);
    }
  }
  if (!titles.length) return '';
  return titles.join('，\n');
}

function showCopyToast(message, isError) {
  var toast = document.getElementById('copy-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'copy-toast';
    toast.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:100000;padding:10px 22px;border-radius:10px;font-size:0.9rem;line-height:1.4;pointer-events:none;opacity:0;transition:opacity 0.25s ease;white-space:nowrap;';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.style.background = isError ? '#cf222e' : '#1f3344';
  toast.style.color = '#fff';
  toast.style.boxShadow = isError ? '0 8px 28px rgba(207,34,46,0.35)' : '0 8px 28px rgba(15,23,42,0.35)';
  toast.style.opacity = '1';
  clearTimeout(toast._timer);
  toast._timer = setTimeout(function () {
    toast.style.opacity = '0';
  }, 2000);
}

function collectCurrentPageTitles() {
  var articles = Array.isArray(currentArticles) ? currentArticles : [];
  var titles = [];
  var seen = {};
  for (var i = 0; i < articles.length; i++) {
    var a = articles[i];
    var t = '';
    try {
      t = typeof getArticleDisplayTitle === 'function' ? getArticleDisplayTitle(a) : '';
    } catch (e) {
      t = '';
    }
    if (!t) t = String((a && (a.title_zh || a.title)) || '').trim();
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    var key = t.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    titles.push(t);
  }
  return titles;
}

/** RSS 摘要纯文本（不把已爬取正文当摘要，避免与 fulltext 重复） */
function getArticleInsightSummaryText(article) {
  var a = article || {};
  var raw = '';
  try {
    if (typeof isFeedShowingOriginal === 'function' && isFeedShowingOriginal(getArticleFeedId(a))) {
      raw = a.description || a.content || '';
    } else {
      raw = a.description_zh || a.description || a.content || '';
    }
  } catch (e) {
    raw = a.description_zh || a.description || a.content || '';
  }
  var text = typeof stripHtmlTags === 'function'
    ? stripHtmlTags(raw)
    : String(raw || '').replace(/<[^>]+>/g, ' ');
  return String(text || '').replace(/\s+/g, ' ').trim();
}

/** 已爬取正文纯文本；优先中文译文 */
function getArticleInsightFulltextPlain(article) {
  var a = article || {};
  var zh = String(a.fulltext_html_zh || '').trim();
  if (zh && String(a.fulltext_translation_status || '') === 'success') {
    var zhText = typeof stripHtmlTags === 'function' ? stripHtmlTags(zh) : zh.replace(/<[^>]+>/g, ' ');
    return String(zhText || '').replace(/\s+/g, ' ').trim();
  }
  var en = String(a.fulltext_html || '').trim();
  if (!en) return '';
  var enText = typeof stripHtmlTags === 'function' ? stripHtmlTags(en) : en.replace(/<[^>]+>/g, ' ');
  return String(enText || '').replace(/\s+/g, ' ').trim();
}

function buildInsightItemFromArticle(article) {
  var a = article || {};
  var t = '';
  try {
    t = typeof getArticleDisplayTitle === 'function' ? getArticleDisplayTitle(a) : '';
  } catch (e) {
    t = '';
  }
  if (!t) t = String(a.title_zh || a.title || '').trim();
  t = String(t || '').replace(/\s+/g, ' ').trim();
  if (!t) return null;

  var summary = getArticleInsightSummaryText(a);
  if (summary.length > 280) summary = summary.slice(0, 280) + '…';
  var source = String(a.feed_title || a.source || a.author || '').trim();
  if (source.length > 80) source = source.slice(0, 80) + '…';
  var fulltext = getArticleInsightFulltextPlain(a);
  if (fulltext.length > 5000) fulltext = fulltext.slice(0, 5000) + '…';

  var entry = { title: t };
  if (summary) entry.summary = summary;
  if (source) entry.source = source;
  if (fulltext) entry.fulltext = fulltext;
  return entry;
}

/** 为已标记爬取成功但尚未加载大字段的文章补拉正文 */
async function ensureInsightFulltextsLoaded(articles) {
  var list = Array.isArray(articles) ? articles : [];
  var need = list.filter(function (a) {
    if (!a || !a.id) return false;
    if (String(a.fulltext_html || '').trim()) return false;
    return a.fulltext_status === 'success';
  });
  if (!need.length) return;

  var concurrency = 6;
  var idx = 0;
  async function worker() {
    while (idx < need.length) {
      var cur = need[idx++];
      try {
        await ensureArticleFulltextLoaded(cur);
      } catch (e) {
        /* ignore single failure */
      }
    }
  }
  var workers = [];
  for (var w = 0; w < Math.min(concurrency, need.length); w++) {
    workers.push(worker());
  }
  await Promise.all(workers);
}

/**
 * 收集当前页配方上下文。
 * 若文章已爬取正文，会先补拉并附带 fulltext 字段提交给 AI。
 */
async function collectCurrentPageInsightItems() {
  var articles = Array.isArray(currentArticles) ? currentArticles : [];
  try {
    await ensureInsightFulltextsLoaded(articles);
  } catch (e) {
    console.warn('ensureInsightFulltextsLoaded failed', e);
  }
  var items = [];
  var seen = {};
  for (var i = 0; i < articles.length; i++) {
    var entry = buildInsightItemFromArticle(articles[i]);
    if (!entry || !entry.title) continue;
    var key = entry.title.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    items.push(entry);
  }
  return items;
}

async function buildInsightItemFromArticleAsync(article) {
  if (!article) return null;
  if (article.fulltext_status === 'success' && !String(article.fulltext_html || '').trim()) {
    try {
      await ensureArticleFulltextLoaded(article);
    } catch (e) {
      /* ignore */
    }
  }
  return buildInsightItemFromArticle(article);
}

function getCurrentAiScopeLabel() {
  var titleEl = document.querySelector('#article-reader-current-feed .current-feed-text');
  var label = titleEl ? String(titleEl.textContent || '').trim() : '';
  if (label) return label;
  if (activeFeedTitle) return String(activeFeedTitle);
  return '当前阅读列表';
}

function closeReaderAiMenu() {
  var menu = document.getElementById('reader-ai-menu');
  var btn = document.getElementById('reader-ai-menu-btn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

var readerAiRecipesCache = null;
var readerAiRecipesLoading = null;

async function fetchInsightRecipes(force) {
  if (!force && Array.isArray(readerAiRecipesCache)) return readerAiRecipesCache;
  if (!force && readerAiRecipesLoading) return readerAiRecipesLoading;
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return [];
  }
  readerAiRecipesLoading = (async function () {
    var res = await fetch(API_BASE_URL + '/ai/recipes', { headers: headers });
    var data = await res.json().catch(function () { return {}; });
    if (res.status === 401) {
      redirectToLogin();
      return [];
    }
    if (!res.ok) throw new Error((data && data.error) || '加载配方失败');
    readerAiRecipesCache = Array.isArray(data.recipes) ? data.recipes : [];
    return readerAiRecipesCache;
  })();
  try {
    return await readerAiRecipesLoading;
  } finally {
    readerAiRecipesLoading = null;
  }
}

function renderReaderAiMenuRecipes(recipes) {
  var host = document.getElementById('reader-ai-menu-recipes');
  if (!host) return;
  var enabled = (Array.isArray(recipes) ? recipes : []).filter(function (r) {
    return r && r.enabled !== false;
  });
  if (!enabled.length) {
    host.innerHTML = '<div class="article-reader-layout-menu-section-title">暂无启用配方</div>';
    return;
  }
  host.innerHTML = enabled.map(function (r) {
    var name = escapeHtml(String(r.name || '未命名配方'));
    var desc = escapeHtml(String(r.description || ''));
    var id = Number(r.id);
    return (
      '<button type="button" class="article-reader-layout-option" data-ai-recipe-id="' +
      id +
      '" role="menuitem" title="' +
      desc +
      '">' +
      name +
      '</button>'
    );
  }).join('');
}

function positionReaderToolbarMenu(menu, btn) {
  if (!menu || !btn) return;
  var rect = btn.getBoundingClientRect();
  var pad = 8;
  var gap = 6;
  menu.style.position = 'fixed';
  menu.style.right = 'auto';
  menu.style.bottom = 'auto';
  // 先放到视口外可测尺寸，避免 absolute 的 right:0 残留干扰
  menu.style.left = '0px';
  menu.style.top = '0px';
  var menuWidth = menu.offsetWidth || 160;
  var menuHeight = menu.offsetHeight || 120;
  // 优先左对齐按钮；右侧溢出则改为右对齐按钮
  var left = rect.left;
  if (left + menuWidth > window.innerWidth - pad) {
    left = rect.right - menuWidth;
  }
  left = Math.max(pad, Math.min(left, window.innerWidth - menuWidth - pad));
  var top = rect.bottom + gap;
  if (top + menuHeight > window.innerHeight - pad) {
    top = Math.max(pad, rect.top - menuHeight - gap);
  }
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  menu.style.zIndex = '280';
}

async function openReaderAiMenu() {
  var menu = document.getElementById('reader-ai-menu');
  var btn = document.getElementById('reader-ai-menu-btn');
  if (!menu || !btn) return;
  // 关闭其它工具栏菜单，避免叠层
  if (typeof closeReaderToolbarMenusExcept === 'function') {
    closeReaderToolbarMenusExcept('reader-ai-menu');
  } else {
    var layoutMenu = document.getElementById('reader-layout-menu');
    var settingsMenu = document.getElementById('reader-settings-menu');
    var sortMenu = document.getElementById('reader-sort-menu');
    if (layoutMenu) layoutMenu.classList.add('hidden');
    if (settingsMenu) settingsMenu.classList.add('hidden');
    if (sortMenu) sortMenu.classList.add('hidden');
  }
  var layoutBtn = document.getElementById('reader-layout-btn');
  var settingsBtn = document.getElementById('reader-settings-btn');
  var sortBtn = document.getElementById('reader-sort-menu-btn');
  if (layoutBtn) layoutBtn.setAttribute('aria-expanded', 'false');
  if (settingsBtn) settingsBtn.setAttribute('aria-expanded', 'false');
  if (sortBtn) sortBtn.setAttribute('aria-expanded', 'false');
  menu.classList.remove('hidden');
  btn.setAttribute('aria-expanded', 'true');
  positionReaderToolbarMenu(menu, btn);
  refreshAiDigestBadge();
  refreshAiScheduleBadge();
  try {
    var recipes = await fetchInsightRecipes(false);
    renderReaderAiMenuRecipes(recipes);
    positionReaderToolbarMenu(menu, btn);
  } catch (err) {
    var host = document.getElementById('reader-ai-menu-recipes');
    if (host) {
      host.innerHTML =
        '<div class="article-reader-layout-menu-section-title">' +
        escapeHtml((err && err.message) || '加载配方失败') +
        '</div>';
    }
    positionReaderToolbarMenu(menu, btn);
  }
}

function closeReaderAiInsightOverlay() {
  var overlay = document.getElementById('reader-ai-insight-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
}

function renderInlineMarkdown(text) {
  var s = escapeHtml(String(text || ''));
  // 行内代码优先，避免被加粗规则误伤
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
  return s;
}

/** 轻量 Markdown → HTML（标题/列表/引用/代码/段落），文本均经 escape */
function renderSimpleMarkdown(md) {
  var raw = String(md || '').replace(/\r\n/g, '\n').trim();
  if (!raw) return '';
  var lines = raw.split('\n');
  var html = [];
  var inUl = false;
  var inOl = false;
  var inCode = false;
  var codeLines = [];
  var para = [];

  function closeLists() {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  }

  function flushPara() {
    if (!para.length) return;
    html.push('<p>' + renderInlineMarkdown(para.join(' ')) + '</p>');
    para = [];
  }

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];

    if (inCode) {
      if (/^```/.test(line)) {
        html.push('<pre><code>' + escapeHtml(codeLines.join('\n')) + '</code></pre>');
        codeLines = [];
        inCode = false;
      } else {
        codeLines.push(line);
      }
      continue;
    }

    if (/^```/.test(line)) {
      flushPara();
      closeLists();
      inCode = true;
      codeLines = [];
      continue;
    }

    if (/^\s*$/.test(line)) {
      flushPara();
      closeLists();
      continue;
    }

    if (/^---+$/.test(line.trim()) || /^\*\*\*+$/.test(line.trim())) {
      flushPara();
      closeLists();
      html.push('<hr>');
      continue;
    }

    var heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushPara();
      closeLists();
      var level = heading[1].length;
      html.push('<h' + level + '>' + renderInlineMarkdown(heading[2]) + '</h' + level + '>');
      continue;
    }

    var bq = line.match(/^>\s?(.*)$/);
    if (bq) {
      flushPara();
      closeLists();
      html.push('<blockquote><p>' + renderInlineMarkdown(bq[1]) + '</p></blockquote>');
      continue;
    }

    var ul = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ul) {
      flushPara();
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul>');
        inUl = true;
      }
      html.push('<li>' + renderInlineMarkdown(ul[1]) + '</li>');
      continue;
    }

    var ol = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (ol) {
      flushPara();
      if (inUl) {
        html.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        html.push('<ol>');
        inOl = true;
      }
      html.push('<li>' + renderInlineMarkdown(ol[2]) + '</li>');
      continue;
    }

    closeLists();
    para.push(line.trim());
  }

  if (inCode) {
    html.push('<pre><code>' + escapeHtml(codeLines.join('\n')) + '</code></pre>');
  }
  flushPara();
  closeLists();
  return html.join('');
}

var readerAiInsightState = {
  recipeId: null,
  label: '',
  scopeKey: '',
  scopeLabel: '',
  runDay: '',
  items: null,
  runs: [],
  currentRunId: null,
  loading: false,
};

function getLocalRunDay() {
  var d = new Date();
  var y = d.getFullYear();
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function buildInsightScopeKey(options) {
  var opts = options || {};
  if (opts.scope_key) return String(opts.scope_key).slice(0, 191);

  if (opts.articleId != null && Number.isFinite(Number(opts.articleId))) {
    return 'article:' + Number(opts.articleId);
  }

  var parts = [];
  if (activeScope === 'tag' && activeTagId != null) {
    parts.push('tag:' + Number(activeTagId));
  } else if (activeScope === 'category' && activeCategoryId != null) {
    parts.push('category:' + Number(activeCategoryId));
  } else if (activeScope === 'liked') {
    parts.push('liked');
  } else if (activeScope === 'today') {
    parts.push(activeUnreadOnly ? 'day:today+unread' : 'day:today');
  } else if (activeGroupId != null && String(activeGroupId) && activeFeedId == null) {
    parts.push('group:' + String(activeGroupId));
  } else if (activeFeedId && activeFeedId !== ALL_FEED_ID) {
    parts.push('feed:' + String(activeFeedId));
  } else {
    parts.push('all');
  }

  // 主题/分类下仍可能叠今天筛选
  if (activeScope !== 'today' && activeUnreadOnly) {
    parts.push('unread');
  }
  return parts.join('|').slice(0, 191);
}

function formatInsightRunTime(iso) {
  try {
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso || '');
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    var ss = String(d.getSeconds()).padStart(2, '0');
    return hh + ':' + mm + ':' + ss;
  } catch (e) {
    return String(iso || '');
  }
}

function insightRunToPayload(run, extra) {
  var r = run || {};
  var out = {
    mode_label: r.mode_label || r.recipe_name_snapshot || readerAiInsightState.label || 'AI 分析',
    content: r.content || '',
    model: r.model || '',
    prompt_version: r.prompt_version || '',
    title_count: r.title_count,
    run_id: r.id || r.run_id || null,
    created_at: r.created_at || '',
    cached: r.cached === true || (extra && extra.cached === true),
    scope_key: r.scope_key || readerAiInsightState.scopeKey,
    scope_label: r.scope_label || readerAiInsightState.scopeLabel,
    run_day: r.run_day || readerAiInsightState.runDay,
  };
  if (extra && extra.cached === false) out.cached = false;
  return out;
}

function syncInsightVersionSelect(selectedRunId) {
  var select = document.getElementById('reader-ai-insight-version');
  if (!select) return;
  var runs = Array.isArray(readerAiInsightState.runs) ? readerAiInsightState.runs : [];
  if (!runs.length) {
    select.innerHTML = '<option value="">暂无历史版本</option>';
    select.disabled = true;
    return;
  }
  select.disabled = false;
  select.innerHTML = runs.map(function (r) {
    var id = Number(r.id);
    var label = formatInsightRunTime(r.created_at) + ' · ' + (r.title_count != null ? r.title_count : '?') + ' 条';
    return '<option value="' + id + '">' + escapeHtml(label) + '</option>';
  }).join('');
  var pick = selectedRunId != null ? String(selectedRunId) : String(runs[0].id);
  select.value = pick;
  readerAiInsightState.currentRunId = Number(pick);
}

async function loadInsightRunHistory(recipeId, scopeKey, runDay) {
  var headers = authHeaders();
  if (!headers) return [];
  var qs =
    '?scope_key=' + encodeURIComponent(scopeKey || '') +
    '&run_day=' + encodeURIComponent(runDay || getLocalRunDay()) +
    '&limit=20';
  var res = await fetch(API_BASE_URL + '/ai/recipes/' + recipeId + '/runs' + qs, { headers: headers });
  var data = await res.json().catch(function () { return {}; });
  if (!res.ok) return [];
  return Array.isArray(data.runs) ? data.runs : [];
}

function setInsightRegenEnabled(enabled) {
  var btn = document.getElementById('reader-ai-insight-regen');
  if (!btn) return;
  btn.disabled = !enabled;
}

function openReaderAiInsightOverlay(titleText) {
  var overlay = document.getElementById('reader-ai-insight-overlay');
  var titleEl = document.getElementById('reader-ai-insight-title');
  var metaEl = document.getElementById('reader-ai-insight-meta');
  var bodyEl = document.getElementById('reader-ai-insight-body');
  var select = document.getElementById('reader-ai-insight-version');
  if (!overlay || !bodyEl) return;
  if (titleEl) titleEl.textContent = titleText || 'AI 分析';
  if (metaEl) metaEl.textContent = '';
  if (select) {
    select.innerHTML = '<option value="">加载版本…</option>';
    select.disabled = true;
  }
  setInsightRegenEnabled(false);
  bodyEl.classList.remove('is-error', 'markdown-body');
  bodyEl.classList.add('is-loading');
  bodyEl.removeAttribute('data-raw-md');
  bodyEl.textContent = '正在分析当前页面标题，请稍候…';
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
}

function setReaderAiInsightResult(payload) {
  var titleEl = document.getElementById('reader-ai-insight-title');
  var metaEl = document.getElementById('reader-ai-insight-meta');
  var bodyEl = document.getElementById('reader-ai-insight-body');
  if (!bodyEl) return;
  bodyEl.classList.remove('is-loading', 'is-error');
  bodyEl.classList.add('markdown-body');
  if (titleEl && payload && payload.mode_label) {
    titleEl.textContent = payload.mode_label;
  }
  if (metaEl) {
    var parts = [];
    if (payload && payload.cached) parts.push('缓存');
    else if (payload && payload.cached === false) parts.push('刚生成');
    if (payload && payload.created_at) parts.push(formatInsightRunTime(payload.created_at));
    if (payload && payload.title_count != null) parts.push('基于 ' + payload.title_count + ' 条标题');
    if (payload && payload.scope_label) parts.push(String(payload.scope_label));
    if (payload && payload.model) parts.push('模型 ' + payload.model);
    if (payload && payload.prompt_version) parts.push('提示词 ' + payload.prompt_version);
    metaEl.textContent = parts.join(' · ');
  }
  var md = String((payload && payload.content) || '');
  bodyEl.setAttribute('data-raw-md', md);
  bodyEl.innerHTML = renderSimpleMarkdown(md);
  if (payload && (payload.run_id != null || payload.id != null)) {
    readerAiInsightState.currentRunId = Number(payload.run_id != null ? payload.run_id : payload.id);
  }
  setInsightRegenEnabled(!!readerAiInsightState.recipeId && !readerAiInsightState.loading);
}

function setReaderAiInsightError(message) {
  var bodyEl = document.getElementById('reader-ai-insight-body');
  var metaEl = document.getElementById('reader-ai-insight-meta');
  if (metaEl) metaEl.textContent = '';
  if (!bodyEl) return;
  bodyEl.classList.remove('is-loading', 'markdown-body');
  bodyEl.classList.add('is-error');
  bodyEl.removeAttribute('data-raw-md');
  bodyEl.textContent = message || 'AI 分析失败';
  setInsightRegenEnabled(!!readerAiInsightState.recipeId);
}

async function fetchLatestInsightRun(recipeId, scopeKey, runDay) {
  var headers = authHeaders();
  if (!headers) return null;
  var qs =
    '?scope_key=' + encodeURIComponent(scopeKey || '') +
    '&run_day=' + encodeURIComponent(runDay || getLocalRunDay());
  var res = await fetch(API_BASE_URL + '/ai/recipes/' + recipeId + '/runs/latest' + qs, {
    headers: headers,
  });
  var data = await res.json().catch(function () { return {}; });
  if (res.status === 401) {
    redirectToLogin();
    return null;
  }
  if (!res.ok) return null;
  return data && data.run ? data.run : null;
}

async function executeInsightRecipeRun(recipeId, options) {
  var opts = options || {};
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return null;
  }
  var items = Array.isArray(opts.items) ? opts.items : await collectCurrentPageInsightItems();
  if (!items.length) {
    throw new Error('当前页面无文章标题');
  }
  var body = {
    items: items,
    scope_label: opts.scope_label || getCurrentAiScopeLabel(),
    scope_key: opts.scope_key || buildInsightScopeKey(opts),
    run_day: opts.run_day || getLocalRunDay(),
  };
  if (opts.force_refresh) body.force_refresh = true;

  var res = await fetch(API_BASE_URL + '/ai/recipes/' + recipeId + '/run', {
    method: 'POST',
    headers: headers,
    body: JSON.stringify(body),
  });
  var data = await res.json().catch(function () { return {}; });
  if (res.status === 401) {
    redirectToLogin();
    return null;
  }
  if (!res.ok) {
    throw new Error((data && data.error) || 'AI 分析失败');
  }
  return (data && data.insight) || {};
}

async function refreshInsightOverlayHistory(selectedRunId) {
  if (!readerAiInsightState.recipeId) return;
  try {
    var runs = await loadInsightRunHistory(
      readerAiInsightState.recipeId,
      readerAiInsightState.scopeKey,
      readerAiInsightState.runDay
    );
    readerAiInsightState.runs = runs;
    syncInsightVersionSelect(selectedRunId != null ? selectedRunId : readerAiInsightState.currentRunId);
  } catch (e) {
    syncInsightVersionSelect(selectedRunId);
  }
}

async function runReaderAiInsightByRecipeId(recipeId, options) {
  var opts = options || {};
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return;
  }
  var id = Number(recipeId);
  if (!Number.isFinite(id) || id <= 0) {
    showMsg('无效配方', true);
    return;
  }
  var items = Array.isArray(opts.items) ? opts.items : await collectCurrentPageInsightItems();
  if (!items.length) {
    showMsg('当前页面无文章标题', true);
    return;
  }
  var label = String(opts.label || 'AI 分析');
  var scopeKey = opts.scope_key || buildInsightScopeKey(opts);
  var scopeLabel = opts.scope_label || getCurrentAiScopeLabel();
  var runDay = opts.run_day || getLocalRunDay();
  var forceRefresh = !!opts.force_refresh;

  readerAiInsightState = {
    recipeId: id,
    label: label,
    scopeKey: scopeKey,
    scopeLabel: scopeLabel,
    runDay: runDay,
    items: items,
    runs: [],
    currentRunId: null,
    loading: true,
  };

  closeReaderAiMenu();
  openReaderAiInsightOverlay(label);

  try {
    if (!forceRefresh) {
      var latest = await fetchLatestInsightRun(id, scopeKey, runDay);
      if (latest && latest.content) {
        readerAiInsightState.loading = false;
        setReaderAiInsightResult(insightRunToPayload(latest, { cached: true }));
        await refreshInsightOverlayHistory(latest.id);
        return;
      }
    }

    var insight = await executeInsightRecipeRun(id, {
      items: items,
      scope_key: scopeKey,
      scope_label: scopeLabel,
      run_day: runDay,
      force_refresh: forceRefresh,
    });
    if (!insight) return;
    readerAiInsightState.loading = false;
    setReaderAiInsightResult(insightRunToPayload(insight, { cached: false }));
    await refreshInsightOverlayHistory(insight.run_id);
    refreshAiDigestBadge();
  } catch (error) {
    readerAiInsightState.loading = false;
    setReaderAiInsightError((error && error.message) || 'AI 分析失败');
  }
}

async function regenerateCurrentInsightRecipe() {
  if (!readerAiInsightState.recipeId || readerAiInsightState.loading) return;
  // 重新收集，确保新近爬取的正文能进入上下文
  var items = await collectCurrentPageInsightItems();
  if (!items.length) {
    showMsg('当前页面无文章标题', true);
    return;
  }
  readerAiInsightState.items = items;
  readerAiInsightState.loading = true;
  setInsightRegenEnabled(false);
  openReaderAiInsightOverlay(readerAiInsightState.label || 'AI 分析');
  try {
    var insight = await executeInsightRecipeRun(readerAiInsightState.recipeId, {
      items: items,
      scope_key: readerAiInsightState.scopeKey,
      scope_label: readerAiInsightState.scopeLabel,
      run_day: readerAiInsightState.runDay || getLocalRunDay(),
      force_refresh: true,
    });
    if (!insight) return;
    readerAiInsightState.loading = false;
    setReaderAiInsightResult(insightRunToPayload(insight, { cached: false }));
    await refreshInsightOverlayHistory(insight.run_id);
    refreshAiDigestBadge();
  } catch (error) {
    readerAiInsightState.loading = false;
    setReaderAiInsightError((error && error.message) || '重新生成失败');
  }
}

async function switchInsightRunVersion(runId) {
  var id = Number(runId);
  if (!Number.isFinite(id) || id <= 0) return;
  var cached = (readerAiInsightState.runs || []).find(function (r) {
    return Number(r.id) === id;
  });
  if (cached && cached.content) {
    setReaderAiInsightResult(insightRunToPayload(cached, { cached: true }));
    return;
  }
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return;
  }
  try {
    var res = await fetch(API_BASE_URL + '/ai/recipes/runs/' + id, { headers: headers });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.error) || '加载版本失败');
    setReaderAiInsightResult(insightRunToPayload(data.run || {}, { cached: true }));
  } catch (err) {
    showMsg((err && err.message) || '加载版本失败', true);
  }
}

async function runBuiltinInsightRecipe(builtinKey, options) {
  try {
    var recipes = await fetchInsightRecipes(false);
    var found = (recipes || []).find(function (r) {
      return r && r.builtin_key === builtinKey;
    });
    if (!found) {
      showMsg('未找到内置配方，请打开「管理配方」刷新', true);
      return;
    }
    await runReaderAiInsightByRecipeId(found.id, Object.assign({
      label: found.name || 'AI 分析',
    }, options || {}));
  } catch (err) {
    showMsg((err && err.message) || '运行配方失败', true);
  }
}

function closeReaderAiRecipeManager() {
  var overlay = document.getElementById('reader-ai-recipe-manager-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  showRecipeManagerList();
}

function showRecipeManagerList() {
  var list = document.getElementById('reader-ai-recipe-list');
  var form = document.getElementById('reader-ai-recipe-editor-form');
  if (list) list.classList.remove('hidden');
  if (form) form.classList.add('hidden');
}

function showRecipeManagerEditor() {
  var list = document.getElementById('reader-ai-recipe-list');
  var form = document.getElementById('reader-ai-recipe-editor-form');
  if (list) list.classList.add('hidden');
  if (form) form.classList.remove('hidden');
}

function renderRecipeManagerList(recipes) {
  var host = document.getElementById('reader-ai-recipe-list');
  if (!host) return;
  if (!Array.isArray(recipes) || !recipes.length) {
    host.innerHTML = '<p class="reader-ai-recipe-hint">暂无配方</p>';
    return;
  }
  host.innerHTML = recipes.map(function (r) {
    var disabledClass = r.enabled === false ? ' is-disabled' : '';
    var badge = r.is_builtin ? ' · 内置' : '';
    var enabledLabel = r.enabled === false ? '已禁用' : '已启用';
    return (
      '<div class="reader-ai-recipe-list-item' + disabledClass + '" data-recipe-id="' + Number(r.id) + '">' +
        '<div class="reader-ai-recipe-list-meta">' +
          '<div class="reader-ai-recipe-list-name">' + escapeHtml(String(r.name || '')) + escapeHtml(badge) + '</div>' +
          '<div class="reader-ai-recipe-list-desc">' +
            escapeHtml(String(r.description || enabledLabel)) +
          '</div>' +
        '</div>' +
        '<div class="reader-ai-recipe-list-actions">' +
          '<button type="button" class="secondary-btn my-feeds-btn-tiny" data-recipe-action="edit">编辑</button>' +
          (r.is_builtin
            ? ''
            : '<button type="button" class="secondary-btn my-feeds-btn-tiny" data-recipe-action="delete">删除</button>') +
        '</div>' +
      '</div>'
    );
  }).join('');
}

function fillRecipeEditor(recipe) {
  var idEl = document.getElementById('reader-ai-recipe-editor-id');
  var nameEl = document.getElementById('reader-ai-recipe-editor-name');
  var descEl = document.getElementById('reader-ai-recipe-editor-description');
  var iconEl = document.getElementById('reader-ai-recipe-editor-icon');
  var systemEl = document.getElementById('reader-ai-recipe-editor-system');
  var userEl = document.getElementById('reader-ai-recipe-editor-user');
  var enabledEl = document.getElementById('reader-ai-recipe-editor-enabled');
  var resetBtn = document.getElementById('reader-ai-recipe-editor-reset');
  if (!nameEl || !systemEl || !userEl) return;

  if (idEl) idEl.value = recipe && recipe.id != null ? String(recipe.id) : '';
  nameEl.value = recipe ? String(recipe.name || '') : '';
  if (descEl) descEl.value = recipe ? String(recipe.description || '') : '';
  if (iconEl) iconEl.value = recipe ? String(recipe.icon || '') : '';
  systemEl.value = recipe ? String(recipe.system_prompt || '') : '';
  userEl.value = recipe
    ? String(recipe.user_prompt_template || '')
    : '【任务】\n请基于下列标题进行分析。\n\n页面范围：{{scope_label}}\n条数：{{title_count}}\n日期：{{today}}\n\n【标题列表】\n{{titles_block}}';
  if (enabledEl) enabledEl.checked = !recipe || recipe.enabled !== false;

  var fields = recipe && Array.isArray(recipe.context_fields) ? recipe.context_fields : ['title'];
  var checks = document.querySelectorAll('#reader-ai-recipe-editor-form input[name="context_field"]');
  checks.forEach(function (el) {
    var val = el.value;
    if (val === 'title') {
      el.checked = true;
      el.disabled = true;
    } else {
      el.checked = fields.indexOf(val) >= 0;
      el.disabled = false;
    }
  });

  if (resetBtn) {
    if (recipe && recipe.is_builtin) resetBtn.classList.remove('hidden');
    else resetBtn.classList.add('hidden');
  }
}

function readRecipeEditorPayload() {
  var nameEl = document.getElementById('reader-ai-recipe-editor-name');
  var descEl = document.getElementById('reader-ai-recipe-editor-description');
  var iconEl = document.getElementById('reader-ai-recipe-editor-icon');
  var systemEl = document.getElementById('reader-ai-recipe-editor-system');
  var userEl = document.getElementById('reader-ai-recipe-editor-user');
  var enabledEl = document.getElementById('reader-ai-recipe-editor-enabled');
  var fields = ['title'];
  document.querySelectorAll('#reader-ai-recipe-editor-form input[name="context_field"]:checked').forEach(function (el) {
    var v = el.value;
    if (v !== 'title' && fields.indexOf(v) < 0) fields.push(v);
  });
  return {
    name: nameEl ? String(nameEl.value || '').trim() : '',
    description: descEl ? String(descEl.value || '').trim() : '',
    icon: iconEl ? String(iconEl.value || '').trim() : '',
    system_prompt: systemEl ? String(systemEl.value || '').trim() : '',
    user_prompt_template: userEl ? String(userEl.value || '').trim() : '',
    context_fields: fields,
    enabled: enabledEl ? !!enabledEl.checked : true,
  };
}

var readerAiDigestState = {
  runDay: '',
  range: 'day',
  source: 'all',
  minStars: '',
  cards: [],
  selectedRunId: null,
  loading: false,
};

var readerAiScheduleState = {
  schedules: [],
  editingId: null,
  loading: false,
};

function shiftRunDay(runDay, deltaDays) {
  var parts = String(runDay || getLocalRunDay()).split('-').map(Number);
  var d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + deltaDays);
  var y = d.getFullYear();
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function updateAiDigestBadge(count) {
  var badge = document.getElementById('reader-ai-digest-badge');
  if (!badge) return;
  var n = Number(count) || 0;
  if (n > 0) {
    badge.textContent = String(n > 99 ? '99+' : n);
    badge.classList.remove('hidden');
  } else {
    badge.textContent = '0';
    badge.classList.add('hidden');
  }
}

function updateAiScheduleBadge(enabledCount) {
  var badge = document.getElementById('reader-ai-sched-badge');
  if (!badge) return;
  if (Number(enabledCount) > 0) badge.classList.remove('hidden');
  else badge.classList.add('hidden');
}

async function refreshAiDigestBadge() {
  var headers = authHeaders();
  if (!headers) {
    updateAiDigestBadge(0);
    return;
  }
  try {
    var qs = '?day=' + encodeURIComponent(getLocalRunDay()) + '&source=all&limit=1';
    var res = await fetch(API_BASE_URL + '/ai/report-hub' + qs, { headers: headers });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      updateAiDigestBadge(0);
      return;
    }
    updateAiDigestBadge((data.hub && data.hub.today_count) || 0);
  } catch (e) {
    updateAiDigestBadge(0);
  }
}

async function refreshAiScheduleBadge() {
  var headers = authHeaders();
  if (!headers) {
    updateAiScheduleBadge(0);
    return;
  }
  try {
    var res = await fetch(API_BASE_URL + '/ai/report-schedules', { headers: headers });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      updateAiScheduleBadge(0);
      return;
    }
    var list = Array.isArray(data.schedules) ? data.schedules : [];
    readerAiScheduleState.schedules = list;
    updateAiScheduleBadge(list.filter(function (s) { return s && s.enabled; }).length);
  } catch (e) {
    updateAiScheduleBadge(0);
  }
}

function closeReaderAiDigest() {
  var overlay = document.getElementById('reader-ai-digest-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  readerAiDigestState.selectedRunId = null;
  setHubDetailMode(false);
}

function setHubDetailMode(on) {
  var body = document.getElementById('reader-ai-digest-body');
  var backBtn = document.getElementById('reader-ai-digest-back');
  if (body) body.classList.toggle('is-detail', !!on);
  if (backBtn) backBtn.classList.toggle('hidden', !on);
}

function setDigestContentLoading(text) {
  var content = document.getElementById('reader-ai-digest-content');
  var meta = document.getElementById('reader-ai-digest-meta');
  if (meta) meta.textContent = '';
  if (!content) return;
  content.classList.remove('markdown-body', 'is-error', 'is-empty');
  content.classList.add('is-loading');
  content.removeAttribute('data-raw-md');
  content.textContent = text || '加载中…';
}

function setDigestContentError(message) {
  var content = document.getElementById('reader-ai-digest-content');
  var meta = document.getElementById('reader-ai-digest-meta');
  if (meta) meta.textContent = '';
  if (!content) return;
  content.classList.remove('markdown-body', 'is-loading', 'is-empty');
  content.classList.add('is-error');
  content.removeAttribute('data-raw-md');
  content.textContent = message || '加载失败';
}

function setDigestContentEmpty(htmlOrText, isHtml) {
  var content = document.getElementById('reader-ai-digest-content');
  var meta = document.getElementById('reader-ai-digest-meta');
  if (meta) meta.textContent = '';
  if (!content) return;
  content.classList.remove('markdown-body', 'is-loading', 'is-error');
  content.classList.add('is-empty');
  content.removeAttribute('data-raw-md');
  if (isHtml) content.innerHTML = htmlOrText;
  else content.textContent = htmlOrText || '尚未生成';
}

function setDigestContentResult(run, title) {
  var content = document.getElementById('reader-ai-digest-content');
  var meta = document.getElementById('reader-ai-digest-meta');
  var titleEl = document.getElementById('reader-ai-hub-detail-title');
  var headTitle = document.getElementById('reader-ai-digest-title');
  if (titleEl && title) titleEl.textContent = title;
  if (headTitle && title) headTitle.textContent = '报告中心 · ' + title;
  if (!content) return;
  content.classList.remove('is-loading', 'is-error', 'is-empty');
  content.classList.add('markdown-body');
  if (meta) {
    var parts = [];
    if (run && run.created_at) parts.push(formatInsightRunTime(run.created_at));
    if (run && run.title_count != null) parts.push('基于 ' + run.title_count + ' 条');
    if (run && run.scope_label) parts.push(run.scope_label);
    if (run && run.model) parts.push('模型 ' + run.model);
    meta.textContent = parts.join(' · ');
  }
  var md = String((run && run.content) || '');
  content.setAttribute('data-raw-md', md);
  content.innerHTML = renderSimpleMarkdown(md);
  if (run && run.id != null) readerAiDigestState.selectedRunId = Number(run.id);
}

function formatHubCardTime(iso) {
  try {
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mi = String(d.getMinutes()).padStart(2, '0');
    return mm + '-' + dd + ' ' + hh + ':' + mi;
  } catch (e) {
    return '';
  }
}

function renderHubCards() {
  var host = document.getElementById('reader-ai-hub-grid');
  if (!host) return;
  var cards = readerAiDigestState.cards || [];
  if (!cards.length) {
    host.innerHTML =
      '<div class="reader-ai-hub-empty">' +
      '<div>暂无报告</div>' +
      '<div class="reader-ai-hub-empty-actions">' +
      '<button type="button" class="secondary-btn my-feeds-btn-tiny" data-hub-action="open-schedules">去配置定时报告</button>' +
      '</div></div>';
    return;
  }
  host.innerHTML = cards.map(function (card) {
    var active = Number(card.id) === Number(readerAiDigestState.selectedRunId);
    var sourceChip = card.source === 'scheduled'
      ? '<span class="reader-ai-hub-chip is-sched">定时</span>'
      : '<span class="reader-ai-hub-chip is-manual">手动</span>';
    var starsChip = card.min_stars != null
      ? '<span class="reader-ai-hub-chip">★≥' + Number(card.min_stars) + '</span>'
      : '';
    var countChip = '<span class="reader-ai-hub-chip">' + (card.title_count != null ? card.title_count : '?') + ' 条</span>';
    var timeChip = '<span class="reader-ai-hub-chip">' + escapeHtml(formatHubCardTime(card.created_at) || card.run_day || '') + '</span>';
    return (
      '<button type="button" class="reader-ai-hub-card' + (active ? ' is-active' : '') +
      '" data-hub-run-id="' + Number(card.id) + '" role="option" aria-selected="' + (active ? 'true' : 'false') + '">' +
      '<div class="reader-ai-hub-card-title">' + escapeHtml(String(card.title || 'AI 报告')) + '</div>' +
      '<div class="reader-ai-hub-card-chips">' + sourceChip + starsChip + countChip + timeChip + '</div>' +
      '<p class="reader-ai-hub-card-excerpt">' + escapeHtml(String(card.excerpt || '暂无简介')) + '</p>' +
      '</button>'
    );
  }).join('');
}

function updateDigestHeader() {
  var sub = document.getElementById('reader-ai-digest-sub');
  var dayInput = document.getElementById('reader-ai-digest-day');
  var titleEl = document.getElementById('reader-ai-digest-title');
  var rangeSel = document.getElementById('reader-ai-hub-range');
  var sourceSel = document.getElementById('reader-ai-hub-source');
  var starsSel = document.getElementById('reader-ai-hub-stars');
  if (dayInput && readerAiDigestState.runDay) dayInput.value = readerAiDigestState.runDay;
  if (rangeSel) rangeSel.value = readerAiDigestState.range || 'day';
  if (sourceSel) sourceSel.value = readerAiDigestState.source || 'all';
  if (starsSel) starsSel.value = readerAiDigestState.minStars || '';
  if (dayInput) dayInput.disabled = readerAiDigestState.range === '7d';
  var n = (readerAiDigestState.cards || []).length;
  if (sub) {
    var rangeLabel = readerAiDigestState.range === '7d' ? '近 7 天' : (readerAiDigestState.runDay || getLocalRunDay());
    var sourceLabel = readerAiDigestState.source === 'scheduled' ? '定时' : (readerAiDigestState.source === 'manual' ? '手动' : '全部来源');
    sub.textContent = rangeLabel + ' · ' + sourceLabel + ' · ' + n + ' 份报告';
  }
  if (titleEl && !readerAiDigestState.selectedRunId) titleEl.textContent = '报告中心';
}

async function fetchReportHub() {
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return null;
  }
  var qs = new URLSearchParams();
  if (readerAiDigestState.range === '7d') qs.set('range', '7d');
  else qs.set('day', readerAiDigestState.runDay || getLocalRunDay());
  qs.set('source', readerAiDigestState.source || 'all');
  if (readerAiDigestState.minStars) qs.set('min_stars', String(readerAiDigestState.minStars));
  qs.set('limit', '60');
  var res = await fetch(API_BASE_URL + '/ai/report-hub?' + qs.toString(), { headers: headers });
  var data = await res.json().catch(function () { return {}; });
  if (res.status === 401) {
    redirectToLogin();
    return null;
  }
  if (!res.ok) throw new Error((data && data.error) || '加载报告中心失败');
  return data.hub || null;
}

async function reloadReaderAiDigest(preferredRunId) {
  var hub = await fetchReportHub();
  if (!hub) return;
  readerAiDigestState.cards = Array.isArray(hub.cards) ? hub.cards : [];
  updateAiDigestBadge(hub.today_count || 0);
  updateDigestHeader();
  renderHubCards();

  var pick = preferredRunId != null ? preferredRunId : readerAiDigestState.selectedRunId;
  if (pick != null) {
    var found = readerAiDigestState.cards.some(function (c) { return Number(c.id) === Number(pick); });
    if (found) await selectHubCard(pick);
    else {
      readerAiDigestState.selectedRunId = null;
      setHubDetailMode(false);
    }
  }
}

async function selectHubCard(runId) {
  var id = Number(runId);
  if (!Number.isFinite(id) || id <= 0) return;
  readerAiDigestState.selectedRunId = id;
  setHubDetailMode(true);
  renderHubCards();
  setDigestContentLoading('正在加载报告…');
  var card = (readerAiDigestState.cards || []).find(function (c) { return Number(c.id) === id; });
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return;
  }
  try {
    var res = await fetch(API_BASE_URL + '/ai/recipes/runs/' + id, { headers: headers });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.error) || '加载报告失败');
    var run = data.run || {};
    if (card) {
      run.scope_label = run.scope_label || card.scope_label;
      run.title_count = run.title_count != null ? run.title_count : card.title_count;
    }
    setDigestContentResult(run, (card && card.title) || run.recipe_name_snapshot || 'AI 报告');
  } catch (err) {
    setDigestContentError((err && err.message) || '加载报告失败');
  }
}

async function openReaderAiDigest(options) {
  var opts = options || {};
  closeReaderAiMenu();
  var overlay = document.getElementById('reader-ai-digest-overlay');
  if (!overlay) return;
  ensureReaderAiDigest();

  readerAiDigestState.runDay = opts.run_day || getLocalRunDay();
  readerAiDigestState.range = opts.range || 'day';
  readerAiDigestState.source = opts.source || 'all';
  readerAiDigestState.minStars = opts.min_stars != null ? String(opts.min_stars) : '';
  readerAiDigestState.selectedRunId = null;
  readerAiDigestState.cards = [];

  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  setHubDetailMode(false);
  updateDigestHeader();
  setDigestContentEmpty('选择卡片查看报告', false);

  try {
    await reloadReaderAiDigest(opts.run_id || null);
  } catch (err) {
    var host = document.getElementById('reader-ai-hub-grid');
    if (host) host.innerHTML = '<div class="reader-ai-hub-empty">' + escapeHtml((err && err.message) || '加载失败') + '</div>';
  }
}

function navigateDigestGenerated(delta) {
  var cards = readerAiDigestState.cards || [];
  if (!cards.length) {
    showMsg('当前没有报告', true);
    return;
  }
  var idx = cards.findIndex(function (c) {
    return Number(c.id) === Number(readerAiDigestState.selectedRunId);
  });
  if (idx < 0) idx = 0;
  else idx = (idx + delta + cards.length) % cards.length;
  selectHubCard(cards[idx].id);
}

function formatScheduleFrequencyLabel(s) {
  var weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var t = String((s && s.time_local) || '08:00');
  var f = String((s && s.frequency) || 'daily');
  if (f === 'weekdays') return '工作日 ' + t;
  if (f === 'weekly') {
    var w = Number(s && s.weekday);
    var name = (w >= 0 && w <= 6) ? weekNames[w] : '周?';
    return '每' + name + ' ' + t;
  }
  return '每天 ' + t;
}

function formatScheduleStatus(s) {
  var st = String((s && s.last_status) || '');
  if (!st) return '<span class="reader-ai-schedule-status-skip">尚未运行</span>';
  if (st === 'success') return '<span class="reader-ai-schedule-status-ok">成功</span>';
  if (st === 'failed') return '<span class="reader-ai-schedule-status-fail">失败</span>';
  if (st === 'skipped_empty') return '<span class="reader-ai-schedule-status-skip">无文章跳过</span>';
  if (st === 'skipped_dup') return '<span class="reader-ai-schedule-status-skip">今日已跑</span>';
  return escapeHtml(st);
}

function closeReaderAiSchedules() {
  var overlay = document.getElementById('reader-ai-schedule-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  showScheduleList();
}

function showScheduleList() {
  var list = document.getElementById('reader-ai-schedule-list');
  var form = document.getElementById('reader-ai-schedule-form');
  if (list) list.classList.remove('hidden');
  if (form) form.classList.add('hidden');
  readerAiScheduleState.editingId = null;
  var addBtn = document.getElementById('reader-ai-schedule-add');
  if (addBtn) addBtn.classList.remove('hidden');
}

function showScheduleForm() {
  var list = document.getElementById('reader-ai-schedule-list');
  var form = document.getElementById('reader-ai-schedule-form');
  if (list) list.classList.add('hidden');
  if (form) form.classList.remove('hidden');
  var addBtn = document.getElementById('reader-ai-schedule-add');
  if (addBtn) addBtn.classList.add('hidden');
  syncScheduleFormPreview();
  syncScheduleWeekdayVisibility();
}

function syncScheduleWeekdayVisibility() {
  var freq = document.getElementById('reader-ai-schedule-frequency');
  var wrap = document.getElementById('reader-ai-schedule-weekday-wrap');
  if (!wrap || !freq) return;
  wrap.style.display = freq.value === 'weekly' ? '' : 'none';
}

function syncScheduleFormPreview() {
  var preview = document.getElementById('reader-ai-schedule-preview');
  if (!preview) return;
  var freq = (document.getElementById('reader-ai-schedule-frequency') || {}).value || 'weekdays';
  var weekday = Number((document.getElementById('reader-ai-schedule-weekday') || {}).value);
  var time = String((document.getElementById('reader-ai-schedule-time') || {}).value || '08:00').slice(0, 5);
  var stars = (document.getElementById('reader-ai-schedule-stars') || {}).value || '3';
  var recipeSel = document.getElementById('reader-ai-schedule-recipe');
  var recipeName = '所选配方';
  if (recipeSel && recipeSel.selectedOptions && recipeSel.selectedOptions[0]) {
    recipeName = recipeSel.selectedOptions[0].textContent || recipeName;
  }
  var when = formatScheduleFrequencyLabel({ frequency: freq, weekday: weekday, time_local: time });
  preview.textContent = '将于' + when + '，对当天 ★≥' + stars + ' 的文章运行「' + recipeName + '」';
}

function renderScheduleList(schedules) {
  var host = document.getElementById('reader-ai-schedule-list');
  if (!host) return;
  var list = Array.isArray(schedules) ? schedules : [];
  if (!list.length) {
    host.innerHTML = '<p class="reader-ai-schedule-hint">还没有定时规则。点击「新建」配置：周期、星级与配方。</p>';
    return;
  }
  host.innerHTML = list.map(function (s) {
    var disabledClass = s.enabled ? '' : ' is-disabled';
    var last = s.last_run_at ? formatHubCardTime(s.last_run_at) : '—';
    return (
      '<div class="reader-ai-schedule-row' + disabledClass + '" data-schedule-id="' + Number(s.id) + '">' +
      '<label title="启用">' +
      '<input type="checkbox" data-schedule-action="toggle" ' + (s.enabled ? 'checked' : '') + '>' +
      '</label>' +
      '<div class="reader-ai-schedule-row-main">' +
      '<div class="reader-ai-schedule-row-name">' + escapeHtml(String(s.display_name || s.recipe_name || '定时报告')) + '</div>' +
      '<div class="reader-ai-schedule-row-meta">' +
      escapeHtml(formatScheduleFrequencyLabel(s)) +
      ' · ★≥' + Number(s.min_stars) +
      ' · ' + escapeHtml(String(s.recipe_name || '')) +
      '<br>上次：' + formatScheduleStatus(s) + ' · ' + escapeHtml(last) +
      (s.last_error ? '<br>' + escapeHtml(String(s.last_error).slice(0, 80)) : '') +
      '</div></div>' +
      '<div class="reader-ai-schedule-row-actions">' +
      '<button type="button" class="secondary-btn my-feeds-btn-tiny" data-schedule-action="run">立即跑</button>' +
      '<button type="button" class="secondary-btn my-feeds-btn-tiny" data-schedule-action="edit">编辑</button>' +
      '<button type="button" class="secondary-btn my-feeds-btn-tiny" data-schedule-action="delete">删除</button>' +
      '</div></div>'
    );
  }).join('');
}

async function fillScheduleRecipeOptions(selectedId) {
  var sel = document.getElementById('reader-ai-schedule-recipe');
  if (!sel) return;
  var recipes = await fetchInsightRecipes(false);
  var enabled = (recipes || []).filter(function (r) { return r && r.enabled !== false; });
  if (!enabled.length) {
    sel.innerHTML = '<option value="">暂无启用配方</option>';
    return;
  }
  sel.innerHTML = enabled.map(function (r) {
    return '<option value="' + Number(r.id) + '">' + escapeHtml(String(r.name || '未命名')) + '</option>';
  }).join('');
  if (selectedId != null) sel.value = String(selectedId);
}

function fillScheduleForm(schedule) {
  var s = schedule || {};
  var idEl = document.getElementById('reader-ai-schedule-id');
  var nameEl = document.getElementById('reader-ai-schedule-name');
  var starsEl = document.getElementById('reader-ai-schedule-stars');
  var freqEl = document.getElementById('reader-ai-schedule-frequency');
  var weekdayEl = document.getElementById('reader-ai-schedule-weekday');
  var timeEl = document.getElementById('reader-ai-schedule-time');
  var enabledEl = document.getElementById('reader-ai-schedule-enabled');
  if (idEl) idEl.value = s.id != null ? String(s.id) : '';
  if (nameEl) nameEl.value = s.name || '';
  if (starsEl) starsEl.value = String(s.min_stars != null ? s.min_stars : 3);
  if (freqEl) freqEl.value = s.frequency || 'weekdays';
  if (weekdayEl) weekdayEl.value = String(s.weekday != null ? s.weekday : 1);
  if (timeEl) timeEl.value = String(s.time_local || '08:00').slice(0, 5);
  if (enabledEl) enabledEl.checked = s.enabled !== false;
  readerAiScheduleState.editingId = s.id != null ? Number(s.id) : null;
}

async function openScheduleEditor(schedule) {
  await fillScheduleRecipeOptions(schedule && schedule.recipe_id);
  fillScheduleForm(schedule || { min_stars: 3, frequency: 'weekdays', time_local: '08:00', enabled: true, weekday: 1 });
  showScheduleForm();
}

function readScheduleFormPayload() {
  var recipeEl = document.getElementById('reader-ai-schedule-recipe');
  var nameEl = document.getElementById('reader-ai-schedule-name');
  var starsEl = document.getElementById('reader-ai-schedule-stars');
  var freqEl = document.getElementById('reader-ai-schedule-frequency');
  var weekdayEl = document.getElementById('reader-ai-schedule-weekday');
  var timeEl = document.getElementById('reader-ai-schedule-time');
  var enabledEl = document.getElementById('reader-ai-schedule-enabled');
  var frequency = String((freqEl && freqEl.value) || 'weekdays');
  var payload = {
    recipe_id: Number(recipeEl && recipeEl.value),
    name: nameEl ? String(nameEl.value || '').trim() || null : null,
    min_stars: Number(starsEl && starsEl.value) || 3,
    frequency: frequency,
    time_local: String((timeEl && timeEl.value) || '08:00').slice(0, 5),
    enabled: enabledEl ? !!enabledEl.checked : true,
  };
  if (frequency === 'weekly') payload.weekday = Number(weekdayEl && weekdayEl.value);
  else payload.weekday = null;
  return payload;
}

async function reloadSchedules() {
  var headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return;
  }
  var res = await fetch(API_BASE_URL + '/ai/report-schedules', { headers: headers });
  var data = await res.json().catch(function () { return {}; });
  if (res.status === 401) {
    redirectToLogin();
    return;
  }
  if (!res.ok) throw new Error((data && data.error) || '加载定时规则失败');
  readerAiScheduleState.schedules = Array.isArray(data.schedules) ? data.schedules : [];
  updateAiScheduleBadge(readerAiScheduleState.schedules.filter(function (s) { return s && s.enabled; }).length);
  renderScheduleList(readerAiScheduleState.schedules);
}

async function openReaderAiSchedules() {
  closeReaderAiMenu();
  var overlay = document.getElementById('reader-ai-schedule-overlay');
  if (!overlay) return;
  ensureReaderAiSchedules();
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  showScheduleList();
  try {
    await reloadSchedules();
  } catch (err) {
    var host = document.getElementById('reader-ai-schedule-list');
    if (host) host.innerHTML = '<p class="reader-ai-schedule-hint">' + escapeHtml((err && err.message) || '加载失败') + '</p>';
  }
}

function ensureReaderAiSchedules() {
  var overlay = document.getElementById('reader-ai-schedule-overlay');
  if (!overlay || overlay.dataset.bound === '1') return;
  overlay.dataset.bound = '1';

  var closeBtn = document.getElementById('reader-ai-schedule-close');
  var addBtn = document.getElementById('reader-ai-schedule-add');
  var cancelBtn = document.getElementById('reader-ai-schedule-cancel');
  var form = document.getElementById('reader-ai-schedule-form');
  var list = document.getElementById('reader-ai-schedule-list');
  var freqEl = document.getElementById('reader-ai-schedule-frequency');
  var previewSyncIds = [
    'reader-ai-schedule-frequency',
    'reader-ai-schedule-weekday',
    'reader-ai-schedule-time',
    'reader-ai-schedule-stars',
    'reader-ai-schedule-recipe',
  ];

  if (closeBtn) closeBtn.addEventListener('click', closeReaderAiSchedules);
  overlay.addEventListener('click', function (event) {
    if (event.target === overlay) closeReaderAiSchedules();
  });
  if (addBtn) {
    addBtn.addEventListener('click', function () {
      openScheduleEditor(null);
    });
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function () {
      showScheduleList();
    });
  }
  previewSyncIds.forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', function () {
      if (id === 'reader-ai-schedule-frequency') syncScheduleWeekdayVisibility();
      syncScheduleFormPreview();
    });
    el.addEventListener('input', syncScheduleFormPreview);
  });
  if (form) {
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var payload = readScheduleFormPayload();
      if (!Number.isFinite(payload.recipe_id) || payload.recipe_id <= 0) {
        showMsg('请选择配方', true);
        return;
      }
      var headers = authHeaders();
      if (!headers) {
        redirectToLogin();
        return;
      }
      var editingId = readerAiScheduleState.editingId;
      try {
        var res = await fetch(
          API_BASE_URL + '/ai/report-schedules' + (editingId ? '/' + editingId : ''),
          {
            method: editingId ? 'PATCH' : 'POST',
            headers: Object.assign({}, headers, { 'Content-Type': 'application/json' }),
            body: JSON.stringify(payload),
          }
        );
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error((data && data.error) || '保存失败');
        showMsg(editingId ? '定时规则已更新' : '定时规则已创建', false);
        showScheduleList();
        await reloadSchedules();
      } catch (err) {
        showMsg((err && err.message) || '保存失败', true);
      }
    });
  }
  if (list) {
    list.addEventListener('click', async function (event) {
      var target = event.target;
      if (!(target instanceof HTMLElement)) return;
      var row = target.closest('[data-schedule-id]');
      if (!row) return;
      var id = Number(row.getAttribute('data-schedule-id'));
      var actionBtn = target.closest('[data-schedule-action]');
      var action = actionBtn ? actionBtn.getAttribute('data-schedule-action') : null;
      if (target.matches('input[data-schedule-action="toggle"]')) action = 'toggle';
      if (!action) return;
      var found = (readerAiScheduleState.schedules || []).find(function (s) { return Number(s.id) === id; });
      var headers = authHeaders();
      if (!headers) {
        redirectToLogin();
        return;
      }
      try {
        if (action === 'edit') {
          await openScheduleEditor(found || { id: id });
          return;
        }
        if (action === 'delete') {
          if (!window.confirm('确定删除该定时规则？')) return;
          var delRes = await fetch(API_BASE_URL + '/ai/report-schedules/' + id, {
            method: 'DELETE',
            headers: headers,
            body: '{}',
          });
          var delData = await delRes.json().catch(function () { return {}; });
          if (!delRes.ok) throw new Error((delData && delData.error) || '删除失败');
          showMsg('已删除定时规则', false);
          await reloadSchedules();
          return;
        }
        if (action === 'toggle') {
          var enabled = !!target.checked;
          var patchRes = await fetch(API_BASE_URL + '/ai/report-schedules/' + id, {
            method: 'PATCH',
            headers: Object.assign({}, headers, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ enabled: enabled }),
          });
          var patchData = await patchRes.json().catch(function () { return {}; });
          if (!patchRes.ok) throw new Error((patchData && patchData.error) || '更新失败');
          await reloadSchedules();
          return;
        }
        if (action === 'run') {
          showMsg('正在立即生成…', false);
          var runRes = await fetch(API_BASE_URL + '/ai/report-schedules/' + id + '/run-now', {
            method: 'POST',
            headers: Object.assign({}, headers, { 'Content-Type': 'application/json' }),
            body: '{}',
          });
          var runData = await runRes.json().catch(function () { return {}; });
          if (!runRes.ok) throw new Error((runData && runData.error) || '运行失败');
          var result = runData.result || {};
          if (result.status === 'success') showMsg('报告已生成', false);
          else if (result.status === 'skipped_empty') showMsg('当天无达标文章，已跳过', true);
          else if (result.status === 'failed') showMsg(result.error || '生成失败', true);
          else showMsg(result.error || ('状态：' + result.status), false);
          await reloadSchedules();
          refreshAiDigestBadge();
        }
      } catch (err) {
        showMsg((err && err.message) || '操作失败', true);
        await reloadSchedules().catch(function () {});
      }
    });
  }
}

function ensureReaderAiDigest() {
  var overlay = document.getElementById('reader-ai-digest-overlay');
  if (!overlay || overlay.dataset.bound === '1') return;
  overlay.dataset.bound = '1';

  var closeBtn = document.getElementById('reader-ai-digest-close');
  var copyBtn = document.getElementById('reader-ai-digest-copy');
  var prevBtn = document.getElementById('reader-ai-digest-prev');
  var nextBtn = document.getElementById('reader-ai-digest-next');
  var backBtn = document.getElementById('reader-ai-digest-back');
  var dayInput = document.getElementById('reader-ai-digest-day');
  var rangeSel = document.getElementById('reader-ai-hub-range');
  var sourceSel = document.getElementById('reader-ai-hub-source');
  var starsSel = document.getElementById('reader-ai-hub-stars');
  var grid = document.getElementById('reader-ai-hub-grid');

  if (closeBtn) closeBtn.addEventListener('click', closeReaderAiDigest);
  overlay.addEventListener('click', function (event) {
    if (event.target === overlay) closeReaderAiDigest();
  });
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      readerAiDigestState.selectedRunId = null;
      setHubDetailMode(false);
      var titleEl = document.getElementById('reader-ai-digest-title');
      if (titleEl) titleEl.textContent = '报告中心';
      renderHubCards();
    });
  }
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var bodyEl = document.getElementById('reader-ai-digest-content');
      var text = '';
      if (bodyEl) text = String(bodyEl.getAttribute('data-raw-md') || bodyEl.textContent || '').trim();
      if (!text || (bodyEl && bodyEl.classList.contains('is-loading'))) {
        showCopyToast('暂无可复制内容', true);
        return;
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          showCopyToast('已复制报告', false);
        }).catch(function () {
          showCopyToast('复制失败，请重试', true);
        });
      } else {
        showCopyToast('当前环境不支持复制', true);
      }
    });
  }
  if (prevBtn) prevBtn.addEventListener('click', function () { navigateDigestGenerated(-1); });
  if (nextBtn) nextBtn.addEventListener('click', function () { navigateDigestGenerated(1); });

  function reloadFromFilters() {
    readerAiDigestState.selectedRunId = null;
    setHubDetailMode(false);
    reloadReaderAiDigest(null).catch(function (err) {
      var host = document.getElementById('reader-ai-hub-grid');
      if (host) host.innerHTML = '<div class="reader-ai-hub-empty">' + escapeHtml((err && err.message) || '加载失败') + '</div>';
    });
  }

  if (dayInput) {
    dayInput.addEventListener('change', function () {
      var v = String(dayInput.value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
      readerAiDigestState.runDay = v;
      readerAiDigestState.range = 'day';
      if (rangeSel) rangeSel.value = 'day';
      reloadFromFilters();
    });
  }
  if (rangeSel) {
    rangeSel.addEventListener('change', function () {
      readerAiDigestState.range = rangeSel.value === '7d' ? '7d' : 'day';
      reloadFromFilters();
    });
  }
  if (sourceSel) {
    sourceSel.addEventListener('change', function () {
      readerAiDigestState.source = sourceSel.value || 'all';
      reloadFromFilters();
    });
  }
  if (starsSel) {
    starsSel.addEventListener('change', function () {
      readerAiDigestState.minStars = starsSel.value || '';
      reloadFromFilters();
    });
  }
  if (grid) {
    grid.addEventListener('click', function (event) {
      var target = event.target;
      if (!(target instanceof HTMLElement)) return;
      var openSched = target.closest('[data-hub-action="open-schedules"]');
      if (openSched) {
        closeReaderAiDigest();
        openReaderAiSchedules();
        return;
      }
      var card = target.closest('[data-hub-run-id]');
      if (!card || !grid.contains(card)) return;
      selectHubCard(Number(card.getAttribute('data-hub-run-id')));
    });
  }
}

const READER_DEDUPE_DISPLAY_KEY = 'reader.dedupeDisplay';

function isReaderDedupeDisplayEnabled() {
  try {
    return localStorage.getItem(READER_DEDUPE_DISPLAY_KEY) === '1';
  } catch {
    return false;
  }
}

function setReaderDedupeDisplayEnabled(on) {
  try {
    localStorage.setItem(READER_DEDUPE_DISPLAY_KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function formatDupCheckDay(date) {
  const d = date instanceof Date ? date : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDupCheckTime(v) {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(v);
  }
}

function escapeDupHtml(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

async function fetchDupClusters(day) {
  const headers = authHeaders();
  if (!headers) {
    redirectToLogin();
    return null;
  }
  const params = new URLSearchParams();
  params.set('day', day || formatDupCheckDay());
  applyArticleScopeQueryParams(params);
  // 查重不需要排序/未读/星级干扰簇列表
  params.delete('sortBy');
  params.delete('sortDir');
  params.delete('unread');
  params.delete('minStars');
  params.delete('dedupe');
  params.delete('scope');
  params.delete('tagId');
  params.delete('categoryId');
  const res = await fetch(
    `${API_BASE_URL}/feed-subscriptions/articles/dup-clusters?${params.toString()}`,
    { headers },
  );
  if (res.status === 401) {
    redirectToLogin();
    return null;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '加载查重失败');
  return data;
}

function renderDupClusters(data) {
  const body = document.getElementById('reader-dup-check-body');
  if (!body) return;
  const clusters = Array.isArray(data && data.clusters) ? data.clusters : [];
  if (!clusters.length) {
    const tip = data && data.checked
      ? '当日没有检测到转载簇。'
      : '今日尚未跑查重任务。管理员可在「定时任务」面板手动触发；其他用户请稍后再试。';
    body.innerHTML = `<div class="reader-dup-check-empty">${escapeDupHtml(tip)}</div>`;
    return;
  }
  body.innerHTML = clusters
    .map((c) => {
      const primary = c.primary || {};
      const title = primary.title || c.sample_title || '（无标题）';
      const meta = [primary.feed_title, formatDupCheckTime(primary.pub_date || primary.created_at)]
        .filter(Boolean)
        .join(' · ');
      const members = Array.isArray(c.members) ? c.members : [];
      const membersHtml = members
        .map((m) => {
          const mTitle = escapeDupHtml(m.title || '（无标题）');
          const mMeta = escapeDupHtml(
            [m.feed_title, formatDupCheckTime(m.pub_date || m.created_at), m.is_primary ? '主文' : '']
              .filter(Boolean)
              .join(' · '),
          );
          const href = m.url ? escapeDupHtml(m.url) : '#';
          return `<a class="reader-dup-member" href="${href}" target="_blank" rel="noopener noreferrer">
            <div class="reader-dup-member-title">${mTitle}</div>
            <div class="reader-dup-member-meta">${mMeta}</div>
          </a>`;
        })
        .join('');
      return `<div class="reader-dup-cluster" data-cluster-id="${c.id}">
        <button type="button" class="reader-dup-cluster-row" aria-expanded="false">
          <div class="reader-dup-cluster-title">${escapeDupHtml(title)}</div>
          <div class="reader-dup-cluster-count">×${Number(c.member_count) || members.length}</div>
          <div class="reader-dup-cluster-meta">${escapeDupHtml(meta)}</div>
        </button>
        <div class="reader-dup-cluster-members">${membersHtml}</div>
      </div>`;
    })
    .join('');
}

async function openReaderDupCheck() {
  const overlay = document.getElementById('reader-dup-check-overlay');
  const dayInput = document.getElementById('reader-dup-check-day');
  const body = document.getElementById('reader-dup-check-body');
  if (!overlay || !body) return;
  if (dayInput && !dayInput.value) dayInput.value = formatDupCheckDay();
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  body.innerHTML = '<div class="reader-dup-check-empty">加载中…</div>';
  try {
    const data = await fetchDupClusters(dayInput ? dayInput.value : formatDupCheckDay());
    if (data) renderDupClusters(data);
  } catch (e) {
    body.innerHTML = `<div class="reader-dup-check-empty">${escapeDupHtml(e.message || String(e))}</div>`;
  }
}

function closeReaderDupCheck() {
  const overlay = document.getElementById('reader-dup-check-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
}

function ensureReaderDupCheck() {
  const btn = document.getElementById('reader-dup-check-btn');
  const overlay = document.getElementById('reader-dup-check-overlay');
  const closeBtn = document.getElementById('reader-dup-check-close');
  const refreshBtn = document.getElementById('reader-dup-check-refresh');
  const dayInput = document.getElementById('reader-dup-check-day');
  const body = document.getElementById('reader-dup-check-body');
  if (!btn || !overlay || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';

  btn.addEventListener('click', () => {
    openReaderDupCheck();
  });
  closeBtn?.addEventListener('click', () => closeReaderDupCheck());
  refreshBtn?.addEventListener('click', () => openReaderDupCheck());
  dayInput?.addEventListener('change', () => openReaderDupCheck());
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeReaderDupCheck();
  });
  body?.addEventListener('click', (ev) => {
    const row = ev.target instanceof HTMLElement ? ev.target.closest('.reader-dup-cluster-row') : null;
    if (!row) return;
    const cluster = row.closest('.reader-dup-cluster');
    if (!cluster) return;
    const open = cluster.classList.toggle('is-open');
    row.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
}

function syncReaderDedupeToggleUi() {
  const btn = document.getElementById('reader-dedupe-toggle-btn');
  if (!btn) return;
  const on = isReaderDedupeDisplayEnabled();
  btn.classList.toggle('is-active', on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.setAttribute('data-tip', on ? '去重已开：列表只显示最早一条' : '去重：列表只显示最早一条');
}

function ensureReaderDedupeToggle() {
  const btn = document.getElementById('reader-dedupe-toggle-btn');
  if (!btn || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';
  syncReaderDedupeToggleUi();
  btn.addEventListener('click', async () => {
    const next = !isReaderDedupeDisplayEnabled();
    setReaderDedupeDisplayEnabled(next);
    syncReaderDedupeToggleUi();
    articleListPage = 1;
    try {
      await loadArticles();
      showMsg(next ? '已开启去重显示' : '已关闭去重显示', false);
    } catch (e) {
      showMsg(e.message || '刷新列表失败', true);
    }
  });
}
async function openReaderAiRecipeManager(editRecipeId) {
  closeReaderAiMenu();
  var overlay = document.getElementById('reader-ai-recipe-manager-overlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  showRecipeManagerList();
  try {
    var recipes = await fetchInsightRecipes(true);
    renderRecipeManagerList(recipes);
    renderReaderAiMenuRecipes(recipes);
    if (editRecipeId) {
      var found = recipes.find(function (r) { return Number(r.id) === Number(editRecipeId); });
      if (found) {
        fillRecipeEditor(found);
        showRecipeManagerEditor();
      }
    }
  } catch (err) {
    showMsg((err && err.message) || '加载配方失败', true);
  }
}

function ensureReaderAiRecipeManager() {
  var overlay = document.getElementById('reader-ai-recipe-manager-overlay');
  if (!overlay || overlay.dataset.bound === '1') return;
  overlay.dataset.bound = '1';

  var closeBtn = document.getElementById('reader-ai-recipe-manager-close');
  var addBtn = document.getElementById('reader-ai-recipe-add-btn');
  var cancelBtn = document.getElementById('reader-ai-recipe-editor-cancel');
  var resetBtn = document.getElementById('reader-ai-recipe-editor-reset');
  var form = document.getElementById('reader-ai-recipe-editor-form');
  var list = document.getElementById('reader-ai-recipe-list');

  if (closeBtn) {
    closeBtn.addEventListener('click', function () {
      closeReaderAiRecipeManager();
    });
  }
  overlay.addEventListener('click', function (event) {
    if (event.target === overlay) closeReaderAiRecipeManager();
  });
  if (addBtn) {
    addBtn.addEventListener('click', function () {
      fillRecipeEditor(null);
      showRecipeManagerEditor();
    });
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function () {
      showRecipeManagerList();
    });
  }
  if (resetBtn) {
    resetBtn.addEventListener('click', async function () {
      var idEl = document.getElementById('reader-ai-recipe-editor-id');
      var id = idEl ? Number(idEl.value) : 0;
      if (!Number.isFinite(id) || id <= 0) return;
      var headers = authHeaders();
      if (!headers) {
        redirectToLogin();
        return;
      }
      try {
        var res = await fetch(API_BASE_URL + '/ai/recipes/' + id + '/reset', {
          method: 'POST',
          headers: headers,
          body: '{}',
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error((data && data.error) || '恢复默认失败');
        readerAiRecipesCache = null;
        var recipes = await fetchInsightRecipes(true);
        renderRecipeManagerList(recipes);
        renderReaderAiMenuRecipes(recipes);
        fillRecipeEditor(data.recipe || null);
        showMsg('已恢复默认提示词', false);
      } catch (err) {
        showMsg((err && err.message) || '恢复默认失败', true);
      }
    });
  }
  if (form) {
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var headers = authHeaders();
      if (!headers) {
        redirectToLogin();
        return;
      }
      var payload = readRecipeEditorPayload();
      if (!payload.name || !payload.system_prompt || !payload.user_prompt_template) {
        showMsg('请填写名称与提示词', true);
        return;
      }
      var idEl = document.getElementById('reader-ai-recipe-editor-id');
      var id = idEl ? Number(idEl.value) : 0;
      var isEdit = Number.isFinite(id) && id > 0;
      try {
        var res = await fetch(
          isEdit ? API_BASE_URL + '/ai/recipes/' + id : API_BASE_URL + '/ai/recipes',
          {
            method: isEdit ? 'PATCH' : 'POST',
            headers: headers,
            body: JSON.stringify(payload),
          }
        );
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error((data && data.error) || '保存失败');
        readerAiRecipesCache = null;
        var recipes = await fetchInsightRecipes(true);
        renderRecipeManagerList(recipes);
        renderReaderAiMenuRecipes(recipes);
        showRecipeManagerList();
        showMsg(isEdit ? '配方已更新' : '配方已创建', false);
      } catch (err) {
        showMsg((err && err.message) || '保存失败', true);
      }
    });
  }
  if (list) {
    list.addEventListener('click', async function (event) {
      var target = event.target;
      if (!(target instanceof HTMLElement)) return;
      var actionBtn = target.closest('[data-recipe-action]');
      if (!(actionBtn instanceof HTMLElement)) return;
      var row = actionBtn.closest('[data-recipe-id]');
      if (!row) return;
      var recipeId = Number(row.getAttribute('data-recipe-id'));
      var action = actionBtn.getAttribute('data-recipe-action');
      var recipes = readerAiRecipesCache || [];
      var found = recipes.find(function (r) { return Number(r.id) === recipeId; });
      if (action === 'edit') {
        fillRecipeEditor(found || { id: recipeId });
        showRecipeManagerEditor();
        return;
      }
      if (action === 'delete') {
        if (!found || found.is_builtin) return;
        if (!window.confirm('确定删除配方「' + (found.name || '') + '」？')) return;
        var headers = authHeaders();
        if (!headers) {
          redirectToLogin();
          return;
        }
        try {
          var res = await fetch(API_BASE_URL + '/ai/recipes/' + recipeId, {
            method: 'DELETE',
            headers: headers,
            body: '{}',
          });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok) throw new Error((data && data.error) || '删除失败');
          readerAiRecipesCache = null;
          var next = await fetchInsightRecipes(true);
          renderRecipeManagerList(next);
          renderReaderAiMenuRecipes(next);
          showMsg('已删除配方', false);
        } catch (err) {
          showMsg((err && err.message) || '删除失败', true);
        }
      }
    });
  }
}

function ensureReaderAiMenu() {
  var btn = document.getElementById('reader-ai-menu-btn');
  var menu = document.getElementById('reader-ai-menu');
  if (!btn || !menu || btn.dataset.aiMenuBound === '1') return;
  btn.dataset.aiMenuBound = '1';
  ensureReaderAiRecipeManager();
  ensureReaderAiDigest();
  ensureReaderAiSchedules();

  btn.addEventListener('click', function (event) {
    event.preventDefault();
    event.stopPropagation();
    if (menu.classList.contains('hidden')) openReaderAiMenu();
    else closeReaderAiMenu();
  });

  menu.addEventListener('click', function (event) {
    var target = event.target;
    if (!(target instanceof HTMLElement)) return;
    var digestBtn = target.closest('[data-ai-action="open-digest"]');
    if (digestBtn && menu.contains(digestBtn)) {
      event.preventDefault();
      event.stopPropagation();
      openReaderAiDigest();
      return;
    }
    var schedBtn = target.closest('[data-ai-action="open-schedules"]');
    if (schedBtn && menu.contains(schedBtn)) {
      event.preventDefault();
      event.stopPropagation();
      openReaderAiSchedules();
      return;
    }
    var manageBtn = target.closest('[data-ai-action="manage-recipes"]');
    if (manageBtn && menu.contains(manageBtn)) {
      event.preventDefault();
      event.stopPropagation();
      openReaderAiRecipeManager();
      return;
    }
    var item = target.closest('[data-ai-recipe-id]');
    if (!item || !menu.contains(item)) return;
    event.preventDefault();
    event.stopPropagation();
    var recipeId = Number(item.getAttribute('data-ai-recipe-id'));
    var label = String(item.textContent || '').trim() || 'AI 分析';
    runReaderAiInsightByRecipeId(recipeId, { label: label });
  });

  document.addEventListener('click', function (event) {
    if (menu.classList.contains('hidden')) return;
    var t = event.target;
    if (t instanceof Node && (menu.contains(t) || btn.contains(t))) return;
    closeReaderAiMenu();
  });

  var overlay = document.getElementById('reader-ai-insight-overlay');
  var closeBtn = document.getElementById('reader-ai-insight-close');
  var copyBtn = document.getElementById('reader-ai-insight-copy');
  var regenBtn = document.getElementById('reader-ai-insight-regen');
  var versionSelect = document.getElementById('reader-ai-insight-version');
  if (closeBtn && closeBtn.dataset.bound !== '1') {
    closeBtn.dataset.bound = '1';
    closeBtn.addEventListener('click', function () {
      closeReaderAiInsightOverlay();
    });
  }
  if (overlay && overlay.dataset.bound !== '1') {
    overlay.dataset.bound = '1';
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeReaderAiInsightOverlay();
    });
  }
  if (copyBtn && copyBtn.dataset.bound !== '1') {
    copyBtn.dataset.bound = '1';
    copyBtn.addEventListener('click', function () {
      var bodyEl = document.getElementById('reader-ai-insight-body');
      var text = '';
      if (bodyEl) {
        text = String(bodyEl.getAttribute('data-raw-md') || bodyEl.textContent || '').trim();
      }
      if (!text || (bodyEl && bodyEl.classList.contains('is-loading'))) {
        showCopyToast('暂无可复制内容', true);
        return;
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          showCopyToast('已复制分析结果', false);
        }).catch(function () {
          showCopyToast('复制失败，请重试', true);
        });
      } else {
        showCopyToast('当前环境不支持复制', true);
      }
    });
  }
  if (regenBtn && regenBtn.dataset.bound !== '1') {
    regenBtn.dataset.bound = '1';
    regenBtn.addEventListener('click', function () {
      regenerateCurrentInsightRecipe();
    });
  }
  if (versionSelect && versionSelect.dataset.bound !== '1') {
    versionSelect.dataset.bound = '1';
    versionSelect.addEventListener('change', function () {
      var runId = Number(versionSelect.value);
      if (!Number.isFinite(runId) || runId <= 0) return;
      if (Number(readerAiInsightState.currentRunId) === runId) return;
      switchInsightRunVersion(runId);
    });
  }

  document.addEventListener('keydown', function (event) {
    var digestOv = document.getElementById('reader-ai-digest-overlay');
    var digestOpen = digestOv && !digestOv.classList.contains('hidden');
    if (digestOpen && (event.key === 'j' || event.key === 'k') && !event.metaKey && !event.ctrlKey && !event.altKey) {
      var tag = event.target && event.target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        event.preventDefault();
        navigateDigestGenerated(event.key === 'j' ? 1 : -1);
        return;
      }
    }
    if (event.key !== 'Escape') return;
    var scheduleOv = document.getElementById('reader-ai-schedule-overlay');
    if (scheduleOv && !scheduleOv.classList.contains('hidden')) {
      closeReaderAiSchedules();
      return;
    }
    if (digestOpen) {
      closeReaderAiDigest();
      return;
    }
    var manager = document.getElementById('reader-ai-recipe-manager-overlay');
    if (manager && !manager.classList.contains('hidden')) {
      closeReaderAiRecipeManager();
      return;
    }
    var ov = document.getElementById('reader-ai-insight-overlay');
    if (ov && !ov.classList.contains('hidden')) {
      closeReaderAiInsightOverlay();
      return;
    }
    closeReaderAiMenu();
  });

  // 预取配方，菜单打开更快
  fetchInsightRecipes(false).then(function (recipes) {
    renderReaderAiMenuRecipes(recipes);
  }).catch(function () {});
  refreshAiDigestBadge();
}

function bindCopyTitlesBtn() {
  var btn = document.getElementById('reader-copy-titles-btn');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var titles = collectCurrentPageTitles();
    if (!titles.length) {
      showCopyToast('当前页面无文章标题', true);
      return;
    }
    var text = titles.join(' ');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () {
        showCopyToast('已复制 ' + titles.length + ' 个标题', false);
      }).catch(function () {
        showCopyToast('复制失败，请重试', true);
      });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showCopyToast('已复制 ' + titles.length + ' 个标题', false);
      } catch (error) {
        showCopyToast('复制失败，请重试', true);
      }
      document.body.removeChild(ta);
    }
  });
}

function bindVoiceReadBtn() {
  var btn = document.getElementById('reader-voice-read-btn');
  if (!btn) return;

  btn.addEventListener('click', function () {
    if (voicePlaying) {
      stopVoiceRead();
      return;
    }
    unlockVoiceAudioPlayback();
    startVoiceRead();
  });
}

function setVoiceBtnState(playing) {
  var btn = document.getElementById('reader-voice-read-btn');
  if (!btn) return;
  if (playing) {
    btn.classList.add('is-playing');
    var label = btn.querySelector('span');
    if (label) label.textContent = '停止朗读';
    btn.setAttribute('aria-label', '停止朗读');
    btn.title = '停止朗读';
  } else {
    btn.classList.remove('is-playing');
    var label = btn.querySelector('span');
    if (label) label.textContent = '语音朗读';
    btn.setAttribute('aria-label', '语音朗读');
    btn.title = '语音朗读';
  }
}

async function fetchPiperAudio(text, speed) {
  var res = await fetch(getVoiceTtsApiUrl() + '/api/tts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text: text,
      speed: speed || VOICE_TTS_SPEED
    }),
    signal: voiceAbortCtrl.signal
  });

  if (!res.ok) {
    var errData = await res.json().catch(function () { return {}; });
    throw new Error(errData.error || 'TTS 请求失败 (' + res.status + ')');
  }

  var blob = await res.blob();
  if (!blob || !blob.size) throw new Error('未收到音频数据');
  return blob;
}

function playAudioBlob(blob) {
  if (!blob || blob.size < 1000) {
    return Promise.reject(new Error('音频数据异常'));
  }

  clearVoiceAudioObjectUrl();
  voiceAudioObjectUrl = URL.createObjectURL(blob);

  return new Promise(function (resolve, reject) {
    var audio = prepareVoiceAudioElement();
    var settled = false;

    function finishResolve() {
      if (settled) return;
      settled = true;
      resolve();
    }

    function finishReject(err) {
      if (settled) return;
      settled = true;
      reject(err);
    }

    function startPlayback() {
      audio.muted = false;
      audio.volume = 1;
      var playPromise = audio.play();
      if (!playPromise || typeof playPromise.then !== 'function') return;
      playPromise.catch(function (err) {
        console.warn('Voice autoplay blocked, waiting for user gesture:', err);
        voicePaused = true;
        voiceAwaitingUserPlay = true;
        updatePauseBtnState(true);
        showMsg('音频已就绪，请点击播放开始朗读', false);
        var msgEl = document.getElementById('voice-reader-overlay-msg');
        if (msgEl) msgEl.textContent = '音频已就绪，请点击播放开始朗读';
      });
    }

    audio.onended = finishResolve;
    audio.onerror = function () { finishReject(new Error('音频播放失败')); };
    audio.ontimeupdate = function () { updateVoiceSeekBar(); };
    audio.src = voiceAudioObjectUrl;

    if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      startPlayback();
    } else {
      audio.addEventListener('canplay', startPlayback, { once: true });
      audio.load();
    }
  });
}

async function startVoiceRead() {
  unlockVoiceAudioPlayback();

  var text = collectTitlesForVoice();
  if (!text) { showMsg('当前页面无文章标题', true); return; }

  var chunks = splitTextForVoiceTts(text, VOICE_TTS_MAX_CHARS);
  if (!chunks.length) { showMsg('当前页面无文章标题', true); return; }

  voicePlaying = true;
  voicePaused = false;
  voiceAwaitingUserPlay = false;
  setVoiceBtnState(true);
  showVoiceOverlay('正在生成语音…');
  showMsg('正在生成语音…', false);

  voiceAbortCtrl = new AbortController();

  try {
    for (var i = 0; i < chunks.length; i++) {
      if (!voicePlaying || !voiceAbortCtrl) break;

      var progressText = chunks.length > 1
        ? '正在生成语音…（' + (i + 1) + '/' + chunks.length + '）'
        : '正在生成语音…';
      showVoiceOverlay(progressText);
      showMsg(progressText, false);

      var blob = await fetchPiperAudio(chunks[i], VOICE_TTS_SPEED);

      showMsg('正在朗读…', false);
      var msgEl = document.getElementById('voice-reader-overlay-msg');
      if (msgEl) {
        msgEl.textContent = chunks.length > 1
          ? '正在朗读…（' + (i + 1) + '/' + chunks.length + '）'
          : '正在朗读…';
      }

      await playAudioBlob(blob);
    }

    if (voicePlaying) showMsg('朗读完成', false);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      showMsg('已停止朗读', false);
    } else {
      console.error('Voice read error:', err);
      showMsg(err.message || '语音朗读失败', true);
    }
  } finally {
    if (voiceAbortCtrl) voicePlaying = false;
    voicePaused = false;
    voiceAbortCtrl = null;
    setVoiceBtnState(false);
    hideVoiceOverlay();
  }
}

function stopVoiceRead() {
  if (voiceAbortCtrl) {
    voiceAbortCtrl.abort();
    voiceAbortCtrl = null;
  }
  if (voiceAudioEl) {
    try { voiceAudioEl.pause(); voiceAudioEl.src = ''; voiceAudioEl.load(); } catch (e) {}
    voiceAudioEl = null;
  }
  clearVoiceAudioObjectUrl();
  if (voiceAudioCtx) {
    try { voiceAudioCtx.close(); } catch (e) {}
    voiceAudioCtx = null;
  }
  voicePlaying = false;
  voicePaused = false;
  voiceAwaitingUserPlay = false;
  setVoiceBtnState(false);
  hideVoiceOverlay();
}

// ========== 语音朗读结束 ==========

// ========== 自动刷新与提示音 ==========
let readerAutoRefreshTimer = null;
let readerRefreshAudioCtx = null;
const READER_AUTO_REFRESH_INTERVAL_DEFAULT = 60 * 1000;
const READER_AUTO_REFRESH_STORAGE_KEY = 'article_reader_auto_refresh_interval';
const READER_SYSTEM_NOTIFY_STORAGE_KEY = 'article_reader_system_notify';
const READER_SOUND_ALERT_STORAGE_KEY = 'article_reader_sound_alert';

function readReaderAutoRefreshInterval() {
  try {
    const raw = localStorage.getItem(READER_AUTO_REFRESH_STORAGE_KEY);
    if (!raw) return READER_AUTO_REFRESH_INTERVAL_DEFAULT;
    const num = parseInt(raw, 10);
    if (Number.isFinite(num) && (num === 0 || (num >= 30000 && num <= 3600000))) return num;
    return READER_AUTO_REFRESH_INTERVAL_DEFAULT;
  } catch (e) {
    return READER_AUTO_REFRESH_INTERVAL_DEFAULT;
  }
}

function saveReaderAutoRefreshInterval(value) {
  try {
    localStorage.setItem(READER_AUTO_REFRESH_STORAGE_KEY, String(value));
  } catch (e) {}
}

function readReaderSystemNotifyEnabled() {
  try {
    return localStorage.getItem(READER_SYSTEM_NOTIFY_STORAGE_KEY) === '1';
  } catch (e) {
    return false;
  }
}

function saveReaderSystemNotifyEnabled(enabled) {
  try {
    localStorage.setItem(READER_SYSTEM_NOTIFY_STORAGE_KEY, enabled ? '1' : '0');
  } catch (e) {}
}

function readReaderSoundAlertEnabled() {
  try {
    return localStorage.getItem(READER_SOUND_ALERT_STORAGE_KEY) === '1';
  } catch (e) {
    return false;
  }
}

function saveReaderSoundAlertEnabled(enabled) {
  try {
    localStorage.setItem(READER_SOUND_ALERT_STORAGE_KEY, enabled ? '1' : '0');
  } catch (e) {}
}

function syncReaderNotifySettingsMenu() {
  const notifyRow = document.getElementById('reader-settings-notify-row');
  const soundRow = document.getElementById('reader-settings-sound-row');
  if (notifyRow) notifyRow.setAttribute('aria-checked', readReaderSystemNotifyEnabled() ? 'true' : 'false');
  if (soundRow) soundRow.setAttribute('aria-checked', readReaderSoundAlertEnabled() ? 'true' : 'false');
  syncImportanceThemeSettingsMenu();
}

async function requestReaderNotificationPermission() {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch (e) {
    return false;
  }
}

function showReaderSystemNotification(title, body) {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;
  try {
    const n = new Notification(title || 'FeedGen', {
      body: body || '',
      tag: 'feedgen-refresh',
      renotify: true,
    });
    n.onclick = function () {
      try {
        window.focus();
      } catch (e) {}
      try {
        n.close();
      } catch (e2) {}
    };
    return true;
  } catch (e) {
    console.warn('showReaderSystemNotification failed:', e);
    return false;
  }
}

function ensureReaderNotifySettingsMenu() {
  const menu = document.getElementById('reader-settings-menu');
  if (!menu || menu.dataset.notifySettingsBound === '1') return;
  menu.dataset.notifySettingsBound = '1';

  const notifyRow = document.getElementById('reader-settings-notify-row');
  const soundRow = document.getElementById('reader-settings-sound-row');

  if (notifyRow) {
    notifyRow.addEventListener('click', async function (event) {
      event.preventDefault();
      event.stopPropagation();
      const next = !readReaderSystemNotifyEnabled();
      if (next) {
        const granted = await requestReaderNotificationPermission();
        if (!granted) {
          saveReaderSystemNotifyEnabled(false);
          syncReaderNotifySettingsMenu();
          if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
            showMsg('系统通知权限被拒绝，请在浏览器设置中允许', true);
          } else if (typeof Notification === 'undefined') {
            showMsg('当前浏览器不支持系统通知', true);
          } else {
            showMsg('未获得系统通知权限', true);
          }
          return;
        }
      }
      saveReaderSystemNotifyEnabled(next);
      syncReaderNotifySettingsMenu();
    });
  }

  if (soundRow) {
    soundRow.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      const next = !readReaderSoundAlertEnabled();
      saveReaderSoundAlertEnabled(next);
      syncReaderNotifySettingsMenu();
      if (next) {
        unlockReaderRefreshAudio();
        playReaderRefreshSound();
      }
    });
  }

  menu.querySelectorAll('[data-importance-theme]').forEach((btn) => {
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      const theme = normalizeImportanceTheme(btn.getAttribute('data-importance-theme'));
      saveImportanceTheme(theme);
      applyImportanceThemeToList();
      syncImportanceThemeSettingsMenu();
    });
  });

  syncReaderNotifySettingsMenu();
  applyImportanceThemeToList();
}

function getActiveReaderRefreshInterval() {
  if (bulletinActive) return readBulletinRefreshInterval();
  return readReaderAutoRefreshInterval();
}

function unlockReaderRefreshAudio() {
  try {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return;
    if (!readerRefreshAudioCtx || readerRefreshAudioCtx.state === 'closed') {
      readerRefreshAudioCtx = new AudioContextCtor();
    }
    if (readerRefreshAudioCtx.state === 'suspended') {
      readerRefreshAudioCtx.resume().catch(function () {});
    }
  } catch (e) {}
}

function playReaderRefreshSound() {
  try {
    unlockReaderRefreshAudio();
    if (!readerRefreshAudioCtx) return;
    const ctx = readerRefreshAudioCtx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1174.66, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  } catch (e) {
    console.warn('playReaderRefreshSound failed:', e);
  }
}

function snapshotArticleIdsForRefresh() {
  if (bulletinActive) {
    const ids = new Set();
    document
      .querySelectorAll('.bulletin-feed-card:not(.is-hidden) .bulletin-feed-article-item[data-bulletin-article-id]')
      .forEach((el) => {
        const id = String(el.getAttribute('data-bulletin-article-id') || '').trim();
        if (id) ids.add(id);
      });
    return ids;
  }
  return new Set(
    (currentArticles || [])
      .map((a) => (a?.id != null ? String(a.id) : ''))
      .filter(Boolean)
  );
}

function collectNewArticlesSince(prevSnapshot, prevTotal) {
  const items = [];
  const seenTitles = new Set();

  function pushItem(rawTitle, rawUrl) {
    const t = String(rawTitle || '').trim();
    if (!t || seenTitles.has(t)) return;
    seenTitles.add(t);
    items.push({
      title: t,
      url: String(rawUrl || '').trim()
    });
  }

  if (bulletinActive) {
    const nodes = document.querySelectorAll(
      '.bulletin-feed-card:not(.is-hidden) .bulletin-feed-article-item[data-bulletin-article-id]'
    );
    nodes.forEach((el) => {
      const id = String(el.getAttribute('data-bulletin-article-id') || '').trim();
      if (!id) return;
      if (prevSnapshot && prevSnapshot.size > 0 && prevSnapshot.has(id)) return;
      const titleEl = el.querySelector('.bulletin-feed-article-title');
      pushItem(
        titleEl ? titleEl.textContent : '',
        el.getAttribute('data-bulletin-article-url') || ''
      );
    });
    return { count: items.length, items: items };
  }

  const nextIds = new Set();
  (currentArticles || []).forEach((a) => {
    const id = a?.id != null ? String(a.id) : '';
    if (!id) return;
    nextIds.add(id);
    if (prevSnapshot && prevSnapshot.size > 0 && !prevSnapshot.has(id)) {
      pushItem(
        typeof getArticleDisplayTitle === 'function' ? getArticleDisplayTitle(a) : a.title,
        a?.url || ''
      );
    }
  });

  let idDelta = 0;
  if (prevSnapshot && prevSnapshot.size > 0) {
    for (const id of nextIds) {
      if (!prevSnapshot.has(id)) idDelta += 1;
    }
  }

  const prevCount = Number(prevTotal);
  const nextCount = Number(articleTotalCount);
  let totalDelta = 0;
  if (Number.isFinite(prevCount) && Number.isFinite(nextCount) && nextCount > prevCount) {
    totalDelta = nextCount - prevCount;
  }
  const count = Math.max(totalDelta, idDelta, items.length);
  return { count: count, items: items };
}

function formatReaderRefreshNotifyText(newCount, items) {
  var n = Number(newCount) || 0;
  var list = Array.isArray(items) ? items : [];
  var lines = [n + ' 条新文章'];
  for (var i = 0; i < list.length; i++) {
    var entry = list[i];
    var title = typeof entry === 'string' ? entry : entry && entry.title;
    if (title) lines.push(String(title));
  }
  if (n > list.length && list.length > 0) {
    lines.push('…另有 ' + (n - list.length) + ' 条未在本页');
  }
  return lines.join('\n');
}

function resetReaderRefreshToastGeometry(toast) {
  if (!toast) return;
  toast._placed = false;
  toast.classList.remove('is-placed', 'is-dragging', 'is-resizing');
  toast.style.left = '';
  toast.style.top = '';
  toast.style.width = '';
  toast.style.height = '';
  toast.style.right = '';
  toast.style.bottom = '';
  toast.style.transform = '';
}

function clampReaderRefreshToastRect(left, top, width, height) {
  var minW = 180;
  var minH = 72;
  var maxW = Math.max(minW, window.innerWidth - 16);
  var maxH = Math.max(minH, window.innerHeight - 16);
  var w = Math.min(Math.max(width, minW), maxW);
  var h = Math.min(Math.max(height, minH), maxH);
  var l = Math.min(Math.max(left, 8), Math.max(8, window.innerWidth - w - 8));
  var t = Math.min(Math.max(top, 8), Math.max(8, window.innerHeight - h - 8));
  return { left: l, top: t, width: w, height: h };
}

function placeReaderRefreshToast(toast, left, top, width, height) {
  if (!toast) return;
  var rect = toast.getBoundingClientRect();
  var next = clampReaderRefreshToastRect(
    left != null ? left : rect.left,
    top != null ? top : rect.top,
    width != null ? width : rect.width,
    height != null ? height : rect.height
  );
  toast._placed = true;
  toast.classList.add('is-placed');
  toast.style.left = next.left + 'px';
  toast.style.top = next.top + 'px';
  toast.style.width = next.width + 'px';
  toast.style.height = next.height + 'px';
  toast.style.transform = 'none';
}

function ensureReaderRefreshToastPlaced(toast) {
  if (!toast || toast._placed) return;
  var rect = toast.getBoundingClientRect();
  placeReaderRefreshToast(toast, rect.left, rect.top, rect.width, rect.height);
}

function hideReaderRefreshToast() {
  var toast = document.getElementById('reader-refresh-toast');
  if (!toast) return;
  clearTimeout(toast._timer);
  toast._timer = null;
  toast._pinned = false;
  toast.classList.remove('is-visible', 'is-pinned', 'is-dragging', 'is-resizing');
  resetReaderRefreshToastGeometry(toast);
  if (toast._outsideHandler) {
    document.removeEventListener('mousedown', toast._outsideHandler, true);
    toast._outsideHandler = null;
  }
  if (toast._moveHandler) {
    document.removeEventListener('mousemove', toast._moveHandler, true);
    document.removeEventListener('mouseup', toast._upHandler, true);
    toast._moveHandler = null;
    toast._upHandler = null;
    toast._dragState = null;
  }
}

function pinReaderRefreshToast(toast) {
  if (!toast) return;
  clearTimeout(toast._timer);
  toast._timer = null;
  toast._pinned = true;
  toast.classList.add('is-pinned');
  if (!toast._outsideHandler) {
    toast._outsideHandler = function (e) {
      if (!toast.classList.contains('is-visible')) return;
      if (toast._dragState) return;
      if (toast.contains(e.target)) return;
      hideReaderRefreshToast();
    };
    document.addEventListener('mousedown', toast._outsideHandler, true);
  }
}

function buildReaderRefreshToastHtml(newCount, items) {
  var n = Number(newCount) || 0;
  var list = Array.isArray(items) ? items : [];
  var html =
    '<div class="reader-refresh-toast-head">' +
    '<span class="reader-refresh-toast-head-label">' +
    escapeHtml(n + ' 条新文章') +
    '</span>' +
    '<span class="reader-refresh-toast-head-hint">拖动 / 边缘缩放</span>' +
    '</div>' +
    '<div class="reader-refresh-toast-body">';
  if (list.length) {
    html += '<div class="reader-refresh-toast-list">';
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      var title = '';
      var url = '';
      if (typeof entry === 'string') {
        title = entry;
      } else if (entry) {
        title = String(entry.title || '');
        url = String(entry.url || '').trim();
      }
      if (!title) continue;
      if (url) {
        html +=
          '<a class="reader-refresh-toast-link" href="' +
          escapeHtml(url) +
          '" target="_blank" rel="noopener">' +
          escapeHtml(title) +
          '</a>';
      } else {
        html += '<span class="reader-refresh-toast-plain">' + escapeHtml(title) + '</span>';
      }
    }
    html += '</div>';
  }
  if (n > list.length && list.length > 0) {
    html +=
      '<div class="reader-refresh-toast-more">' +
      escapeHtml('…另有 ' + (n - list.length) + ' 条未在本页') +
      '</div>';
  }
  html += '</div>';
  var edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  for (var e = 0; e < edges.length; e++) {
    html += '<span class="reader-refresh-toast-resize" data-resize="' + edges[e] + '"></span>';
  }
  return html;
}

function bindReaderRefreshToastInteract(toast) {
  if (!toast || toast.dataset.interactBound === '1') return;
  toast.dataset.interactBound = '1';

  toast.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    e.stopPropagation();

    var resizeEl = e.target.closest('[data-resize]');
    var onLink = !!e.target.closest('a.reader-refresh-toast-link');
    var onHead = !!e.target.closest('.reader-refresh-toast-head');
    if (!resizeEl && onLink) return;
    if (!resizeEl && !onHead && !e.target.classList.contains('reader-refresh-toast-resize')) {
      // 点内容区只钉住，不拖动，避免和滚动/点链接冲突
      pinReaderRefreshToast(toast);
      return;
    }

    pinReaderRefreshToast(toast);
    ensureReaderRefreshToastPlaced(toast);

    var startRect = toast.getBoundingClientRect();
    toast._dragState = {
      mode: resizeEl ? 'resize' : 'drag',
      edge: resizeEl ? resizeEl.getAttribute('data-resize') : '',
      startX: e.clientX,
      startY: e.clientY,
      left: startRect.left,
      top: startRect.top,
      width: startRect.width,
      height: startRect.height
    };
    toast.classList.toggle('is-dragging', toast._dragState.mode === 'drag');
    toast.classList.toggle('is-resizing', toast._dragState.mode === 'resize');
    e.preventDefault();

    toast._moveHandler = function (ev) {
      var state = toast._dragState;
      if (!state) return;
      var dx = ev.clientX - state.startX;
      var dy = ev.clientY - state.startY;
      if (state.mode === 'drag') {
        placeReaderRefreshToast(toast, state.left + dx, state.top + dy, state.width, state.height);
        return;
      }
      var left = state.left;
      var top = state.top;
      var width = state.width;
      var height = state.height;
      var edge = state.edge || '';
      if (edge.indexOf('e') !== -1) width = state.width + dx;
      if (edge.indexOf('s') !== -1) height = state.height + dy;
      if (edge.indexOf('w') !== -1) {
        width = state.width - dx;
        left = state.left + dx;
      }
      if (edge.indexOf('n') !== -1) {
        height = state.height - dy;
        top = state.top + dy;
      }
      // 触达最小尺寸时锁住对侧，避免反向跳动
      var minW = 180;
      var minH = 72;
      if (edge.indexOf('w') !== -1 && width < minW) {
        left = state.left + state.width - minW;
        width = minW;
      }
      if (edge.indexOf('n') !== -1 && height < minH) {
        top = state.top + state.height - minH;
        height = minH;
      }
      placeReaderRefreshToast(toast, left, top, width, height);
    };

    toast._upHandler = function () {
      toast.classList.remove('is-dragging', 'is-resizing');
      toast._dragState = null;
      if (toast._moveHandler) {
        document.removeEventListener('mousemove', toast._moveHandler, true);
        toast._moveHandler = null;
      }
      if (toast._upHandler) {
        document.removeEventListener('mouseup', toast._upHandler, true);
        toast._upHandler = null;
      }
    };

    document.addEventListener('mousemove', toast._moveHandler, true);
    document.addEventListener('mouseup', toast._upHandler, true);
  });

  toast.addEventListener('click', function (e) {
    e.stopPropagation();
    pinReaderRefreshToast(toast);
  });
}

function showRefreshToast(newCount, items) {
  var toast = document.getElementById('reader-refresh-toast');
  var host = document.body;
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'reader-refresh-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
  }
  if (toast.parentNode !== host) {
    host.appendChild(toast);
  }
  bindReaderRefreshToastInteract(toast);

  var keepGeometry = !!toast._pinned && !!toast._placed;
  var savedLeft = keepGeometry ? toast.style.left : '';
  var savedTop = keepGeometry ? toast.style.top : '';
  var savedWidth = keepGeometry ? toast.style.width : '';
  var savedHeight = keepGeometry ? toast.style.height : '';

  toast.innerHTML = buildReaderRefreshToastHtml(newCount, items);
  toast.classList.add('is-visible');
  clearTimeout(toast._timer);
  toast._timer = null;

  if (keepGeometry) {
    toast._placed = true;
    toast.classList.add('is-placed');
    toast.style.left = savedLeft;
    toast.style.top = savedTop;
    toast.style.width = savedWidth;
    toast.style.height = savedHeight;
    toast.style.transform = 'none';
    pinReaderRefreshToast(toast);
    return;
  }

  if (!toast._pinned) {
    resetReaderRefreshToastGeometry(toast);
  }

  if (toast._pinned) {
    pinReaderRefreshToast(toast);
    return;
  }

  toast._pinned = false;
  toast.classList.remove('is-pinned');
  var lineCount = 1 + (Array.isArray(items) ? items.length : 0);
  var hideMs = Math.min(8000, Math.max(2500, 1500 + lineCount * 900));
  toast._timer = setTimeout(function () {
    if (toast._pinned) return;
    hideReaderRefreshToast();
  }, hideMs);
}

function tryMeoPageNotify(opts) {
  var handler =
    typeof window !== 'undefined' &&
    window.webkit &&
    window.webkit.messageHandlers &&
    window.webkit.messageHandlers.meoPageNotify;
  if (!handler || typeof handler.postMessage !== 'function') return false;
  try {
    handler.postMessage({
      type: 'notify',
      title: (opts && opts.title) || 'FeedGen',
      body: (opts && opts.body) || '',
      tag: (opts && opts.tag) || 'feedgen-refresh',
      count: (opts && opts.count) || 0
    });
    return true;
  } catch (e) {
    return false;
  }
}

function notifyReaderRefresh(newCount, items) {
  var n = Number(newCount) || 0;
  if (n <= 0) return;
  var list = Array.isArray(items) ? items : [];
  var body = formatReaderRefreshNotifyText(n, list);
  showRefreshToast(n, list);
  if (readReaderSystemNotifyEnabled()) {
    showReaderSystemNotification('FeedGen', body);
    tryMeoPageNotify({
      title: 'FeedGen',
      body: body,
      tag: 'feedgen-refresh',
      count: n
    });
  }
  if (readReaderSoundAlertEnabled()) {
    playReaderRefreshSound();
  }
}

async function performReaderDataRefresh(options = {}) {
  const silent = !!options.silent;
  const playSound = !!options.playSound;
  const headers = authHeaders();
  if (!headers) return false;
  const prevSnapshot = silent && playSound ? snapshotArticleIdsForRefresh() : null;
  const prevTotal = silent && playSound ? articleTotalCount : null;
  try {
    await loadMenu();
    if (bulletinActive) {
      if (silent) {
        await refreshBulletinCards();
      } else {
        await loadBulletinBoard();
      }
    } else {
      await loadArticles({ silent });
    }
    if (playSound) {
      const collected = collectNewArticlesSince(prevSnapshot, prevTotal);
      if (collected.count > 0) {
        notifyReaderRefresh(collected.count, collected.items);
      }
    }
    return true;
  } catch (error) {
    console.error('performReaderDataRefresh failed:', error);
    if (!silent) showMsg(error.message || '刷新失败', true);
    return false;
  }
}

function syncReaderAutoRefreshMenu() {
  const menu = document.getElementById('reader-layout-menu');
  if (!menu) return;
  const current = readReaderAutoRefreshInterval();
  menu.querySelectorAll('.article-reader-auto-refresh-option').forEach((btn) => {
    const value = parseInt(btn.getAttribute('data-auto-refresh'), 10);
    btn.classList.toggle('active', Number.isFinite(value) && value === current);
  });
}

function scheduleReaderAutoRefresh() {
  if (readerAutoRefreshTimer) {
    clearTimeout(readerAutoRefreshTimer);
    readerAutoRefreshTimer = null;
  }
  const interval = getActiveReaderRefreshInterval();
  if (interval <= 0) return;
  readerAutoRefreshTimer = setTimeout(async function () {
    if (document.hidden) {
      scheduleReaderAutoRefresh();
      return;
    }
    await performReaderDataRefresh({ silent: true, playSound: true });
    scheduleReaderAutoRefresh();
  }, interval);
}

function ensureReaderAutoRefreshMenu() {
  const menu = document.getElementById('reader-layout-menu');
  if (!menu || menu.dataset.autoRefreshBound === '1') return;
  menu.dataset.autoRefreshBound = '1';
  menu.querySelectorAll('.article-reader-auto-refresh-option').forEach((btn) => {
    btn.addEventListener('click', function () {
      const value = parseInt(btn.getAttribute('data-auto-refresh'), 10);
      if (!Number.isFinite(value)) return;
      saveReaderAutoRefreshInterval(value);
      syncReaderAutoRefreshMenu();
      scheduleReaderAutoRefresh();
    });
  });
  syncReaderAutoRefreshMenu();
}

const READER_CATEGORY_HIDDEN_STORAGE_KEY = 'article_reader_category_hidden';

function isReaderMobileViewport() {
  return (
    window.matchMedia('(max-width: 896px)').matches ||
    window.matchMedia('(orientation: portrait)').matches
  );
}

function hasExplicitReaderCategoryPreference() {
  try {
    const raw = localStorage.getItem(READER_CATEGORY_HIDDEN_STORAGE_KEY);
    return raw === '1' || raw === '0';
  } catch (e) {
    return false;
  }
}

function readReaderCategoryHidden() {
  try {
    const raw = localStorage.getItem(READER_CATEGORY_HIDDEN_STORAGE_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return isReaderMobileViewport();
  } catch (e) {
    return isReaderMobileViewport();
  }
}

function saveReaderCategoryHidden(hidden) {
  try {
    localStorage.setItem(READER_CATEGORY_HIDDEN_STORAGE_KEY, hidden ? '1' : '0');
  } catch (e) {}
}

function applyReaderCategoryHidden(hidden) {
  const layoutEl = document.querySelector('.article-reader-layout');
  if (!layoutEl) return;
  const mobile = isReaderMobileViewport();
  layoutEl.classList.toggle('is-category-hidden', !!hidden && !mobile);
  layoutEl.classList.toggle('is-category-visible', !hidden && mobile);
}

function syncReaderCategoryToggleMenu() {
  const btn = document.querySelector('.article-reader-toggle-category-option');
  if (!btn) return;
  btn.textContent = readReaderCategoryHidden() ? '显示分类' : '隐藏分类';
}

function refreshReaderCategoryVisibility() {
  applyReaderCategoryHidden(readReaderCategoryHidden());
  syncReaderCategoryToggleMenu();
}

function ensureReaderCategoryToggleMenu() {
  const btn = document.querySelector('.article-reader-toggle-category-option');
  if (!btn || btn.dataset.categoryToggleBound === '1') return;
  btn.dataset.categoryToggleBound = '1';
  btn.addEventListener('click', function () {
    const nextHidden = !readReaderCategoryHidden();
    saveReaderCategoryHidden(nextHidden);
    applyReaderCategoryHidden(nextHidden);
    syncReaderCategoryToggleMenu();
  });
  refreshReaderCategoryVisibility();
  if (!window.__readerCategoryViewportBound) {
    window.__readerCategoryViewportBound = true;
    const onViewportChange = function () {
      if (!hasExplicitReaderCategoryPreference()) {
        refreshReaderCategoryVisibility();
        return;
      }
      applyReaderCategoryHidden(readReaderCategoryHidden());
    };
    window.matchMedia('(max-width: 896px)').addEventListener('change', onViewportChange);
    window.matchMedia('(orientation: portrait)').addEventListener('change', onViewportChange);
  }
}

// ========== 板报布局 ==========
let bulletinActive = false;
const BULLETIN_REFRESH_INTERVAL = 60 * 1000;
const BULLETIN_ARTICLES_PER_FEED = 100;
const BULLETIN_STORAGE_HIDDEN = 'article_reader_bulletin_hidden';
const BULLETIN_STORAGE_ORDER = 'article_reader_bulletin_order';
const BULLETIN_STORAGE_COLUMNS = 'article_reader_bulletin_columns';
const BULLETIN_STORAGE_REFRESH = 'article_reader_bulletin_refresh_interval';
const BULLETIN_STORAGE_SHOW_TIME = 'article_reader_bulletin_show_time';

function readBulletinHiddenFeedIds() {
  try {
    const raw = localStorage.getItem(BULLETIN_STORAGE_HIDDEN);
    if (!raw) return [];
    return raw.split(',').map(function (id) { return parseInt(id, 10); }).filter(function (id) { return Number.isFinite(id); });
  } catch (e) { return []; }
}

function saveBulletinHiddenFeedIds(ids) {
  try {
    localStorage.setItem(BULLETIN_STORAGE_HIDDEN, (ids || []).join(','));
  } catch (e) {}
}

function readBulletinFeedOrder() {
  try {
    const raw = localStorage.getItem(BULLETIN_STORAGE_ORDER);
    if (!raw) return [];
    return raw.split(',').map(function (id) { return parseInt(id, 10); }).filter(function (id) { return Number.isFinite(id); });
  } catch (e) { return []; }
}

function saveBulletinFeedOrder(ids) {
  try {
    localStorage.setItem(BULLETIN_STORAGE_ORDER, (ids || []).join(','));
  } catch (e) {}
}

function readBulletinColumns() {
  try {
    var raw = localStorage.getItem(BULLETIN_STORAGE_COLUMNS);
    if (!raw) return 'auto';
    var num = parseInt(raw, 10);
    if (Number.isFinite(num) && num >= 1 && num <= 8) return num;
    return 'auto';
  } catch (e) { return 'auto'; }
}

function saveBulletinColumns(value) {
  try {
    localStorage.setItem(BULLETIN_STORAGE_COLUMNS, String(value));
  } catch (e) {}
}

function applyBulletinColumns() {
  var list = document.getElementById('article-reader-list');
  if (!list) return;
  var cols = readBulletinColumns();
  if (cols === 'auto') {
    list.style.gridTemplateColumns = '';
  } else {
    list.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
  }
}

function readBulletinRefreshInterval() {
  try {
    var raw = localStorage.getItem(BULLETIN_STORAGE_REFRESH);
    if (!raw) return BULLETIN_REFRESH_INTERVAL;
    var num = parseInt(raw, 10);
    if (Number.isFinite(num) && num >= 30000 && num <= 3600000) return num;
    return BULLETIN_REFRESH_INTERVAL;
  } catch (e) { return BULLETIN_REFRESH_INTERVAL; }
}

function saveBulletinRefreshInterval(value) {
  try {
    localStorage.setItem(BULLETIN_STORAGE_REFRESH, String(value));
  } catch (e) {}
}

function readBulletinShowTime() {
  try {
    var raw = localStorage.getItem(BULLETIN_STORAGE_SHOW_TIME);
    if (raw === '0') return false;
    return true;
  } catch (e) { return true; }
}

function saveBulletinShowTime(show) {
  try {
    localStorage.setItem(BULLETIN_STORAGE_SHOW_TIME, show ? '1' : '0');
  } catch (e) {}
}

function applyBulletinShowTime() {
  var list = document.getElementById('article-reader-list');
  if (!list) return;
  list.classList.toggle('bulletin-hide-time', !readBulletinShowTime());
}

function getBulletinFeeds() {
  var feeds = [];
  (menuState || []).forEach(function (group) {
    (group.feeds || []).forEach(function (feed) {
      feeds.push(feed);
    });
  });
  return feeds;
}

function sortFeedsByBulletinOrder(feeds) {
  var order = readBulletinFeedOrder();
  var hidden = readBulletinHiddenFeedIds();
  var orderedIds = new Set(order);
  var feedMap = {};
  feeds.forEach(function (f) { feedMap[f.id] = f; });

  var result = [];
  order.forEach(function (id) {
    if (feedMap[id] && hidden.indexOf(id) === -1) {
      result.push(feedMap[id]);
    }
  });
  feeds.forEach(function (f) {
    if (!orderedIds.has(f.id) && hidden.indexOf(f.id) === -1) {
      result.push(f);
    }
  });
  return result;
}

function ensureMenuLoadedForBulletin() {
  if (menuState && menuState.length > 0) {
    startBulletinMode();
    return;
  }
  loadMenu().then(startBulletinMode).catch(function (err) {
    showMsg(err.message || '加载 Feed 菜单失败', true);
  });
}

function startBulletinMode() {
  bulletinActive = true;
  var customizeBtn = document.getElementById('reader-bulletin-customize-btn');
  if (customizeBtn) customizeBtn.classList.remove('hidden');
  applyBulletinColumns();
  applyBulletinShowTime();
  loadBulletinBoard();
  scheduleReaderAutoRefresh();
}

function stopBulletinMode() {
  bulletinActive = false;
  var customizeBtn = document.getElementById('reader-bulletin-customize-btn');
  if (customizeBtn) customizeBtn.classList.add('hidden');
  var list = document.getElementById('article-reader-list');
  if (list) list.innerHTML = '';
  var loading = document.getElementById('article-reader-loading');
  if (loading) loading.classList.add('hidden');
}

async function loadBulletinBoard() {
  if (!bulletinActive) return;
  var feeds = getBulletinFeeds();
  if (!feeds.length) {
    renderBulletinBoard([], {});
    return;
  }
  var visibleFeeds = sortFeedsByBulletinOrder(feeds);
  if (!visibleFeeds.length) {
    renderBulletinBoard([], {});
    return;
  }

  showMsg('');

  var headers = authHeaders();
  if (!headers) return;

  var feedMap = {};
  visibleFeeds.forEach(function (f) { feedMap[f.id] = { feed: f, articles: [], loading: true }; });
  renderBulletinBoard(visibleFeeds, feedMap);

  var feedIds = visibleFeeds.map(function (f) { return f.id; });
  var concurrency = 5;
  var index = 0;

  function fetchNext() {
    if (index >= feedIds.length) return Promise.resolve();
    var batch = [];
    var end = Math.min(index + concurrency, feedIds.length);
    for (var i = index; i < end; i++) {
      batch.push(fetchFeedBulletinArticles(feedIds[i]));
    }
    index = end;
    return Promise.all(batch).then(function () {
      return fetchNext();
    });
  }

  try {
    await fetchNext();
  } catch (err) {
    console.error('loadBulletinBoard failed:', err);
  }
}

async function fetchFeedBulletinArticles(feedId) {
  var headers = authHeaders();
  if (!headers) return;
  try {
    var params = new URLSearchParams();
    params.set('feedId', String(feedId));
    params.set('limit', String(BULLETIN_ARTICLES_PER_FEED));
    params.set('offset', '0');
    params.set('scope', 'all');
    var res = await fetch(API_BASE_URL + '/feed-subscriptions/articles?' + params.toString(), { headers: headers });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || '加载失败');
    var articles = Array.isArray(data.articles) ? data.articles : [];
    var cardEl = document.querySelector('[data-bulletin-feed-id="' + feedId + '"]');
    if (cardEl) {
      renderBulletinCardBody(cardEl, articles);
    }
  } catch (err) {
    console.error('fetchFeedBulletinArticles failed for feed ' + feedId + ':', err);
    var cardEl = document.querySelector('[data-bulletin-feed-id="' + feedId + '"]');
    if (cardEl) {
      var body = cardEl.querySelector('.bulletin-feed-card-body');
      if (body) body.innerHTML = '<div class="bulletin-feed-card-empty">加载失败</div>';
    }
  }
}

function renderBulletinBoard(feeds, feedMap) {
  var list = document.getElementById('article-reader-list');
  var empty = document.getElementById('article-reader-empty');
  var nav = document.getElementById('article-reader-pagination');
  if (nav) { nav.classList.add('hidden'); nav.innerHTML = ''; }
  if (!feeds.length) {
    list.classList.add('hidden');
    if (empty) { empty.classList.remove('hidden'); empty.textContent = '暂无 Feed 数据。'; }
    return;
  }
  if (empty) empty.classList.add('hidden');
  list.classList.remove('hidden');

  list.innerHTML = feeds.map(function (feed) {
    var faviconHtml = buildFeedFaviconMarkup(feed);
    return '<div class="bulletin-feed-card" data-bulletin-feed-id="' + feed.id + '">' +
      '<div class="bulletin-feed-card-header" draggable="true">' +
        faviconHtml +
        '<span class="bulletin-feed-card-title-wrap">' +
          '<span class="bulletin-feed-card-title" title="' + escapeHtml(feed.title || '') + '">' + escapeHtml(feed.title || 'Feed #' + feed.id) + '</span>' +
          buildFeedLangTag(feed) +
          buildFeedCrawlMetaTag(feed) +
          buildFeedCrawlFailTag(feed) +
        '</span>' +
        '<span class="bulletin-feed-card-count">加载中…</span>' +
        '<button type="button" class="bulletin-feed-card-menu-btn" data-bulletin-feed-id="' + feed.id + '" aria-label="更多操作" title="更多操作">⋮</button>' +
      '</div>' +
      '<div class="bulletin-feed-card-body">' +
        '<div class="bulletin-feed-card-loading">加载中…</div>' +
      '</div>' +
    '</div>';
  }).join('');

  bindBulletinCardEvents();
}

function renderBulletinCardBody(cardEl, articles) {
  var body = cardEl.querySelector('.bulletin-feed-card-body');
  var countEl = cardEl.querySelector('.bulletin-feed-card-count');
  if (!body) return;

  var sorted = (articles || []).slice().sort(function (a, b) {
    return getArticleSortTime(b) - getArticleSortTime(a);
  });

  if (countEl) countEl.textContent = sorted.length + ' 篇';

  if (!sorted.length) {
    body.innerHTML = '<div class="bulletin-feed-card-empty">暂无文章</div>';
    return;
  }

  body.innerHTML = sorted.map(function (a) {
    var title = getArticleDisplayTitle(a);
    var timeValue = a.pub_date || a.created_at || a.createdAt || a.created_time || '';
    var shortTime = formatShortAddedTime(timeValue);
    var readClass = a.is_read ? ' is-read' : '';
    return '<div class="bulletin-feed-article-item' + readClass + '" data-bulletin-article-url="' + escapeHtml(a.url || '') + '" data-bulletin-article-id="' + (a.id || '') + '" data-bulletin-article-index="' + sorted.indexOf(a) + '">' +
      '<span class="bulletin-feed-article-time">' + escapeHtml(shortTime || '—') + '</span>' +
      '<span class="bulletin-feed-article-title" title="' + escapeHtml(title) + '">' + escapeHtml(title) + '</span>' +
    '</div>';
  }).join('');
}

function bindBulletinCardEvents() {
  var list = document.getElementById('article-reader-list');
  if (!list || list.dataset.bulletinEvents === '1') return;
  list.dataset.bulletinEvents = '1';

  // 文章点击
  list.addEventListener('click', function (e) {
    var item = e.target.closest('.bulletin-feed-article-item');
    if (!item) return;
    var url = item.getAttribute('data-bulletin-article-url');
    if (url) window.open(url, '_blank', 'noopener');
  });

  // 菜单按钮点击
  list.addEventListener('click', function (e) {
    var menuBtn = e.target.closest('.bulletin-feed-card-menu-btn');
    if (!menuBtn) return;
    e.stopPropagation();
    e.preventDefault();
    var feedId = parseInt(menuBtn.getAttribute('data-bulletin-feed-id'), 10);
    if (Number.isFinite(feedId)) openBulletinCardMenu(menuBtn, feedId);
  });

  // 点击空白处关闭菜单
  document.addEventListener('click', function (e) {
    var menu = document.getElementById('bulletin-card-context-menu');
    if (!menu || menu.classList.contains('hidden')) return;
    if (!menu.contains(e.target)) closeBulletinCardMenu();
  });

  // 拖拽排序
  var dragCard = null;
  var dragPlaceholder = null;
  var dragRafId = null;
  var dragLastClientY = 0;
  var dragLastClientX = 0;

  function createPlaceholder() {
    var el = document.createElement('div');
    el.className = 'bulletin-drop-placeholder';
    return el;
  }

  function placePlaceholder(placeholder, card, before) {
    var list = document.getElementById('article-reader-list');
    if (!list || !card || !placeholder) return;
    var cards = list.querySelectorAll('.bulletin-feed-card');
    var cardFound = false;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i] === card) { cardFound = true; break; }
    }
    if (!cardFound) return;
    if (before) {
      list.insertBefore(placeholder, card);
    } else {
      var next = card.nextSibling;
      if (next === placeholder) next = placeholder.nextSibling;
      list.insertBefore(placeholder, next);
    }
  }

  function findClosestCard(clientX, clientY) {
    var list = document.getElementById('article-reader-list');
    if (!list) return null;
    var cards = list.querySelectorAll('.bulletin-feed-card:not(.is-hidden):not(.bulletin-dragging)');
    if (!cards.length) return null;

    var closest = null;
    var closestDist = Infinity;

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var rect = card.getBoundingClientRect();
      var cx = rect.left + rect.width / 2;
      var cy = rect.top + rect.height / 2;
      var dx = clientX - cx;
      var dy = clientY - cy;
      var dist = dx * dx + dy * dy;
      if (dist < closestDist) {
        closestDist = dist;
        closest = { card: card, rect: rect };
      }
    }

    if (!closest) return null;
    var midX = closest.rect.left + closest.rect.width / 2;
    return { card: closest.card, before: clientX < midX };
  }

  list.addEventListener('dragstart', function (e) {
    var header = e.target.closest('.bulletin-feed-card-header');
    if (!header || !header.hasAttribute('draggable')) return;
    if (e.target.closest('.bulletin-feed-card-menu-btn')) {
      e.preventDefault();
      return;
    }
    var card = header.closest('.bulletin-feed-card');
    if (!card || card.classList.contains('is-hidden')) return;
    dragCard = card;
    card.classList.add('bulletin-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.getAttribute('data-bulletin-feed-id'));

    dragPlaceholder = createPlaceholder();
    if (card.offsetWidth) dragPlaceholder.style.width = card.offsetWidth + 'px';
    card.parentNode.insertBefore(dragPlaceholder, card.nextSibling);
  });

  list.addEventListener('dragend', function (e) {
    if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = null; }
    if (dragPlaceholder && dragPlaceholder.parentNode) dragPlaceholder.parentNode.removeChild(dragPlaceholder);
    dragPlaceholder = null;
    if (dragCard) {
      dragCard.classList.remove('bulletin-dragging');
      dragCard = null;
    }
  });

  list.addEventListener('dragover', function (e) {
    if (!dragCard || !dragPlaceholder) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    dragLastClientX = e.clientX;
    dragLastClientY = e.clientY;

    if (!dragRafId) {
      dragRafId = requestAnimationFrame(function () {
        dragRafId = null;
        if (!dragCard || !dragPlaceholder) return;
        var target = findClosestCard(dragLastClientX, dragLastClientY);
        if (target) {
          placePlaceholder(dragPlaceholder, target.card, target.before);
        }
      });
    }
  });

  list.addEventListener('drop', function (e) {
    e.preventDefault();
    if (!dragCard || !dragPlaceholder) { dragCard = null; return; }

    var placeholderEl = dragPlaceholder;
    var parent = placeholderEl.parentNode;
    if (parent) {
      parent.insertBefore(dragCard, placeholderEl);
      parent.removeChild(placeholderEl);
    }
    dragCard.classList.remove('bulletin-dragging');
    dragCard = null;
    dragPlaceholder = null;
    if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = null; }
    saveBulletinOrderFromDOM();
  });
}

function saveBulletinOrderFromDOM() {
  var list = document.getElementById('article-reader-list');
  if (!list) return;
  var cards = list.querySelectorAll('.bulletin-feed-card');
  var order = [];
  cards.forEach(function (card) {
    var id = parseInt(card.getAttribute('data-bulletin-feed-id'), 10);
    if (Number.isFinite(id)) order.push(id);
  });
  if (order.length) saveBulletinFeedOrder(order);
}

// ---- 卡片菜单 ----
function ensureBulletinCardMenu() {
  var menu = document.getElementById('bulletin-card-context-menu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'bulletin-card-context-menu';
  menu.className = 'article-reader-group-context-menu hidden';
  menu.style.position = 'fixed';
  menu.innerHTML = '<button type="button" class="article-reader-group-context-item" data-action="close-card">关闭</button>' +
    '<button type="button" class="article-reader-group-context-item" data-action="card-settings">设置</button>';
  document.body.appendChild(menu);
  menu.addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var feedId = parseInt(menu.dataset.menuFeedId, 10);
    closeBulletinCardMenu();
    if (!Number.isFinite(feedId)) return;

    if (action === 'close-card') {
      hideBulletinFeedCard(feedId);
    } else if (action === 'card-settings') {
      showMsg('暂未开放', false);
    }
  });
  return menu;
}

function openBulletinCardMenu(anchor, feedId) {
  closeBulletinCardMenu();
  var menu = ensureBulletinCardMenu();
  menu.dataset.menuFeedId = String(feedId);
  menu.classList.remove('hidden');
  var rect = anchor.getBoundingClientRect();
  var menuW = menu.offsetWidth || 100;
  var menuH = menu.offsetHeight || 60;
  var left = Math.min(rect.right - menuW, window.innerWidth - menuW - 8);
  left = Math.max(8, left);
  var top = rect.bottom + 4;
  if (top + menuH > window.innerHeight - 8) top = rect.top - menuH - 4;
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}

function closeBulletinCardMenu() {
  var menu = document.getElementById('bulletin-card-context-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  delete menu.dataset.menuFeedId;
}

function hideBulletinFeedCard(feedId) {
  var card = document.querySelector('.bulletin-feed-card[data-bulletin-feed-id="' + feedId + '"]');
  if (card) card.classList.add('is-hidden');
  var hidden = readBulletinHiddenFeedIds();
  if (hidden.indexOf(feedId) === -1) {
    hidden.push(feedId);
    saveBulletinHiddenFeedIds(hidden);
  }
  if (typeof refreshBulletinHiddenBadge === 'function') refreshBulletinHiddenBadge();
}

async function refreshBulletinCards() {
  if (!bulletinActive) return;
  var list = document.getElementById('article-reader-list');
  if (!list) return;
  var cards = list.querySelectorAll('.bulletin-feed-card:not(.is-hidden)');
  if (!cards.length) return;

  var feedIds = [];
  cards.forEach(function (card) {
    var id = parseInt(card.getAttribute('data-bulletin-feed-id'), 10);
    if (Number.isFinite(id)) feedIds.push(id);
  });

  var concurrency = 5;
  var index = 0;

  function fetchNext() {
    if (index >= feedIds.length) return Promise.resolve();
    var batch = [];
    var end = Math.min(index + concurrency, feedIds.length);
    for (var i = index; i < end; i++) {
      batch.push(fetchFeedBulletinArticles(feedIds[i]));
    }
    index = end;
    return Promise.all(batch).then(function () {
      return fetchNext();
    });
  }

  await fetchNext();
}

function openBulletinCustomize() {
  var feeds = getBulletinFeeds();
  if (!feeds.length) { showMsg('暂无 Feed 可定制', true); return; }

  var hidden = readBulletinHiddenFeedIds();
  var order = readBulletinFeedOrder();
  var orderedIds = new Set(order);

  var sorted = order.map(function (id) {
    return feeds.find(function (f) { return f.id === id; });
  }).filter(Boolean);

  feeds.forEach(function (f) {
    if (!orderedIds.has(f.id)) sorted.push(f);
  });

  var overlay = document.createElement('div');
  overlay.className = 'bulletin-customize-overlay';

  var rowsHtml = sorted.map(function (feed, idx) {
    var isHidden = hidden.indexOf(feed.id) !== -1;
    var isFirst = idx === 0;
    var isLast = idx === sorted.length - 1;
    var faviconHtml = buildFeedFaviconMarkup(feed);
    return '<div class="bulletin-customize-feed-row" data-feed-id="' + feed.id + '">' +
      '<input type="checkbox" class="bulletin-customize-feed-checkbox"' + (isHidden ? '' : ' checked') + ' data-feed-id="' + feed.id + '">' +
      '<span class="bulletin-customize-feed-favicon">' + faviconHtml + '</span>' +
      '<span class="bulletin-customize-feed-name" title="' + escapeHtml(feed.title || '') + '">' + escapeHtml(feed.title || 'Feed #' + feed.id) + '</span>' +
      '<div class="bulletin-customize-feed-actions">' +
        '<button type="button" data-action="up" data-feed-id="' + feed.id + '"' + (isFirst ? ' disabled' : '') + '>▲</button>' +
        '<button type="button" data-action="down" data-feed-id="' + feed.id + '"' + (isLast ? ' disabled' : '') + '>▼</button>' +
      '</div>' +
    '</div>';
  }).join('');

  var currentColumns = readBulletinColumns();
  var currentRefresh = readBulletinRefreshInterval();
  var currentShowTime = readBulletinShowTime();

  overlay.innerHTML = '<div class="bulletin-customize-panel">' +
    '<div class="bulletin-customize-panel-header">' +
      '<span class="bulletin-customize-panel-title">定制板报</span>' +
      '<button type="button" class="bulletin-customize-panel-close" data-action="close-customize">✕</button>' +
    '</div>' +
    '<div class="bulletin-customize-panel-body">' + rowsHtml + '</div>' +
    '<div class="bulletin-customize-panel-footer">' +
      '<div class="bulletin-customize-panel-colcount">' +
        '<label style="font-size:0.85rem;color:#4c6072;">列数</label>' +
        '<select class="bulletin-customize-colcount-select">' +
          '<option value="auto"' + (currentColumns === 'auto' ? ' selected' : '') + '>自适应</option>' +
          '<option value="1"' + (currentColumns === 1 ? ' selected' : '') + '>1列</option>' +
          '<option value="2"' + (currentColumns === 2 ? ' selected' : '') + '>2列</option>' +
          '<option value="3"' + (currentColumns === 3 ? ' selected' : '') + '>3列</option>' +
          '<option value="4"' + (currentColumns === 4 ? ' selected' : '') + '>4列</option>' +
          '<option value="5"' + (currentColumns === 5 ? ' selected' : '') + '>5列</option>' +
          '<option value="6"' + (currentColumns === 6 ? ' selected' : '') + '>6列</option>' +
        '</select>' +
      '</div>' +
      '<div class="bulletin-customize-panel-colcount">' +
        '<label style="font-size:0.85rem;color:#4c6072;">刷新</label>' +
        '<select class="bulletin-customize-refresh-select">' +
          '<option value="30000"' + (currentRefresh === 30000 ? ' selected' : '') + '>30秒</option>' +
          '<option value="60000"' + (currentRefresh === 60000 ? ' selected' : '') + '>1分钟</option>' +
          '<option value="120000"' + (currentRefresh === 120000 ? ' selected' : '') + '>2分钟</option>' +
          '<option value="300000"' + (currentRefresh === 300000 ? ' selected' : '') + '>5分钟</option>' +
          '<option value="600000"' + (currentRefresh === 600000 ? ' selected' : '') + '>10分钟</option>' +
          '<option value="0"' + (currentRefresh === 0 ? ' selected' : '') + '>关闭</option>' +
        '</select>' +
      '</div>' +
      '<div class="bulletin-customize-panel-colcount">' +
        '<label style="display:flex;align-items:center;gap:4px;font-size:0.85rem;color:#4c6072;cursor:pointer;">' +
          '<input type="checkbox" class="bulletin-customize-showtime-checkbox"' + (currentShowTime ? ' checked' : '') + '>显示时间</label>' +
      '</div>' +
      '<button type="button" class="btn-cancel" data-action="close-customize">取消</button>' +
      '<button type="button" class="btn-save" data-action="save-customize">保存</button>' +
    '</div>' +
  '</div>';

  document.body.appendChild(overlay);

  function closePanel() {
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  overlay.addEventListener('click', function (e) {
    if (e.target === overlay) closePanel();
  });

  var panel = overlay.querySelector('.bulletin-customize-panel');
  panel.querySelectorAll('[data-action="close-customize"]').forEach(function (btn) {
    btn.addEventListener('click', closePanel);
  });

  panel.querySelector('.bulletin-customize-panel-body').addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var feedId = parseInt(btn.getAttribute('data-feed-id'), 10);
    if (!Number.isFinite(feedId)) return;

    var rows = Array.from(panel.querySelectorAll('.bulletin-customize-feed-row'));
    var currentIdx = rows.findIndex(function (r) { return parseInt(r.getAttribute('data-feed-id'), 10) === feedId; });
    if (currentIdx === -1) return;

    if (action === 'up' && currentIdx > 0) {
      var body = panel.querySelector('.bulletin-customize-panel-body');
      body.insertBefore(rows[currentIdx], rows[currentIdx - 1]);
      refreshCustomizeButtons(panel);
    } else if (action === 'down' && currentIdx < rows.length - 1) {
      var body = panel.querySelector('.bulletin-customize-panel-body');
      body.insertBefore(rows[currentIdx + 1], rows[currentIdx]);
      refreshCustomizeButtons(panel);
    }
  });

  panel.querySelector('[data-action="save-customize"]').addEventListener('click', function () {
    var rows = Array.from(panel.querySelectorAll('.bulletin-customize-feed-row'));
    var newOrder = rows.map(function (r) { return parseInt(r.getAttribute('data-feed-id'), 10); });
    var newHidden = [];
    panel.querySelectorAll('.bulletin-customize-feed-checkbox:not(:checked)').forEach(function (cb) {
      var id = parseInt(cb.getAttribute('data-feed-id'), 10);
      if (Number.isFinite(id)) newHidden.push(id);
    });

    var colSelect = panel.querySelector('.bulletin-customize-colcount-select');
    var newColumns = colSelect ? colSelect.value : 'auto';

    var refreshSelect = panel.querySelector('.bulletin-customize-refresh-select');
    var newRefresh = refreshSelect ? parseInt(refreshSelect.value, 10) : BULLETIN_REFRESH_INTERVAL;
    if (!Number.isFinite(newRefresh)) newRefresh = BULLETIN_REFRESH_INTERVAL;

    var showTimeCheckbox = panel.querySelector('.bulletin-customize-showtime-checkbox');
    var newShowTime = showTimeCheckbox ? showTimeCheckbox.checked : true;

    saveBulletinFeedOrder(newOrder);
    saveBulletinHiddenFeedIds(newHidden);
    saveBulletinColumns(newColumns);
    saveBulletinRefreshInterval(newRefresh);
    saveBulletinShowTime(newShowTime);
    applyBulletinColumns();
    applyBulletinShowTime();
    closePanel();
    if (bulletinActive) {
      scheduleReaderAutoRefresh();
      loadBulletinBoard();
    }
  });
}

function refreshCustomizeButtons(panel) {
  var rows = Array.from(panel.querySelectorAll('.bulletin-customize-feed-row'));
  rows.forEach(function (row, idx) {
    var upBtn = row.querySelector('[data-action="up"]');
    var downBtn = row.querySelector('[data-action="down"]');
    if (upBtn) upBtn.disabled = idx === 0;
    if (downBtn) downBtn.disabled = idx === rows.length - 1;
  });
}

// ========== 板报布局结束 ==========

document.addEventListener('feedgen:group-created', async () => {
  try {
    await loadMenu();
  } catch (error) {
    showMsg(error.message || '刷新分组菜单失败', true);
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  articlePageSize = readStoredArticlePageSize();
  activeImportanceTheme = readImportanceTheme();
  loadImportanceFilterPrefs();
  applyImportanceThemeToList();
  applyRestoredSidebarSelection();
  ensureGroupContextMenu();
  ensureFeedContextMenu();
  ensureArticleActionMenu();
  ensureToolbarRefreshBtn();
  ensureReaderAutoRefreshMenu();
  ensureReaderNotifySettingsMenu();
  ensureReaderWheelPaginationMenu();
  ensureReaderEdgePaginationMenu();
  ensureReaderWheelPagination();
  ensureReaderMousePageNavigation();
  ensureReaderPageEdgeEvents();
  ensureReaderDetailPaneFocus();
  initReaderSidePanel();
  ensureReaderCategoryToggleMenu();
  ensureImportanceFilterEvents();
  syncImportanceFilterUi();
  initToolbarScopeFilterButtons();
  initToolbarTooltips();
  initSidebarTagsUi();
  initSidebarCategoriesUi();
  updateAllButtonLabel(0);

  var bulletinCustomizeBtn = document.getElementById('reader-bulletin-customize-btn');
  if (bulletinCustomizeBtn) {
    bulletinCustomizeBtn.addEventListener('click', function () {
      openBulletinCustomize();
    });
  }
  syncQuickScopeButtons();
  updateTopNavUserInfo();
  const allBtn = document.getElementById('reader-all-btn');
  const todayBtn = document.getElementById('reader-today-btn');
  const likedBtn = document.getElementById('reader-liked-btn');
  if (allBtn) {
    allBtn.addEventListener('click', async () => {
      await applyScopeFilter('all');
    });
  }
  if (todayBtn) {
    todayBtn.addEventListener('click', async () => {
      resetArticleListPage();
      activeScope = 'today';
      activeTagId = null;
      activeCategoryId = null;
      activeUnreadOnly = false;
      activeFeedId = ALL_FEED_ID;
      activeGroupId = null;
      activeFeedTitle = '今天';
      updateCurrentFeedTitle('今天文章');
      syncToolbarScopeFilterButtons();
      syncTagFilterChrome();
      saveSidebarSelection();
      syncQuickScopeButtons();
      renderMenu();
      await loadArticles();
    });
  }
  if (likedBtn) {
    likedBtn.addEventListener('click', async () => {
      resetArticleListPage();
      activeScope = 'liked';
      activeTagId = null;
      activeCategoryId = null;
      activeUnreadOnly = false;
      activeFeedId = ALL_FEED_ID;
      activeGroupId = null;
      activeFeedTitle = '喜欢';
      updateCurrentFeedTitle('喜欢的文章');
      syncTagFilterChrome();
      saveSidebarSelection();
      renderMenu();
      await loadArticles();
    });
  }
  try {
    await loadMenu();
  } catch (error) {
    showMsg(error.message || '初始化分组菜单失败', true);
  }

  bindTranslationQueueStopButton();

  // 若后台已有翻译任务（例如刚爬取入队），恢复顶栏进度显示
  try {
    const existingProgress = await fetchTranslationQueueProgress(
      Number.isFinite(Number(activeFeedId)) && Number(activeFeedId) > 0 ? activeFeedId : null,
    );
    if (
      existingProgress &&
      (existingProgress.status === 'queued' || existingProgress.status === 'running')
    ) {
      renderTranslationQueueStatus(existingProgress);
      startTranslationQueuePolling(existingProgress.feed_id || activeFeedId);
    } else if (
      existingProgress &&
      (existingProgress.status === 'done' ||
        existingProgress.status === 'failed' ||
        existingProgress.status === 'cancelled')
    ) {
      renderTranslationQueueStatus(existingProgress);
    }
  } catch {
    // ignore
  }

  const addFeedParam = new URLSearchParams(window.location.search).get('addFeed');
  if (addFeedParam === '1') {
    openAddFeedTypeChooser();
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('addFeed');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch (error) {
      console.error('clean addFeed query failed:', error);
    }
  }

  if (document.getElementById('article-reader-list') && document.getElementById('article-reader-list').classList.contains('layout-bulletin')) {
    startBulletinMode();
  } else {
    await loadArticles();
  }

  document.getElementById('reader-refresh-btn').addEventListener('click', async () => {
    await performReaderDataRefresh({ silent: false, playSound: false });
  });

  document.addEventListener('click', unlockReaderRefreshAudio, { once: true, capture: true });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) scheduleReaderAutoRefresh();
  });
  scheduleReaderAutoRefresh();

  bindVoiceReadBtn();
  bindCopyTitlesBtn();
  ensureReaderAiMenu();
  ensureReaderDupCheck();
  ensureReaderDedupeToggle();

  document.addEventListener('article-reader-layout-change', (event) => {
    const detail = event && event.detail ? event.detail : {};
    const layout = detail.layout || 'list';
    if (detail.migratePanelOpen) {
      setSidePanelOpen(true, {
        tab: detail.migratePanelTab === 'iframe' ? 'iframe' : undefined,
        persist: true,
      });
    }
    if (layout === 'bulletin') {
      ensureMenuLoadedForBulletin();
      syncReaderPageEdgeZones();
      return;
    }
    var wasBulletin = bulletinActive;
    stopBulletinMode();
    scheduleReaderAutoRefresh();
    if (wasBulletin) {
      loadArticles();
    }
    if (isSidePanelOpen() && currentArticles.length) {
      selectArticleByIndex(activeArticleIndex >= 0 ? activeArticleIndex : 0);
    }
    syncReaderPageEdgeZones();
  });

  document.addEventListener('click', (event) => {
    const groupMenu = document.getElementById('article-reader-group-context-menu');
    const feedMenu = document.getElementById('article-reader-feed-context-menu');
    const tagMenu = document.getElementById('article-reader-tag-context-menu');
    if (groupMenu && !groupMenu.classList.contains('hidden') && !groupMenu.contains(event.target)) {
      closeGroupContextMenu();
    }
    if (feedMenu && !feedMenu.classList.contains('hidden') && !feedMenu.contains(event.target)) {
      closeFeedContextMenu();
    }
    if (
      tagMenu &&
      !tagMenu.classList.contains('hidden') &&
      !tagMenu.contains(event.target) &&
      !(event.target instanceof HTMLElement && event.target.closest('[data-tag-menu-id]'))
    ) {
      closeTagContextMenu();
    }
    const articleMenu = document.getElementById('article-reader-article-action-menu');
    if (
      articleMenu &&
      !articleMenu.classList.contains('hidden') &&
      !articleMenu.contains(event.target) &&
      !(event.target instanceof HTMLElement && event.target.closest('[data-article-action-menu]'))
    ) {
      closeArticleActionMenu();
    }
    const categoryAnnotateMenu = document.getElementById('article-reader-category-annotate-menu');
    if (
      categoryAnnotateMenu &&
      !categoryAnnotateMenu.classList.contains('hidden') &&
      !categoryAnnotateMenu.contains(event.target) &&
      !(event.target instanceof HTMLElement && event.target.closest('[data-action="annotate-category"]'))
    ) {
      closeCategoryAnnotateMenu();
    }
    const themeAssignMenu = document.getElementById('article-reader-theme-assign-menu');
    if (
      themeAssignMenu &&
      !themeAssignMenu.classList.contains('hidden') &&
      !themeAssignMenu.contains(event.target) &&
      !(event.target instanceof HTMLElement && event.target.closest('[data-action="assign-themes"]'))
    ) {
      closeThemeAssignMenu();
    }
    const mobilePagePanel = document.getElementById('article-reader-mobile-page-panel');
    if (
      mobilePagePanel &&
      !mobilePagePanel.classList.contains('hidden') &&
      !mobilePagePanel.contains(event.target) &&
      !(event.target instanceof HTMLElement && event.target.closest('[data-article-page-panel-toggle]'))
    ) {
      mobilePagePanel.classList.add('hidden');
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (isReaderShortcutsHelpOpen()) {
        event.preventDefault();
        closeReaderShortcutsHelp();
        return;
      }
      const dupOverlay = document.getElementById('reader-dup-check-overlay');
      if (dupOverlay && !dupOverlay.classList.contains('hidden')) {
        event.preventDefault();
        closeReaderDupCheck();
        return;
      }
      const themeEditorOverlay = document.getElementById('article-reader-theme-editor-overlay');
      if (themeEditorOverlay && !themeEditorOverlay.classList.contains('hidden')) {
        event.preventDefault();
        closeThemeEditor();
        return;
      }
      if (isReaderDetailIframeFocused() || (isSidePanelOpen() && isReaderDetailPaneFocused())) {
        event.preventDefault();
        setSidePanelOpen(false);
        focusReaderListFromDetail();
        showMsg('已关闭原文面板', false);
        return;
      }
      if (isSidePanelOpen() && window.matchMedia && window.matchMedia('(max-width: 896px)').matches) {
        event.preventDefault();
        setSidePanelOpen(false);
        focusReaderListFromDetail();
        showMsg('已关闭原文面板', false);
        return;
      }
      closeGroupContextMenu();
      closeFeedContextMenu();
      closeTagContextMenu();
      closeArticleActionMenu();
      closeCategoryAnnotateMenu();
      closeThemeAssignMenu();
      const mobilePagePanel = document.getElementById('article-reader-mobile-page-panel');
      if (mobilePagePanel) mobilePagePanel.classList.add('hidden');
      return;
    }
    handleReaderKeyboardShortcuts(event);
  });
});
