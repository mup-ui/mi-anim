import {
  newProject, makeScene, makePart, serializeProject, deserializeProject, migrate,
  addLibImage, ensureBitmap, setPartKey, partValueAt, getScene, worldMatrices,
  getDescendants, extractSubtree, insertSubtree, textToBitmap
} from './core/state.js';
import { addDefaultPuppet, duplicateSubtree } from './core/puppet.js';
import { drawBackground, drawParts, drawOverlay } from './core/render.js';
import { Engine } from './audio/engine.js';
import { initStage } from './ui/stage.js';
import { initTimeline } from './ui/timeline.js';
import { initEditor } from './ui/editor.js';
import { initPanels } from './ui/panels.js';
import { initTools } from './ui/tools.js';
import { initMenubar } from './ui/menubar.js';
import { BUILTIN_PLUGINS, makeApi } from './core/plugins.js';
import { el, download, uid, clamp, textPrompt } from './core/util.js';

const stage = document.getElementById('stage');
const overlay = document.getElementById('overlay');
const sctx = stage.getContext('2d');
const octx = overlay.getContext('2d');

const app = {
  project: null,
  engine: new Engine(),
  bitmaps: new Map(),
  alphaMasks: new Map(),
  playhead: 0,
  playing: false,
  loop: true,
  autokey: false,
  recMotion: false,
  selection: null,
  tlSel: null,
  view: { zoom: 1, panX: 0, panY: 0 },
  tool: 'select',
  drawColor: '#111111',
  onion: false,
  dirty: true,
  recordingExport: false,
  rec: null,
  monitorOn: false,
  stage,
  overlay,

  scene() { return getScene(this.project); },

  requestRender() { this.dirty = true; },

  currentFrame(p, prop) { return partValueAt(p, prop, Math.round(this.playhead)); },

  selectedPart() {
    const s = this.selection;
    if (!s || s.type !== 'part') return null;
    return this.scene().parts.find(p => p.id === s.id) || null;
  },

  setTool(t) {
    this.tool = t;
    overlay.style.cursor = t === 'hand' ? 'grab' : (t === 'text' ? 'text' : 'default');
    if (this.markTools) this.markTools();
  },

  select(sel) {
    this.selection = sel;
    this.tlSel = null;
    document.getElementById('stage-box').classList.toggle('sel-cam', !!sel && sel.type === 'camera');
    this.refreshTimeline();
    this.refreshPanels();
    this.requestRender();
  },

  async ensureBitmaps() {
    const jobs = [];
    for (const id of Object.keys(this.project.lib.images)) {
      jobs.push(ensureBitmap(this.bitmaps, id, this.project.lib.images));
    }
    await Promise.all(jobs).catch(() => {});
    this.requestRender();
  },

  invalidateBitmap(id) { this.bitmaps.delete(id); this.ensureBitmaps(); },

  addLibImage(name, bmp) { return addLibImage(this.project, name, bmp); },

  openEditor(part, frameIdx) {
    this.editor.openEditor(this.project, part, frameIdx, (pivot, p) => {
      if (pivot) p.pivot = { ...pivot };
      this.commit('edit drawing');
    });
  },

  keyPose(obj) {
    const f = Math.round(this.playhead);
    const isCam = this.scene().camera === obj;
    const props = isCam ? ['x', 'y', 'zoom'] : ['x', 'y', 'rot', 'sx', 'sy', 'opacity'];
    for (const prop of props) {
      const v = partValueAt(obj, prop, f);
      setPartKey(obj, prop, f, v);
    }
    this.commit(isCam ? 'key camera' : 'key pose');
  },

  copySelection() {
    const p = this.selectedPart();
    if (!p) return;
    clipboard = extractSubtree(this.scene().parts, p.id);
  },

  pasteSelection() {
    if (!clipboard) return;
    const root = insertSubtree(this.scene(), clipboard);
    this.select({ type: 'part', id: root.id });
    this.commit('paste');
  },

  duplicateSelection() {
    const p = this.selectedPart();
    if (!p) return;
    const clones = duplicateSubtree(this.scene(), p.id, (n) => n + ' copy');
    this.select({ type: 'part', id: clones[0].id });
    this.commit('duplicate');
  },

  deletePart(p) {
    const scene = this.scene();
    const subs = getDescendants(scene.parts, p.id);
    scene.parts = scene.parts.filter(q => q.id !== p.id && !subs.some(s => s.id === q.id));
    this.select(null);
    this.commit('delete part');
  },

  seek(f) {
    this.playhead = clamp(f, 0, this.scene().frames);
    if (this.playing) this.engine.play(this.project, this.scene(), Math.round(this.playhead), null);
    this.updatePlayhead();
    if (!this.playing) this.refreshPanels();
    this.requestRender();
  },

  play() {
    if (this.playing) return;
    this.engine.ensure().then(() => {
      this.playing = true;
      this.syncTransport();
      this.engine.play(this.project, this.scene(), Math.round(this.playhead), null);
    }).catch(e => alert('Audio error: ' + e.message));
  },

  pause() {
    this.playing = false;
    this.engine.stop();
    this.syncTransport();
  },

  togglePlay() { this.playing ? this.pause() : this.play(); },

  syncTransport() {
    const b = document.getElementById('btn-play');
    if (b) b.textContent = this.playing ? 'Pause' : 'Play';
  },

  async toggleRecord() {
    if (this.rec) {
      const btn = document.getElementById('tl-record');
      if (btn) btn.textContent = 'Record mic';
      const handle = this.rec;
      this.rec = null;
      const { data, sr } = await handle.stop();
      if (this.monitorOn) this.toggleMonitor();
      if (data.length < sr * 0.05) { alert('Recording too short'); return; }
      const scene = this.scene();
      const n = Object.keys(this.project.lib.audio).length + 1;
      const aid = uid();
      this.project.lib.audio[aid] = { name: 'voice ' + n, sr, data };
      const cid = uid();
      scene.audio.push({
        id: cid, src: aid, name: 'Voice ' + n,
        start: Math.round(this.playhead),
        fx: { pitch: 0, speed: 1, reverb: 0, robot: 0, vol: 1 }
      });
      this.commit('record voice');
      this.select({ type: 'audio', id: cid });
      return;
    }
    try {
      await this.engine.ensure();
      this.rec = await this.engine.startRecord();
      const btn = document.getElementById('tl-record');
      if (btn) btn.textContent = 'Stop rec';
    } catch (e) {
      alert('Could not use the microphone: ' + e.message);
    }
  },

  toggleMonitor() {
    this.monitorOn = !this.monitorOn;
    if (this._monitorBtn) this._monitorBtn.textContent = 'Monitor: ' + (this.monitorOn ? 'ON' : 'OFF');
    const sel = this.selection;
    const clip = sel && sel.type === 'audio' ? this.scene().audio.find(c => c.id === sel.id) : null;
    if (this.rec) this.rec.setMonitor(this.monitorOn, clip ? clip.fx.pitch : 0);
  },

  async testClip(clip) {
    await this.engine.ensure();
    this.engine.stop();
    const entry = this.project.lib.audio[clip.src];
    const t0 = this.engine.ctx.currentTime + 0.05;
    const src = this.engine.ctx.createBufferSource();
    src.buffer = this.engine.audioBuffer(clip.src, entry);
    src.playbackRate.value = clip.fx.speed || 1;
    this.engine.nodes.push({ src });
    this.engine.chainFor(src, clip.fx, t0);
    src.start(t0);
  },

  insertPuppet() {
    const scene = this.scene();
    const n = scene.parts.filter(p => p.name.includes('body')).length + 1;
    const puppet = addDefaultPuppet(this.project, scene, 'Kid ' + n, {
      shirt: ['#cf2f3c', '#2f9e44', '#e8b23a', '#8b5cf6', '#f97316'][n % 5],
      hat: ['#3f6fd1', '#1c7c54', '#b91c1c', '#0e7490', '#7c3aed'][n % 5],
      x: 400 + (n % 3) * 240
    });
    this.select({ type: 'part', id: puppet.root.id });
    this.commit('add puppet');
  },

  insertPart() {
    const scene = this.scene();
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const id = this.addLibImage('part', c);
    const p = makePart({ name: 'part', images: [id], x: 640, y: 360, pivot: { x: 128, y: 128 } });
    scene.parts.push(p);
    this.invalidateBitmap(id);
    this.select({ type: 'part', id: p.id });
    this.commit('new part');
    this.openEditor(p, 0);
  },

  async insertImagePart() {
    const file = await pickFile('image/*');
    if (!file) return;
    let bmp = await createImageBitmap(file);
    if (bmp.width > 1024) {
      const s = 1024 / bmp.width;
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * s);
      c.height = Math.round(bmp.height * s);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      bmp = c;
    }
    const name = file.name.replace(/\.[^.]+$/, '');
    const id = this.addLibImage(name, bmp);
    const p = makePart({ name, images: [id], pivot: { x: bmp.width / 2, y: bmp.height / 2 } });
    this.scene().parts.push(p);
    this.invalidateBitmap(id);
    this.select({ type: 'part', id: p.id });
    this.commit('add image part');
  },

  insertPartFromLib(libId) {
    const entry = this.project.lib.images[libId];
    const p = makePart({ name: entry.name, images: [libId], pivot: { x: entry.w / 2, y: entry.h / 2 } });
    this.scene().parts.push(p);
    this.select({ type: 'part', id: p.id });
    this.commit('insert part');
  },

  async insertText(stagePt = null) {
    const text = await textPrompt('Text to place:', '');
    if (!text) return;
    const bmp = textToBitmap(text, 64, this.drawColor);
    const id = this.addLibImage('text: ' + text.slice(0, 20), bmp);
    const p = makePart({
      name: 'text: ' + text.slice(0, 20),
      images: [id],
      x: stagePt ? stagePt[0] : 640,
      y: stagePt ? stagePt[1] : 360,
      pivot: { x: bmp.width / 2, y: bmp.height / 2 }
    });
    this.scene().parts.push(p);
    this.invalidateBitmap(id);
    this.select({ type: 'part', id: p.id });
    this.commit('add text');
  },

  newDrawingFrame(part) {
    const fi = Math.min(Math.round(partValueAt(part, 'frame', this.playhead)), part.images.length - 1);
    const srcId = part.images[fi];
    const srcEntry = this.project.lib.images[srcId];
    const c = document.createElement('canvas');
    c.width = srcEntry.w; c.height = srcEntry.h;
    const bmp = this.bitmaps.get(srcId);
    if (bmp) c.getContext('2d').drawImage(bmp, 0, 0);
    const id = this.addLibImage(srcEntry.name + ' f' + Math.round(this.playhead), c);
    part.images.push(id);
    setPartKey(part, 'frame', Math.round(this.playhead), part.images.length - 1);
    this.invalidateBitmap(id);
    this.commit('new drawing frame');
    this.openEditor(part, part.images.length - 1);
  },

  async pickBackgroundImage() {
    const file = await pickFile('image/*');
    if (!file) return;
    let bmp = await createImageBitmap(file);
    if (bmp.width > 2048) {
      const s = 2048 / bmp.width;
      const c = document.createElement('canvas');
      c.width = 2048;
      c.height = Math.round(bmp.height * s);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      bmp = c;
    }
    const id = this.addLibImage('background', bmp);
    this.scene().bg.image = id;
    this.invalidateBitmap(id);
    this.commit('background image');
  },

  insertAudioAtPlayhead(libId) {
    const scene = this.scene();
    const cid = uid();
    scene.audio.push({
      id: cid, src: libId, name: this.project.lib.audio[libId].name,
      start: Math.round(this.playhead),
      fx: { pitch: 0, speed: 1, reverb: 0, robot: 0, vol: 1 }
    });
    this.select({ type: 'audio', id: cid });
    this.commit('insert audio');
  },

  switchScene(i) {
    this.project.activeScene = i;
    this.playhead = 0;
    this.pause();
    this.select(null);
    this.requestRender();
  },

  addScene() {
    this.project.scenes.push(makeScene('Scene ' + (this.project.scenes.length + 1)));
    this.switchScene(this.project.scenes.length - 1);
    this.commit('add scene');
  },

  undo() { history.undo(this); },
  redo() { history.redo(this); },

  commit() {
    history.push(this);
    autosave();
    this.refreshTimeline();
    this.refreshPanels();
    this.requestRender();
  },

  refreshAll() {
    this.refreshTimeline();
    this.refreshPanels();
    this.requestRender();
  },

  openHelp() {
    document.getElementById('help-modal').classList.remove('hidden');
  },

  openWebcam() {
    document.getElementById('webcam-modal').classList.remove('hidden');
    startWebcam();
  }
};

