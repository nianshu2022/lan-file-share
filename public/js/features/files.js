import { appState, el, getBaseOriginForShare, buildDirectDownloadUrl, getVisibleSortedFiles } from '../state.js';
import { formatBytes, formatTime, escapeHtml, rollNumber } from '../utils.js';
import { patchFileMetaApi, trashFilesApi, restoreFilesApi } from '../api.js';
import { showToast, showUndoToast, copyTextWithFeedback } from '../ui/toast.js';
import { bindHoldToConfirm } from '../ui/effects.js';
import { renderStats, captureCardPositions, playFlipAnimation, setOnLeavingFiles } from '../ui/tabs.js';
import { openQrModal, openPreviewModal } from '../ui/modals.js';
import { t, getLang } from '../ui/i18n.js';

// BeUI SharedLayoutBg：分类胶囊流式背景滑块
export function syncChipIndicator() {
  const wrap = el.categoryChips;
  const ind = el.chipIndicator;
  if (!wrap || !ind) return;
  const activeChip = wrap.querySelector(`.chip[data-cat="${appState.activeCategory}"]`);
  if (!activeChip) return;
  ind.style.width = `${activeChip.offsetWidth}px`;
  ind.style.transform = `translate(${activeChip.offsetLeft - 3}px, ${activeChip.offsetTop - 3}px)`;
}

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

function formatPolicyBadges(file, { hideFolderTag = false } = {}) {
  const tags = [];
  if (file.pinned) {
    tags.push(`<span class="pin-tag">${escapeHtml(t('files.badgePinned'))}</span>`);
  }
  if (file.isMounted) {
    tags.push(`<span class="mount-tag" title="${escapeHtml(t('files.badgeMountedTitle'))}">${escapeHtml(t('files.badgeMounted'))}</span>`);
  }
  if (!hideFolderTag && file.relativePath && file.relativePath.includes('/')) {
    const dirPart = file.relativePath.slice(0, file.relativePath.lastIndexOf('/') + 1);
    tags.push(`<span class="folder-tag" title="${escapeHtml(file.relativePath)}">${escapeHtml(dirPart)}</span>`);
  }
  if (file.maxDownloads > 0) {
    const remain = Math.max(0, file.maxDownloads - (file.downloads || 0));
    tags.push(`<span class="burn-tag">${escapeHtml(t('files.badgeLimit', { n: remain }))}</span>`);
  } else if (file.expiresAt) {
    const mins = Math.max(1, Math.ceil((file.expiresAt - Date.now()) / 60000));
    tags.push(`<span class="burn-tag">${escapeHtml(t('files.badgeExpire', { n: mins }))}</span>`);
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

// DawnUI 04·11 Swipe Check：按住勾选框上下滑动一笔连刷批量勾选/取消勾选
let paintState = null;

function bindPaintSwipeCheck() {
  el.fileList.addEventListener('pointerdown', (e) => {
    const checkEl = e.target.closest('.select-check');
    if (!checkEl || e.button !== 0 || e.shiftKey) return;
    const itemEl = checkEl.closest('.file-item[data-id]');
    if (!itemEl) return;

    const id = itemEl.dataset.id;
    const targetSelect = !appState.selectedIds.has(id);
    paintState = {
      targetSelect,
      visited: new Set([id]),
      draggedMulti: false
    };

    if (targetSelect) appState.selectedIds.add(id);
    else appState.selectedIds.delete(id);
    appState.lastClickedId = id;
    el.fileList.classList.add('is-paint-selecting');
    updateSelectionDomState();
  });

  window.addEventListener('pointermove', (e) => {
    if (!paintState) return;
    const hovered = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.file-item[data-id]');
    if (!hovered) return;
    const id = hovered.dataset.id;
    if (!id || paintState.visited.has(id)) return;

    paintState.visited.add(id);
    paintState.draggedMulti = true;
    if (paintState.targetSelect) appState.selectedIds.add(id);
    else appState.selectedIds.delete(id);
    appState.lastClickedId = id;
    updateSelectionDomState();
  });

  const endPaint = () => {
    if (!paintState) return;
    el.fileList.classList.remove('is-paint-selecting');
    // Delay clearing slightly so the synthesized click event knows pointerdown already handled it
    setTimeout(() => {
      paintState = null;
    }, 30);
  };

  window.addEventListener('pointerup', endPaint);
  window.addEventListener('pointercancel', endPaint);
}

function startInlineNoteEdit(file, cardEl) {
  const row = cardEl.querySelector('.file-note-row');
  if (!row) return;
  const oldVal = file.note || '';
  row.innerHTML = `<input type="text" class="inline-note-input" maxlength="120" placeholder="${escapeHtml(t('files.notePlaceholder'))}" value="${escapeHtml(oldVal)}" />`;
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
        } else {
          showToast(data?.error || t('files.noteSaveFail'), true);
        }
      } catch (_) {
        showToast(t('files.noteSaveFail'), true);
      }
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
    showToast(t('files.pinFailed'), true);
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

    showUndoToast(t('files.trashed', { n: data.count }), 5800, async () => {
      try {
        const { ok, data: rData } = await restoreFilesApi(data.trashToken);
        if (ok && Array.isArray(rData.files)) {
          appState.files = rData.files;
          renderStats();
          renderFileList({ flip: true });
          showToast(t('files.restored'));
        }
      } catch (_) {
        showToast(t('files.restoreFailed'), true);
      }
    });
  } catch (err) {
    renderFileList();
    showToast(err.message, true);
  }
}

