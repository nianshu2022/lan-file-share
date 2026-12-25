import { appState, el, getBaseOriginForShare, getVisibleSortedFiles } from '../state.js';
import { escapeHtml } from '../utils.js';
import { fetchQrSvg } from '../api.js';
import { copyTextWithFeedback } from './toast.js';
import { t } from './i18n.js';

export function triggerQrScanBeam(containerEl) {
  if (!containerEl) return;
  containerEl.classList.remove('qr-scan-beam');
  void containerEl.offsetWidth;
  containerEl.classList.add('qr-scan-beam');
}

export function applyTriggerOrigin(panelEl, triggerEl) {
  if (!triggerEl || !panelEl) {
    if (panelEl) panelEl.style.transformOrigin = 'center center';
    return;
  }
  const tRect = triggerEl.getBoundingClientRect();
  const tx = tRect.left + tRect.width / 2;
  const ty = tRect.top + tRect.height / 2;
  const vx = window.innerWidth / 2;
  const vy = window.innerHeight / 2;
  panelEl.style.transformOrigin = `calc(50% + ${Math.round(tx - vx)}px) calc(50% + ${Math.round(ty - vy)}px)`;
}

export async function openQrModal(title, targetText, triggerEl, subtitle = '') {
  el.qrModalTitle.textContent = title;
  el.qrModalSub.textContent = subtitle || t('modal.qrSubDefault');
  el.qrModalUrl.textContent = targetText.length > 160 ? `${targetText.slice(0, 160)}…` : targetText;
  el.qrModalUrl.dataset.fullText = targetText;
  el.qrSvgBox.innerHTML = `<span style="font-size:13px;color:#64748b">${escapeHtml(t('modal.qrLoading'))}</span>`;
  applyTriggerOrigin(el.qrModalPanel, triggerEl);
  el.qrModalBackdrop.classList.remove('hidden', 'is-closing');
  el.appStage.classList.add('is-receded');

  try {
    const svg = await fetchQrSvg(targetText);
    if (svg) {
      el.qrSvgBox.innerHTML = svg;
      triggerQrScanBeam(el.qrSvgBox);
    }
  } catch (_) {}
}

export function closeModalWithMotion(backdropEl, onClosed) {
  if (!backdropEl || backdropEl.classList.contains('hidden')) return;
  backdropEl.classList.add('is-closing');

  // Only remove receded state if no other modal remains open
  const otherOpen = [
    el.qrModalBackdrop,
    el.previewModalBackdrop,
    el.cmdModalBackdrop,
    el.annotatorBackdrop
  ].some((m) => m && m !== backdropEl && !m.classList.contains('hidden'));
  if (!otherOpen) {
    el.appStage.classList.remove('is-receded');
  }

  setTimeout(() => {
    backdropEl.classList.add('hidden');
    backdropEl.classList.remove('is-closing');
    if (onClosed) onClosed();
  }, 195);
}

function getPreviewableList() {
  return getVisibleSortedFiles().filter((f) => f.previewable);
}

export async function openPreviewModal(file, triggerEl) {
  appState.previewCurrentId = file.id;
  applyTriggerOrigin(el.previewModalPanel, triggerEl);
  el.previewModalBackdrop.classList.remove('hidden', 'is-closing');
  el.appStage.classList.add('is-receded');
  await renderPreviewContent(file);
}

