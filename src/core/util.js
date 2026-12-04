export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const uid = () => 'i' + Math.random().toString(36).slice(2, 10);
export const toRad = (d) => d * Math.PI / 180;
export const toDeg = (r) => r * 180 / Math.PI;

export const M = {
  id: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  mul(m, n) {
    return {
      a: m.a * n.a + m.c * n.b,
      b: m.b * n.a + m.d * n.b,
      c: m.a * n.c + m.c * n.d,
      d: m.b * n.c + m.d * n.d,
      e: m.a * n.e + m.c * n.f + m.e,
      f: m.b * n.e + m.d * n.f + m.f
    };
  },
  apply(m, x, y) {
    return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
  },
  invert(m) {
    const det = m.a * m.d - m.b * m.c;
    if (!det) return M.id();
    return {
      a: m.d / det, b: -m.b / det,
      c: -m.c / det, d: m.a / det,
      e: (m.c * m.f - m.d * m.e) / det,
      f: (m.b * m.e - m.a * m.f) / det
    };
  },
  T(x, y) { return { a: 1, b: 0, c: 0, d: 1, e: x, f: y }; },
  R(rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return { a: c, b: s, c: -s, d: c, e: 0, f: 0 };
  },
  S(sx, sy) { return { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 }; }
};

export function evalKeys(keys, f, step = false) {
  if (!keys.length) return null;
  if (f <= keys[0].f) return keys[0].v;
  const last = keys[keys.length - 1];
  if (f >= last.f) return last.v;
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].f <= f) i++;
  const a = keys[i], b = keys[i + 1];
  if (step || a.e === 'h') return a.v;
  let t = (f - a.f) / (b.f - a.f);
  if (a.e === 's') t = t * t * (3 - 2 * t);
  return a.v + (b.v - a.v) * t;
}

export function setKeyFrame(keys, f, v, e = 's') {
  const i = keys.findIndex(k => k.f === f);
  if (i >= 0) { keys[i].v = v; keys[i].e = e; }
  else { keys.push({ f, v, e }); keys.sort((a, b) => a.f - b.f); }
}

export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else if (v !== undefined && v !== null) n.setAttribute(k, v);
  }
  for (const c of children) {
    if (c == null) continue;
    n.append(c);
  }
  return n;
}

export function encodeWav(data, sr) {
  const len = data.length;
  const buf = new ArrayBuffer(44 + len * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) {
    const s = clamp(data[i], -1, 1);
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

export function decodeWav(buf) {
  const v = new DataView(buf);
  let off = 12, sr = 44100, data = null;
  while (off + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(off), v.getUint8(off + 1), v.getUint8(off + 2), v.getUint8(off + 3));
    const size = v.getUint32(off + 4, true);
    if (id === 'fmt ') sr = v.getUint32(off + 12, true);
    if (id === 'data') {
      const n = size >> 1;
      data = new Float32Array(n);
      for (let i = 0; i < n; i++) data[i] = v.getInt16(off + 8 + i * 2, true) / 32768;
    }
    off += 8 + size + (size & 1);
  }
  return { data: data || new Float32Array(0), sr };
}

export function dataURLToBlob(url) {
  const [head, b64] = url.split(',');
  const mime = head.match(/:(.*?);/)[1];
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export async function bitmapFromDataURL(url) {
  const r = await fetch(url);
  const blob = await r.blob();
  return createImageBitmap(blob);
}

export function textPrompt(title, value = '') {
  return new Promise((resolve) => {
    const overlay = el('div', { class: 'modal', style: 'z-index:700' });
    const box = el('div', {
      style: 'background:var(--panel);border:2px outset #f2f0ec;padding:14px;display:flex;flex-direction:column;gap:8px;min-width:300px'
    });
    const inp = el('input', { type: 'text', value });
    const done = (ok) => { overlay.remove(); resolve(ok ? inp.value.trim() : null); };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
      e.stopPropagation();
    });
    box.append(el('div', {}, title), inp, el('div', { style: 'display:flex;gap:6px;justify-content:flex-end' },
      el('button', { onclick: () => done(true) }, 'OK'),
      el('button', { onclick: () => done(false) }, 'Cancel')));
    overlay.append(box);
    document.body.append(overlay);
    inp.focus();
    inp.select();
  });
}
