/* 面容分析：face-api 68 点 → 几何比例 → 脸型 / 眼型 / 鼻型 / 唇形 / 地域印象（本地模型，无外部请求） */
(function () {
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function mid(p, q) { return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; }
  function deg(r) { return r * 180 / Math.PI; }
  function gauss(x, c, s) { var d = (x - c) / s; return Math.exp(-0.5 * d * d); }
  function rangeFit(x, lo, hi, soft) {
    if (x >= lo && x <= hi) return 1;
    var d = x < lo ? (lo - x) : (x - hi);
    return Math.exp(-0.5 * Math.pow(d / (soft || ((hi - lo) * 0.5 + 1e-6)), 2));
  }
  function normPct(scores) {
    // scores: [{id, s}] → 取前 3 并按幂次拉开差距
    var arr = scores.slice().sort(function (a, b) { return b.s - a.s; });
    var top = arr.slice(0, 3);
    var sum = 0;
    top.forEach(function (o) { o.p = Math.pow(Math.max(o.s, 0.0001), 3.2); sum += o.p; });
    top.forEach(function (o) { o.pct = Math.round(o.p / sum * 100); });
    if (top[0].pct > 95) top[0].pct = 95;
    if (top[0].pct < 46) top[0].pct = 46;
    // 保证加起来不超过 100
    if (top[0].pct + top[1].pct > 99) top[1].pct = 99 - top[0].pct;
    return top.map(function (o) { return { id: o.id, pct: o.pct }; });
  }

  /* ---------- 68 点 → 几何量 ---------- */
  function measure(pts, box) {
    var P = function (i) { return pts[i]; };
    var jawW = dist(P(0), P(16));
    var cheekW = dist(P(1), P(15));
    var chinW = dist(P(6), P(10));
    var browW = dist(P(17), P(26));
    var foreheadW = browW * 1.08;
    var browMid = mid(P(19), P(24));
    var chin = P(8);
    var noseTip = P(33);
    // 发际线不在 68 点里：按「发际线→眉 ≈ 眉→鼻尖」反推
    var upper = Math.max((noseTip.y - browMid.y) * 0.94, 1);
    var topY = browMid.y - upper;
    var faceLen = chin.y - topY;
    var eyeL = P(36), eyeLin = P(39), eyeRin = P(42), eyeR = P(45);
    var eyeW = (dist(P(36), P(39)) + dist(P(42), P(45))) / 2;
    var openL = dist(mid(P(37), P(38)), mid(P(40), P(41)));
    var openR = dist(mid(P(43), P(44)), mid(P(46), P(47)));
    var openness = ((openL + openR) / 2) / Math.max(eyeW, 1);
    // 眼尾上挑角度（外眼角比内眼角高 → 正值）
    function tilt(outer, inner) {
      var dx = Math.abs(inner.x - outer.x), up = inner.y - outer.y;
      return deg(Math.atan2(up, dx));
    }
    var eyeTilt = (tilt(eyeL, eyeLin) + tilt(eyeR, eyeRin)) / 2;
    var innerGap = dist(P(39), P(42));
    // 眉
    var browTilt = (function () {
      var a = deg(Math.atan2(P(21).y - P(17).y, Math.abs(P(21).x - P(17).x)));
      var b = deg(Math.atan2(P(22).y - P(26).y, Math.abs(P(26).x - P(22).x)));
      return (a + b) / 2;
    })();
    // 鼻
    var noseW = dist(P(31), P(35));
    var noseLen = dist(P(27), P(33));
    var nostrilMid = mid(P(31), P(35));
    var tipDelta = (nostrilMid.y - noseTip.y) / Math.max(noseLen, 1); // 正 = 鼻尖高于鼻翼（朝天）
    var tipAngle = (function () {
      var v1 = { x: P(31).x - noseTip.x, y: P(31).y - noseTip.y };
      var v2 = { x: P(35).x - noseTip.x, y: P(35).y - noseTip.y };
      var dot = v1.x * v2.x + v1.y * v2.y;
      var m = Math.sqrt((v1.x * v1.x + v1.y * v1.y) * (v2.x * v2.x + v2.y * v2.y)) + 1e-9;
      return deg(Math.acos(clamp(dot / m, -1, 1)));
    })();
    // 唇
    var mouthW = dist(P(48), P(54));
    var upperH = Math.max(1, P(62).y - P(51).y);
    var lowerH = Math.max(1, P(57).y - P(66).y);
    var lipH = P(57).y - P(51).y;
    var lipFull = lipH / Math.max(mouthW, 1);
    var lipRatio = lowerH / upperH;
    var smile = ((mid(P(51), P(57)).y - mid(P(48), P(54)).y)) / Math.max(mouthW, 1);
    var cupid = Math.abs(mid(P(49), P(53)).y - P(51).y) / Math.max(lipH, 1);
    // 三庭五眼
    var middle = noseTip.y - browMid.y;
    var lower = chin.y - noseTip.y;
    var thirdSum = Math.max(upper + middle + lower, 1);
    var thirds = [upper / thirdSum, middle / thirdSum, lower / thirdSum];
    var eyeLenRatio = eyeW / Math.max(cheekW, 1);
    // 对称性（左右镜像对比）
    var symErr = 0, symN = 0;
    for (var i = 0; i < 17; i++) {
      var a = P(i), b = P(16 - i);
      symErr += Math.abs((a.x + b.x) / 2 - chin.x) / Math.max(cheekW, 1);
      symN++;
    }
    var symmetry = clamp(1 - (symErr / symN) * 9, 0, 1);
    // 协调度：三庭越接近 1:1:1、五眼越接近 1:1:1:1:1 越高
    var d3 = Math.abs(thirds[0] - 1 / 3) + Math.abs(thirds[1] - 1 / 3) + Math.abs(thirds[2] - 1 / 3);
    var eyeFiveNeed = (cheekW - eyeW * 2 - innerGap * 2) / 2;
    var fiveErr = Math.abs(eyeLenRatio - 0.205) * 3 + Math.abs(innerGap / Math.max(cheekW, 1) - 0.21) * 3;
    var harmony = clamp(1 - Math.max(0, d3 - 0.06) * 3.0 - Math.max(0, fiveErr - 0.18) * 1.6, 0, 1);
    return {
      jawW: jawW, cheekW: cheekW, chinW: chinW, foreheadW: foreheadW,
      faceLen: faceLen,
      ratio: faceLen / Math.max(cheekW, 1),          // 脸长 / 颧宽
      jawRatio: chinW / Math.max(cheekW, 1),         // 下颌 / 颧宽
      cheekJaw: cheekW / Math.max(jawW, 1),
      foreheadRatio: foreheadW / Math.max(cheekW, 1),
      chinAngle: (function () {
        var v1 = { x: P(5).x - chin.x, y: P(5).y - chin.y }, v2 = { x: P(11).x - chin.x, y: P(11).y - chin.y };
        var dot = v1.x * v2.x + v1.y * v2.y;
        var m = Math.sqrt((v1.x * v1.x + v1.y * v1.y) * (v2.x * v2.x + v2.y * v2.y)) + 1e-9;
        return deg(Math.acos(clamp(dot / m, -1, 1)));
      })(),
      eyeW: eyeW, openness: openness, eyeTilt: eyeTilt,
      innerGapRatio: innerGap / Math.max(cheekW, 1),
      eyeLenRatio: eyeLenRatio, browTilt: browTilt,
      noseW: noseW, noseLen: noseLen,
      noseRatio: noseW / Math.max(cheekW, 1),
      noseLenRatio: noseLen / Math.max(faceLen, 1),
      tipDelta: tipDelta, tipAngle: tipAngle,
      mouthW: mouthW, mouthRatio: mouthW / Math.max(cheekW, 1),
      lipFull: lipFull, lipRatio: lipRatio, smile: smile, cupid: cupid,
      thirds: thirds, eyeFiveNeed: eyeFiveNeed,
      symmetry: symmetry, harmony: harmony
    };
  }

  function shapeScores(m) {
    return [
      { id: 'egg', s: rangeFit(m.ratio, 1.40, 1.60, 0.10) * rangeFit(m.jawRatio, 0.64, 0.78, 0.08) * rangeFit(m.foreheadRatio, 0.92, 1.06, 0.08) * gauss(m.chinAngle, 128, 16) },
      { id: 'round', s: rangeFit(m.ratio, 1.02, 1.24, 0.10) * rangeFit(m.chinAngle, 138, 22) * rangeFit(m.jawRatio, 0.72, 0.92, 0.10) },
      { id: 'square', s: rangeFit(m.ratio, 1.20, 1.46, 0.12) * rangeFit(m.jawRatio, 0.82, 1.02, 0.08) * rangeFit(m.chinAngle, 132, 16) },
      { id: 'long', s: rangeFit(m.ratio, 1.62, 2.10, 0.12) * rangeFit(m.jawRatio, 0.56, 0.74, 0.10) },
      { id: 'heart', s: rangeFit(m.foreheadRatio, 1.02, 1.20, 0.07) * rangeFit(m.jawRatio, 0.46, 0.64, 0.07) * rangeFit(m.chinAngle, 96, 18) * rangeFit(m.ratio, 1.34, 1.64, 0.12) },
      { id: 'diamond', s: rangeFit(m.cheekJaw, 1.18, 1.45, 0.13) * rangeFit(m.foreheadRatio, 0.80, 0.96, 0.07) * rangeFit(m.jawRatio, 0.46, 0.66, 0.08) },
      { id: 'pear', s: rangeFit(m.jawRatio, 0.82, 1.05, 0.08) * rangeFit(m.foreheadRatio, 0.72, 0.93, 0.08) * rangeFit(m.cheekJaw, 0.82, 1.02, 0.08) },
      { id: 'softsq', s: rangeFit(m.ratio, 1.24, 1.44, 0.10) * rangeFit(m.jawRatio, 0.74, 0.86, 0.06) * rangeFit(m.chinAngle, 124, 16) }
    ];
  }
  function eyeScores(m) {
    var o = m.openness, t = m.eyeTilt;
    var defs = [
      ['danfeng',  0.27, 0.39, 8, 22],
      ['taohua',   0.37, 0.50, 3, 10],
      ['xing',     0.43, 0.62, -3, 6],
      ['ruifeng',  0.32, 0.43, 4, 12],
      ['liuye',    0.20, 0.33, -2, 6],
      ['huli',     0.25, 0.38, 10, 24],
      ['xiaolu',   0.47, 0.66, -5, 5],
      ['shuifeng', 0.24, 0.36, 1, 9],
      ['yanzi',    0.35, 0.46, 5, 13]
    ];
    return defs.map(function (d) {
      return { id: d[0], s: rangeFit(o, d[1], d[2], 0.05) * rangeFit(t, d[3], d[4], 5) };
    });
  }
  function noseScores(m) {
    var r = m.noseRatio, len = m.noseLenRatio, td = m.tipDelta, ta = m.tipAngle;
    var S = [
      ['zhibi', rangeFit(r, 0.24, 0.31, 0.04), rangeFit(td, -0.05, 0.05, 0.06), rangeFit(ta, 95, 118, 14)],
      ['xila', rangeFit(r, 0.19, 0.27, 0.04), rangeFit(len, 0.34, 0.46, 0.06), rangeFit(ta, 78, 102, 12)],
      ['yinggou', rangeFit(r, 0.22, 0.31, 0.04), rangeFit(td, -0.30, -0.08, 0.08), rangeFit(ta, 62, 96, 14)],
      ['suantou', rangeFit(r, 0.34, 0.50, 0.06), rangeFit(ta, 122, 160, 16)],
      ['chaotian', rangeFit(r, 0.26, 0.36, 0.05), rangeFit(td, 0.07, 0.35, 0.08)],
      ['shuidi', rangeFit(r, 0.25, 0.33, 0.04), rangeFit(td, -0.06, 0.05, 0.05), rangeFit(ta, 108, 128, 10)],
      ['xiaoqiao', rangeFit(r, 0.22, 0.30, 0.04), rangeFit(len, 0.22, 0.31, 0.05), rangeFit(td, 0.0, 0.10, 0.05)],
      ['wanghong', rangeFit(r, 0.17, 0.25, 0.04), rangeFit(len, 0.30, 0.42, 0.06), rangeFit(ta, 80, 106, 10)],
      ['rouhe', rangeFit(r, 0.28, 0.38, 0.05), rangeFit(td, -0.08, 0.04, 0.06), rangeFit(len, 0.20, 0.32, 0.06)]
    ];
    return S.map(function (d) { return { id: d[0], s: d[1] * d[2] * d[3] }; });
  }
  function lipScores(m) {
    var f = m.lipFull, r = m.lipRatio, sm = m.smile, cu = m.cupid, wr = m.mouthRatio;
    var S = [
      ['cherry', rangeFit(wr, 0.24, 0.34, 0.05), rangeFit(f, 0.26, 0.40, 0.08)],
      ['thin', rangeFit(f, 0.12, 0.25, 0.05)],
      ['thick', rangeFit(f, 0.40, 0.62, 0.09)],
      ['m', rangeFit(cu, 0.16, 0.40, 0.10), rangeFit(f, 0.28, 0.46, 0.08)],
      ['smile', rangeFit(sm, 0.015, 0.12, 0.03), rangeFit(f, 0.24, 0.44, 0.09)],
      ['pout', rangeFit(f, 0.36, 0.58, 0.08), rangeFit(r, 1.15, 1.55, 0.3)],
      ['lower', rangeFit(r, 1.50, 2.20, 0.3)],
      ['upper', rangeFit(r, 0.50, 0.92, 0.16)]
    ];
    return S.map(function (d) {
      var s = 1;
      for (var i = 1; i < d.length; i++) s *= d[i];
      return { id: d[0], s: s };
    });
  }
  /* 地域印象：拿常见脸型特征做的趣味推断 */
  function regionScores(m, extra) {
    var skin = extra && extra.skinL ? extra.skinL : 0.6;   // 0..1 肤色亮度
    var S = [
      ['dongbei', rangeFit(m.ratio, 1.28, 1.52, 0.12) * rangeFit(m.jawRatio, 0.68, 0.86, 0.09) * rangeFit(m.eyeLenRatio, 0.19, 0.25, 0.04)],
      ['huabei', rangeFit(m.ratio, 1.46, 1.74, 0.12) * rangeFit(m.eyeLenRatio, 0.20, 0.26, 0.04) * rangeFit(m.noseRatio, 0.24, 0.32, 0.05)],
      ['jiangzhe', rangeFit(m.ratio, 1.36, 1.56, 0.10) * rangeFit(m.noseRatio, 0.20, 0.28, 0.04) * rangeFit(m.lipFull, 0.22, 0.36, 0.08) * rangeFit(m.eyeLenRatio, 0.21, 0.27, 0.04)],
      ['chuanyu', rangeFit(m.ratio, 1.14, 1.36, 0.10) * rangeFit(m.openness, 0.42, 0.60, 0.08) * rangeFit(m.lipFull, 0.34, 0.52, 0.09)],
      ['lingnan', rangeFit(m.cheekJaw, 1.08, 1.24, 0.08) * rangeFit(m.noseRatio, 0.27, 0.36, 0.05) * rangeFit(m.eyeTilt, 2, 12, 5)],
      ['yungui', rangeFit(m.ratio, 1.22, 1.44, 0.10) * rangeFit(m.eyeTilt, 5, 16, 5) * rangeFit(m.noseRatio, 0.20, 0.28, 0.04)],
      ['xibei', rangeFit(m.noseLenRatio, 0.33, 0.48, 0.06) * rangeFit(m.ratio, 1.48, 1.80, 0.12) * rangeFit(m.openness, 0.30, 0.44, 0.06)],
      ['zhongyuan', rangeFit(m.chinAngle, 122, 146, 14) * rangeFit(m.ratio, 1.22, 1.42, 0.10) * rangeFit(m.lipFull, 0.30, 0.46, 0.09)],
      ['wuyue', rangeFit(m.openness, 0.26, 0.38, 0.06) * rangeFit(m.lipFull, 0.16, 0.28, 0.05) * rangeFit(m.ratio, 1.42, 1.64, 0.10) * gauss(m.eyeTilt, 4, 6)],
      ['hunyuan', rangeFit(m.openness, 0.36, 0.52, 0.07) * rangeFit(m.noseLenRatio, 0.34, 0.46, 0.06) * rangeFit(m.lipFull, 0.36, 0.54, 0.09) * rangeFit(m.cheekJaw, 1.06, 1.22, 0.08)]
    ];
    return S.map(function (d) { return { id: d[0], s: d[1] * 0.85 + skin * 0.15 * d[1] }; });
  }
  function vibePick(m, eyes, nose, lips) {
    var V = window.SCAN_DATA.VIBES;
    var s = {
      qingleng: rangeFit(m.lipFull, 0.10, 0.26, 0.06) * rangeFit(m.openness, 0.24, 0.40, 0.06) * gauss(m.eyeTilt, 8, 6),
      tianmei: rangeFit(m.openness, 0.42, 0.60, 0.08) * rangeFit(m.lipFull, 0.32, 0.50, 0.09) * rangeFit(m.ratio, 1.10, 1.34, 0.10),
      yingshi: rangeFit(m.jawRatio, 0.72, 0.90, 0.08) * rangeFit(m.noseRatio, 0.24, 0.32, 0.05) * rangeFit(m.foreheadRatio, 0.94, 1.10, 0.07),
      youru: rangeFit(m.openness, 0.44, 0.62, 0.08) * rangeFit(m.lipFull, 0.30, 0.50, 0.09) * rangeFit(m.noseLenRatio, 0.20, 0.30, 0.05),
      zhixing: rangeFit(m.openness, 0.30, 0.42, 0.06) * rangeFit(m.eyeTilt, 0, 7, 5) * gauss(m.symmetry, 0.9, 0.2),
      linjia: rangeFit(m.chinAngle, 132, 160, 16) * rangeFit(m.smile, 0.02, 0.12, 0.04) * rangeFit(m.openness, 0.36, 0.50, 0.07),
      gaoji: rangeFit(m.cheekJaw, 1.14, 1.36, 0.10) * rangeFit(m.openness, 0.24, 0.38, 0.06) * rangeFit(m.lipFull, 0.26, 0.42, 0.08),
      meiyan: rangeFit(m.eyeTilt, 6, 18, 6) * rangeFit(m.noseLenRatio, 0.32, 0.44, 0.06) * rangeFit(m.lipFull, 0.32, 0.50, 0.09)
    };
    var arr = V.map(function (v) { return { v: v, s: s[v.id] || 0.01 }; });
    arr.sort(function (a, b) { return b.s - a.s; });
    return arr.slice(0, 2).map(function (o) { return o.v.name; });
  }

  var LABEL = {};
  function fillLabels() {
    var D = window.SCAN_DATA;
    D.FACE_SHAPES.forEach(function (x) { LABEL[x.id] = x; });
    D.EYES.forEach(function (x) { LABEL['e_' + x.id] = x; });
    D.NOSES.forEach(function (x) { LABEL['n_' + x.id] = x; });
    D.LIPS.forEach(function (x) { LABEL['l_' + x.id] = x; });
    D.REGIONS.forEach(function (x) { LABEL['r_' + x.id] = x; });
  }

  function tagList(list, prefix) {
    return list.map(function (o) { var L = LABEL[prefix + o.id] || {}; return { id: o.id, name: L.name || '', emoji: L.emoji || '', pct: o.pct }; });
  }
  function classify(m, extra) {
    if (!LABEL.egg) fillLabels();
    var fs = shapeScores(m), es = eyeScores(m), ns = noseScores(m), ls = lipScores(m), rs = regionScores(m, extra);
    var shape = tagList(normPct(fs), ''), eyes = tagList(normPct(es), 'e_'), nose = tagList(normPct(ns), 'n_'), lips = tagList(normPct(ls), 'l_'), region = tagList(normPct(rs), 'r_');
    var face = LABEL[shape[0].id], eye = LABEL['e_' + eyes[0].id], nos = LABEL['n_' + nose[0].id], lip = LABEL['l_' + lips[0].id], reg = LABEL['r_' + region[0].id];
    var vibes = vibePick(m, eyes, nose, lips);
    return {
      shape: { top: face, list: shape }, eye: { top: eye, list: eyes }, nose: { top: nos, list: nose },
      lip: { top: lip, list: lips }, region: { top: reg, list: region }, vibes: vibes
    };
  }

  /* ---------- face-api 封装 ---------- */
  var st = { ready: false, loading: false, err: '', backend: '' };
  var apiP = null, loadP = null;
  /* face-api.min.js 1.3MB：不进首屏关键路径，需要时再插入 <script> */
  function ensureFaceApi() {
    if (window.faceapi) return Promise.resolve(true);
    if (apiP) return apiP;
    apiP = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/face-api.min.js';
      s.async = true;
      s.onload = function () { if (window.faceapi) resolve(true); else { apiP = null; reject(new Error('face-api 未加载')); } };
      s.onerror = function () { apiP = null; reject(new Error('人脸库下载失败，检查网络后重试')); };
      document.head.appendChild(s);
    });
    return apiP;
  }
  function loadModels(onProgress) {
    if (st.ready) return Promise.resolve(true);
    if (loadP) return loadP;
    st.loading = true;
    var base = 'vendor/models';
    loadP = ensureFaceApi().then(function () {
      return (async function () {
        try { await faceapi.tf.setBackend('webgl'); st.backend = 'webgl'; }
        catch (e) {
          try { await faceapi.tf.setBackend('cpu'); st.backend = 'cpu'; }
          catch (e2) { await faceapi.tf.setBackend('cpu'); }
        }
        await faceapi.tf.ready();
        if (onProgress) onProgress(0.2);
        await faceapi.nets.tinyFaceDetector.loadFromUri(base);
        if (onProgress) onProgress(0.5);
        await faceapi.nets.faceLandmark68Net.loadFromUri(base);
        if (onProgress) onProgress(0.8);
        await faceapi.nets.ageGenderNet.loadFromUri(base);
        if (onProgress) onProgress(1);
        st.ready = true; st.loading = false; st.err = '';
        return true;
      })();
    }).catch(function (err) {
      st.loading = false; st.err = String(err && err.message || err); loadP = null;
      throw err;
    });
    return loadP;
  }

  function pickBox(det) {
    var b = det.detection ? det.detection.box : det.box;
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }

  var lastReject = '';

  /* 框内肤色占比（0..1）：画到 24×24 小图上统计；读不到返回 -1 */
  function skinRatio(input, box) {
    try {
      var iw = input.videoWidth || input.naturalWidth || input.width;
      var ih = input.videoHeight || input.naturalHeight || input.height;
      if (!iw || !ih || !box.width || !box.height) return -1;
      var x = Math.max(0, Math.floor(box.x)), y = Math.max(0, Math.floor(box.y));
      var w = Math.max(4, Math.floor(box.width)), h = Math.max(4, Math.floor(box.height));
      var tw = 24, th = 24;
      var cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
      var c = cv.getContext('2d');
      c.drawImage(input, x, y, w, h, 0, 0, tw, th);
      var d = c.getImageData(0, 0, tw, th).data;
      var hit = 0, tot = tw * th;
      for (var i = 0; i < d.length; i += 4) {
        var r = d[i], g = d[i + 1], b = d[i + 2];
        if (r > 60 && r > g && g >= b - 6 && (r - b) > 8 && (r - g) < 90) hit++;
      }
      return hit / tot;
    } catch (e) { return -1; }
  }

  /* 脸部肤色统计（均值 R-G 差、HSV 饱和度）：挡掉树雕、雕塑、卡通这类「像脸但不是人」的东西 */
  function skinTone(input, box) {
    try {
      var iw = input.videoWidth || input.naturalWidth || input.width;
      var ih = input.videoHeight || input.naturalHeight || input.height;
      if (!iw || !ih || !box.width || !box.height) return null;
      var x = Math.max(0, Math.floor(box.x + box.width * 0.25)), y = Math.max(0, Math.floor(box.y + box.height * 0.30));
      var w = Math.max(4, Math.floor(box.width * 0.5)), h = Math.max(4, Math.floor(box.height * 0.42));
      var cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
      var c = cv.getContext('2d');
      c.drawImage(input, x, y, w, h, 0, 0, 32, 32);
      var d = c.getImageData(0, 0, 32, 32).data;
      var n = d.length / 4, sr = 0, sg = 0, sb = 0;
      for (var i = 0; i < d.length; i += 4) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; }
      var r = sr / n, g = sg / n, b = sb / n;
      var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      return { rg: r - g, sat: mx > 0 ? (mx - mn) / mx : 0 };
    } catch (e) { return null; }
  }

  /* 人脸几何合理性：68 点的相对位置必须像一张脸，不像就当成「不是人脸」拒掉 */
  function faceWhy(pts, box, score, skin, tone) {
    if (!(score >= 0.45)) return 'low_score';
    if (!(box.width >= 48 && box.height >= 48)) return 'small';
    var ar = box.height / Math.max(1, box.width);
    if (ar < 0.9 || ar > 2.2) return 'not_face';
    var faceW = dist(pts[0], pts[16]);
    var faceH = dist(mid(pts[19], pts[24]), pts[8]);
    if (faceW < 30 || faceH < 30) return 'small';
    var eL = mid(pts[36], pts[39]), eR = mid(pts[42], pts[45]);
    var eyeD = dist(eL, eR);
    if (eyeD / faceW < 0.26 || eyeD / faceW > 0.62) return 'not_face';
    var eyeY = (eL.y + eR.y) / 2;
    var noseY = pts[33].y;
    var mouthY = (pts[62].y + pts[66].y + pts[51].y + pts[57].y) / 4;
    if (!(noseY > eyeY + 0.08 * faceH && mouthY > noseY + 0.04 * faceH)) return 'not_face';
    if ((mouthY - eyeY) / faceH < 0.26 || (mouthY - eyeY) / faceH > 0.62) return 'not_face';
    var mouthW = dist(pts[48], pts[54]);
    if (mouthW / eyeD < 0.7 || mouthW / eyeD > 1.9) return 'not_face';
    if (Math.abs(eL.y - eR.y) / eyeD > 0.5) return 'not_face';
    // 眼睛开合度（眼裂高 / 眼宽）要在脸的范围里
    var wL = dist(pts[36], pts[39]), wR = dist(pts[42], pts[45]);
    var oL = dist(mid(pts[37], pts[38]), mid(pts[40], pts[41]));
    var oR = dist(mid(pts[43], pts[44]), mid(pts[46], pts[47]));
    var open = ((oL / Math.max(1, wL)) + (oR / Math.max(1, wR))) / 2;
    if (open < 0.03 || open > 0.75) return 'not_face';
    // 三庭比例
    var topY = mid(pts[19], pts[24]).y - Math.max((noseY - mid(pts[19], pts[24]).y) * 0.94, 1);
    var chinY = pts[8].y, len = Math.max(1, chinY - topY);
    var t1 = (mid(pts[19], pts[24]).y - topY) / len, t2 = (noseY - mid(pts[19], pts[24]).y) / len, t3 = (chinY - noseY) / len;
    if (t1 < 0.12 || t2 < 0.12 || t3 < 0.12) return 'not_face';
    if (skin >= 0 && skin < 0.05) return 'not_face';
    // 真人皮肤：红调明显（R-G ≥ 26）或有一定饱和度；树皮、石头、灰白雕塑两个值都很低
    if (tone && tone.rg < 26 && tone.sat < 0.23) return 'not_human';
    return '';
  }

  function detect(input, opts) {
    opts = opts || {};
    var options = new faceapi.TinyFaceDetectorOptions({ inputSize: opts.inputSize || 320, scoreThreshold: opts.scoreThreshold || 0.35 });
    return faceapi.detectSingleFace(input, options).withFaceLandmarks().withAgeAndGender().then(function (det) {
      if (!det) { lastReject = 'low_score'; return null; }
      var box = pickBox(det);
      var pts = det.landmarks.positions.map(function (p) { return { x: p.x, y: p.y }; });
      var score = det.detection ? det.detection.score : 1;
      // opts.relax：直播/摄像头场景只判断「这是一张脸」，不查肤色（避免白皙肤色被当成雕塑）
      var sk = opts.relax ? -1 : skinRatio(input, box);
      var tone = opts.relax ? null : skinTone(input, box);
      var why = faceWhy(pts, box, score, sk, tone);
      if (why) { lastReject = why; return null; }
      lastReject = '';
      var m = measure(pts, box);
      return {
        box: box, pts: pts, metrics: m,
        age: det.age, gender: det.gender, genderProb: det.genderProbability,
        raw: { box: box, tone: tone, skin: sk }
      };
    });
  }

  /* 从整张图（Image/Canvas/Video）里算肤色亮度（0..1，用于地域印象） */
  function skinLightFromCanvas(canvas, box) {
    try {
      var g = canvas.getContext('2d');
      var x = Math.max(0, Math.round(box.x + box.width * 0.28)), y = Math.max(0, Math.round(box.y + box.height * 0.30));
      var w = Math.max(4, Math.round(box.width * 0.44)), h = Math.max(4, Math.round(box.height * 0.40));
      var d = g.getImageData(x, y, w, h).data;
      var sum = 0, cnt = 0;
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 40) continue;
        // 只统计类肤色像素
        var r = d[i], gg = d[i + 1], b2 = d[i + 2];
        if (r > 90 && r > gg && gg > b2 * 0.7 && r - b2 > 12) {
          sum += 0.299 * r + 0.587 * gg + 0.114 * b2; cnt++;
        }
      }
      if (!cnt) return null;
      return clamp((sum / cnt) / 255, 0, 1);
    } catch (e) { return null; }
  }

  window.ScanFace = {
    loadModels: loadModels, detect: detect, measure: measure, classify: classify,
    skinLightFromCanvas: skinLightFromCanvas,
    lastReject: function () { return lastReject; },
    status: function () { return { ready: st.ready, loading: st.loading, err: st.err, backend: st.backend }; }
  };
})();