// ---------------- 文件夹目录树聚合与面包屑 ----------------
function buildFolderTreeLevel(visibleFiles, currentFolder) {
  const prefix = currentFolder ? `${currentFolder}/` : '';
  const folderMap = new Map();
  const directFiles = [];

  for (const file of visibleFiles) {
    const rel = file.relativePath || '';
    if (!rel) {
      if (!currentFolder) directFiles.push(file);
      continue;
    }
    if (prefix && !rel.startsWith(prefix)) continue;

    const rest = prefix ? rel.slice(prefix.length) : rel;
    const slashIdx = rest.indexOf('/');
    if (slashIdx === -1) {
      directFiles.push(file);
    } else {
      const childFolderName = rest.slice(0, slashIdx);
      const childFolderPath = prefix ? `${currentFolder}/${childFolderName}` : childFolderName;
      let group = folderMap.get(childFolderPath);
      if (!group) {
        group = {
          name: childFolderName,
          folderPath: childFolderPath,
          totalSize: 0,
          fileCount: 0,
          latestAt: 0,
          fileIds: []
        };
        folderMap.set(childFolderPath, group);
      }
      group.totalSize += file.size || 0;
      group.fileCount += 1;
      group.latestAt = Math.max(group.latestAt, file.uploadedAt || 0);
      group.fileIds.push(file.id);
    }
  }

  const folders = Array.from(folderMap.values()).sort((a, b) => a.name.localeCompare(b.name, getLang() === 'en' ? 'en' : 'zh-CN'));
  return { folders, directFiles };
}

