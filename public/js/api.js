import { getSenderNickname } from './state.js';

function senderHeaders() {
  const nick = getSenderNickname();
  return nick ? { 'X-Sender-Name': encodeURIComponent(nick) } : {};
}

export async function fetchBootstrapInfo() {
  const res = await fetch('/api/info', { cache: 'no-store' });
  if (!res.ok) throw new Error('无法获取服务信息');
  return res.json();
}

export async function fetchQrSvg(text) {
  const res = await fetch(`/api/qr?text=${encodeURIComponent(text)}`);
  if (!res.ok) return null;
  return res.text();
}

export async function verifyPinApi(pin) {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin })
  });
  const data = await res.json();
  return { ok: res.ok && Boolean(data.ok), status: res.status, data };
}

export async function adminLoginApi(key) {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key })
  });
  const data = await res.json();
  return { ok: res.ok && Boolean(data.ok), status: res.status, data };
}

export async function adminLogoutApi() {
  const res = await fetch('/api/admin/logout', { method: 'POST' });
  return res.ok;
}

export async function initChunkUploadApi(meta) {
  const res = await fetch('/api/upload/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...senderHeaders() },
    body: JSON.stringify(meta)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '初始化分片上传失败');
  return data;
}

export async function queryChunkUploadStatusApi(sessionId) {
  const res = await fetch(`/api/upload/chunk?sessionId=${encodeURIComponent(sessionId)}`, {
    cache: 'no-store'
  });
  if (!res.ok) return null;
  return res.json();
}

export function cancelChunkUploadApi(sessionId) {
  return fetch(`/api/upload/chunk?sessionId=${encodeURIComponent(sessionId)}`, {
    method: 'DELETE'
  }).catch(() => {});
}

export async function mountLocalPathApi(payload) {
  const res = await fetch('/api/host/mount', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '挂载本地路径失败');
  return data;
}

export async function patchFileMetaApi(fileId, payload) {
  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

export async function trashFilesApi(ids) {
  const res = await fetch('/api/files/trash', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '移除失败');
  return data;
}

export async function restoreFilesApi(trashToken) {
  const res = await fetch('/api/files/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashToken })
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

export async function createClipApi(content) {
  const res = await fetch('/api/clips', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...senderHeaders() },
    body: JSON.stringify({ content })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '发送失败');
  return data;
}

export async function deleteClipApi(clipId) {
  const res = await fetch(`/api/clips/${encodeURIComponent(clipId)}`, { method: 'DELETE' });
  return res.ok;
}

export async function clearClipsApi() {
  const res = await fetch('/api/host/clear-clips', { method: 'POST' });
  return res.ok;
}

export async function updateHostSettingsApi(patch) {
  const res = await fetch('/api/host/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '保存设置失败');
  return data;
}

export function openHostFolderApi() {
  return fetch('/api/host/open-folder', { method: 'POST' });
}
