import { uid, M, evalKeys, setKeyFrame, toRad, encodeWav, decodeWav, dataURLToBlob, bitmapFromDataURL } from './util.js';

export const TRANSFORM_PROPS = ['x', 'y', 'rot', 'sx', 'sy'];
export const VISEME_NAMES = ['closed', 'AH', 'EE', 'OH', 'EF'];

export function makePart(opts = {}) {
  return {
    id: uid(),
    name: opts.name || 'part',
    parent: opts.parent || null,
    x: opts.x ?? 640,
    y: opts.y ?? 360,
    rot: opts.rot ?? 0,
    sx: opts.sx ?? 1,
    sy: opts.sy ?? 1,
    opacity: opts.opacity ?? 1,
    visible: opts.visible ?? true,
    images: opts.images || [],
    frame: 0,
    pivot: opts.pivot || { x: 0, y: 0 },
    keys: { x: [], y: [], rot: [], sx: [], sy: [], frame: [] },
    lock: false
  };
}

export function newProject() {
  return {
    version: 1,
    fps: 24,
    frames: 288,
    stageW: 1280,
    stageH: 720,
    bg: { color: '#9edcf5', image: null, mode: 'cover' },
    parts: [],
    camera: { x: 640, y: 360, zoom: 1, keys: { x: [], y: [], zoom: [] } },
    audio: [],
    lib: { images: {}, audio: {} }
  };
}

export function partValueAt(part, prop, f) {
  const k = part.keys[prop];
  if (k && k.length) return evalKeys(k, f, prop === 'frame');
  return part[prop];
}

export function cameraValueAt(cam, prop, f) {
  const k = cam.keys[prop];
  if (k && k.length) return evalKeys(k, f, false);
  return cam[prop];
}

export function localMatrix(p, f) {
  const x = partValueAt(p, 'x', f);
  const y = partValueAt(p, 'y', f);
  const r = partValueAt(p, 'rot', f);
  const sx = partValueAt(p, 'sx', f);
  const sy = partValueAt(p, 'sy', f);
  let m = M.mul(M.T(x, y), M.R(toRad(r)));
  m = M.mul(m, M.S(sx, sy));
  m = M.mul(m, M.T(-p.pivot.x, -p.pivot.y));
  return m;
}

export function worldMatrices(parts, f) {
  const byId = new Map(parts.map(p => [p.id, p]));
  const cache = new Map();
  const get = (p, seen) => {
    if (cache.has(p.id)) return cache.get(p.id);
    if (seen.has(p.id)) return M.id();
    seen.add(p.id);
    const l = localMatrix(p, f);
    let w = l;
    if (p.parent && byId.has(p.parent)) {
      w = M.mul(get(byId.get(p.parent), seen), l);
    }
    seen.delete(p.id);
    cache.set(p.id, w);
    return w;
  };
  for (const p of parts) get(p, new Set());
  return cache;
}

export function getDescendants(parts, rootId) {
  const out = [];
  const walk = (id) => {
    for (const p of parts) {
      if (p.parent === id) { out.push(p); walk(p.id); }
    }
  };
  walk(rootId);
  return out;
}

export function setPartKey(part, prop, f, v) {
  setKeyFrame(part.keys[prop], f, v, prop === 'frame' ? 'h' : 's');
}

export function addLibImage(project, name, bitmapOrCanvas) {
  const id = uid();
  const w = bitmapOrCanvas.width, h = bitmapOrCanvas.height;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bitmapOrCanvas, 0, 0);
  project.lib.images[id] = { name, w, h, dataURL: c.toDataURL('image/png') };
  return id;
}

export async function ensureBitmap(cache, libId, libImages) {
  if (cache.has(libId)) return cache.get(libId);
  const entry = libImages[libId];
  if (!entry) return null;
  const bmp = await bitmapFromDataURL(entry.dataURL);
  cache.set(libId, bmp);
  return bmp;
}

export function serializeProject(project) {
  const copy = JSON.parse(JSON.stringify({ ...project, lib: { images: project.lib.images, audio: {} } }));
  for (const [id, a] of Object.entries(project.lib.audio)) {
    const wav = encodeWav(a.data, a.sr);
    const bytes = new Uint8Array(wav);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    copy.lib.audio[id] = { name: a.name, sr: a.sr, wav: 'data:audio/wav;base64,' + btoa(bin) };
  }
  return copy;
}

export async function deserializeProject(json) {
  const p = json;
  if (!p.lib) p.lib = { images: {}, audio: {} };
  if (!p.lib.audio) p.lib.audio = {};
  for (const [id, a] of Object.entries(p.lib.audio)) {
    const blob = dataURLToBlob(a.wav);
    const buf = await blob.arrayBuffer();
    const { data, sr } = decodeWav(buf);
    p.lib.audio[id] = { name: a.name, sr, data };
  }
  return p;
}

export function clipDuration(clip, lib) {
  const a = lib.audio[clip.src];
  if (!a) return 1;
  return a.data.length / a.sr / (clip.fx.speed || 1);
}