function renderFolderBreadcrumbs() {
  if (appState.viewMode !== 'tree') {
    el.folderBreadcrumbBar.classList.add('hidden');
    return;
  }

  el.folderBreadcrumbBar.classList.remove('hidden');
  el.folderBreadcrumbTrail.innerHTML = '';

  const parts = appState.currentFolder ? appState.currentFolder.split('/').filter(Boolean) : [];

  const rootBtn = document.createElement('button');
  rootBtn.type = 'button';
  rootBtn.className = `crumb-btn${parts.length === 0 ? ' is-current' : ''}`;
  rootBtn.textContent = t('files.crumbRoot');
  rootBtn.addEventListener('click', () => {
    if (appState.currentFolder !== '') {
      appState.currentFolder = '';
      renderFileList();
    }
  });
  el.folderBreadcrumbTrail.appendChild(rootBtn);

  let acc = '';
  parts.forEach((seg, idx) => {
    acc = acc ? `${acc}/${seg}` : seg;
    const targetFolder = acc;
    const isLast = idx === parts.length - 1;

    const sep = document.createElement('span');
    sep.className = 'crumb-sep';
    sep.textContent = '/';
    el.folderBreadcrumbTrail.appendChild(sep);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `crumb-btn${isLast ? ' is-current' : ''}`;
    btn.textContent = seg;
    btn.addEventListener('click', () => {
      if (!isLast) {
        appState.currentFolder = targetFolder;
        renderFileList();
      }
    });
    el.folderBreadcrumbTrail.appendChild(btn);
  });

  if (appState.currentFolder) {
    el.btnDownloadCurrentFolderZip.href = `/api/zip?folder=${encodeURIComponent(appState.currentFolder)}`;
    el.btnDownloadCurrentFolderZip.classList.remove('hidden');
  } else {
    el.btnDownloadCurrentFolderZip.classList.add('hidden');
  }
}

function createFolderCardElement(folder, effectiveHostView) {
  const li = document.createElement('li');
  li.className = 'file-item is-folder-card spotlight-surface';
  li.dataset.folder = folder.folderPath;

  const zipHref = `/api/zip?folder=${encodeURIComponent(folder.folderPath)}`;
  const shareZipUrl = `${getBaseOriginForShare()}/api/zip?folder=${encodeURIComponent(folder.folderPath)}`;

  // React Bits 3D Folder Icon (with peeking sheets & tilting front flap on hover)
  li.innerHTML = `
    <div class="file-main" data-action="enter-folder">
      <div class="folder-3d-stage" aria-hidden="true">
        <div class="folder-3d">
          <div class="folder-3d-back"></div>
          <div class="folder-3d-sheet sheet-1"></div>
          <div class="folder-3d-sheet sheet-2"></div>
          <div class="folder-3d-flap"></div>
        </div>
      </div>
      <div class="file-info">
        <div class="file-title-line">
          <p class="file-name" title="${escapeHtml(folder.folderPath)}">${escapeHtml(folder.name)}</p>
        </div>
        <div class="file-meta-row tabular">
          <span>${escapeHtml(t('files.folderFiles', { n: folder.fileCount }))}</span>
          <span>${escapeHtml(t('stats.totalBytes', { size: formatBytes(folder.totalSize) }))}</span>
          <span>${formatTime(folder.latestAt)}</span>
        </div>
      </div>
    </div>
    <div class="file-actions">
      <button type="button" class="btn btn-ghost btn-sm" data-action="enter-folder">${escapeHtml(t('files.folderOpen'))}</button>
      <button type="button" class="icon-btn icon-btn-sm" data-action="folder-qr" title="${escapeHtml(t('files.folderQrTitle'))}" aria-label="Folder QR">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1"/>
          <rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/>
          <path d="M14 14h3v3h-3zM18 18h3v3h-3z"/>
        </svg>
      </button>
      <a href="${zipHref}" class="btn btn-primary btn-sm btn-download-main">
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        <span>${escapeHtml(t('files.folderZipBtn'))}</span>
      </a>
      ${effectiveHostView ? `
        <button type="button" class="icon-btn icon-btn-sm" data-action="delete-folder" title="${escapeHtml(t('files.folderDeleteTitle'))}" aria-label="Remove folder">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      ` : ''}
    </div>
  `;

  li.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const actionNode = e.target.closest('[data-action]');
    const action = actionNode ? actionNode.dataset.action : 'enter-folder';

    if (action === 'enter-folder') {
      appState.currentFolder = folder.folderPath;
      renderFileList();
    } else if (action === 'folder-qr') {
      openQrModal(t('files.folderQrModal', { name: folder.name }), shareZipUrl, actionNode);
    } else if (action === 'delete-folder') {
      trashFilesWithUndo(folder.fileIds);
    }
  });

  return li;
}

