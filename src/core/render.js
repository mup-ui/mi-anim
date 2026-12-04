import { cameraValueAt, partValueAt, worldMatrices } from './state.js';

export const DEFAULT_VIEW = { zoom: 1, panX: 0, panY: 0 };

export function totalTransform(scene, f, view = DEFAULT_VIEW) {
  const cx = cameraValueAt(scene.camera, 'x', f) + view.panX;
  const cy = cameraValueAt(scene.camera, 'y', f) + view.panY;
  const zoom = cameraValueAt(scene.camera, 'zoom', f) * view.zoom;
  return { cx, cy, zoom };
}

export function drawBackground(ctx, scene, bitmaps) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = scene.bg.color;
  ctx.fillRect(0, 0, scene.stageW || 1280, scene.stageH || 720);
  if (scene.bg.image) {
    const bmp = bitmaps.get(scene.bg.image);
    if (bmp) {
      const W = scene.stageW || 1280, H = scene.stageH || 720;
      const scale = scene.bg.mode === 'cover'
        ? Math.max(W / bmp.width, H / bmp.height)
        : Math.min(W / bmp.width, H / bmp.height);
      const w = bmp.width * scale, h = bmp.height * scale;
      ctx.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
    }
  }
}

export function drawParts(ctx, scene, f, bitmaps, view = DEFAULT_VIEW, forcedAlpha = null) {
  const W = scene.stageW || 1280, H = scene.stageH || 720;
  const { cx, cy, zoom } = totalTransform(scene, f, view);
  const worlds = worldMatrices(scene.parts, f);
  for (const p of scene.parts) {
    if (!p.visible || partValueAt(p, 'opacity', f) <= 0) continue;
    const fi = Math.round(partValueAt(p, 'frame', f));
    const libId = p.images[fi] || p.images[0];
    if (!libId) continue;
    const bmp = bitmaps.get(libId);
    if (!bmp) continue;
    const w = worlds.get(p.id);
    ctx.setTransform(
      w.a * zoom, w.b * zoom, w.c * zoom, w.d * zoom,
      (w.e - cx) * zoom + W / 2,
      (w.f - cy) * zoom + H / 2
    );
    ctx.globalAlpha = (forcedAlpha ?? 1) * partValueAt(p, 'opacity', f);
    ctx.drawImage(bmp, 0, 0);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function selectionGeom(scene, lib, f, sel, worlds, view = DEFAULT_VIEW) {
  if (!sel || sel.type !== 'part') return null;
  const p = scene.parts.find(q => q.id === sel.id);
  if (!p) return null;
  worlds = worlds || worldMatrices(scene.parts, f);
  const w = worlds.get(p.id);
  const libId = p.images[0];
  const entry = libId && lib ? lib.images[libId] : null;
  if (!entry || !w) return null;
  const W = scene.stageW || 1280, H = scene.stageH || 720;
  const { cx, cy, zoom } = totalTransform(scene, f, view);
  const toScreen = (x, y) => {
    const wx = w.a * x + w.c * y + w.e;
    const wy = w.b * x + w.d * y + w.f;
    return [(wx - cx) * zoom + W / 2, (wy - cy) * zoom + H / 2];
  };
  const corners = [[0, 0], [entry.w, 0], [entry.w, entry.h], [0, entry.h]].map(([x, y]) => toScreen(x, y));
  const piv = toScreen(p.pivot.x, p.pivot.y);
  const rot = [corners[0][0] * 0.5 + corners[1][0] * 0.5, corners[0][1] * 0.5 + corners[1][1] * 0.5];
  rot[1] -= 34;
  const scale = [corners[2][0], corners[2][1]];
  return { part: p, w, corners, piv, rot, scale };
}

export function drawOverlay(ctx, scene, lib, f, sel, worlds, view = DEFAULT_VIEW) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, scene.stageW || 1280, scene.stageH || 720);
  const g = selectionGeom(scene, lib, f, sel, worlds, view);
  if (!g) return;
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  g.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(g.piv[0], g.piv[1], 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(g.piv[0], g.piv[1]);
  ctx.lineTo(g.rot[0], g.rot[1]);
  ctx.stroke();
  ctx.fillStyle = '#ff7043';
  ctx.beginPath();
  ctx.arc(g.rot[0], g.rot[1], 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4fc3f7';
  ctx.strokeStyle = '#0b3d91';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.rect(g.scale[0] - 7, g.scale[1] - 7, 14, 14);
  ctx.fill();
  ctx.stroke();
}

export function buildAlphaMask(bitmap, libId, cache) {
  if (cache.has(libId)) return cache.get(libId);
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const mask = new Uint8Array(bitmap.width * bitmap.height);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3];
  cache.set(libId, mask);
  return mask;
}
