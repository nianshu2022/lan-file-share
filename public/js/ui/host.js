import { appState, el, getBaseOriginForShare, getMdnsOriginForShare, getSenderNickname } from '../state.js';
import { escapeHtml, rollNumber } from '../utils.js';
import { fetchQrSvg, verifyPinApi, updateHostSettingsApi, openHostFolderApi } from '../api.js';
import { showToast, copyTextWithFeedback } from './toast.js';
import { syncTabIndicator } from './tabs.js';
import { triggerQrScanBeam } from './modals.js';
import { renderFileList } from '../features/files.js';
import { renderClipList } from '../features/clips.js';
import { t } from './i18n.js';

export function renderPresence() {
  const count = Math.max(1, appState.devices.length);
  rollNumber(el.onlineCountNum, count);
  el.presenceList.innerHTML = '';
  if (appState.devices.length === 0) {
    el.presenceList.innerHTML = `<li class="presence-item"><span>${escapeHtml(t('header.presenceThisDevice'))}</span><span class="presence-ip">${escapeHtml(t('header.presenceConnected'))}</span></li>`;
    return;
  }
  appState.devices.forEach((dev) => {
    const li = document.createElement('li');
    li.className = 'presence-item';
    li.innerHTML = `
      <span>${escapeHtml(dev.device)}${dev.isHost ? escapeHtml(t('header.presenceHostTag')) : ''}</span>
      <span class="presence-ip">${escapeHtml(dev.ip)}</span>
    `;
    el.presenceList.appendChild(li);
  });
}

export async function renderHostIpSelector() {
  el.ipSelector.innerHTML = '';
  if (appState.interfaces.length === 0) {
    const opt = document.createElement('option');
    opt.value = '127.0.0.1';
    opt.textContent = t('host.noLan');
    el.ipSelector.appendChild(opt);
  } else {
    appState.interfaces.forEach((iface) => {
      const opt = document.createElement('option');
      opt.value = iface.address;
      opt.textContent = `${iface.address} · ${iface.tag}`;
      if (iface.address === appState.selectedIp) opt.selected = true;
      el.ipSelector.appendChild(opt);
    });
  }

  const shareUrl = getBaseOriginForShare();
  el.shareUrlDisplay.textContent = shareUrl;
  el.mdnsUrlDisplay.textContent = getMdnsOriginForShare();

  const currentIface = appState.interfaces.find((i) => i.address === appState.selectedIp);
  el.virtualIpWarn.classList.toggle('hidden', !(currentIface && currentIface.isVirtual));

  try {
    const svg = await fetchQrSvg(shareUrl);
    if (svg) {
      el.inlineQrSvg.innerHTML = svg;
      triggerQrScanBeam(el.btnZoomMainQr);
    }
  } catch (_) {}
}

export function renderHostSettings() {
  el.toggleGuestUpload.setAttribute('aria-checked', String(Boolean(appState.settings.allowGuestUpload)));
  const pinOn = Boolean(appState.settings.pinEnabled);
  el.togglePinProtect.setAttribute('aria-checked', String(pinOn));
  el.pinRevealWrap.classList.toggle('is-open', pinOn);
  if (appState.settings.pinCode) {
    el.hostPinInput.value = appState.settings.pinCode;
  }
}

