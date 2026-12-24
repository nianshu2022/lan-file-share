import { appState, el } from '../state.js';
import { formatTime, escapeHtml } from '../utils.js';
import { createClipApi, deleteClipApi, clearClipsApi } from '../api.js';
import { showToast, copyTextWithFeedback } from '../ui/toast.js';
import { emitSparkBurst, bindHoldToConfirm } from '../ui/effects.js';
import { renderStats } from '../ui/tabs.js';
import { openQrModal } from '../ui/modals.js';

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
        <span>${escapeHtml(clip.sender || '本机分享')} · ${formatTime(clip.createdAt)} · ${clip.content.length} 字符</span>
        <div class="clip-card-actions">
          ${urlMatch ? `<a href="${escapeHtml(urlMatch[0])}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">打开链接</a>` : ''}
          <button type="button" class="icon-btn icon-btn-sm" data-action="qr-clip" title="手机扫码直接读取此段文本/链接" aria-label="生成文本二维码">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1"/>
              <rect x="14" y="3" width="7" height="7" rx="1"/>
              <rect x="3" y="14" width="7" height="7" rx="1"/>
              <path d="M14 14h3v3h-3zM18 18h3v3h-3z"/>
            </svg>
          </button>
          <button type="button" class="btn btn-tonal btn-sm btn-copy" data-action="copy-clip">
            <span class="copy-state copy-idle">复制全文</span>
            <span class="copy-state copy-done" aria-hidden="true">✓ 已复制</span>
          </button>
          ${effectiveHostView ? `
            <button type="button" class="icon-btn icon-btn-sm" data-action="delete-clip" title="删除此条文本" aria-label="删除">
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          ` : ''}
        </div>
      </div>
      <pre class="clip-content-pre">${escapeHtml(clip.content)}</pre>
      ${isLongClip ? '<button type="button" class="clip-expand-btn" data-action="toggle-expand">展开全文 ↓</button>' : ''}
    `;

    li.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;

      if (action === 'copy-clip') {
        copyTextWithFeedback(clip.content, btn);
      } else if (action === 'qr-clip') {
        if (clip.content.length > MAX_QR_TEXT_LENGTH) {
          showToast('该文本较长超出单个二维码容量，建议直接打开共享主页一键复制', true);
          return;
        }
        openQrModal('手机扫码获取文本 / 链接', clip.content, btn, '使用手机相机或微信扫一扫即可直接识别文字或打开链接');
      } else if (action === 'toggle-expand') {
        const pre = li.querySelector('.clip-content-pre');
        const expanded = pre.classList.toggle('is-expanded');
        btn.textContent = expanded ? '收起文本 ↑' : '展开全文 ↓';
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
    showToast('请先输入要共享的文本或链接', true);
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
    showToast('已发布到局域网剪贴板');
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
        showToast('系统剪贴板中没有文本', true);
      }
    } catch (_) {
      showToast('请点击输入框按 Ctrl + V 粘贴', true);
      el.clipTextarea.focus();
    }
  });

  el.btnSendClip.addEventListener('click', publishClip);

  bindHoldToConfirm(el.btnClearClips, {
    holdMs: 950,
    onShortTap: () => showToast('按住「长按清空」按钮约 1 秒以确认清空剪贴板'),
    onConfirm: async () => {
      const ok = await clearClipsApi();
      if (ok) {
        appState.clips = [];
        renderStats();
        renderClipList();
        showToast('已清空剪贴板记录');
      }
    }
  });
}
