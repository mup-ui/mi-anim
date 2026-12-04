import { makePart, addLibImage } from './state.js';
import { toRad } from './util.js';

function mkCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.lineJoin = ctx.lineCap = 'round';
  draw(ctx);
  return c;
}

function capsule(ctx, x1, y1, x2, y2, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  const a = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
  ctx.arc(x1, y1, r, a, a + Math.PI);
  ctx.arc(x2, y2, r, a + Math.PI, a + Math.PI * 2);
  ctx.closePath();
  ctx.fill();
}

function headBitmap(skin) {
  return mkCanvas(260, 260, (ctx) => {
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(130, 120, 104, 102, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

function hatBitmap(color) {
  return mkCanvas(240, 130, (ctx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(120, 108, 92, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(14, 96, 212, 30, 12);
    ctx.fill();
    ctx.fillStyle = '#e8b23a';
    ctx.beginPath();
    ctx.arc(120, 34, 13, 0, Math.PI * 2);
    ctx.fill();
  });
}

function eyesBitmap() {
  return mkCanvas(220, 110, (ctx) => {
    for (const cx of [65, 155]) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, 55, 38, 46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a1a1a';
      ctx.beginPath();
      ctx.arc(cx, 60, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function eyesBlinkBitmap() {
  return mkCanvas(220, 110, (ctx) => {
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 9;
    for (const cx of [65, 155]) {
      ctx.beginPath();
      ctx.moveTo(cx - 34, 62);
      ctx.quadraticCurveTo(cx, 78, cx + 34, 62);
      ctx.stroke();
    }
  });
}

function mouthBitmap(kind) {
  return mkCanvas(200, 130, (ctx) => {
    const dark = '#4a1a08';
    ctx.fillStyle = dark;
    ctx.strokeStyle = dark;
    if (kind === 0) {
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(60, 65);
      ctx.lineTo(140, 65);
      ctx.stroke();
    } else if (kind === 1) {
      ctx.beginPath();
      ctx.ellipse(100, 65, 52, 40, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c0392b';
      ctx.beginPath();
      ctx.ellipse(100, 84, 30, 16, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 2) {
      ctx.beginPath();
      ctx.roundRect(38, 52, 124, 22, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(46, 55, 108, 8, 4);
      ctx.fill();
    } else if (kind === 3) {
      ctx.beginPath();
      ctx.arc(100, 68, 27, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.roundRect(52, 56, 96, 15, 7);
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(70, 80);
      ctx.quadraticCurveTo(100, 92, 130, 80);
      ctx.stroke();
    }
  });
}

function bodyBitmap(color) {
  return mkCanvas(220, 260, (ctx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(40, 25);
    ctx.quadraticCurveTo(110, -5, 180, 25);
    ctx.lineTo(200, 240);
    ctx.quadraticCurveTo(110, 268, 20, 240);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(102, 20, 16, 210);
  });
}

function armBitmap(sleeve, skin) {
  return mkCanvas(175, 70, (ctx) => {
    capsule(ctx, 18, 35, 148, 35, 22, sleeve);
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(150, 35, 16, 0, Math.PI * 2);
    ctx.fill();
  });
}

function legBitmap(pants) {
  return mkCanvas(95, 190, (ctx) => {
    capsule(ctx, 47, 22, 47, 150, 25, pants);
    ctx.fillStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.roundRect(20, 148, 55, 32, 12);
    ctx.fill();
  });
}

export function addDefaultPuppet(project, name = 'Kid', opts = {}) {
  const skin = opts.skin || '#ffd9a0';
  const shirt = opts.shirt || '#cf2f3c';
  const pants = opts.pants || '#2b4a8f';
  const hatC = opts.hat || '#3f6fd1';

  const ids = {
    head: addLibImage(project, name + ' head', headBitmap(skin)),
    hat: addLibImage(project, name + ' hat', hatBitmap(hatC)),
    eyes: addLibImage(project, name + ' eyes', eyesBitmap()),
    eyesBlink: addLibImage(project, name + ' eyes blink', eyesBlinkBitmap()),
    body: addLibImage(project, name + ' body', bodyBitmap(shirt)),
    arm: addLibImage(project, name + ' arm', armBitmap(shirt, skin)),
    leg: addLibImage(project, name + ' leg', legBitmap(pants))
  };
  for (let i = 0; i < 5; i++) {
    ids['mouth' + i] = addLibImage(project, name + ' mouth ' + ['closed', 'AH', 'EE', 'OH', 'EF'][i], mouthBitmap(i));
  }

  const cx = opts.x ?? 640;
  const cy = opts.y ?? 430;

  const mk = (o) => {
    const p = makePart(o);
    project.parts.push(p);
    return p;
  };

  const body = mk({ name: name + ' body', images: [ids.body], x: cx, y: cy, pivot: { x: 110, y: 130 } });
  const legL = mk({ name: name + ' leg L', parent: body.id, images: [ids.leg], x: -40, y: 115, pivot: { x: 47, y: 22 } });
  const legR = mk({ name: name + ' leg R', parent: body.id, images: [ids.leg], x: 40, y: 115, pivot: { x: 47, y: 22 } });
  const head = mk({ name: name + ' head', parent: body.id, images: [ids.head], x: 0, y: -105, pivot: { x: 130, y: 240 } });
  const armL = mk({ name: name + ' arm L', parent: body.id, images: [ids.arm], x: -85, y: -60, sx: -1, pivot: { x: 18, y: 35 } });
  const armR = mk({ name: name + ' arm R', parent: body.id, images: [ids.arm], x: 85, y: -60, pivot: { x: 18, y: 35 } });
  const hat = mk({ name: name + ' hat', parent: head.id, images: [ids.hat], x: 0, y: -205, pivot: { x: 120, y: 110 } });
  const eyes = mk({ name: name + ' eyes', parent: head.id, images: [ids.eyes, ids.eyesBlink], x: 0, y: -115, pivot: { x: 110, y: 55 } });
  const mouth = mk({
    name: name + ' mouth', parent: head.id,
    images: [ids.mouth0, ids.mouth1, ids.mouth2, ids.mouth3, ids.mouth4],
    x: 0, y: -60, pivot: { x: 100, y: 65 }
  });

  return { root: body, parts: [body, legL, legR, head, armL, armR, hat, eyes, mouth], mouth };
}

export function duplicateSubtree(project, rootId, rename) {
  const subs = [project.parts.find(p => p.id === rootId)];
  const walk = (id) => {
    for (const p of project.parts) {
      if (p.parent === id) { subs.push(p); walk(p.id); }
    }
  };
  walk(rootId);
  const idMap = new Map();
  for (const p of subs) idMap.set(p.id, 'i' + Math.random().toString(36).slice(2, 10));
  const clones = subs.map(p => ({
    ...JSON.parse(JSON.stringify(p)),
    id: idMap.get(p.id),
    parent: p.parent && idMap.has(p.parent) ? idMap.get(p.parent) : (p.parent === rootId ? null : p.parent),
    x: p.x + 40,
    y: p.y + 20,
    name: rename(p.name)
  }));
  project.parts.push(...clones);
  return clones;
}
