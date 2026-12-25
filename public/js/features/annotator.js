import { el } from '../state.js';
import { showToast } from '../ui/toast.js';
import { closeModalWithMotion } from '../ui/modals.js';
import { t } from '../ui/i18n.js';

// PicRope 灵感：零依赖本地截图圈点、箭头与马赛克打码快传画板
const annoState = {
  rawFile: null,
  baseImage: null,
  tool: 'rect', // 'rect' | 'arrow' | 'pen' | 'mosaic'
  color: '#ef4444',
  ops: [], // completed operations stack for Ctrl+Z undo
  activeOp: null,
  drawing: false,
  onSendCallback: null
};

function makeTimestampFilename() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${t('anno.prefix')}${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
}

function getCanvasCoords(evt) {
  const canvas = el.annotatorCanvas;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / Math.max(1, rect.width);
  const scaleY = canvas.height / Math.max(1, rect.height);
  return {
    x: (evt.clientX - rect.left) * scaleX,
    y: (evt.clientY - rect.top) * scaleY
  };
}

function drawArrow(ctx, x1, y1, x2, y2, color, lineWidth) {
  const headLen = Math.max(14, lineWidth * 3.8);
  const angle = Math.atan2(y2 - y1, x2 - x1);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function applyMosaicRect(ctx, x1, y1, x2, y2) {
  const rx = Math.max(0, Math.floor(Math.min(x1, x2)));
  const ry = Math.max(0, Math.floor(Math.min(y1, y2)));
  const rw = Math.min(ctx.canvas.width - rx, Math.floor(Math.abs(x2 - x1)));
  const rh = Math.min(ctx.canvas.height - ry, Math.floor(Math.abs(y2 - y1)));
  if (rw < 4 || rh < 4) return;

  const blockSize = Math.max(10, Math.round(Math.max(ctx.canvas.width, ctx.canvas.height) / 85));
  const imgData = ctx.getImageData(rx, ry, rw, rh);
  const { data, width, height } = imgData;

  for (let by = 0; by < height; by += blockSize) {
    for (let bx = 0; bx < blockSize * Math.ceil(width / blockSize); bx += blockSize) {
      if (bx >= width) continue;
      const sampleX = Math.min(width - 1, bx + Math.floor(blockSize / 2));
      const sampleY = Math.min(height - 1, by + Math.floor(blockSize / 2));
      const sIdx = (sampleY * width + sampleX) * 4;
      const r = data[sIdx];
      const g = data[sIdx + 1];
      const b = data[sIdx + 2];

      for (let py = by; py < Math.min(height, by + blockSize); py++) {
        for (let px = bx; px < Math.min(width, bx + blockSize); px++) {
          const idx = (py * width + px) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
        }
      }
    }
  }
  ctx.putImageData(imgData, rx, ry);
}

function renderOneOp(ctx, op) {
  const baseStroke = Math.max(3, Math.round(Math.max(ctx.canvas.width, ctx.canvas.height) / 340));
  if (op.type === 'rect') {
    ctx.save();
    ctx.strokeStyle = op.color;
    ctx.lineWidth = baseStroke * 1.15;
    ctx.lineJoin = 'round';
    ctx.strokeRect(op.x1, op.y1, op.x2 - op.x1, op.y2 - op.y1);
    ctx.restore();
  } else if (op.type === 'arrow') {
    drawArrow(ctx, op.x1, op.y1, op.x2, op.y2, op.color, baseStroke * 1.2);
  } else if (op.type === 'pen') {
    if (!op.points || op.points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = op.color;
    ctx.lineWidth = baseStroke * 1.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(op.points[0].x, op.points[0].y);
    for (let i = 1; i < op.points.length; i++) {
      ctx.lineTo(op.points[i].x, op.points[i].y);
    }
    ctx.stroke();
    ctx.restore();
  } else if (op.type === 'mosaic') {
    applyMosaicRect(ctx, op.x1, op.y1, op.x2, op.y2);
  }
}

function redrawAnnotatorCanvas() {
  const canvas = el.annotatorCanvas;
  const img = annoState.baseImage;
  if (!canvas || !img) return;

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  for (const op of annoState.ops) {
    renderOneOp(ctx, op);
  }
  if (annoState.activeOp) {
    renderOneOp(ctx, annoState.activeOp);
  }
}

export function openScreenshotAnnotator(imageFile, onSendFile) {
  if (!imageFile) return;
  const url = URL.createObjectURL(imageFile);
  const img = new Image();

  img.onload = () => {
    URL.revokeObjectURL(url);
    annoState.rawFile = imageFile;
    annoState.baseImage = img;
    annoState.ops = [];
    annoState.activeOp = null;
    annoState.drawing = false;
    annoState.onSendCallback = onSendFile;

    const canvas = el.annotatorCanvas;
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    el.annotatorFilename.value =
      imageFile.name && imageFile.name !== 'image.png'
        ? imageFile.name
        : makeTimestampFilename();

    redrawAnnotatorCanvas();
    el.annotatorBackdrop.classList.remove('hidden', 'is-closing');
    el.appStage.classList.add('is-receded');
  };

  img.onerror = () => {
    URL.revokeObjectURL(url);
    showToast(t('anno.parseErr'));
    if (onSendFile) onSendFile(imageFile);
  };

  img.src = url;
}

function closeAnnotator() {
  closeModalWithMotion(el.annotatorBackdrop, () => {
    annoState.baseImage = null;
    annoState.rawFile = null;
    annoState.ops = [];
    annoState.activeOp = null;
  });
}

export async function readClipboardImageAndAnnotate(onSendFile) {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    showToast(t('anno.pasteTip'), false);
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        const file = new File([blob], makeTimestampFilename(), { type: imgType });
        openScreenshotAnnotator(file, onSendFile);
        return;
      }
    }
    showToast(t('anno.noImage'), true);
  } catch (_) {
    showToast(t('anno.fallbackTip'));
  }
}

