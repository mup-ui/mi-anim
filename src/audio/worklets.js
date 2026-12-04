export const AUDIO_WORKLETS = `
class PitchShift extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'semitones', defaultValue: 0, minValue: -24, maxValue: 24, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.G = 2048;
    this.buf = new Float32Array(this.G * 2);
    this.wpos = 0;
    this.d = [this.G * 0.75, this.G * 0.25];
  }
  process(inputs, outputs, params) {
    const output = outputs[0];
    if (!output || !output.length) return true;
    const n = output[0].length;
    const input = inputs[0];
    const st = params.semitones.length ? params.semitones[0] : 0;
    if (!input || !input.length || st === 0) {
      for (let ch = 0; ch < output.length; ch++) {
        const ic = input && input[Math.min(ch, input.length - 1)];
        if (ic) output[ch].set(ic);
        else output[ch].fill(0);
      }
      this.wpos += n;
      return true;
    }
    const ratio = Math.pow(2, st / 12);
    const G = this.G, mask = G * 2 - 1;
    const mono = new Float32Array(n);
    for (let ch = 0; ch < input.length; ch++) {
      const ic = input[ch];
      for (let i = 0; i < n; i++) mono[i] += ic[i] / input.length;
    }
    const out = output[0];
    for (let i = 0; i < n; i++) {
      this.buf[this.wpos & mask] = mono[i];
      let s = 0;
      for (let v = 0; v < 2; v++) {
        this.d[v] -= ratio - 1;
        if (this.d[v] <= 0) this.d[v] += G;
        else if (this.d[v] > G) this.d[v] -= G;
        const rp = this.wpos - this.d[v];
        const i0 = Math.floor(rp);
        const frac = rp - i0;
        const s0 = this.buf[i0 & mask];
        const s1 = this.buf[(i0 + 1) & mask];
        const w = 0.5 - 0.5 * Math.cos(Math.PI * 2 * this.d[v] / G);
        s += w * (s0 + (s1 - s0) * frac);
      }
      out[i] = s;
      for (let ch = 1; ch < output.length; ch++) output[ch][i] = s;
      this.wpos++;
    }
    return true;
  }
}
registerProcessor('pitch-shift', PitchShift);

class RecProc extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('rec-proc', RecProc);
`;
