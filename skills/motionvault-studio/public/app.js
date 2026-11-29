const state = {
  items: [],
  collections: [],
  filterKind: 'all', // 'all' | 'starred'
  filterType: null, // null | 'video' | 'code' | 'link' | 'image'
  filterCollection: null,
  filterUsage: null,
  filterStyle: null,
  filterTag: null,
  search: '',
  sort: 'newest',
  density: localStorage.getItem('mv_density') || 'md',
  theme: localStorage.getItem('mv_theme') || 'dark',
  autoplay: localStorage.getItem('mv_autoplay') !== 'off',
  activeItemId: null,
  editorType: 'video',
  uploadedMediaUrl: '',
  uploadedLocalPath: '',
  uploadedThumbUrl: '',
  uploadedSizeMB: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const TYPE_LABELS = {
  video: '视频',
  sfx: '音效',
  bgm: '音乐',
  code: '代码',
  link: '链接',
  image: '背景/图',
};

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getMediaSrc(item) {
  if (item.mediaUrl) return item.mediaUrl;
  if (item.localPath) return `/api/media?path=${encodeURIComponent(item.localPath)}`;
  return '';
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url || 'Web Link';
  }
}

async function fetchData() {
  const res = await fetch('/api/data');
  const data = await res.json();
  state.items = data.items || [];
  state.collections = data.collections || [];
  renderAll();
}

