import { el, clamp, textPrompt } from '../core/util.js';
import { makePart, setPartKey, partValueAt, cameraValueAt, getDescendants, getScene, VISEME_NAMES } from '../core/state.js';
import { analyzeVisemes } from '../audio/lipsync.js';

export function initPanels(app) {
  const props = document.getElementById('props');
  const library = document.getElementById('library');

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
    const scene = app.scene();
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
    box.append(slider('Opacity', 0, 1, 0.01, cur('opacity'), v => write('opacity', v), () => app.commit('opacity'), v => Math.round(v * 100) + '%'));

    const parents = el('select', { style: 'max-width:150px' });
    parents.append(el('option', { value: '' }, 'no parent'));
    for (const q of scene.parts) {
      if (q.id === p.id) continue;
      if (getDescendants(scene.parts, p.id).some(d => d.id === q.id)) continue;
      parents.append(el('option', { value: q.id, selected: q.id === p.parent ? '' : undefined }, q.name));
    }
    parents.addEventListener('change', () => {
      p.parent = parents.value || null;
      app.commit('parent');
    });
    box.append(el('div', { class: 'row' }, el('label', {}, 'Parent'), parents));

    box.append(el('div', { class: 'row' },
      el('button', { onclick: () => app.keyPose(p) }, 'Key pose'),
      el('button', { onclick: () => { for (const k of Object.keys(p.keys)) p.keys[k] = []; app.commit('clear keys'); } }, 'Clear keys')
    ));

    if (p.images.length > 1) {
      box.append(sect('Mouth / shape (key at playhead)'));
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
      el('button', { onclick: () => app.duplicateSelection() }, 'Duplicate'),
      el('button', { onclick: () => app.copySelection() }, 'Copy'),
      el('button', {
        class: 'danger',
        onclick: () => {
          const subs = getDescendants(scene.parts, p.id);
          if (!confirm(`Delete ${p.name}${subs.length ? ' and its ' + subs.length + ' child parts' : ''}?`)) return;
          app.deletePart(p);
        }
      }, 'Delete')
    );
    const zrow = el('div', { class: 'row' });
    const zbtn = (dir) => el('button', {
      onclick: () => {
        const i = scene.parts.indexOf(p);
        const j = clamp(i + dir, 0, scene.parts.length - 1);
        scene.parts.splice(i, 1);
        scene.parts.splice(j, 0, p);
        app.commit('reorder');
      }
    }, dir < 0 ? 'Send back' : 'Bring front');
    zrow.append(el('label', {}, 'Layer'), zbtn(-1), zbtn(1));
    box.append(actions, zrow);
    return box;
  }

  function cameraEditor() {
    const scene = app.scene();
    const box = el('div');
    box.append(sect('Camera'));
    box.append(el('p', { class: 'hint' }, 'Pick the Camera tool to drag it. Turn on Auto-key to animate it. The Hand tool only pans your view.'));
    const f = Math.round(app.playhead);
    const cam = scene.camera;
    const write = (prop, v) => {
      if (app.autokey || app.recMotion) setPartKey(cam, prop, f, v);
      else cam[prop] = v;
      app.requestRender();
    };
    box.append(slider('Zoom', 0.2, 5, 0.01, cameraValueAt(cam, 'zoom', f), v => write('zoom', v), () => app.commit('camera'), v => Math.round(v * 100) + '%'));
    box.append(slider('X', -2000, 3000, 1, cameraValueAt(cam, 'x', f), v => write('x', v), () => app.commit('camera'), v => Math.round(v)));
    box.append(slider('Y', -2000, 3000, 1, cameraValueAt(cam, 'y', f), v => write('y', v), () => app.commit('camera'), v => Math.round(v)));
    box.append(el('div', { class: 'row' },
      el('button', { onclick: () => app.keyPose(cam) }, 'Key camera'),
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
          const p = app.selectedPart();
          if (!p || p.images.length < 2) {
            alert('First click a mouth/shape part (a part with 2+ shapes), then use this.');
            return;
          }
          if (!entry) return;
          const vis = analyzeVisemes(entry.data, entry.sr, app.project.fps);
          p.keys.frame = [];
          let prev = -1;
          vis.forEach((v, i) => {
            const fr = clip.start + i;
            if (fr >= app.scene().frames) return;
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
          const scene = app.scene();
          scene.audio = scene.audio.filter(c => c.id !== clip.id);
          app.select(null);
          app.commit('delete audio');
        }
      }, 'Delete')
    );
    box.append(actions);
    box.append(el('p', { class: 'hint' }, `start frame ${clip.start}, length ${entry ? (entry.data.length / entry.sr).toFixed(1) : '?'}s (before speed). Drag the clip in the Audio row to move it.`));
    return box;
  }

  function sceneEditor() {
    const scene = app.scene();
    const box = el('div');
    box.append(sect('Document: ' + scene.name));
    const len = el('input', { type: 'number', value: scene.frames, min: 24, max: 7200, style: 'width:70px' });
    len.addEventListener('change', () => {
      scene.frames = clamp(Math.round(+len.value) || 288, 24, 7200);
      app.commit('length');
    });
    const fps = el('input', { type: 'number', value: app.project.fps, min: 8, max: 60, style: 'width:50px' });
    fps.addEventListener('change', () => {
      app.project.fps = clamp(Math.round(+fps.value) || 24, 8, 60);
      app.commit('fps');
    });
    box.append(el('div', { class: 'row' }, el('label', {}, 'Length'), len, 'frames'));
    box.append(el('div', { class: 'row' }, el('label', {}, 'FPS'), fps));

    const bgColor = el('input', { type: 'color', value: scene.bg.color, title: 'Background color' });
    bgColor.addEventListener('input', () => {
      scene.bg.color = bgColor.value;
      scene.bg.image = null;
      app.requestRender();
    });
    bgColor.addEventListener('change', () => app.commit('background color'));
    const bgImage = el('button', { onclick: () => app.pickBackgroundImage() }, 'Background image...');
    box.append(el('div', { class: 'row' }, el('label', {}, 'Background'), bgColor, bgImage));

    box.append(el('p', { class: 'hint' },
      'Click a part on the stage or in the layers list to edit it. Click the Audio row to edit voices.'));
    return box;
  }

  function libImageEditor(libId) {
    const entry = app.project.lib.images[libId];
    if (!entry) return el('div');
    const box = el('div');
    box.append(sect('Library image: ' + entry.name));
    const name = el('input', { type: 'text', value: entry.name, style: 'width:100%' });
    name.addEventListener('change', () => { entry.name = name.value; app.commit('rename'); });
    box.append(name);
    box.append(el('p', { class: 'hint' }, `${entry.w} x ${entry.h} px`));
    const usedBy = [];
    for (const s of app.project.scenes) {
      for (const p of s.parts) {
        if (p.images.includes(libId)) usedBy.push(s.name + ' / ' + p.name);
        if (s.bg.image === libId) usedBy.push(s.name + ' / background');
      }
    }
    if (usedBy.length) box.append(el('p', { class: 'hint' }, 'Used by: ' + usedBy.join(', ')));
    box.append(el('div', { class: 'row' },
      el('button', { onclick: () => app.insertPartFromLib(libId) }, 'Insert as part'),
      el('button', {
        onclick: () => {
          const scene = app.scene();
          scene.bg.image = libId;
          app.commit('set background');
          app.select(null);
        }
      }, 'Set as background')
    ));
    if (!usedBy.length) {
      box.append(el('div', { class: 'row' }, el('button', {
        class: 'danger',
        onclick: () => {
          delete app.project.lib.images[libId];
          app.select(null);
          app.commit('delete library image');
        }
      }, 'Delete from library')));
    }
    return box;
  }

  function libAudioEditor(libId) {
    const entry = app.project.lib.audio[libId];
    if (!entry) return el('div');
    const box = el('div');
    box.append(sect('Library audio: ' + entry.name));
    const name = el('input', { type: 'text', value: entry.name, style: 'width:100%' });
    name.addEventListener('change', () => { entry.name = name.value; app.commit('rename'); });
    box.append(name);
    box.append(el('p', { class: 'hint' }, `${(entry.data.length / entry.sr).toFixed(1)}s`));
    const used = app.project.scenes.some(s => s.audio.some(c => c.src === libId));
    box.append(el('div', { class: 'row' },
      el('button', { onclick: () => app.insertAudioAtPlayhead(libId) }, 'Insert at playhead')
    ));
    if (!used) {
      box.append(el('div', { class: 'row' }, el('button', {
        class: 'danger',
        onclick: () => {
          delete app.project.lib.audio[libId];
          app.select(null);
          app.commit('delete library audio');
        }
      }, 'Delete from library')));
    }
    return box;
  }

  function buildLibrary() {
    library.innerHTML = '';
    const imgs = Object.entries(app.project.lib.images);
    const auds = Object.entries(app.project.lib.audio);
    if (!imgs.length && !auds.length) {
      library.append(el('p', { class: 'hint' }, 'Images and audio you add appear here.'));
      return;
    }
    for (const [id, entry] of imgs) {
      const thumb = el('canvas', { width: 34, height: 34, class: 'lib-icon' });
      const tctx = thumb.getContext('2d');
      const bmp = app.bitmaps.get(id);
      if (bmp) {
        const s = Math.min(34 / bmp.width, 34 / bmp.height);
        tctx.drawImage(bmp, (34 - bmp.width * s) / 2, (34 - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
      }
      const item = el('div', {
        class: 'lib-item' + (app.selection?.type === 'libimg' && app.selection.id === id ? ' sel' : ''),
        title: entry.name
      }, thumb, el('span', { class: 'lib-name' }, entry.name));
      item.addEventListener('click', () => app.select({ type: 'libimg', id }));
      library.append(item);
    }
    for (const [id, entry] of auds) {
      const item = el('div', {
        class: 'lib-item' + (app.selection?.type === 'libaudio' && app.selection.id === id ? ' sel' : ''),
        title: entry.name
      }, el('span', { class: 'lib-icon' }, '\u266b'), el('span', { class: 'lib-name' }, entry.name + ' (' + (entry.data.length / entry.sr).toFixed(1) + 's)'));
      item.addEventListener('click', () => app.select({ type: 'libaudio', id }));
      library.append(item);
    }
  }

  app.refreshPanels = () => {
    library && buildLibrary();
    props.innerHTML = '';
    const sel = app.selection;
    if (sel && sel.type === 'part') {
      const p = app.scene().parts.find(q => q.id === sel.id);
      if (p) return props.append(partEditor(p));
    }
    if (sel && sel.type === 'camera') return props.append(cameraEditor());
    if (sel && sel.type === 'audio') {
      const c = app.scene().audio.find(q => q.id === sel.id);
      if (c) return props.append(audioEditor(c));
    }
    if (sel && sel.type === 'libimg') return props.append(libImageEditor(sel.id));
    if (sel && sel.type === 'libaudio') return props.append(libAudioEditor(sel.id));
    props.append(sceneEditor());
  };
}
