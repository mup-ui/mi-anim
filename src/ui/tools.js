import { el } from '../core/util.js';

export function initTools(app) {
  const bar = document.getElementById('tools');
  const buttons = [];

  const sep = () => bar.append(el('div', { class: 'tool-sep' }));

  const btn = (id, label, title, onclick) => {
    const b = el('button', { title }, label);
    b.dataset.tool = id;
    b.addEventListener('click', onclick);
    bar.append(b);
    buttons.push([id, b]);
    return b;
  };

  const toolBtn = (id, label, title) => btn(id, label, title, () => app.setTool(id));

  toolBtn('select', 'Select (V)', 'Pick and pose parts on the stage');
  toolBtn('camera', 'Camera (C)', 'Drag to move the animatable camera, wheel also zooms it');
  toolBtn('hand', 'Hand (H)', 'Pan your view of the stage (this is not the camera)');
  toolBtn('text', 'Text (T)', 'Click the stage to place a text piece');
  sep();
  btn('draw', 'Draw / edit', 'Open the drawing editor for the selected part', () => {
    const p = app.selectedPart();
    if (!p) return alert('Select a part first.');
    app.openEditor(p, Math.round(app.currentFrame(p, 'frame')));
  });
  btn('newpart', 'New part', 'Draw a new piece', () => app.insertPart());
  btn('imagepart', 'Image part', 'Bring in a drawing or photo as a piece', () => app.insertImagePart());
  btn('puppet', 'Puppet', 'Add a ready-made paper doll', () => app.insertPuppet());
  sep();
  btn('record', 'Record mic', 'Record your voice at the playhead', () => app.toggleRecord());
  const mon = btn('monitor', 'Monitor: OFF', 'Hear your voice with effects while recording', () => app.toggleMonitor());
  app._monitorBtn = mon;
  sep();
  const color = el('input', { type: 'color', value: app.drawColor || '#111111', title: 'Color for new text and drawings' });
  color.addEventListener('input', () => { app.drawColor = color.value; });
  const cwrap = el('div', { class: 'tool-color' }, el('span', {}, 'Color'), color);
  bar.append(cwrap);

  app.markTools = () => {
    for (const [id, b] of buttons) {
      b.classList.toggle('on', app.tool === id);
    }
  };
  app.markTools();
}
