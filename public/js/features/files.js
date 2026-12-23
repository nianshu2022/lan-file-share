import { appState, el, buildDirectDownloadUrl, getVisibleSortedFiles } from '../state.js';
import { formatBytes, formatTime, escapeHtml, rollNumber } from '../utils.js';
import { patchFileMetaApi, trashFilesApi, restoreFilesApi } from '../api.js';
import { showToast, showUndoToast, copyTextWithFeedback } from '../ui/toast.js';
import { renderStats, captureCardPositions, playFlipAnimation, setOnLeavingFiles } from '../ui/tabs.js';
import { openQrModal, openPreviewModal } from '../ui/modals.js';

function getFileBadgeInfo(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const label = ext && ext !== file.name.toLowerCase() ? ext.slice(0, 4) : 'FILE';
  const clsMap = {
    media: 'type-media',
    archive: 'type-archive',
    doc: 'type-doc',
    code: 'type-code'
  };
  return { label, cls: clsMap[file.category] || '' };
}

function formatPolicyBadges(file) {
  const tags = [];
  if (file.pinned) {
    tags.push('<span class="pin-tag">置顶</span>');
  }
  if (file.relativePath && file.relativePath.includes('/')) {
    const dirPart = file.relativePath.slice(0, file.relativePath.lastIndexOf('/') + 1);
    tags.push(`<span class="folder-tag" title="${escapeHtml(file.relativePath)}">${escapeHtml(dirPart)}</span>`);
  }
  if (file.maxDownloads > 0) {
    const remain = Math.max(0, file.maxDownloads - (file.downloads || 0));
    tags.push(`<span class="burn-tag">限下 · 剩 ${remain} 次</span>`);
  } else if (file.expiresAt) {
    const mins = Math.max(1, Math.ceil((file.expiresAt - Date.now()) / 60000));
    tags.push(`<span class="burn-tag">${mins} 分钟后清理</span>`);
  }
  return tags.join('');
}

export function syncBatchDock() {
  const count = appState.selectedIds.size;
  if (count === 0) {
    if (!el.batchDock.classList.contains('hidden') && !el.batchDock.classList.contains('is-hiding')) {
      el.batchDock.classList.add('is-hiding');
      setTimeout(() => {
        if (appState.selectedIds.size === 0) {
          el.batchDock.classList.add('hidden');
          el.batchDock.classList.remove('is-hiding');
        }
      }, 190);
    }
    return;
  }

  el.batchDock.classList.remove('hidden', 'is-hiding');
  rollNumber(el.batchCountNum, count);
  let bytes = 0;
  appState.files.forEach((f) => {
    if (appState.selectedIds.has(f.id)) bytes += f.size || 0;
  });
  el.batchSizeText.textContent = formatBytes(bytes);
}

function updateSelectionDomState() {
  el.fileList.querySelectorAll('.file-item[data-id]').forEach((li) => {
    const sel = appState.selectedIds.has(li.dataset.id);
    li.classList.toggle('is-selected', sel);
    const box = li.querySelector('.select-check');
    if (box) box.setAttribute('aria-checked', String(sel));
  });
  syncBatchDock();
}

export function clearSelection() {
  appState.selectedIds.clear();
  updateSelectionDomState();
}

setOnLeavingFiles(clearSelection);

function toggleFileSelection(id, shiftKey, visibleList) {
  if (shiftKey && appState.lastClickedId && visibleList) {
    const i1 = visibleList.findIndex((f) => f.id === appState.lastClickedId);
    const i2 = visibleList.findIndex((f) => f.id === id);
    if (i1 !== -1 && i2 !== -1) {
      const [start, end] = i1 < i2 ? [i1, i2] : [i2, i1];
      for (let i = start; i <= end; i++) {
        appState.selectedIds.add(visibleList[i].id);
      }
    }
  } else if (appState.selectedIds.has(id)) {
    appState.selectedIds.delete(id);
  } else {
    appState.selectedIds.add(id);
  }
  appState.lastClickedId = id;
  updateSelectionDomState();
}

