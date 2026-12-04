import { AUDIO_WORKLETS } from './worklets.js';
import { clipDuration } from '../core/state.js';

function makeImpulse(ctx, seconds = 1.4) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
  }
  return buf;
}

export class Engine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.streamDest = null;
    this.nodes = [];
    this.buffers = new Map();
    this.monitorNodes = null;
  }

  async ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
    const url = URL.createObjectURL(new Blob([AUDIO_WORKLETS], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
  }

  audioBuffer(id, entry) {
    if (this.buffers.has(id)) return this.buffers.get(id);
    const buf = this.ctx.createBuffer(1, entry.data.length, entry.sr);
    buf.copyToChannel(entry.data, 0);
    this.buffers.set(id, buf);
    return buf;
  }

  chainFor(src, fx, t) {
    const ctx = this.ctx;
    let head = src;
    if (fx.pitch) {
      const pitch = new AudioWorkletNode(ctx, 'pitch-shift');
      pitch.parameters.get('semitones').value = fx.pitch;
      head.connect(pitch);
      head = pitch;
    }
    const vol = ctx.createGain();
    vol.gain.value = fx.vol ?? 1;
    head.connect(vol);
    head = vol;
    if (fx.robot > 0) {
      const amt = fx.robot / 100;
      const ring = ctx.createGain();
      ring.gain.value = 0;
      const osc = ctx.createOscillator();
      osc.frequency.value = 65;
      const depth = ctx.createGain();
      depth.gain.value = amt;
      osc.connect(depth);
      depth.connect(ring.gain);
      const dry = ctx.createGain();
      dry.gain.value = 1 - amt * 0.6;
      const wet = ctx.createGain();
      wet.gain.value = amt;
      const mix = ctx.createGain();
      head.connect(dry);
      dry.connect(mix);
      head.connect(ring);
      ring.connect(wet);
      wet.connect(mix);
      head = mix;
      osc.start(t);
      this.nodes.push({ stop: () => { try { osc.stop(); } catch (e) {} } });
    }
    if (fx.reverb > 0) {
      if (!this.impulse) this.impulse = makeImpulse(ctx);
      const conv = ctx.createConvolver();
      conv.buffer = this.impulse;
      const amt = fx.reverb / 100;
      const dry = ctx.createGain();
      dry.gain.value = 1 - amt * 0.5;
      const wet = ctx.createGain();
      wet.gain.value = amt * 0.9;
      head.connect(dry);
      dry.connect(this.master);
      head.connect(conv);
      conv.connect(wet);
      wet.connect(this.master);
    } else {
      head.connect(this.master);
    }
  }

  play(project, scene, fromFrame, onEnd) {
    this.stop();
    const fps = project.fps;
    const t0 = this.ctx.currentTime + 0.08;
    const sec = (f) => f / fps;
    for (const clip of scene.audio) {
      const entry = project.lib.audio[clip.src];
      if (!entry) continue;
      const dur = clipDuration(clip, project.lib);
      const endF = clip.start + dur * fps;
      if (endF <= fromFrame || clip.start >= scene.frames) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = this.audioBuffer(clip.src, entry);
      src.playbackRate.value = clip.fx.speed || 1;
      const when = t0 + Math.max(0, sec(clip.start) - sec(fromFrame));
      const offset = Math.max(0, sec(fromFrame) - sec(clip.start)) * (clip.fx.speed || 1);
      const playSec = Math.min(endF, scene.frames + 1) - Math.max(clip.start, fromFrame);
      if (playSec <= 0) continue;
      src.start(when, offset, playSec / (clip.fx.speed || 1));
      this.nodes.push({ src });
      this.chainFor(src, clip.fx, when);
    }
    this.t0 = t0;
    this.fromFrame = fromFrame;
    this.onEnd = onEnd;
  }

  stop() {
    for (const n of this.nodes) {
      try { if (n.src) n.src.stop(); } catch (e) {}
      try { if (n.stop) n.stop(); } catch (e) {}
    }
    this.nodes = [];
  }

  async startRecord() {
    await this.ensure();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true }
    });
    const src = this.ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(this.ctx, 'rec-proc');
    const chunks = [];
    node.port.onmessage = (e) => chunks.push(e.data);
    src.connect(node);
    const sr = this.ctx.sampleRate;
    let monitor = null;
    const ctx = this.ctx;
    const master = this.master;
    return {
      setMonitor(on, semitones) {
        if (on && !monitor) {
          monitor = new AudioWorkletNode(ctx, 'pitch-shift');
          monitor.parameters.get('semitones').value = semitones;
          src.connect(monitor);
          monitor.connect(master);
        } else if (!on && monitor) {
          try { src.disconnect(monitor); monitor.disconnect(); } catch (e) {}
          monitor = null;
        } else if (on && monitor) {
          monitor.parameters.get('semitones').value = semitones;
        }
      },
      stop: () => new Promise((resolve) => {
        try { src.disconnect(); } catch (e) {}
        stream.getTracks().forEach((t) => t.stop());
        const len = chunks.reduce((a, c) => a + c.length, 0);
        const data = new Float32Array(len);
        let o = 0;
        for (const c of chunks) { data.set(c, o); o += c.length; }
        resolve({ data, sr });
      })
    };
  }

  async captureStreamFor(project) {
    await this.ensure();
    if (!this.streamDest) {
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.master.connect(this.streamDest);
    }
    return this.streamDest;
  }
}