async function renderPreviewContent(file) {
  const previewList = getPreviewableList();
  const idx = previewList.findIndex((f) => f.id === file.id);
  el.previewIndexLabel.textContent = idx !== -1 && previewList.length > 1 ? `${idx + 1} / ${previewList.length}` : '';
  el.btnPrevPreview.classList.toggle('hidden', previewList.length <= 1);
  el.btnNextPreview.classList.toggle('hidden', previewList.length <= 1);

  const previewUrl = `/p/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`;
  const downloadUrl = `/d/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`;
  el.previewModalTitle.textContent = file.name;
  el.previewDownloadBtn.href = downloadUrl;
  el.previewBody.innerHTML = '';

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (file.isImage) {
    const img = document.createElement('img');
    img.src = previewUrl;
    img.alt = file.name;
    el.previewBody.appendChild(img);
  } else if (['mp4', 'webm'].includes(ext)) {
    const video = document.createElement('video');
    video.src = previewUrl;
    video.controls = true;
    video.autoplay = true;
    el.previewBody.appendChild(video);
  } else if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) {
    const audio = document.createElement('audio');
    audio.src = previewUrl;
    audio.controls = true;
    audio.autoplay = true;
    el.previewBody.appendChild(audio);
  } else if (ext === 'pdf') {
    const iframe = document.createElement('iframe');
    iframe.src = previewUrl;
    el.previewBody.appendChild(iframe);
  } else {
    const table = document.createElement('table');
    table.className = 'preview-code-table';
    table.innerHTML = `<tr><td class="ln">1</td><td>${escapeHtml(t('modal.readingText'))}</td></tr>`;
    el.previewBody.appendChild(table);
    try {
      const res = await fetch(previewUrl);
      const text = (await res.text()).slice(0, 120000);
      const lines = text.split(/\r?\n/);
      table.innerHTML = lines
        .map((line, i) => `<tr><td class="ln">${i + 1}</td><td>${escapeHtml(line) || ' '}</td></tr>`)
        .join('');
    } catch (_) {
      table.innerHTML = `<tr><td class="ln">!</td><td>${escapeHtml(t('modal.readTextErr'))}</td></tr>`;
    }
  }
}

export function stepPreviewGallery(delta) {
  const list = getPreviewableList();
  if (list.length <= 1) return;
  const idx = list.findIndex((f) => f.id === appState.previewCurrentId);
  const nextIdx = (idx + delta + list.length) % list.length;
  const nextFile = list[nextIdx];
  appState.previewCurrentId = nextFile.id;
  renderPreviewContent(nextFile);
}

export function bindModalEvents() {
  el.btnZoomMainQr.addEventListener('click', () => {
    openQrModal(t('modal.qrTitleDefault'), getBaseOriginForShare(), el.btnZoomMainQr);
  });

  el.btnCopyModalUrl.addEventListener('click', () => {
    const full = el.qrModalUrl.dataset.fullText || el.qrModalUrl.textContent;
    copyTextWithFeedback(full, el.btnCopyModalUrl);
  });

  el.btnCloseQrModal.addEventListener('click', () => closeModalWithMotion(el.qrModalBackdrop));
  el.qrModalBackdrop.addEventListener('click', (e) => {
    if (e.target === el.qrModalBackdrop) closeModalWithMotion(el.qrModalBackdrop);
  });

  el.btnPrevPreview.addEventListener('click', () => stepPreviewGallery(-1));
  el.btnNextPreview.addEventListener('click', () => stepPreviewGallery(1));

  const closePreview = () => {
    closeModalWithMotion(el.previewModalBackdrop, () => {
      el.previewBody.innerHTML = '';
      appState.previewCurrentId = null;
    });
  };

  el.btnClosePreviewModal.addEventListener('click', closePreview);
  el.previewModalBackdrop.addEventListener('click', (e) => {
    if (e.target === el.previewModalBackdrop) closePreview();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.qrModalBackdrop.classList.contains('hidden')) {
        closeModalWithMotion(el.qrModalBackdrop);
      } else if (!el.previewModalBackdrop.classList.contains('hidden')) {
        closePreview();
      }
      el.presencePopover.classList.add('hidden');
    } else if (!el.previewModalBackdrop.classList.contains('hidden')) {
      if (e.key === 'ArrowLeft') stepPreviewGallery(-1);
      else if (e.key === 'ArrowRight') stepPreviewGallery(1);
    }
  });
}