function startInlineNoteEdit(file, cardEl) {
  const row = cardEl.querySelector('.file-note-row');
  if (!row) return;
  const oldVal = file.note || '';
  row.innerHTML = `<input type="text" class="inline-note-input" maxlength="120" placeholder="输入简短备注，回车保存…" value="${escapeHtml(oldVal)}" />`;
  const inp = row.querySelector('input');
  inp.focus();
  inp.select();

  let saved = false;
  const commit = async (cancel = false) => {
    if (saved) return;
    saved = true;
    const nextNote = cancel ? oldVal : inp.value.trim();
    if (nextNote !== oldVal) {
      try {
        const { ok, data } = await patchFileMetaApi(file.id, { note: nextNote });
        if (ok && data.file) {
          Object.assign(file, data.file);
        }
      } catch (_) {}
    }
    renderFileList();
  };

  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit(false);
    else if (e.key === 'Escape') commit(true);
  });
  inp.addEventListener('blur', () => commit(false));
}

async function togglePinFile(file) {
  try {
    const { ok, data } = await patchFileMetaApi(file.id, { pinned: !file.pinned });
    if (ok && data.file) {
      Object.assign(file, data.file);
      renderFileList({ flip: true });
    }
  } catch (_) {
    showToast('置顶操作失败', true);
  }
}

export async function trashFilesWithUndo(ids) {
  if (!ids || ids.length === 0) return;
  const prevRects = captureCardPositions();

  ids.forEach((id) => {
    const node = el.fileList.querySelector(`.file-item[data-id="${CSS.escape(id)}"]`);
    if (node) node.classList.add('is-removing');
    appState.selectedIds.delete(id);
  });

  try {
    const data = await trashFilesApi(ids);
    const idSet = new Set(ids);
    setTimeout(() => {
      appState.files = appState.files.filter((f) => !idSet.has(f.id));
      renderStats();
      renderFileList();
      playFlipAnimation(prevRects);
    }, 160);

    showUndoToast(`已移除 ${data.count} 个文件`, 5800, async () => {
      try {
        const { ok, data: rData } = await restoreFilesApi(data.trashToken);
        if (ok && Array.isArray(rData.files)) {
          appState.files = rData.files;
          renderStats();
          renderFileList({ flip: true });
          showToast('已恢复移除的文件');
        }
      } catch (_) {
        showToast('撤销失败，文件已过期', true);
      }
    });
  } catch (err) {
    renderFileList();
    showToast(err.message, true);
  }
}

