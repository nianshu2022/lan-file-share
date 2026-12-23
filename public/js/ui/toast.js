import { el } from '../state.js';
import { escapeHtml, copyTextRaw } from '../utils.js';

export function showToast(text, isError = false) {
  const pill = document.createElement('div');
  pill.className = `toast-pill${isError ? ' toast-error' : ''}`;
  pill.textContent = text;
  el.toastHost.appendChild(pill);
  setTimeout(() => {
    pill.classList.add('toast-leave');
    pill.addEventListener('animationend', () => pill.remove(), { once: true });
  }, 2400);
}

export function showUndoToast(text, durationMs, onUndo) {
  const existing = el.toastHost.querySelector('.toast-undo');
  if (existing) existing.remove();

  const pill = document.createElement('div');
  pill.className = 'toast-pill toast-undo';
  pill.innerHTML = `
    <span>${escapeHtml(text)}</span>
    <button type="button" class="toast-undo-btn">撤销</button>
    <div class="toast-countdown-bar"></div>
  `;
  el.toastHost.appendChild(pill);

  const bar = pill.querySelector('.toast-countdown-bar');
  const undoBtn = pill.querySelector('.toast-undo-btn');
  let cancelled = false;
  let paused = false;
  let elapsed = 0;
  let lastTs = performance.now();

  pill.addEventListener('pointerenter', () => {
    paused = true;
  });
  pill.addEventListener('pointerleave', () => {
    paused = false;
    lastTs = performance.now();
  });

  const closePill = () => {
    if (cancelled) return;
    cancelled = true;
    pill.classList.add('toast-leave');
    pill.addEventListener('animationend', () => pill.remove(), { once: true });
  };

  undoBtn.addEventListener('click', () => {
    if (cancelled) return;
    closePill();
    onUndo();
  });

  function tick(now) {
    if (cancelled) return;
    if (!paused) {
      elapsed += now - lastTs;
    }
    lastTs = now;
    const remain = Math.max(0, 1 - elapsed / durationMs);
    bar.style.transform = `scaleX(${remain.toFixed(4)})`;
    if (elapsed >= durationMs) {
      closePill();
    } else {
      requestAnimationFrame(tick);
    }
  }
  requestAnimationFrame(tick);
}

export async function copyTextWithFeedback(text, btnEl) {
  const copied = await copyTextRaw(text);
  if (copied && btnEl) {
    btnEl.classList.add('is-copied');
    clearTimeout(btnEl._copyTimer);
    btnEl._copyTimer = setTimeout(() => {
      btnEl.classList.remove('is-copied');
    }, 1600);
  } else if (!copied) {
    showToast('浏览器限制自动复制，请手动长按复制', true);
  }
}
