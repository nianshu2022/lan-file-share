import { appState, el, getBaseOriginForShare } from '../state.js';
import { formatBytes, escapeHtml, copyTextRaw } from '../utils.js';
import { toggleThemeWithTransition } from './theme.js';
import { showToast } from './toast.js';
import { switchTab } from './tabs.js';
import { openQrModal, openPreviewModal, closeModalWithMotion } from './modals.js';
import { setViewMode } from '../features/files.js';
import { readClipboardImageAndAnnotate } from '../features/annotator.js';
import { openHostFolderApi } from '../api.js';

// BeUI Command Palette：Ctrl + K 全局瞬时命令与跨区秒搜面板（带流式跟随高亮滑块）
let currentEntries = [];
let activeIdx = 0;
let onSendAnnotatedFile = null;

function buildCommandEntries(keyword) {
  const kw = keyword.trim().toLowerCase();
  const entries = [];

  // 1. 匹配共享文件
  appState.files.forEach((file) => {
    const hay = `${file.name} ${file.relativePath || ''} ${file.note || ''}`.toLowerCase();
    if (!kw || hay.includes(kw)) {
      entries.push({
        group: '共享文件',
        badge: (file.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase(),
        title: file.relativePath || file.name,
        hint: `${formatBytes(file.size)} · ${file.previewable ? '回车预览' : '回车下载'}`,
        run: () => {
          if (file.previewable) {
            openPreviewModal(file, null);
          } else {
            window.location.href = `/d/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`;
          }
        }
      });
    }
  });

  // 2. 匹配剪贴板记录
  appState.clips.forEach((clip) => {
    const oneLine = clip.content.replace(/\s+/g, ' ').trim();
    if (!kw || oneLine.toLowerCase().includes(kw)) {
      entries.push({
        group: '共享剪贴板',
        badge: '文本',
        title: oneLine.slice(0, 68),
        hint: '回车一键复制',
        run: async () => {
          const ok = await copyTextRaw(clip.content);
          showToast(ok ? '已复制该条剪贴板文本' : '请切换到剪贴板手动复制', !ok);
        }
      });
    }
  });

  // 3. 快捷操作指令
  const effectiveHostView = appState.isHost && !appState.previewGuestMode;
  const actions = [
    {
      title: '切换深色 / 浅色外观主题',
      keywords: 'theme dark light 深色 浅色 夜间 主题',
      badge: '外观',
      hint: '即时切换',
      run: () => toggleThemeWithTransition(el.btnThemeToggle)
    },
    {
      title: '打开共享主页手机扫码二维码',
      keywords: 'qr qrcode 二维码 扫码 连接 地址',
      badge: '连接',
      hint: getBaseOriginForShare(),
      run: () => openQrModal('手机扫码访问共享主页', getBaseOriginForShare(), null)
    },
    {
      title: '粘贴剪贴板截图并打开圈点/马赛克标注画板',
      keywords: 'screenshot annotate mosaic 截图 涂鸦 标注 打码 画板 picrope',
      badge: '画板',
      hint: 'Ctrl + V',
      show: effectiveHostView || appState.settings.allowGuestUpload,
      run: () => readClipboardImageAndAnnotate(onSendAnnotatedFile)
    },
    {
      title: '选择本地文件上传共享',
      keywords: 'upload file 上传 发送 选择文件',
      badge: '上传',
      hint: '打开选择器',
      show: effectiveHostView || appState.settings.allowGuestUpload,
      run: () => el.fileInput.click()
    },
    {
      title: '切换到「文件夹 3D 目录树」视图',
      keywords: 'folder tree view 文件夹 目录树 层级',
      badge: '视图',
      hint: '目录树',
      run: () => {
        switchTab('files');
        setViewMode('tree');
      }
    },
    {
      title: '切换到「网格卡片」视图',
      keywords: 'grid card view 网格 缩略图 卡片',
      badge: '视图',
      hint: '网格',
      run: () => {
        switchTab('files');
        setViewMode('grid');
      }
    },
    {
      title: '切换到「平铺列表」视图',
      keywords: 'list view 列表 平铺',
      badge: '视图',
      hint: '列表',
      run: () => {
        switchTab('files');
        setViewMode('list');
      }
    },
    {
      title: '切换到「共享文本剪贴板」分区',
      keywords: 'clipboard text 剪贴板 文本 链接 代码',
      badge: '分区',
      hint: `${appState.clips.length} 条记录`,
      run: () => {
        switchTab('clips');
        setTimeout(() => el.clipTextarea?.focus(), 80);
      }
    },
    {
      title: '全部共享文件一键打包下载 (.zip)',
      keywords: 'zip download all 打包 全部下载 压缩包',
      badge: '下载',
      hint: `共 ${appState.files.length} 个文件`,
      show: appState.files.length > 0,
      run: () => {
        window.location.href = '/api/zip';
      }
    },
    {
      title: '在系统文件管理器中打开本地保存目录',
      keywords: 'explorer folder open 打开本地保存目录 资源管理器',
      badge: '本机',
      hint: 'uploads/',
      show: appState.isHost,
      run: () => openHostFolderApi()
    }
  ];

  actions.forEach((act) => {
    if (act.show === false) return;
    const hay = `${act.title} ${act.keywords}`.toLowerCase();
    if (!kw || hay.includes(kw)) {
      entries.push({
        group: '快捷指令',
        badge: act.badge,
        title: act.title,
        hint: act.hint,
        run: act.run
      });
    }
  });

  // Limit to 24 crisp items so keyboard navigation stays lightning fast
  return entries.slice(0, 24);
}

function syncCmdActiveHighlight() {
  const nodes = el.cmdList.querySelectorAll('.cmd-item');
  if (nodes.length === 0 || activeIdx < 0 || activeIdx >= nodes.length) {
    el.cmdActiveBg.classList.add('hidden');
    return;
  }

  nodes.forEach((n, i) => n.classList.toggle('is-active', i === activeIdx));
  const target = nodes[activeIdx];
  el.cmdActiveBg.classList.remove('hidden');
  el.cmdActiveBg.style.height = `${target.offsetHeight}px`;
  el.cmdActiveBg.style.transform = `translateY(${target.offsetTop + 8}px)`;
  target.scrollIntoView({ block: 'nearest' });
}

function renderCommandResults() {
  currentEntries = buildCommandEntries(el.cmdInput.value);
  activeIdx = 0;
  el.cmdList.innerHTML = '';

  if (currentEntries.length === 0) {
    el.cmdActiveBg.classList.add('hidden');
    el.cmdEmpty.classList.remove('hidden');
    return;
  }

  el.cmdEmpty.classList.add('hidden');
  let lastGroup = '';

  currentEntries.forEach((item, idx) => {
    if (item.group !== lastGroup) {
      lastGroup = item.group;
      const gLi = document.createElement('li');
      gLi.className = 'cmd-group-label';
      gLi.textContent = lastGroup;
      el.cmdList.appendChild(gLi);
    }

    const li = document.createElement('li');
    li.className = `cmd-item${idx === 0 ? ' is-active' : ''}`;
    li.setAttribute('role', 'option');
    li.dataset.idx = String(idx);
    li.innerHTML = `
      <div class="cmd-item-left">
        <span class="cmd-item-badge">${escapeHtml(item.badge)}</span>
        <span class="cmd-item-title">${escapeHtml(item.title)}</span>
      </div>
      <span class="cmd-item-hint tabular">${escapeHtml(item.hint)}</span>
    `;

    li.addEventListener('pointerenter', () => {
      if (activeIdx !== idx) {
        activeIdx = idx;
        syncCmdActiveHighlight();
      }
    });

    li.addEventListener('click', () => {
      executeActiveEntry(idx);
    });

    el.cmdList.appendChild(li);
  });

  requestAnimationFrame(syncCmdActiveHighlight);
}

function executeActiveEntry(idx = activeIdx) {
  const entry = currentEntries[idx];
  if (!entry) return;
  closeCommandPalette();
  setTimeout(() => entry.run(), 40);
}

export function openCommandPalette() {
  if (!appState.authorized && !appState.isHost) return;
  el.cmdInput.value = '';
  el.cmdModalBackdrop.classList.remove('hidden', 'is-closing');
  el.appStage.classList.add('is-receded');
  renderCommandResults();
  setTimeout(() => el.cmdInput.focus(), 30);
}

export function closeCommandPalette() {
  closeModalWithMotion(el.cmdModalBackdrop);
}

export function bindCommandPaletteEvents({ onSendFile }) {
  onSendAnnotatedFile = onSendFile;

  el.btnOpenCmdPalette?.addEventListener('click', openCommandPalette);
  el.searchKbdHint?.addEventListener('click', (e) => {
    e.stopPropagation();
    openCommandPalette();
  });

  el.cmdModalBackdrop.addEventListener('click', (e) => {
    if (e.target === el.cmdModalBackdrop) closeCommandPalette();
  });

  el.cmdInput.addEventListener('input', renderCommandResults);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (el.cmdModalBackdrop.classList.contains('hidden')) {
        openCommandPalette();
      } else {
        closeCommandPalette();
      }
      return;
    }

    if (el.cmdModalBackdrop.classList.contains('hidden')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeCommandPalette();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentEntries.length > 0) {
        activeIdx = (activeIdx + 1) % currentEntries.length;
        syncCmdActiveHighlight();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentEntries.length > 0) {
        activeIdx = (activeIdx - 1 + currentEntries.length) % currentEntries.length;
        syncCmdActiveHighlight();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeActiveEntry();
    }
  });
}