let clipboard = null;

async function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

const history = {
  states: [],
  ptr: -1,
  liteClone(project) {
    return JSON.parse(JSON.stringify(project, (k, v) => (k === 'data' && v instanceof Float32Array) ? undefined : v));
  },
  push(app) {
    rememberAudio(app.project);
    this.states.length = this.ptr + 1;
    this.states.push(this.liteClone(app.project));
    this.ptr++;
    if (this.states.length > 40) { this.states.shift(); this.ptr--; }
  },
  restore(app, snap) {
    app.pause();
    app.project = snap;
    for (const [id, a] of Object.entries(snap.lib.audio)) {
      if (!a.data && audioDataStore.has(id)) a.data = audioDataStore.get(id);
    }
    app.select(null);
    app.ensureBitmaps();
  },
  undo(app) {
    if (this.ptr <= 0) return;
    this.ptr--;
    this.restore(app, this.states[this.ptr]);
  },
  redo(app) {
    if (this.ptr >= this.states.length - 1) return;
    this.ptr++;
    this.restore(app, this.states[this.ptr]);
  }
};

const audioDataStore = new Map();
function rememberAudio(project) {
  for (const [id, a] of Object.entries(project.lib.audio)) {
    if (a.data) audioDataStore.set(id, a.data);
  }
}

