import { appState, el } from '../state.js';
import { formatBytes, rollNumber } from '../utils.js';

let onLeavingFilesHandler = null;

export function setOnLeavingFiles(handler) {
  onLeavingFilesHandler = handler;
}

export function syncTabIndicator() {
  const activeBtn = el.segmentedTabs.querySelector(`.seg-tab[data-tab="${appState.activeTab}"]`);
  if (!activeBtn) return;
  const offsetLeft = activeBtn.offsetLeft;
  const width = activeBtn.offsetWidth;
  el.tabIndicator.style.width = `${width}px`;
  el.tabIndicator.style.transform = `translateX(${offsetLeft}px)`;
}

export function switchTab(nextTab) {
  if (nextTab === appState.activeTab) return;
  const fromRight = nextTab === 'clips';
  appState.activeTab = nextTab;

  el.segmentedTabs.querySelectorAll('.seg-tab').forEach((btn) => {
    const active = btn.dataset.tab === nextTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  syncTabIndicator();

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
  el.statTotalBytes.textContent = `共 ${formatBytes(totalBytes)}`;
  rollNumber(el.statDownloadCount, totalDownloads);
  rollNumber(el.statClipCount, totalClips);

  if (appState.disk && appState.disk.totalBytes > 0) {
    el.statDiskFree.textContent = formatBytes(appState.disk.freeBytes);
    el.statDiskTotal.textContent = `/ ${formatBytes(appState.disk.totalBytes)}`;
  } else {
    el.statDiskFree.textContent = '充足';
    el.statDiskTotal.textContent = '流式直传';
  }

  el.tabFilesCount.textContent = String(totalFiles);
  el.tabClipsCount.textContent = String(totalClips);

  el.btnDownloadAllZip.classList.toggle('hidden', totalFiles < 2);
  requestAnimationFrame(syncTabIndicator);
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
        easing: 'cubic-bezier(0, 0, 0.2, 1)'
      }
    );
  });
}

export function bindTabEvents() {
  window.addEventListener('resize', () => requestAnimationFrame(syncTabIndicator));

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
}
