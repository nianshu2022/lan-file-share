import { appState, el } from '../state.js';
import { formatBytes, escapeHtml } from '../utils.js';
import {
  initChunkUploadApi,
  queryChunkUploadStatusApi,
  cancelChunkUploadApi,
  mountLocalPathApi
} from '../api.js';
import { showToast } from '../ui/toast.js';
import { switchTab, renderStats } from '../ui/tabs.js';
import { renderFileList } from './files.js';

const uploadPendingQueue = [];
let activeUploads = 0;
const MAX_CONCURRENT_UPLOADS = 3;

// Files >= 8 MB automatically use 4 MB resumable chunked upload with auto-retry
const CHUNK_THRESHOLD_BYTES = 8 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 4 * 1024 * 1024;
const MAX_CHUNK_RETRIES = 4;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    row.innerHTML = `
      <div class="upload-item-top">
        <span class="upload-name" title="${escapeHtml(displayLabel)}">${escapeHtml(displayLabel)}</span>
        <div class="upload-right-box">
          <span class="upload-meta tabular">排队中 · ${formatBytes(file.size)}</span>
          <button type="button" class="upload-cancel-btn">取消</button>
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
      sessionId: ''
    };

    row.querySelector('.upload-cancel-btn').addEventListener('click', () => {
      job.cancelled = true;
      if (job.xhr) job.xhr.abort();
      if (job.sessionId) cancelChunkUploadApi(job.sessionId);
      row.style.opacity = '0';
      setTimeout(() => {
        row.remove();
        if (el.uploadQueue.children.length === 0) el.uploadQueue.classList.add('hidden');
      }, 180);
    });

    uploadPendingQueue.push(job);
  });

  pumpUploadQueue();
}

function pumpUploadQueue() {
  while (activeUploads < MAX_CONCURRENT_UPLOADS && uploadPendingQueue.length > 0) {
    const job = uploadPendingQueue.shift();
    if (job.cancelled) continue;
    activeUploads++;
    const runner = job.file.size >= CHUNK_THRESHOLD_BYTES
      ? runChunkedResumableJob(job)
      : runSingleStreamJob(job);
    runner.finally(() => {
      activeUploads--;
      pumpUploadQueue();
    });
  }
}

function finalizeRowSuccess(job, uploadedDto) {
  const { file, row } = job;
  const metaEl = row.querySelector('.upload-meta');
  const barEl = row.querySelector('.progress-bar');
  row.querySelector('.upload-cancel-btn')?.remove();

  barEl.style.transform = 'scaleX(1)';
  row.classList.add('is-done');
  metaEl.textContent = `✓ 已完成 (${formatBytes(file.size)})`;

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
  const barEl = row.querySelector('.progress-bar');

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
      metaEl.textContent = `断点续传自 ${formatBytes(offset)}…`;
    }

    let retries = 0;
    while (offset < file.size && !job.cancelled) {
      const end = Math.min(file.size, offset + CHUNK_SIZE_BYTES);
      const chunkBlob = file.slice(offset, end);

      try {
        const res = await sendOneChunk(job, job.sessionId, offset, chunkBlob, (inFlight) => {
          const currentLoaded = Math.min(file.size, offset + inFlight);
          const ratio = currentLoaded / file.size;
          barEl.style.transform = `scaleX(${ratio.toFixed(4)})`;

          const elapsedSec = Math.max(0.1, (performance.now() - startedAt) / 1000);
          const newlySent = Math.max(0, currentLoaded - initialOffset);
          const speedBps = newlySent / elapsedSec;
          const remainBytes = Math.max(0, file.size - currentLoaded);
          const etaSec = speedBps > 0 ? Math.ceil(remainBytes / speedBps) : 0;
          const pct = Math.round(ratio * 100);
          metaEl.textContent = `${pct}% · ${formatBytes(speedBps)}/s${etaSec > 1 ? ` · 剩 ${etaSec}s` : ''}`;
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
          // Server reported authoritative disk offset, realign automatically
          offset = res.data.offset;
        } else if (res.status === 413 || res.status === 507 || res.status === 403 || res.status === 401) {
          finalizeRowError(job, res.data?.error || '上传被拒绝');
          return;
        } else {
          throw new Error(res.data?.error || '分片上传异常');
        }
      } catch (err) {
        if (job.cancelled) return;
        retries++;
        if (retries > MAX_CHUNK_RETRIES) {
          finalizeRowError(job, `${err.message}（再次拖入同文件可断点续传）`);
          return;
        }
        metaEl.textContent = `网络抖动，正在自动断点重连 (${retries}/${MAX_CHUNK_RETRIES})…`;
        await sleep(800 * retries);
        const status = await queryChunkUploadStatusApi(job.sessionId);
        if (status && typeof status.offset === 'number') {
          offset = status.offset;
        }
      }
    }
  } catch (err) {
    if (!job.cancelled) {
      finalizeRowError(job, err.message || '初始化上传失败');
    }
  }
}

// ---------------- 小文件高速单流直传 ----------------
function runSingleStreamJob(job) {
  return new Promise((resolve) => {
    const { file, relativePath, maxDl, expireMin, row } = job;
    const metaEl = row.querySelector('.upload-meta');
    const barEl = row.querySelector('.progress-bar');

    const xhr = new XMLHttpRequest();
    job.xhr = xhr;
    const startedAt = performance.now();

    xhr.open('POST', '/api/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-File-Size', String(file.size));
    if (relativePath) {
      xhr.setRequestHeader('X-Relative-Path', encodeURIComponent(relativePath));
    }
    if (maxDl > 0) xhr.setRequestHeader('X-Max-Downloads', String(maxDl));
    if (expireMin > 0) xhr.setRequestHeader('X-Expire-Minutes', String(expireMin));

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable || job.cancelled) return;
      const ratio = file.size > 0 ? Math.min(1, evt.loaded / evt.total) : 1;
      barEl.style.transform = `scaleX(${ratio.toFixed(4)})`;

      const elapsedSec = Math.max(0.1, (performance.now() - startedAt) / 1000);
      const speedBps = evt.loaded / elapsedSec;
      const remainBytes = Math.max(0, evt.total - evt.loaded);
      const etaSec = speedBps > 0 ? Math.ceil(remainBytes / speedBps) : 0;
      const pct = Math.round(ratio * 100);
      metaEl.textContent = `${pct}% · ${formatBytes(speedBps)}/s${etaSec > 1 ? ` · 剩 ${etaSec}s` : ''}`;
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
        let msg = '上传失败';
        try {
          msg = JSON.parse(xhr.responseText).error || msg;
        } catch (_) {}
        finalizeRowError(job, msg);
      }
      resolve();
    };

    xhr.onerror = () => {
      if (!job.cancelled) {
        finalizeRowError(job, '网络中断');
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
    showToast('请先输入本机文件或文件夹完整路径', true);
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
    showToast(`已零拷贝挂载 ${res.mountedCount} 个文件${res.skippedCount > 0 ? `（跳过 ${res.skippedCount} 个已挂载）` : ''}`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    el.btnConfirmMount.disabled = false;
  }
}

export function bindUploadEvents() {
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
    }
  });

  window.addEventListener('drop', async (e) => {
    dragDepth = 0;
    el.globalDragVeil.classList.add('hidden');
    el.dropZone.classList.remove('is-dragover');
    if (el.uploadDropCard.classList.contains('hidden')) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    const extracted = await extractDataTransferFiles(e.dataTransfer);
    enqueueFilesForUpload(extracted);
  });

  document.addEventListener('paste', (e) => {
    if (el.uploadDropCard.classList.contains('hidden')) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length > 0) {
      enqueueFilesForUpload(files.map((file) => ({ file, relativePath: '' })));
    }
  });
}
