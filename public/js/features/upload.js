import { appState, el, getSenderNickname } from '../state.js';
import { formatBytes, escapeHtml } from '../utils.js';
import {
  initChunkUploadApi,
  queryChunkUploadStatusApi,
  cancelChunkUploadApi,
  mountLocalPathApi
} from '../api.js';
import { showToast } from '../ui/toast.js';
import { emitSparkBurst, updateDiskSloshLevel } from '../ui/effects.js';
import { switchTab, renderStats } from '../ui/tabs.js';
import { renderFileList } from './files.js';
import { openScreenshotAnnotator, readClipboardImageAndAnnotate } from './annotator.js';
import { t } from '../ui/i18n.js';

const uploadPendingQueue = [];
const liveJobs = new Set();
let activeUploads = 0;
const MAX_CONCURRENT_UPLOADS = 3;

const CHUNK_THRESHOLD_BYTES = 8 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 4 * 1024 * 1024;
const MAX_CHUNK_RETRIES = 4;
const STATUS_CIRC = 2 * Math.PI * 7; // r=7 => 43.98
const ISLAND_CIRC = 2 * Math.PI * 9; // r=9 => 56.55

let islandHideTimer = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------- BeUI Dynamic Island：顶部灵动传输岛同步 ----------------
function syncDynamicIsland(justFinished = false) {
  const island = el.dynamicIsland;
  if (!island) return;

  const jobs = Array.from(liveJobs).filter((j) => !j.cancelled);
  const totalJobs = jobs.length + uploadPendingQueue.filter((j) => !j.cancelled).length;

  if (totalJobs === 0) {
    if (justFinished) {
      clearTimeout(islandHideTimer);
      island.classList.add('is-visible', 'is-complete');
      el.islandRingFill.style.strokeDashoffset = '0';
      el.islandText.textContent = t('app.islandDone');
      islandHideTimer = setTimeout(() => {
        island.classList.remove('is-visible', 'is-complete');
      }, 1500);
    } else if (!island.classList.contains('is-complete')) {
      island.classList.remove('is-visible');
    }
    return;
  }

  clearTimeout(islandHideTimer);
  island.classList.remove('is-complete');
  island.classList.add('is-visible');

  let sumLoaded = 0;
  let sumTotal = 0;
  let sumSpeed = 0;
  jobs.forEach((j) => {
    sumLoaded += j.loadedBytes || 0;
    sumTotal += j.file.size || 0;
    sumSpeed += j.speedBps || 0;
  });
  uploadPendingQueue.forEach((j) => {
    if (!j.cancelled) sumTotal += j.file.size || 0;
  });

  const ratio = sumTotal > 0 ? Math.min(1, sumLoaded / sumTotal) : 0;
  const pct = Math.round(ratio * 100);
  el.islandRingFill.style.strokeDashoffset = (ISLAND_CIRC * (1 - ratio)).toFixed(2);
  el.islandText.textContent = t('app.islandProgress', {
    count: totalJobs,
    pct,
    speed: sumSpeed > 0 ? ` · ${formatBytes(sumSpeed)}/s` : ''
  });
}

// ---------------- DawnUI 05·20 Drop Zone：流速感应 SVG 虚线引擎 ----------------
const dropDashState = {
  offset: 0,
  speed: 8, // 静止微速
  targetSpeed: 8,
  active: false,
  raf: 0
};

function startDropDashAnimation(targetSpeed) {
  dropDashState.targetSpeed = targetSpeed;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !el.dropSvgRect) return;
  if (dropDashState.raf) return;

  let lastTs = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    dropDashState.speed += (dropDashState.targetSpeed - dropDashState.speed) * Math.min(1, dt * 6);
    dropDashState.offset = (dropDashState.offset - dropDashState.speed * dt) % 280;
    el.dropSvgRect.style.strokeDashoffset = dropDashState.offset.toFixed(2);

    if (dropDashState.targetSpeed === 0 && dropDashState.speed < 0.4) {
      dropDashState.raf = 0;
      return;
    }
    dropDashState.raf = requestAnimationFrame(tick);
  };
  dropDashState.raf = requestAnimationFrame(tick);
}

function pulseDropZoneSettled() {
  if (!el.dropZone) return;
  el.dropZone.classList.add('is-settled');
  el.dropZone.animate(
    [
      { transform: 'scale(1.018)' },
      { transform: 'scale(1)' }
    ],
    { duration: 360, easing: 'cubic-bezier(0.34, 1.52, 0.64, 1)' }
  );
  setTimeout(() => {
    el.dropZone.classList.remove('is-settled');
  }, 520);
}