function createFileCardElement(file, effectiveHostView, visibleList, { hideFolderTag = false } = {}) {
  const li = document.createElement('li');
  const isSelected = appState.selectedIds.has(file.id);
  li.className = `file-item spotlight-surface${file.pinned ? ' is-pinned' : ''}${isSelected ? ' is-selected' : ''}`;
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
         ${effectiveHostView ? `<button type="button" class="btn-edit-note" data-action="edit-note">${escapeHtml(t('files.noteEdit'))}</button>` : ''}
       </div>`
    : effectiveHostView
      ? `<div class="file-note-row"><button type="button" class="btn-edit-note" data-action="edit-note">${escapeHtml(t('files.noteAdd'))}</button></div>`
      : '';

  li.innerHTML = `
    <div class="file-main">
      <span class="select-check" role="checkbox" tabindex="0" aria-checked="${isSelected}" data-action="toggle-select" title="${escapeHtml(t('files.checkTitle'))}"></span>
      <div class="file-thumb-box ${badge.cls}" data-action="${file.previewable ? 'preview' : ''}">
        ${thumbInner}
      </div>
      <div class="file-info">
        <div class="file-title-line">
          ${formatPolicyBadges(file, { hideFolderTag })}
          <p class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</p>
        </div>
        <div class="file-meta-row tabular">
          <span>${formatBytes(file.size)}</span>
          <span>${formatTime(file.uploadedAt)}</span>
          <span>${escapeHtml(
            file.uploader === '本机挂载 (零拷贝)'
              ? t('files.mountedUploader')
              : (!file.uploader || file.uploader === '本机分享' ? t('files.defaultUploader') : file.uploader)
          )}</span>
          <span class="dl-badge" data-role="dl-count">${file.downloads > 0 ? escapeHtml(t('files.dlCount', { n: file.downloads })) : escapeHtml(t('files.dlPending'))}</span>
        </div>
        ${noteHtml}
      </div>
    </div>
    <div class="file-actions">
      ${file.previewable ? `
        <button type="button" class="btn btn-ghost btn-sm" data-action="preview" title="${escapeHtml(t('files.preview'))}">${escapeHtml(t('files.preview'))}</button>
      ` : ''}
      <button type="button" class="btn btn-tonal btn-sm btn-copy" data-action="copy-link" title="${escapeHtml(t('files.directLinkTitle'))}">
        <span class="copy-state copy-idle">${escapeHtml(t('files.directLink'))}</span>
        <span class="copy-state copy-done" aria-hidden="true">${escapeHtml(t('host.copiedCheck'))}</span>
      </button>
      <button type="button" class="icon-btn icon-btn-sm" data-action="qr" title="${escapeHtml(t('files.qrTitle'))}" aria-label="File QR">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1"/>
          <rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/>
          <path d="M14 14h3v3h-3zM18 18h3v3h-3z"/>
        </svg>
      </button>
      ${effectiveHostView ? `
        <button type="button" class="icon-btn icon-btn-sm" data-action="pin" title="${escapeHtml(file.pinned ? t('files.unpin') : t('files.pin'))}" aria-label="Pin">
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
        <span>${escapeHtml(t('files.download'))}</span>
      </a>
      ${effectiveHostView ? `
        <button type="button" class="icon-btn icon-btn-sm" data-action="delete" title="${escapeHtml(t('files.removeTitle'))}" aria-label="Remove file">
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
      // Paint swipe handler already processed non-shift pointerdown
      if (paintState && !e.shiftKey) return;
      toggleFileSelection(file.id, e.shiftKey, visibleList);
    } else if (action === 'copy-link') {
      copyTextWithFeedback(buildDirectDownloadUrl(file), target);
    } else if (action === 'qr') {
      openQrModal(t('files.qrModalFile', { name: file.name }), buildDirectDownloadUrl(file), target);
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

  li.addEventListener('keydown', (e) => {
    const check = e.target.closest('.select-check[data-action="toggle-select"]');
    if (!check) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFileSelection(file.id, e.shiftKey, visibleList);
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

  if (appState.viewMode === 'tree' && appState.currentFolder) {
    const prefix = `${appState.currentFolder}/`;
    const hasInCurrent = visible.some((f) => (f.relativePath || '').startsWith(prefix));
    if (!hasInCurrent) {
      appState.currentFolder = '';
    }
  }
  renderFolderBreadcrumbs();

  if (visible.length === 0) {
    el.emptyState.classList.remove('hidden');
    if (appState.files.length > 0) {
      el.emptyTitle.textContent = t('files.emptyTitleFilter');
      el.emptyDesc.textContent = t('files.emptyDescFilter');
    } else if (effectiveHostView) {
      el.emptyTitle.textContent = t('files.emptyTitleHost');
      el.emptyDesc.textContent = t('files.emptyDescHost');
    } else {
      el.emptyTitle.textContent = t('files.emptyTitleGuest');
      el.emptyDesc.textContent = t('files.emptyDescGuest');
    }
    return;
  }

  el.emptyState.classList.add('hidden');

  if (appState.viewMode === 'tree') {
    const { folders, directFiles } = buildFolderTreeLevel(visible, appState.currentFolder);
    let animIdx = 0;

    folders.forEach((folder) => {
      const li = createFolderCardElement(folder, effectiveHostView);
      if (stagger && animIdx < 10) li.style.animationDelay = `${animIdx * 35}ms`;
      animIdx++;
      el.fileList.appendChild(li);
    });

    directFiles.forEach((file) => {
      const li = createFileCardElement(file, effectiveHostView, directFiles, { hideFolderTag: true });
      if (stagger && animIdx < 10) li.style.animationDelay = `${animIdx * 35}ms`;
      animIdx++;
      el.fileList.appendChild(li);
    });
    return;
  }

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
  el.btnViewTree.classList.toggle('is-active', appState.viewMode === 'tree');
}

export function setViewMode(mode) {
  if (appState.viewMode === mode) return;
  appState.viewMode = mode;
  localStorage.setItem('lfs_view_mode', mode);
  applyViewModeButtons();
  renderFileList({ flip: mode !== 'tree' });
}

export function bindFileEvents() {
  window.addEventListener('resize', () => requestAnimationFrame(syncChipIndicator));

  el.categoryChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip[data-cat]');
    if (!chip) return;
    appState.activeCategory = chip.dataset.cat;
    el.categoryChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    syncChipIndicator();
    renderFileList();
  });

  el.searchInput.addEventListener('input', () => {
    appState.filterKeyword = el.searchInput.value;
    const hasText = Boolean(appState.filterKeyword);
    el.btnClearSearch.classList.toggle('hidden', !hasText);
    el.searchKbdHint?.classList.toggle('hidden', hasText);
    renderFileList();
  });

  el.btnClearSearch.addEventListener('click', () => {
    el.searchInput.value = '';
    appState.filterKeyword = '';
    el.btnClearSearch.classList.add('hidden');
    el.searchKbdHint?.classList.remove('hidden');
    renderFileList();
    el.searchInput.focus();
  });

  el.sortSelect.addEventListener('change', () => {
    appState.sortBy = el.sortSelect.value;
    renderFileList({ flip: true });
  });

  el.btnViewList.addEventListener('click', () => setViewMode('list'));
  el.btnViewGrid.addEventListener('click', () => setViewMode('grid'));
  el.btnViewTree.addEventListener('click', () => setViewMode('tree'));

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

  bindPaintSwipeCheck();

  // Arc UI Hold to Confirm 长按蓄力清空全部文件
  bindHoldToConfirm(el.btnClearAll, {
    holdMs: 950,
    onShortTap: () => showToast(t('files.holdClearTip')),
    onConfirm: () => {
      const allIds = appState.files.map((f) => f.id);
      if (allIds.length > 0) trashFilesWithUndo(allIds);
    }
  });
}