function getFilteredItems() {
  let list = [...state.items];

  if (state.filterKind === 'starred') {
    list = list.filter((i) => i.starred);
  }
  if (state.filterType) {
    list = list.filter((i) => i.type === state.filterType);
  }
  if (state.filterCollection) {
    list = list.filter((i) => i.collection === state.filterCollection);
  }
  if (state.filterUsage) {
    list = list.filter((i) => i.type === 'video' && i.usage === state.filterUsage);
  }
  if (state.filterStyle) {
    list = list.filter((i) => i.type === 'video' && i.style === state.filterStyle);
  }
  if (state.filterTag) {
    list = list.filter((i) => (i.tags || []).includes(state.filterTag));
  }
  if (state.search.trim()) {
    const q = state.search.trim().toLowerCase();
    list = list.filter((i) => {
      const hay = [
        i.title,
        i.description,
        i.collection,
        i.usage,
        i.style,
        ...(i.tags || []),
        i.sourceUrl,
        i.code,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  if (state.sort === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
  } else if (state.sort === 'starred') {
    list.sort((a, b) => Number(b.starred) - Number(a.starred) || new Date(b.createdAt) - new Date(a.createdAt));
  } else {
    list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  return list;
}

const STYLE_CATEGORIES = [
  { name: 'Johnny Harris · 混合媒介科普风', icon: '🎬' },
  { name: 'James Jani · 暗黑调查纪录片风', icon: '🕵️' },
  { name: '磨砂纸质编辑部风', icon: '📄' },
];

const USAGE_CATEGORIES = [
  { name: '剪纸拼贴情景剧', icon: '✂️' },
  { name: '文献与书页高亮', icon: '🖍' },
  { name: '网页与UI演示', icon: '🌐' },
  { name: '人物出场与名牌', icon: '👤' },
  { name: '地图与数据图表', icon: '📊' },
  { name: '概念词条与公式', icon: '📐' },
  { name: '隐喻拼贴与对比', icon: '🧩' },
  { name: '运镜与动态排版', icon: '🎥' },
  { name: '开场钩子与压轴', icon: '⚡' },
];

function renderSidebar() {
  const items = state.items;
  const videoItems = items.filter((i) => i.type === 'video');
  const setTxt = (sel, val) => { const el = $(sel); if (el) el.textContent = val; };
  setTxt('#count-all', items.length);
  setTxt('#count-starred', items.filter((i) => i.starred).length);
  setTxt('#count-video', videoItems.length);
  setTxt('#count-sfx', items.filter((i) => i.type === 'sfx').length);
  setTxt('#count-bgm', items.filter((i) => i.type === 'bgm').length);
  setTxt('#count-code', items.filter((i) => i.type === 'code').length);
  setTxt('#count-link', items.filter((i) => i.type === 'link').length);
  setTxt('#count-image', items.filter((i) => i.type === 'image').length);

  // Style categories (PURE ANIMATION VIDEOS ONLY)
  const styleCounts = {};
  for (const i of videoItems) {
    if (i.style) styleCounts[i.style] = (styleCounts[i.style] || 0) + 1;
  }
  const styleList = $('#style-list');
  if (styleList) {
    styleList.innerHTML = STYLE_CATEGORIES.map(
      ({ name, icon }) => `
      <button class="nav-item ${state.filterStyle === name ? 'active' : ''}" data-filter-style="${escapeHtml(name)}">
        <span class="nav-icon">${icon}</span>
        <span>${escapeHtml(name)}</span>
        <span class="nav-count">${styleCounts[name] || 0}</span>
      </button>
    `
    ).join('');
  }

  // Usage categories (PURE ANIMATION VIDEOS ONLY)
  const usageCounts = {};
  for (const i of videoItems) {
    if (i.usage) usageCounts[i.usage] = (usageCounts[i.usage] || 0) + 1;
  }
  const usageList = $('#usage-list');
  if (usageList) {
    usageList.innerHTML = USAGE_CATEGORIES.map(
      ({ name, icon }) => `
      <button class="nav-item ${state.filterUsage === name ? 'active' : ''}" data-filter-usage="${escapeHtml(name)}">
        <span class="nav-icon">${icon}</span>
        <span>${escapeHtml(name)}</span>
        <span class="nav-count">${usageCounts[name] || 0}</span>
      </button>
    `
    ).join('');
  }

  // Collections
  const colCounts = {};
  for (const c of state.collections) colCounts[c] = 0;
  for (const i of items) {
    if (i.collection) colCounts[i.collection] = (colCounts[i.collection] || 0) + 1;
  }

  const colList = $('#collections-list');
  colList.innerHTML = Object.entries(colCounts)
    .map(
      ([name, count]) => `
      <button class="nav-item ${state.filterCollection === name ? 'active' : ''}" data-filter-col="${escapeHtml(name)}">
        <span class="nav-icon">◫</span>
        <span>${escapeHtml(name)}</span>
        <span class="nav-count">${count}</span>
      </button>
    `
    )
    .join('');

  // Datalist for editor
  $('#collection-datalist').innerHTML = Object.keys(colCounts)
    .map((c) => `<option value="${escapeHtml(c)}"></option>`)
    .join('');

  // Tags
  const tagMap = {};
  for (const i of items) {
    for (const t of i.tags || []) {
      tagMap[t] = (tagMap[t] || 0) + 1;
    }
  }
  const topTags = Object.entries(tagMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 24);

  $('#tag-cloud').innerHTML = topTags
    .map(
      ([tag]) => `
      <button class="tag-chip ${state.filterTag === tag ? 'active' : ''}" data-tag="${escapeHtml(tag)}">
        #${escapeHtml(tag)}
      </button>
    `
    )
    .join('');

  $('#clear-tag-btn').classList.toggle('hidden', !state.filterTag);

  // Active nav states
  $$('.nav-item[data-filter-kind]').forEach((btn) => {
    const active =
      !state.filterType &&
      !state.filterCollection &&
      !state.filterUsage &&
      !state.filterStyle &&
      btn.dataset.filterKind === state.filterKind;
    btn.classList.toggle('active', active);
  });
  $$('.nav-item[data-filter-type]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filterType === state.filterType);
  });
}

function updateViewTitle(count) {
  let title = '全部收藏';
  if (state.filterStyle) title = `视觉流派 · ${state.filterStyle}`;
  else if (state.filterUsage) title = `动效用处 · ${state.filterUsage}`;
  else if (state.filterCollection) title = state.filterCollection;
  else if (state.filterType) {
    const map = { video: '动画视频', sfx: '精选音效 SFX', bgm: '背景音乐 BGM', code: '动效代码沙盒', link: '灵感网页链接', image: '背景与参考图' };
    title = map[state.filterType] || '收藏';
  } else if (state.filterKind === 'starred') {
    title = '星标精选';
  }
  if (state.filterTag) title += ` · #${state.filterTag}`;
  $('#view-title').textContent = title;
  $('#result-count').textContent = `${count} 项`;
}

let videoObserver = null;

function setupVideoPlayback() {
  if (videoObserver) {
    videoObserver.disconnect();
    videoObserver = null;
  }

  const grid = $('#grid-container');
  const cards = Array.from(grid.querySelectorAll('.card[data-type="video"]'));

  if (state.autoplay && !state.activeItemId) {
    videoObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const card = entry.target;
          const vid = card.querySelector('video');
          if (!vid) continue;
          if (entry.isIntersecting) {
            vid.muted = true;
            vid.play().then(() => card.classList.add('is-playing')).catch(() => {});
          } else {
            vid.pause();
            card.classList.remove('is-playing');
          }
        }
      },
      { root: $('#workspace-scroll'), rootMargin: '120px 0px', threshold: 0.1 }
    );
    cards.forEach((card) => videoObserver.observe(card));
  } else {
    cards.forEach((card) => {
      const vid = card.querySelector('video');
      if (vid) {
        vid.pause();
        card.classList.remove('is-playing');
      }
    });
  }

  // Hover fallback when autoplay is OFF
  cards.forEach((card) => {
    const vid = card.querySelector('video');
    if (!vid) return;
    card.onmouseenter = () => {
      if (!state.autoplay) {
        vid.muted = true;
        vid.play().then(() => card.classList.add('is-playing')).catch(() => {});
      }
    };
    card.onmouseleave = () => {
      if (!state.autoplay) {
        vid.pause();
        vid.currentTime = 0.1;
        card.classList.remove('is-playing');
      }
    };
  });
}

function renderGrid() {
  const list = getFilteredItems();
  updateViewTitle(list.length);

  const grid = $('#grid-container');
  grid.dataset.density = state.density;

  if (list.length === 0) {
    grid.innerHTML = '';
    $('#empty-state').classList.remove('hidden');
    return;
  }

  $('#empty-state').classList.add('hidden');
  grid.innerHTML = list
    .map((item) => {
      const src = getMediaSrc(item);
      let stageContent = '';

      if (item.type === 'video') {
        stageContent = `
          <video src="${escapeHtml(src)}" muted loop playsinline ${state.autoplay ? 'autoplay' : ''} preload="metadata"></video>
          <div class="stage-bottom">
            <span class="playing-dot"></span>
            ${item.duration ? `<span class="badge-pill">${escapeHtml(item.duration)}</span>` : ''}
          </div>
        `;
      } else if (item.type === 'sfx' || item.type === 'bgm') {
        const bars = [10, 18, 24, 14, 22, 16, 26, 12, 20, 15, 23, 11, 19, 13, 21, 9]
          .map((h) => `<span style="height:${h}px"></span>`)
          .join('');
        stageContent = `
          <div class="audio-stage ${item.type === 'bgm' ? 'is-bgm' : 'is-sfx'}">
            <button type="button" class="audio-play-btn" data-audio-play="${escapeHtml(item.id)}" title="点击试听 / 暂停">▶</button>
            <div class="wave-bars">${bars}</div>
            <div class="audio-progress-track"><div class="audio-progress-fill"></div></div>
            <audio src="${escapeHtml(src)}" preload="none"></audio>
          </div>
          <div class="stage-bottom">
            ${item.duration ? `<span class="badge-pill">${escapeHtml(item.duration)}</span>` : ''}
          </div>
        `;
      } else if (item.type === 'code') {
        stageContent = `
          <div class="code-frame-wrap">
            <iframe sandbox="allow-scripts" srcdoc="${escapeHtml(item.code || '')}" loading="lazy"></iframe>
          </div>
          <div class="stage-bottom">
            ${item.duration ? `<span class="badge-pill">${escapeHtml(item.duration)}</span>` : ''}
          </div>
        `;
      } else if (item.type === 'image') {
        stageContent = `<img src="${escapeHtml(src || item.thumbUrl || '')}" alt="${escapeHtml(item.title)}" loading="lazy" />`;
      } else {
        if (item.thumbUrl || src) {
          stageContent = `<img src="${escapeHtml(item.thumbUrl || src)}" alt="${escapeHtml(item.title)}" loading="lazy" />`;
        } else {
          stageContent = `
            <div class="link-preview-card">
              <div class="link-domain">↗ ${escapeHtml(getDomain(item.sourceUrl))}</div>
              <div style="font-size:15px;font-weight:700;line-height:1.4;">${escapeHtml(item.title)}</div>
              <div class="link-url-preview">${escapeHtml(item.sourceUrl || '')}</div>
            </div>
          `;
        }
      }

      const tagsHtml = (item.tags || [])
        .slice(0, 4)
        .map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`)
        .join('');

      return `
        <article class="card" data-id="${escapeHtml(item.id)}" data-type="${escapeHtml(item.type)}">
          <div class="card-stage">
            ${stageContent}
            <div class="stage-badges">
              <span class="badge-pill badge-${escapeHtml(item.type)}">${TYPE_LABELS[item.type] || item.type}</span>
              <button class="card-star-btn ${item.starred ? 'starred' : ''}" data-star-id="${escapeHtml(item.id)}" title="切换星标">
                ${item.starred ? '★' : '☆'}
              </button>
            </div>
          </div>
          <div class="card-info">
            <div class="card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
            <div class="card-meta">
              <span>${escapeHtml(item.usage ? `${item.usage} · ${item.collection || ''}` : (item.collection || '未分类'))}</span>
              <span>${item.fileSizeMB ? item.fileSizeMB + ' MB' : ''}</span>
            </div>
            ${tagsHtml ? `<div class="card-tags">${tagsHtml}</div>` : ''}
          </div>
        </article>
      `;
    })
    .join('');

  setupVideoPlayback();
}

function renderAll() {
  renderSidebar();
  renderGrid();
}

// Toggle star
async function toggleStar(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  const next = !item.starred;
  item.starred = next;
  renderAll();
  if (state.activeItemId === id) {
    $('#d-star-btn').textContent = next ? '★' : '☆';
  }
  await fetch(`/api/items/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ starred: next }),
  });
}

