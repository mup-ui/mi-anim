import { newProject, makePart, serializeProject, deserializeProject, addLibImage, ensureBitmap, setPartKey, partValueAt, cameraValueAt, worldMatrices } from './core/state.js';
import { addDefaultPuppet } from './core/puppet.js';
import { drawBackground, drawParts, drawOverlay } from './core/render.js';
import { Engine } from './audio/engine.js';
import { initStage } from './ui/stage.js';
import { initTimeline } from './ui/timeline.js';
import { initEditor } from './ui/editor.js';
import { initPanels } from './ui/panels.js';
import { el, download, uid, clamp } from './core/util.js';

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
  selectedKey: null,
  dirty: true,
  recordingExport: false,
  rec: null,
  monitorOn: false,

  requestRender() { this.dirty = true; },

  select(sel) {
    this.selection = sel;
    this.selectedKey = null;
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
    this.editor.openEditor(this.project, part, frameIdx, (pivot, p, fi) => {
      if (pivot) p.pivot = { ...pivot };
      this.commit('edit drawing');
    });
  },

  keyAll(obj) {
    const f = Math.round(this.playhead);
    if (!obj.keys) return;
    const isCam = this.project.camera === obj;
    const props = isCam ? ['x', 'y', 'zoom'] : ['x', 'y', 'rot', 'sx', 'sy'];
    for (const prop of props) {
      const v = isCam ? cameraValueAt(obj, prop, f) : partValueAt(obj, prop, f);
      setPartKey(obj, prop, f, v);
    }
    this.commit('add key');
  },

  duplicatePart(p) {
    this.saveBefore();
    const clones = duplicateSubtree(this.project, p.id, (n) => n + ' copy');
    this.select({ type: 'part', id: clones[0].id });
    this.commit('duplicate');
  },

  seek(f) {
    this.playhead = clamp(f, 0, this.project.frames);
    if (this.playing) this.engine.play(this.project, this.playhead, null);
    this.updatePlayhead();
    this.refreshPanelsSoft();
    this.requestRender();
  },

  refreshPanelsSoft() {
    if (!this.playing) this.refreshPanels();
  },

  play() {
    if (this.playing) return;
    this.engine.ensure().then(() => {
      this.playing = true;
      document.getElementById('btn-play').textContent = 'Pause';
      this.engine.play(this.project, this.playhead, null);
    }).catch(e => alert('Audio error: ' + e.message));
  },

  pause() {
    this.playing = false;
    this.engine.stop();
    document.getElementById('btn-play').textContent = 'Play';
  },

  togglePlay() { this.playing ? this.pause() : this.play(); },

  stopAtEnd() {
    this.pause();
    this.refreshTimeline();
  },

  async toggleRecord() {
    if (this.rec) {
      const btn = document.getElementById('btn-record');
      btn.textContent = 'Record mic';
      const handle = this.rec;
      this.rec = null;
      const { data, sr } = await handle.stop();
      if (this.monitorOn) this.toggleMonitor();
      if (data.length < sr * 0.05) { alert('Recording too short'); return; }
      const n = this.project.audio.length + 1;
      const aid = uid();
      this.project.lib.audio[aid] = { name: 'voice ' + n, sr, data };
      const cid = uid();
      this.project.audio.push({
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
      document.getElementById('btn-record').textContent = 'Stop rec';
    } catch (e) {
      alert('Could not use the microphone: ' + e.message);
    }
  },

  toggleMonitor() {
    this.monitorOn = !this.monitorOn;
    document.querySelectorAll('#toolbar button').forEach(b => {
      if (b.textContent.startsWith('Monitor')) b.textContent = 'Monitor: ' + (this.monitorOn ? 'ON' : 'OFF');
    });
    const sel = this.selection;
    const clip = sel && sel.type === 'audio' ? this.project.audio.find(c => c.id === sel.id) : null;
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

  saveBefore() {},
  undo() { history.undo(this); },
  redo() { history.redo(this); },

  commit(label) {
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
    } catch (e) { /* storage full: skip */ }
  }, 800);
}

