export function analyzeVisemes(data, sr, fps) {
  const hop = Math.max(1, Math.round(sr / fps));
  const win = Math.round(hop * 1.5);
  const n = Math.max(0, Math.floor((data.length - win) / hop) + 1);
  if (n < 2) return [];
  const e = new Float32Array(n);
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0, cross = 0, prev = 0;
    const off = i * hop;
    for (let j = 0; j < win; j++) {
      const s = data[off + j] || 0;
      sum += s * s;
      if (j > 0 && ((s < 0 && prev >= 0) || (s >= 0 && prev < 0))) cross++;
      prev = s;
    }
    e[i] = 20 * Math.log10(Math.sqrt(sum / win) + 1e-9);
    z[i] = cross / (win - 1);
  }
  const es = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    es[i] = (e[Math.max(0, i - 1)] + e[i] + e[Math.min(n - 1, i + 1)]) / 3;
  }
  let maxE = -120;
  for (const v of es) maxE = Math.max(maxE, v);
  const quiet = Math.max(-42, maxE - 20);
  const vis = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    if (es[i] < quiet) vis[i] = 0;
    else if (z[i] > 0.16) vis[i] = 2;
    else if (z[i] < 0.06) vis[i] = 3;
    else vis[i] = 1;
  }
  for (let i = 1; i < n - 1; i++) {
    if (vis[i] !== vis[i - 1] && vis[i] !== vis[i + 1]) vis[i] = vis[i - 1];
  }
  return Array.from(vis);
}
