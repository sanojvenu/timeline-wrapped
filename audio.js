/* Pure Web Audio Synthesizer (Zero External MP3s) + Custom Audio Trimmer */
window.ReelAudio = (function () {
  function midi(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // Synthesize a full 32s AudioBuffer for either 'dark' (120 BPM synth) or 'editorial' (104 BPM acoustic)
  async function createBuiltinBuffer(theme, duration = 32.0) {
    const sr = 44100;
    const len = Math.floor(sr * duration);
    const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, len, sr);
    const out = ctx.createBuffer(2, len, sr);
    const L = out.getChannelData(0);
    const R = out.getChannelData(1);

    let seed = theme === 'dark' ? 202601 : 202602;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };

    const add = (idx, l, r) => {
      if (idx >= 0 && idx < len) { L[idx] += l; R[idx] += r; }
    };

    if (theme === 'gmaps') {
      // Bright, upbeat modern tech-travel pop groove (116 BPM, C major)
      const beat = 60 / 116;
      const chords = [
        [60, 64, 67, 71], [55, 59, 62, 67], [57, 60, 64, 67], [53, 57, 60, 64],
      ];
      const pat = [0, 2, 1, 3, 2, 1, 3, 2];
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const ci = Math.floor(t / (beat * 4)) % chords.length;
        const ch = chords[ci];
        let env = 1;
        if (t < 0.4) env = t / 0.4;
        if (t > duration - 1.8) env = Math.max(0, (duration - t) / 1.8);
        const side = (t >= 2.0 && t < duration - 2.5) ? (0.76 + 0.24 * Math.pow((t % beat) / beat, 0.5)) : 1;
        const pad = (Math.sin(2 * Math.PI * midi(ch[0] - 12) * t) * 0.16 +
                     Math.sin(2 * Math.PI * midi(ch[1]) * t) * 0.08 +
                     Math.sin(2 * Math.PI * midi(ch[2]) * t) * 0.08) * env * side;
        L[i] += pad; R[i] += pad;
      }
      for (let s = 0; s < Math.floor(duration / (beat / 2)) - 4; s++) {
        const st = s * (beat / 2);
        const ch = chords[Math.floor(st / (beat * 4)) % chords.length];
        const f = midi(ch[pat[s % pat.length]] + 12);
        const idx0 = Math.floor(st * sr);
        const pan = s % 2 ? 0.3 : -0.3;
        for (let j = 0; j < Math.floor(0.28 * sr); j++) {
          const lt = j / sr;
          const v = (Math.sin(2 * Math.PI * f * lt) + 0.25 * Math.sin(4 * Math.PI * f * lt)) * Math.min(1, lt / 0.004) * Math.exp(-lt * 11) * 0.11;
          add(idx0 + j, v * (1 - Math.max(0, pan)), v * (1 + Math.min(0, pan)));
        }
      }
      for (let b = 4; b < Math.floor(duration / beat) - 4; b++) {
        const idx0 = Math.floor(b * beat * sr);
        for (let j = 0; j < Math.floor(0.2 * sr); j++) {
          const lt = j / sr;
          const v = Math.sin(2 * Math.PI * (52 + 80 * Math.exp(-lt * 28)) * lt) * Math.exp(-lt * 14) * 0.22;
          add(idx0 + j, v, v);
        }
        if (b % 2 === 1) {
          for (let j = 0; j < Math.floor(0.055 * sr); j++) {
            const lt = j / sr;
            const v = rand() * Math.exp(-lt * 65) * 0.055;
            add(idx0 + j, v, v);
          }
        }
      }
    } else if (theme === 'dark') {
      const beat = 0.5; // 120 BPM
      const chords = [
        [53, 60, 64, 69], [55, 62, 64, 67], [52, 59, 62, 67], [57, 60, 64, 67],
        [53, 57, 60, 64], [55, 59, 62, 67], [48, 55, 59, 64], [53, 60, 64, 67],
      ];
      const arp = [0, 2, 1, 3, 2, 3, 1, 2];

      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const ci = Math.min(chords.length - 1, Math.floor(t / 4));
        const ch = chords[ci];
        const lt = t % 4;
        let env = Math.min(1, lt / 0.4) * Math.min(1, (4 - lt) / 0.4);
        if (t < 0.6) env *= t / 0.6;
        if (t > duration - 2.0) env *= Math.max(0, (duration - t) / 2.0);
        const side = (t >= 3.5 && t < 28) ? (0.68 + 0.32 * Math.pow((t % beat) / beat, 0.55)) : 1;
        let pl = 0, pr = 0;
        for (let n = 0; n < ch.length; n++) {
          const f = midi(ch[n]);
          pl += Math.sin(2 * Math.PI * f * t) * 0.14;
          pr += Math.sin(2 * Math.PI * f * (1 + (n % 2 ? 0.003 : -0.003)) * t) * 0.14;
        }
        const bass = Math.sin(2 * Math.PI * midi(ch[0] - 12) * t) * 0.18 * env * side;
        L[i] += pl * env * side * 0.55 + bass;
        R[i] += pr * env * side * 0.55 + bass;
      }

      // Arpeggio
      for (let s = 3; s < Math.floor(duration / 0.25) - 6; s++) {
        const st = s * 0.25;
        const ch = chords[Math.min(chords.length - 1, Math.floor(st / 4))];
        const f = midi(ch[arp[s % arp.length]] + 12);
        const idx0 = Math.floor(st * sr);
        const nLen = Math.floor(0.32 * sr);
        const pan = s % 2 ? 0.35 : -0.35;
        for (let j = 0; j < nLen; j++) {
          const lt = j / sr;
          const v = Math.sin(2 * Math.PI * f * lt) * Math.min(1, lt / 0.004) * Math.exp(-lt * 10) * 0.12;
          add(idx0 + j, v * (1 - Math.max(0, pan)), v * (1 + Math.min(0, pan)));
        }
      }

      // Kick
      for (let b = 8; b < 56; b++) {
        const idx0 = Math.floor(b * beat * sr);
        const nLen = Math.floor(0.24 * sr);
        for (let j = 0; j < nLen; j++) {
          const lt = j / sr;
          const v = Math.sin(2 * Math.PI * (48 + 90 * Math.exp(-lt * 30)) * lt) * Math.exp(-lt * 12) * 0.26;
          add(idx0 + j, v, v);
        }
      }
    } else {
      // Editorial warm acoustic 104 BPM
      const beat = 60 / 104;
      const bar = beat * 4;
      const prog = [
        { root: 43, g: [50, 55, 59, 62, 66] },
        { root: 47, g: [50, 54, 59, 62, 66] },
        { root: 48, g: [52, 55, 59, 60, 64] },
        { root: 50, g: [50, 54, 57, 60, 64] },
      ];
      const pluck = (startT, m, dur, gain, pan) => {
        const f = midi(m);
        const pLen = Math.max(2, Math.floor(sr / f));
        const ring = new Float32Array(pLen);
        let prev = 0;
        for (let i = 0; i < pLen; i++) { prev = prev * 0.45 + rand() * 0.55; ring[i] = prev; }
        let p = 0;
        const idx0 = Math.floor(startT * sr);
        const nLen = Math.floor(dur * sr);
        for (let i = 0; i < nLen; i++) {
          const cur = ring[p], ni = (p + 1) % pLen;
          ring[p] = (cur * 0.45 + ring[ni] * 0.55) * 0.996;
          p = ni;
          const lt = i / sr;
          const v = cur * Math.min(1, lt / 0.006) * Math.exp(-lt * 1.6) * gain;
          add(idx0 + i, v * (1 - Math.max(0, pan)), v * (1 + Math.min(0, pan)));
        }
      };

      const totalBars = Math.ceil(duration / bar);
      for (let b = 0; b < totalBars; b++) {
        const bt = b * bar;
        if (bt > duration - 0.6) break;
        const ch = prog[b % prog.length];
        [0, 1.5, 2.5, 3.5].forEach((off, k) => {
          const notes = k === 0 ? ch.g : ch.g.slice(1, 4);
          notes.forEach((m, i) => {
            const t0 = bt + off * beat + i * 0.018;
            if (t0 < duration - 0.5) pluck(t0, m, 1.9, 0.28 * (k === 0 ? 1 : 0.65), -0.3 + i * 0.2);
          });
        });
        // Warm bass
        const bIdx = Math.floor(bt * sr);
        const bLen = Math.floor(beat * 1.8 * sr);
        for (let j = 0; j < bLen; j++) {
          const lt = j / sr;
          const v = Math.sin(2 * Math.PI * midi(ch.root) * lt) * Math.min(1, lt / 0.015) * Math.exp(-lt * 3) * 0.22;
          add(bIdx + j, v, v);
        }
      }

      // Soft rim & shaker
      for (let b = 8; b < Math.floor(duration / beat) - 4; b++) {
        const t = b * beat;
        const idx0 = Math.floor(t * sr);
        if (b % 4 === 1 || b % 4 === 3) {
          for (let j = 0; j < Math.floor(0.05 * sr); j++) {
            const lt = j / sr;
            const v = (Math.sin(2 * Math.PI * 980 * lt) * 0.4 + rand() * 0.35) * Math.exp(-lt * 80) * 0.1;
            add(idx0 + j, v, v);
          }
        }
      }
    }

    // Soft normalize + master fade
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let env = 1;
      if (t < 0.4) env = t / 0.4;
      if (t > duration - 1.8) env = Math.max(0, (duration - t) / 1.8);
      L[i] = Math.tanh(L[i] * env * 1.1);
      R[i] = Math.tanh(R[i] * env * 1.1);
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    }
    const norm = peak > 0 ? 0.85 / peak : 1;
    for (let i = 0; i < len; i++) { L[i] *= norm; R[i] *= norm; }
    return out;
  }

  return { createBuiltinBuffer };
})();
