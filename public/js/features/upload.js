import { appState, el } from '../state.js';
import { formatBytes, escapeHtml } from '../utils.js';
import { showToast } from '../ui/toast.js';
import { switchTab, renderStats } from '../ui/tabs.js';
import { renderFileList } from './files.js';

const uploadPendingQueue = [];
let activeUploads = 0;
const MAX_CONCURRENT_UPLOADS = 3;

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

    const job = { file, relativePath: relativePath || '', maxDl, expireMin, row, cancelled: false, xhr: null };
    row.querySelector('.upload-cancel-btn').addEventListener('click', () => {
      job.cancelled = true;
      if (job.xhr) job.xhr.abort();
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
    runUploadJob(job).finally(() => {
      activeUploads--;
      pumpUploadQueue();
    });
  }
}

function runUploadJob(job) {
  return new Promise((resolve) => {
    const { file, relativePath, maxDl, expireMin, row } = job;
    const metaEl = row.querySelector('.upload-meta');
    const barEl = row.querySelector('.progress-bar');
    const cancelBtn = row.querySelector('.upload-cancel-btn');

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
      cancelBtn?.remove();
      if (xhr.status >= 200 && xhr.status < 300) {
        barEl.style.transform = 'scaleX(1)';
        row.classList.add('is-done');
        metaEl.textContent = `✓ 已完成 (${formatBytes(file.size)})`;

        try {
          const resp = JSON.parse(xhr.responseText);
          if (resp.file && !appState.files.some((f) => f.id === resp.file.id)) {
            appState.files.unshift(resp.file);
            renderStats();
            renderFileList();
          }
        } catch (_) {}

        setTimeout(() => {
          row.style.opacity = '0';
          setTimeout(() => {
            row.remove();
            if (el.uploadQueue.children.length === 0) el.uploadQueue.classList.add('hidden');
          }, 220);
        }, 1600);
      } else {
        let msg = '上传失败';
        try {
          msg = JSON.parse(xhr.responseText).error || msg;
        } catch (_) {}
        metaEl.textContent = `✕ ${msg}`;
        barEl.style.background = 'var(--danger)';
        showToast(msg, true);
      }
      resolve();
    };

    xhr.onerror = () => {
      if (!job.cancelled) {
        metaEl.textContent = '✕ 网络中断';
        barEl.style.background = 'var(--danger)';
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