export function enqueueFilesForUpload(fileItems) {
  if (!fileItems || fileItems.length === 0) return;
  if (appState.activeTab !== 'files') switchTab('files');
  el.uploadQueue.classList.remove('hidden');

  const maxDl = parseInt(el.selectMaxDl.value || '0', 10) || 0;
  const expireMin = parseInt(el.selectExpireMin.value || '0', 10) || 0;

  fileItems.forEach(({ file, relativePath }) => {
    const row = document.createElement('div');
    row.className = 'upload-item';
    const displayLabel = relativePath || file.name;

    // React Bits Status Mark：五态无缝路径变形 SVG 指示器
    row.innerHTML = `
      <div class="upload-item-top">
        <div class="upload-left-box">
          <svg class="status-mark-svg" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle class="sm-ring-idle" cx="10" cy="10" r="7" stroke-width="1.8" />
            <circle class="sm-ring-prog" cx="10" cy="10" r="7" stroke-width="2" stroke-linecap="round" stroke-dasharray="43.98" stroke-dashoffset="43.98" />
            <path class="sm-path-mark sm-path-check" d="M6.3 10.3L8.9 12.9L13.8 7.5" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
            <path class="sm-path-mark sm-path-cross" d="M7 7L13 13M13 7L7 13" stroke-width="2" stroke-linecap="round" />
          </svg>
          <span class="upload-name" title="${escapeHtml(displayLabel)}">${escapeHtml(displayLabel)}</span>
        </div>
        <div class="upload-right-box">
          <span class="upload-meta tabular">${escapeHtml(t('upload.queued', { size: formatBytes(file.size) }))}</span>
          <button type="button" class="upload-cancel-btn">${escapeHtml(t('upload.cancel'))}</button>
        </div>
      </div>
      <div class="progress-track"><div class="progress-bar"></div></div>
    `;
    el.uploadQueue.prepend(row);

    const job = {
      file,
      relativePath: relativePath || '',
      maxDl,
      expireMin,
      row,
      cancelled: false,
      xhr: null,
      sessionId: '',
      loadedBytes: 0,
      speedBps: 0
    };

    row.querySelector('.upload-cancel-btn').addEventListener('click', () => {
      job.cancelled = true;
      liveJobs.delete(job);
      if (job.xhr) job.xhr.abort();
      if (job.sessionId) cancelChunkUploadApi(job.sessionId);
      syncDynamicIsland(false);
      row.style.opacity = '0';
      setTimeout(() => {
        row.remove();
        if (el.uploadQueue.children.length === 0) el.uploadQueue.classList.add('hidden');
      }, 180);
    });

    uploadPendingQueue.push(job);
  });

  syncDynamicIsland(false);
  pumpUploadQueue();
}

function pumpUploadQueue() {
  while (activeUploads < MAX_CONCURRENT_UPLOADS && uploadPendingQueue.length > 0) {
    const job = uploadPendingQueue.shift();
    if (job.cancelled) continue;
    activeUploads++;
    liveJobs.add(job);
    const runner = job.file.size >= CHUNK_THRESHOLD_BYTES
      ? runChunkedResumableJob(job)
      : runSingleStreamJob(job);
    runner.finally(() => {
      activeUploads--;
      liveJobs.delete(job);
      pumpUploadQueue();
      syncDynamicIsland(activeUploads === 0 && uploadPendingQueue.length === 0);
    });
  }
}

function updateRowVisualProgress(job, loaded, total, speedBps, etaSec) {
  const { row } = job;
  const ratio = total > 0 ? Math.min(1, loaded / total) : 1;
  job.loadedBytes = loaded;
  job.speedBps = speedBps;

  row.querySelector('.progress-bar').style.transform = `scaleX(${ratio.toFixed(4)})`;
  const progCircle = row.querySelector('.sm-ring-prog');
  if (progCircle) {
    progCircle.style.strokeDashoffset = (STATUS_CIRC * (1 - ratio)).toFixed(2);
  }
  const pct = Math.round(ratio * 100);
  row.querySelector('.upload-meta').textContent =
    `${pct}% · ${formatBytes(speedBps)}/s${etaSec > 1 ? t('upload.eta', { sec: etaSec }) : ''}`;

  syncDynamicIsland(false);
}

