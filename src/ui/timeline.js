import { clamp, el, textPrompt } from '../core/util.js';
import { clipDuration, getScene } from '../core/state.js';

const PXP = 8;
const RULER_H = 24;
const ROW_H = 22;

export function initTimeline(app) {
  const canvas = document.getElementById('tl-canvas');
  const ctx = canvas.getContext('2d');
  const layersEl = document.getElementById('layers');
  const tabsEl = document.getElementById('scene-tabs');
  const scrollEl = document.getElementById('tl-right');

  let state = null;

  function contentW() {
    return Math.max(app.scene().frames * PXP + 60, scrollEl.clientWidth);
  }

  function rowList() {
    const scene = app.scene();
    const rows = scene.parts.map(p => ({ kind: 'part', part: p, depth: depthOf(scene, p) }));
    rows.push({ kind: 'audio' });
    return rows;
  }

  function depthOf(scene, part) {
    let d = 0, cur = part;
    const byId = new Map(scene.parts.map(p => [p.id, p]));
    while (cur.parent && byId.has(cur.parent) && d < 20) {
      cur = byId.get(cur.parent);
      d++;
    }
    return d;
  }

  function buildLayers() {
    layersEl.innerHTML = '';
    for (const r of rowList()) {
      if (r.kind === 'audio') {
        const row = el('div', { class: 'layer-row audio-row' + (app.selection?.type === 'audio' ? ' sel' : '') },
          el('span', { class: 'lw off' }, ' '),
          el('span', { class: 'lw off' }, ' '),
          el('span', { class: 'lname' }, 'Audio'));
        layersEl.append(row);
        continue;
      }
      const p = r.part;
      const eye = el('span', { class: 'lw' + (p.visible ? '' : ' off'), title: 'Show/hide' }, p.visible ? '\u25cf' : '\u25cb');
      eye.addEventListener('click', (e) => {
        e.stopPropagation();
        p.visible = !p.visible;
        app.requestRender();
        app.commit('visibility');
      });
      const lock = el('span', { class: 'lw' + (p.lock ? ' off' : ''), title: 'Lock/unlock' }, p.lock ? '\u25a0' : '\u25a1');
      lock.addEventListener('click', (e) => {
        e.stopPropagation();
        p.lock = !p.lock;
        app.commit('lock');
      });
      const row = el('div', {
        class: 'layer-row' + (app.selection?.type === 'part' && app.selection.id === p.id ? ' sel' : ''),
        style: `padding-left:${6 + r.depth * 12}px`
      }, eye, lock, el('span', { class: 'lname' }, p.name));
      row.addEventListener('click', () => app.select({ type: 'part', id: p.id }));
      layersEl.append(row);
    }
  }

  function buildSceneTabs() {
    tabsEl.innerHTML = '';
    app.project.scenes.forEach((s, i) => {
      const t = el('span', { class: 'scene-tab' + (i === app.project.activeScene ? ' on' : '') }, s.name);
      t.addEventListener('click', () => app.switchScene(i));
      t.addEventListener('dblclick', async () => {
        const name = await textPrompt('Scene name:', s.name);
        if (name) { s.name = name; app.commit('rename scene'); }
      });
      tabsEl.append(t);
    });
    tabsEl.append(el('span', { class: 'scene-tab add', title: 'New scene', onclick: () => app.addScene() }, '+'));
  }

  function draw() {
    const scene = app.scene();
    const rows = rowList();
    const W = contentW();
    const H = RULER_H + rows.length * ROW_H;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#efedea';
    ctx.fillRect(0, 0, W, H);

    ctx.font = '10px Tahoma';
    for (let fr = 0; fr <= scene.frames; fr++) {
      const x = fr * PXP;
      ctx.strokeStyle = '#b3afa8';
      ctx.beginPath();
      ctx.moveTo(x + 0.5, fr % app.project.fps === 0 ? 6 : 16);
      ctx.lineTo(x + 0.5, RULER_H);
      ctx.stroke();
      if (fr % 12 === 0) {
        ctx.fillStyle = '#666';
        ctx.fillText(String(fr), x + 2, 10);
      }
      ctx.strokeStyle = (fr % app.project.fps === 0) ? '#d0cdc8' : '#e6e3df';
      ctx.beginPath();
      ctx.moveTo(x + 0.5, RULER_H);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    ctx.strokeStyle = '#8a8a8a';
    ctx.beginPath();
    ctx.moveTo(0, RULER_H + 0.5);
    ctx.lineTo(W, RULER_H + 0.5);
    ctx.stroke();

    rows.forEach((r, ri) => {
      const y = RULER_H + ri * ROW_H;
      if (r.kind === 'part') {
        const selRow = app.selection?.type === 'part' && app.selection.id === r.part.id;
        if (selRow) {
          ctx.fillStyle = 'rgba(180,178,240,0.25)';
          ctx.fillRect(0, y, W, ROW_H);
        }
        const keysByF = new Map();
        for (const prop of Object.keys(r.part.keys)) {
          for (const k of r.part.keys[prop]) {
            const e = keysByF.get(k.f) || { t: false, s: false };
            if (prop === 'frame') e.s = true; else e.t = true;
            keysByF.set(k.f, e);
          }
        }
        const fs = [...keysByF.keys()].sort((a, b) => a - b);
        for (let i = 0; i + 1 < fs.length; i++) {
          if (keysByF.get(fs[i]).t && keysByF.get(fs[i + 1]).t) {
            ctx.strokeStyle = '#d8a017';
            ctx.beginPath();
            ctx.moveTo(fs[i] * PXP + 4, y + ROW_H / 2);
            ctx.lineTo(fs[i + 1] * PXP + 4, y + ROW_H / 2);
            ctx.stroke();
          }
        }
        for (const [f, e] of keysByF) {
          const x = f * PXP + 4;
          const cy = y + ROW_H / 2;
          if (e.t) {
            ctx.fillStyle = '#e8a013';
            ctx.beginPath();
            ctx.moveTo(x, cy - 5);
            ctx.lineTo(x + 5, cy);
            ctx.lineTo(x, cy + 5);
            ctx.lineTo(x - 5, cy);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#7a5300';
            ctx.stroke();
          }
          if (e.s) {
            ctx.fillStyle = '#2e8b40';
            ctx.beginPath();
            ctx.arc(x, cy + (e.t ? 7 : 0), 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (app.tlSel && app.tlSel.partId === r.part.id) {
          const x = app.tlSel.f * PXP + 4;
          const cy = y + ROW_H / 2;
          ctx.strokeStyle = '#2b5797';
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 7, cy - 9, 14, 18);
          ctx.lineWidth = 1;
        }
      } else {
        for (const clip of scene.audio) {
          const dur = clipDuration(clip, app.project.lib);
          const x = clip.start * PXP;
          const w = Math.max(16, dur * app.project.fps * PXP);
          const selClip = app.selection?.type === 'audio' && app.selection.id === clip.id;
          ctx.fillStyle = selClip ? '#2b5797' : '#7d9cc4';
          ctx.beginPath();
          ctx.roundRect(x + 1, y + 3, w - 2, ROW_H - 6, 3);
          ctx.fill();
          const entry = app.project.lib.audio[clip.src];
          if (entry && entry.data) {
            ctx.strokeStyle = selClip ? '#cfe0f5' : '#48688f';
            ctx.beginPath();
            const n = Math.max(2, Math.floor(w) - 4);
            const step = Math.max(1, Math.floor(entry.data.length / n / 8));
            for (let px = 0; px < n; px += 2) {
              const i0 = Math.floor((px / n) * entry.data.length);
              let mn = 0, mx = 0;
              for (let j = i0; j < Math.min(entry.data.length, i0 + step * 8); j += 8) {
                if (entry.data[j] < mn) mn = entry.data[j];
                if (entry.data[j] > mx) mx = entry.data[j];
              }
              ctx.moveTo(x + 2 + px, y + ROW_H / 2 - mx * (ROW_H / 2 - 4));
              ctx.lineTo(x + 2 + px, y + ROW_H / 2 - mn * (ROW_H / 2 - 4));
            }
            ctx.stroke();
          }
        }
      }
    });

    const px = app.playhead * PXP;
    ctx.fillStyle = '#c0262b';
    ctx.fillRect(px - 0.5, 0, 1.5, H);
    ctx.beginPath();
    ctx.moveTo(px - 5, 0);
    ctx.lineTo(px + 5, 0);
    ctx.lineTo(px, 9);
    ctx.closePath();
    ctx.fill();
    state = { rows, W, H };
  }

  app.refreshTimeline = () => {
    buildLayers();
    buildSceneTabs();
    draw();
    app.updatePlayhead();
  };

  app.updatePlayhead = () => {
    document.getElementById('frame-label').textContent =
      `frame ${Math.floor(app.playhead)} / ${app.scene().frames}   [${app.scene().name}]`;
    draw();
    const px = app.playhead * PXP;
    if (px < scrollEl.scrollLeft + 40 || px > scrollEl.scrollLeft + scrollEl.clientWidth - 40) {
      scrollEl.scrollLeft = Math.max(0, px - scrollEl.clientWidth / 2);
    }
  };

  const frameAt = (e) => {
    const rect = canvas.getBoundingClientRect();
    return clamp(Math.round((e.clientX - rect.left) / PXP), 0, app.scene().frames);
  };
  const rowAt = (e) => {
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    if (y < RULER_H) return -1;
    const ri = Math.floor((y - RULER_H) / ROW_H);
    const rows = state ? state.rows : rowList();
    return ri >= 0 && ri < rows.length ? rows[ri] : null;
  };
  const keyAt = (row, f) => {
    for (const prop of Object.keys(row.part.keys)) {
      if (row.part.keys[prop].some(k => k.f === f)) return true;
    }
    return false;
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    canvas.setPointerCapture(e.pointerId);
    const f = frameAt(e);
    const row = rowAt(e);
    if (row === -1 || !row) {
      app.seek(f);
      const move = (ev) => app.seek(frameAt(ev));
      const up = () => {
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
      return;
    }
    if (row.kind === 'audio') {
      const scene = app.scene();
      const hit = scene.audio.find(c => f >= c.start && f < c.start + clipDuration(c, app.project.lib) * app.project.fps);
      if (hit) {
        app.select({ type: 'audio', id: hit.id });
        const grab = f - hit.start;
        const move = (ev) => {
          hit.start = clamp(frameAt(ev) - grab, 0, scene.frames - 1);
          app.requestRender();
          draw();
        };
        const up = () => {
          canvas.removeEventListener('pointermove', move);
          canvas.removeEventListener('pointerup', up);
          app.commit('move audio');
        };
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', up);
      } else {
        app.select(null);
      }
      return;
    }
    app.select({ type: 'part', id: row.part.id });
    if (keyAt(row, f)) {
      app.tlSel = { partId: row.part.id, f };
      const orig = JSON.parse(JSON.stringify(row.part.keys));
      const applyShift = (delta) => {
        const keys = JSON.parse(JSON.stringify(orig));
        for (const prop of Object.keys(keys)) {
          for (const k of keys[prop]) {
            if (k.f === f) k.f = clamp(k.f + delta, 0, app.scene().frames);
          }
          keys[prop].sort((a, b) => a.f - b.f);
        }
        row.part.keys = keys;
        app.tlSel.f = clamp(f + delta, 0, app.scene().frames);
        app.requestRender();
        draw();
      };
      const startX = e.clientX;
      const move = (ev) => applyShift(Math.round((ev.clientX - startX) / PXP));
      const up = () => {
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        app.commit('move keyframe');
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
    } else {
      app.tlSel = null;
      app.seek(f);
    }
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const f = frameAt(e);
    const row = rowAt(e);
    if (!row || row === -1) return;
    const items = [];
    if (row.kind === 'part') {
      app.select({ type: 'part', id: row.part.id });
      items.push(
        { label: 'Key pose at frame ' + f, act: () => { app.seek(f); app.keyPose(row.part); } },
        { label: 'Delete keyframe at ' + f, act: () => {
            for (const prop of Object.keys(row.part.keys)) {
              row.part.keys[prop] = row.part.keys[prop].filter(k => k.f !== f);
            }
            app.tlSel = null;
            app.commit('delete keyframe');
          } },
        { label: 'Clear all keys on layer', act: () => {
            for (const prop of Object.keys(row.part.keys)) row.part.keys[prop] = [];
            app.commit('clear keys');
          } }
      );
    } else {
      const scene = app.scene();
      const hit = scene.audio.find(c => f >= c.start && f < c.start + clipDuration(c, app.project.lib) * app.project.fps);
      if (hit) items.push({ label: 'Delete audio clip', act: () => {
        scene.audio = scene.audio.filter(c => c.id !== hit.id);
        app.select(null);
        app.commit('delete audio');
      } });
    }
    if (items.length) openContextMenu(e.clientX, e.clientY, items);
  });

  function openContextMenu(x, y, items) {
    closeContextMenu();
    const drop = el('div', { class: 'menu-drop', id: 'ctx-menu' });
    for (const it of items) {
      drop.append(el('div', { class: 'menu-item', onclick: () => { closeContextMenu(); it.act(); } }, it.label));
    }
    drop.style.left = Math.min(x, window.innerWidth - 220) + 'px';
    drop.style.top = Math.min(y, window.innerHeight - 40 - items.length * 24) + 'px';
    document.body.append(drop);
    setTimeout(() => document.addEventListener('pointerdown', closeContextMenu, { once: true }), 0);
  }
  function closeContextMenu() {
    const old = document.getElementById('ctx-menu');
    if (old) old.remove();
  }

  scrollEl.addEventListener('scroll', () => {
    layersEl.scrollTop = scrollEl.scrollTop;
  });
  layersEl.addEventListener('scroll', () => {
    scrollEl.scrollTop = layersEl.scrollTop;
  });
}
