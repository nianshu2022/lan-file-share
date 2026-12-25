import { el } from '../state.js';
import { escapeHtml, copyTextRaw } from '../utils.js';
import { emitSparkBurst } from './effects.js';
import { t } from './i18n.js';

// DawnUI 02·08 Toast Stack + BeUI Animated Toast Stack + React Bits Swipe Toast
const activeToasts = []; // newest at index 0
let stackExpanded = false;
let collapseTimer = null;

function layoutToastStack() {
  let cumulativeY = 0;
  activeToasts.forEach((entry, idx) => {
    const { node } = entry;
    if (entry.dragging) return;

    if (stackExpanded) {
      node.style.zIndex = String(50 - idx);
      node.style.opacity = idx > 4 ? '0' : '1';
      node.style.transform = `translate3d(0, ${cumulativeY}px, 0) scale(1)`;
      cumulativeY += (node.offsetHeight || 44) + 8;
    } else {
      const layer = Math.min(idx, 3);
      const y = layer * 9;
      const scale = 1 - layer * 0.055;
      const opacity = idx > 2 ? 0 : 1 - layer * 0.22;
      node.style.zIndex = String(50 - idx);
      node.style.opacity = String(opacity);
      node.style.transform = `translate3d(0, ${y}px, 0) scale(${scale.toFixed(3)})`;
    }
  });
}

function bindHostHoverExpand() {
  if (el.toastHost._stackBound) return;
  el.toastHost._stackBound = true;

  el.toastHost.addEventListener('pointerenter', () => {
    clearTimeout(collapseTimer);
    stackExpanded = true;
    activeToasts.forEach((t) => {
      t.paused = true;
    });
    layoutToastStack();
  });

  el.toastHost.addEventListener('pointerleave', () => {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => {
      stackExpanded = false;
      const now = performance.now();
      activeToasts.forEach((t) => {
        t.paused = false;
        t.lastTs = now;
      });
      layoutToastStack();
    }, 120);
  });
}

function dismissToastEntry(entry, directionY = -28, directionX = 0) {
  if (entry.closed) return;
  entry.closed = true;
  const idx = activeToasts.indexOf(entry);
  if (idx !== -1) activeToasts.splice(idx, 1);

  entry.node.style.pointerEvents = 'none';
  entry.node.style.transition = 'transform 200ms cubic-bezier(0.4, 0, 1, 1), opacity 180ms ease-in';
  entry.node.style.opacity = '0';
  entry.node.style.transform = `translate3d(${directionX}px, ${directionY}px, 0) scale(0.92)`;
  setTimeout(() => entry.node.remove(), 210);
  layoutToastStack();
}

function attachSwipeDismiss(entry) {
  const { node } = entry;
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let dy = 0;

  node.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    entry.dragging = true;
    entry.paused = true;
    startX = e.clientX;
    startY = e.clientY;
    dx = 0;
    dy = 0;
    node.classList.add('is-dragging');
    node.setPointerCapture?.(e.pointerId);
  });

  node.addEventListener('pointermove', (e) => {
    if (!entry.dragging) return;
    dx = e.clientX - startX;
    dy = e.clientY - startY;
    // 向下拖动带橡皮筋阻力，向上/左右自由跟手
    const dampedY = dy > 0 ? (dy * 24) / (24 + dy) : dy;
    node.style.transform = `translate3d(${dx.toFixed(1)}px, ${dampedY.toFixed(1)}px, 0)`;
    node.style.opacity = String(Math.max(0.25, 1 - (Math.abs(dx) + Math.max(0, -dy)) / 150));
  });

  const finishDrag = () => {
    if (!entry.dragging) return;
    entry.dragging = false;
    node.classList.remove('is-dragging');
    if (dy < -28 || Math.abs(dx) > 64) {
      dismissToastEntry(entry, dy < -28 ? -54 : 0, Math.abs(dx) > 64 ? Math.sign(dx) * 140 : 0);
    } else {
      entry.paused = stackExpanded;
      entry.lastTs = performance.now();
      layoutToastStack();
    }
  };

  node.addEventListener('pointerup', finishDrag);
  node.addEventListener('pointercancel', finishDrag);
}

function mountToastEntry(pill, durationMs) {
  bindHostHoverExpand();

  // 初始位于顶部上方准备弹性落入 (DawnUI Toast Stack)
  pill.style.opacity = '0';
  pill.style.transform = 'translate3d(0, -28px, 0) scale(1.03)';
  el.toastHost.appendChild(pill);
  void pill.offsetWidth;

  const entry = {
    node: pill,
    closed: false,
    dragging: false,
    paused: stackExpanded,
    elapsed: 0,
    durationMs,
    lastTs: performance.now()
  };

  activeToasts.unshift(entry);
  if (activeToasts.length > 5) {
    dismissToastEntry(activeToasts[activeToasts.length - 1]);
  }

  attachSwipeDismiss(entry);
  layoutToastStack();

  const bar = pill.querySelector('.toast-countdown-bar');
  function tick(now) {
    if (entry.closed) return;
    if (!entry.paused && !entry.dragging) {
      entry.elapsed += now - entry.lastTs;
    }
    entry.lastTs = now;
    if (bar) {
      const remain = Math.max(0, 1 - entry.elapsed / entry.durationMs);
      bar.style.transform = `scaleX(${remain.toFixed(4)})`;
    }
    if (entry.elapsed >= entry.durationMs) {
      dismissToastEntry(entry);
    } else {
      requestAnimationFrame(tick);
    }
  }
  requestAnimationFrame(tick);
  return entry;
}

export function showToast(text, isError = false) {
  const pill = document.createElement('div');
  pill.className = `toast-pill${isError ? ' toast-error' : ''}`;
  pill.innerHTML = `<span>${escapeHtml(text)}</span>`;
  mountToastEntry(pill, 2500);
}

export function showUndoToast(text, durationMs, onUndo) {
  // 若已有上一条撤销条，原位替换避免叠两层撤销
  const prevUndo = activeToasts.find((t) => t.isUndo);
  if (prevUndo) dismissToastEntry(prevUndo);

  const pill = document.createElement('div');
  pill.className = 'toast-pill toast-undo';
  pill.innerHTML = `
    <span>${escapeHtml(text)}</span>
    <button type="button" class="toast-undo-btn">${escapeHtml(t('toast.undo'))}</button>
    <div class="toast-countdown-bar"></div>
  `;

  const entry = mountToastEntry(pill, durationMs);
  entry.isUndo = true;

  pill.querySelector('.toast-undo-btn').addEventListener('click', () => {
    if (entry.closed) return;
    dismissToastEntry(entry);
    onUndo();
  });
}

export async function copyTextWithFeedback(text, btnEl) {
  const copied = await copyTextRaw(text);
  if (copied && btnEl) {
    btnEl.classList.add('is-copied');
    emitSparkBurst(btnEl, '#10b981');
    clearTimeout(btnEl._copyTimer);
    btnEl._copyTimer = setTimeout(() => {
      btnEl.classList.remove('is-copied');
    }, 1600);
  } else if (!copied) {
    showToast(t('toast.copyFail'), true);
  }
}