let autosaveTimer = null;
function autosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      localStorage.setItem('mi-anim-autosave', JSON.stringify(serializeProject(app.project)));
    } catch (e) { void e; }
  }, 800);
}

function render() {
  const scene = app.scene();
  drawBackground(sctx, scene, app.bitmaps);
  if (app.onion && !app.playing) {
    if (app.playhead >= 1) drawParts(sctx, scene, app.playhead - 1, app.bitmaps, app.view, 0.22);
    if (app.playhead < scene.frames) drawParts(sctx, scene, app.playhead + 1, app.bitmaps, app.view, 0.22);
  }
  drawParts(sctx, scene, app.playhead, app.bitmaps, app.view);
  let worlds = new Map();
  try {
    worlds = worldMatrices(scene.parts, app.playhead);
  } catch (e) {
    console.error(e);
  }
  drawOverlay(octx, scene, app.project.lib, app.playhead, app.selection, worlds, app.view);
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (app.playing) {
    app.playhead += dt * app.project.fps;
    if (app.playhead >= app.scene().frames) {
      if (app.loop && !app.recordingExport) {
        app.playhead = 0;
        app.engine.play(app.project, app.scene(), 0, null);
      } else {
        app.playhead = app.scene().frames;
        app.pause();
        app.refreshTimeline();
      }
    }
    app.updatePlayhead();
    app.dirty = true;
  }
  if (app.dirty) {
    render();
    app.dirty = false;
  }
  requestAnimationFrame(tick);
}

