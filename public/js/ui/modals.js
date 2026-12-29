import { appState, el, getBaseOriginForShare, getVisibleSortedFiles } from '../state.js';
import { escapeHtml } from '../utils.js';
import { fetchQrSvg } from '../api.js';
import { copyTextWithFeedback } from './toast.js';
import { t } from './i18n.js';

let lastTriggerEl = null;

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
  lastTriggerEl = triggerEl || document.activeElement;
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
    } else {
      el.qrSvgBox.innerHTML = `<span style="font-size:13px;color:var(--danger)">${escapeHtml(t('modal.qrFail'))}</span>`;
    }
  } catch (_) {
    el.qrSvgBox.innerHTML = `<span style="font-size:13px;color:var(--danger)">${escapeHtml(t('modal.qrFail'))}</span>`;
  }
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
    if (!otherOpen && lastTriggerEl && typeof lastTriggerEl.focus === 'function' && lastTriggerEl.isConnected) {
      try {
        lastTriggerEl.focus({ preventScroll: true });
      } catch (_) {}
      lastTriggerEl = null;
    }
    if (onClosed) onClosed();
  }, 195);
}

function renderMarkdownSafe(rawText) {
  const codeBlocks = [];
  let text = String(rawText || '').replace(/\r\n/g, '\n');

  // Protect fenced code blocks before inline/block parsing
  text = text.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const token = `\u0000CODEBLOCK_${codeBlocks.length}\u0000`;
    const langTag = lang.trim() ? `<span class="md-code-lang">${escapeHtml(lang.trim())}</span>` : '';
    codeBlocks.push(`<pre class="md-pre">${langTag}<code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return token;
  });

  const formatInline = (line) => {
    let s = escapeHtml(line);
    // Inline code placeholders
    const inlineCodes = [];
    s = s.replace(/`([^`]+)`/g, (__, c) => {
      const tk = `\u0000INL_${inlineCodes.length}\u0000`;
      inlineCodes.push(`<code class="md-inline-code">${c}</code>`);
      return tk;
    });
    // Safe links (http, https, mailto only)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_, label, url) => (
      `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
    ));
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/\u0000INL_(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)] || '');
    return s;
  };

  const lines = text.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^\u0000CODEBLOCK_\d+\u0000$/.test(trimmed)) {
      const idx = Number(trimmed.replace(/\D/g, ''));
      out.push(codeBlocks[idx] || '');
      i++;
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const lvl = headingMatch[1].length;
      out.push(`<h${lvl}>${formatInline(headingMatch[2])}</h${lvl}>`);
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr />');
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quotes = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quotes.push(formatInline(lines[i].trim().replace(/^>\s?/, '')));
        i++;
      }
      out.push(`<blockquote>${quotes.join('<br />')}</blockquote>`);
      continue;
    }

    // GFM pipe table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(lines[i + 1].trim())
    ) {
      const splitRow = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => formatInline(c.trim()));
      const headers = splitRow(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^[-*+]\s+/, '');
        if (/^\[[ xX]\]\s+/.test(content)) {
          const checked = /^\[[xX]\]/.test(content);
          items.push(`<li class="md-task"><input type="checkbox" disabled ${checked ? 'checked' : ''} /> ${formatInline(content.slice(4))}</li>`);
        } else {
          items.push(`<li>${formatInline(content)}</li>`);
        }
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInline(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,6}\s|>|[-*+]\s|\d+\.\s|-{3,}|\*{3,}|\u0000CODEBLOCK_)/.test(lines[i].trim())
    ) {
      para.push(formatInline(lines[i].trim()));
      i++;
    }
    out.push(`<p>${para.join('<br />')}</p>`);
  }

  return out.join('\n');
}

function getPreviewableList() {
  return getVisibleSortedFiles().filter((f) => f.previewable);
}

export async function openPreviewModal(file, triggerEl) {
  lastTriggerEl = triggerEl || document.activeElement;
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
  el.previewBody.className = 'preview-body';

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (file.isImage) {
    el.previewBody.classList.add('is-image');
    const img = document.createElement('img');
    img.src = previewUrl;
    img.alt = file.name;
    img.className = 'preview-zoomable';
    img.title = t('modal.zoomHint');

    let scale = 1;
    const applyScale = () => {
      img.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(2)})`;
      img.classList.toggle('is-zoomed', scale > 1);
    };

    img.addEventListener('dblclick', () => {
      scale = scale > 1 ? 1 : 2;
      applyScale();
    });

    img.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey && scale === 1 && e.deltaY > 0) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.25 : -0.25;
      scale = Math.min(4, Math.max(1, scale + step));
      applyScale();
    }, { passive: false });

    el.previewBody.appendChild(img);
  } else if (['mp4', 'webm'].includes(ext)) {
    el.previewBody.classList.add('is-media');
    const video = document.createElement('video');
    video.src = previewUrl;
    video.controls = true;
    video.autoplay = true;
    el.previewBody.appendChild(video);
  } else if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) {
    el.previewBody.classList.add('is-audio');
    const audio = document.createElement('audio');
    audio.src = previewUrl;
    audio.controls = true;
    audio.autoplay = true;
    el.previewBody.appendChild(audio);
  } else if (ext === 'pdf') {
    el.previewBody.classList.add('is-pdf');
    const iframe = document.createElement('iframe');
    iframe.src = previewUrl;
    el.previewBody.appendChild(iframe);
  } else {
    const isMarkdown = ext === 'md' || ext === 'markdown';
    let showRenderedMd = isMarkdown;
    el.previewBody.classList.add(isMarkdown ? 'is-markdown' : 'is-code');

    const toolbar = document.createElement('div');
    toolbar.className = 'preview-code-toolbar';

    let toggleMdBtn = null;
    if (isMarkdown) {
      toggleMdBtn = document.createElement('button');
      toggleMdBtn.type = 'button';
      toggleMdBtn.className = 'btn btn-ghost btn-sm preview-md-toggle';
      toggleMdBtn.textContent = t('modal.mdSource');
      toggleMdBtn.disabled = true;
      toolbar.appendChild(toggleMdBtn);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-ghost btn-sm btn-copy preview-copy-btn';
    copyBtn.innerHTML = `<span class="copy-state copy-idle">${escapeHtml(t('modal.copyCode'))}</span><span class="copy-state copy-done" aria-hidden="true">${escapeHtml(t('host.copiedCheck'))}</span>`;
    copyBtn.disabled = true;
    toolbar.appendChild(copyBtn);
    el.previewBody.appendChild(toolbar);

    const contentHost = document.createElement('div');
    contentHost.className = 'preview-text-host';
    contentHost.innerHTML = `<div class="preview-loading-text">${escapeHtml(t('modal.readingText'))}</div>`;
    el.previewBody.appendChild(contentHost);

    try {
      const res = await fetch(previewUrl);
      const text = (await res.text()).slice(0, 120000);

      const paintTextView = () => {
        if (isMarkdown && showRenderedMd) {
          el.previewBody.classList.add('is-markdown');
          el.previewBody.classList.remove('is-code');
          contentHost.innerHTML = `<article class="md-prose">${renderMarkdownSafe(text)}</article>`;
          if (toggleMdBtn) toggleMdBtn.textContent = t('modal.mdSource');
        } else {
          el.previewBody.classList.add('is-code');
          el.previewBody.classList.remove('is-markdown');
          const lines = text.split(/\r?\n/);
          contentHost.innerHTML = `<table class="preview-code-table">${lines
            .map((line, i) => `<tr><td class="ln">${i + 1}</td><td>${escapeHtml(line) || ' '}</td></tr>`)
            .join('')}</table>`;
          if (toggleMdBtn) toggleMdBtn.textContent = t('modal.mdRendered');
        }
      };

      paintTextView();
      copyBtn.disabled = false;
      copyBtn.addEventListener('click', () => copyTextWithFeedback(text, copyBtn));
      if (toggleMdBtn) {
        toggleMdBtn.disabled = false;
        toggleMdBtn.addEventListener('click', () => {
          showRenderedMd = !showRenderedMd;
          paintTextView();
        });
      }
    } catch (_) {
      contentHost.innerHTML = `<div class="preview-loading-text">${escapeHtml(t('modal.readTextErr'))}</div>`;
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