export function bindAnnotatorEvents({ onSendFile }) {
  const canvas = el.annotatorCanvas;
  if (!canvas) return;

  el.annotatorToolGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.anno-tool-btn[data-tool]');
    if (!btn) return;
    annoState.tool = btn.dataset.tool;
    el.annotatorToolGroup
      .querySelectorAll('.anno-tool-btn')
      .forEach((b) => b.classList.toggle('is-active', b === btn));
  });

  el.annotatorPanel.querySelectorAll('.anno-color-dot[data-color]').forEach((dot) => {
    dot.addEventListener('click', () => {
      annoState.color = dot.dataset.color;
      el.annotatorPanel
        .querySelectorAll('.anno-color-dot')
        .forEach((d) => d.classList.toggle('is-active', d === dot));
    });
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !annoState.baseImage) return;
    annoState.drawing = true;
    canvas.setPointerCapture?.(e.pointerId);
    const pt = getCanvasCoords(e);
    if (annoState.tool === 'pen') {
      annoState.activeOp = { type: 'pen', color: annoState.color, points: [pt] };
    } else {
      annoState.activeOp = {
        type: annoState.tool,
        color: annoState.color,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y
      };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!annoState.drawing || !annoState.activeOp) return;
    const pt = getCanvasCoords(e);
    if (annoState.activeOp.type === 'pen') {
      annoState.activeOp.points.push(pt);
    } else {
      annoState.activeOp.x2 = pt.x;
      annoState.activeOp.y2 = pt.y;
    }
    redrawAnnotatorCanvas();
  });

  const finishStroke = () => {
    if (!annoState.drawing) return;
    annoState.drawing = false;
    if (annoState.activeOp) {
      const op = annoState.activeOp;
      const meaningful =
        op.type === 'pen'
          ? op.points.length >= 2
          : Math.hypot(op.x2 - op.x1, op.y2 - op.y1) >= 5;
      if (meaningful) {
        annoState.ops.push(op);
      }
      annoState.activeOp = null;
      redrawAnnotatorCanvas();
    }
  };

  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);

  el.btnAnnoUndo.addEventListener('click', () => {
    if (annoState.ops.length > 0) {
      annoState.ops.pop();
      redrawAnnotatorCanvas();
    }
  });

  el.btnAnnoReset.addEventListener('click', () => {
    if (annoState.ops.length > 0) {
      annoState.ops = [];
      redrawAnnotatorCanvas();
    }
  });

  el.btnCloseAnnotator.addEventListener('click', closeAnnotator);
  el.annotatorBackdrop.addEventListener('click', (e) => {
    if (e.target === el.annotatorBackdrop) closeAnnotator();
  });

  el.btnAnnoSendRaw.addEventListener('click', () => {
    const file = annoState.rawFile;
    const cb = annoState.onSendCallback || onSendFile;
    closeAnnotator();
    if (file && cb) cb(file);
  });

  el.btnAnnoSendFinal.addEventListener('click', () => {
    const cb = annoState.onSendCallback || onSendFile;
    if (!annoState.baseImage || !cb) return;
    let outName = el.annotatorFilename.value.trim() || makeTimestampFilename();
    if (!/\.(png|jpg|jpeg|webp)$/i.test(outName)) {
      outName += '.png';
    }

    // If user made zero annotations, upload original file directly without re-encoding
    if (annoState.ops.length === 0 && annoState.rawFile) {
      const renamed = new File([annoState.rawFile], outName, { type: annoState.rawFile.type || 'image/png' });
      closeAnnotator();
      cb(renamed);
      return;
    }

    canvas.toBlob((blob) => {
      if (!blob) {
        showToast(t('anno.exportErr'), true);
        return;
      }
      const annotatedFile = new File([blob], outName, { type: 'image/png' });
      closeAnnotator();
      cb(annotatedFile);
    }, 'image/png');
  });

  document.addEventListener('keydown', (e) => {
    if (el.annotatorBackdrop.classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeAnnotator();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (annoState.ops.length > 0) {
        annoState.ops.pop();
        redrawAnnotatorCanvas();
      }
    }
  });
}