function finalizeRowSuccess(job, uploadedDto) {
  const { file, row } = job;
  const metaEl = row.querySelector('.upload-meta');
  const barEl = row.querySelector('.progress-bar');
  row.querySelector('.upload-cancel-btn')?.remove();
  row.querySelector('.sm-ring-idle')?.remove();
  row.querySelector('.sm-ring-prog')?.remove();

  barEl.style.transform = 'scaleX(1)';
  row.classList.add('is-done');
  metaEl.textContent = t('upload.done', { size: formatBytes(file.size) });
  emitSparkBurst(row.querySelector('.status-mark-svg'), '#10b981');
  updateDiskSloshLevel(undefined, 0.75);

  if (uploadedDto && !appState.files.some((f) => f.id === uploadedDto.id)) {
    appState.files.unshift(uploadedDto);
    renderStats();
    renderFileList();
  }

  setTimeout(() => {
    row.style.opacity = '0';
    setTimeout(() => {
      row.remove();
      if (el.uploadQueue.children.length === 0) el.uploadQueue.classList.add('hidden');
    }, 220);
  }, 1600);
}

function finalizeRowError(job, message) {
  const { row } = job;
  const metaEl = row.querySelector('.upload-meta');
  const barEl = row.querySelector('.progress-bar');
  row.querySelector('.upload-cancel-btn')?.remove();
  row.querySelector('.sm-ring-idle')?.remove();
  row.querySelector('.sm-ring-prog')?.remove();
  row.classList.add('is-failed');
  metaEl.textContent = `✕ ${message}`;
  barEl.style.background = 'var(--danger)';
  showToast(message, true);
}

// ---------------- 大文件分片断点续传引擎 ----------------
function sendOneChunk(job, sessionId, offset, blob, onChunkProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    job.xhr = xhr;
    const url = `/api/upload/chunk?sessionId=${encodeURIComponent(sessionId)}&offset=${offset}`;
    xhr.open('PATCH', url, true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && !job.cancelled) {
        onChunkProgress(evt.loaded);
      }
    };

    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch (_) {}
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: true, data });
      } else {
        resolve({ ok: false, status: xhr.status, data });
      }
    };

    xhr.onerror = () => reject(new Error('网络波动中断'));
    xhr.onabort = () => resolve({ ok: false, aborted: true });
    xhr.send(blob);
  });
}

async function runChunkedResumableJob(job) {
  const { file, relativePath, maxDl, expireMin, row } = job;
  const metaEl = row.querySelector('.upload-meta');

  try {
    const initData = await initChunkUploadApi({
      name: file.name,
      relativePath,
      size: file.size,
      lastModified: file.lastModified || 0,
      maxDownloads: maxDl,
      expireMinutes: expireMin
    });

    if (job.cancelled) {
      cancelChunkUploadApi(initData.sessionId);
      return;
    }

    job.sessionId = initData.sessionId;
    let offset = initData.offset || 0;
    const initialOffset = offset;
    const startedAt = performance.now();

    if (initData.resumed && offset > 0) {
      metaEl.textContent = t('upload.resuming', { size: formatBytes(offset) });
    }

    let retries = 0;
    while (offset < file.size && !job.cancelled) {
      const end = Math.min(file.size, offset + CHUNK_SIZE_BYTES);
      const chunkBlob = file.slice(offset, end);

      try {
        const res = await sendOneChunk(job, job.sessionId, offset, chunkBlob, (inFlight) => {
          const currentLoaded = Math.min(file.size, offset + inFlight);
          const elapsedSec = Math.max(0.1, (performance.now() - startedAt) / 1000);
          const newlySent = Math.max(0, currentLoaded - initialOffset);
          const speedBps = newlySent / elapsedSec;
          const remainBytes = Math.max(0, file.size - currentLoaded);
          const etaSec = speedBps > 0 ? Math.ceil(remainBytes / speedBps) : 0;
          updateRowVisualProgress(job, currentLoaded, file.size, speedBps, etaSec);
        });

        if (job.cancelled || res.aborted) return;

        if (res.ok) {
          retries = 0;
          if (res.data.completed) {
            finalizeRowSuccess(job, res.data.file);
            return;
          }
          offset = typeof res.data.offset === 'number' ? res.data.offset : end;
        } else if (res.status === 409 && typeof res.data?.offset === 'number') {
          offset = res.data.offset;
        } else if (res.status === 413 || res.status === 507 || res.status === 403 || res.status === 401) {
          finalizeRowError(job, res.data?.error || t('upload.rejected'));
          return;
        } else {
          throw new Error(res.data?.error || t('upload.chunkErr'));
        }
      } catch (err) {
        if (job.cancelled) return;
        retries++;
        if (retries > MAX_CHUNK_RETRIES) {
          finalizeRowError(job, t('upload.retryExhausted', { msg: err.message }));
          return;
        }
        metaEl.textContent = t('upload.retrying', { curr: retries, max: MAX_CHUNK_RETRIES });
        await sleep(800 * retries);
        const status = await queryChunkUploadStatusApi(job.sessionId);
        if (status && typeof status.offset === 'number') {
          offset = status.offset;
        }
      }
    }
  } catch (err) {
    if (!job.cancelled) {
      finalizeRowError(job, err.message || t('upload.initErr'));
    }
  }
}

