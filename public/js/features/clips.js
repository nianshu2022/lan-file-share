import { appState, el } from '../state.js';
import { formatTime, escapeHtml } from '../utils.js';
import { createClipApi, deleteClipApi, clearClipsApi } from '../api.js';
import { showToast, copyTextWithFeedback } from '../ui/toast.js';
import { emitSparkBurst, bindHoldToConfirm } from '../ui/effects.js';
import { renderStats } from '../ui/tabs.js';
import { openQrModal } from '../ui/modals.js';
import { t } from '../ui/i18n.js';

const MAX_QR_TEXT_LENGTH = 1600;

export function renderClipList() {
  const effectiveHostView = appState.isHost && !appState.previewGuestMode;
  el.btnClearClips.classList.toggle('hidden', !(effectiveHostView && appState.clips.length > 0));
  el.clipList.innerHTML = '';

  if (appState.clips.length === 0) {
    el.clipsEmptyState.classList.remove('hidden');
    return;
  }
  el.clipsEmptyState.classList.add('hidden');

  appState.clips.forEach((clip) => {
    const li = document.createElement('li');
    li.className = 'clip-card spotlight-surface';
    const urlMatch = /https?:\/\/[^\s"'<>]+/i.exec(clip.content);
    const lineCount = clip.content.split(/\r?\n/).length;
    const isLongClip = clip.content.length > 360 || lineCount > 7;

    li.innerHTML = `
      <div class="clip-card-head">
        <span>${escapeHtml(clip.sender || t('files.defaultUploader'))} · ${formatTime(clip.createdAt)} · ${escapeHtml(t('clips.chars', { n: clip.content.length }))}</span>
        <div class="clip-card-actions">
          ${urlMatch ? `<a href="${escapeHtml(urlMatch[0])}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">${escapeHtml(t('clips.openLink'))}</a>` : ''}
          <button type="button" class="icon-btn icon-btn-sm" data-action="qr-clip" title="${escapeHtml(t('clips.qrTitle'))}" aria-label="QR">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1"/>
              <rect x="14" y="3" width="7" height="7" rx="1"/>
              <rect x="3" y="14" width="7" height="7" rx="1"/>
              <path d="M14 14h3v3h-3zM18 18h3v3h-3z"/>
            </svg>
          </button>
          <button type="button" class="btn btn-tonal btn-sm btn-copy" data-action="copy-clip">
            <span class="copy-state copy-idle">${escapeHtml(t('clips.copyAll'))}</span>
            <span class="copy-state copy-done" aria-hidden="true">${escapeHtml(t('host.copiedCheck'))}</span>
          </button>
          ${effectiveHostView ? `
            <button type="button" class="icon-btn icon-btn-sm" data-action="delete-clip" title="${escapeHtml(t('clips.deleteTitle'))}" aria-label="Delete">
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          ` : ''}
        </div>
      </div>
      <pre class="clip-content-pre">${escapeHtml(clip.content)}</pre>
      ${isLongClip ? `<button type="button" class="clip-expand-btn" data-action="toggle-expand">${escapeHtml(t('clips.expand'))}</button>` : ''}
    `;

    li.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;

      if (action === 'copy-clip') {
        copyTextWithFeedback(clip.content, btn);
      } else if (action === 'qr-clip') {
        if (clip.content.length > MAX_QR_TEXT_LENGTH) {
          showToast(t('clips.qrTooLong'), true);
          return;
        }
        openQrModal(t('clips.qrModalTitle'), clip.content, btn, t('clips.qrModalSub'));
      } else if (action === 'toggle-expand') {
        const pre = li.querySelector('.clip-content-pre');
        const expanded = pre.classList.toggle('is-expanded');
        btn.textContent = expanded ? t('clips.collapse') : t('clips.expand');
      } else if (action === 'delete-clip') {
        const ok = await deleteClipApi(clip.id);
        if (ok) {
          appState.clips = appState.clips.filter((c) => c.id !== clip.id);
          renderStats();
          renderClipList();
        }
      }
    });

    el.clipList.appendChild(li);
  });
}

export async function publishClip() {
  const content = el.clipTextarea.value.trim();
  if (!content) {
    showToast(t('clips.emptyInput'), true);
    return;
  }
  try {
    const data = await createClipApi(content);
    el.clipTextarea.value = '';
    el.clipCharCount.textContent = '0 / 50,000';
    if (data.clip && !appState.clips.some((c) => c.id === data.clip.id)) {
      appState.clips.unshift(data.clip);
      renderStats();
      renderClipList();
    }
    emitSparkBurst(el.btnSendClip, '#3b82f6');
    showToast(t('clips.published'));
  } catch (err) {
    showToast(err.message, true);
  }
}

export function bindClipEvents() {
  el.clipTextarea.addEventListener('input', () => {
    el.clipCharCount.textContent = `${el.clipTextarea.value.length.toLocaleString()} / 50,000`;
  });

  el.clipTextarea.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      publishClip();
    }
  });

  el.btnPasteToClip.addEventListener('click', async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        el.clipTextarea.value = txt;
        el.clipCharCount.textContent = `${txt.length.toLocaleString()} / 50,000`;
        el.clipTextarea.focus();
      } else {
        showToast(t('clips.sysEmpty'), true);
      }
    } catch (_) {
      showToast(t('clips.sysDenied'), true);
      el.clipTextarea.focus();
    }
  });

  el.btnSendClip.addEventListener('click', publishClip);

  bindHoldToConfirm(el.btnClearClips, {
    holdMs: 950,
    onShortTap: () => showToast(t('clips.holdClearTip')),
    onConfirm: async () => {
      const ok = await clearClipsApi();
      if (ok) {
        appState.clips = [];
        renderStats();
        renderClipList();
        showToast(t('clips.cleared'));
      }
    }
  });
}
