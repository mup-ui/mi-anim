import { setPartKey, partValueAt, cameraValueAt, getDescendants, getScene } from './state.js';

export function makeApi(app) {
  const scene = () => getScene(app.project);
  const lib = () => app.project.lib;
  return {
    get project() { return app.project; },
    get scene() { return scene(); },
    get lib() { return lib(); },
    playhead: () => Math.round(app.playhead),
    fps: () => app.project.fps,
    selectedPart() {
      const s = app.selection;
      if (!s || s.type !== 'part') return null;
      return scene().parts.find(p => p.id === s.id) || null;
    },
    select(id) { app.select({ type: 'part', id }); },
    setKey(part, prop, frame, value) { setPartKey(part, prop, Math.round(frame), value); },
    getKey(part, prop, frame) { return partValueAt(part, prop, Math.round(frame)); },
    clearTrack(part, prop) { part.keys[prop] = []; },
    commit(label) { app.commit(label || 'plugin'); },
    alert(msg) { alert(msg); },

    ramp(part, prop, { from, to, start, frames } = {}) {
      const s = start ?? this.playhead();
      const n = frames ?? 24;
      this.clearTrack(part, prop);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        this.setKey(part, prop, s + i, from + (to - from) * t);
      }
    },
    oscillate(part, prop, { amp, cycles, start, frames, base } = {}) {
      const s = start ?? this.playhead();
      const n = frames ?? 24;
      const c = cycles ?? 2;
      const b = base ?? this.getKey(part, prop, s);
      this.clearTrack(part, prop);
      for (let i = 0; i <= n; i++) {
        const v = b + amp * Math.sin(2 * Math.PI * c * (i / n));
        this.setKey(part, prop, s + i, v);
      }
    },
    bounceY(part, { height = 120, bounces = 3, start, frames } = {}) {
      const s = start ?? this.playhead();
      const n = frames ?? 36;
      const base = this.getKey(part, 'y', s);
      this.clearTrack(part, 'y');
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const wave = Math.abs(Math.sin(Math.PI * bounces * t));
        const decay = 1 - t * 0.4;
        this.setKey(part, 'y', s + i, base - height * wave * decay);
      }
    },
    subtreeRoot(part) { return part; },
    descendants(part) { return getDescendants(scene().parts, part.id); },
    moveCamera({ from, to, start, frames } = {}) {
      const cam = scene().camera;
      const s = start ?? this.playhead();
      const n = frames ?? 48;
      for (const prop of ['x', 'y', 'zoom']) cam.keys[prop] = [];
      const f0 = { x: from?.x ?? cameraValueAt(cam, 'x', s), y: from?.y ?? cameraValueAt(cam, 'y', s), zoom: from?.zoom ?? cameraValueAt(cam, 'zoom', s) };
      const f1 = { x: to?.x ?? f0.x, y: to?.y ?? f0.y, zoom: to?.zoom ?? f0.zoom };
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        setPartKey(cam, 'x', s + i, f0.x + (f1.x - f0.x) * t);
        setPartKey(cam, 'y', s + i, f0.y + (f1.y - f0.y) * t);
        setPartKey(cam, 'zoom', s + i, f0.zoom + (f1.zoom - f0.zoom) * t);
      }
    }
  };
}

export const BUILTIN_PLUGINS = [
  {
    name: 'Spin (selected part)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select a part first.');
      const s = api.playhead();
      const base = api.getKey(p, 'rot', s);
      api.ramp(p, 'rot', { from: base, to: base + 360, frames: Math.min(24, api.scene.frames - s) });
      api.commit('Spin');
    }
  },
  {
    name: 'Bounce (selected part)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select a part first.');
      api.bounceY(p, { height: 140, bounces: 3, frames: Math.min(36, api.scene.frames - api.playhead()) });
      api.commit('Bounce');
    }
  },
  {
    name: 'Shake (selected part)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select a part first.');
      api.oscillate(p, 'x', { amp: 10, cycles: 8, frames: Math.min(16, api.scene.frames - api.playhead()) });
      api.commit('Shake');
    }
  },
  {
    name: 'Nod (selected part)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select a part first (the head works well).');
      api.oscillate(p, 'rot', { amp: 12, cycles: 2, frames: Math.min(24, api.scene.frames - api.playhead()) });
      api.commit('Nod');
    }
  },
  {
    name: 'Wave (selected part)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select a part first (an arm works well).');
      api.oscillate(p, 'rot', { amp: 30, cycles: 3, frames: Math.min(30, api.scene.frames - api.playhead()) });
      api.commit('Wave');
    }
  },
  {
    name: 'Blink loop (selected eyes)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select the eyes part first.');
      if (p.images.length < 2) return api.alert('This part needs 2 shapes (open + closed).');
      api.clearTrack(p, 'frame');
      for (let f = 0; f < api.scene.frames; f += 48) {
        api.setKey(p, 'frame', f, 0);
        api.setKey(p, 'frame', f + 46, 1);
        api.setKey(p, 'frame', f + 48, 0);
      }
      api.commit('Blink loop');
    }
  },
  {
    name: 'Walk cycle (selected puppet)',
    run: (api) => {
      const root = api.selectedPart();
      if (!root) return api.alert('Select any part of the puppet first.');
      const scene = api.scene;
      const kids = getDescendants(scene.parts, root.id).concat([root]);
      const find = (needle) => kids.find(p => p.name.toLowerCase().includes(needle));
      const legL = find('leg l'), legR = find('leg r'), armL = find('arm l'), armR = find('arm r'), body = find('body');
      if (!legL || !legR) return api.alert('Could not find leg parts. Use the built-in puppet.');
      const s = api.playhead();
      const n = 24;
      const swing = (part, phase, amp) => {
        if (!part) return;
        const base = api.getKey(part, 'rot', s);
        api.clearTrack(part, 'rot');
        for (let i = 0; i <= n; i++) {
          api.setKey(part, 'rot', s + i, base + amp * Math.sin(2 * Math.PI * (i / n) + phase));
        }
      };
      swing(legL, 0, 28);
      swing(legR, Math.PI, 28);
      swing(armL, Math.PI, 20);
      swing(armR, 0, 20);
      if (body) {
        const baseY = api.getKey(body, 'y', s);
        api.clearTrack(body, 'y');
        for (let i = 0; i <= n * 2; i++) {
          api.setKey(body, 'y', s + i, baseY - 6 + 6 * Math.abs(Math.sin(2 * Math.PI * (i / (n * 2)))));
        }
      }
      api.commit('Walk cycle');
    }
  },
  {
    name: 'Camera: slow zoom in',
    run: (api) => {
      api.moveCamera({ to: { zoom: api.getKey(api.scene.camera, 'zoom', api.playhead()) * 1.5 }, frames: Math.min(96, api.scene.frames - api.playhead()) });
      api.commit('Camera zoom in');
    }
  },
  {
    name: 'Fade out (selected part)',
    run: (api) => {
      const p = api.selectedPart();
      if (!p) return api.alert('Select a part first.');
      const s = api.playhead();
      const n = Math.min(36, api.scene.frames - s);
      p.opacity = 1;
      api.clearTrack(p, 'opacity');
      for (let i = 0; i <= n; i++) {
        setPartKey(p, 'opacity', s + i, 1 - i / n);
      }
      api.commit('Fade out');
    }
  }
];

export function runLoadedPlugin(app, code) {
  const api = makeApi(app);
  const fn = new Function('api', 'scene', 'parts', code);
  fn(api, api.scene, api.scene.parts);
  app.commit('plugin');
}
