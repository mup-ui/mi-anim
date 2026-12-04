import { evalKeys, M, encodeWav, decodeWav, setKeyFrame } from '../src/core/util.js';
import { makePart, newProject, getScene, makeScene, migrate, extractSubtree, insertSubtree, worldMatrices, partValueAt, localMatrix } from '../src/core/state.js';
import { analyzeVisemes } from '../src/audio/lipsync.js';
import { AUDIO_WORKLETS } from '../src/audio/worklets.js';
import assert from 'node:assert';

let n = 0;
const ok = (name) => { n++; console.log('ok', name); };

assert.deepEqual(evalKeys([{ f: 0, v: 1 }, { f: 10, v: 3 }], 5), 2);
assert.equal(evalKeys([{ f: 5, v: 7 }], 0), 7);
assert.equal(evalKeys([{ f: 5, v: 7 }], 99), 7);
assert.equal(evalKeys([{ f: 0, v: 1, e: 'h' }, { f: 10, v: 3 }], 5), 1);
assert.equal(evalKeys([{ f: 0, v: 0 }, { f: 10, v: 10 }], 5, true), 0);
assert.equal(evalKeys([{ f: 0, v: 0 }, { f: 10, v: 10 }], 10, true), 10);
ok('evalKeys');

const m = M.mul(M.T(10, 20), M.R(Math.PI / 2));
const [x, y] = M.apply(m, 1, 0);
assert.ok(Math.abs(x - 10) < 1e-9 && Math.abs(y - 21) < 1e-9, 'rotate then translate');
const inv = M.invert(m);
const [rx, ry] = M.apply(inv, x, y);
assert.ok(Math.abs(rx - 1) < 1e-9 && Math.abs(ry) < 1e-9);
const s = M.mul(M.T(5, 5), M.S(2, 3));
assert.deepEqual(M.apply(s, 1, 1), [7, 8]);
ok('matrix math');

const proj = newProject();
assert.equal(proj.version, 2);
const scene = getScene(proj);
assert.ok(scene && Array.isArray(scene.parts), 'getScene returns active scene');
const parent = makePart({ name: 'p', x: 100, y: 50, rot: 90, pivot: { x: 0, y: 0 } });
const child = makePart({ name: 'c', parent: parent.id, x: 10, y: 0, pivot: { x: 0, y: 0 } });
scene.parts.push(parent, child);
const worlds = worldMatrices(scene.parts, 0);
const [wx, wy] = M.apply(worlds.get(child.id), 0, 0);
assert.ok(Math.abs(wx - 100) < 1e-9 && Math.abs(wy - 60) < 1e-9, 'child world pos, parent rotated 90: got ' + wx + ',' + wy);
ok('parent transform chain');

setKeyFrame(parent.keys.x, 0, 0);
setKeyFrame(parent.keys.x, 10, 100);
assert.equal(partValueAt(parent, 'x', 5), 50);
assert.equal(partValueAt(parent, 'x', 20), 100);
ok('part keyframes');

const v1 = {
  fps: 12, frames: 100, name: 'old show',
  bg: { color: '#ffeedd', image: null, mode: 'cover' },
  camera: { x: 10, y: 20, zoom: 2, keys: { x: [], y: [], zoom: [] } },
  parts: [{ id: 'a', name: 'old part', keys: { x: [], y: [], rot: [], sx: [], sy: [] } }],
  audio: [],
  lib: { images: {}, audio: {} }
};
const migrated = migrate(v1);
assert.equal(migrated.version, 2);
assert.equal(migrated.scenes.length, 1);
assert.equal(migrated.fps, 12);
assert.equal(migrated.scenes[0].parts.length, 1);
assert.equal(migrated.scenes[0].bg.color, '#ffeedd');
assert.equal(migrated.scenes[0].camera.zoom, 2);
assert.ok(getScene(migrated).parts[0].id === 'a');
const round = migrate(migrated);
assert.equal(round.scenes.length, 1, 'v2 project passes through unchanged');
ok('v1 to v2 migration');