function render() {
  const p = app.project;
  drawBackground(sctx, p, app.bitmaps);
  drawParts(sctx, p, app.playhead, app.bitmaps);
  const worlds = worldMatrices(p.parts, app.playhead);
  drawOverlay(octx, p, app.playhead, app.selection, worlds);
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (app.playing) {
    app.playhead += dt * app.project.fps;
    if (app.playhead >= app.project.frames) {
      if (app.loop && !app.recordingExport) {
        app.playhead = 0;
        app.engine.play(app.project, 0, null);
      } else {
        app.playhead = app.project.frames;
        app.stopAtEnd();
      }
    }
    app.updatePlayhead();
    app.dirty = true;
    if (!app.propsDragging) app.refreshPanelsSoft();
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

async function start() {
  let loaded = null;
  try {
    const raw = localStorage.getItem('mi-anim-autosave');
    if (raw) loaded = await deserializeProject(JSON.parse(raw));
  } catch (e) { loaded = null; }
  app.project = loaded || newProject();
  if (!loaded) {
    addDefaultPuppet(app.project, 'Kid', { x: 640, y: 430 });
  }
  rememberAudio(app.project);
  history.push(app);

  await app.ensureBitmaps();

  initStage(app);
  app.rowsScroll = document.getElementById('rows-scroll');
  initTimeline(app);
  app.editor = initEditor(app);
  initPanels(app);
  app.refreshAll();
  fitStage();

  document.getElementById('btn-play').addEventListener('click', () => app.togglePlay());
  document.getElementById('btn-prev').addEventListener('click', () => app.seek(Math.round(app.playhead) - 1));
  document.getElementById('btn-next').addEventListener('click', () => app.seek(Math.round(app.playhead) + 1));
  const akBtn = document.getElementById('btn-autokey');
  akBtn.addEventListener('click', () => {
    app.autokey = !app.autokey;
    akBtn.classList.toggle('on', app.autokey);
    akBtn.textContent = 'Auto-key: ' + (app.autokey ? 'ON' : 'OFF');
  });
  const rmBtn = document.getElementById('btn-recmotion');
  rmBtn.addEventListener('click', () => {
    app.recMotion = !app.recMotion;
    rmBtn.classList.toggle('on', app.recMotion);
    rmBtn.textContent = 'Rec motion: ' + (app.recMotion ? 'ON' : 'OFF');
    if (app.recMotion) {
      app.autokey = true;
      akBtn.classList.add('on');
      akBtn.textContent = 'Auto-key: ON';
      app.play();
    }
  });
  document.getElementById('btn-new').addEventListener('click', () => {
    if (!confirm('Start a new empty project? (Save first if you want to keep this one.)')) return;
    localStorage.removeItem('mi-anim-autosave');
    app.project = newProject();
    audioDataStore.clear();
    app.bitmaps.clear();
    addDefaultPuppet(app.project, 'Kid', { x: 640, y: 430 });
    rememberAudio(app.project);
    history.states = [];
    history.ptr = -1;
    history.push(app);
    app.select(null);
    app.refreshAll();
  });
  document.getElementById('btn-save').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(serializeProject(app.project))], { type: 'application/json' });
    download('my-animation.mianim.json', blob);
  });
  document.getElementById('btn-load').addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        const project = await deserializeProject(JSON.parse(await file.text()));
        app.pause();
        app.project = project;
        rememberAudio(app.project);
        app.bitmaps.clear();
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
  });
  document.getElementById('btn-exportwebm').addEventListener('click', exportWebM);
  document.getElementById('btn-exportpng').addEventListener('click', () => {
    stage.toBlob(b => download('frame-' + Math.round(app.playhead) + '.png', b), 'image/png');
  });
  document.getElementById('btn-help').addEventListener('click', () => app.openHelp());
  document.getElementById('help-close').addEventListener('click', () => document.getElementById('help-modal').classList.add('hidden'));
  document.getElementById('webcam-close').addEventListener('click', () => {
    document.getElementById('webcam-modal').classList.add('hidden');
    stopWebcam();
  });
  document.getElementById('webcam-snap').addEventListener('click', snapWebcam);

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') { e.preventDefault(); app.togglePlay(); }
    else if (e.key === ',') app.seek(Math.round(app.playhead) - (e.shiftKey ? 10 : 1));
    else if (e.key === '.') app.seek(Math.round(app.playhead) + (e.shiftKey ? 10 : 1));
    else if (e.key === 'ArrowLeft') app.seek(Math.round(app.playhead) - 1);
    else if (e.key === 'ArrowRight') app.seek(Math.round(app.playhead) + 1);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); app.redo(); }
    else if (/^[1-9]$/.test(e.key)) {
      const sel = app.selection;
      const p = sel && sel.type === 'part' ? app.project.parts.find(q => q.id === sel.id) : null;
      const i = +e.key - 1;
      if (p && i < p.images.length) {
        setPartKey(p, 'frame', Math.round(app.playhead), i);
        app.commit('viseme');
        app.refreshPanels();
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (app.selectedKey) {
        const p = app.project.parts.find(q => q.id === app.selectedKey.partId);
        if (p) {
          const arr = p.keys[app.selectedKey.prop];
          const i = arr.findIndex(k => k.f === app.selectedKey.f);
          if (i >= 0) arr.splice(i, 1);
          app.selectedKey = null;
          app.commit('delete key');
        }
      } else if (app.selection && app.selection.type === 'part') {
        document.querySelector('#props .danger') && document.querySelector('#props .danger').click();
      }
    }
  });

  requestAnimationFrame(tick);
}