// Open Detail Lightbox
function openDetail(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  state.activeItemId = id;
  setupVideoPlayback();

  $('#d-type-pill').textContent = (TYPE_LABELS[item.type] || item.type).toUpperCase();
  $('#d-title').textContent = item.title;
  $('#d-star-btn').textContent = item.starred ? '★' : '☆';

  const body = $('#detail-body');
  const src = getMediaSrc(item);
  const tagsHtml = (item.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('');

  if (item.type === 'code') {
    body.innerHTML = `
      <div class="detail-code-layout">
        <div class="code-preview-pane">
          <div class="pane-toolbar">
            <span>实时沙盒预览</span>
            <div style="display:flex;gap:6px;">
              <button class="btn-ghost btn-xs" id="btn-replay-code">↻ 重播动画</button>
              <button class="btn-ghost btn-xs" id="btn-open-code-tab">↗ 新窗口全屏</button>
            </div>
          </div>
          <iframe id="detail-code-iframe" sandbox="allow-scripts"></iframe>
        </div>
        <div class="code-editor-pane">
          <div class="pane-toolbar">
            <span>HTML / CSS / JS 源码</span>
            <div style="display:flex;gap:6px;">
              <button class="btn-ghost btn-xs" id="btn-copy-code">复制代码</button>
              <button class="btn-primary btn-xs" id="btn-run-save-code">运行并保存</button>
            </div>
          </div>
          <textarea id="detail-code-textarea" spellcheck="false"></textarea>
        </div>
      </div>
    `;
    const iframe = $('#detail-code-iframe');
    const ta = $('#detail-code-textarea');
    ta.value = item.code || '';
    iframe.srcdoc = ta.value;

    $('#btn-replay-code').onclick = () => {
      iframe.srcdoc = '';
      requestAnimationFrame(() => {
        iframe.srcdoc = ta.value;
      });
    };
    $('#btn-open-code-tab').onclick = () => {
      const blob = new Blob([ta.value], { type: 'text/html;charset=utf-8' });
      window.open(URL.createObjectURL(blob), '_blank');
    };
    $('#btn-copy-code').onclick = async () => {
      await navigator.clipboard.writeText(ta.value);
      showToast('已复制动效代码到剪贴板');
    };
    $('#btn-run-save-code').onclick = async () => {
      iframe.srcdoc = ta.value;
      item.code = ta.value;
      await fetch(`/api/items/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: ta.value }),
      });
      renderGrid();
      showToast('已运行并保存代码修改');
    };
  } else {
    let mediaEl = '';
    if (item.type === 'video') {
      mediaEl = `
        <video id="detail-video" src="${escapeHtml(src)}" controls autoplay loop playsinline></video>
        <div class="player-controls-bar">
          <span style="font-size:11.5px;color:#94a3b8;">拉片倍速：</span>
          ${[0.25, 0.5, 1, 1.5, 2]
            .map((r) => `<button class="speed-btn ${r === 1 ? 'active' : ''}" data-rate="${r}">${r}x</button>`)
            .join('')}
        </div>
      `;
    } else if (item.type === 'sfx' || item.type === 'bgm') {
      mediaEl = `
        <div style="text-align:center;width:min(520px,90%);padding:32px;border-radius:14px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);">
          <div style="font-size:44px;margin-bottom:12px;">${item.type === 'bgm' ? '🎵' : '🔊'}</div>
          <div style="font-size:16px;font-weight:700;color:#f8fafc;margin-bottom:18px;">${escapeHtml(item.title)}</div>
          <audio id="detail-audio" src="${escapeHtml(src)}" controls autoplay style="width:100%;"></audio>
        </div>
      `;
    } else if (item.type === 'image') {
      mediaEl = `<img src="${escapeHtml(src || item.thumbUrl)}" alt="${escapeHtml(item.title)}" />`;
    } else {
      mediaEl = `
        <div style="text-align:center;max-width:460px;padding:24px;">
          ${item.thumbUrl ? `<img src="${escapeHtml(item.thumbUrl)}" style="max-height:320px;margin-bottom:18px;" />` : ''}
          <div style="font-size:13px;color:#94a3b8;margin-bottom:12px;word-break:break-all;">${escapeHtml(item.sourceUrl || '')}</div>
          <a href="${escapeHtml(item.sourceUrl || '#')}" target="_blank" rel="noopener" class="btn-primary" style="display:inline-flex;align-items:center;text-decoration:none;">
            ↗ 在浏览器新标签页打开灵感网页
          </a>
        </div>
      `;
    }

    body.innerHTML = `
      <div class="detail-video-layout">
        <div class="detail-stage">${mediaEl}</div>
        <aside class="detail-sidebar">
          <div>
            <div class="info-block-label">所属合集</div>
            <div class="info-desc">${escapeHtml(item.collection || '未分类')} ${item.duration ? `· ${escapeHtml(item.duration)}` : ''} ${item.fileSizeMB ? `· ${item.fileSizeMB} MB` : ''}</div>
          </div>
          <div>
            <div class="info-block-label">动效拆解与备注</div>
            <div class="info-desc">${escapeHtml(item.description || '暂无备注，点击右上角「编辑信息」补充。')}</div>
          </div>
          ${
            tagsHtml
              ? `<div><div class="info-block-label">标签</div><div style="display:flex;flex-wrap:wrap;gap:6px;">${tagsHtml}</div></div>`
              : ''
          }
          ${
            item.localPath
              ? `<div>
                   <div class="info-block-label">本地文件路径</div>
                   <div class="path-box">${escapeHtml(item.localPath)}</div>
                 </div>`
              : ''
          }
          <div class="action-stack">
            ${
              item.localPath
                ? `<button class="btn-primary" id="btn-reveal-finder">在 Finder 中显示文件</button>
                   <button class="btn-ghost btn-sm" id="btn-copy-path">复制文件路径</button>`
                : ''
            }
            ${
              item.sourceUrl
                ? `<a class="btn-primary" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener" style="display:grid;place-items:center;text-decoration:none;">打开原网页</a>`
                : ''
            }
          </div>
        </aside>
      </div>
    `;

    // Playback speed buttons
    const vid = $('#detail-video');
    if (vid) {
      body.querySelectorAll('.speed-btn').forEach((btn) => {
        btn.onclick = () => {
          vid.playbackRate = Number(btn.dataset.rate);
          body.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
        };
      });
    }

    const revealBtn = $('#btn-reveal-finder');
    if (revealBtn) {
      revealBtn.onclick = async () => {
        const r = await fetch('/api/reveal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ localPath: item.localPath }),
        });
        if (r.ok) showToast('已在 Finder 中高亮显示');
        else showToast('文件不存在或无法打开');
      };
    }

    const copyPathBtn = $('#btn-copy-path');
    if (copyPathBtn) {
      copyPathBtn.onclick = async () => {
        await navigator.clipboard.writeText(item.localPath);
        showToast('已复制本地路径');
      };
    }
  }

  $('#detail-modal').classList.remove('hidden');
}

function closeDetail() {
  const vid = $('#detail-video');
  if (vid) vid.pause();
  const aud = $('#detail-audio');
  if (aud) aud.pause();
  $('#detail-modal').classList.add('hidden');
  state.activeItemId = null;
  setupVideoPlayback();
}

// Editor Modal
function setEditorType(type) {
  state.editorType = type;
  $$('#editor-type-tabs .type-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.type === type);
  });
  $$('.type-panel').forEach((panel) => {
    const pType = panel.dataset.panel;
    if (type === 'link') {
      panel.classList.toggle('hidden', pType !== 'link' && pType !== 'image');
    } else {
      panel.classList.toggle('hidden', pType !== type);
    }
  });
}

function openEditor(item = null) {
  state.uploadedMediaUrl = '';
  state.uploadedLocalPath = '';
  state.uploadedThumbUrl = '';
  state.uploadedSizeMB = null;

  $('#video-upload-status').textContent = '上传后会保存到本地 uploads 文件夹';
  $('#image-upload-status').textContent = '支持 PNG / JPG / WebP / GIF';

  if (item) {
    $('#editor-modal-title').textContent = '编辑动画收藏';
    $('#f-id').value = item.id;
    $('#f-title').value = item.title || '';
    $('#f-collection').value = item.collection || '';
    $('#f-usage').value = item.usage || '';
    if ($('#f-style')) $('#f-style').value = item.style || '';
    $('#f-localPath').value = item.localPath || '';
    $('#f-duration').value = item.duration || '';
    $('#f-code').value = item.code || '';
    $('#f-sourceUrl').value = item.sourceUrl || '';
    $('#f-tags').value = (item.tags || []).join(', ');
    $('#f-description').value = item.description || '';
    state.uploadedMediaUrl = item.mediaUrl || '';
    state.uploadedThumbUrl = item.thumbUrl || '';
    setEditorType(item.type || 'video');
  } else {
    $('#editor-modal-title').textContent = '新建动画收藏';
    $('#editor-form').reset();
    $('#f-id').value = '';
    setEditorType('video');
  }

  $('#editor-modal').classList.remove('hidden');
}

async function uploadFile(file, kind) {
  const statusEl = kind === 'video' ? $('#video-upload-status') : $('#image-upload-status');
  statusEl.textContent = `正在上传 ${file.name}...`;
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'X-Filename': encodeURIComponent(file.name) },
    body: file,
  });
  if (!res.ok) {
    statusEl.textContent = '上传失败，请重试';
    return;
  }
  const data = await res.json();
  if (kind === 'video') {
    state.uploadedMediaUrl = data.mediaUrl;
    state.uploadedLocalPath = data.localPath;
    state.uploadedSizeMB = data.sizeMB;
    $('#f-localPath').value = data.localPath;
    if (!$('#f-title').value) {
      $('#f-title').value = file.name.replace(/\.[^.]+$/, '');
    }
    statusEl.textContent = `✓ 已上传：${data.filename} (${data.sizeMB} MB)`;
  } else {
    state.uploadedThumbUrl = data.mediaUrl;
    if (state.editorType === 'image') {
      state.uploadedMediaUrl = data.mediaUrl;
      state.uploadedLocalPath = data.localPath;
      state.uploadedSizeMB = data.sizeMB;
      if (!$('#f-title').value) {
        $('#f-title').value = file.name.replace(/\.[^.]+$/, '');
      }
    }
    statusEl.textContent = `✓ 图片已上传：${data.filename}`;
  }
}

function setupDropzone(zoneId, inputId, kind) {
  const zone = $(zoneId);
  const input = $(inputId);
  zone.onclick = () => input.click();
  input.onchange = () => {
    if (input.files[0]) uploadFile(input.files[0], kind);
  };
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add('dragover');
  };
  zone.ondragleave = () => zone.classList.remove('dragover');
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');
    if (e.dataTransfer.files[0]) uploadFile(e.dataTransfer.files[0], kind);
  };
}

// Event Listeners
function bindEvents() {
  // Autoplay toggle
  const autoplayBtn = $('#autoplay-toggle');
  const syncAutoplayBtn = () => {
    autoplayBtn.classList.toggle('active', state.autoplay);
    autoplayBtn.textContent = state.autoplay ? '▶ 自动播放：开' : '⏸ 自动播放：关';
  };
  syncAutoplayBtn();
  autoplayBtn.onclick = () => {
    state.autoplay = !state.autoplay;
    localStorage.setItem('mv_autoplay', state.autoplay ? 'on' : 'off');
    syncAutoplayBtn();
    setupVideoPlayback();
    showToast(state.autoplay ? '已开启：可见动画自动循环播放' : '已切换：仅鼠标悬停播放');
  };

  // Theme
  document.documentElement.dataset.theme = state.theme;
  $('#theme-toggle').onclick = () => {
    state.theme = state.theme === 'dark' ? 'paper' : 'dark';
    document.documentElement.dataset.theme = state.theme;
    localStorage.setItem('mv_theme', state.theme);
    showToast(state.theme === 'dark' ? '已切换：深色剪辑台风格' : '已切换：磨砂纸质编辑部风格');
  };

  // Density
  $$('.density-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.density === state.density);
    btn.onclick = () => {
      state.density = btn.dataset.density;
      localStorage.setItem('mv_density', state.density);
      $$('.density-btn').forEach((b) => b.classList.toggle('active', b === btn));
      $('#grid-container').dataset.density = state.density;
    };
  });

  // Search
  const searchInput = $('#search-input');
  searchInput.oninput = () => {
    state.search = searchInput.value;
    $('#search-clear').classList.toggle('hidden', !state.search);
    renderGrid();
  };
  $('#search-clear').onclick = () => {
    searchInput.value = '';
    state.search = '';
    $('#search-clear').classList.add('hidden');
    renderGrid();
  };

  // Sort
  $('#sort-select').onchange = (e) => {
    state.sort = e.target.value;
    renderGrid();
  };

  // Sidebar navigation delegation
  $('.sidebar').onclick = (e) => {
    const kindBtn = e.target.closest('[data-filter-kind]');
    if (kindBtn) {
      state.filterKind = kindBtn.dataset.filterKind;
      state.filterType = null;
      state.filterCollection = null;
      state.filterUsage = null;
      state.filterStyle = null;
      renderAll();
      return;
    }
    const typeBtn = e.target.closest('[data-filter-type]');
    if (typeBtn) {
      state.filterKind = 'all';
      state.filterType = typeBtn.dataset.filterType;
      state.filterCollection = null;
      state.filterUsage = null;
      state.filterStyle = null;
      renderAll();
      return;
    }
    const styleBtn = e.target.closest('[data-filter-style]');
    if (styleBtn) {
      state.filterKind = 'all';
      state.filterType = null;
      state.filterCollection = null;
      state.filterUsage = null;
      state.filterStyle = styleBtn.dataset.filterStyle;
      renderAll();
      return;
    }
    const usageBtn = e.target.closest('[data-filter-usage]');
    if (usageBtn) {
      state.filterKind = 'all';
      state.filterType = null;
      state.filterCollection = null;
      state.filterStyle = null;
      state.filterUsage = usageBtn.dataset.filterUsage;
      renderAll();
      return;
    }
    const colBtn = e.target.closest('[data-filter-col]');
    if (colBtn) {
      state.filterKind = 'all';
      state.filterType = null;
      state.filterUsage = null;
      state.filterStyle = null;
      state.filterCollection = colBtn.dataset.filterCol;
      renderAll();
      return;
    }
    const tagBtn = e.target.closest('[data-tag]');
    if (tagBtn) {
      const t = tagBtn.dataset.tag;
      state.filterTag = state.filterTag === t ? null : t;
      renderAll();
      return;
    }
  };

  $('#clear-tag-btn').onclick = () => {
    state.filterTag = null;
    renderAll();
  };

  // Grid click delegation
  $('#grid-container').onclick = (e) => {
    const audioBtn = e.target.closest('[data-audio-play]');
    if (audioBtn) {
      e.stopPropagation();
      const card = audioBtn.closest('.card');
      const aud = card.querySelector('audio');
      const fill = card.querySelector('.audio-progress-fill');
      if (!aud) return;

      // Pause all other playing audio cards
      $$('#grid-container .card.audio-playing').forEach((other) => {
        if (other !== card) {
          const oa = other.querySelector('audio');
          const ob = other.querySelector('.audio-play-btn');
          if (oa) { oa.pause(); oa.currentTime = 0; }
          if (ob) ob.textContent = '▶';
          other.classList.remove('audio-playing');
        }
      });

      if (aud.paused) {
        aud.ontimeupdate = () => {
          if (aud.duration && fill) {
            fill.style.width = `${(aud.currentTime / aud.duration) * 100}%`;
          }
        };
        aud.onended = () => {
          card.classList.remove('audio-playing');
          audioBtn.textContent = '▶';
          if (fill) fill.style.width = '0%';
        };
        aud.play().then(() => {
          card.classList.add('audio-playing');
          audioBtn.textContent = '⏸';
        }).catch(() => {});
      } else {
        aud.pause();
        card.classList.remove('audio-playing');
        audioBtn.textContent = '▶';
      }
      return;
    }
    const starBtn = e.target.closest('[data-star-id]');
    if (starBtn) {
      e.stopPropagation();
      toggleStar(starBtn.dataset.starId);
      return;
    }
    const card = e.target.closest('.card[data-id]');
    if (card) {
      openDetail(card.dataset.id);
    }
  };

  // Modal close buttons
  $$('[data-close]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.close;
      if (id === 'detail-modal') closeDetail();
      else $('#' + id).classList.add('hidden');
    };
  });

  // Backdrop click close
  $$('.modal-backdrop').forEach((bd) => {
    bd.onclick = (e) => {
      if (e.target === bd) {
        if (bd.id === 'detail-modal') closeDetail();
        else bd.classList.add('hidden');
      }
    };
  });

  // New Item
  $('#btn-new').onclick = () => openEditor();

  // Type tabs in editor
  $$('#editor-type-tabs .type-tab').forEach((btn) => {
    btn.onclick = () => setEditorType(btn.dataset.type);
  });

  setupDropzone('#video-dropzone', '#video-file-input', 'video');
  setupDropzone('#image-dropzone', '#image-file-input', 'image');

  // Paste image screenshot into editor modal
  window.addEventListener('paste', (e) => {
    if ($('#editor-modal').classList.contains('hidden')) return;
    const file = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'));
    if (file) {
      if (state.editorType !== 'image' && state.editorType !== 'link') {
        setEditorType('image');
      }
      uploadFile(file, 'image');
    }
  });

  // Save Editor Form
  $('#editor-form').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('#f-id').value;
    const tags = $('#f-tags')
      .value.split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);

    const payload = {
      type: state.editorType,
      title: $('#f-title').value.trim(),
      collection: $('#f-collection').value.trim() || '默认合集',
      usage: $('#f-usage').value.trim(),
      style: $('#f-style') ? $('#f-style').value.trim() : '',
      tags,
      description: $('#f-description').value.trim(),
      localPath: $('#f-localPath').value.trim() || state.uploadedLocalPath,
      mediaUrl: state.uploadedMediaUrl,
      thumbUrl: state.uploadedThumbUrl,
      duration: $('#f-duration').value.trim(),
      sourceUrl: $('#f-sourceUrl').value.trim(),
      code: $('#f-code').value,
      fileSizeMB: state.uploadedSizeMB,
    };

    const url = id ? `/api/items/${id}` : '/api/items';
    const method = id ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      $('#editor-modal').classList.add('hidden');
      await fetchData();
      showToast(id ? '已更新收藏信息' : '已添加到动画收藏夹');
      if (id && state.activeItemId === id) {
        openDetail(id);
      }
    }
  };

  // Detail modal header actions
  $('#d-star-btn').onclick = () => {
    if (state.activeItemId) toggleStar(state.activeItemId);
  };
  $('#d-edit-btn').onclick = () => {
    const item = state.items.find((i) => i.id === state.activeItemId);
    if (item) openEditor(item);
  };
  $('#d-delete-btn').onclick = async () => {
    if (!state.activeItemId) return;
    if (!confirm('确定从收藏夹中移除这一项吗？（不会删除你硬盘上的原始视频文件）')) return;
    const id = state.activeItemId;
    await fetch(`/api/items/${id}`, { method: 'DELETE' });
    closeDetail();
    await fetchData();
    showToast('已从收藏夹移除');
  };

  // Scan directory modal
  $('#btn-scan').onclick = () => $('#scan-modal').classList.remove('hidden');
  $('#scan-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#btn-run-scan');
    btn.disabled = true;
    btn.textContent = '扫描中...';
    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dirPath: $('#scan-dir-input').value.trim(),
          collection: $('#scan-collection-input').value.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || '扫描失败');
      } else {
        $('#scan-modal').classList.add('hidden');
        await fetchData();
        showToast(data.imported > 0 ? `成功导入 ${data.imported} 个新素材` : '未发现新的未导入素材');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '开始扫描导入';
    }
  };

  // Export & Import JSON
  $('#btn-export').onclick = () => {
    window.location.href = '/api/export';
  };
  $('#btn-import-trigger').onclick = () => $('#import-file-input').click();
  $('#import-file-input').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const res = await fetch('/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: text,
    });
    const data = await res.json();
    if (res.ok) {
      await fetchData();
      showToast(`导入成功，新增 ${data.added} 项收藏`);
    } else {
      showToast(data.error || '导入失败');
    }
    e.target.value = '';
  };

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === 'Escape') {
      if (!$('#editor-modal').classList.contains('hidden')) {
        $('#editor-modal').classList.add('hidden');
      } else if (!$('#scan-modal').classList.contains('hidden')) {
        $('#scan-modal').classList.add('hidden');
      } else if (!$('#detail-modal').classList.contains('hidden')) {
        closeDetail();
      }
    }
  });
}

async function refreshStorageStatus() {
  const btn = $('#storage-status-btn');
  const txt = $('#storage-status-text');
  if (!btn || !txt) return;
  try {
    const res = await fetch('/api/storage');
    const st = await res.json();
    btn.classList.toggle('is-connected', Boolean(st.externalConnected));
    btn.classList.toggle('is-offline', !st.externalConnected);
    if (st.externalConnected) {
      txt.textContent = st.localStagedFiles > 0
        ? `外置硬盘已连 · 待迁移 ${st.localStagedFiles}项`
        : '外置硬盘已连接';
    } else {
      txt.textContent = st.localStagedFiles > 0
        ? `本地离线模式 · 暂存 ${st.localStagedFiles}项 (${st.localStagedMB}MB)`
        : '本地离线模式';
    }
  } catch {}
}

bindEvents();
fetchData();
refreshStorageStatus();
setInterval(refreshStorageStatus, 10000);

const storageBtn = $('#storage-status-btn');
if (storageBtn) {
  storageBtn.onclick = async () => {
    const res = await fetch('/api/sync', { method: 'POST' });
    const data = await res.json();
    showToast(data.message || '同步完成');
    await refreshStorageStatus();
    if (data.syncedFiles > 0) await fetchData();
  };
}