function fitStage() {
  const wrap = document.getElementById('stage-wrap');
  const box = document.getElementById('stage-box');
  const s = Math.min(wrap.clientWidth / app.project.stageW, wrap.clientHeight / app.project.stageH);
  box.style.width = app.project.stageW * s + 'px';
  box.style.height = app.project.stageH * s + 'px';
}
window.addEventListener('resize', fitStage);

function buildMenus() {
  const scene = () => app.scene();
  const selected = () => app.selectedPart();
  return [
    { label: 'File', items: [
      { label: 'New project', sc: '', act: newProjectAction },
      { label: 'Open project...', act: openProjectAction },
      { label: 'Save project as...', act: saveProjectAction },
      '-',
      { label: 'Export video (WebM)', act: () => exportWebM() },
      { label: 'Export frame (PNG)', sc: '', act: exportFrame }
    ] },
    { label: 'Edit', items: [
      { label: 'Undo', sc: 'Ctrl+Z', act: () => app.undo() },
      { label: 'Redo', sc: 'Ctrl+Y', act: () => app.redo() },
      '-',
      { label: 'Copy', sc: 'Ctrl+C', act: () => app.copySelection() },
      { label: 'Paste', sc: 'Ctrl+V', act: () => app.pasteSelection() },
      { label: 'Duplicate', sc: 'Ctrl+D', act: () => app.duplicateSelection() },
      '-',
      { label: 'Delete selected', sc: 'Del', act: deleteSelected },
      { label: 'Select camera', act: () => app.select({ type: 'camera' }) }
    ] },
    { label: 'View', items: [
      { label: 'Play / pause', sc: 'Space', act: () => app.togglePlay() },
      { label: 'Go to start', sc: 'Home', act: () => app.seek(0) },
      { label: 'Go to end', sc: 'End', act: () => app.seek(scene().frames) },
      '-',
      { label: 'Zoom in', sc: '+', act: () => zoomView(1.25) },
      { label: 'Zoom out', sc: '-', act: () => zoomView(0.8) },
      { label: 'Reset view', sc: '0', act: () => app.resetView() },
      '-',
      { label: 'Onion skin on/off', sc: 'O', act: toggleOnion },
      { label: 'Loop playback', act: () => { app.loop = !app.loop; } }
    ] },
    { label: 'Insert', items: [
      { label: 'Key pose at playhead', sc: 'F6', act: () => { const p = selected(); p ? app.keyPose(p) : app.keyPose(scene().camera); } },
      '-',
      { label: 'New part', act: () => app.insertPart() },
      { label: 'Image part...', act: () => app.insertImagePart() },
      { label: 'Puppet', act: () => app.insertPuppet() },
      { label: 'Text...', sc: 'T', act: () => app.insertText() },
      { label: 'New drawing frame', act: () => { const p = selected(); if (p) app.newDrawingFrame(p); else alert('Select a part first.'); } },
      { label: 'Audio at playhead...', act: insertAudioFile },
      '-',
      { label: 'Scene', act: () => app.addScene() }
    ] },
    { label: 'Modify', items: [
      { label: 'Flip horizontal', act: () => flipSelected('sx') },
      { label: 'Flip vertical', act: () => flipSelected('sy') },
      '-',
      { label: 'Bring to front', act: () => reorderSelected(1) },
      { label: 'Send to back', act: () => reorderSelected(-1) },
      '-',
      { label: 'Document settings', act: () => app.select(null) }
    ] },
    { label: 'Plugins', items: buildPluginItems() },
    { label: 'Help', items: [
      { label: 'Guide', sc: 'F1', act: () => app.openHelp() },
      { label: 'About', act: () => alert('Mi-Anim ' + VERSION + '\n\nA 2D cutout animation app.\nSaved work autosaves in the app; use File > Save to keep a copy.') }
    ] }
  ];
}

