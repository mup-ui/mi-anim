import { el, clamp } from '../core/util.js';

const PALETTE = ['#000000', '#ffffff', '#ff0000', '#ff8800', '#ffd23f', '#66bb2b', '#22aa55', '#4fc3f7', '#2b4a8f', '#7b2fbe', '#ff70a6', '#8b5a2b', '#cf2f3c', '#ffd9a0', '#2b2b2b', '#9edcf5'];

const floodFill = (img, x, y, color, tol, global) => {
  const w = img.width, h = img.height, d = img.data;
  const si = (x + y * w) * 4;
  const t = [d[si], d[si + 1], d[si + 2], d[si + 3]];
  const [fr, fg, fb, fa] = color;
  if (t[0] === fr && t[1] === fg && t[2] === fb && t[3] === fa) return;
  const isFill = (i) => d[i] === fr && d[i + 1] === fg && d[i + 2] === fb && d[i + 3] === fa;
  const match = (i) => {
    if (isFill(i)) return false;
    const dr = d[i] - t[0], dg = d[i + 1] - t[1], db = d[i + 2] - t[2], da = d[i + 3] - t[3];
    return dr * dr + dg * dg + db * db + da * da <= tol * tol * 4;
  };
  const set = (i) => { d[i] = fr; d[i + 1] = fg; d[i + 2] = fb; d[i + 3] = fa; };
  if (global) {
    for (let i = 0; i < d.length; i += 4) if (match(i)) set(i);
    return;
  }
  const stack = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop();
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
    const i = (cx + cy * w) * 4;
    if (!match(i)) continue;
    let l = cx;
    while (l > 0 && match((l - 1 + cy * w) * 4)) l--;
    let r = cx;
    while (r < w - 1 && match((r + 1 + cy * w) * 4)) r++;
    for (let ix = l; ix <= r; ix++) {
      set((ix + cy * w) * 4);
      if (cy > 0 && match((ix + (cy - 1) * w) * 4)) stack.push([ix, cy - 1]);
      if (cy < h - 1 && match((ix + (cy + 1) * w) * 4)) stack.push([ix, cy + 1]);
    }
  }
};

