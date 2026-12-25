import { appState, el } from '../state.js';
import { formatBytes, rollNumber } from '../utils.js';
import { updateDiskSloshLevel } from './effects.js';
import { t } from './i18n.js';

let onLeavingFilesHandler = null;
let prevTabLeft = null;

export function setOnLeavingFiles(handler) {
  onLeavingFilesHandler = handler;
}

// DawnUI 01·25 stretch(el, L, R, dir)：前沿快行、后沿弹簧慢半拍追上，形成真实液态水滴拉伸
export function syncTabIndicator(animateStretch = false) {
  const track = el.segmentedTabs;
  const ind = el.tabIndicator;
  const activeBtn = track?.querySelector(`.seg-tab[data-tab="${appState.activeTab}"]`);
  if (!track || !ind || !activeBtn) return;

  const trackWidth = track.clientWidth;
  const leftPx = activeBtn.offsetLeft;
  const rightPx = Math.max(4, trackWidth - (activeBtn.offsetLeft + activeBtn.offsetWidth));

  const goingRight = prevTabLeft !== null ? leftPx >= prevTabLeft : true;
  prevTabLeft = leftPx;

  if (!animateStretch) {
    ind.style.transition = 'none';
    ind.style.left = `${leftPx}px`;
    ind.style.right = `${rightPx}px`;
    return;
  }

  const fastLead = '220ms cubic-bezier(0.23, 1, 0.32, 1)';
  const springTail = '440ms cubic-bezier(0.34, 1.52, 0.64, 1) 45ms';
  ind.style.transition = goingRight
    ? `right ${fastLead}, left ${springTail}`
    : `left ${fastLead}, right ${springTail}`;
  ind.style.left = `${leftPx}px`;
  ind.style.right = `${rightPx}px`;
}

export function switchTab(nextTab) {
  if (nextTab === appState.activeTab) {
    syncTabIndicator(true);
    return;
  }
  const fromRight = nextTab === 'clips';
  appState.activeTab = nextTab;

  el.segmentedTabs.querySelectorAll('.seg-tab').forEach((btn) => {
    const active = btn.dataset.tab === nextTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  syncTabIndicator(true);

  const showFiles = nextTab === 'files';
  el.panelFiles.classList.toggle('hidden', !showFiles);
  el.panelClips.classList.toggle('hidden', showFiles);
  el.filesGlobalActions.classList.toggle('hidden', !showFiles);

  const incoming = showFiles ? el.panelFiles : el.panelClips;
  incoming.classList.remove('slide-from-left', 'slide-from-right');
  void incoming.offsetWidth;
  incoming.classList.add(fromRight ? 'slide-from-right' : 'slide-from-left');

  if (!showFiles && appState.selectedIds.size > 0 && typeof onLeavingFilesHandler === 'function') {
    onLeavingFilesHandler();
  }
}

export function renderStats() {
  const totalFiles = appState.files.length;
  const totalBytes = appState.files.reduce((acc, f) => acc + (f.size || 0), 0);
  const totalDownloads = appState.files.reduce((acc, f) => acc + (f.downloads || 0), 0);
  const totalClips = appState.clips.length;

  rollNumber(el.statFileCount, totalFiles);
  el.statTotalBytes.textContent = t('stats.totalBytes', { size: formatBytes(totalBytes) });
  rollNumber(el.statDownloadCount, totalDownloads);
  rollNumber(el.statClipCount, totalClips);

  if (appState.disk && appState.disk.totalBytes > 0) {
    el.statDiskFree.textContent = formatBytes(appState.disk.freeBytes);
    el.statDiskTotal.textContent = `/ ${formatBytes(appState.disk.totalBytes)}`;
    updateDiskSloshLevel(appState.disk.usedRatio ?? 0.25, 0.45);
  } else {
    el.statDiskFree.textContent = t('stats.diskAmple');
    el.statDiskTotal.textContent = t('stats.diskStream');
    updateDiskSloshLevel(0.24, 0.35);
  }

  el.tabFilesCount.textContent = String(totalFiles);
  el.tabClipsCount.textContent = String(totalClips);

  el.btnDownloadAllZip.classList.toggle('hidden', totalFiles < 2);
  requestAnimationFrame(() => syncTabIndicator(false));
}

export function captureCardPositions() {
  const map = new Map();
  el.fileList.querySelectorAll('.file-item[data-id]').forEach((node) => {
    map.set(node.dataset.id, node.getBoundingClientRect());
  });
  return map;
}

export function playFlipAnimation(prevRects) {
  if (!prevRects || prevRects.size === 0) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  el.fileList.querySelectorAll('.file-item[data-id]').forEach((node) => {
    const oldRect = prevRects.get(node.dataset.id);
    if (!oldRect) return;
    const newRect = node.getBoundingClientRect();
    const dx = oldRect.left - newRect.left;
    const dy = oldRect.top - newRect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

    node.style.animation = 'none';
    node.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: 'translate(0, 0)' }
      ],
      {
        duration: 300,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)'
      }
    );
  });
}

// Glisse / Arc UI Liquid Tab Bar：支持按住激活标签左右跟手拖拽透镜并松手吸附
function bindDraggableLiquidLens() {
  const track = el.segmentedTabs;
  const ind = el.tabIndicator;
  if (!track || !ind) return;

  let dragging = false;
  let moved = false;
  let startX = 0;
  let initLeft = 0;
  let lensWidth = 0;

  track.addEventListener('pointerdown', (e) => {
    const activeBtn = e.target.closest('.seg-tab.is-active');
    if (!activeBtn || e.button !== 0) return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    initLeft = activeBtn.offsetLeft;
    lensWidth = activeBtn.offsetWidth;
    track.setPointerCapture?.(e.pointerId);
  });

  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) < 5) return;
    if (!moved) {
      moved = true;
      track.classList.add('is-dragging-lens');
    }
    const maxLeft = Math.max(4, track.clientWidth - lensWidth - 4);
    const clampedLeft = Math.max(4, Math.min(maxLeft, initLeft + dx));
    const rightPx = Math.max(4, track.clientWidth - clampedLeft - lensWidth);
    ind.style.left = `${clampedLeft}px`;
    ind.style.right = `${rightPx}px`;
  });

  const endLensDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    if (!moved) return;
    track.classList.remove('is-dragging-lens');

    const trackRect = track.getBoundingClientRect();
    const pointerCenter = e.clientX - trackRect.left;
    const buttons = Array.from(track.querySelectorAll('.seg-tab'));
    let nearestTab = appState.activeTab;
    let bestDist = Infinity;
    buttons.forEach((btn) => {
      const center = btn.offsetLeft + btn.offsetWidth / 2;
      const dist = Math.abs(pointerCenter - center);
      if (dist < bestDist) {
        bestDist = dist;
        nearestTab = btn.dataset.tab;
      }
    });
    switchTab(nearestTab);
  };

  track.addEventListener('pointerup', endLensDrag);
  track.addEventListener('pointercancel', endLensDrag);
}

export function bindTabEvents() {
  window.addEventListener('resize', () => requestAnimationFrame(() => syncTabIndicator(false)));

  el.statClipTile.addEventListener('click', () => switchTab('clips'));
  el.statClipTile.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      switchTab('clips');
    }
  });

  el.segmentedTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-tab');
    if (btn && btn.dataset.tab) switchTab(btn.dataset.tab);
  });

  bindDraggableLiquidLens();
}
