import { cameraValueAt, partValueAt, worldMatrices } from './state.js';

export function drawBackground(ctx, project, bitmaps) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = project.bg.color;
  ctx.fillRect(0, 0, project.stageW, project.stageH);
  if (project.bg.image) {
    const bmp = bitmaps.get(project.bg.image);
    if (bmp) {
      const scale = project.bg.mode === 'cover'
        ? Math.max(project.stageW / bmp.width, project.stageH / bmp.height)
        : Math.min(project.stageW / bmp.width, project.stageH / bmp.height);
      const w = bmp.width * scale, h = bmp.height * scale;
      ctx.drawImage(bmp, (project.stageW - w) / 2, (project.stageH - h) / 2, w, h);
    }
  }
}

export function camTransform(project, f) {
  const cx = cameraValueAt(project.camera, 'x', f);
  const cy = cameraValueAt(project.camera, 'y', f);
  const zoom = cameraValueAt(project.camera, 'zoom', f);
  return { cx, cy, zoom };
}

export function drawParts(ctx, project, f, bitmaps) {
  const { cx, cy, zoom } = camTransform(project, f);
  const worlds = worldMatrices(project.parts, f);
  for (const p of project.parts) {
    if (!p.visible || p.opacity <= 0) continue;
    const fi = Math.round(partValueAt(p, 'frame', f));
    const libId = p.images[fi] || p.images[0];
    if (!libId) continue;
    const bmp = bitmaps.get(libId);
    if (!bmp) continue;
    const w = worlds.get(p.id);
    ctx.setTransform(
      w.a * zoom, w.b * zoom, w.c * zoom, w.d * zoom,
      (w.e - cx) * zoom + project.stageW / 2,
      (w.f - cy) * zoom + project.stageH / 2
    );
    ctx.globalAlpha = p.opacity;
    ctx.drawImage(bmp, 0, 0);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function selectionGeom(project, f, sel, worlds) {
  if (!sel || sel.type !== 'part') return null;
  const p = project.parts.find(q => q.id === sel.id);
  if (!p) return null;
  worlds = worlds || worldMatrices(project.parts, f);
  const w = worlds.get(p.id);
  const libId = p.images[0];
  const entry = libId && project.lib.images[libId];
  if (!entry || !w) return null;
  const { cx, cy, zoom } = camTransform(project, f);
  const toStage = (x, y) => {
    const wx = w.a * x + w.c * y + w.e;
    const wy = w.b * x + w.d * y + w.f;
    return [(wx - cx) * zoom + project.stageW / 2, (wy - cy) * zoom + project.stageH / 2];
  };
  const corners = [[0, 0], [entry.w, 0], [entry.w, entry.h], [0, entry.h]].map(([x, y]) => toStage(x, y));
  const piv = toStage(p.pivot.x, p.pivot.y);
  const rot = [corners[0][0] * 0.5 + corners[1][0] * 0.5, corners[0][1] * 0.5 + corners[1][1] * 0.5];
  rot[1] -= 34;
  const scale = [corners[2][0], corners[2][1]];
  return { part: p, w, corners, piv, rot, scale };
}

export function drawOverlay(ctx, project, f, sel, worlds) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, project.stageW, project.stageH);
  const g = selectionGeom(project, f, sel, worlds);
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
