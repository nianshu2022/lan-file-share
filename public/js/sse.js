import { appState, el } from './state.js';
import { showToast } from './ui/toast.js';
import { renderStats } from './ui/tabs.js';
import { renderPresence, renderLayoutState } from './ui/host.js';
import { renderFileList } from './features/files.js';
import { renderClipList } from './features/clips.js';
import { t } from './ui/i18n.js';

export function connectSse({ onReloadBootstrap }) {
  if (appState.sse) appState.sse.close();
  const es = new EventSource('/api/events');
  appState.sse = es;

  es.addEventListener('connected', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      if (Array.isArray(payload.devices)) {
        appState.devices = payload.devices;
        renderPresence();
      }
    } catch (_) {}

    if (!el.offlineBanner.classList.contains('hidden')) {
      el.offlineBanner.classList.remove('notice-warn');
      el.offlineBanner.classList.add('notice-ok');
      el.offlineText.textContent = t('app.reconnected');
      setTimeout(() => {
        el.offlineBanner.classList.add('hidden');
        el.offlineBanner.classList.remove('notice-ok');
        el.offlineBanner.classList.add('notice-warn');
      }, 1200);
    }
  });

  es.addEventListener('presence-updated', (evt) => {
    const { devices } = JSON.parse(evt.data);
    appState.devices = Array.isArray(devices) ? devices : [];
    renderPresence();
  });

  es.addEventListener('file-added', (evt) => {
    const file = JSON.parse(evt.data);
    if (!appState.files.some((f) => f.id === file.id)) {
      appState.files.unshift(file);
      renderStats();
      renderFileList();
      if (!appState.isHost) showToast(t('files.newSharedToast', { name: file.name }));
    }
  });

  es.addEventListener('file-updated', (evt) => {
    const updated = JSON.parse(evt.data);
    const item = appState.files.find((f) => f.id === updated.id);
    if (item) {
      const pinChanged = Boolean(item.pinned) !== Boolean(updated.pinned);
      const noteChanged = item.note !== updated.note;
      Object.assign(item, updated);
      renderStats();
      if (pinChanged || noteChanged) {
        renderFileList({ flip: pinChanged });
      } else {
        const dlNode = el.fileList.querySelector(`[data-id="${CSS.escape(updated.id)}"] [data-role="dl-count"]`);
        if (dlNode) dlNode.textContent = item.downloads > 0 ? t('files.dlCount', { n: item.downloads }) : t('files.dlPending');
      }
    }
  });

  es.addEventListener('files-removed', (evt) => {
    const { ids } = JSON.parse(evt.data);
    const set = new Set(ids || []);
    appState.files = appState.files.filter((f) => !set.has(f.id));
    renderStats();
    renderFileList();
  });

  es.addEventListener('files-restored', (evt) => {
    const { files } = JSON.parse(evt.data);
    if (Array.isArray(files)) {
      appState.files = files;
      renderStats();
      renderFileList({ flip: true });
    }
  });

  es.addEventListener('files-cleared', () => {
    appState.files = [];
    appState.selectedIds.clear();
    renderStats();
    renderFileList();
  });

  es.addEventListener('clip-added', (evt) => {
    const clip = JSON.parse(evt.data);
    if (!appState.clips.some((c) => c.id === clip.id)) {
      appState.clips.unshift(clip);
      renderStats();
      renderClipList();
      if (!appState.isHost) showToast(t('clips.newToast'));
    }
  });

  es.addEventListener('clip-removed', (evt) => {
    const { id } = JSON.parse(evt.data);
    appState.clips = appState.clips.filter((c) => c.id !== id);
    renderStats();
    renderClipList();
  });

  es.addEventListener('clips-cleared', () => {
    appState.clips = [];
    renderStats();
    renderClipList();
  });

  es.addEventListener('settings-changed', (evt) => {
    const s = JSON.parse(evt.data);
    appState.settings = { ...appState.settings, ...s };
    if (!appState.isHost && (s.pinEnabled || s.pinRotated)) {
      onReloadBootstrap();
    } else {
      renderLayoutState();
    }
  });

  es.onerror = () => {
    el.offlineText.textContent = t('app.offline');
    el.offlineBanner.classList.remove('hidden');
  };
}
