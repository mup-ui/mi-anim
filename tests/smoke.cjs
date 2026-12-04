const { app, BrowserWindow } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1600,
    height: 940,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  const errors = [];
  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    if (level >= 2) errors.push(message);
  });
  win.webContents.on('render-process-gone', (e, details) => {
    console.error('RENDER GONE', details.reason);
    app.exit(3);
  });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await new Promise(r => setTimeout(r, 1500));

  const results = await win.webContents.executeJavaScript(`(async () => {
    const out = {};
    out.parts = window.__app ? window.__app.project.parts.length : -1;
    out.timelineRows = document.querySelectorAll('.row-line').length;
    out.buttons = document.querySelectorAll('#toolbar button').length;
    return out;
  })()`).catch(e => ({ err: String(e) }));

  // exercise the editor + a viseme key + playback through the real DOM
  const ex = await win.webContents.executeJavaScript(`(async () => {
    const app = window.__app;
    if (!app) return { err: 'no __app handle' };
    const mouth = app.project.parts.find(p => p.name.includes('mouth'));
    mouth.keys.frame.push({ f: 0, v: 2, e: 'h' });
    app.seek(0);
    app.select({ type: 'part', id: mouth.id });
    await app.engine.ensure();
    const ctx = app.engine.ctx;
    return { audioState: ctx.state, selection: app.selection.type };
  })()`).catch(e => ({ err: String(e) }));

  console.log('SMOKE-RESULTS', JSON.stringify({ results, ex, consoleErrors: errors.slice(0, 10) }));
  app.exit(errors.length && errors.some(m => m.includes('Uncaught')) ? 1 : 0);
}).catch(e => { console.error('APP FAIL', e); app.exit(2); });