function buildPluginItems() {
  const items = BUILTIN_PLUGINS.map(pl => ({
    label: pl.name,
    act: () => {
      try {
        pl.run(makeApi(app));
      } catch (e) {
        alert('Plugin error: ' + e.message);
      }
    }
  }));
  items.push('-');
  items.push({
    label: 'Load plugin file...',
    act: async () => {
      const file = await pickFile('.js,text/javascript');
      if (!file) return;
      try {
        const code = await file.text();
        new Function('api', 'scene', 'parts', code)(makeApi(app), app.scene(), app.scene().parts);
        app.commit('plugin');
      } catch (e) {
        alert('Plugin error: ' + e.message);
      }
    }
  });
  items.push({ label: 'Plugin help', act: () => alert('A plugin is a JavaScript file. It receives "api" (see the built-in plugins for examples), plus "scene" and "parts". It can move parts, set keys, and animate things for you.') });
  return items;
}

const VERSION = '0.2.0';

function zoomView(k) {
  app.view.zoom = clamp(app.view.zoom * k, 0.1, 8);
  app.requestRender();
}

function toggleOnion() {
  app.onion = !app.onion;
  const b = document.getElementById('onion-btn');
  if (b) b.classList.toggle('on', app.onion);
  app.requestRender();
}

function flipSelected(prop) {
  const p = app.selectedPart();
  if (!p) return alert('Select a part first.');
  if (app.autokey) setPartKey(p, prop, Math.round(app.playhead), -partValueAt(p, prop, app.playhead));
  else p[prop] = -p[prop];
  app.commit('flip');
}

function reorderSelected(dir) {
  const p = app.selectedPart();
  if (!p) return alert('Select a part first.');
  const parts = app.scene().parts;
  const i = parts.indexOf(p);
  parts.splice(i, 1);
  if (dir > 0) parts.push(p); else parts.unshift(p);
  app.commit('reorder');
}

function deleteSelected() {
  const sel = app.selection;
  if (!sel) return;
  if (sel.type === 'part') {
    const p = app.scene().parts.find(q => q.id === sel.id);
    if (p) app.deletePart(p);
  } else if (sel.type === 'audio') {
    const scene = app.scene();
    scene.audio = scene.audio.filter(c => c.id !== sel.id);
    app.select(null);
    app.commit('delete audio');
  } else if (sel.type === 'libimg') {
    delete app.project.lib.images[sel.id];
    app.select(null);
    app.commit('delete image');
  } else if (sel.type === 'libaudio') {
    delete app.project.lib.audio[sel.id];
    app.select(null);
    app.commit('delete audio');
  }
}

function newProjectAction() {
  if (!confirm('Start a new empty project? (Save first if you want to keep this one.)')) return;
  localStorage.removeItem('mi-anim-autosave');
  app.project = newProject();
  audioDataStore.clear();
  app.bitmaps.clear();
  app.playhead = 0;
  app.insertPuppet();
  history.states = [];
  history.ptr = -1;
  history.push(app);
  app.refreshAll();
}

function saveProjectAction() {
  const blob = new Blob([JSON.stringify(serializeProject(app.project))], { type: 'application/json' });
  download('my-animation.mianim.json', blob);
}