// ---------------- 小文件高速单流直传 ----------------
function runSingleStreamJob(job) {
  return new Promise((resolve) => {
    const { file, relativePath, maxDl, expireMin } = job;
    const xhr = new XMLHttpRequest();
    job.xhr = xhr;
    const startedAt = performance.now();

    xhr.open('POST', '/api/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-File-Size', String(file.size));
    const nick = getSenderNickname();
    if (nick) xhr.setRequestHeader('X-Sender-Name', encodeURIComponent(nick));
    if (relativePath) {
      xhr.setRequestHeader('X-Relative-Path', encodeURIComponent(relativePath));
    }
    if (maxDl > 0) xhr.setRequestHeader('X-Max-Downloads', String(maxDl));
    if (expireMin > 0) xhr.setRequestHeader('X-Expire-Minutes', String(expireMin));

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable || job.cancelled) return;
      const elapsedSec = Math.max(0.1, (performance.now() - startedAt) / 1000);
      const speedBps = evt.loaded / elapsedSec;
      const remainBytes = Math.max(0, evt.total - evt.loaded);
      const etaSec = speedBps > 0 ? Math.ceil(remainBytes / speedBps) : 0;
      updateRowVisualProgress(job, evt.loaded, evt.total, speedBps, etaSec);
    };

    xhr.onload = () => {
      if (job.cancelled) return resolve();
      if (xhr.status >= 200 && xhr.status < 300) {
        let dto = null;
        try {
          dto = JSON.parse(xhr.responseText).file;
        } catch (_) {}
        finalizeRowSuccess(job, dto);
      } else {
        let msg = t('upload.failed');
        try {
          msg = JSON.parse(xhr.responseText).error || msg;
        } catch (_) {}
        finalizeRowError(job, msg);
      }
      resolve();
    };

    xhr.onerror = () => {
      if (!job.cancelled) {
        finalizeRowError(job, t('upload.netDrop'));
      }
      resolve();
    };

    xhr.onabort = () => resolve();
    xhr.send(file);
  });
}

async function extractDataTransferFiles(dataTransfer) {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || []).map((file) => ({
      file,
      relativePath: file.webkitRelativePath || ''
    }));
  }

  const out = [];
  async function walkEntry(entry, prefix = '') {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : '' });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const children = [];
      while (true) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch || batch.length === 0) break;
        children.push(...batch);
      }
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      for (const child of children) {
        await walkEntry(child, nextPrefix);
      }
    }
  }

  for (const entry of entries) {
    await walkEntry(entry, '');
  }
  return out;
}

async function submitLocalMount() {
  const targetPath = el.mountPathInput.value.trim();
  if (!targetPath) {
    showToast(t('upload.mountEmpty'), true);
    el.mountPathInput.focus();
    return;
  }
  const maxDownloads = parseInt(el.selectMaxDl.value || '0', 10) || 0;
  const expireMinutes = parseInt(el.selectExpireMin.value || '0', 10) || 0;

  el.btnConfirmMount.disabled = true;
  try {
    const res = await mountLocalPathApi({
      path: targetPath,
      maxDownloads,
      expireMinutes
    });
    el.mountPathInput.value = '';
    if (Array.isArray(res.files)) {
      for (let i = res.files.length - 1; i >= 0; i--) {
        const f = res.files[i];
        if (!appState.files.some((item) => item.id === f.id)) {
          appState.files.unshift(f);
        }
      }
      renderStats();
      renderFileList();
    }
    emitSparkBurst(el.btnConfirmMount, '#10b981');
    showToast(t('upload.mountOk', {
      count: res.mountedCount,
      skipped: res.skippedCount > 0 ? t('upload.mountSkipped', { n: res.skippedCount }) : ''
    }));
  } catch (err) {
    showToast(err.message, true);
  } finally {
    el.btnConfirmMount.disabled = false;
  }
}

