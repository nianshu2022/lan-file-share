import { el } from '../state.js';
import { showToast } from './toast.js';
import { t } from './i18n.js';

const STORAGE_KEY = 'lfs_sys_notify';

function readPref() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function writePref(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch (_) {}
}

function isLocalhostHost() {
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function getNotificationStatus() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (!window.isSecureContext && !isLocalhostHost()) {
    return 'insecure';
  }
  if (Notification.permission === 'denied') {
    return 'denied';
  }
  if (Notification.permission === 'granted' && readPref()) {
    return 'enabled';
  }
  return 'disabled';
}

export function syncNotifyButtonUI() {
  const btn = el.btnNotifyToggle;
  if (!btn) return;
  const status = getNotificationStatus();
  const isEnabled = status === 'enabled';
  const isUnavailable = status === 'unsupported' || status === 'insecure' || status === 'denied';

  btn.classList.toggle('is-active', isEnabled);
  btn.classList.toggle('is-unavailable', isUnavailable);
  btn.setAttribute('aria-pressed', String(isEnabled));

  let titleKey = 'notify.enableTitle';
  if (status === 'enabled') titleKey = 'notify.disableTitle';
  else if (status === 'insecure') titleKey = 'notify.insecureHint';
  else if (status === 'denied') titleKey = 'notify.deniedHint';
  else if (status === 'unsupported') titleKey = 'notify.unsupportedHint';

  btn.title = t(titleKey);
  btn.setAttribute('aria-label', t(titleKey));
}

function createBrowserNotification({ title, body, tag, onClick }) {
  try {
    const n = new Notification(title, {
      body,
      tag,
      icon: '/favicon.svg',
      badge: '/favicon.svg'
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch (_) {}
      if (typeof onClick === 'function') onClick();
      n.close();
    };
    setTimeout(() => {
      try {
        n.close();
      } catch (_) {}
    }, 6000);
    return n;
  } catch (_) {
    return null;
  }
}

export function sendSystemNotification({ title, body, tag, onClick }) {
  if (getNotificationStatus() !== 'enabled') return false;
  // 仅在页面处于后台或失焦时弹出系统通知，前台已有 Toast 提示
  if (!document.hidden && document.hasFocus()) return false;
  return Boolean(createBrowserNotification({ title, body, tag, onClick }));
}

export async function toggleSystemNotifications() {
  const status = getNotificationStatus();

  if (status === 'unsupported') {
    showToast(t('notify.unsupportedToast'), true);
    syncNotifyButtonUI();
    return;
  }
  if (status === 'insecure') {
    showToast(t('notify.insecureToast'), true);
    syncNotifyButtonUI();
    return;
  }
  if (status === 'denied') {
    showToast(t('notify.deniedToast'), true);
    syncNotifyButtonUI();
    return;
  }
  if (status === 'enabled') {
    writePref(false);
    syncNotifyButtonUI();
    showToast(t('notify.disabledToast'));
    return;
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch (_) {
      permission = Notification.permission;
    }
  }

  if (permission === 'granted') {
    writePref(true);
    syncNotifyButtonUI();
    showToast(t('notify.enabledToast'));
    createBrowserNotification({
      title: t('notify.testTitle'),
      body: t('notify.testBody'),
      tag: 'lfs-notify-enabled'
    });
  } else {
    writePref(false);
    syncNotifyButtonUI();
    showToast(t('notify.deniedToast'), true);
  }
}

export function bindNotificationEvents() {
  syncNotifyButtonUI();
  el.btnNotifyToggle?.addEventListener('click', toggleSystemNotifications);
}