function openProjectAction() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const file = inp.files[0];
    if (!file) return;
    try {
      const project = migrate(await deserializeProject(JSON.parse(await file.text())));
      app.pause();
      app.project = project;
      rememberAudio(app.project);
      app.bitmaps.clear();
      app.playhead = 0;
      app.select(null);
      await app.ensureBitmaps();
      history.states = [];
      history.ptr = -1;
      history.push(app);
      app.refreshAll();
    } catch (e) {
      alert('Could not load: ' + e.message);
    }
  };
  inp.click();
}

function insertAudioFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'audio/*';
  inp.onchange = async () => {
    const file = inp.files[0];
    if (!file) return;
    try {
      await app.engine.ensure();
      const buf = await app.engine.ctx.decodeAudioData(await file.arrayBuffer());
      const data = buf.getChannelData(0).slice();
      const n = Object.keys(app.project.lib.audio).length + 1;
      const aid = uid();
      app.project.lib.audio[aid] = { name: file.name.replace(/\.[^.]+$/, ''), sr: buf.sampleRate, data };
      const scene = app.scene();
      const cid = uid();
      scene.audio.push({
        id: cid, src: aid, name: file.name.replace(/\.[^.]+$/, ''),
        start: Math.round(app.playhead),
        fx: { pitch: 0, speed: 1, reverb: 0, robot: 0, vol: 1 }
      });
      app.select({ type: 'audio', id: cid });
      app.commit('import audio');
    } catch (e) {
      alert('Could not decode audio: ' + e.message);
    }
  };
  inp.click();
}

function exportFrame() {
  stage.toBlob(b => download('frame-' + Math.round(app.playhead) + '.png', b), 'image/png');
}

async function exportWebM() {
  if (app.recordingExport) return;
  if (!window.MediaRecorder) { alert('Video export is not supported here. Use the desktop app.'); return; }
  app.recordingExport = true;
  app.select(null);
  app.pause();
  const fps = app.project.fps;
  const wasLoop = app.loop;
  app.loop = false;
  const stream = stage.captureStream(30);
  try {
    await app.engine.ensure();
    const dest = await app.engine.captureStreamFor(app.project);
    for (const t of dest.stream.getAudioTracks()) stream.addTrack(t);
  } catch (e) { void e; }
  const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType = types.find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise(res => { rec.onstop = res; });
  rec.start(250);
  const startedScenes = app.project.activeScene;
  const status = document.getElementById('frame-label');
  const setMsg = (m) => { if (status) status.textContent = m; };
  try {
    for (let si = 0; si < app.project.scenes.length; si++) {
      app.project.activeScene = si;
      app.refreshTimeline();
      app.requestRender();
      app.playhead = 0;
      await new Promise(r => setTimeout(r, 120));
      app.engine.play(app.project, app.scene(), 0, null);
      app.playing = true;
      const waitMs = app.scene().frames / fps * 1000 + 250;
      await new Promise(r => setTimeout(r, waitMs));
      app.pause();
      setMsg('exported scene ' + (si + 1) + ' / ' + app.project.scenes.length);
    }
  } finally {
    app.recordingExport = false;
    app.loop = wasLoop;
    app.project.activeScene = startedScenes;
    app.playhead = 0;
    rec.stop();
    await done;
    app.refreshAll();
  }
  if (chunks.length) {
    download('mi-anim.webm', new Blob(chunks, { type: 'video/webm' }));
  } else {
    alert('Export failed: nothing recorded.');
  }
}

