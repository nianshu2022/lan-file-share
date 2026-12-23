export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const statValues = new WeakMap();

export function rollNumber(domEl, targetVal) {
  if (!domEl) return;
  const prev = statValues.get(domEl);
  if (prev === targetVal) return;
  statValues.set(domEl, targetVal);

  if (prev === undefined || Math.abs(targetVal - prev) > 999) {
    domEl.textContent = targetVal.toLocaleString();
    return;
  }

  const startVal = prev;
  const diff = targetVal - startVal;
  const duration = 260;
  const startTs = performance.now();

  function step(now) {
    const t = Math.min(1, (now - startTs) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = Math.round(startVal + diff * eased);
    domEl.textContent = current.toLocaleString();
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      domEl.classList.add('bump');
      setTimeout(() => domEl.classList.remove('bump'), 220);
    }
  }
  requestAnimationFrame(step);
}

export async function copyTextRaw(text) {
  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch (_) {}

  if (!copied) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch (_) {}
    ta.remove();
  }
  return copied;
}
