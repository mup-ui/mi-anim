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
    keys: { x: [], y: [], rot: [], sx: [], sy: [], opacity: [], frame: [] },
    lock: false
  };
}

export function makeScene(name = 'Scene 1') {
  return {
    id: uid(),
    name,
    frames: 288,
    bg: { color: '#ffffff', image: null, mode: 'cover' },
    camera: { x: 640, y: 360, zoom: 1, keys: { x: [], y: [], zoom: [] } },
    parts: [],
    audio: []
  };
}

export function newProject() {
  return {
    version: 2,
    fps: 24,
    stageW: 1280,
    stageH: 720,
    scenes: [makeScene()],
    activeScene: 0,
    lib: { images: {}, audio: {} }
  };
}

export function getScene(project) {
  if (!Array.isArray(project.scenes) || !project.scenes.length) project.scenes = [makeScene()];
  if (typeof project.activeScene !== 'number' || project.activeScene < 0 || project.activeScene >= project.scenes.length) {
    project.activeScene = 0;
  }
  return project.scenes[project.activeScene];
}

export function migrate(project) {
  if (!project || typeof project !== 'object') return newProject();
  if (project.version >= 2 && Array.isArray(project.scenes)) {
    if (!project.lib) project.lib = { images: {}, audio: {} };
    if (!project.lib.images) project.lib.images = {};
    if (!project.lib.audio) project.lib.audio = {};
    for (const s of project.scenes) {
      if (!s.camera) s.camera = { x: 640, y: 360, zoom: 1, keys: { x: [], y: [], zoom: [] } };
      if (!s.camera.keys) s.camera.keys = { x: [], y: [], zoom: [] };
      if (!s.parts) s.parts = [];
      if (!s.audio) s.audio = [];
      if (!s.bg) s.bg = { color: '#ffffff', image: null, mode: 'cover' };
    }
    return project;
  }
  const p = newProject();
  p.fps = project.fps || 24;
  p.lib = { images: (project.lib && project.lib.images) || {}, audio: (project.lib && project.lib.audio) || {} };
  const s = makeScene(project.name || 'Scene 1');
  s.frames = project.frames || 288;
  if (project.bg) s.bg = project.bg;
  if (project.camera) s.camera = project.camera;
  s.parts = project.parts || [];
  s.audio = project.audio || [];
  p.scenes = [s];
  return p;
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

export function extractSubtree(parts, rootId) {
  const root = parts.find(p => p.id === rootId);
  if (!root) return null;
  return [JSON.parse(JSON.stringify(root)), ...getDescendants(parts, rootId).map(p => JSON.parse(JSON.stringify(p)))];
}

export function insertSubtree(scene, data, dx = 24, dy = 18) {
  if (!data || !data.length) return null;
  const idMap = new Map();
  for (const p of data) idMap.set(p.id, uid());
  const clones = data.map((p, i) => ({
    ...p,
    id: idMap.get(p.id),
    parent: i === 0 ? p.parent : idMap.get(p.parent),
    x: p.x + dx,
    y: p.y + dy
  }));
  scene.parts.push(...clones);
  return clones[0];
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
  if (!a || !a.data) return 1;
  return a.data.length / a.sr / (clip.fx?.speed || 1);
}

export function textToBitmap(text, size = 64, color = '#111111', stroke = '#ffffff') {
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = `700 ${size}px Tahoma, Verdana, sans-serif`;
  c.width = Math.max(60, Math.ceil(ctx.measureText(text).width) + 40);
  c.height = Math.ceil(size * 1.5) + 20;
  ctx = c.getContext('2d');
  ctx.font = `700 ${size}px Tahoma, Verdana, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, size / 8);
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, c.width / 2, c.height / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, c.width / 2, c.height / 2);
  return c;
}
