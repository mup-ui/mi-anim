import { el } from '../core/util.js';

export function initMenubar(app, menus) {
  const bar = document.getElementById('menubar');
  let openDrop = null;
  let openBtn = null;

  const close = () => {
    if (openDrop) openDrop.remove();
    if (openBtn) openBtn.classList.remove('open');
    openDrop = null;
    openBtn = null;
  };

  const open = (btn, menu) => {
    close();
    openBtn = btn;
    btn.classList.add('open');
    const drop = el('div', { class: 'menu-drop' });
    for (const item of menu.items) {
      if (item === '-') {
        drop.append(el('div', { class: 'menu-sep' }));
        continue;
      }
      const row = el('div', { class: 'menu-item' },
        el('span', {}, item.label),
        el('span', { class: 'sc' }, item.sc || ''));
      row.addEventListener('click', () => {
        close();
        try {
          item.act();
        } catch (e) {
          console.error(e);
          alert(e.message || String(e));
        }
      });
      drop.append(row);
    }
    const r = btn.getBoundingClientRect();
    drop.style.left = r.left + 'px';
    drop.style.top = r.bottom + 'px';
    drop.style.position = 'fixed';
    document.body.append(drop);
    openDrop = drop;
  };

  for (const menu of menus) {
    const btn = el('div', { class: 'menu-btn' }, menu.label);
    btn.addEventListener('click', () => (openDrop && openBtn === btn) ? close() : open(btn, menu));
    btn.addEventListener('pointerenter', () => { if (openDrop && openBtn !== btn) open(btn, menu); });
    bar.append(btn);
  }
  document.addEventListener('pointerdown', (e) => {
    if (openDrop && !openDrop.contains(e.target) && e.target !== openBtn && !openBtn?.contains(e.target)) close();
  });
  window.addEventListener('blur', close);
}