function createFileCardElement(file, effectiveHostView, visibleList) {
  const li = document.createElement('li');
  const isSelected = appState.selectedIds.has(file.id);
  li.className = `file-item${file.pinned ? ' is-pinned' : ''}${isSelected ? ' is-selected' : ''}`;
  li.dataset.id = file.id;

  const badge = getFileBadgeInfo(file);
  const downloadHref = `/d/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`;
  const previewSrc = `/p/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`;

  const thumbInner = file.isImage
    ? `<img src="${previewSrc}" alt="${escapeHtml(file.name)}" loading="lazy" class="file-thumb-img" />`
    : `<span>${escapeHtml(badge.label)}</span>`;

  const noteHtml = file.note
    ? `<div class="file-note-row">
         <span class="file-note-text" title="${escapeHtml(file.note)}">${escapeHtml(file.note)}</span>
         ${effectiveHostView ? '<button type="button" class="btn-edit-note" data-action="edit-note">编辑</button>' : ''}
       </div>`
    : effectiveHostView
      ? `<div class="file-note-row"><button type="button" class="btn-edit-note" data-action="edit-note">+ 添加备注说明</button></div>`
      : '';

  li.innerHTML = `
    <div class="file-main">
      <span class="select-check" role="checkbox" tabindex="0" aria-checked="${isSelected}" data-action="toggle-select" title="勾选以批量打包下载"></span>
      <div class="file-thumb-box ${badge.cls}" data-action="${file.previewable ? 'preview' : ''}">
        ${thumbInner}
      </div>
      <div class="file-info">
        <div class="file-title-line">
          ${formatPolicyBadges(file)}
          <p class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</p>
        </div>
        <div class="file-meta-row tabular">
          <span>${formatBytes(file.size)}</span>
          <span>${formatTime(file.uploadedAt)}</span>
          <span>${escapeHtml(file.uploader || '本机分享')}</span>
          <span class="dl-badge" data-role="dl-count">${file.downloads > 0 ? `已下载 ${file.downloads} 次` : '待下载'}</span>
        </div>
        ${noteHtml}
      </div>
    </div>
    <div class="file-actions">
      ${file.previewable ? `
        <button type="button" class="btn btn-ghost btn-sm" data-action="preview" title="在线预览">预览</button>
      ` : ''}
      <button type="button" class="btn btn-tonal btn-sm btn-copy" data-action="copy-link" title="复制单文件直接下载短链">
        <span class="copy-state copy-idle">直链</span>
        <span class="copy-state copy-done" aria-hidden="true">✓ 已复制</span>
      </button>
      <button type="button" class="icon-btn icon-btn-sm" data-action="qr" title="扫码直接下载此文件" aria-label="文件二维码">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1"/>
          <rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/>
          <path d="M14 14h3v3h-3zM18 18h3v3h-3z"/>
        </svg>
      </button>
      ${effectiveHostView ? `
        <button type="button" class="icon-btn icon-btn-sm" data-action="pin" title="${file.pinned ? '取消置顶' : '置顶此文件'}" aria-label="置顶">
          <svg viewBox="0 0 24 24" fill="${file.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="17" x2="12" y2="22"/>
            <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>
          </svg>
        </button>
      ` : ''}
      <a href="${downloadHref}" class="btn btn-primary btn-sm btn-download-main" download="${escapeHtml(file.name)}">
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        <span>下载</span>
      </a>
      ${effectiveHostView ? `
        <button type="button" class="icon-btn icon-btn-sm" data-action="delete" title="移除共享（可撤销）" aria-label="移除文件">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      ` : ''}
    </div>
  `;

  const imgEl = li.querySelector('.file-thumb-img');
  if (imgEl) {
    if (imgEl.complete) imgEl.classList.add('is-loaded');
    else imgEl.addEventListener('load', () => imgEl.classList.add('is-loaded'), { once: true });
  }

  li.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (!action) return;

    if (action === 'toggle-select') {
      toggleFileSelection(file.id, e.shiftKey, visibleList);
    } else if (action === 'copy-link') {
      copyTextWithFeedback(buildDirectDownloadUrl(file), target);
    } else if (action === 'qr') {
      openQrModal(`扫码直接下载：${file.name}`, buildDirectDownloadUrl(file), target);
    } else if (action === 'preview') {
      openPreviewModal(file, target);
    } else if (action === 'pin') {
      togglePinFile(file);
    } else if (action === 'edit-note') {
      startInlineNoteEdit(file, li);
    } else if (action === 'delete') {
      trashFilesWithUndo([file.id]);
    }
  });

  return li;
}