const scene2 = makeScene('second');
proj.scenes.push(scene2);
proj.activeScene = 1;
assert.equal(getScene(proj).name, 'second');
const root = makePart({ name: 'root' });
const kid = makePart({ name: 'kid', parent: root.id });
getScene(proj).parts.push(root, kid);
const snap = extractSubtree(getScene(proj).parts, root.id);
assert.equal(snap.length, 2);
const pasted = insertSubtree(getScene(proj), snap);
assert.ok(pasted.id !== root.id, 'paste gets a new id');
assert.equal(getScene(proj).parts.length, 4);
ok('scenes + subtree copy/paste');

const wav = encodeWav(new Float32Array([0, 0.5, -0.5, 1, -1]), 44100);
const back = decodeWav(wav);
assert.equal(back.sr, 44100);
assert.equal(back.data.length, 5);
assert.ok(Math.abs(back.data[1] - 0.5) < 0.001);
ok('wav roundtrip');

const sr = 24000;
const silence = new Float32Array(sr);
assert.ok(analyzeVisemes(silence, sr, 24).every(v => v === 0), 'silence -> closed mouth');
const tone = new Float32Array(sr);
for (let i = 0; i < tone.length; i++) tone[i] = Math.sin(2 * Math.PI * 220 * i / sr) * 0.5;
const vis = analyzeVisemes(tone, sr, 24);
assert.ok(vis.length >= 20 && vis.length <= 24, 'frame count ' + vis.length);
assert.ok(vis.some(v => v !== 0), 'voiced tone -> some open viseme: ' + vis.join(','));
ok('lipsync analysis');

const sandbox = {};
const code = AUDIO_WORKLETS.replace(/registerProcessor\([^)]*\);?/g, '');
const factory = new Function('AudioWorkletProcessor', 'sampleRate', code + '; return { PitchShift };');
const { PitchShift } = factory(class { static get parameterDescriptors() { return []; } }, 48000);

function runShift(semitones, freqIn) {
  const sh = new PitchShift();
  const N = 48000;
  const inp = new Float32Array(N);
  for (let i = 0; i < N; i++) inp[i] = Math.sin(2 * Math.PI * freqIn * i / 48000) * 0.8;
  const out = new Float32Array(N);
  const chunk = 128;
  for (let off = 0; off < N; off += chunk) {
    sh.process([[inp.subarray(off, off + chunk)]], [[out.subarray(off, off + chunk)]], { semitones: [semitones] });
  }
  return out;
}

function freqOf(buf) {
  let zc = 0, prev = buf[10];
  for (let i = 11; i < buf.length - 1; i++) {
    if (buf[i] >= 0 && prev < 0) zc++;
    prev = buf[i];
  }
  return zc / ((buf.length - 11) / 48000) / 1;
}

const f0 = 220;
const up = runShift(12, f0);
const fu = freqOf(up.subarray(9600));
const same = runShift(0, f0);
const fs = freqOf(same.subarray(9600));
const down = runShift(-12, f0);
const fd = freqOf(down.subarray(9600));
console.log('freq in', f0, 'shift0 ->', fs.toFixed(1), 'shift+12 ->', fu.toFixed(1), 'shift-12 ->', fd.toFixed(1));
assert.ok(Math.abs(fs - f0) < 15, '0 semitones passes frequency through');
assert.ok(Math.abs(fu - f0 * 2) < 40, '+12 semitones doubles frequency');
assert.ok(Math.abs(fd - f0 / 2) < 15, '-12 semitones halves frequency');
const rms0 = Math.sqrt(same.reduce((a, v) => a + v * v, 0) / same.length);
assert.ok(rms0 > 0.3, 'bypass has no volume loss: rms ' + rms0.toFixed(2));
ok('pitch worklet');

console.log('\nALL', n, 'TEST GROUPS PASSED');
