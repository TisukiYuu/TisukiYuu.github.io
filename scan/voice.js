/* 声音分析：解码 → 基频/亮度/气息/节奏 → 音色归类（全部本地计算，无外部服务） */
(function () {
  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  function freqToNote(hz) {
    if (!hz || hz <= 0) return '—';
    var n = Math.round(12 * Math.log2(hz / 440) + 69);
    return NOTE_NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function norm(v, lo, hi) { return clamp((v - lo) / (hi - lo), 0, 1); }
  function quantile(arr, q) {
    if (!arr.length) return 0;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var p = (a.length - 1) * q, i = Math.floor(p), f = p - i;
    return a[i] + (a[i + 1] !== undefined ? (a[i + 1] - a[i]) * f : 0);
  }

  /* ---------- 精简 FFT（radix-2） ---------- */
  function fft(re, im) {
    var n = re.length, i, j, k, len;
    for (i = 1, j = 0; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { var t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (len = 2; len <= n; len <<= 1) {
      var ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        var cr = 1, ci = 0;
        for (k = 0; k < len / 2; k++) {
          var ur = re[i + k], ui = im[i + k];
          var vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
          var vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
          re[i + k] = ur + vr; im[i + k] = ui + vi;
          re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
          var ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }

  /* ---------- 基频（YIN 风格的自相关峰 + 抛物线插值） ---------- */
  function trackPitch(mono, sr) {
    var win = Math.round(sr * 0.056), hop = Math.round(sr * 0.018);
    var minLag = Math.floor(sr / 480), maxLag = Math.floor(sr / 62);
    var frames = [];
    var frameEnd = win;
    var prevRms = -1;
    for (var start = 0; start + win <= mono.length; start += hop) {
      var rms = 0, i;
      for (i = 0; i < win; i++) rms += mono[start + i] * mono[start + i];
      rms = Math.sqrt(rms / win);
      if (rms < 0.006) { frames.push({ f0: 0, r: 0, rms: rms, t: start / sr }); continue; }
      // 去均值
      var mean = 0;
      for (i = 0; i < win; i++) mean += mono[start + i];
      mean /= win;
      var x = new Float32Array(win);
      for (i = 0; i < win; i++) x[i] = mono[start + i] - mean;
      var e0 = 0;
      for (i = 0; i < win; i++) e0 += x[i] * x[i];
      if (e0 <= 1e-9) { frames.push({ f0: 0, r: 0, rms: rms, t: start / sr }); continue; }
      var bestR = 0, bestLag = -1, cand = [];
      for (var tau = minLag; tau <= maxLag && tau < win - 4; tau++) {
        var dot = 0, e1 = 0;
        for (i = 0; i < win - tau; i++) { dot += x[i] * x[i + tau]; e1 += x[i + tau] * x[i + tau]; }
        var r = dot / Math.sqrt(e0 * e1 + 1e-12);
        cand.push(r);
        if (r > bestR) { bestR = r; bestLag = tau; }
      }
      // 可能存在的峰里，挑最靠前且足够高的那个，避免八度误判
      var pick = -1;
      for (var k = 1; k < cand.length - 1; k++) {
        if (cand[k] > cand[k - 1] && cand[k] >= cand[k + 1] && cand[k] > Math.max(0.45, bestR * 0.86)) { pick = k; break; }
      }
      if (pick < 0) pick = bestLag - minLag;
      if (pick >= 0 && bestR > 0.4) {
        var lag = pick + minLag;
        var r0 = cand[pick] || 0, rl = cand[pick - 1] || 0, rr = cand[pick + 1] || 0;
        var denom = (2 * r0 - rl - rr);
        var shift = denom > 1e-6 ? 0.5 * (rl - rr) / denom : 0;
        var f0 = sr / (lag + clamp(shift, -0.5, 0.5));
        if (f0 >= 60 && f0 <= 520) frames.push({ f0: f0, r: r0, rms: rms, t: start / sr });
        else frames.push({ f0: 0, r: 0, rms: rms, t: start / sr });
      } else {
        frames.push({ f0: 0, r: 0, rms: rms, t: start / sr });
      }
    }
    return frames;
  }

  /* ---------- 频谱质心（亮度） ---------- */
  function spectralCentroid(mono, sr) {
    var N = 1024, hop = 512, total = 0, weight = 0;
    var maxFrames = 120, stride = Math.max(1, Math.floor((mono.length / hop) / maxFrames));
    var fi = 0;
    for (var start = 0; start + N <= mono.length; start += hop * stride, fi++) {
      var re = new Float32Array(N), im = new Float32Array(N), i;
      for (i = 0; i < N; i++) re[i] = mono[start + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
      fft(re, im);
      var num = 0, den = 0;
      for (i = 2; i < N / 2; i++) {
        var mag = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
        var f = i * sr / N;
        if (f < 80 || f > 6000) continue;
        num += mag * f; den += mag;
      }
      if (den > 0.0001) { total += num / den; weight += 1; }
    }
    return weight ? total / weight : 1200;
  }

  /* ---------- 语速（包络峰计数，按音节估算） ---------- */
  function syllableRate(mono, sr, totalDur) {
    var hop = Math.round(sr * 0.012), win = Math.round(sr * 0.03);
    var env = [];
    for (var s = 0; s + win <= mono.length; s += hop) {
      var sum = 0;
      for (var i = 0; i < win; i++) sum += mono[s + i] * mono[s + i];
      env.push(Math.sqrt(sum / win));
    }
    if (!env.length) return 0;
    var sorted = env.slice().sort(function (a, b) { return a - b; });
    var peak = sorted[Math.floor(sorted.length * 0.95)] || 1;
    var thr = peak * 0.32, gap = Math.round(0.11 / (hop / sr));
    var count = 0, last = -999;
    for (var k = 1; k < env.length - 1; k++) {
      if (env[k] > thr && env[k] >= env[k - 1] && env[k] > env[k + 1] && k - last >= gap) { count++; last = k; }
    }
    var voiced = 0;
    for (var j = 0; j < env.length; j++) if (env[j] > peak * 0.18) voiced++;
    var speech = voiced * hop / sr;
    return speech > 0.5 ? count / speech : 0;
  }

  /* ---------- 主分析入口 ---------- */
  function analyzeBuffer(buf) {
    var sr = buf.sampleRate;
    var ch = buf.numberOfChannels;
    var n = buf.length;
    var raw = new Float32Array(n);
    for (var c = 0; c < ch; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < n; i++) raw[i] += d[i] / ch;
    }
    // 抽取到 ~16k 以内，速度更快
    var k = Math.max(1, Math.floor(sr / 16000));
    var sr2 = sr / k, m = Math.floor(n / k), mono = new Float32Array(m);
    for (var j = 0; j < m; j++) {
      var s = 0;
      for (var t = 0; t < k; t++) s += raw[j * k + t] || 0;
      mono[j] = s / k;
    }
    var dur = n / sr;
    var frames = trackPitch(mono, sr2);
    var voiced = frames.filter(function (f) { return f.f0 > 0; });
    var f0s = voiced.map(function (f) { return f.f0; });
    var active = frames.filter(function (f) { return f.rms > 0.008; }).length;
    var voicedRatio = active ? voiced.length / active : 0;
    var med = quantile(f0s, 0.5) || 0;
    var p05 = quantile(f0s, 0.05) || med, p95 = quantile(f0s, 0.95) || med;
    var mean = 0;
    for (var q = 0; q < f0s.length; q++) mean += f0s[q];
    mean = f0s.length ? mean / f0s.length : 0;
    var varr = 0;
    for (var w = 0; w < f0s.length; w++) varr += (f0s[w] - mean) * (f0s[w] - mean);
    var std = f0s.length ? Math.sqrt(varr / f0s.length) : 0;
    // jitter：相邻有声帧的相对音高抖动
    var jit = 0, jitN = 0;
    for (var z = 1; z < frames.length; z++) {
      if (frames[z].f0 > 0 && frames[z - 1].f0 > 0) {
        jit += Math.abs(frames[z].f0 - frames[z - 1].f0) / med; jitN++;
      }
    }
    var jitter = jitN ? (jit / jitN) * 100 : 0;
    var rmean = 0;
    for (var r = 0; r < voiced.length; r++) rmean += voiced[r].r;
    rmean = voiced.length ? rmean / voiced.length : 0;
    var rmsAll = 0;
    for (var u = 0; u < m; u++) rmsAll += mono[u] * mono[u];
    rmsAll = Math.sqrt(rmsAll / Math.max(1, m));
    var rmsDb = 20 * Math.log10(rmsAll + 1e-6);
    var centroid = spectralCentroid(mono, sr2);
    var rate = syllableRate(mono, sr2, dur);
    // 气声占比：低 r 的有声帧 / 有声帧
    var breathy = voiced.filter(function (f) { return f.r < 0.62; }).length / Math.max(1, voiced.length);
    return {
      duration: Math.round(dur * 10) / 10,
      medF0: Math.round(med * 10) / 10,
      meanF0: Math.round(mean * 10) / 10,
      minF0: Math.round(p05 * 10) / 10,
      maxF0: Math.round(p95 * 10) / 10,
      stdF0: Math.round(std * 10) / 10,
      varPct: Math.round((med ? std / med : 0) * 1000) / 10,
      jitter: Math.round(jitter * 100) / 100,
      hnr: Math.round(rmean * 1000) / 1000,
      voicedRatio: Math.round(voicedRatio * 1000) / 1000,
      rmsDb: Math.round(rmsDb * 10) / 10,
      centroid: Math.round(centroid),
      rate: Math.round(rate * 10) / 10,
      breathy: Math.round(breathy * 1000) / 1000,
      voicedFrames: voiced.length,
      frameCount: frames.length,
      noteLow: freqToNote(p05),
      noteHigh: freqToNote(p95),
      semitoneSpan: p05 > 0 && p95 > 0 ? Math.round(12 * Math.log2(p95 / p05)) : 0
    };
  }

  function genderGuess(st) {
    var f0 = st.medF0;
    var pFemale = 1 / (1 + Math.exp(-(f0 - 183) / 11));
    var label = pFemale >= 0.62 ? '女声' : (pFemale <= 0.38 ? '男声' : '听不太出');
    return {
      label: label,
      pFemale: pFemale,
      pct: Math.round((pFemale >= 0.5 ? pFemale : 1 - pFemale) * 100)
    };
  }

  function featuresOf(st) {
    var noiseRaw = 1 - st.hnr;
    return {
      bright: norm(st.centroid, 700, 2900),
      soft: 1 - norm(st.rmsDb, -34, -9),
      steady: 1 - norm(st.jitter, 1.2, 6.5),
      jitter: norm(st.jitter, 1.6, 6.5),
      noise: norm(noiseRaw, 0.12, 0.45),
      breath: norm(st.breathy, 0.05, 0.55) * 0.6 + (1 - norm(st.voicedRatio, 0.35, 0.82)) * 0.4,
      loud: norm(st.rmsDb, -32, -9),
      var: norm(st.varPct, 8, 36),
      lowVoiced: 1 - norm(st.voicedRatio, 0.28, 0.78)
    };
  }

  function rangeScore(f0, lo, hi) {
    var c = (lo + hi) / 2, half = (hi - lo) / 2;
    var d = Math.abs(f0 - c) / half;
    return d <= 1 ? 1 - 0.42 * d * d : Math.max(0, 0.58 - (d - 1) * 2.2);
  }

  function classify(st) {
    var types = window.SCAN_DATA.VOICE_TYPES;
    var g = genderGuess(st);
    var feat = featuresOf(st);
    var pool = types.filter(function (t) {
      return t.g === 'n' || (g.label === '女声' && t.g === 'f') || (g.label === '男声' && t.g === 'm') || g.label === '听不太出';
    });
    var scored = pool.map(function (t) {
      var s = rangeScore(st.medF0, t.lo, t.hi);
      var mods = t.mods || {};
      for (var k in mods) if (feat[k] !== undefined) s += mods[k] * (feat[k] - 0.5) * 0.55;
      // 轻微惩罚明显不合的特性
      if (t.mods && t.mods.lowVoiced && feat.lowVoiced < 0.35) s -= 0.3;
      if (t.mods && t.mods.jitter && feat.jitter < 0.25) s -= 0.28;
      if (t.mods && t.mods.noise && feat.noise < 0.25) s -= 0.25;
      return { t: t, s: Math.max(0.001, s) };
    });
    scored.sort(function (a, b) { return b.s - a.s; });
    var top = scored.slice(0, 3);
    var pow = 4.2;
    var sum = 0;
    top.forEach(function (o) { o.p = Math.pow(o.s, pow); sum += o.p; });
    top.forEach(function (o) { o.pct = Math.round(o.p / sum * 100); });
    if (top[0].pct > 96) top[0].pct = 96;
    if (top[0].pct < 52) top[0].pct = 52;
    return {
      gender: g,
      feat: feat,
      top: top.map(function (o) { return { id: o.t.id, name: o.t.name, emoji: o.t.emoji, desc: o.t.desc, who: o.t.who, how: o.t.how, pct: o.pct }; })
    };
  }

  /* ---------- 朗读核对：人声包络 → 音节核数量 + 语音时长，对照范文 ---------- */
  function charCountOf(text) { return (String(text).match(/[\u4e00-\u9fff]/g) || []).length; }
  function toMono16k(buf) {
    var sr = buf.sampleRate, ch = buf.numberOfChannels, n = buf.length;
    var raw = new Float32Array(n);
    for (var c = 0; c < ch; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < n; i++) raw[i] += d[i] / ch;
    }
    var k = Math.max(1, Math.floor(sr / 16000));
    var sr2 = sr / k, m = Math.floor(n / k), mono = new Float32Array(m);
    for (var j = 0; j < m; j++) {
      var s = 0;
      for (var t = 0; t < k; t++) s += raw[j * k + t] || 0;
      mono[j] = s / k;
    }
    return { mono: mono, sr: sr2 };
  }
  function readCheckBuffer(buf, text) {
    var expected = charCountOf(text);
    var mm = toMono16k(buf);
    var mono = mm.mono, sr = mm.sr;
    var win = Math.max(1, Math.round(0.025 * sr)), hop = Math.max(1, Math.round(0.01 * sr));
    var n = Math.max(1, Math.floor((mono.length - win) / hop) + 1);
    var env = new Float32Array(n);
    var peak = 0, i, j;
    for (i = 0; i < n; i++) {
      var s = 0, o = i * hop;
      for (j = 0; j < win && o + j < mono.length; j++) { var v = mono[o + j]; s += v * v; }
      env[i] = Math.sqrt(s / win);
      if (env[i] > peak) peak = env[i];
    }
    // 3 帧滑动平滑
    var sm = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var a = env[i > 0 ? i - 1 : 0], b = env[i], c2 = env[i < n - 1 ? i + 1 : n - 1];
      sm[i] = (a + b + c2) / 3;
    }
    var hopSec = hop / sr;
    var totalDur = mono.length / sr;
    var base = { expected: expected, nuclei: 0, speechDur: 0, totalDur: Math.round(totalDur * 100) / 100, peak: Math.round(peak * 1000) / 1000, ok: false };
    if (peak < 0.006) { base.reason = 'silent'; return base; }
    var thr = Math.max(peak * 0.10, 0.004);
    var speechFrames = 0;
    for (i = 0; i < n; i++) if (sm[i] > thr) speechFrames++;
    var speechDur = speechFrames * hopSec;
    // 音节核：±90ms 窗口内的局部最大，且相邻峰至少间隔 110ms
    var W = Math.max(1, Math.round(0.09 / hopSec)), WD = Math.max(1, Math.round(0.11 / hopSec));
    var cand = [];
    for (i = 0; i < n; i++) {
      if (sm[i] <= thr) continue;
      var isMax = true;
      for (j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) {
        if (sm[j] > sm[i]) { isMax = false; break; }
      }
      if (isMax) cand.push(i);
    }
    var peaks = [];
    for (i = 0; i < cand.length; i++) {
      var p = cand[i];
      if (peaks.length && p - peaks[peaks.length - 1] < WD) {
        if (sm[p] > sm[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = p;
      } else peaks.push(p);
    }
    var nuclei = peaks.length;
    var tolN = Math.max(2, Math.round(expected * 0.3));
    var minSec = expected * 0.14, maxSec = expected * 0.8 + 1.4;
    var okN = Math.abs(nuclei - expected) <= tolN;
    var okD = speechDur >= minSec && speechDur <= maxSec;
    base.nuclei = nuclei;
    base.speechDur = Math.round(speechDur * 100) / 100;
    base.ok = okN && okD;
    if (base.ok) base.reason = '';
    else if (!okN) base.reason = nuclei < expected - tolN ? 'short' : 'long';
    else base.reason = speechDur < minSec ? 'fast' : 'slow';
    return base;
  }
  function readCheckArrayBuffer(ab, text) {
    return decodeToBuffer(ab).then(function (buf) { return readCheckBuffer(buf, text); });
  }

  /* ---------- 范文比对：log-mel 谱帧 + DTW 距离，判定"读的是哪一句" ---------- */
  function melFeats(buf) {
    var mm = toMono16k(buf);
    var mono = mm.mono, sr = mm.sr;
    var N = 512, hop = Math.max(1, Math.round(0.010 * sr)), win = Math.max(2, Math.round(0.025 * sr));
    var nb = 20, i, j, k;
    function hz2mel(f) { return 2595 * Math.log10(1 + f / 700); }
    function mel2hz(m) { return 700 * (Math.pow(10, m / 2595) - 1); }
    var lo = hz2mel(80), hi = hz2mel(7000), pts = [], bins = [];
    for (i = 0; i < nb + 2; i++) pts.push(mel2hz(lo + (hi - lo) * i / (nb + 1)));
    for (i = 0; i < nb + 2; i++) bins.push(Math.min(N / 2, Math.round(pts[i] / sr * N)));
    var fb = [];
    for (i = 0; i < nb; i++) {
      var f = new Float32Array(N / 2 + 1);
      for (j = bins[i]; j <= bins[i + 2]; j++) {
        if (j <= bins[i + 1]) f[j] = (j - bins[i]) / Math.max(1, bins[i + 1] - bins[i]);
        else f[j] = (bins[i + 2] - j) / Math.max(1, bins[i + 2] - bins[i + 1]);
      }
      fb.push(f);
    }
    var frames = Math.max(1, Math.floor((mono.length - win) / hop) + 1);
    var re = new Float32Array(N), im = new Float32Array(N);
    var rows = [], es = [], peak = 0;
    for (var fi = 0; fi < frames; fi++) {
      var o = fi * hop;
      for (i = 0; i < N; i++) {
        var v = i < win ? (mono[o + i] || 0) : 0;
        if (Math.abs(v) > peak) peak = Math.abs(v);
        re[i] = v * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (win - 1)));
        im[i] = 0;
      }
      for (i = 1, j = 0; i < N; i++) {
        var bit = N >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { var tr = re[i]; re[i] = re[j]; re[j] = tr; var ti = im[i]; im[i] = im[j]; im[j] = ti; }
      }
      for (var len = 2; len <= N; len <<= 1) {
        var ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (i = 0; i < N; i += len) {
          var cr = 1, ci = 0;
          for (k = 0; k < len / 2; k++) {
            var ur = re[i + k], ui = im[i + k];
            var vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
            var vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
            re[i + k] = ur + vr; im[i + k] = ui + vi;
            re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
            var ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
          }
        }
      }
      var row = new Float32Array(nb), pw = 0;
      for (i = 0; i <= N / 2; i++) pw += re[i] * re[i] + im[i] * im[i];
      for (var b = 0; b < nb; b++) {
        var acc = 0, ff = fb[b];
        for (i = 0; i <= N / 2; i++) if (ff[i]) acc += ff[i] * (re[i] * re[i] + im[i] * im[i]);
        row[b] = Math.log(acc + 1e-6);
      }
      rows.push(row);
      es.push(Math.sqrt(pw / (N / 2 + 1)));
    }
    var maxE = 0;
    for (i = 0; i < es.length; i++) if (es[i] > maxE) maxE = es[i];
    var keep = [], speech = 0;
    var thrE = maxE * 0.08;
    for (i = 0; i < rows.length; i++) if (es[i] > thrE) { keep.push(rows[i]); speech++; }
    if (keep.length < 4) return { frames: [], peak: peak, speechDur: speech * hop / sr, dur: mono.length / sr };
    var T = keep.length;
    for (var b2 = 0; b2 < nb; b2++) {
      var mu = 0;
      for (i = 0; i < T; i++) mu += keep[i][b2];
      mu /= T;
      var va = 0;
      for (i = 0; i < T; i++) va += (keep[i][b2] - mu) * (keep[i][b2] - mu);
      var sd = Math.sqrt(va / T) + 1e-6;
      for (i = 0; i < T; i++) keep[i][b2] = (keep[i][b2] - mu) / sd;
    }
    return { frames: keep, peak: peak, speechDur: speech * hop / sr, dur: mono.length / sr };
  }
  function voiceFeatures(ab) {
    return decodeToBuffer(ab).then(function (buf) { return melFeats(buf); });
  }
  function templateDist(A, B) {
    if (A && A.frames) A = A.frames;
    if (B && B.frames) B = B.frames;
    var n = A.length, m = B.length;
    if (!n || !m) return 9;
    var prev = new Float32Array(m + 1), cur = new Float32Array(m + 1), i, j, k;
    for (j = 0; j <= m; j++) prev[j] = 1e9;
    prev[0] = 0;
    for (i = 1; i <= n; i++) {
      cur[0] = 1e9;
      var a = A[i - 1];
      for (j = 1; j <= m; j++) {
        var b = B[j - 1], d = 0;
        for (k = 0; k < a.length; k++) { var x = a[k] - b[k]; d += x * x; }
        d = Math.sqrt(d / a.length);
        var mn = prev[j] < cur[j - 1] ? prev[j] : cur[j - 1];
        if (prev[j - 1] < mn) mn = prev[j - 1];
        cur[j] = d + mn;
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[m] / (n + m);
  }

  /* ---------- 解码：支持 AudioBuffer 或 ArrayBuffer（m4a / webm / opus / mp3 / wav） ---------- */
  function decodeToBuffer(arrayBuffer) {
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx;
    try { ctx = new AC({ sampleRate: 22050 }); } catch (e) { ctx = new AC(); }
    return new Promise(function (resolve, reject) {
      var copy = arrayBuffer.slice(0);
      var p = ctx.decodeAudioData(copy, function (b) { try { ctx.close(); } catch (e) {} resolve(b); },
        function (err) { try { ctx.close(); } catch (e) {} reject(err || new Error('decode failed')); });
      if (p && p.catch) p.catch(function (err) { try { ctx.close(); } catch (e) {} reject(err); });
    });
  }

  function analyzeArrayBuffer(ab) {
    return decodeToBuffer(ab).then(function (buf) {
      var stats = analyzeBuffer(buf);
      if (stats.voicedFrames < 25 || stats.medF0 < 60) {
        var err = new Error('no_voice');
        err.stats = stats;
        throw err;
      }
      var cls = classify(stats);
      return { stats: stats, cls: cls };
    });
  }

  window.ScanVoice = {
    freqToNote: freqToNote,
    analyzeBuffer: analyzeBuffer,
    analyzeArrayBuffer: analyzeArrayBuffer,
    decodeToBuffer: decodeToBuffer,
    readCheckBuffer: readCheckBuffer,
    readCheckArrayBuffer: readCheckArrayBuffer,
    melFeats: melFeats,
    voiceFeatures: voiceFeatures,
    templateDist: templateDist,
    charCountOf: charCountOf,
    classify: classify,
    genderGuess: genderGuess,
    quantile: quantile
  };
})();
