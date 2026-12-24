import { el } from '../state.js';
import { updateDiskSloshLevel } from './effects.js';

export function initTheme() {
  const saved = localStorage.getItem('lfs_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
}

export function toggleThemeWithTransition(triggerEl) {
  const curr = document.documentElement.getAttribute('data-theme') || 'light';
  const next = curr === 'dark' ? 'light' : 'dark';

  const apply = () => {
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('lfs_theme', next);
    updateDiskSloshLevel(undefined, 0.35);
  };

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced || !triggerEl) {
    apply();
    return;
  }

  const rect = triggerEl.getBoundingClientRect();
  const cx = Math.round(rect.left + rect.width / 2);
  const cy = Math.round(rect.top + rect.height / 2);
  const maxRadius = Math.hypot(
    Math.max(cx, window.innerWidth - cx),
    Math.max(cy, window.innerHeight - cy)
  );

  const transition = document.startViewTransition(apply);
  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${cx}px ${cy}px)`,
            `circle(${Math.ceil(maxRadius)}px at ${cx}px ${cy}px)`
          ]
        },
        {
          duration: 420,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          pseudoElement: '::view-transition-new(root)'
        }
      );
    })
    .catch(() => {});
}

export function bindThemeEvents() {
  el.btnThemeToggle.addEventListener('click', () => {
    toggleThemeWithTransition(el.btnThemeToggle);
  });
}