async function exportWebM() {
  if (app.recordingExport || app.project.audio.some(c => c.src && !app.project.lib.audio[c.src])) return;
  if (!window.MediaRecorder) { alert('Video export is not supported here. Use the desktop app.'); return; }
  app.recordingExport = true;
  app.select(null);
  const fps = app.project.fps;
  const wasLoop = app.loop;
  app.loop = false;
  const stream = stage.captureStream(30);
  try {
    await app.engine.ensure();
    const dest = await app.engine.captureStreamFor(app.project);
    for (const t of dest.stream.getAudioTracks()) stream.addTrack(t);
  } catch (e) { /* keep going, video only */ }
  const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType = types.find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise(res => { rec.onstop = res; });
  app.playhead = 0;
  app.play();
  rec.start(250);
  const status = document.getElementById('btn-exportwebm');
  status.textContent = 'Exporting...';
  const total = app.project.frames / fps + 0.8;
  const startedAt = performance.now();
  await new Promise(res => {
    const iv = setInterval(() => {
      if (!app.playing && performance.now() - startedAt > 500) { clearInterval(iv); res(); }
    }, 100);
    setTimeout(() => { clearInterval(iv); res(); }, (total + 3) * 1000);
  });
  await new Promise(r => setTimeout(r, 700));
  rec.stop();
  await done;
  app.recordingExport = false;
  app.loop = wasLoop;
  status.textContent = 'Export video';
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
        app.saveBefore();
        app.project.bg.image = id;
        app.commit('background photo');
        document.getElementById('webcam-modal').classList.add('hidden');
        stopWebcam();
      }
    }, 'Use as background'),
    el('button', {
      onclick: () => {
        app.saveBefore();
        const p = makePart({ name: 'photo', images: [id], pivot: { x: c.width / 2, y: c.height / 2 } });
        app.project.parts.push(p);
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
<p>A fast cutout animation studio (construction-paper style). Make puppets out of pieces, move them, give them voices, and export a video.</p>
<h2>60-second start</h2>
<ul>
  <li>Click <b>+ Puppet</b> to add a paper doll. Click any body part on the stage to grab it. Drag to move, the orange ball to rotate, the blue square to scale.</li>
  <li>Turn on <b>Auto-key</b>, move the playhead in the timeline (bottom), pose the puppet, move the playhead again, pose again. Press <b>Space</b> to watch it.</li>
  <li>Or turn on <b>Rec motion</b>: it plays the scene and records every move you make, live.</li>
</ul>
<h2>Voice + lip sync</h2>
<ul>
  <li>Move the playhead where the talking starts, click <b>Record mic</b>, talk, click again to stop.</li>
  <li>Click the purple clip in the <b>Audio</b> row. Add effects: <b>Pitch</b> shifts your voice in semitones (Deep, Chipmunk, Monster... presets included), plus speed, reverb, robot and volume.</li>
  <li>Click the puppet's <b>mouth</b> part, then <b>Auto lipsync</b> to generate mouth keys from the audio. Fix anything by hand: select the mouth and press <b>1-5</b> at any frame to key a mouth shape (1 closed, 2 AH, 3 EE, 4 OH, 5 EF).</li>
</ul>
<h2>Drawing and coloring</h2>
<ul>
  <li>Select a part and click <b>Draw / edit</b>. Brush, eraser, shapes, and a <b>Fill bucket</b> with tolerance, so you can color a rough drawing in seconds. Set the pivot with the crosshair tool.</li>
  <li>Parts with multiple <b>shapes</b> can switch between them with keys: that is how mouths and blinking eyes work. Use <b>+ shape</b> to add more.</li>
</ul>
<h2>Camera, background, webcam</h2>
<ul>
  <li>Click <b>Camera</b> (left side), then drag the stage to pan and use the mouse wheel to zoom. Animate it with Auto-key, just like a puppet.</li>
  <li>Change the background with the color swatch or <b>Background image</b>. <b>Webcam</b> takes a photo you can use as a background or as a part.</li>
</ul>
<h2>Parents and layers</h2>
<ul>
  <li>A part with a <b>parent</b> follows it (head follows body). Change it in the part's panel.</li>
  <li><b>Back/Front</b> changes which parts draw on top (list order).</li>
</ul>
<h2>Hotkeys</h2>
<table>
  <tr><th>Key</th><th>Action</th></tr>
  <tr><td><kbd>Space</kbd></td><td>Play / pause</td></tr>
  <tr><td><kbd>,</kbd> <kbd>.</kbd></td><td>Previous / next frame (hold Shift for 10)</td></tr>
  <tr><td><kbd>1</kbd>-<kbd>9</kbd></td><td>Key a mouth/shape on the selected part</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / redo</td></tr>
  <tr><td><kbd>Delete</kbd></td><td>Delete selected key (or selected part)</td></tr>
</table>
<h2>Saving</h2>
<p>Your work autosaves in the app. <b>Save</b> downloads a project file, <b>Load</b> opens one. <b>Export video</b> records the scene to a WebM file in real time.</p>
`;

document.getElementById('help-content').innerHTML = HELP;

start();
