import { worldMatrices, partValueAt, setPartKey } from '../core/state.js';
import { M, clamp, toDeg } from '../core/util.js';
import { selectionGeom, camTransform, buildAlphaMask } from '../core/render.js';

export function initStage(app) {
  const overlay = app.overlay;
  let drag = null;

  const canvasPt = (e) => {
    const rect = overlay.getBoundingClientRect();
    return [
      (e.clientX - rect.left) * (app.project.stageW / rect.width),
      (e.clientY - rect.top) * (app.project.stageH / rect.height)
    ];
  };
  const screenToStage = (X, Y) => {
    const { cx, cy, zoom } = camTransform(app.project, app.playhead);
    return [cx + (X - app.project.stageW / 2) / zoom, cy + (Y - app.project.stageH / 2) / zoom];
  };

  function hitPart(X, Y) {
    const [sx, sy] = screenToStage(X, Y);
    const f = app.playhead;
    const worlds = worldMatrices(app.project.parts, f);
    for (let i = app.project.parts.length - 1; i >= 0; i--) {
      const p = app.project.parts[i];
      if (!p.visible || p.lock || !p.images.length) continue;
      const w = worlds.get(p.id);
      const inv = M.invert(w);
      const [u, v] = M.apply(inv, sx, sy);
      const libId = p.images[Math.round(partValueAt(p, 'frame', f))] || p.images[0];
      const entry = app.project.lib.images[libId];
      if (!entry) continue;
      if (u < 0 || v < 0 || u >= entry.w || v >= entry.h) continue;
      const bmp = app.bitmaps.get(libId);
      if (!bmp) continue;
      const mask = buildAlphaMask(bmp, libId, app.alphaMasks);
      if (mask[Math.floor(u) + Math.floor(v) * entry.w] > 8) return p;
    }
    return null;
  }

  function writeCam(prop, v) {
    const cam = app.project.camera;
    if (app.autokey || app.recMotion) setPartKey(cam, prop, Math.round(app.playhead), v);
    else cam[prop] = v;
  }

  function writePart(p, prop, v) {
    if (app.autokey || app.recMotion) setPartKey(p, prop, Math.round(app.playhead), v);
    else p[prop] = v;
  }

  overlay.addEventListener('pointerdown', (e) => {
    if (app.recordingExport) return;
    overlay.setPointerCapture(e.pointerId);
    const [X, Y] = canvasPt(e);
    const f = app.playhead;

    if (app.selection && app.selection.type === 'part') {
      const g = selectionGeom(app.project, f, app.selection);
      if (g) {
        const near = (pt) => Math.hypot(pt[0] - X, pt[1] - Y) < 12;
        if (near(g.rot)) {
          drag = {
            mode: 'rot', part: g.part, piv: g.piv,
            a0: Math.atan2(Y - g.piv[1], X - g.piv[0]),
            rot0: partValueAt(g.part, 'rot', f), changed: {}
          };
          return;
        }
        if (near(g.scale)) {
          drag = {
            mode: 'scale', part: g.part, piv: g.piv,
            d0: Math.max(8, Math.hypot(X - g.piv[0], Y - g.piv[1])),
            sx0: partValueAt(g.part, 'sx', f),
            sy0: partValueAt(g.part, 'sy', f), changed: {}
          };
          return;
        }
      }
    }

    if (app.selection && app.selection.type === 'camera') {
      const { cx, cy, zoom } = camTransform(app.project, f);
      const [sx, sy] = screenToStage(X, Y);
      drag = { mode: 'cam', X, Y, cx0: cx, cy0: cy, zoom, S0: [sx, sy] };
      return;
    }

    const p = hitPart(X, Y);
    if (p) {
      app.select({ type: 'part', id: p.id });
      const worlds = worldMatrices(app.project.parts, f);
      const g = selectionGeom(app.project, f, app.selection, worlds);
      let pw = M.id();
      if (p.parent) {
        const parent = app.project.parts.find(q => q.id === p.parent);
        if (parent) pw = worlds.get(parent.id);
      }
      const det = pw.a * pw.d - pw.b * pw.c;
      drag = {
        mode: 'move', part: p, pw, det,
        pivW: [g.piv[0], g.piv[1]],
        S0: screenToStage(X, Y),
        x0: partValueAt(p, 'x', f), y0: partValueAt(p, 'y', f),
        rot0: partValueAt(p, 'rot', f),
        sx0: partValueAt(p, 'sx', f), sy0: partValueAt(p, 'sy', f),
        changed: {}
      };
    } else {
      app.select(null);
      drag = null;
    }
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [X, Y] = canvasPt(e);
    if (drag.mode === 'move') {
      const [sx1, sy1] = screenToStage(X, Y);
      const dx = sx1 - drag.S0[0], dy = sy1 - drag.S0[1];
      const tx = drag.pivW[0] + dx, ty = drag.pivW[1] + dy;
      const rx = tx - drag.pw.e, ry = ty - drag.pw.f;
      const nx = (drag.pw.d * rx - drag.pw.c * ry) / drag.det;
      const ny = (-drag.pw.b * rx + drag.pw.a * ry) / drag.det;
      drag.changed.x = nx;
      drag.changed.y = ny;
      writePart(drag.part, 'x', nx);
      writePart(drag.part, 'y', ny);
    } else if (drag.mode === 'rot') {
      const a1 = Math.atan2(Y - drag.piv[1], X - drag.piv[0]);
      const nr = drag.rot0 + toDeg(a1 - drag.a0);
      drag.changed.rot = nr;
      writePart(drag.part, 'rot', nr);
    } else if (drag.mode === 'scale') {
      const d1 = Math.max(8, Math.hypot(X - drag.piv[0], Y - drag.piv[1]));
      const s = d1 / drag.d0;
      drag.changed.sx = drag.sx0 * s;
      drag.changed.sy = drag.sy0 * s;
      writePart(drag.part, 'sx', drag.sx0 * s);
      writePart(drag.part, 'sy', drag.sy0 * s);
    } else if (drag.mode === 'cam') {
      writeCam('x', drag.cx0 - (X - drag.X) / drag.zoom);
      writeCam('y', drag.cy0 - (Y - drag.Y) / drag.zoom);
    }
    app.requestRender();
  });

  overlay.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.mode === 'cam') {
      app.commit('move camera');
    } else if (app.recMotion) {
      app.commit('record motion');
    } else if (app.autokey && Object.keys(drag.changed).length) {
      app.commit('move part');
    } else {
      app.refreshPanels();
    }
    drag = null;
  });

  overlay.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [X, Y] = canvasPt(e);
    const f = app.playhead;
    const { zoom } = camTransform(app.project, f);
    const z1 = clamp(zoom * Math.exp(-e.deltaY * 0.0012), 0.2, 5);
    const [sx, sy] = screenToStage(X, Y);
    writeCam('zoom', z1);
    writeCam('x', sx - (X - app.project.stageW / 2) / z1);
    writeCam('y', sy - (Y - app.project.stageH / 2) / z1);
    if (app.autokey) app.commit('zoom camera');
    else app.requestRender();
  }, { passive: false });
}
