export const appState = {
  isHost: false,
  isRemoteAdmin: false,
  adminLoginEnabled: false,
  previewGuestMode: false,
  authorized: true,
  port: 8080,
  hostname: '',
  mdnsDomain: '',
  mdnsAlias: 'lan-share.local',
  mdnsActive: false,
  disk: null,
  selectedIp: '127.0.0.1',
  interfaces: [],
  devices: [],
  settings: {
    allowGuestUpload: false,
    pinEnabled: false,
    pinCode: '2580',
    adminEnabled: false,
    adminKeySource: ''
  },
  files: [],
  clips: [],
  activeTab: 'files', // 'files' | 'clips'
  activeCategory: 'all',
  filterKeyword: '',
  sortBy: 'newest',
  viewMode: localStorage.getItem('lfs_view_mode') || 'list', // 'list' | 'grid' | 'tree'
  currentFolder: '',
  selectedIds: new Set(),
  lastClickedId: null,
  previewCurrentId: null,
  sse: null
};

export const el = {
  sparkCanvas: document.getElementById('sparkCanvas'),
  appStage: document.getElementById('appStage'),
  globalDragVeil: document.getElementById('globalDragVeil'),
  wechatBanner: document.getElementById('wechatBanner'),
  offlineBanner: document.getElementById('offlineBanner'),
  offlineText: document.getElementById('offlineText'),
  toastHost: document.getElementById('toastHost'),

  dynamicIsland: document.getElementById('dynamicIsland'),
  islandRingFill: document.getElementById('islandRingFill'),
  islandText: document.getElementById('islandText'),

  roleBadge: document.getElementById('roleBadge'),
  hostSubtitle: document.getElementById('hostSubtitle'),
  btnOpenCmdPalette: document.getElementById('btnOpenCmdPalette'),
  btnPresence: document.getElementById('btnPresence'),
  onlineCountNum: document.getElementById('onlineCountNum'),
  presencePopover: document.getElementById('presencePopover'),
  presenceList: document.getElementById('presenceList'),
  senderNicknameInput: document.getElementById('senderNicknameInput'),

  hostHeaderActions: document.getElementById('hostHeaderActions'),
  btnOpenFolder: document.getElementById('btnOpenFolder'),
  btnTogglePreviewView: document.getElementById('btnTogglePreviewView'),
  previewViewLabel: document.getElementById('previewViewLabel'),
  btnAdminLogout: document.getElementById('btnAdminLogout'),
  btnAdminLogin: document.getElementById('btnAdminLogin'),
  btnPinGateAdminLogin: document.getElementById('btnPinGateAdminLogin'),
  btnLangToggle: document.getElementById('btnLangToggle'),
  btnNotifyToggle: document.getElementById('btnNotifyToggle'),
  btnThemeToggle: document.getElementById('btnThemeToggle'),

  pinGateSection: document.getElementById('pinGateSection'),
  otpBoxGroup: document.getElementById('otpBoxGroup'),
  longPinWrap: document.getElementById('longPinWrap'),
  longPinInput: document.getElementById('longPinInput'),
  btnSubmitLongPin: document.getElementById('btnSubmitLongPin'),
  btnTogglePinMode: document.getElementById('btnTogglePinMode'),
  pinErrorMsg: document.getElementById('pinErrorMsg'),

  workspaceArea: document.getElementById('workspaceArea'),
  workbenchGrid: document.getElementById('workbenchGrid'),
  statFileCount: document.getElementById('statFileCount'),
  statTotalBytes: document.getElementById('statTotalBytes'),
  statDownloadCount: document.getElementById('statDownloadCount'),
  statClipCount: document.getElementById('statClipCount'),
  statClipTile: document.getElementById('statClipTile'),
  statDiskTile: document.getElementById('statDiskTile'),
  diskSloshCanvas: document.getElementById('diskSloshCanvas'),
  statDiskFree: document.getElementById('statDiskFree'),
  statDiskTotal: document.getElementById('statDiskTotal'),

  hostControlColumn: document.getElementById('hostControlColumn'),
  btnZoomMainQr: document.getElementById('btnZoomMainQr'),
  inlineQrSvg: document.getElementById('inlineQrSvg'),
  ipSelector: document.getElementById('ipSelector'),
  shareUrlDisplay: document.getElementById('shareUrlDisplay'),
  btnCopyMainUrl: document.getElementById('btnCopyMainUrl'),
  mdnsDomainBox: document.getElementById('mdnsDomainBox'),
  mdnsUrlDisplay: document.getElementById('mdnsUrlDisplay'),
  btnCopyMdnsUrl: document.getElementById('btnCopyMdnsUrl'),
  virtualIpWarn: document.getElementById('virtualIpWarn'),

  toggleGuestUpload: document.getElementById('toggleGuestUpload'),
  togglePinProtect: document.getElementById('togglePinProtect'),
  pinRevealWrap: document.getElementById('pinRevealWrap'),
  hostPinInput: document.getElementById('hostPinInput'),
  btnSavePin: document.getElementById('btnSavePin'),
  btnRotatePin: document.getElementById('btnRotatePin'),
  toggleAdminKey: document.getElementById('toggleAdminKey'),
  adminKeyRevealWrap: document.getElementById('adminKeyRevealWrap'),
  hostAdminKeyInput: document.getElementById('hostAdminKeyInput'),
  btnSaveAdminKey: document.getElementById('btnSaveAdminKey'),
  btnRotateAdminKey: document.getElementById('btnRotateAdminKey'),
  adminKeyStatusHint: document.getElementById('adminKeyStatusHint'),
  generatedAdminKeyBox: document.getElementById('generatedAdminKeyBox'),
  generatedAdminKeyCode: document.getElementById('generatedAdminKeyCode'),
  btnCopyGeneratedAdminKey: document.getElementById('btnCopyGeneratedAdminKey'),
  btnTroubleshootToggle: document.getElementById('btnTroubleshootToggle'),
  troubleshootCollapse: document.getElementById('troubleshootCollapse'),

  segmentedTabs: document.getElementById('segmentedTabs'),
  tabIndicator: document.getElementById('tabIndicator'),
  tabFilesCount: document.getElementById('tabFilesCount'),
  tabClipsCount: document.getElementById('tabClipsCount'),
  filesGlobalActions: document.getElementById('filesGlobalActions'),
  btnDownloadAllZip: document.getElementById('btnDownloadAllZip'),

  panelFiles: document.getElementById('panelFiles'),
  panelClips: document.getElementById('panelClips'),

  uploadDropCard: document.getElementById('uploadDropCard'),
  fileInput: document.getElementById('fileInput'),
  folderInput: document.getElementById('folderInput'),
  dropZone: document.getElementById('dropZone'),
  dropSvgRect: document.getElementById('dropSvgRect'),
  btnPickFiles: document.getElementById('btnPickFiles'),
  btnPickFolder: document.getElementById('btnPickFolder'),
  selectMaxDl: document.getElementById('selectMaxDl'),
  selectExpireMin: document.getElementById('selectExpireMin'),
  btnPasteAnnotate: document.getElementById('btnPasteAnnotate'),
  btnToggleMountBar: document.getElementById('btnToggleMountBar'),
  mountLocalCollapse: document.getElementById('mountLocalCollapse'),
  mountPathInput: document.getElementById('mountPathInput'),
  btnConfirmMount: document.getElementById('btnConfirmMount'),
  uploadQueue: document.getElementById('uploadQueue'),

  categoryChips: document.getElementById('categoryChips'),
  chipIndicator: document.getElementById('chipIndicator'),
  searchInput: document.getElementById('searchInput'),
  searchKbdHint: document.getElementById('searchKbdHint'),
  btnClearSearch: document.getElementById('btnClearSearch'),
  sortSelect: document.getElementById('sortSelect'),
  btnViewList: document.getElementById('btnViewList'),
  btnViewGrid: document.getElementById('btnViewGrid'),
  btnViewTree: document.getElementById('btnViewTree'),
  btnClearAll: document.getElementById('btnClearAll'),
  folderBreadcrumbBar: document.getElementById('folderBreadcrumbBar'),
  folderBreadcrumbTrail: document.getElementById('folderBreadcrumbTrail'),
  btnDownloadCurrentFolderZip: document.getElementById('btnDownloadCurrentFolderZip'),

  skeletonList: document.getElementById('skeletonList'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyDesc: document.getElementById('emptyDesc'),
  fileList: document.getElementById('fileList'),

  clipComposerCard: document.getElementById('clipComposerCard'),
  clipTextarea: document.getElementById('clipTextarea'),
  clipCharCount: document.getElementById('clipCharCount'),
  btnPasteToClip: document.getElementById('btnPasteToClip'),
  btnSendClip: document.getElementById('btnSendClip'),
  btnClearClips: document.getElementById('btnClearClips'),
  clipsEmptyState: document.getElementById('clipsEmptyState'),
  clipList: document.getElementById('clipList'),

  batchDock: document.getElementById('batchDock'),
  batchCountNum: document.getElementById('batchCountNum'),
  batchSizeText: document.getElementById('batchSizeText'),
  btnSelectAllVisible: document.getElementById('btnSelectAllVisible'),
  btnBatchZip: document.getElementById('btnBatchZip'),
  btnBatchDelete: document.getElementById('btnBatchDelete'),
  btnClearSelection: document.getElementById('btnClearSelection'),

  qrModalBackdrop: document.getElementById('qrModalBackdrop'),
  qrModalPanel: document.getElementById('qrModalPanel'),
  qrModalTitle: document.getElementById('qrModalTitle'),
  qrModalSub: document.getElementById('qrModalSub'),
  qrSvgBox: document.getElementById('qrSvgBox'),
  qrModalUrl: document.getElementById('qrModalUrl'),
  btnCopyModalUrl: document.getElementById('btnCopyModalUrl'),
  btnCloseQrModal: document.getElementById('btnCloseQrModal'),

  previewModalBackdrop: document.getElementById('previewModalBackdrop'),
  previewModalPanel: document.getElementById('previewModalPanel'),
  previewModalTitle: document.getElementById('previewModalTitle'),
  previewIndexLabel: document.getElementById('previewIndexLabel'),
  btnPrevPreview: document.getElementById('btnPrevPreview'),
  btnNextPreview: document.getElementById('btnNextPreview'),
  previewDownloadBtn: document.getElementById('previewDownloadBtn'),
  btnClosePreviewModal: document.getElementById('btnClosePreviewModal'),
  previewBody: document.getElementById('previewBody'),

  cmdModalBackdrop: document.getElementById('cmdModalBackdrop'),
  cmdModalPanel: document.getElementById('cmdModalPanel'),
  cmdInput: document.getElementById('cmdInput'),
  cmdActiveBg: document.getElementById('cmdActiveBg'),
  cmdList: document.getElementById('cmdList'),
  cmdEmpty: document.getElementById('cmdEmpty'),

  annotatorBackdrop: document.getElementById('annotatorBackdrop'),
  annotatorPanel: document.getElementById('annotatorPanel'),
  btnCloseAnnotator: document.getElementById('btnCloseAnnotator'),
  annotatorToolGroup: document.getElementById('annotatorToolGroup'),
  btnAnnoUndo: document.getElementById('btnAnnoUndo'),
  btnAnnoReset: document.getElementById('btnAnnoReset'),
  annotatorCanvas: document.getElementById('annotatorCanvas'),
  annotatorFilename: document.getElementById('annotatorFilename'),
  btnAnnoSendRaw: document.getElementById('btnAnnoSendRaw'),
  btnAnnoSendFinal: document.getElementById('btnAnnoSendFinal'),

  adminLoginBackdrop: document.getElementById('adminLoginBackdrop'),
  adminLoginPanel: document.getElementById('adminLoginPanel'),
  btnCloseAdminLogin: document.getElementById('btnCloseAdminLogin'),
  adminLoginInput: document.getElementById('adminLoginInput'),
  adminLoginError: document.getElementById('adminLoginError'),
  btnSubmitAdminLogin: document.getElementById('btnSubmitAdminLogin')
};

export function getSenderNickname() {
  return (localStorage.getItem('lfs_nickname') || '').trim().slice(0, 24);
}

export function getBaseOriginForShare() {
  if (appState.isHost && appState.selectedIp) {
    return `http://${appState.selectedIp}:${appState.port}`;
  }
  return window.location.origin;
}

export function getMdnsOriginForShare() {
  const domain = appState.mdnsDomain || appState.mdnsAlias || 'lan-share.local';
  return `http://${domain}:${appState.port}`;
}

export function buildDirectDownloadUrl(file) {
  return `${getBaseOriginForShare()}/d/${file.id}`;
}

export function getVisibleSortedFiles() {
  const kw = appState.filterKeyword.trim().toLowerCase();
  const cat = appState.activeCategory;

  const list = appState.files.filter((f) => {
    if (cat !== 'all' && f.category !== cat) return false;
    if (kw) {
      const hay = `${f.name} ${f.relativePath || ''} ${f.note || ''}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    if (appState.sortBy === 'size') return (b.size || 0) - (a.size || 0);
    if (appState.sortBy === 'downloads') return (b.downloads || 0) - (a.downloads || 0);
    if (appState.sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    return (b.uploadedAt || 0) - (a.uploadedAt || 0);
  });

  return list;
}
