import { el } from '../state.js';

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------- 1. React Bits Click Spark：单层 Canvas 物理微星火 ----------------
const sparks = [];
let sparkRaf = 0;

function ensureSparkCanvasSize() {
  const canvas = el.sparkCanvas;
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
}

export function emitSparkBurst(sourceEl, color = '#3b82f6') {
  if (!sourceEl || !el.sparkCanvas || prefersReducedMotion() || document.hidden) return;
  ensureSparkCanvasSize();
  const rect = sourceEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  const count = 10;
  for (let i = 0; i < count; i++) {
    const baseAngle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const speed = 95 + Math.random() * 90;
    sparks.push({
      x: cx,
      y: cy,
      vx: Math.cos(baseAngle) * speed,
      vy: Math.sin(baseAngle) * speed - 24,
      size: 2.2 + Math.random() * 1.8,
      age: 0,
      life: 0.34 + Math.random() * 0.22,
      drag: 5.5 + Math.random() * 2,
      color
    });
  }

  if (!sparkRaf) {
    let lastTs = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const canvas = el.sparkCanvas;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);

      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.age += dt;
        if (p.age >= p.life) {
          sparks.splice(i, 1);
          continue;
        }
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp + 140 * dt; // 轻微重力下坠
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const progress = p.age / p.life;
        const alpha = 1 - Math.pow(progress, 1.6);
        const radius = p.size * (1 - progress * 0.5);

        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.4, radius), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      if (sparks.length > 0) {
        sparkRaf = requestAnimationFrame(step);
      } else {
        sparkRaf = 0;
      }
    };
    sparkRaf = requestAnimationFrame(step);
  }
}

// ---------------- 2. Glisse / React Bits 指针跟随聚光灯委托 ----------------
export function bindSpotlightDelegation() {
  let pendingEvt = null;
  let rafId = 0;

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      pendingEvt = e;
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (!pendingEvt) return;
          const card = pendingEvt.target.closest?.('.spotlight-surface, .file-item, .clip-card');
          if (!card) return;
          if (!card.classList.contains('spotlight-surface')) {
            card.classList.add('spotlight-surface');
          }
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--spot-x', `${Math.round(pendingEvt.clientX - rect.left)}px`);
          card.style.setProperty('--spot-y', `${Math.round(pendingEvt.clientY - rect.top)}px`);
        });
      }
    },
    { passive: true }
  );
}

// ---------------- 3. React Bits Slosh Gauge：磁盘物理液体晃动水位槽 ----------------
const sloshState = {
  targetLevel: 0.28,
  currentLevel: 0.28,
  tilt: 0,
  tiltVel: 0,
  swell: 0,
  phase: 0,
  raf: 0
};

function drawSloshFrame() {
  const canvas = el.diskSloshCanvas;
  if (!canvas) return;
  const tile = el.statDiskTile;
  const rect = tile.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(dpr, dpr);

  // 水位限制在底部 14% ~ 62% 之间，既直观又不遮挡文字对比度
  const clampedRatio = Math.min(0.92, Math.max(0.12, sloshState.currentLevel));
  const baseY = h * (1 - (0.14 + clampedRatio * 0.44));
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  ctx.beginPath();
  ctx.moveTo(0, h);
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = t * w;
    const tiltOffset = (t - 0.5) * sloshState.tilt * 26;
    const wave1 = Math.sin(t * Math.PI * 2.4 + sloshState.phase) * (1.4 + sloshState.swell * 4.5);
    const wave2 = Math.cos(t * Math.PI * 4.2 - sloshState.phase * 1.35) * (0.7 + sloshState.swell * 2.2);
    const y = baseY + tiltOffset + wave1 + wave2;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, baseY - 8, 0, h);
  if (clampedRatio > 0.85) {
    grad.addColorStop(0, isDark ? 'rgba(245, 158, 11, 0.24)' : 'rgba(245, 158, 11, 0.17)');
    grad.addColorStop(1, isDark ? 'rgba(245, 158, 11, 0.06)' : 'rgba(245, 158, 11, 0.04)');
  } else {
    grad.addColorStop(0, isDark ? 'rgba(59, 130, 246, 0.24)' : 'rgba(37, 99, 235, 0.13)');
    grad.addColorStop(1, isDark ? 'rgba(59, 130, 246, 0.05)' : 'rgba(37, 99, 235, 0.03)');
  }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function startSloshLoop() {
  if (sloshState.raf) return;
  if (prefersReducedMotion()) {
    sloshState.currentLevel = sloshState.targetLevel;
    drawSloshFrame();
    return;
  }

  let lastTs = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;

    sloshState.currentLevel += (sloshState.targetLevel - sloshState.currentLevel) * Math.min(1, dt * 5);
    // 阻尼弹簧倾斜角
    const force = -28 * sloshState.tilt - 5.2 * sloshState.tiltVel;
    sloshState.tiltVel += force * dt;
    sloshState.tilt += sloshState.tiltVel * dt;
    sloshState.swell *= Math.exp(-2.6 * dt);
    sloshState.phase += dt * 3.8;

    drawSloshFrame();

    const settled =
      Math.abs(sloshState.targetLevel - sloshState.currentLevel) < 0.002 &&
      Math.abs(sloshState.tilt) < 0.003 &&
      Math.abs(sloshState.tiltVel) < 0.005 &&
      sloshState.swell < 0.015;

    if (settled) {
      sloshState.raf = 0;
    } else {
      sloshState.raf = requestAnimationFrame(tick);
    }
  };
  sloshState.raf = requestAnimationFrame(tick);
}