export function renderLayoutState() {
  const effectiveHostView = appState.isHost && !appState.previewGuestMode;

  if (appState.isHost) {
    el.hostHeaderActions.classList.remove('hidden');
    el.previewViewLabel.textContent = appState.previewGuestMode ? t('header.backToHost') : t('header.guestView');
  } else {
    el.hostHeaderActions.classList.add('hidden');
  }

  if (effectiveHostView) {
    el.roleBadge.textContent = t('app.roleHost');
    el.roleBadge.classList.remove('badge-guest');
    el.hostSubtitle.textContent = t('app.subtitleHost', { host: appState.hostname });
  } else {
    el.roleBadge.textContent = appState.previewGuestMode ? t('app.rolePreview') : t('app.roleGuest');
    el.roleBadge.classList.add('badge-guest');
    el.hostSubtitle.textContent = t('app.subtitleGuest', { host: appState.hostname || 'host' });
  }

  if (!appState.authorized && !appState.isHost) {
    el.pinGateSection.classList.remove('hidden');
    el.workspaceArea.classList.add('hidden');
    return;
  }

  el.pinGateSection.classList.add('hidden');
  el.workspaceArea.classList.remove('hidden');

  if (effectiveHostView) {
    el.hostControlColumn.classList.remove('hidden');
    el.workbenchGrid.classList.remove('single-col');
    renderHostIpSelector();
    renderHostSettings();
  } else {
    el.hostControlColumn.classList.add('hidden');
    el.workbenchGrid.classList.add('single-col');
  }

  const canSend = effectiveHostView || appState.settings.allowGuestUpload;
  el.uploadDropCard.classList.toggle('hidden', !canSend);
  el.clipComposerCard.classList.toggle('hidden', !canSend);
  el.btnToggleMountBar.classList.toggle('hidden', !effectiveHostView);
  if (!effectiveHostView) {
    el.mountLocalCollapse.classList.remove('is-open');
    el.btnToggleMountBar.setAttribute('aria-expanded', 'false');
  }

  el.btnClearAll.classList.toggle('hidden', !(effectiveHostView && appState.files.length > 0));
  el.btnClearClips.classList.toggle('hidden', !(effectiveHostView && appState.clips.length > 0));
  el.btnBatchDelete.classList.toggle('hidden', !effectiveHostView);

  requestAnimationFrame(syncTabIndicator);
}