export function enqueueSingleFile(file) {
  if (file) {
    enqueueFilesForUpload([{ file, relativePath: '' }]);
  }
}

export function bindUploadEvents() {
  el.dynamicIsland?.addEventListener('click', () => {
    if (appState.activeTab !== 'files') switchTab('files');
    el.uploadDropCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Hovering drop zone gently wakes up dashed perimeter motion; dragenter boosts speed 5x
  el.dropZone.addEventListener('pointerenter', () => startDropDashAnimation(18));
  el.dropZone.addEventListener('pointerleave', () => {
    if (!el.dropZone.classList.contains('is-dragover')) startDropDashAnimation(0);
  });

  el.btnPickFiles.addEventListener('click', (e) => {
    e.stopPropagation();
    el.fileInput.click();
  });
  el.btnPickFolder.addEventListener('click', (e) => {
    e.stopPropagation();
    el.folderInput.click();
  });
  el.dropZone.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    el.fileInput.click();
  });
  el.dropZone.addEventListener('keydown', (e) => {
    if (e.target !== el.dropZone) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.fileInput.click();
    }
  });

  el.btnPasteAnnotate?.addEventListener('click', () => {
    readClipboardImageAndAnnotate(enqueueSingleFile);
  });

  el.btnToggleMountBar.addEventListener('click', () => {
    const open = el.mountLocalCollapse.classList.toggle('is-open');
    el.btnToggleMountBar.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(() => el.mountPathInput.focus(), 80);
  });

  el.btnConfirmMount.addEventListener('click', submitLocalMount);
  el.mountPathInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitLocalMount();
    }
  });

  el.fileInput.addEventListener('change', () => {
    const items = Array.from(el.fileInput.files || []).map((file) => ({ file, relativePath: '' }));
    enqueueFilesForUpload(items);
    el.fileInput.value = '';
  });

  el.folderInput.addEventListener('change', () => {
    const items = Array.from(el.folderInput.files || []).map((file) => ({
      file,
      relativePath: file.webkitRelativePath || ''
    }));
    enqueueFilesForUpload(items);
    el.folderInput.value = '';
  });

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (el.uploadDropCard.classList.contains('hidden')) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    el.globalDragVeil.classList.remove('hidden');
    el.dropZone.classList.add('is-dragover');
    startDropDashAnimation(75); // DawnUI 05·20 velocity boost
  });

  window.addEventListener('dragover', (e) => {
    if (el.uploadDropCard.classList.contains('hidden')) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });

  window.addEventListener('dragleave', (e) => {
    if (dragDepth > 0) dragDepth--;
    if (dragDepth === 0 || e.relatedTarget === null) {
      dragDepth = 0;
      el.globalDragVeil.classList.add('hidden');
      el.dropZone.classList.remove('is-dragover');
      startDropDashAnimation(0);
    }
  });

  window.addEventListener('drop', async (e) => {
    dragDepth = 0;
    el.globalDragVeil.classList.add('hidden');
    el.dropZone.classList.remove('is-dragover');
    startDropDashAnimation(0);
    if (el.uploadDropCard.classList.contains('hidden')) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    pulseDropZoneSettled();
    const extracted = await extractDataTransferFiles(e.dataTransfer);
    enqueueFilesForUpload(extracted);
  });

  // Ctrl + V：若是单张剪贴板图片/截图，自动弹出 PicRope 圈点打码画板；若是普通多文件则直接入队上传
  document.addEventListener('paste', (e) => {
    if (el.uploadDropCard.classList.contains('hidden')) return;
    if (!el.annotatorBackdrop.classList.contains('hidden')) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

    const files = Array.from(e.clipboardData?.files || []);
    if (files.length === 0) return;

    if (files.length === 1 && /^image\/(png|jpeg|webp|bmp)$/i.test(files[0].type)) {
      e.preventDefault();
      openScreenshotAnnotator(files[0], enqueueSingleFile);
      return;
    }

    enqueueFilesForUpload(files.map((file) => ({ file, relativePath: '' })));
  });
}