export function renderFileList({ stagger = false, flip = false } = {}) {
  const prevRects = flip ? captureCardPositions() : null;
  const effectiveHostView = appState.isHost && !appState.previewGuestMode;
  const visible = getVisibleSortedFiles();

  const existingIds = new Set(appState.files.map((f) => f.id));
  for (const id of appState.selectedIds) {
    if (!existingIds.has(id)) appState.selectedIds.delete(id);
  }
  syncBatchDock();

  el.btnClearAll.classList.toggle('hidden', !(effectiveHostView && appState.files.length > 0));
  el.fileList.className = `file-list ${appState.viewMode === 'grid' ? 'view-grid' : 'view-list'}`;
  el.fileList.innerHTML = '';

  if (visible.length === 0) {
    el.emptyState.classList.remove('hidden');
    if (appState.files.length > 0) {
      el.emptyTitle.textContent = '没有找到符合筛选条件的文件';
      el.emptyDesc.textContent = '可以切换上方分类标签或清除搜索词查看全部文件';
    } else if (effectiveHostView) {
      el.emptyTitle.textContent = '还没有共享任何文件';
      el.emptyDesc.textContent = '把文件或整个文件夹拖入上方区域，同事连上 Wi-Fi 即可高速下载';
    } else {
      el.emptyTitle.textContent = '分享者暂未上传文件';
      el.emptyDesc.textContent = '当分享者上传新文件后，页面会自动实时弹出，无需手动刷新';
    }
    return;
  }

  el.emptyState.classList.add('hidden');

  visible.forEach((file, idx) => {
    const li = createFileCardElement(file, effectiveHostView, visible);
    if (stagger && idx < 10) {
      li.style.animationDelay = `${idx * 38}ms`;
    } else if (flip) {
      li.style.animation = 'none';
    }
    el.fileList.appendChild(li);
  });

  if (flip && prevRects) {
    playFlipAnimation(prevRects);
  }
}

export function applyViewModeButtons() {
  el.btnViewList.classList.toggle('is-active', appState.viewMode === 'list');
  el.btnViewGrid.classList.toggle('is-active', appState.viewMode === 'grid');
}

function setViewMode(mode) {
  if (appState.viewMode === mode) return;
  appState.viewMode = mode;
  localStorage.setItem('lfs_view_mode', mode);
  applyViewModeButtons();
  renderFileList({ flip: true });
}

export function bindFileEvents() {
  el.categoryChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip[data-cat]');
    if (!chip) return;
    appState.activeCategory = chip.dataset.cat;
    el.categoryChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    renderFileList();
  });

  el.searchInput.addEventListener('input', () => {
    appState.filterKeyword = el.searchInput.value;
    el.btnClearSearch.classList.toggle('hidden', !appState.filterKeyword);
    renderFileList();
  });

  el.btnClearSearch.addEventListener('click', () => {
    el.searchInput.value = '';
    appState.filterKeyword = '';
    el.btnClearSearch.classList.add('hidden');
    renderFileList();
    el.searchInput.focus();
  });

  el.sortSelect.addEventListener('change', () => {
    appState.sortBy = el.sortSelect.value;
    renderFileList({ flip: true });
  });

  el.btnViewList.addEventListener('click', () => setViewMode('list'));
  el.btnViewGrid.addEventListener('click', () => setViewMode('grid'));

  el.btnSelectAllVisible.addEventListener('click', () => {
    const visible = getVisibleSortedFiles();
    const allSelected = visible.every((f) => appState.selectedIds.has(f.id));
    if (allSelected) {
      visible.forEach((f) => appState.selectedIds.delete(f.id));
    } else {
      visible.forEach((f) => appState.selectedIds.add(f.id));
    }
    updateSelectionDomState();
  });

  el.btnBatchZip.addEventListener('click', () => {
    if (appState.selectedIds.size === 0) return;
    const ids = Array.from(appState.selectedIds).join(',');
    window.location.href = `/api/zip?ids=${encodeURIComponent(ids)}`;
  });

  el.btnBatchDelete.addEventListener('click', () => {
    if (appState.selectedIds.size === 0) return;
    trashFilesWithUndo(Array.from(appState.selectedIds));
  });

  el.btnClearSelection.addEventListener('click', clearSelection);

  let clearConfirmArmed = false;
  let clearConfirmTimer = null;
  el.btnClearAll.addEventListener('click', async () => {
    if (!clearConfirmArmed) {
      clearConfirmArmed = true;
      el.btnClearAll.textContent = '再点确认清空';
      clearConfirmTimer = setTimeout(() => {
        clearConfirmArmed = false;
        el.btnClearAll.textContent = '清空';
      }, 2600);
      return;
    }
    clearTimeout(clearConfirmTimer);
    clearConfirmArmed = false;
    el.btnClearAll.textContent = '清空';
    const allIds = appState.files.map((f) => f.id);
    if (allIds.length > 0) trashFilesWithUndo(allIds);
  });
}
