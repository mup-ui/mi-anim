import { el, clamp } from '../core/util.js';
import { makePart, setPartKey, partValueAt, cameraValueAt, getDescendants, VISEME_NAMES } from '../core/state.js';
import { addDefaultPuppet, duplicateSubtree } from '../core/puppet.js';
import { analyzeVisemes } from '../audio/lipsync.js';

export function initPanels(app) {
  const toolbar = document.getElementById('toolbar');
  const props = document.getElementById('props');

  const btn = (label, onclick, title) => {
    const b = el('button', { onclick, title }, label);
    toolbar.append(b);
    return b;
  };

  btn('+ Puppet', () => {
    const n = app.project.parts.filter(p => p.name.includes('body')).length + 1;
    app.saveBefore();
    const puppet = addDefaultPuppet(app.project, 'Kid ' + n, {
      shirt: ['#cf2f3c', '#2f9e44', '#e8b23a', '#8b5cf6', '#f97316'][n % 5],
      hat: ['#3f6fd1', '#1c7c54', '#b91c1c', '#0e7490', '#7c3aed'][n % 5],
      x: 400 + (n % 3) * 240
    });
    app.select({ type: 'part', id: puppet.root.id });
    app.commit('add puppet');
  }, 'Add a ready-made paper doll');
  btn('+ New part', () => {
    app.saveBefore();
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const id = app.addLibImage('part', c);
    const p = makePart({ name: 'part', images: [id], x: 640, y: 360, pivot: { x: 128, y: 128 } });
    app.project.parts.push(p);
    app.invalidateBitmap(id);
    app.select({ type: 'part', id: p.id });
    app.commit('new part');
    app.openEditor(p, 0);
  }, 'Draw a new piece');
  btn('+ Image part', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = async () => {
      const file = inp.files[0];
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
      app.saveBefore();
      const id = app.addLibImage(file.name.replace(/\.[^.]+$/, ''), bmp);
      const p = makePart({ name: file.name.replace(/\.[^.]+$/, ''), images: [id], pivot: { x: bmp.width / 2, y: bmp.height / 2 } });
      app.project.parts.push(p);
      app.invalidateBitmap(id);
      app.select({ type: 'part', id: p.id });
      app.commit('add image part');
    };
    inp.click();
  }, 'Bring in a drawing or photo as a piece');
  btn('Camera', () => { app.select({ type: 'camera' }); }, 'Select the scene camera, then drag the stage to pan, wheel to zoom');
  btn('Webcam', () => app.openWebcam(), 'Take a picture with the webcam');
  const bgColor = el('input', { type: 'color', value: app.project.bg.color, title: 'Background color' });
  bgColor.addEventListener('input', () => {
    app.project.bg.color = bgColor.value;
    app.project.bg.image = null;
    app.requestRender();
  });
  bgColor.addEventListener('change', () => app.commit('background color'));
  const bgImage = el('button', { onclick: () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = async () => {
      const file = inp.files[0];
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
      app.saveBefore();
      const id = app.addLibImage('background', bmp);
      app.project.bg.image = id;
      app.invalidateBitmap(id);
      app.commit('background image');
    };
    inp.click();
  } }, 'Background image');
  const bgWrap = el('div', { class: 'row' }, bgColor, bgImage);
  bgWrap.style.marginTop = '10px';
  toolbar.append(bgWrap);
  const recBtn = el('button', { id: 'btn-record', onclick: () => app.toggleRecord() }, 'Record mic');
  recBtn.style.fontWeight = '700';
  toolbar.append(recBtn);
  const monBtn = el('button', { onclick: () => app.toggleMonitor() }, 'Monitor: OFF');
  monBtn.title = 'Hear your voice with effects while recording';
  toolbar.append(monBtn);
  btn('Undo', () => app.undo(), 'Ctrl+Z');
  btn('Redo', () => app.redo(), 'Ctrl+Y');
  btn('Help', () => app.openHelp());

  function sect(title) {
    return el('h3', {}, title);
  }
  function slider(label, min, max, step, value, oninput, onchange, fmt) {
    const val = el('span', { class: 'val' }, fmt ? fmt(value) : value);
    const r = el('input', { type: 'range', min, max, step, value });
    r.addEventListener('input', () => {
      val.textContent = fmt ? fmt(+r.value) : r.value;
      oninput(+r.value);
    });
    if (onchange) r.addEventListener('change', () => onchange(+r.value));
    return el('div', { class: 'row' }, el('label', {}, label), r, val);
  }

  function partEditor(p) {
    const box = el('div');
    box.append(sect('Part: ' + p.name));
    const name = el('input', { type: 'text', value: p.name, style: 'width:100%' });
    name.addEventListener('change', () => { p.name = name.value; app.commit('rename'); });
    box.append(name);

    const f = Math.round(app.playhead);
    const cur = (prop) => partValueAt(p, prop, f);
    const write = (prop, v) => {
      if (app.autokey || app.recMotion) setPartKey(p, prop, f, v);
      else p[prop] = v;
      app.requestRender();
    };

    box.append(slider('X', -1000, 2000, 1, cur('x'), v => write('x', v), () => app.commit('move'), v => Math.round(v)));
    box.append(slider('Y', -1000, 2000, 1, cur('y'), v => write('y', v), () => app.commit('move'), v => Math.round(v)));
    box.append(slider('Rot', -180, 180, 1, cur('rot'), v => write('rot', v), () => app.commit('rotate'), v => Math.round(v) + '\u00b0'));
    box.append(slider('Scale', 0.05, 4, 0.01, cur('sx'), v => { write('sx', v); write('sy', v); }, () => app.commit('scale'), v => Math.round(v * 100) + '%'));
    box.append(slider('Opacity', 0, 1, 0.01, p.opacity, v => { p.opacity = v; app.requestRender(); }, () => app.commit('opacity')));

    const parents = el('select', { style: 'max-width:150px' });
    parents.append(el('option', { value: '' }, 'no parent'));
    for (const q of app.project.parts) {
      if (q.id === p.id) continue;
      if (getDescendants(app.project.parts, p.id).some(d => d.id === q.id)) continue;
      parents.append(el('option', { value: q.id, selected: q.id === p.parent ? '' : undefined }, q.name));
    }
    parents.addEventListener('change', () => {
      p.parent = parents.value || null;
      app.commit('parent');
    });
    box.append(el('div', { class: 'row' }, el('label', {}, 'Parent'), parents));

    const vis = el('input', { type: 'checkbox' });
    vis.checked = p.visible;
    vis.addEventListener('change', () => { p.visible = vis.checked; app.requestRender(); app.commit('visibility'); });
    box.append(el('div', { class: 'row' }, el('label', {}, 'Visible'), vis));

    box.append(el('div', { class: 'row' },
      el('button', { onclick: () => { app.keyAll(p); } }, 'Key pose'),
      el('button', { onclick: () => { for (const k of Object.keys(p.keys)) p.keys[k] = []; app.commit('clear keys'); } }, 'Clear keys')
    ));

    if (p.images.length > 1) {
      box.append(sect('Mouth / shape (keys at playhead)'));
      const names = p.images.length <= 5 ? VISEME_NAMES : p.images.map((_, i) => 'shape ' + (i + 1));
      const row = el('div', { class: 'row' });
      p.images.forEach((_, i) => {
        const b = el('button', { title: 'Key ' + names[i] }, (i + 1) + ' ' + names[i]);
        b.addEventListener('click', () => {
          setPartKey(p, 'frame', f, i);
          app.commit('viseme');
          app.refreshPanels();
        });
        row.append(b);
      });
      box.append(row);
    }

    const actions = el('div', { class: 'row' });
    actions.append(
      el('button', { onclick: () => app.openEditor(p, Math.round(partValueAt(p, 'frame', f))) }, 'Draw / edit'),
      el('button', { onclick: () => app.duplicatePart(p) }, 'Duplicate'),
      el('button', {
        class: 'danger',
        onclick: () => {
          const subs = getDescendants(app.project.parts, p.id);
          if (!confirm(`Delete ${p.name}${subs.length ? ' and its ' + subs.length + ' child parts' : ''}?`)) return;
          app.saveBefore();
          app.project.parts = app.project.parts.filter(q => q.id !== p.id && !subs.some(s => s.id === q.id));
          app.select(null);
          app.commit('delete part');
        }
      }, 'Delete')
    );
    const zrow = el('div', { class: 'row' });
    const zbtn = (dir) => el('button', {
      onclick: () => {
        const i = app.project.parts.indexOf(p);
        const j = clamp(i + dir, 0, app.project.parts.length - 1);
        app.project.parts.splice(i, 1);
        app.project.parts.splice(j, 0, p);
        app.commit('reorder');
      }
    }, dir < 0 ? 'Back' : 'Front');
    zrow.append(el('label', {}, 'Layer'), zbtn(-1), zbtn(1));
    box.append(actions, zrow);
    return box;
  }

  function cameraEditor() {
    const box = el('div');
    box.append(sect('Camera'));
    box.append(el('p', { style: 'color:var(--dim)' }, 'Drag the stage to pan, mouse wheel to zoom. Turn on Auto-key to animate the camera.'));
    const f = Math.round(app.playhead);
    const cam = app.project.camera;
    const write = (prop, v) => {
      if (app.autokey || app.recMotion) setPartKey(cam, prop, f, v);
      else cam[prop] = v;
      app.requestRender();
    };
    box.append(slider('Zoom', 0.2, 5, 0.01, cameraValueAt(cam, 'zoom', f), v => write('zoom', v), () => app.commit('camera'), v => Math.round(v * 100) + '%'));
    box.append(slider('X', -2000, 3000, 1, cameraValueAt(cam, 'x', f), v => write('x', v), () => app.commit('camera'), v => Math.round(v)));
    box.append(slider('Y', -2000, 3000, 1, cameraValueAt(cam, 'y', f), v => write('y', v), () => app.commit('camera'), v => Math.round(v)));
    box.append(el('div', { class: 'row' },
      el('button', { onclick: () => { app.keyAll(cam); } }, 'Key camera'),
      el('button', { onclick: () => { for (const k of Object.keys(cam.keys)) cam.keys[k] = []; app.commit('clear cam keys'); } }, 'Clear keys')
    ));
    return box;
  }

  function audioEditor(clip) {
    const box = el('div');
    const entry = app.project.lib.audio[clip.src];
    box.append(sect('Voice: ' + clip.name));
    const name = el('input', { type: 'text', value: clip.name, style: 'width:100%' });
    name.addEventListener('change', () => { clip.name = name.value; app.commit('rename'); });
    box.append(name);
    const write = (prop, v) => {
      clip.fx[prop] = v;
      app.requestRender();
    };
    box.append(slider('Pitch', -24, 24, 1, clip.fx.pitch, v => write('pitch', v), () => app.commit('pitch'), v => v + ' st'));
    box.append(slider('Speed', 0.5, 2, 0.05, clip.fx.speed, v => write('speed', v), () => app.commit('speed'), v => v + 'x'));
    box.append(slider('Reverb', 0, 100, 1, clip.fx.reverb, v => write('reverb', v), () => app.commit('reverb'), v => v + '%'));
    box.append(slider('Robot', 0, 100, 1, clip.fx.robot, v => write('robot', v), () => app.commit('robot'), v => v + '%'));
    box.append(slider('Volume', 0, 2, 0.05, clip.fx.vol, v => write('vol', v), () => app.commit('volume'), v => Math.round(v * 100) + '%'));

    const presets = el('div', { class: 'row' });
    const P = [['Clean', {}], ['Deep', { pitch: -5 }], ['Chipmunk', { pitch: 8 }], ['Monster', { pitch: -9, reverb: 40 }], ['Robot', { robot: 70 }], ['Ghost', { pitch: -3, reverb: 85 }], ['Phone', { pitch: 2, reverb: 10, vol: 1.4 }]];
    for (const [nm, fx] of P) {
      presets.append(el('button', {
        onclick: () => {
          Object.assign(clip.fx, { pitch: 0, speed: 1, reverb: 0, robot: 0, vol: 1 }, fx);
          app.commit('preset');
          app.refreshPanels();
        }
      }, nm));
    }
    box.append(presets);

    const actions = el('div', { class: 'row' });
    actions.append(
      el('button', { onclick: () => app.testClip(clip) }, 'Test'),
      el('button', {
        title: 'Generate mouth keys on the selected part from this audio',
        onclick: () => {
          const sel = app.selection;
          const p = sel && sel.type === 'part' ? app.project.parts.find(q => q.id === sel.id) : null;
          if (!p || p.images.length < 2) {
            alert('First click a mouth/shape part in the timeline (a part with 2+ shapes), then use this.');
            return;
          }
          if (!entry) return;
          app.saveBefore();
          const vis = analyzeVisemes(entry.data, entry.sr, app.project.fps);
          p.keys.frame = [];
          let prev = -1;
          vis.forEach((v, i) => {
            const fr = clip.start + i;
            if (fr >= app.project.frames) return;
            if (v !== prev) {
              setPartKey(p, 'frame', fr, v);
              prev = v;
            }
          });
          app.commit('auto lipsync');
        }
      }, 'Auto lipsync'),
      el('button', {
        class: 'danger',
        onclick: () => {
          if (!confirm('Delete this audio clip?')) return;
          app.saveBefore();
          app.project.audio = app.project.audio.filter(c => c.id !== clip.id);
          app.select(null);
          app.commit('delete audio');
        }
      }, 'Delete')
    );
    box.append(actions);
    box.append(el('p', { style: 'color:var(--dim)' }, `start frame ${clip.start}, length ${entry ? (entry.data.length / entry.sr).toFixed(1) : '?'}s (before speed). Drag the clip in the Audio row to move it.`));
    return box;
  }

  function sceneEditor() {
    const box = el('div');
    box.append(sect('Scene'));
    const len = el('input', { type: 'number', value: app.project.frames, min: 24, max: 7200, style: 'width:70px' });
    len.addEventListener('change', () => {
      app.project.frames = clamp(Math.round(+len.value) || 288, 24, 7200);
      app.commit('length');
    });
    const fps = el('input', { type: 'number', value: app.project.fps, min: 8, max: 60, style: 'width:50px' });
    fps.addEventListener('change', () => {
      app.project.fps = clamp(Math.round(+fps.value) || 24, 8, 60);
      app.commit('fps');
    });
    box.append(el('div', { class: 'row' }, el('label', {}, 'Length'), len, 'frames'));
    box.append(el('div', { class: 'row' }, el('label', {}, 'FPS'), fps));
    box.append(el('p', { style: 'color:var(--dim)' },
      'Click a part on the stage or in the timeline to edit it. Click Camera (left) to edit the camera.'));
    return box;
  }

  app.refreshPanels = () => {
    props.innerHTML = '';
    const sel = app.selection;
    if (sel && sel.type === 'part') {
      const p = app.project.parts.find(q => q.id === sel.id);
      if (p) {
        props.append(partEditor(p));
        return;
      }
    }
    if (sel && sel.type === 'camera') {
      props.append(cameraEditor());
      return;
    }
    if (sel && sel.type === 'audio') {
      const c = app.project.audio.find(q => q.id === sel.id);
      if (c) {
        props.append(audioEditor(c));
        return;
      }
    }
    props.append(sceneEditor());
  };
}
