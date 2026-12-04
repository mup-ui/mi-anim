import { clamp, el } from '../core/util.js';
import { clipDuration } from '../core/state.js';

const PXP = 6;
const NAME_W = 150;

const peaksCache = new WeakMap();

export function initTimeline(app) {
  const content = document.getElementById('tl-content');
  const ruler = document.getElementById('ruler');
  const rows = document.getElementById('rows');
  const playhead = document.getElementById('playhead');

  function contentW() {
    return Math.max(app.project.frames * PXP + 200, app.rowsScroll.clientWidth - NAME_W);
  }

  function drawRuler(w) {
    const dpr = window.devicePixelRatio || 1;
    ruler.width = w * dpr;
    ruler.height = 26 * dpr;
    ruler.style.width = w + 'px';
    const ctx = ruler.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#22262d';
    ctx.fillRect(0, 0, w, 26);
    ctx.strokeStyle = '#3a4150';
    ctx.fillStyle = '#8b93a1';
    ctx.font = '10px system-ui';
    const fps = app.project.fps;
    for (let f = 0; f <= app.project.frames; f++) {
      const x = f * PXP;
      const major = f % fps === 0;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, major ? 8 : 18);
      ctx.lineTo(x + 0.5, 26);
      ctx.stroke();
      if (major && PXP * fps > 24) ctx.fillText(String(f / fps), x + 3, 8);
    }
  }

  function peaks(clip) {
    if (peaksCache.has(clip)) return peaksCache.get(clip);
    const entry = app.project.lib.audio[clip.src];
    const w = 400;
    const buf = new Float32Array(w * 2);
    if (entry) {
      const d = entry.data;
      const step = Math.max(1, Math.floor(d.length / w));
      for (let i = 0; i < w; i++) {
        let mn = 0, mx = 0;
        for (let j = i * step; j < Math.min(d.length, (i + 1) * step); j += 16) {
          if (d[j] < mn) mn = d[j];
          if (d[j] > mx) mx = d[j];
        }
        buf[i * 2] = mn;
        buf[i * 2 + 1] = mx;
      }
    }
    peaksCache.set(clip, buf);
    return buf;
  }

  function drawWave(cv, clip, w) {
    cv.width = w;
    cv.height = 18;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#5b7fb8';
    const p = peaks(clip);
    const mid = 9;
    for (let x = 0; x < w; x++) {
      const i = Math.min(399, Math.floor(x / w * 400));
      const mn = p[i * 2] * mid, mx = p[i * 2 + 1] * mid;
      ctx.fillRect(x, mid - mx, 1, Math.max(1, mx - mn));
    }
  }

  function keyDot(part, prop, k) {
    const d = el('div', {
      class: 'key-dot' + (prop === 'frame' ? ' vis' : ''),
      style: `left:${k.f * PXP - 4.5}px`,
      title: `${prop} @ frame ${k.f}`
    });
    if (app.selectedKey && app.selectedKey.partId === part.id && app.selectedKey.prop === prop && app.selectedKey.f === k.f) {
      d.classList.add('sel');
    }
    d.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      d.setPointerCapture(e.pointerId);
      app.select({ type: 'part', id: part.id });
      app.selectedKey = { partId: part.id, prop, f: k.f };
      const grab = e.offsetX;
      const move = (ev) => {
        const rect = d.parentElement.getBoundingClientRect();
        const nf = clamp(Math.round((ev.clientX - rect.left - grab + 4.5) / PXP), 0, app.project.frames);
        if (nf !== k.f) {
          const arr = part.keys[prop];
          arr.splice(arr.indexOf(k), 1);
          k.f = nf;
          arr.push(k);
          arr.sort((a, b) => a.f - b.f);
          d.style.left = k.f * PXP - 4.5 + 'px';
          app.requestRender();
        }
      };
      const up = () => {
        d.removeEventListener('pointermove', move);
        d.removeEventListener('pointerup', up);
        app.selectedKey.f = k.f;
        app.commit('move key');
      };
      d.addEventListener('pointermove', move);
      d.addEventListener('pointerup', up);
    });
    return d;
  }

  function buildPartRow(part, depth) {
    const track = el('div', { class: 'row-track' });
    for (const prop of Object.keys(part.keys)) {
      for (const k of part.keys[prop]) track.append(keyDot(part, prop, k));
    }
    const name = el('div', {
      class: 'row-name' + (app.selection && app.selection.type === 'part' && app.selection.id === part.id ? ' sel' : ''),
      style: `padding-left:${6 + depth * 12}px`
    }, part.name);
    name.addEventListener('click', () => {
      app.select({ type: 'part', id: part.id });
      app.selectedKey = null;
    });
    return el('div', { class: 'row-line' }, name, track);
  }

  function buildAudioRow() {
    const track = el('div', { class: 'row-track' });
    for (const clip of app.project.audio) {
      const dur = clipDuration(clip, app.project.lib);
      const w = Math.max(20, dur * app.project.fps * PXP);
      const cv = el('canvas');
      const box = el('div', {
        class: 'audio-clip' + (app.selection && app.selection.type === 'audio' && app.selection.id === clip.id ? ' sel' : ''),
        style: `left:${clip.start * PXP}px;width:${w}px`
      }, cv);
      drawWave(cv, clip, w);
      box.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        box.setPointerCapture(e.pointerId);
        app.select({ type: 'audio', id: clip.id });
        app.selectedKey = null;
        const grab = e.offsetX;
        const move = (ev) => {
          const rect = box.parentElement.getBoundingClientRect();
          clip.start = clamp(Math.round((ev.clientX - rect.left - grab) / PXP), 0, app.project.frames - 1);
          box.style.left = clip.start * PXP + 'px';
          app.requestRender();
        };
        const up = () => {
          box.removeEventListener('pointermove', move);
          box.removeEventListener('pointerup', up);
          app.commit('move audio');
        };
        box.addEventListener('pointermove', move);
        box.addEventListener('pointerup', up);
      });
      track.append(box);
    }
    const name = el('div', { class: 'row-name' }, 'Audio');
    return el('div', { class: 'row-line' }, name, track);
  }

  function depthOf(part) {
    let d = 0, cur = part;
    const byId = new Map(app.project.parts.map(p => [p.id, p]));
    while (cur.parent && byId.has(cur.parent) && d < 20) {
      cur = byId.get(cur.parent);
      d++;
    }
    return d;
  }

  app.refreshTimeline = () => {
    const w = contentW();
    drawRuler(w);
    rows.innerHTML = '';
    rows.append(buildAudioRow());
    for (const p of app.project.parts) rows.append(buildPartRow(p, depthOf(p)));
    playhead.style.height = rows.scrollHeight + 26 + 'px';
    app.updatePlayhead();
  };

  app.updatePlayhead = () => {
    playhead.style.left = NAME_W + app.playhead * PXP + 'px';
    document.getElementById('frame-label').textContent =
      `frame ${Math.floor(app.playhead)} / ${app.project.frames}`;
  };

  const seekFromEvent = (e) => {
    const rect = ruler.getBoundingClientRect();
    const f = clamp(Math.round((e.clientX - rect.left) / PXP), 0, app.project.frames);
    app.seek(f);
  };
  ruler.addEventListener('pointerdown', (e) => {
    ruler.setPointerCapture(e.pointerId);
    seekFromEvent(e);
    const move = (ev) => seekFromEvent(ev);
    const up = () => {
      ruler.removeEventListener('pointermove', move);
      ruler.removeEventListener('pointerup', up);
    };
    ruler.addEventListener('pointermove', move);
    ruler.addEventListener('pointerup', up);
  });

  const onScroll = () => {};
  app.rowsScroll.addEventListener('scroll', onScroll);
}