export function bindHostAndOtpEvents({ onReloadBootstrap }) {
  async function saveHostSettings(patch) {
    try {
      const data = await updateHostSettingsApi(patch);
      appState.settings = { ...appState.settings, ...(data.settings || {}) };
      renderHostSettings();
      renderLayoutState();
      return true;
    } catch (err) {
      showToast(err.message, true);
      return false;
    }
  }

  el.btnPresence.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = el.presencePopover.classList.toggle('hidden');
    el.btnPresence.setAttribute('aria-expanded', String(!open));
  });

  document.addEventListener('click', (e) => {
    if (!el.presencePopover.classList.contains('hidden') && !e.target.closest('.presence-wrap')) {
      el.presencePopover.classList.add('hidden');
      el.btnPresence.setAttribute('aria-expanded', 'false');
    }
  });

  el.ipSelector.addEventListener('change', () => {
    appState.selectedIp = el.ipSelector.value;
    localStorage.setItem('lfs_selected_ip', appState.selectedIp);
    renderHostIpSelector();
  });

  el.btnCopyMainUrl.addEventListener('click', () => {
    copyTextWithFeedback(getBaseOriginForShare(), el.btnCopyMainUrl);
  });

  el.btnCopyMdnsUrl.addEventListener('click', () => {
    copyTextWithFeedback(getMdnsOriginForShare(), el.btnCopyMdnsUrl);
  });

  el.toggleGuestUpload.addEventListener('click', () => {
    const next = el.toggleGuestUpload.getAttribute('aria-checked') !== 'true';
    saveHostSettings({ allowGuestUpload: next });
  });

  el.togglePinProtect.addEventListener('click', () => {
    const next = el.togglePinProtect.getAttribute('aria-checked') !== 'true';
    saveHostSettings({ pinEnabled: next, pinCode: el.hostPinInput.value.trim() || '2580' });
  });

  el.btnSavePin.addEventListener('click', async () => {
    const code = el.hostPinInput.value.trim();
    if (!/^\d{4,8}$/.test(code)) {
      showToast(t('pin.invalid4'), true);
      return;
    }
    const ok = await saveHostSettings({ pinEnabled: true, pinCode: code });
    if (ok) showToast(t('pin.updated', { code }));
  });

  el.btnRotatePin?.addEventListener('click', async () => {
    el.btnRotatePin.disabled = true;
    try {
      const data = await updateHostSettingsApi({ rotatePin: true });
      appState.settings = { ...appState.settings, ...(data.settings || {}) };
      renderHostSettings();
      renderLayoutState();
      showToast(t('host.rotatedPin', { code: appState.settings.pinCode }));
    } catch (err) {
      showToast(err.message, true);
    } finally {
      el.btnRotatePin.disabled = false;
    }
  });

  if (el.senderNicknameInput) {
    el.senderNicknameInput.value = getSenderNickname();
    el.senderNicknameInput.addEventListener('input', () => {
      const clean = el.senderNicknameInput.value.replace(/[\x00-\x1F\x7F<>]/g, '').trim().slice(0, 24);
      if (clean) localStorage.setItem('lfs_nickname', clean);
      else localStorage.removeItem('lfs_nickname');
    });
  }

  el.btnTroubleshootToggle.addEventListener('click', () => {
    const open = el.troubleshootCollapse.classList.toggle('is-open');
    el.btnTroubleshootToggle.setAttribute('aria-expanded', String(open));
  });

  el.btnOpenFolder.addEventListener('click', () => {
    openHostFolderApi();
  });

  el.btnTogglePreviewView.addEventListener('click', () => {
    appState.previewGuestMode = !appState.previewGuestMode;
    renderLayoutState();
    renderFileList();
    renderClipList();
  });

  // OTP 4-digit PIN gate + optional 5–8 digit input (remembers last mode in localStorage)
  const otpInputs = Array.from(document.querySelectorAll('.otp-input'));
  let usingLongPin = localStorage.getItem('lfs_pin_mode') === 'long';

  function applyPinInputMode() {
    el.otpBoxGroup.classList.toggle('hidden', usingLongPin);
    el.longPinWrap?.classList.toggle('hidden', !usingLongPin);
    if (el.btnTogglePinMode) {
      el.btnTogglePinMode.textContent = usingLongPin ? t('pin.switchToOtp') : t('pin.switchToLong');
    }
  }
  applyPinInputMode();

  async function verifyPinValue(pin) {
    el.pinErrorMsg.textContent = '';
    try {
      const { ok, data } = await verifyPinApi(pin);
      if (ok) {
        await onReloadBootstrap();
      } else {
        el.pinErrorMsg.textContent = data.error || t('pin.wrong');
        const shakeTarget = usingLongPin ? el.longPinWrap : el.otpBoxGroup;
        shakeTarget?.classList.remove('shake');
        void shakeTarget?.offsetWidth;
        shakeTarget?.classList.add('shake');
        if (usingLongPin) {
          el.longPinInput.select();
        } else {
          otpInputs.forEach((inp) => {
            inp.value = '';
          });
          otpInputs[0]?.focus();
        }
      }
    } catch (_) {
      el.pinErrorMsg.textContent = t('pin.networkErr');
    }
  }

  async function submitOtpPin() {
    const pin = otpInputs.map((i) => i.value).join('');
    if (pin.length < 4) return;
    await verifyPinValue(pin);
  }

  async function submitLongPin() {
    const pin = (el.longPinInput?.value || '').trim();
    if (!/^\d{4,8}$/.test(pin)) {
      el.pinErrorMsg.textContent = t('pin.invalid4');
      el.longPinInput?.focus();
      return;
    }
    await verifyPinValue(pin);
  }

  el.btnTogglePinMode?.addEventListener('click', () => {
    usingLongPin = !usingLongPin;
    localStorage.setItem('lfs_pin_mode', usingLongPin ? 'long' : 'otp');
    el.pinErrorMsg.textContent = '';
    applyPinInputMode();
    if (usingLongPin) {
      setTimeout(() => el.longPinInput?.focus(), 30);
    } else {
      setTimeout(() => otpInputs[0]?.focus(), 30);
    }
  });

  el.btnSubmitLongPin?.addEventListener('click', submitLongPin);
  el.longPinInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitLongPin();
    }
  });

  otpInputs.forEach((inp, idx) => {
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(-1);
      el.pinErrorMsg.textContent = '';
      if (inp.value && idx < otpInputs.length - 1) otpInputs[idx + 1].focus();
      if (otpInputs.every((i) => i.value.length === 1)) submitOtpPin();
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !inp.value && idx > 0) otpInputs[idx - 1].focus();
    });
    inp.addEventListener('paste', (e) => {
      e.preventDefault();
      const digits = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 4);
      digits.split('').forEach((ch, i) => {
        if (otpInputs[i]) otpInputs[i].value = ch;
      });
      if (digits.length === 4) submitOtpPin();
      else otpInputs[digits.length]?.focus();
    });
  });
}