export function initEditor(app) {
  const modal = document.getElementById('editor');
  const cv = document.getElementById('editor-canvas');
  const toolsBar = document.getElementById('editor-tools');
  const status = document.getElementById('editor-status');
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  let st = null;

  const TOOLS = [
    ['brush', 'Brush'], ['eraser', 'Eraser'], ['fill', 'Fill bucket'],
    ['line', 'Line'], ['rect', 'Rect'], ['ellipse', 'Ellipse'],
    ['text', 'Text'], ['picker', 'Pick color'], ['pivot', 'Set pivot']
  ];

  function buildTools() {
    toolsBar.innerHTML = '';
    for (const [id, label] of TOOLS) {
      const b = el('button', {
        class: st.tool === id ? 'on' : '',
        onclick: () => { st.tool = id; buildTools(); }
      }, label);
      toolsBar.append(b);
    }
    const color = el('input', { type: 'color', value: st.color, title: 'Color' });
    color.addEventListener('input', () => { st.color = color.value; markPals(); });
    toolsBar.append(color);
    for (const c of PALETTE) {
      const p = el('span', { class: 'pal' + (st.color === c ? ' sel' : ''), style: `background:${c}` });
      p.addEventListener('click', () => { st.color = c; color.value = c; buildTools(); });
      toolsBar.append(p);
    }
    const sizeWrap = el('label', {}, ' Size ');
    const size = el('input', { type: 'range', min: 1, max: 80, value: st.size, style: 'width:100px' });
    size.addEventListener('input', () => { st.size = +size.value; });
    sizeWrap.append(size);
    toolsBar.append(sizeWrap);
    const tolWrap = el('label', {}, ' Fill tolerance ');
    const tol = el('input', { type: 'range', min: 0, max: 120, value: st.tol, style: 'width:80px' });
    tol.addEventListener('input', () => { st.tol = +tol.value; });
    tolWrap.append(tol);
    toolsBar.append(tolWrap);
    const gfill = el('label', {}, ' Similar pixels everywhere ');
    const gc = el('input', { type: 'checkbox' });
    gc.checked = st.globalFill;
    gc.addEventListener('change', () => { st.globalFill = gc.checked; });
    gfill.prepend(gc);
    toolsBar.append(gfill);
    if (st.tool === 'text') {
      const inp = el('input', { id: 'ed-text-input', type: 'text', value: st.text, placeholder: 'type text, then click the canvas' });
      inp.addEventListener('input', () => { st.text = inp.value; });
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      toolsBar.append(inp);
    }
  }

  const markPals = () => {
    toolsBar.querySelectorAll('.pal').forEach((p, i) => p.classList.toggle('sel', PALETTE[i] === st.color));
  };

  function pushUndo() {
    st.undo.push(ctx.getImageData(0, 0, cv.width, cv.height));
    if (st.undo.length > 25) st.undo.shift();
    st.snapWithoutPivot = null;
  }

  function pos(e) {
    const rect = cv.getBoundingClientRect();
    return [
      clamp(Math.round((e.clientX - rect.left) * (cv.width / rect.width)), 0, cv.width - 1),
      clamp(Math.round((e.clientY - rect.top) * (cv.height / rect.height)), 0, cv.height - 1)
    ];
  }

  function fit() {
    const wrap = document.getElementById('editor-canvas-wrap');
    const s = Math.min(wrap.clientWidth / cv.width, wrap.clientHeight / cv.height, 3);
    cv.style.width = cv.width * s + 'px';
    cv.style.height = cv.height * s + 'px';
  }

  function hexRGBA(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
  }

  cv.addEventListener('pointerdown', (e) => {
    if (!st) return;
    cv.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    st.px = x; st.py = y;
    if (st.tool === 'picker') {
      const d = ctx.getImageData(x, y, 1, 1).data;
      if (d[3] > 0) {
        st.color = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
        buildTools();
      }
      return;
    }
    if (st.tool === 'pivot') {
      st.pivot = { x, y };
      if (!st.snapWithoutPivot) st.snapWithoutPivot = ctx.getImageData(0, 0, cv.width, cv.height);
      status.textContent = `pivot: ${x}, ${y}`;
      drawPivotPreview();
      return;
    }
    if (st.tool === 'text') {
      if (!st.text) { status.textContent = 'type the text in the box first'; return; }
      pushUndo();
      ctx.save();
      ctx.fillStyle = st.color;
      ctx.font = `700 ${Math.max(10, st.size * 2)}px Tahoma, Verdana, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.text, x, y);
      ctx.restore();
      return;
    }
    if (st.tool === 'fill') {
      pushUndo();
      const img = ctx.getImageData(0, 0, cv.width, cv.height);
      floodFill(img, x, y, hexRGBA(st.color), st.tol, st.globalFill);
      ctx.putImageData(img, 0, 0);
      return;
    }
    if (st.tool === 'brush' || st.tool === 'eraser') {
      pushUndo();
      st.drawing = true;
      strokeTo(x, y, true);
      return;
    }
    pushUndo();
    st.shapeSnap = ctx.getImageData(0, 0, cv.width, cv.height);
    st.shape = true;
  });

  function strokeTo(x, y, fresh) {
    ctx.save();
    ctx.globalCompositeOperation = st.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.size;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (fresh) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.01, y);
    } else {
      ctx.moveTo(st.px, st.py);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    st.px = x; st.py = y;
  }

  function drawShape(x, y) {
    ctx.putImageData(st.shapeSnap, 0, 0);
    ctx.save();
    ctx.strokeStyle = st.color;
    ctx.fillStyle = st.color;
    ctx.lineWidth = st.size;
    ctx.beginPath();
    if (st.tool === 'line') {
      ctx.moveTo(st.px, st.py);
      ctx.lineTo(x, y);
      ctx.stroke();
    } else if (st.tool === 'rect') {
      ctx.rect(Math.min(st.px, x), Math.min(st.py, y), Math.abs(x - st.px), Math.abs(y - st.py));
      ctx.stroke();
    } else {
      ctx.ellipse((st.px + x) / 2, (st.py + y) / 2, Math.abs(x - st.px) / 2, Math.abs(y - st.py) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPivotPreview() {
    if (!st.snapWithoutPivot) st.snapWithoutPivot = ctx.getImageData(0, 0, cv.width, cv.height);
    ctx.putImageData(st.snapWithoutPivot, 0, 0);
    const p = st.pivot;
    if (!p) return;
    ctx.save();
    ctx.strokeStyle = '#ff7043';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x - 12, p.y);
    ctx.lineTo(p.x + 12, p.y);
    ctx.moveTo(p.x, p.y - 12);
    ctx.lineTo(p.x, p.y + 12);
    ctx.stroke();
    ctx.restore();
  }

  cv.addEventListener('pointermove', (e) => {
    if (!st) return;
    const [x, y] = pos(e);
    if (st.drawing) strokeTo(x, y);
    else if (st.shape) drawShape(x, y);
  });

  cv.addEventListener('pointerup', () => {
    if (!st) return;
    st.drawing = false;
    st.shape = false;
    st.shapeSnap = null;
  });

  document.getElementById('ed-undo').addEventListener('click', () => {
    if (st && st.undo.length) {
      if (st.tool === 'pivot') st.snapWithoutPivot = null;
      ctx.putImageData(st.undo.pop(), 0, 0);
    }
  });

  document.getElementById('ed-cancel').addEventListener('click', () => close(false));
  document.getElementById('ed-save').addEventListener('click', () => close(true));

  document.getElementById('ed-import').addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file || !st) return;
      const bmp = await createImageBitmap(file);
      pushUndo();
      const s = Math.min(1, cv.width / bmp.width, cv.height / bmp.height);
      const w = bmp.width * s, h = bmp.height * s;
      ctx.drawImage(bmp, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
      status.textContent = 'image placed, use the Fill bucket to color it';
    };
    inp.click();
  });

  async function openEditor(project, part, frameIdx, onDone) {
    await app.ensureBitmaps();
    const libId = part.images[frameIdx];
    const entry = project.lib.images[libId];
    const src = app.bitmaps.get(libId);
    st = {
      part, frameIdx, libId, entry,
      tool: 'brush', color: '#000000', size: 8, tol: 32, globalFill: false, text: '',
      undo: [], pivot: { ...part.pivot }, onDone, snapWithoutPivot: null
    };
    cv.width = entry.w;
    cv.height = entry.h;
    ctx.clearRect(0, 0, entry.w, entry.h);
    ctx.drawImage(src, 0, 0);
    document.getElementById('editor-title').textContent = 'Draw: ' + part.name;
    status.textContent = '';
    buildVisemeTabs();
    buildTools();
    fit();
    modal.classList.remove('hidden');
  }

  function buildVisemeTabs() {
    const old = document.getElementById('viseme-tabs');
    if (old) old.remove();
    if (st.part.images.length < 1) return;
    const bar = el('div', { id: 'viseme-tabs', style: 'display:flex;gap:4px;align-items:center' });
    const names = ['closed', 'AH', 'EE', 'OH', 'EF'];
    st.part.images.forEach((id, i) => {
      const b = el('button', {
        class: i === st.frameIdx ? 'on' : '',
        onclick: () => {
          saveToLib();
          openEditor(app.project, st.part, i, st.onDone);
        }
      }, st.part.images.length > 1 ? ('shape ' + (i + 1) + (i < names.length ? ' (' + names[i] + ')' : '')) : st.entry.name);
      bar.append(b);
    });
    bar.append(el('button', {
      onclick: () => {
        saveToLib();
        const c = document.createElement('canvas');
        c.width = st.entry.w;
        c.height = st.entry.h;
        const id = app.addLibImage(st.entry.name + ' new', c);
        st.part.images.push(id);
        app.invalidateBitmap(id);
        openEditor(app.project, st.part, st.part.images.length - 1, st.onDone);
      }
    }, '+ shape'));
    if (st.part.images.length > 1) {
      bar.append(el('button', {
        class: 'danger',
        onclick: () => {
          if (st.part.images.length <= 1) return;
          app.project.lib.images[st.part.images[st.frameIdx]] = undefined;
          delete app.project.lib.images[st.part.images[st.frameIdx]];
          st.part.images.splice(st.frameIdx, 1);
          st.part.frame = Math.min(st.part.frame, st.part.images.length - 1);
          openEditor(app.project, st.part, Math.max(0, st.frameIdx - 1), st.onDone);
        }
      }, 'delete shape'));
    }
    const bar2 = document.getElementById('editor-bar');
    bar2.insertBefore(bar, document.getElementById('ed-import'));
  }

  function saveToLib() {
    if (st.snapWithoutPivot) ctx.putImageData(st.snapWithoutPivot, 0, 0);
    const c = document.createElement('canvas');
    c.width = cv.width;
    c.height = cv.height;
    c.getContext('2d').drawImage(cv, 0, 0);
    st.entry.dataURL = c.toDataURL('image/png');
    app.invalidateBitmap(st.libId);
  }

  function close(save) {
    if (!st) return;
    modal.classList.add('hidden');
    const tabs = document.getElementById('viseme-tabs');
    if (tabs) tabs.remove();
    const s = st;
    st = null;
    if (save) {
      saveToLib();
      s.onDone(s.pivot, s.part, s.frameIdx);
    }
  }

  return { openEditor };
}