let webcamStream = null;
async function startWebcam() {
  const video = document.getElementById('webcam-video');
  const status = document.getElementById('webcam-status');
  try {
    webcamStream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280 }, audio: false });
    video.srcObject = webcamStream;
    status.textContent = '';
  } catch (e) {
    status.textContent = 'Camera unavailable: ' + e.message;
  }
}
function stopWebcam() {
  if (webcamStream) {
    webcamStream.getTracks().forEach(t => t.stop());
    webcamStream = null;
  }
}
function snapWebcam() {
  const video = document.getElementById('webcam-video');
  if (!video.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  const id = app.addLibImage('webcam photo', c);
  app.invalidateBitmap(id);
  const status = document.getElementById('webcam-status');
  status.innerHTML = '';
  status.append(
    el('button', {
      onclick: () => {
        app.scene().bg.image = id;
        app.commit('background photo');
        document.getElementById('webcam-modal').classList.add('hidden');
        stopWebcam();
      }
    }, 'Use as background'),
    el('button', {
      onclick: () => {
        const p = makePart({ name: 'photo', images: [id], pivot: { x: c.width / 2, y: c.height / 2 } });
        app.scene().parts.push(p);
        app.select({ type: 'part', id: p.id });
        app.commit('photo part');
        document.getElementById('webcam-modal').classList.add('hidden');
        stopWebcam();
      }
    }, 'Use as part'),
    ' '
  );
}

window.__app = app;

const HELP = `
<h2>What is this?</h2>
<p>Mi-Anim is a 2D cutout animation app. Build puppets out of pieces, pose them on a timeline, give them voices, and export a video.</p>
<h2>60-second start</h2>
<ul>
  <li>Use <b>Insert &gt; Puppet</b> to add a paper doll. Click a body part on the stage. Drag to move, the orange ball to rotate, the blue square to scale.</li>
  <li>Turn on <b>Auto-key</b> (bottom left). Move the playhead in the timeline, pose, move the playhead again, pose again. Press <b>Space</b> to watch it.</li>
  <li>Or turn on <b>Rec motion</b>: it plays the scene and records every move you make, live.</li>
</ul>
<h2>Voice + lip sync</h2>
<ul>
  <li>Move the playhead where the talking starts, click <b>Record mic</b>, talk, click again to stop. The clip appears in the Audio row.</li>
  <li>Click the clip. Add effects: <b>Pitch</b> shifts your voice in semitones (Deep, Chipmunk, Monster... presets included), plus speed, reverb, robot and volume.</li>
  <li>Click the puppet's <b>mouth</b> part, then <b>Auto lipsync</b> to generate mouth keys from the audio. Fix anything by hand: select the mouth and press <b>1-5</b> at any frame (1 closed, 2 AH, 3 EE, 4 OH, 5 EF).</li>
</ul>
<h2>Drawing and coloring</h2>
<ul>
  <li>Select a part and use <b>Draw / edit</b> (left toolbar or double-click the part). Brush, eraser, shapes, and a <b>Fill bucket</b> with tolerance, so you can color a rough drawing in seconds.</li>
  <li>Use <b>Insert &gt; New drawing frame</b> to draw a different picture for a part at the playhead (frame-by-frame style on top of cutout).</li>
  <li>Parts with multiple <b>shapes</b> switch between them with keys: that is how mouths and blinking eyes work.</li>
</ul>
<h2>Camera, view, background</h2>
<ul>
  <li>The <b>Camera</b> tool moves the real camera (drag to pan, wheel to zoom, animatable with Auto-key).</li>
  <li>The <b>Hand</b> tool and the mouse wheel only change <b>your view</b>, they are never saved in the animation.</li>
  <li>Change the background in the Properties panel with nothing selected (color swatch or background image). <b>Webcam</b> takes a photo you can use as a background or as a part.</li>
</ul>
<h2>Scenes, layers, library</h2>
<ul>
  <li><b>Scenes</b> are tabs above the layers list (double-click a tab to rename, + adds one). Export renders them one after another.</li>
  <li>Layers show parenting with indent. The dot toggles visibility, the square toggles lock.</li>
  <li>The <b>Library</b> panel (right) lists every image and sound. Right-click a timeline keyframe for quick actions.</li>
  <li><b>Plugins</b> menu has one-click actions (walk cycle, blink loop, camera moves...) and can load your own JavaScript files.</li>
</ul>
<h2>Hotkeys</h2>
<table>
  <tr><th>Key</th><th>Action</th></tr>
  <tr><td><kbd>Space</kbd></td><td>Play / pause</td></tr>
  <tr><td><kbd>,</kbd> <kbd>.</kbd></td><td>Previous / next frame (hold Shift for 10)</td></tr>
  <tr><td><kbd>1</kbd>-<kbd>9</kbd></td><td>Key a mouth/shape on the selected part</td></tr>
  <tr><td><kbd>V</kbd> <kbd>C</kbd> <kbd>H</kbd> <kbd>T</kbd></td><td>Select / Camera / Hand / Text tool</td></tr>
  <tr><td><kbd>F6</kbd></td><td>Key pose at playhead</td></tr>
  <tr><td><kbd>O</kbd></td><td>Onion skin on/off</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / redo</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>V</kbd> / <kbd>D</kbd></td><td>Copy / paste / duplicate part</td></tr>
  <tr><td><kbd>Delete</kbd></td><td>Delete the selection</td></tr>
  <tr><td><kbd>Home</kbd> / <kbd>End</kbd></td><td>Go to start / end</td></tr>
</table>
<h2>Saving</h2>
<p>Your work autosaves in the app. <b>File &gt; Save project as...</b> downloads a project file, <b>File &gt; Open project...</b> opens one. <b>File &gt; Export video</b> records the scenes to a WebM file in real time.</p>
`;

function addTransport() {
  const status = document.getElementById('tl-status');
  const play = el('button', { id: 'btn-play', title: 'Play/pause (Space)' }, 'Play');
  play.addEventListener('click', () => app.togglePlay());
  const prev = el('button', { id: 'btn-prev', title: 'Previous frame (,)' }, '<');
  prev.addEventListener('click', () => app.seek(Math.round(app.playhead) - 1));
  const next = el('button', { id: 'btn-next', title: 'Next frame (.)' }, '>');
  next.addEventListener('click', () => app.seek(Math.round(app.playhead) + 1));
  const ak = el('button', { id: 'btn-autokey', title: 'Auto-key: moving a part sets a keyframe at the playhead' }, 'Auto-key: OFF');
  ak.addEventListener('click', () => {
    app.autokey = !app.autokey;
    ak.classList.toggle('on', app.autokey);
    ak.textContent = 'Auto-key: ' + (app.autokey ? 'ON' : 'OFF');
  });
  const rm = el('button', { id: 'btn-recmotion', title: 'Record motion: play the scene and record your moves live' }, 'Rec motion: OFF');
  rm.addEventListener('click', () => {
    app.recMotion = !app.recMotion;
    rm.classList.toggle('on', app.recMotion);
    rm.textContent = 'Rec motion: ' + (app.recMotion ? 'ON' : 'OFF');
    if (app.recMotion) {
      app.autokey = true;
      ak.classList.add('on');
      ak.textContent = 'Auto-key: ON';
      app.play();
    }
  });
  const rec = el('button', { id: 'tl-record', title: 'Record your voice at the playhead' }, 'Record mic');
  rec.style.fontWeight = '700';
  rec.addEventListener('click', () => app.toggleRecord());
  status.append(play, prev, next, ak, rm, rec);
}

async function start() {
  let loaded = null;
  try {
    const raw = localStorage.getItem('mi-anim-autosave');
    if (raw) loaded = migrate(await deserializeProject(JSON.parse(raw)));
  } catch (e) { loaded = null; }
  app.project = loaded || newProject();
  if (!loaded) {
    addDefaultPuppet(app.project, app.scene(), 'Kid', { x: 640, y: 430 });
  }
  rememberAudio(app.project);
  history.push(app);

  await app.ensureBitmaps();

  initStage(app);
  initTools(app);
  initTimeline(app);
  app.editor = initEditor(app);
  initPanels(app);
  initMenubar(app, buildMenus());
  addTransport();
  app.refreshAll();
  fitStage();

  document.getElementById('help-close').addEventListener('click', () => document.getElementById('help-modal').classList.add('hidden'));
  document.getElementById('help-content').innerHTML = HELP;
  document.getElementById('onion-btn').addEventListener('click', toggleOnion);
  document.getElementById('webcam-close').addEventListener('click', () => {
    document.getElementById('webcam-modal').classList.add('hidden');
    stopWebcam();
  });
  document.getElementById('webcam-snap').addEventListener('click', snapWebcam);

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); app.togglePlay(); }
    else if (e.key === ',') app.seek(Math.round(app.playhead) - (e.shiftKey ? 10 : 1));
    else if (e.key === '.') app.seek(Math.round(app.playhead) + (e.shiftKey ? 10 : 1));
    else if (e.key === 'ArrowLeft') app.seek(Math.round(app.playhead) - 1);
    else if (e.key === 'ArrowRight') app.seek(Math.round(app.playhead) + 1);
    else if (e.key === 'Home') app.seek(0);
    else if (e.key === 'End') app.seek(app.scene().frames);
    else if (e.key === 'F1') { e.preventDefault(); app.openHelp(); }
    else if (e.key === 'F6') { e.preventDefault(); const p = app.selectedPart(); p ? app.keyPose(p) : app.keyPose(app.scene().camera); }
    else if (k === 'v' && !e.ctrlKey && !e.metaKey) app.setTool('select');
    else if (k === 'c' && !e.ctrlKey && !e.metaKey) app.setTool('camera');
    else if (k === 'h') app.setTool('hand');
    else if (k === 't') app.setTool('text');
    else if (k === 'o' && !e.ctrlKey && !e.metaKey) toggleOnion();
    else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); app.redo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'c') { e.preventDefault(); app.copySelection(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'v') { e.preventDefault(); app.pasteSelection(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); app.duplicateSelection(); }
    else if (/^[1-9]$/.test(e.key)) {
      const p = app.selectedPart();
      const i = +e.key - 1;
      if (p && i < p.images.length) {
        setPartKey(p, 'frame', Math.round(app.playhead), i);
        app.commit('viseme');
        app.refreshPanels();
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelected();
    }
  });

  requestAnimationFrame(tick);
}

start();
