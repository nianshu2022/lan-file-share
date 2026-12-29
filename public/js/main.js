import { appState, el } from './state.js';
import { fetchBootstrapInfo } from './api.js';
import { initTheme, bindThemeEvents } from './ui/theme.js';
import { bindNotificationEvents, syncNotifyButtonUI } from './ui/notifications.js';
import { applyStaticTranslations, bindLangEvents, t } from './ui/i18n.js';
import { bindSpotlightDelegation, bindSloshTileEvents } from './ui/effects.js';
import { showToast } from './ui/toast.js';
import { syncTabIndicator, renderStats, bindTabEvents } from './ui/tabs.js';
import { bindModalEvents } from './ui/modals.js';
import { bindCommandPaletteEvents } from './ui/commandPalette.js';
import { renderPresence, renderLayoutState, bindHostAndOtpEvents } from './ui/host.js';
import {
  applyViewModeButtons,
  syncChipIndicator,
  renderFileList,
  bindFileEvents
} from './features/files.js';
import { enqueueSingleFile, bindUploadEvents } from './features/upload.js';
import { bindAnnotatorEvents } from './features/annotator.js';
import { renderClipList, bindClipEvents } from './features/clips.js';
import { connectSse } from './sse.js';

function checkPendingTargetDownload() {
  const params = new URLSearchParams(window.location.search);
  const targetId = params.get('target');
  if (targetId) {
    window.history.replaceState({}, '', '/');
    if (appState.files.some((f) => f.id === targetId)) {
      window.location.href = `/d/${encodeURIComponent(targetId)}`;
    }
  }
}

function registerPwaServiceWorker() {
  if ('serviceWorker' in navigator && (window.isSecureContext || window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

async function loadBootstrapInfo() {
  try {
    const data = await fetchBootstrapInfo();

    appState.isHost = Boolean(data.isHost);
    appState.isRemoteAdmin = Boolean(data.isRemoteAdmin);
    appState.adminLoginEnabled = Boolean(data.adminLoginEnabled);
    appState.authorized = Boolean(data.authorized);
    appState.port = data.port || 8080;
    appState.hostname = data.hostname || '';
    appState.mdnsDomain = data.mdnsDomain || '';
    appState.mdnsAlias = data.mdnsAlias || 'lan-share.local';
    appState.mdnsActive = Boolean(data.mdnsActive);
    appState.disk = data.disk || null;
    appState.devices = Array.isArray(data.devices) ? data.devices : [];
    appState.settings = { ...appState.settings, ...(data.settings || {}) };
    appState.files = Array.isArray(data.files) ? data.files : [];
    appState.clips = Array.isArray(data.clips) ? data.clips : [];

    if (Array.isArray(data.interfaces) && data.interfaces.length > 0) {
      appState.interfaces = data.interfaces;
      const savedIp = localStorage.getItem('lfs_selected_ip');
      const matched = data.interfaces.find((i) => i.address === savedIp);
      appState.selectedIp = matched ? matched.address : data.interfaces[0].address;
    } else {
      appState.selectedIp = data.primaryIp || window.location.hostname;
    }

    el.skeletonList.classList.add('hidden');
    applyViewModeButtons();
    renderPresence();
    renderLayoutState();
    renderStats();
    renderFileList({ stagger: true });
    renderClipList();
    requestAnimationFrame(() => {
      syncTabIndicator(false);
      syncChipIndicator();
    });

    if (appState.authorized) {
      connectSse({ onReloadBootstrap: loadBootstrapInfo });
      checkPendingTargetDownload();
    } else {
      if (appState.sse) {
        appState.sse.close();
        appState.sse = null;
      }
      el.offlineBanner.classList.add('hidden');
      setTimeout(() => {
        const useLong = localStorage.getItem('lfs_pin_mode') === 'long';
        const target = useLong ? el.longPinInput : document.querySelector('.otp-input');
        target?.focus();
      }, 60);
    }
  } catch (_) {
    el.skeletonList.classList.add('hidden');
    showToast(t('app.bootstrapFail'), true);
  }
}

function handleLangChanged() {
  syncNotifyButtonUI();
  renderPresence();
  renderLayoutState();
  renderStats();
  renderFileList();
  renderClipList();
  requestAnimationFrame(() => {
    syncTabIndicator(false);
    syncChipIndicator();
  });
}

function bootstrap() {
  initTheme();
  applyStaticTranslations();
  if (/MicroMessenger/i.test(navigator.userAgent || '')) {
    el.wechatBanner.classList.remove('hidden');
  }

  bindThemeEvents();
  bindNotificationEvents();
  bindLangEvents({ onLangChange: handleLangChanged });
  bindSpotlightDelegation();
  bindSloshTileEvents();
  bindTabEvents();
  bindModalEvents();
  bindHostAndOtpEvents({ onReloadBootstrap: loadBootstrapInfo });
  bindFileEvents();
  bindUploadEvents();
  bindAnnotatorEvents({ onSendFile: enqueueSingleFile });
  bindCommandPaletteEvents({ onSendFile: enqueueSingleFile });
  bindClipEvents();
  registerPwaServiceWorker();

  loadBootstrapInfo();
}

bootstrap();