export function updateDiskSloshLevel(usedRatio, kickStrength = 0.6) {
  if (typeof usedRatio === 'number' && Number.isFinite(usedRatio)) {
    sloshState.targetLevel = Math.max(0.08, Math.min(0.95, usedRatio));
  }
  sloshState.tiltVel += (Math.random() > 0.5 ? 1 : -1) * kickStrength * 1.4;
  sloshState.swell = Math.min(1.2, sloshState.swell + kickStrength);
  startSloshLoop();
}

export function bindSloshTileEvents() {
  if (!el.statDiskTile) return;
  el.statDiskTile.addEventListener('pointerenter', () => {
    sloshState.tiltVel += 0.9;
    sloshState.swell = Math.min(1, sloshState.swell + 0.45);
    startSloshLoop();
  });
  window.addEventListener('resize', () => drawSloshFrame());
}

// ---------------- 4. Arc UI Hold to Confirm：长按蓄力防误删按钮 ----------------
export function bindHoldToConfirm(btnEl, { holdMs = 950, onConfirm, onShortTap }) {
  if (!btnEl) return;
  const fillEl = btnEl.querySelector('.hold-fill');
  if (!fillEl) return;

  let holding = false;
  let startTs = 0;
  let rafId = 0;

  const cancelHold = (wasShortTap = false) => {
    if (!holding) return;
    holding = false;
    cancelAnimationFrame(rafId);
    btnEl.classList.remove('is-holding');
    fillEl.style.transition = 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)';
    fillEl.style.transform = 'scaleX(0)';
    if (wasShortTap && typeof onShortTap === 'function') {
      onShortTap();
    }
  };

  const beginHold = () => {
    if (holding) return;
    holding = true;
    startTs = performance.now();
    btnEl.classList.add('is-holding');
    fillEl.style.transition = 'none';

    const step = (now) => {
      if (!holding) return;
      const elapsed = now - startTs;
      const p = Math.min(1, elapsed / holdMs);
      fillEl.style.transform = `scaleX(${p.toFixed(4)})`;
      if (p >= 1) {
        holding = false;
        btnEl.classList.remove('is-holding');
        fillEl.style.transition = 'transform 200ms ease-out';
        fillEl.style.transform = 'scaleX(0)';
        onConfirm();
      } else {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
  };

  btnEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    btnEl.setPointerCapture?.(e.pointerId);
    beginHold();
  });

  btnEl.addEventListener('pointerup', () => {
    if (!holding) return;
    const heldTime = performance.now() - startTs;
    cancelHold(heldTime < 260);
  });

  btnEl.addEventListener('pointercancel', () => cancelHold(false));
  btnEl.addEventListener('pointerleave', () => cancelHold(false));

  btnEl.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      e.preventDefault();
      beginHold();
    }
  });
  btnEl.addEventListener('keyup', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const heldTime = performance.now() - startTs;
      cancelHold(heldTime < 260);
    }
  });
}
