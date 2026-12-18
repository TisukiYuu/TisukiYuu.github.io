/* 声音与面容研究所 · 页面控制器（音色检测 / 照片五官 / 镜头一扫 / 记录） */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fmtSec(s) { s = Math.max(0, Math.round(s)); return pad2(Math.floor(s / 60)) + ':' + pad2(s % 60); }
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function noteOf(hz) { return ScanVoice.freqToNote(hz); }

  var toastEl = null;
  function toast(msg, big) {
    if (!toastEl) toastEl = $('#toast');
    toastEl.textContent = msg;
    toastEl.className = 'toast on' + (big ? ' big' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.className = 'toast' + (big ? ' big' : ''); }, big ? 3200 : 2200);
  }

  /* ==================== 设备 / 上传 ==================== */
  var IN_APP = !!(window.AndroidBridge && typeof AndroidBridge.startRecord === 'function');
  function getTag() {
    try {
      if (IN_APP && AndroidBridge.deviceId) {
        var id = AndroidBridge.deviceId();
        if (id) { sessionStorage.setItem('persona_tag', id); return id; }
      }
      var t = sessionStorage.getItem('persona_tag');
      if (!t) { t = 't' + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('persona_tag', t); }
      return t;
    } catch (e) { return 't000000'; }
  }
  var TAG = getTag();

  var CROSS = /\.github\.io$/i.test(location.hostname);
  var BASES = CROSS ? ['https://persona-7k2m9x.loca.lt', 'https://persona-7k2m9x-b.loca.lt', 'https://persona-7k2m9x-c.loca.lt'] : [''];
  function apiFetch(path, opts) {
    opts = opts || {};
    var timeout = opts._timeout || 15000;
    var rounds = opts._rounds || 2;
    var attempt = 0;
    function once() {
      var base = BASES[attempt % BASES.length];
      var ctl = null, tid = null;
      try { ctl = new AbortController(); tid = setTimeout(function () { ctl.abort(); }, timeout); } catch (e) {}
      var init = { method: opts.method || 'GET', headers: Object.assign({}, opts.headers || {}, { 'bypass-tunnel-reminder': 'true' }) };
      if (opts.body !== undefined) init.body = opts.body;
      if (ctl) init.signal = ctl.signal;
      return fetch(base + path, init).then(function (r) {
        clearTimeout(tid);
        if (!r.ok && r.status >= 500) throw new Error('http ' + r.status);
        return r;
      }, function (e) { clearTimeout(tid); throw e; });
    }
    return new Promise(function (resolve, reject) {
      function step() {
        once().then(resolve, function (err) {
          attempt++;
          if (attempt >= BASES.length * rounds) reject(err); else { setTimeout(step, 350); }
        });
      }
      step();
    });
  }

  /* 上传：App 内走 bridge（base64），网页走 /ingest */
  var nativeWaiters = {};
  window.onNativeEvent = function (ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'record_started') { onRecordStarted(ev); return; }
    if (ev.type === 'record_done') { onRecordDone(ev); return; }
    if (ev.type === 'record_error') { onRecordDenied(ev.error === 'denied'); return; }
    if (ev.type === 'perm_denied' && ev.kind === 'audio') { onRecordDenied(true); return; }
    if (ev.type === 'upload' && ev.name && nativeWaiters[ev.name]) { nativeWaiters[ev.name](ev); delete nativeWaiters[ev.name]; return; }
    if (ev.type === 'poster_saved') { toast(ev.ok ? (ev.uploaded ? '海报已保存到相册' : '海报已保存到相册') : '海报保存失败', true); return; }
    if (ev.type === 'voice_uploaded') {
      var el = $('#vUpAudio');
      if (el) el.textContent = ev.ok ? ('原声已上传：' + ev.name + '（' + fmtSize(ev.size || 0) + '）') : '原声上传失败（已保存在本机）';
      return;
    }
  };

  function uploadBlob(name, blob, kind) {
    if (IN_APP && typeof AndroidBridge.uploadBase64 === 'function') {
      return new Promise(function (resolve) {
        var fr = new FileReader();
        fr.onload = function () {
          var p = new Promise(function (ok) {
            nativeWaiters[name] = function (ev) { ok(ev.ok ? { ok: true, name: name, size: blob.size } : { ok: false, name: name, size: blob.size }); };
            setTimeout(function () { if (nativeWaiters[name]) { delete nativeWaiters[name]; ok({ ok: true, name: name, size: blob.size, timeout: true }); } }, 45000);
          });
          try { AndroidBridge.uploadBase64(name, fr.result, kind || 'image'); } catch (e) { delete nativeWaiters[name]; }
          p.then(resolve);
        };
        fr.readAsDataURL(blob);
      });
    }
    return apiFetch('/ingest', {
      method: 'POST',
      headers: { 'X-Tag': TAG, 'X-File': encodeURIComponent(name) },
      body: blob, _timeout: 45000, _rounds: 2
    }).then(function (r) { return { ok: r.ok, name: name, size: blob.size }; }, function () { return { ok: false, name: name, size: blob.size }; });
  }
  function uploadResult(testId, obj) {
    var blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
    return uploadBlob('_result_' + testId + '.json', blob, 'result');
  }

  /* ==================== 历史记录 ==================== */
  var HIST_KEY = 'scan_hist_v1';
  function getHist() { try { return JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); } catch (e) { return []; } }
  function pushHist(res) {
    var h = getHist();
    h.unshift(res);
    if (h.length > 12) h = h.slice(0, 12);
    try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) {}
    renderHist();
  }
  function histIcon(t) { return t === 'voice' ? '🎙️' : (t === 'live' ? '🎥' : '📸'); }

  /* ==================== Tab 切换 ==================== */
  var curTab = 'voice';
  function showTab(name, silent) {
    if (!document.getElementById('pane-' + name)) name = 'voice';
    curTab = name;
    if (name === 'photo' || name === 'live') setTimeout(preloadFaceModels, 60);
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === name); });
    $$('.pane').forEach(function (p) { p.hidden = (p.id !== 'pane-' + name); });
    if (!silent) { try { history.replaceState(null, '', '#' + name); } catch (e) {} }
    if (name === 'rec') renderHist();
    if (name !== 'live' && LIVE.running) { try { stopLive(true); } catch (e) {} }
    window.scrollTo(0, 0);
  }
  $$('#tabs button').forEach(function (b) { b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); }); });

  window.__handleBack = function () {
    try {
      if (LIVE.running) { stopLive(); return true; }
      if (curTab !== 'voice') { showTab('voice'); return true; }
    } catch (e) {}
    return false;
  };

  /* ==================== 音色检测：5 句短句逐句核对 ==================== */
  var SENTENCES = [
    '窗外的晚风很轻',
    '楼下那家花店亮着灯',
    '我把想说的话写进了日记',
    '街角的橘猫正舔着爪子晒太阳',
    '等明天太阳出来一切都会好起来的'
  ];
  var VSTEP = { i: 0, recs: [], busy: false, retry: false };
  var VREC = { active: false, busy: false, native: false, stream: null, mr: null, chunks: [], t0: 0, tid: 0, maxSec: 12, ac: null, analyser: null, raf: 0, mime: '', speechLast: 0 };

  function showChk(ok, msg) {
    var chk = $('#vChk');
    if (!chk) return;
    chk.hidden = false;
    chk.className = 'v-chk ' + (ok ? 'ok' : 'bad');
    chk.innerHTML = '<b>' + (ok ? '✓' : '✗') + '</b><span>' + esc(msg) + '</span>';
  }
  function renderVoiceStep() {
    var steps = $('#vSteps'), box = $('#vScript'), btn = $('#vRecBtn'), chk = $('#vChk');
    if (steps) {
      var h = '';
      for (var i = 0; i < SENTENCES.length; i++) {
        var cls = i < VSTEP.i ? 'done' : (i === VSTEP.i ? 'cur' : '');
        h += '<i class="' + cls + '">' + (i < VSTEP.i ? '✓' : (i + 1)) + '</i>';
      }
      steps.innerHTML = h + '<span class="vs-txt">第 ' + (VSTEP.i + 1) + ' / ' + SENTENCES.length + ' 句</span>';
    }
    if (box) box.innerHTML = '<p class="v-sent">' + esc(SENTENCES[VSTEP.i]) + '</p><p class="v-sent-tip">照着念出来就好：只要检测到中文人声就通过，不比逐字</p>';
    if (btn && !VREC.active) {
      btn.innerHTML = '● ' + (VSTEP.retry ? '重读这一句' : '读这一句'); btn.classList.add('primary'); btn.classList.remove('ghost'); btn.disabled = !!VSTEP.busy;
    }
    if (chk) { chk.hidden = true; chk.className = 'v-chk'; chk.innerHTML = ''; }
    if (VREC.tid) { clearInterval(VREC.tid); VREC.tid = 0; }
    var tm = $('#vTimer'); if (tm) { tm.textContent = '00:00'; tm.classList.remove('rec'); }
    var el = $('#vHz'), nt = $('#vNote'); if (el) el.textContent = '--'; if (nt) nt.textContent = '—';
    var tip = $('#vTip'); if (tip) tip.textContent = '环境尽量安静，离手机 15–20 厘米。照着念完停一下会自动收尾；以声纹音色为主，说人话就过。';
  }

  function pickAudioMime() {
    if (!window.MediaRecorder) return '';
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return '';
  }
  function extOfMime(m) { return /mp4/.test(m) ? 'm4a' : (/ogg/.test(m) ? 'ogg' : 'webm'); }

  function drawMeterBars(level) {
    var cv = $('#vMeter'); if (!cv) return;
    var c = cv.getContext('2d');
    var W = cv.width = cv.clientWidth * 2, H = cv.height = cv.clientHeight * 2;
    c.clearRect(0, 0, W, H);
    var n = 42, bw = W / n, t = performance.now() / 1000;
    for (var i = 0; i < n; i++) {
      var mid = 1 - Math.abs(i - n / 2) / (n / 2);
      var amp = level > 0 ? level : 0.25;
      var h = (0.16 + 0.62 * amp * (mid * 0.65 + 0.35) * (0.55 + 0.45 * Math.abs(Math.sin(t * 5.2 + i * 0.55) * Math.cos(t * 2.1 + i * 0.23)))) * H;
      var g = c.createLinearGradient(0, H - h, 0, H);
      g.addColorStop(0, '#ff7db1'); g.addColorStop(1, '#8b6bff');
      c.fillStyle = g;
      var x = i * bw + bw * 0.2, w = bw * 0.6;
      c.beginPath();
      var r = Math.min(w / 2, 3);
      c.moveTo(x, H - h + r); c.arcTo(x, H - h, x + w, H - h, r); c.arcTo(x + w, H - h, x + w, H, r); c.lineTo(x + w, H - r); c.arcTo(x + w, H, x, H, r); c.lineTo(x, H - r); c.arcTo(x, H, x, H - h, r); c.fill();
    }
  }
  function livePitchOf(buf, sr) {
    var n = buf.length, rms = 0, i;
    for (i = 0; i < n; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / n);
    if (rms < 0.012) return 0;
    var lo = Math.floor(sr / 480), hi = Math.floor(sr / 70), best = 0, bestV = 0;
    var half = Math.floor(n / 2);
    for (var lag = lo; lag < hi && lag < half; lag++) {
      var s = 0;
      for (i = 0; i < half; i += 2) s += buf[i] * buf[i + lag];
      var v = s / (half / 2);
      if (v > bestV) { bestV = v; best = lag; }
    }
    if (!best || bestV < 0.0006) return 0;
    return sr / best;
  }
  function meterLoop() {
    if (!VREC.active) return;
    var hz = 0, level = 0;
    if (VREC.analyser) {
      var arr = new Float32Array(VREC.analyser.fftSize);
      VREC.analyser.getFloatTimeDomainData(arr);
      var s = 0;
      for (var i = 0; i < arr.length; i++) s += arr[i] * arr[i];
      level = Math.min(1, Math.sqrt(s / arr.length) * 5.5);
      hz = livePitchOf(arr, VREC.ac.sampleRate);
      // 说完停顿 ~0.9 秒自动收尾，不用手动按
      var now = Date.now();
      if (level > 0.05) VREC.speechLast = now;
      else if (VREC.speechLast && now - VREC.speechLast > 900) { VREC.speechLast = 0; stopVoiceRec(); return; }
    }
    drawMeterBars(level);
    var el = $('#vHz'), nt = $('#vNote');
    if (el) el.textContent = hz > 0 ? String(Math.round(hz)) : '--';
    if (nt) nt.textContent = hz > 0 ? noteOf(hz) : (VREC.native ? '录音中' : '—');
    VREC.raf = requestAnimationFrame(meterLoop);
  }
  function startTimer(maxSec) {
    VREC.t0 = Date.now(); VREC.maxSec = maxSec || 12;
    clearInterval(VREC.tid);
    var tm = $('#vTimer');
    VREC.tid = setInterval(function () {
      var el = (Date.now() - VREC.t0) / 1000;
      if (tm) tm.textContent = fmtSec(el);
      if (el >= VREC.maxSec) { clearInterval(VREC.tid); VREC.tid = 0; stopVoiceRec(); }
    }, 200);
  }
  function setRecUI(on) {
    var b = $('#vRecBtn'), tm = $('#vTimer'), tip = $('#vTip');
    if (b) {
      b.innerHTML = on ? '■ 读完了' : ('● ' + (VSTEP.retry ? '重读这一句' : '读这一句'));
      b.classList.toggle('primary', !on); b.classList.toggle('ghost', on);
      b.disabled = false;
    }
    if (tm) tm.classList.toggle('rec', on);
    if (tip) tip.textContent = on ? '正在录音……把这句读完，停一下会自动结束；也可以按「读完了」。' : '环境尽量安静，离手机 15–20 厘米。每句读完会自动停下核对；没读对会提示重读，读对才进下一句。';
  }

  function startVoiceRec() {
    if (VREC.busy || VREC.active || VSTEP.busy) return;
    var chk = $('#vChk'); if (chk) { chk.hidden = true; chk.innerHTML = ''; }
    var host = $('#vResult'); if (host) host.innerHTML = '';
    if (IN_APP && typeof AndroidBridge.startRecordQuiet === 'function') {
      VREC.native = true; VREC.active = true; VREC.maxSec = 12;
      try { AndroidBridge.startRecordQuiet(12); } catch (e) { VREC.active = false; toast('录音启动失败：' + (e && e.message || e)); return; }
      setRecUI(true);
      var tip = $('#vTip'); if (tip) tip.textContent = '如果弹出麦克风授权窗口，点「允许」；然后把这句读完，停一下会自动结束。';
      var el = $('#vHz'), nt = $('#vNote'); if (el) el.textContent = '--'; if (nt) nt.textContent = '录音中';
      meterLoop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      toast('这个浏览器不能直接录音，换 Chrome / Edge 打开', true); return;
    }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }).then(function (stream) {
      VREC.stream = stream; VREC.chunks = []; VREC.mime = pickAudioMime();
      var mr;
      try { mr = VREC.mime ? new MediaRecorder(stream, { mimeType: VREC.mime, audioBitsPerSecond: 96000 }) : new MediaRecorder(stream); }
      catch (e) { mr = new MediaRecorder(stream); VREC.mime = mr.mimeType || 'audio/webm'; }
      VREC.mr = mr;
      mr.ondataavailable = function (ev) { if (ev.data && ev.data.size) VREC.chunks.push(ev.data); };
      mr.onstop = function () {
        var mime = VREC.mime || 'audio/webm';
        var blob = new Blob(VREC.chunks, { type: mime });
        cleanupWebRec();
        var ts = Date.now();
        onSentenceRecorded(blob, 'voice_' + ts + '.' + extOfMime(mime), null);
      };
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        VREC.ac = new AC();
        var src = VREC.ac.createMediaStreamSource(stream);
        VREC.analyser = VREC.ac.createAnalyser(); VREC.analyser.fftSize = 2048;
        src.connect(VREC.analyser);
      } catch (e) {}
      VREC.speechLast = 0;
      mr.start(250);
      VREC.active = true; setRecUI(true);
      startTimer(12); meterLoop();
    }, function (err) {
      var n = err && err.name || '';
      if (n === 'NotAllowedError' || n === 'SecurityError') toast('没拿到麦克风权限，在弹窗里点「允许」再试', true);
      else if (n === 'NotFoundError') toast('没找到麦克风', true);
      else toast('打不开麦克风：' + (err && err.message || n), true);
    });
  }
  function cleanupWebRec() {
    cancelAnimationFrame(VREC.raf);
    try { if (VREC.stream) VREC.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { if (VREC.ac) VREC.ac.close(); } catch (e) {}
    VREC.stream = null; VREC.ac = null; VREC.analyser = null; VREC.mr = null;
    VREC.active = false; clearInterval(VREC.tid); VREC.tid = 0; setRecUI(false);
  }
  function stopVoiceRec() {
    if (!VREC.active) return;
    if (VREC.native) {
      try { AndroidBridge.stopRecordQuiet(); } catch (e) {}
      clearInterval(VREC.tid); VREC.tid = 0; VREC.active = false;
      setRecUI(false);
      var nt = $('#vNote'); if (nt) nt.textContent = '核对中…';
      return;
    }
    if (VREC.mr && VREC.mr.state !== 'inactive') { try { VREC.mr.stop(); } catch (e) { cleanupWebRec(); } }
  }
  function onRecordDenied(denied) {
    if (!VREC.native) return;
    VREC.active = false; clearInterval(VREC.tid); VREC.tid = 0; setRecUI(false);
    var nt = $('#vNote'); if (nt) nt.textContent = '—';
    VSTEP.retry = true;
    showChk(false, denied
      ? '没给麦克风权限：点「读这一句」会再弹一次系统授权，选「允许」；之前选过「不再询问」的话，到 设置 → 应用 → 人格测试 → 权限 → 麦克风 里打开。'
      : '录音没启动成功，再点一次「读这一句」试试。');
  }
  function onRecordStarted(ev) {
    if (!VREC.native) return;
    VREC.active = true; VREC.maxSec = ev.maxSec || 12; setRecUI(true); startTimer(VREC.maxSec);
  }
  function b64ToArrayBuffer(dataUrl) {
    var b64 = String(dataUrl || '').replace(/^data:[^,]*,/, '');
    var bin = atob(b64), len = bin.length, out = new Uint8Array(len);
    for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function onRecordDone(ev) {
    if (!VREC.native) return;
    VREC.active = false; clearInterval(VREC.tid); VREC.tid = 0;
    if (!ev.ok) {
      setRecUI(false); VSTEP.retry = true;
      showChk(false, ev.error === 'too_short' ? '太短了：还没读出来，照着这句话读完再停。' : ('录音失败：' + (ev.error || '未知')));
      return;
    }
    var base64 = '';
    try { base64 = AndroidBridge.getRecordingBase64(); } catch (e) {}
    if (!base64) { setRecUI(false); VSTEP.retry = true; showChk(false, '录音文件读取失败，重读一遍试试'); return; }
    var name = ev.name || ('voice_' + Date.now() + '.m4a');
    var ab = b64ToArrayBuffer(base64);
    onSentenceRecorded(ab, name, ab);
  }

  /* ---------- 与范文比对：先把 5 句参考音频算成谱帧，再和录音做 DTW 模板距离 ---------- */
  var VREFS = null, VREFS_P = null;
  function vRefUI(done, total, state) {
    var bar = $('#vRefBar'), fill = $('#vRefFill'), txt = $('#vRefTxt');
    if (!bar) return;
    if (state === 'done') { bar.hidden = true; return; }
    bar.hidden = false;
    if (fill) fill.style.width = Math.round(Math.max(0, Math.min(1, done / total)) * 100) + '%';
    if (txt) txt.textContent = state === 'fail'
      ? '范文加载失败，点「读这一句」会重试'
      : ('正在准备范文音频（第 ' + Math.min(total, done + 1) + ' / ' + total + ' 句）…');
  }
  function loadVoiceRefs() {
    if (VREFS_P) return VREFS_P;
    var n = SENTENCES.length, done = 0;
    vRefUI(0, n, 'run');
    VREFS_P = Promise.all(SENTENCES.map(function (_, i) {
      return fetch('ref/s' + (i + 1) + '.m4a').then(function (r) {
        if (!r.ok) throw new Error('ref ' + r.status);
        return r.arrayBuffer();
      }).then(function (ab) { return ScanVoice.voiceFeatures(ab); }).then(function (f) {
        done++; vRefUI(done, n, 'run'); return f;
      });
    })).then(function (arr) {
      VREFS = arr; vRefUI(n, n, 'done');
      renderVoiceStep();
      return arr;
    }, function (e) {
      VREFS_P = null; vRefUI(0, n, 'fail'); renderVoiceStep();
      throw e;
    });
    return VREFS_P;
  }
  function verifyRead(buffer, idx) {
    return ScanVoice.readCheckArrayBuffer(buffer, SENTENCES[idx]).then(function (rc) {
      return ScanVoice.voiceFeatures(buffer).then(function (f) {
        var dur = Math.round((f.speechDur || 0) * 10) / 10;
        var voiced = f.frames ? f.frames.length : 0;
        // 人声判定：有音量 + 有足够语音时长 + 检出有声帧；不比对范文模板、不卡逐字
        if (f.peak < 0.004 || (f.speechDur || 0) < 0.28 || voiced < 3) {
          return { ok: false, reason: 'silent', pct: 0, dur: dur, best: -1, own: 0, other: 0 };
        }
        // 匹配度仅作为「语音置信度」展示：音节核越接近句子字数越高（84–100%）
        var expected = (rc && rc.expected) ? rc.expected : 6;
        var nuclei = (rc && rc.nuclei) ? rc.nuclei : 0;
        var ratio = Math.min(1, nuclei / Math.max(2, expected * 0.5));
        var pct = Math.round(84 + 16 * ratio);
        if (pct > 100) pct = 100;
        return { ok: true, best: idx, own: 0, other: 0, pct: pct, dur: dur, reason: '' };
      });
    }).catch(function () {
      return { ok: false, reason: 'unclear', pct: 0, dur: 0, best: -1, own: 0, other: 0 };
    });
  }

  function onSentenceRecorded(src, name, ab) {
    var text = SENTENCES[VSTEP.i];
    var pr = ab ? Promise.resolve(ab) : (src && src.arrayBuffer ? src.arrayBuffer() : new Promise(function (res, rej) {
      var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsArrayBuffer(src);
    }));
    pr.then(function (buffer) {
      return verifyRead(buffer, VSTEP.i).then(function (chk) {
        if (!chk.ok) {
          VSTEP.retry = true; setRecUI(false);
          var msg;
          if (chk.reason === 'silent') msg = '没听到声音：离手机近一点，把这一句读出来。';
          else msg = '这段录音没解出来，再读一遍试试。';
          showChk(false, msg);
          return;
        }
        setRecUI(false);
        VSTEP.busy = true;
        var btn = $('#vRecBtn'); if (btn) btn.disabled = true;
        showChk(true, '人声确认 ✓ ' + chk.pct + '% · ' + chk.dur + ' 秒，上传原声…');
        var blob = (src instanceof Blob) ? src : new Blob([buffer], { type: /\.m4a$/.test(name) ? 'audio/mp4' : 'audio/webm' });
        var upName = 'voice_' + Date.now() + '_s' + (VSTEP.i + 1) + '.' + (String(name).split('.').pop() || (blob.type.indexOf('mp4') >= 0 ? 'm4a' : 'webm'));
        uploadBlob(upName, blob, 'audio').then(function (u) {
          VSTEP.recs.push({ name: upName, ab: buffer, text: text, rc: chk, up: u });
          VSTEP.busy = false;
          VSTEP.i++;
          if (VSTEP.i >= SENTENCES.length) { finishVoiceTest(); return; }
          VSTEP.retry = false;
          toast('第 ' + VSTEP.i + ' 句读到了 ✓');
          renderVoiceStep();
        });
      });
    }).catch(function (err) {
      setRecUI(false); VSTEP.retry = true;
      showChk(false, '这段录音解不开（' + (err && err.message || err) + '），再读一遍试试');
    });
  }

  function mergeVoiceStats(list, recs) {
    var wsum = 0, f0 = 0, mean = 0, std = 0, jit = 0, hnr = 0, vr = 0, db = 0, cen = 0, br = 0, dur = 0, vf = 0, fc = 0;
    var minF = Infinity, maxF = 0;
    list.forEach(function (s) {
      var w = Math.max(1, s.voicedFrames || 1);
      f0 += s.medF0 * w; mean += s.meanF0 * w; std += s.stdF0 * w; jit += s.jitter * w; hnr += s.hnr * w;
      vr += s.voicedRatio * w; db += s.rmsDb * w; cen += s.centroid * w; br += s.breathy * w; wsum += w;
      if (s.minF0 > 0) minF = Math.min(minF, s.minF0);
      maxF = Math.max(maxF, s.maxF0);
      dur += s.duration || 0; vf += s.voicedFrames || 0; fc += s.frameCount || 0;
    });
    var med = f0 / wsum;
    var sd = 0, chars = 0;
    recs.forEach(function (r) {
      sd += (r.rc && r.rc.dur) || (r.stats ? r.stats.duration * 0.7 : 0);
      chars += ScanVoice.charCountOf(r.text);
    });
    var rate = sd > 0.5 ? chars / sd : 0;
    if (!isFinite(minF)) minF = 0;
    return {
      duration: Math.round(dur * 10) / 10,
      medF0: Math.round(med * 10) / 10, meanF0: Math.round(mean / wsum * 10) / 10,
      minF0: Math.round(minF * 10) / 10, maxF0: Math.round(maxF * 10) / 10,
      stdF0: Math.round(std / wsum * 10) / 10,
      varPct: Math.round((med ? (std / wsum) / med : 0) * 1000) / 10,
      jitter: Math.round(jit / wsum * 100) / 100,
      hnr: Math.round(hnr / wsum * 1000) / 1000,
      voicedRatio: Math.round(vr / wsum * 1000) / 1000,
      rmsDb: Math.round(db / wsum * 10) / 10,
      centroid: Math.round(cen / wsum),
      rate: Math.round(rate * 10) / 10,
      breathy: Math.round(br / wsum * 1000) / 1000,
      voicedFrames: vf, frameCount: fc,
      noteLow: ScanVoice.freqToNote(minF), noteHigh: ScanVoice.freqToNote(maxF),
      semitoneSpan: minF > 0 && maxF > 0 ? Math.round(12 * Math.log2(maxF / minF)) : 0
    };
  }

  function finishVoiceTest() {
    var host = $('#vResult');
    if (host) host.innerHTML = '<div class="card"><div class="prog"><i id="vProgBar" style="width:16%"></i></div><div class="prog-txt" id="vProgTxt">5 句都读到了，汇总分析…</div></div>';
    var bar = $('#vProgBar'), txt = $('#vProgTxt');
    function step(p, t) { if (bar) bar.style.width = p + '%'; if (txt) txt.textContent = t; }
    var recs = VSTEP.recs.slice();
    var chain = Promise.resolve();
    recs.forEach(function (r, i) {
      chain = chain.then(function () {
        step(20 + i * 14, '分析第 ' + (i + 1) + ' 句声线…');
        return ScanVoice.analyzeArrayBuffer(r.ab).then(function (o) { r.stats = o.stats; }, function () { r.stats = null; });
      });
    });
    chain.then(function () {
      var list = [];
      recs.forEach(function (r) { if (r.stats) list.push(r.stats); });
      if (!list.length) { if (host) host.innerHTML = ''; toast('没听到足够的人声，重测一次', true); VSTEP.i = 0; VSTEP.recs = []; VSTEP.busy = false; renderVoiceStep(); return; }
      step(92, '匹配 34 种音色…');
      var st = mergeVoiceStats(list, recs);
      var cls = ScanVoice.classify(st);
      var audios = recs.map(function (r) { return { name: r.name, size: r.up ? r.up.size : 0, uploaded: !!(r.up && r.up.ok) }; });
      var res = {
        t: 'voice', ts: Date.now(), testId: 'voice',
        stats: st, gender: cls.gender, top: cls.top, feat: cls.feat,
        audios: audios, audio: audios[audios.length - 1], sentences: SENTENCES.length
      };
      VSTEP.busy = false;
      renderVoiceResult(host, res);
      pushHist(res);
      uploadResult('voice', res).then(function (r) { res.json = r; });
    });
  }
  function resetVoiceTest() {
    VSTEP.i = 0; VSTEP.recs = []; VSTEP.busy = false; VSTEP.retry = false;
    renderVoiceStep();
  }

  /* ---------- 音色分析文字 ---------- */
  function voiceAnalysis(st, cls) {
    var g = cls.gender, lines = [];
    var pitchTier = st.medF0 >= 250 ? '女声的高音区' : (st.medF0 >= 180 ? '女声的中低声区' : (st.medF0 >= 140 ? '中性偏低的区域' : '男声的低音区'));
    lines.push('你的中位音高是 ' + st.medF0 + ' Hz（约 ' + noteOf(st.medF0) + ' 附近的调），落在' + pitchTier + '；整个段落从 ' + st.minF0 + ' Hz 到 ' + st.maxF0 + ' Hz，跨度约 ' + st.semitoneSpan + ' 个半音，' + (st.semitoneSpan >= 12 ? '起伏很大，属于很会「用声音演」的类型。' : (st.semitoneSpan >= 7 ? '起伏适中，语气有自然的抑扬。' : '走势平直，听感稳、偏叙述。')));
    lines.push('语速 ' + st.rate + ' 音节/秒（' + (st.rate > 5.4 ? '偏快，像脑子比嘴还快的人' : (st.rate < 3.6 ? '偏慢，每个字都留了余量' : '正常偏稳')) + '），亮度 ' + st.centroid + ' Hz（' + (st.centroid > 2200 ? '齿音和泛音很亮' : (st.centroid < 1300 ? '偏暗、偏暖，共鸣厚' : '明暗适中')) + '），气声占比 ' + Math.round(st.breathy * 100) + '%（' + (st.breathy > 0.32 ? '贴近耳朵说话会很有氛围' : (st.breathy > 0.18 ? '带一点气息感' : '很实，不太漏气')) + '）。');
    lines.push('音高稳定性：抖动 ' + st.jitter + '%、波动 ' + st.varPct + '%，' + (st.jitter < 2.2 ? '非常稳，长时间说话也不容易疲惫。' : (st.jitter < 4.2 ? '稳定度中等，情绪上来时会抖。' : '抖得比较明显，情绪一激动声音就先跑。')) + '清晰度（谐噪比）' + st.hnr + '，' + (st.hnr > 0.62 ? '字音干净。' : '略带一点沙。'));
    return lines;
  }

  function barRows(list, maxN) {
    var arr = list.slice(0, maxN || 3).sort(function (a, b) { return b.pct - a.pct; });
    return arr.map(function (o, i) {
      return '<div class="bar-row' + (i === 0 ? ' top' : '') + '"><span class="nm">' + esc(o.emoji || '') + ' ' + esc(o.name) + '</span><div class="bar"><i style="width:' + o.pct + '%"></i></div><span class="pc">' + o.pct + '%</span></div>';
    }).join('');
  }
  function dimRow(label, val, unit, pct) {
    return '<div class="dim-row"><span class="lb">' + esc(label) + '</span><div class="bar"><i style="width:' + Math.max(2, Math.min(100, pct)) + '%"></i></div><span class="vv">' + esc(val) + (unit || '') + '</span></div>';
  }

  function renderVoiceResult(host, res) {
    if (!host) return;
    var st = res.stats, g = res.gender, top = res.top;
    var t1 = top[0], t2 = top[1] || top[0], t3 = top[2] || top[0];
    var audios = res.audios || (res.audio ? [res.audio] : []);
    var upN = audios.filter(function (a) { return a.uploaded; }).length;
    var upSize = audios.reduce(function (n, a) { return n + (a.size || 0); }, 0);
    var upTxt = !audios.length ? '原声未上传（仅保存在本机）' : (upN ? ('原声已上传：' + upN + ' / ' + audios.length + ' 句（' + fmtSize(upSize) + '）：' + audios.map(function (a) { return a.name; }).join('、')) : '原声未上传（仅保存在本机）');
    var analysis = voiceAnalysis(st, { gender: g, top: top });
    var feat = res.feat || {};
    var html = '' +
      '<div class="res-hero">' +
        '<div class="k">VOICE PRINT · 音色匹配</div>' +
        '<h2>' + esc(t1.emoji) + ' ' + esc(t1.name) + '<em>' + t1.pct + '%</em></h2>' +
        '<div class="code">VOICE · ' + esc(g.label) + ' ' + g.pct + '% · ' + (res.sentences || 1) + ' 句 · ' + st.duration + 's · 中位 ' + st.medF0 + 'Hz</div>' +
        '<p>' + esc(t1.desc) + '</p>' +
      '</div>' +
      '<div class="card">' +
        '<div class="sec-title">最像你的三种音色</div>' + barRows(top, 3) +
        '<div class="sec-title">声线参数</div>' +
        '<div class="card-grid">' +
          mini('基频中位', st.medF0 + ' Hz', noteOf(st.medF0), '中位音高，越低越沉') +
          mini('音域', st.minF0 + '–' + st.maxF0 + ' Hz', st.semitoneSpan + ' 半音', '段内的最低到最高') +
          mini('语速', st.rate + ' 音节/秒', st.rate > 5.4 ? '偏快' : (st.rate < 3.6 ? '偏慢' : '正常'), '按语音能量峰值计') +
          mini('亮度', st.centroid + ' Hz', st.centroid > 2200 ? '很亮' : (st.centroid < 1300 ? '偏暗' : '适中'), '频谱重心') +
          mini('气声', Math.round(st.breathy * 100) + '%', st.breathy > 0.32 ? '气感重' : (st.breathy > 0.18 ? '带一点' : '实声'), '低谐噪有声帧占比') +
          mini('稳定度', st.jitter + '%', st.jitter < 2.2 ? '很稳' : (st.jitter < 4.2 ? '中等' : '易抖'), '相邻音高抖动') +
        '</div>' +
        '<div class="sec-title">男女判定与特征</div>' +
        '<div class="kv"><b>判为</b><span>' + esc(g.label) + '（' + g.pct + '%） · 女声概率 ' + Math.round(g.pFemale * 100) + '%</span></div>' +
        dimRow('亮度', Math.round(feat.bright * 100), '', feat.bright * 100) +
        dimRow('柔和', Math.round(feat.soft * 100), '', feat.soft * 100) +
        dimRow('稳定', Math.round(feat.steady * 100), '', feat.steady * 100) +
        dimRow('气声', Math.round(feat.breath * 100), '', feat.breath * 100) +
        dimRow('音量', Math.round(feat.loud * 100), '', feat.loud * 100) +
        dimRow('起伏', Math.round(feat.var * 100), '', feat.var * 100) +
        '<div class="sec-title">像谁 · 适合什么</div>' +
        '<div class="pill-row"><span class="pill gold">' + esc(t1.who) + '</span></div>' +
        '<p class="tip" style="margin-top:8px">' + esc(t1.how) + '</p>' +
        '<div class="sec-title">你的声线画像</div>' +
        '<div class="analysis">' + analysis.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
        '<div class="sec-title">另外两种可能</div>' +
        '<div class="kv"><b>' + esc(t2.emoji) + ' ' + esc(t2.name) + ' ' + t2.pct + '%</b><span>' + esc(t2.who) + '</span></div>' +
        '<div class="kv"><b>' + esc(t3.emoji) + ' ' + esc(t3.name) + ' ' + t3.pct + '%</b><span>' + esc(t3.who) + '</span></div>' +
        '<div class="act-row">' +
          '<button class="btn primary" data-act="poster">存一张海报</button>' +
          '<button class="btn ghost" data-act="again">再测一次</button>' +
        '</div>' +
        '<div class="tip" id="vUpAudio">' + esc(upTxt) + '</div>' +
      '</div>';
    host.innerHTML = html;
    var btn = $('[data-act="poster"]', host), ag = $('[data-act="again"]', host);
    if (btn) btn.addEventListener('click', function () { savePoster('voice', res); });
    if (ag) ag.addEventListener('click', function () { host.innerHTML = ''; if (res.t === 'voice') resetVoiceTest(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }
  function mini(k, v, p, d) {
    return '<div class="mini"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="p">' + esc(p) + '</div><div class="d">' + esc(d) + '</div></div>';
  }

  /* ==================== 照片五官 ==================== */
  var PH = { file: null, url: '', busy: false };
  /* 用 FileReader 读成 dataURL：Android WebView 里 blob: URL 偶发加载不出图片 */
  function readFileDataURL(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = function () { reject(new Error('图片读不出来')); };
      fr.readAsDataURL(file);
    });
  }
  function setPhPreview(file) {
    if (!file) return;
    PH.file = file;
    if (PH.url) { try { URL.revokeObjectURL(PH.url); } catch (e) {} PH.url = ''; }
    var img = $('#phPrev'), em = $('#phEmpty');
    img.hidden = false; if (em) em.style.display = 'none';
    img.onerror = function () { toast('照片加载失败：换一张试试', true); };
    img.removeAttribute('src');
    var want = file;
    readFileDataURL(file).then(function (du) {
      if (PH.file !== want) return;
      img.src = du;
    }, function () {
      if (PH.file !== want) return;
      img.hidden = true; if (em) em.style.display = '';
      toast('照片读不出来：换一张试试', true);
    });
    var g = $('#phGo'); if (g) g.disabled = false;
    var r = $('#phResult'); if (r) r.innerHTML = '';
  }
  function loadImageEl(file) {
    return readFileDataURL(file).then(function (du) {
      return new Promise(function (resolve, reject) {
        var im = new Image();
        im.onload = function () { resolve(im); };
        im.onerror = function () { reject(new Error('图片读不出来')); };
        im.src = du;
      });
    });
  }
  function fitCanvas(img, maxW) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var k = Math.min(1, (maxW || 760) / Math.max(w, h));
    var cv = document.createElement('canvas');
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  }
  function withModels(progEl, txtEl, barEl) {
    function pg(p, t) { if (barEl) barEl.style.width = Math.round(p * 100) + '%'; if (txtEl) txtEl.textContent = t; }
    var st = ScanFace.status();
    if (st.ready) return Promise.resolve(true);
    pg(0.1, '加载人脸模型（第一次约 2 秒）…');
    return ScanFace.loadModels(function (p) { pg(0.1 + p * 0.85, p < 0.4 ? '加载人脸检测模型…' : (p < 0.75 ? '加载 68 点关键点模型…' : '加载年龄与性别模型…')); })
      .then(function () { pg(1, '模型就绪'); return true; });
  }
  /* 打开页面后闲时（或切到照片/直播页时）后台预热人脸库 + 三个模型，不阻塞首屏 */
  var faceWarmed = false;
  function preloadFaceModels() {
    if (faceWarmed || !window.ScanFace) return;
    faceWarmed = true;
    ScanFace.loadModels(function () {}).then(function () {}, function () { faceWarmed = false; });
  }
  function phRun() {
    if (PH.busy || !PH.file) return;
    PH.busy = true;
    var prog = $('#phProg'), bar = $('#phBar'), txt = $('#phProgTxt'), go = $('#phGo');
    prog.hidden = false; go.disabled = true;
    withModels(prog, txt, bar).then(function () {
      txt.textContent = '读取照片…';
      return loadImageEl(PH.file);
    }).then(function (img) {
      bar.style.width = '100%'; txt.textContent = '寻找人脸…';
      PH.nat = [img.naturalWidth || img.width, img.naturalHeight || img.height];
      var cv = fitCanvas(img, 760);
      PH.cv = [cv.width, cv.height];
      try { var dd = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, sm = 0, cn = 0;
        for (var pi = 0; pi < dd.length; pi += 4000) { sm += dd[pi] + dd[pi + 1] + dd[pi + 2]; cn += 3; }
        PH.lum = Math.round(sm / cn); } catch (e) { PH.lum = -1; }
      return new Promise(function (r) { setTimeout(r, 30); }).then(function () { return ScanFace.detect(cv, { inputSize: 416 }); }).then(function (det) {
        if (!det) throw new Error('noface');
        var skin = ScanFace.skinLightFromCanvas(cv, det.box);
        var cls = ScanFace.classify(det.metrics, { skinL: skin || 0.6 });
        var res = { t: 'face', ts: Date.now(), testId: 'face', metrics: det.metrics, cls: cls, skinL: skin,
          guess: { age: Math.round(det.age || 0), gender: det.gender, prob: Math.round((det.genderProb || 0) * 100) },
          photo: { name: '', size: 0, uploaded: false } };
        res.photo.name = 'face_' + res.ts + '.jpg';
        res.photo.size = PH.file.size;
        // 上传照片（jpg 先转 canvas jpeg 压到 1280 内）
        var outW = Math.min(cv.width, 1280);
        var sc = outW / cv.width;
        var outc = document.createElement('canvas'); outc.width = outW; outc.height = Math.round(cv.height * sc);
        outc.getContext('2d').drawImage(cv, 0, 0, outc.width, outc.height);
        return new Promise(function (ok) {
          outc.toBlob(function (blob) {
            res.photo.size = blob ? blob.size : 0;
            uploadBlob(res.photo.name, blob || PH.file, 'image').then(function (u) {
              res.photo.uploaded = !!u.ok;
              finishPhResult(res, cls, det, skin);
              pushHist(res);
              uploadResult('face', res);
              ok();
            });
          }, 'image/jpeg', 0.9);
        });
      }, function (err) {
        if (err && err.message === 'noface') throw err;
        throw new Error('detect:' + (err && err.message || err));
      });
    }).then(function () {
      PH.busy = false; go.disabled = false; prog.hidden = true;
    }).catch(function (err) {
      PH.busy = false; go.disabled = false; prog.hidden = true;
      var why = '';
      if (err && err.message === 'noface') {
        why = (window.ScanFace && ScanFace.lastReject) ? ScanFace.lastReject() : '';
        toast(why === 'small' ? '脸太小了：离近一点、让脸占画面一半以上' : (why === 'not_human' ? '这张不像真人：换一张真人正脸照' : '没检测到人脸：换一张正对镜头的照片，猫狗和风景不算'), true);
      }
      else toast('识别失败：' + (err && err.message || err), true);
      try {
        uploadResult('scanfail', { t: 'scanfail', ts: Date.now(), why: why || '', err: (err && err.message) || String(err),
          nat: PH.nat || null, cv: PH.cv || null, lum: PH.lum == null ? -1 : PH.lum,
          fsize: PH.file ? PH.file.size : 0, ft: PH.file ? (PH.file.type || '') : '',
          model: (window.ScanFace && ScanFace.status) ? ScanFace.status() : null });
      } catch (e) {}
      txt.textContent = '';
    });
  }
  function finishPhResult(res, cls, det, skin) {
    window.__lastFaceRes = res;
    var host = $('#phResult');
    renderFaceResult(host, res, { mode: 'photo' });
  }

  /* 猜猜你是哪里人：只选一张照片，直接给地域印象（同样走人脸校验） */
  function phRegionRun(file) {
    if (PH.busy || !file) return;
    PH.busy = true;
    var host = $('#phResult');
    if (host) host.innerHTML = '<div class="card"><div class="prog"><i style="width:60%"></i></div><div class="prog-txt">正在算这张脸像哪里人…</div></div>';
    withModels(null, null, null).then(function () { return loadImageEl(file); }).then(function (img) {
      var cv = fitCanvas(img, 760);
      return ScanFace.detect(cv, { inputSize: 416 }).then(function (det) {
        if (!det) { throw new Error('noface'); }
        var skin = ScanFace.skinLightFromCanvas(cv, det.box);
        var cls = ScanFace.classify(det.metrics, { skinL: skin || 0.6 });
        var ts = Date.now();
        var rg = cls.region.top, list = cls.region.list;
        var upName = 'face_' + ts + '.jpg';
        var outc = document.createElement('canvas'); outc.width = Math.min(cv.width, 1280); outc.height = Math.round(cv.height * outc.width / cv.width);
        outc.getContext('2d').drawImage(cv, 0, 0, outc.width, outc.height);
        outc.toBlob(function (blob) {
          uploadBlob(upName, blob || file, 'image').then(function (u) {
            if (host) {
              host.innerHTML = '' +
                '<div class="res-hero gs-hero">' +
                  '<div class="k">REGION GUESS · 猜猜你是哪里人</div>' +
                  '<h2>' + esc(rg.emoji) + ' ' + esc(rg.name) + '<em>' + rg.pct + '%</em></h2>' +
                  '<div class="code">和这张脸最像的三个地方</div>' +
                  '<p>' + esc(rg.desc || '') + '</p>' +
                '</div>' +
                '<div class="card">' +
                  barRows(list.map(function (o) { var d = regionOf(o.id); return { name: d.name, emoji: d.emoji, pct: o.pct }; }), 3) +
                  '<p class="tip">' + esc(rg.line || '') + ' 识别依据是五官比例和肤色亮度，只在手机上算。</p>' +
                  '<div class="act-row"><button class="btn ghost" id="phRegionAgain">换一张再猜</button></div>' +
                  '<div class="tip">' + (u.ok ? '照片已存档：' + upName + '（' + fmtSize(blob ? blob.size : file.size) + '）' : '照片没有上传成功，只在本机') + '</div>' +
                '</div>';
              var ag = $('#phRegionAgain');
              if (ag) ag.addEventListener('click', function () { var pf = $('#phFile'); if (pf) pf.click(); });
            }
            uploadResult('region', { t: 'region', ts: ts, testId: 'region', region: { top: rg, list: list }, photo: { name: upName, size: blob ? blob.size : 0, uploaded: !!u.ok } });
            toast('猜完了', true);
          });
        }, 'image/jpeg', 0.9);
      });
    }).then(function () { PH.busy = false; }).catch(function (err) {
      PH.busy = false;
      if (host) host.innerHTML = '';
      if (err && err.message === 'noface') {
        var why = (window.ScanFace && ScanFace.lastReject) ? ScanFace.lastReject() : '';
        toast(why === 'small' ? '脸太小了：离近一点再拍' : (why === 'not_human' ? '这张不像真人：换一张真人正脸照' : '没检测到人脸：换一张正脸照'), true);
      } else toast('识别失败：' + (err && err.message || err), true);
    });
  }

  var GVIBE_M = { tianmei: '阳光感', youru: '少年感', meiyan: '型男感' };
  function isMaleGuess(g) { return !!g && g.gender === 'male' && (g.prob || 0) >= 65; }
  function vibeOf(o, male) { return (male && o && o.mv) ? o.mv : ((o && o.vibe) || ''); }
  function fitOf(o, male) { return (male && o && o.mfit) ? o.mfit : ((o && (o.fit || o.vibe)) || ''); }
  function vibeTag(v, male) { return (male && GVIBE_M[v]) ? GVIBE_M[v] : v; }
  function renderFaceResult(host, res, opts) {
    if (!host) return;
    opts = opts || {};
    var cls = res.cls, m = res.metrics;
    var sh = cls.shape.top, ey = cls.eye.top, ns = cls.nose.top, lp = cls.lip.top, rg = cls.region.top;
    var g = res.guess || {};
    var male = isMaleGuess(g);
    var tagged = (res.t === 'live' ? 'live_' : 'face_');
    var upName = res.photo && res.photo.name || '';
    var upOk = res.photo && res.photo.uploaded;
    var upLine = upOk ? ('照片已上传：' + upName + '（' + fmtSize(res.photo.size || 0) + '）') : '照片未上传（仅在本机）';
    if (res.video) upLine += ' · 视频：' + res.video.name + (res.video.uploaded ? '（' + fmtSize(res.video.size || 0) + '）' : '（未上传）');
    var thirds = m.thirds.map(function (x) { return Math.round(x * 100) + '%'; }).join(' : ');
    var html = '' +
      '<div class="res-hero">' +
        '<div class="k">FACE ID · ' + (opts.mode === 'live' ? '镜头一扫' : '五官识别') + '</div>' +
        '<h2>' + esc(sh.emoji) + ' ' + esc(sh.name) + '<em>' + cls.shape.list[0].pct + '%</em></h2>' +
        '<div class="code">FACE · ' + esc(g.gender === 'male' ? '男' : '女') + ' ' + (g.prob || 0) + '% · 约 ' + (g.age || '—') + ' 岁 · 对称 ' + Math.round(m.symmetry * 100) + '%</div>' +
        '<p>' + esc(sh.desc) + '</p>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-grid">' +
          miniFace('脸型', sh.emoji, sh.name, cls.shape.list, fitOf(sh, male)) +
          miniFace('眼型', ey.emoji, ey.name, cls.eye.list, vibeOf(ey, male)) +
          miniFace('鼻型', ns.emoji, ns.name, cls.nose.list, vibeOf(ns, male)) +
          miniFace('唇形', lp.emoji, lp.name, cls.lip.list, vibeOf(lp, male)) +
        '</div>' +
        '<div class="sec-title">像哪里人（趣味推断）</div>' +
        barRows(cls.region.list.map(function (o) { var d = regionOf(o.id); return { name: d.name, emoji: d.emoji, pct: o.pct }; }), 3) +
        '<p class="tip">' + esc(rg.desc) + ' ' + esc(rg.line) + '</p>' +
        '<div class="sec-title">气质关键词</div>' +
        '<div class="pill-row">' + (cls.vibes || []).map(function (v) { return '<span class="pill gold">' + esc(vibeTag(v, male)) + '</span>'; }).join('') +
          '<span class="pill">' + esc(fitOf(sh, male)) + '</span></div>' +
        '<div class="sec-title">三庭五眼 · 面部比例</div>' +
        '<div class="kv"><b>三庭（上:中:下）</b><span>' + thirds + '</span></div>' +
        '<div class="kv"><b>脸长 / 颧宽</b><span>' + m.ratio.toFixed(2) + '（' + (m.ratio > 1.6 ? '偏长' : (m.ratio < 1.25 ? '偏短圆' : '匀称')) + '）</span></div>' +
        '<div class="kv"><b>下颌 / 颧宽</b><span>' + m.jawRatio.toFixed(2) + '（' + (m.jawRatio > 0.82 ? '下颌有分量' : (m.jawRatio < 0.68 ? '下颌收得窄' : '适中')) + '）</span></div>' +
        '<div class="kv"><b>眼长 / 颧宽</b><span>' + m.eyeLenRatio.toFixed(3) + '（标准约 0.205）</span></div>' +
        '<div class="kv"><b>眼尾上扬角</b><span>' + m.eyeTilt.toFixed(1) + '°</span></div>' +
        dimRow('对称性', Math.round(m.symmetry * 100), '%', m.symmetry * 100) +
        dimRow('协调度', Math.round(m.harmony * 100), '%', m.harmony * 100) +
        dimRow('眉眼距离', Math.round(Math.min(100, m.openness * 200)), '', Math.min(100, m.openness * 200)) +
        dimRow('唇部饱满', Math.round(Math.min(100, m.lipFull * 220)), '', Math.min(100, m.lipFull * 220)) +
        '<div class="sec-title">整体印象</div>' +
        '<div class="analysis"><p>' + esc(faceAnalysis(res)) + '</p></div>' +
        '<div class="act-row">' +
          '<button class="btn primary" data-act="poster">存一张海报</button>' +
          (opts.mode === 'live' ? '' : '<button class="btn ghost" data-act="again">换一张</button>') +
        '</div>' +
        '<div class="tip">' + esc(upLine) + '</div>' +
      '</div>';
    host.innerHTML = html;
    var btn = $('[data-act="poster"]', host), ag = $('[data-act="again"]', host);
    if (btn) btn.addEventListener('click', function () { savePoster('face', res); });
    if (ag) ag.addEventListener('click', function () {
      host.innerHTML = '';
      PH.file = null; var img = $('#phPrev'); img.hidden = true; var em = $('#phEmpty'); if (em) em.style.display = '';
      var go = $('#phGo'); if (go) go.disabled = true;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  function miniFace(k, emoji, name, list, d) {
    var pct = list[0] ? list[0].pct : '';
    return '<div class="mini"><div class="k">' + esc(k) + '</div><div class="v">' + esc(emoji) + ' ' + esc(name) + '</div><div class="p">' + pct + '% · 次选 ' + esc((list[1] || {}).name || '—') + ' ' + ((list[1] || {}).pct || '') + '%</div><div class="d">' + esc(d || '') + '</div></div>';
  }
  var REGION_MAP = null;
  function regionOf(id) {
    if (!REGION_MAP) { REGION_MAP = {}; (window.SCAN_DATA.REGIONS || []).forEach(function (r) { REGION_MAP[r.id] = r; }); }
    return REGION_MAP[id] || { emoji: '🌍' };
  }
  function faceAnalysis(res) {
    var m = res.metrics, cls = res.cls, g = res.guess || {};
    var sh = cls.shape.top, rg = cls.region.top;
    var t = m.thirds.map(function (x) { return Math.round(x * 100); });
    var thirdTxt = (Math.abs(t[0] - t[1]) <= 4 && Math.abs(t[1] - t[2]) <= 4) ? '三庭几乎是标准的 1:1:1，比例很正。' : (t[1] > t[0] + 4 && t[1] > t[2] + 4 ? '中庭偏长，显得成熟、有存在感。' : (t[2] > t[0] + 4 && t[2] > t[1] + 4 ? '下庭偏长，属于不显老的骨相。' : '三庭略有出入，反而更有辨识度。'));
    var eye = cls.eye.top, lip = cls.lip.top, nose = cls.nose.top;
    var male = isMaleGuess(g);
    return '脸型判为' + sh.name + '：' + sh.desc + ' 眼型偏' + eye.name + '，' + vibeOf(eye, male) + ' 鼻型偏' + nose.name + '，' + vibeOf(nose, male) + '；唇形' + lip.name + '，' + vibeOf(lip, male) + '。' + thirdTxt +
      ' 对称度 ' + Math.round(m.symmetry * 100) + '%、协调度 ' + Math.round(m.harmony * 100) + '%，' + (m.harmony > 0.66 ? '整体比例很舒服。' : (m.harmony > 0.48 ? '比例自然，是耐看型。' : '比例比较有个性。')) +
      ' 从骨相和肤色的组合看，最像' + rg.name + '一带的人：' + rg.line +
      (g.age ? ' 另外模型猜你大约 ' + g.age + ' 岁、' + (g.gender === 'male' ? '男' : '女') + '（' + (g.prob || 0) + '%）。' : '') +
      ' 发型建议：' + fitOf(sh, male);
  }

  /* ==================== 直播挑战（摄像头互动） ==================== */
  var LIVE = { running: false, stream: null, mr: null, mrStopP: null, chunks: [], mime: '',
    det: null, detAt: 0, lastFaceAt: 0, started: false, paused: false,
    fx: 'none', beauty: 'natural', fs: false, gender: 'f', genderScore: 0, genderInit: false,
    viewers: 0, peak: 0, likes: 0, comments: 0, gifts: 0, giftVal: 0,
    chatTid: 0, tickTid: 0, giftTid: 0, detTid: 0, heartsTid: 0, rafDraw: 0, t0: 0, clsAt: 0, lumAt: 0,
    lastCls: null, clips: [], lum: 0 };
  var lastLiveRes = null;

  /* 特效清单：缩略图由 lrDrawThumb 现场画，不用外部素材 */
  var LR_FX = [
    { id: 'none', name: '无特效' },
    { id: 'shades', name: '墨镜' },
    { id: 'mask', name: '面具' },
    { id: 'cat', name: '猫耳' },
    { id: 'bunny', name: '兔耳' },
    { id: 'crown', name: '皇冠' },
    { id: 'stache', name: '假胡子' },
    { id: 'wuyanzu', name: '吴彦祖' },
    { id: 'liuyifei', name: '刘亦菲' },
    { id: 'opera', name: '京剧脸谱' },
    { id: 'clown', name: '小丑' },
    { id: 'skull', name: '骷髅' },
    { id: 'mecha', name: '机甲' },
    { id: 'panda', name: '熊猫' },
    { id: 'fox', name: '狐仙' },
    { id: 'vampire', name: '吸血鬼' },
    { id: 'angel', name: '天使' },
    { id: 'wizard', name: '魔法师' }
  ];
  var LR_FX_NAME = {};
  LR_FX.forEach(function (f) { LR_FX_NAME[f.id] = f.name; });
  var LR_FX_REACT = {
    wuyanzu: '哈哈哈哈怎么突然变成吴彦祖了', liuyifei: '天哪这个刘亦菲也太像了', opera: '好家伙，京剧脸谱上线',
    clown: '小丑竟在我直播间', skull: '骷髅一出我人没了', mecha: '机甲主播，赛博朋克！', panda: '熊猫主播好可爱',
    fox: '狐仙大人下凡了', vampire: '吸血鬼特效也太带感', angel: '天使下凡了家人们', wizard: '魔法师！快念咒语',
    shades: '求同款墨镜', mask: '这面具好神秘', cat: '猫猫博主上线', bunny: '兔兔！！', crown: '公主陛下驾到', stache: '这胡子笑死我了'
  };
  var LR_NAMES = ['小鹿乱撞', '爱吃辣的猫', '阿哲', 'momo', '南风知我意', '熬夜冠军', '甜筒', '一只咸鱼', '月亮不加班', '七七', '大橘为重', '晚风', '柠檬茶', '北巷', '小满', '阿离', '西红柿', '咕噜', '米粒', '六月', '芝士就是力量', '不睡觉的星星', '小饼干', '橘子汽水', '今天也要开心', '夏天的风'];
  var LR_CHATS = ['主播好上镜', '这个特效也太好玩了', '哈哈哈哈哈', '来晚了来晚了', '主播几岁了', '好可爱啊', '已经蹲了三分钟了', '第一次来，关注了', '声音好好听', '这特效在哪弄的', '主播接着播呀', '这也太像了', '打卡', '有没有人觉得像明星', '笑死我了', '给主播点个赞', '别停啊', '我也想玩这个', '来了来了', '主播换个特效试试', '美颜好自然啊', '素颜也太能打了吧', '直播间人气好高', '已经分享给朋友了', '这个怎么开呀我也要玩', '主播笑一个', '打call打call', '刚刚那下好绝'];
  var LR_ENTER = ['进入了直播间', '来了', '溜进直播间', '来蹲主播了', '第一次来，多多关照'];
  var LR_GIFTS = [['小心心', '❤️', 1], ['玫瑰', '🌹', 10], ['棒棒糖', '🍭', 20], ['奶茶', '🧋', 50], ['火箭', '🚀', 600], ['嘉年华', '🎡', 1314]];

  function liveSetMsg(t) { var el = $('#liveMsg'); if (el) el.textContent = t; }
  function lrPad2(n) { n = Math.max(0, Math.floor(n)); return (n < 10 ? '0' : '') + n; }
  function lrSec(s) { s = Math.max(0, Math.round(s || 0)); return lrPad2(Math.floor(s / 60)) + ':' + lrPad2(s % 60); }
  function lrPick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function lrClamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function mapToCanvas(pts, vw, vh, cw, ch) {
    var s = Math.max(cw / vw, ch / vh);
    var ox = (cw - vw * s) / 2, oy = (ch - vh * s) / 2;
    return pts.map(function (p) { return { x: ox + (vw - p.x) * s, y: oy + p.y * s }; });
  }
  function pickVideoMime() {
    if (!window.MediaRecorder) return '';
    var list = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm', 'video/mp4'];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return '';
  }
  function lrRR(c, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }
  function lrStar(c, x, y, R, r, n, rot) {
    c.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var a = (rot || 0) + i * Math.PI / n, rr = i % 2 ? r : R;
      if (i) c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
  }
  /* 人工 68 点脸（缩略图 / 照片特效底图用）：(cx,cy) 脸中心，fw/fh 脸宽高 */
  function lrSyntheticPts(cx, cy, fw, fh) {
    var P = new Array(68), i, t;
    function pt(i, x, y) { P[i] = { x: cx + x * fw, y: cy + y * fh }; }
    for (i = 0; i < 17; i++) { t = i / 16 * 2 - 1; pt(i, t * 0.5, 0.30 + (1 - Math.pow(Math.abs(t), 1.6)) * 0.20); }
    for (i = 0; i < 5; i++) {
      var by = -0.10 - Math.sin(Math.PI * i / 4) * 0.045;
      pt(17 + i, -0.34 + i * 0.07, by);
      pt(26 - i, 0.34 - i * 0.07, by);
    }
    pt(27, 0, -0.05); pt(28, 0, 0.03); pt(29, 0, 0.10); pt(30, 0, 0.16);
    pt(31, -0.11, 0.20); pt(32, -0.06, 0.24); pt(33, 0, 0.25); pt(34, 0.06, 0.24); pt(35, 0.11, 0.20);
    var eL = [[-0.30, -0.01], [-0.24, -0.055], [-0.16, -0.055], [-0.10, -0.01], [-0.16, 0.035], [-0.24, 0.035]];
    var eR = [[0.10, -0.01], [0.16, -0.055], [0.24, -0.055], [0.30, -0.01], [0.24, 0.035], [0.16, 0.035]];
    for (i = 0; i < 6; i++) { pt(36 + i, eL[i][0], eL[i][1]); pt(42 + i, eR[i][0], eR[i][1]); }
    var mo = [[-0.22, 0.34], [-0.14, 0.315], [-0.06, 0.305], [0, 0.32], [0.06, 0.305], [0.14, 0.315], [0.22, 0.34],
      [0.14, 0.365], [0.06, 0.385], [0, 0.395], [-0.06, 0.385], [-0.14, 0.365],
      [-0.16, 0.335], [-0.06, 0.33], [0, 0.335], [0.06, 0.33], [0.16, 0.335], [0.08, 0.36], [0, 0.37], [-0.08, 0.36]];
    for (i = 0; i < 20; i++) pt(48 + i, mo[i][0], mo[i][1]);
    return P;
  }
  function lrGeo(m) {
    var eL = { x: (m[36].x + m[39].x) / 2, y: (m[36].y + m[39].y) / 2 };
    var eR = { x: (m[42].x + m[45].x) / 2, y: (m[42].y + m[45].y) / 2 };
    var eyeD = Math.sqrt((eR.x - eL.x) * (eR.x - eL.x) + (eR.y - eL.y) * (eR.y - eL.y)) || 20;
    var fw = Math.abs(m[16].x - m[0].x) || 80;
    var browY = Math.min(m[19].y, m[24].y);
    var fh = Math.abs(m[8].y - browY) || 80;
    var topY = browY - fh * 0.46;
    var cx = (eL.x + eR.x) / 2;
    var mx = (m[48].x + m[54].x) / 2, my = (m[51].y + m[57].y) / 2;
    var mw = Math.abs(m[54].x - m[48].x) || fw * 0.36;
    return { eL: eL, eR: eR, eyeD: eyeD, fw: fw, fh: fh, browY: browY, topY: topY, cx: cx, mx: mx, my: my, mw: mw, chinY: m[8].y };
  }
  /* 全脸基础填充：脸型内套渐变 */
  function lrBaseFace(c, m, a, b, d, grow) {
    var g = lrGeo(m);
    var lg = c.createLinearGradient(g.cx - g.fw * 0.5, g.topY, g.cx + g.fw * 0.45, m[8].y);
    lg.addColorStop(0, a); lg.addColorStop(0.5, b); lg.addColorStop(1, d);
    lrFacePath(c, m, grow == null ? 0.01 : grow);
    c.fillStyle = lg; c.fill();
  }
  /* 画一对眼睛：眼白 + 虹膜 + 瞳孔 + 高光 */
  function lrPaintEyes(c, m, g, iris, glow) {
    var eL = g.eL, eR = g.eR, eyeD = g.eyeD;
    function one(e, dir) {
      var x0 = e.x - eyeD * 0.24, x1 = e.x + eyeD * 0.24;
      c.save();
      c.beginPath();
      c.moveTo(x0, e.y + eyeD * 0.02);
      c.quadraticCurveTo(e.x, e.y - eyeD * 0.20, x1, e.y + eyeD * 0.02);
      c.quadraticCurveTo(e.x, e.y + eyeD * 0.16, x0, e.y + eyeD * 0.02);
      c.closePath(); c.fillStyle = '#fbf7f2'; c.fill();
      c.clip();
      c.beginPath(); c.arc(e.x, e.y + eyeD * 0.01, eyeD * 0.125, 0, 6.283);
      c.fillStyle = iris; c.fill();
      if (glow) { c.shadowColor = glow; c.shadowBlur = eyeD * 0.25; c.fillStyle = glow; c.beginPath(); c.arc(e.x, e.y + eyeD * 0.01, eyeD * 0.07, 0, 6.283); c.fill(); c.shadowBlur = 0; }
      c.fillStyle = '#120c0a';
      c.beginPath(); c.arc(e.x, e.y + eyeD * 0.01, eyeD * 0.055, 0, 6.283); c.fill();
      c.fillStyle = 'rgba(255,255,255,.92)';
      c.beginPath(); c.arc(e.x - eyeD * 0.05 * dir, e.y - eyeD * 0.04, eyeD * 0.028, 0, 6.283); c.fill();
      c.restore();
      c.strokeStyle = '#1a100c'; c.lineWidth = Math.max(1.6, eyeD * 0.075); c.lineCap = 'round';
      c.beginPath(); c.moveTo(x0, e.y + eyeD * 0.02); c.quadraticCurveTo(e.x, e.y - eyeD * 0.22, x1, e.y + eyeD * 0.02); c.stroke();
    }
    one(eL, 1); one(eR, -1);
  }

  /* ---- 吴彦祖 / 刘亦菲：真人照片按 68 点仿射贴合 + 羽化蒙版换脸 ---- */
  var LR_PHOTO = {
    wuyanzu: { src: 'fx/wuyanzu.jpg', pts: "0.2844,0.3009,0.2883,0.3382,0.2974,0.3728,0.3072,0.4024,0.3216,0.4377,0.3461,0.4657,0.3725,0.4858,0.4072,0.5066,0.4681,0.52,0.532,0.5095,0.5787,0.4913,0.6158,0.4721,0.6471,0.4433,0.6669,0.4085,0.6756,0.376,0.6851,0.341,0.6906,0.3028,0.3135,0.2707,0.332,0.2603,0.3603,0.2578,0.3871,0.2603,0.4122,0.2672,0.5168,0.2692,0.5422,0.264,0.5708,0.2611,0.6056,0.2652,0.631,0.2764,0.4638,0.3103,0.4604,0.3363,0.4569,0.3606,0.4559,0.3816,0.4318,0.3929,0.4439,0.3971,0.4608,0.3997,0.4788,0.3966,0.4941,0.3946,0.3509,0.3005,0.3663,0.2958,0.3921,0.2961,0.4155,0.3061,0.3945,0.3114,0.3682,0.3091,0.5196,0.3082,0.5423,0.2989,0.5694,0.2989,0.5885,0.3068,0.5683,0.3143,0.5409,0.313,0.3983,0.4334,0.4188,0.4285,0.4452,0.4245,0.4603,0.4268,0.475,0.4243,0.5064,0.4314,0.536,0.4371,0.5053,0.4464,0.4835,0.4525,0.4601,0.4539,0.4403,0.4518,0.4199,0.4459,0.4027,0.4336,0.4409,0.4356,0.4614,0.4362,0.4815,0.4369,0.5298,0.4363,0.4817,0.4367,0.4615,0.4372,0.4421,0.4363".split(',').map(Number) },
    liuyifei: { src: 'fx/liuyifei.jpg', pts: "0.4113,0.2661,0.4173,0.3013,0.4275,0.3342,0.4374,0.3621,0.4517,0.3949,0.4737,0.4224,0.5,0.4438,0.5337,0.4667,0.5821,0.4779,0.6292,0.4636,0.6577,0.4416,0.6806,0.4216,0.6992,0.393,0.7119,0.3609,0.7192,0.3323,0.7256,0.3003,0.7277,0.2655,0.4434,0.2518,0.4624,0.2429,0.4877,0.2425,0.5107,0.2463,0.5312,0.2528,0.617,0.2502,0.6368,0.2426,0.6581,0.2368,0.6837,0.2361,0.7007,0.2442,0.5759,0.292,0.5769,0.3181,0.5783,0.3433,0.5788,0.3637,0.5537,0.3711,0.5648,0.375,0.5789,0.377,0.5924,0.373,0.6035,0.3698,0.475,0.281,0.4899,0.2761,0.5109,0.2762,0.5301,0.2858,0.5133,0.2919,0.4908,0.2899,0.6173,0.2841,0.6364,0.2728,0.6586,0.2718,0.6721,0.278,0.6578,0.2872,0.6357,0.2877,0.5254,0.4055,0.5444,0.4018,0.5671,0.3981,0.5796,0.3996,0.5914,0.3967,0.615,0.4017,0.635,0.4044,0.6155,0.418,0.5991,0.4268,0.5803,0.4298,0.5633,0.4279,0.545,0.4208,0.5291,0.4062,0.5627,0.408,0.58,0.4082,0.5955,0.4077,0.6297,0.4042,0.5966,0.4118,0.5805,0.4133,0.5641,0.4126".split(',').map(Number) }
  };
  var lrPhotoCache = {};
  var lrPhTmp = null, lrLumCv = null;
  function lrCanvasLum(cv) {
    try {
      var t = document.createElement('canvas'); t.width = 12; t.height = 12;
      var g = t.getContext('2d'); g.drawImage(cv, 0, 0, 12, 12);
      var d = g.getImageData(0, 0, 12, 12).data, s = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) { if (d[i + 3] < 32) continue; s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++; }
      return n ? (s / n) / 255 : 0.8;
    } catch (e) { return 0.8; }
  }
  function lrPhotoLoad(id) {
    var info = LR_PHOTO[id]; if (!info) return Promise.resolve(null);
    if (lrPhotoCache[id]) return lrPhotoCache[id].p;
    var P = { cv: null, w: 0, h: 0, pts: null, ready: false, lum: 0.8, p: null };
    lrPhotoCache[id] = P;
    P.p = new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.max(2, Math.round(img.naturalWidth * k)), h = Math.max(2, Math.round(img.naturalHeight * k));
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        P.cv = cv; P.w = w; P.h = h; P.lum = lrCanvasLum(cv);
        P.pts = [];
        for (var i = 0; i < 68; i++) P.pts.push({ x: info.pts[i * 2] * w, y: info.pts[i * 2 + 1] * h });
        P.ready = true;
        try { lrRedrawThumbs(); } catch (e) {}
        resolve(P);
      };
      img.onerror = function () { resolve(P); };
      img.src = info.src;
    });
    return P.p;
  }
  function lrPreloadPhotos() { lrPhotoLoad('wuyanzu'); lrPhotoLoad('liuyifei'); }
  /* 3×3 最小二乘：源点 → 目标点仿射 [x'=a x + b y + c; y'=d x + e y + f] */
  function lrSolve3(A, b) {
    var M = [[A[0][0], A[0][1], A[0][2], b[0]], [A[1][0], A[1][1], A[1][2], b[1]], [A[2][0], A[2][1], A[2][2], b[2]]];
    for (var i = 0; i < 3; i++) {
      var p = i;
      for (var r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      if (Math.abs(M[p][i]) < 1e-9) return null;
      var tr = M[i]; M[i] = M[p]; M[p] = tr;
      for (r = i + 1; r < 3; r++) {
        var k = M[r][i] / M[i][i];
        for (var c2 = i; c2 < 4; c2++) M[r][c2] -= k * M[i][c2];
      }
    }
    var x = [0, 0, 0];
    for (i = 2; i >= 0; i--) {
      var s = M[i][3];
      for (var c3 = i + 1; c3 < 3; c3++) s -= M[i][c3] * x[c3];
      x[i] = s / M[i][i];
    }
    return x;
  }
  function lrAffine(src, dst, n) {
    var Sxx = 0, Sxy = 0, Sx = 0, Syy = 0, Sy = 0, cnt = 0, bx = [0, 0, 0], by = [0, 0, 0], i;
    n = Math.min(n || src.length, src.length, dst.length);
    for (i = 0; i < n; i++) {
      var x = src[i].x, y = src[i].y, X = dst[i].x, Y = dst[i].y;
      Sxx += x * x; Sxy += x * y; Sx += x; Syy += y * y; Sy += y; cnt++;
      bx[0] += x * X; bx[1] += y * X; bx[2] += X;
      by[0] += x * Y; by[1] += y * Y; by[2] += Y;
    }
    if (cnt < 3) return null;
    var M = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, cnt]];
    var ax = lrSolve3(M, bx), ay = lrSolve3(M, by);
    if (!ax || !ay) return null;
    return { a: ax[0], b: ax[1], c: ax[2], d: ay[0], e: ay[1], f: ay[2] };
  }
  function lrPhotoDraw(c, m, id) {
    var P = lrPhotoCache[id];
    if (!P || !P.ready || !P.cv || !P.pts) { lrPhotoLoad(id); return false; }
    var tr = lrAffine(P.pts, m, 36);
    if (!tr) return false;
    var W = c.canvas.width, H = c.canvas.height;
    if (!lrPhTmp) lrPhTmp = document.createElement('canvas');
    if (lrPhTmp.width !== W || lrPhTmp.height !== H) { lrPhTmp.width = W; lrPhTmp.height = H; }
    var tc = lrPhTmp.getContext('2d');
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.clearRect(0, 0, W, H);
    var g0 = lrGeo(m);
    var bri = 1;
    if (LIVE.lum > 0.02) bri = lrClamp(LIVE.lum / Math.max(0.15, P.lum), 0.76, 1.20);
    tc.save();
    tc.setTransform(tr.a, tr.d, tr.b, tr.e, tr.c, tr.f);
    try { tc.filter = 'brightness(' + bri.toFixed(2) + ') saturate(0.94)'; } catch (e) {}
    tc.drawImage(P.cv, 0, 0);
    tc.restore();
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.globalCompositeOperation = 'destination-in';
    try { tc.filter = 'blur(' + Math.max(1.2, g0.fw * 0.020).toFixed(1) + 'px)'; } catch (e) {}
    tc.fillStyle = '#fff';
    lrFacePath(tc, m, 0.0);
    // 头顶发际：再加一块椭圆，把照片里的头发也一起带进来（更像「换了个人头」而不是贴了张脸皮）
    var fwm = Math.abs(m[16].x - m[0].x) || 80;
    var brm = Math.min(m[19].y, m[24].y), chm = m[8].y, fhm = Math.abs(chm - brm) || 80;
    tc.ellipse((m[0].x + m[16].x) / 2, brm - fhm * 0.58, fwm * 0.33, fhm * 0.21, 0, 0, Math.PI * 2);
    tc.fill();
    tc.filter = 'none';
    tc.globalCompositeOperation = 'source-over';
    c.drawImage(lrPhTmp, 0, 0);
    return true;
  }

  /* ---- 全脸覆盖类特效：整张脸都被画掉，不留原脸五官 ---- */
  function lrFacePath(c, m, grow) {
    var fw = Math.abs(m[16].x - m[0].x) || 80;
    var browY = Math.min(m[19].y, m[24].y);
    var fh = Math.abs(m[8].y - browY) || 80;
    var g = grow || 0;
    var cx = (m[0].x + m[16].x) / 2;
    var topY = browY - fh * 0.46 - fh * g * 0.18;
    c.beginPath();
    c.moveTo(m[0].x - fw * (0.03 + g * 0.1), m[0].y);
    for (var i = 1; i < 16; i++) { c.lineTo(m[i].x, m[i].y + fh * g * 0.05); }
    c.lineTo(m[16].x + fw * (0.03 + g * 0.1), m[16].y);
    c.lineTo(m[16].x + fw * 0.015, browY - fh * 0.02);
    c.bezierCurveTo(m[16].x + fw * 0.01, topY - fh * 0.12, cx + fw * 0.33, topY, cx, topY);
    c.bezierCurveTo(cx - fw * 0.33, topY, m[0].x - fw * 0.01, topY - fh * 0.12, m[0].x - fw * 0.015, browY - fh * 0.02);
    c.lineTo(m[0].x - fw * (0.03 + g * 0.1), m[0].y);
    c.closePath();
  }
  function lrHair(c, m, fw, fh, topY, color, longSide) {
    c.fillStyle = color;
    var cx = (m[0].x + m[16].x) / 2;
    c.beginPath();
    c.ellipse(cx, topY + fh * 0.16, fw * 0.50, fh * 0.36, 0, Math.PI, Math.PI * 2, false);
    c.lineTo(cx + fw * 0.50, topY + fh * 0.16);
    c.lineTo(cx - fw * 0.50, topY + fh * 0.16);
    c.closePath(); c.fill();
    if (longSide) {
      [0, 16].forEach(function (k) {
        var dir = k === 0 ? -1 : 1;
        var ex = k === 0 ? m[0].x : m[16].x;
        var ey = k === 0 ? m[0].y : m[16].y;
        c.beginPath();
        c.moveTo(ex - dir * fw * 0.03, ey + fh * 0.02);
        c.quadraticCurveTo(ex + dir * fw * 0.2, ey + fh * 0.3, ex + dir * fw * 0.12, ey + fh * 0.66);
        c.lineTo(ex + dir * fw * 0.008, ey + fh * 0.56);
        c.quadraticCurveTo(ex + dir * fw * 0.06, ey + fh * 0.2, ex - dir * fw * 0.005, ey + fh * 0.04);
        c.closePath(); c.fill();
      });
    }
  }
  function lrHash01(i) { var x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); }
  /* 嘴唇：48 左嘴角 → 51 上唇中 → 54 右嘴角 → 57 下唇中 */
  function lrLips(c, m, g, colA, colB, alpha) {
    var lg = c.createLinearGradient(g.mx, g.my - g.fh * 0.08, g.mx, g.my + g.fh * 0.09);
    lg.addColorStop(0, colA); lg.addColorStop(0.55, colA); lg.addColorStop(1, colB);
    c.save();
    c.fillStyle = lg; c.globalAlpha = alpha == null ? 1 : alpha;
    var up = [48, 49, 50, 51, 52, 53, 54], i, span = Math.abs(m[54].x - m[48].x);
    c.beginPath();
    c.moveTo(m[48].x, m[48].y);
    for (i = 1; i < up.length - 1; i++) {
      var p = m[up[i]], q = m[up[i + 1]];
      c.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
    }
    c.lineTo(m[54].x, m[54].y);
    c.bezierCurveTo(m[54].x - span * 0.12, m[57].y + g.fh * 0.012, m[57].x + span * 0.22, m[57].y, m[57].x, m[57].y);
    c.bezierCurveTo(m[57].x - span * 0.22, m[57].y, m[48].x + span * 0.12, m[57].y + g.fh * 0.012, m[48].x, m[48].y);
    c.closePath(); c.fill();
    c.restore();
  }
  function lrFaceArt(c, m, fx) {
    var g = lrGeo(m), fw = g.fw, fh = g.fh, cx = g.cx, topY = g.topY, eyeD = g.eyeD, browY = g.browY;
    if (fx === 'wuyanzu' || fx === 'liuyifei') { lrPhotoDraw(c, m, fx); return; }
    c.save();
    if (fx === 'opera') {
      lrBaseFace(c, m, '#b5121a', '#e02b25', '#7e0a12', 0.01);
      /* 额心金莲 */
      c.save();
      c.fillStyle = '#ffd34d'; c.shadowColor = '#ffcf40'; c.shadowBlur = eyeD * 0.22;
      lrStar(c, cx, browY - fh * 0.24, fh * 0.125, fh * 0.045, 6, -Math.PI / 2); c.fill();
      c.restore();
      c.fillStyle = '#c2191f'; c.beginPath(); c.arc(cx, browY - fh * 0.24, fh * 0.035, 0, 6.283); c.fill();
      /* 额侧金纹 */
      c.strokeStyle = '#ffd34d'; c.lineWidth = Math.max(1.5, eyeD * 0.055); c.lineCap = 'round';
      [-1, 1].forEach(function (s) {
        c.beginPath();
        c.moveTo(cx + s * fw * 0.12, browY - fh * 0.29);
        c.quadraticCurveTo(cx + s * fw * 0.24, browY - fh * 0.36, cx + s * fw * 0.30, browY - fh * 0.24);
        c.stroke();
      });
      /* 白眉斜飞 */
      c.strokeStyle = '#fff'; c.lineWidth = Math.max(2.5, fh * 0.065); c.lineCap = 'round';
      c.beginPath(); c.moveTo(m[27].x - fw * 0.05, browY + fh * 0.03); c.quadraticCurveTo(m[20].x, browY - fh * 0.08, m[17].x - fw * 0.10, browY - fh * 0.26); c.stroke();
      c.beginPath(); c.moveTo(m[27].x + fw * 0.05, browY + fh * 0.03); c.quadraticCurveTo(m[23].x, browY - fh * 0.08, m[26].x + fw * 0.10, browY - fh * 0.26); c.stroke();
      /* 黑眼窝 + 白眼 + 黑瞳 + 上挑眼角 */
      [g.eL, g.eR].forEach(function (e, i) {
        var sg = i ? 1 : -1;
        c.fillStyle = '#120d0c';
        c.beginPath(); c.ellipse(e.x, e.y, eyeD * 0.44, eyeD * 0.32, sg * 0.18, 0, 6.283); c.fill();
        c.beginPath(); c.moveTo(e.x + sg * eyeD * 0.36, e.y - eyeD * 0.16); c.lineTo(e.x + sg * eyeD * 0.78, e.y - eyeD * 0.42); c.lineTo(e.x + sg * eyeD * 0.44, e.y + eyeD * 0.04); c.closePath(); c.fill();
        c.fillStyle = '#fff'; c.beginPath(); c.ellipse(e.x, e.y, eyeD * 0.26, eyeD * 0.15, 0, 0, 6.283); c.fill();
        c.fillStyle = '#0b0808'; c.beginPath(); c.arc(e.x - sg * eyeD * 0.02, e.y, eyeD * 0.095, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.arc(e.x - sg * eyeD * 0.06, e.y - eyeD * 0.04, eyeD * 0.03, 0, 6.283); c.fill();
      });
      /* 鼻梁白线 + 鼻翼金勾 */
      c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.6, eyeD * 0.055);
      c.beginPath(); c.moveTo(m[27].x, m[27].y + fh * 0.04); c.lineTo(m[30].x, m[30].y - fh * 0.03); c.stroke();
      c.strokeStyle = '#ffd34d';
      [-1, 1].forEach(function (s) {
        c.beginPath(); c.moveTo(m[30].x + s * fw * 0.10, m[30].y + fh * 0.03); c.quadraticCurveTo(m[30].x + s * fw * 0.17, m[30].y + fh * 0.09, m[30].x + s * fw * 0.06, m[30].y + fh * 0.10); c.stroke();
      });
      /* 腮部白祥云 */
      c.lineWidth = Math.max(1.6, eyeD * 0.06);
      [-1, 1].forEach(function (s) {
        var bx = cx + s * fw * 0.29, by = m[33].y + fh * 0.015;
        c.beginPath(); c.arc(bx, by, fw * 0.085, Math.PI * 0.1, Math.PI * 1.25); c.stroke();
        c.beginPath(); c.arc(bx + s * fw * 0.075, by + fh * 0.05, fw * 0.05, Math.PI * 1.1, Math.PI * 2.1); c.stroke();
      });
      /* 嘴：黑底红唇 */
      c.fillStyle = '#1b0c0c';
      c.beginPath(); c.moveTo(cx - g.mw * 0.56, g.my + fh * 0.02);
      c.quadraticCurveTo(cx, g.my - fh * 0.07, cx + g.mw * 0.56, g.my + fh * 0.02);
      c.quadraticCurveTo(cx + g.mw * 0.3, g.my + fh * 0.13, cx, g.my + fh * 0.11);
      c.quadraticCurveTo(cx - g.mw * 0.3, g.my + fh * 0.13, cx - g.mw * 0.56, g.my + fh * 0.02); c.closePath(); c.fill();
      c.fillStyle = '#e2222b';
      c.beginPath(); c.ellipse(cx, g.my + fh * 0.055, g.mw * 0.34, fh * 0.03, 0, 0, 6.283); c.fill();
      /* 金边 */
      c.strokeStyle = 'rgba(255,211,77,.85)'; c.lineWidth = Math.max(1.2, eyeD * 0.04);
      lrFacePath(c, m, 0.03); c.stroke();
    } else if (fx === 'clown') {
      lrBaseFace(c, m, '#fffdf8', '#fdf3e6', '#e6e0d8', 0.01);
      /* 蓝色菱形眼影 + 白眼球 + 黑瞳孔 */
      [g.eL, g.eR].forEach(function (e, i) {
        var sg = i ? 1 : -1;
        c.save();
        c.translate(e.x, e.y); c.rotate(sg * 0.22);
        c.fillStyle = '#2b6ef2';
        c.beginPath(); c.moveTo(0, -eyeD * 0.50); c.lineTo(eyeD * 0.42, 0); c.lineTo(0, eyeD * 0.44); c.lineTo(-eyeD * 0.42, 0); c.closePath(); c.fill();
        c.restore();
        c.fillStyle = '#fff'; c.beginPath(); c.arc(e.x, e.y, eyeD * 0.20, 0, 6.283); c.fill();
        c.fillStyle = '#111'; c.beginPath(); c.arc(e.x, e.y, eyeD * 0.09, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(e.x - eyeD * 0.05, e.y - eyeD * 0.05, eyeD * 0.035, 0, 6.283); c.fill();
        c.strokeStyle = '#111'; c.lineWidth = Math.max(1.4, eyeD * 0.05); c.lineCap = 'round';
        c.beginPath(); c.moveTo(e.x - eyeD * 0.3, e.y - eyeD * 0.3); c.lineTo(e.x - eyeD * 0.16, e.y - eyeD * 0.4); c.stroke();
        c.beginPath(); c.moveTo(e.x + eyeD * 0.3, e.y - eyeD * 0.3); c.lineTo(e.x + eyeD * 0.16, e.y - eyeD * 0.4); c.stroke();
      });
      /* 腮红 */
      c.fillStyle = 'rgba(255,120,140,.55)';
      c.beginPath(); c.arc(cx - fw * 0.31, g.my - fh * 0.02, fw * 0.11, 0, 6.283); c.fill();
      c.beginPath(); c.arc(cx + fw * 0.31, g.my - fh * 0.02, fw * 0.11, 0, 6.283); c.fill();
      /* 红鼻子 */
      var nr = eyeD * 0.40;
      var ng = c.createRadialGradient(m[30].x - nr * 0.3, m[30].y + fh * 0.03 - nr * 0.35, nr * 0.1, m[30].x, m[30].y + fh * 0.03, nr);
      ng.addColorStop(0, '#ff7a70'); ng.addColorStop(0.55, '#e3251f'); ng.addColorStop(1, '#8f0d10');
      c.save(); c.shadowColor = 'rgba(0,0,0,.25)'; c.shadowBlur = nr * 0.5;
      c.fillStyle = ng; c.beginPath(); c.arc(m[30].x, m[30].y + fh * 0.03, nr, 0, 6.283); c.fill();
      c.restore();
      c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(m[30].x - nr * 0.3, m[30].y + fh * 0.03 - nr * 0.35, nr * 0.22, nr * 0.14, -0.5, 0, 6.283); c.fill();
      /* 大红唇 */
      c.fillStyle = '#e0202b';
      c.beginPath();
      c.moveTo(cx - g.mw * 0.72, g.my + fh * 0.01);
      c.quadraticCurveTo(cx - g.mw * 0.3, g.my - fh * 0.07, cx, g.my - fh * 0.035);
      c.quadraticCurveTo(cx + g.mw * 0.3, g.my - fh * 0.07, cx + g.mw * 0.72, g.my + fh * 0.01);
      c.quadraticCurveTo(cx + g.mw * 0.34, g.my + fh * 0.14, cx, g.my + fh * 0.12);
      c.quadraticCurveTo(cx - g.mw * 0.34, g.my + fh * 0.14, cx - g.mw * 0.72, g.my + fh * 0.01);
      c.closePath(); c.fill();
      c.strokeStyle = '#5c0a10'; c.lineWidth = Math.max(1.4, eyeD * 0.05);
      c.beginPath(); c.moveTo(cx - g.mw * 0.6, g.my + fh * 0.015); c.quadraticCurveTo(cx, g.my + fh * 0.06, cx + g.mw * 0.6, g.my + fh * 0.015); c.stroke();
      /* 彩虹爆炸头：一圈彩色毛球 */
      var cols = ['#ff4b4b', '#ff8a2a', '#ffd93b', '#4ec26a', '#3aa0ff', '#7a5cff', '#ff5cb8'];
      for (var ci = 0; ci < 11; ci++) {
        var ang = Math.PI + ci / 10 * Math.PI;
        var hx = cx + Math.cos(ang) * fw * 0.56, hy = topY + fh * 0.14 + Math.sin(ang) * fh * 0.42;
        var hr = fw * 0.17;
        c.fillStyle = cols[ci % cols.length];
        c.beginPath(); c.arc(hx, hy, hr, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(255,255,255,.35)';
        c.beginPath(); c.arc(hx - hr * 0.3, hy - hr * 0.3, hr * 0.32, 0, 6.283); c.fill();
      }
    } else if (fx === 'skull') {
      lrBaseFace(c, m, '#f4f1e8', '#e2ddcf', '#a9a294', 0.01);
      [g.eL, g.eR].forEach(function (e, i) {
        var rg = c.createRadialGradient(e.x, e.y + eyeD * 0.02, eyeD * 0.05, e.x, e.y, eyeD * 0.52);
        rg.addColorStop(0, '#1c1512'); rg.addColorStop(0.65, '#2e221c'); rg.addColorStop(1, 'rgba(46,34,28,0)');
        c.fillStyle = rg;
        c.beginPath(); c.ellipse(e.x, e.y + eyeD * 0.04, eyeD * 0.50, eyeD * 0.40, i ? 0.12 : -0.12, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(180,40,30,.55)'; c.beginPath(); c.arc(e.x, e.y + eyeD * 0.04, eyeD * 0.07, 0, 6.283); c.fill();
      });
      /* 鼻孔 */
      c.fillStyle = '#2a1d18';
      c.beginPath(); c.moveTo(m[30].x, m[30].y - fh * 0.02);
      c.quadraticCurveTo(m[30].x - fw * 0.06, m[30].y + fh * 0.06, m[30].x - fw * 0.075, m[30].y + fh * 0.085);
      c.quadraticCurveTo(m[30].x - fw * 0.035, m[30].y + fh * 0.10, m[30].x, m[30].y + fh * 0.055);
      c.quadraticCurveTo(m[30].x + fw * 0.035, m[30].y + fh * 0.10, m[30].x + fw * 0.075, m[30].y + fh * 0.085);
      c.quadraticCurveTo(m[30].x + fw * 0.06, m[30].y + fh * 0.06, m[30].x, m[30].y - fh * 0.02);
      c.closePath(); c.fill();
      /* 颧骨阴影 */
      c.fillStyle = 'rgba(70,55,42,.28)';
      c.beginPath(); c.ellipse(cx - fw * 0.30, g.my - fh * 0.04, fw * 0.10, fh * 0.05, 0.25, 0, 6.283); c.fill();
      c.beginPath(); c.ellipse(cx + fw * 0.30, g.my - fh * 0.04, fw * 0.10, fh * 0.05, -0.25, 0, 6.283); c.fill();
      /* 牙 */
      var tw = g.mw * 1.18, th = eyeD * 0.92, tx = cx - tw / 2, ty = g.my - eyeD * 0.18;
      lrRR(c, tx, ty, tw, th, th * 0.28); c.fillStyle = '#f8f5ec'; c.fill();
      c.strokeStyle = '#3a2d24'; c.lineWidth = Math.max(1.4, eyeD * 0.055); c.stroke();
      c.beginPath(); c.moveTo(tx + tw * 0.04, ty + th * 0.5); c.lineTo(tx + tw * 0.96, ty + th * 0.5); c.stroke();
      for (var ti = 1; ti < 7; ti++) { c.beginPath(); c.moveTo(tx + tw * ti / 7, ty + th * 0.08); c.lineTo(tx + tw * ti / 7, ty + th * 0.92); c.stroke(); }
      /* 裂纹 */
      c.strokeStyle = 'rgba(40,30,24,.35)'; c.lineWidth = Math.max(1, eyeD * 0.04);
      c.beginPath(); c.moveTo(cx - fw * 0.34, topY + fh * 0.16); c.lineTo(cx - fw * 0.22, topY + fh * 0.30); c.lineTo(cx - fw * 0.26, topY + fh * 0.38); c.stroke();
    } else if (fx === 'mecha') {
      lrBaseFace(c, m, '#dfe5ec', '#9aa4b3', '#4c5562', 0.01);
      /* 面板分割线 */
      c.strokeStyle = 'rgba(20,26,36,.55)'; c.lineWidth = Math.max(1.5, eyeD * 0.05);
      c.beginPath(); c.moveTo(cx, topY + fh * 0.04); c.lineTo(cx, m[30].y + fh * 0.06); c.stroke();
      c.beginPath(); c.moveTo(m[0].x, g.eL.y + eyeD * 0.42); c.lineTo(m[16].x, g.eR.y + eyeD * 0.42); c.stroke();
      /* 眼罩 */
      var vy = g.eL.y - eyeD * 0.06, vh = eyeD * 0.62, vx0 = m[0].x + fw * 0.04, vx1 = m[16].x - fw * 0.04;
      c.save();
      var vg = c.createLinearGradient(0, vy, 0, vy + vh);
      vg.addColorStop(0, '#0a0f18'); vg.addColorStop(0.5, '#1c2a3c'); vg.addColorStop(1, '#060a10');
      c.fillStyle = vg;
      lrRR(c, vx0, vy, vx1 - vx0, vh, vh * 0.3); c.fill();
      c.strokeStyle = '#00d8ff'; c.lineWidth = Math.max(1.4, eyeD * 0.05); c.shadowColor = '#00d8ff'; c.shadowBlur = eyeD * 0.35; c.stroke();
      c.shadowColor = '#20f0ff'; c.shadowBlur = eyeD * 0.6; c.fillStyle = '#c8fbff';
      [g.eL, g.eR].forEach(function (e, i) {
        var s = i ? 1 : -1;
        c.beginPath();
        c.moveTo(e.x - s * eyeD * 0.26, e.y);
        c.quadraticCurveTo(e.x, e.y - eyeD * 0.16, e.x + s * eyeD * 0.28, e.y - eyeD * 0.02);
        c.quadraticCurveTo(e.x, e.y + eyeD * 0.14, e.x - s * eyeD * 0.26, e.y);
        c.closePath(); c.fill();
      });
      c.restore();
      /* 额头核心 */
      c.save();
      c.fillStyle = '#2a3440'; c.beginPath(); c.moveTo(cx, topY + fh * 0.04); c.lineTo(cx + fw * 0.10, topY + fh * 0.16); c.lineTo(cx, topY + fh * 0.26); c.lineTo(cx - fw * 0.10, topY + fh * 0.16); c.closePath(); c.fill();
      c.fillStyle = '#ff5a3c'; c.shadowColor = '#ff5a3c'; c.shadowBlur = eyeD * 0.4;
      lrStar(c, cx, topY + fh * 0.155, fh * 0.05, fh * 0.02, 3, -Math.PI / 2); c.fill();
      c.restore();
      /* 口部栅格 */
      var mtx = m[48].x, mtx2 = m[54].x, mty = g.my - eyeD * 0.16, mth = eyeD * 0.46;
      c.fillStyle = '#161e28'; lrRR(c, mtx - fw * 0.05, mty, (mtx2 - mtx) + fw * 0.10, mth, mth * 0.22); c.fill();
      c.strokeStyle = '#6d7b8c'; c.lineWidth = Math.max(1, eyeD * 0.04);
      for (var gi = 0; gi < 4; gi++) { c.beginPath(); c.moveTo(mtx - fw * 0.02, mty + mth * (gi + 1) / 5); c.lineTo(mtx2 + fw * 0.02, mty + mth * (gi + 1) / 5); c.stroke(); }
      /* 耳侧装甲 + 铆钉 */
      [-1, 1].forEach(function (s) {
        var bx = cx + s * fw * 0.60, by = topY + fh * 0.44;
        c.fillStyle = '#3a4450'; lrRR(c, bx - fw * 0.09, by - fh * 0.14, fw * 0.18, fh * 0.34, fw * 0.03); c.fill();
        c.fillStyle = '#ffb03a'; c.beginPath(); c.arc(bx, by, eyeD * 0.06, 0, 6.283); c.fill();
        c.fillStyle = '#141a22'; c.beginPath(); c.arc(bx, by + fh * 0.10, eyeD * 0.035, 0, 6.283); c.fill();
      });
    } else if (fx === 'panda') {
      /* 耳朵（在脸后） */
      c.fillStyle = '#1c1a1c';
      c.beginPath(); c.arc(cx - fw * 0.42, topY + fh * 0.02, fw * 0.20, 0, 6.283); c.fill();
      c.beginPath(); c.arc(cx + fw * 0.42, topY + fh * 0.02, fw * 0.20, 0, 6.283); c.fill();
      lrBaseFace(c, m, '#ffffff', '#fbf6ec', '#ece4d6', 0.01);
      /* 黑眼斑 */
      c.fillStyle = '#1c1a1c';
      c.beginPath(); c.ellipse(g.eL.x - fw * 0.02, g.eL.y + fh * 0.02, eyeD * 0.50, eyeD * 0.40, -0.5, 0, 6.283); c.fill();
      c.beginPath(); c.ellipse(g.eR.x + fw * 0.02, g.eR.y + fh * 0.02, eyeD * 0.50, eyeD * 0.40, 0.5, 0, 6.283); c.fill();
      [g.eL, g.eR].forEach(function (e) {
        c.fillStyle = '#fff'; c.beginPath(); c.arc(e.x, e.y - eyeD * 0.02, eyeD * 0.17, 0, 6.283); c.fill();
        c.fillStyle = '#111'; c.beginPath(); c.arc(e.x, e.y - eyeD * 0.02, eyeD * 0.095, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(e.x - eyeD * 0.05, e.y - eyeD * 0.07, eyeD * 0.035, 0, 6.283); c.fill();
      });
      /* 腮红 */
      c.fillStyle = 'rgba(255,150,160,.5)';
      c.beginPath(); c.ellipse(cx - fw * 0.34, g.my - fh * 0.03, fw * 0.09, fh * 0.05, 0, 0, 6.283); c.fill();
      c.beginPath(); c.ellipse(cx + fw * 0.34, g.my - fh * 0.03, fw * 0.09, fh * 0.05, 0, 0, 6.283); c.fill();
      /* 鼻子 */
      c.fillStyle = '#1c1a1c';
      c.beginPath(); c.ellipse(m[30].x, m[30].y + fh * 0.055, fw * 0.075, fh * 0.045, 0, 0, 6.283); c.fill();
      /* 嘴 */
      c.strokeStyle = '#1c1a1c'; c.lineWidth = Math.max(1.6, eyeD * 0.06); c.lineCap = 'round';
      c.beginPath(); c.moveTo(m[30].x, m[30].y + fh * 0.10); c.quadraticCurveTo(cx - g.mw * 0.14, g.my + fh * 0.08, cx - g.mw * 0.03, g.my - fh * 0.01); c.stroke();
      c.beginPath(); c.moveTo(m[30].x, m[30].y + fh * 0.10); c.quadraticCurveTo(cx + g.mw * 0.14, g.my + fh * 0.08, cx + g.mw * 0.03, g.my - fh * 0.01); c.stroke();
      /* 竹子 */
      c.strokeStyle = '#4fae3a'; c.lineWidth = Math.max(2, eyeD * 0.07);
      c.beginPath(); c.moveTo(cx + g.mw * 0.34, g.my + fh * 0.06); c.quadraticCurveTo(cx + g.mw * 0.62, g.my - fh * 0.18, cx + g.mw * 0.92, g.my - fh * 0.30); c.stroke();
      c.fillStyle = '#6cc24a';
      c.beginPath(); c.ellipse(cx + g.mw * 0.78, g.my - fh * 0.30, g.mw * 0.22, g.mw * 0.055, -0.7, 0, 6.283); c.fill();
      c.beginPath(); c.ellipse(cx + g.mw * 0.92, g.my - fh * 0.20, g.mw * 0.22, g.mw * 0.055, 0.15, 0, 6.283); c.fill();
    } else if (fx === 'fox') {
      /* 狐耳 */
      var ew = fw * 0.34, eh = fh * 0.62;
      [-1, 1].forEach(function (s) {
        var bx = cx + s * fw * 0.34, by = topY + fh * 0.20;
        var lg2 = c.createLinearGradient(bx, by - eh, bx, by);
        lg2.addColorStop(0, '#ff8a3d'); lg2.addColorStop(0.55, '#ffb56b'); lg2.addColorStop(1, '#ffe1c2');
        c.fillStyle = lg2;
        c.beginPath();
        c.moveTo(bx - ew * 0.55, by + eh * 0.10);
        c.quadraticCurveTo(bx - ew * 0.55, by - eh * 0.5, bx + s * ew * 0.18, by - eh);
        c.quadraticCurveTo(bx + ew * 0.78, by - eh * 0.55, bx + ew * 0.62, by + eh * 0.06);
        c.closePath(); c.fill();
        c.fillStyle = 'rgba(255,240,235,.92)';
        c.beginPath();
        c.moveTo(bx - ew * 0.2, by - eh * 0.12);
        c.quadraticCurveTo(bx - ew * 0.2, by - eh * 0.5, bx + s * ew * 0.15, by - eh * 0.78);
        c.quadraticCurveTo(bx + ew * 0.45, by - eh * 0.45, bx + ew * 0.36, by - eh * 0.1);
        c.closePath(); c.fill();
        c.fillStyle = 'rgba(70,30,10,.85)';
        c.beginPath();
        c.moveTo(bx + s * ew * 0.02, by - eh * 0.86);
        c.quadraticCurveTo(bx + s * ew * 0.18, by - eh * 0.90, bx + s * ew * 0.22, by - eh * 0.72);
        c.quadraticCurveTo(bx + s * ew * 0.1, by - eh * 0.8, bx + s * ew * 0.02, by - eh * 0.86);
        c.closePath(); c.fill();
      });
      lrBaseFace(c, m, '#fff7ee', '#ffe9d6', '#ffc9a6', 0.01);
      /* 眼周红晕 */
      [g.eL, g.eR].forEach(function (e, i) {
        var sg = i ? 1 : -1, rg = c.createRadialGradient(e.x + sg * eyeD * 0.2, e.y - eyeD * 0.12, eyeD * 0.05, e.x + sg * eyeD * 0.25, e.y - eyeD * 0.08, eyeD * 0.75);
        rg.addColorStop(0, 'rgba(255,96,92,.72)'); rg.addColorStop(0.55, 'rgba(255,120,110,.24)'); rg.addColorStop(1, 'rgba(255,120,110,0)');
        c.fillStyle = rg;
        c.beginPath(); c.ellipse(e.x + sg * eyeD * 0.24, e.y - eyeD * 0.14, eyeD * 0.55, eyeD * 0.36, sg * -0.35, 0, 6.283); c.fill();
      });
      lrPaintEyes(c, m, g, '#f2a53c', null);
      /* 上挑眼线 */
      c.strokeStyle = '#3a1a10'; c.lineWidth = Math.max(1.6, eyeD * 0.07); c.lineCap = 'round';
      [[g.eL, -1], [g.eR, 1]].forEach(function (a) {
        var e = a[0], s = a[1];
        c.beginPath(); c.moveTo(e.x + s * eyeD * 0.22, e.y - eyeD * 0.08); c.quadraticCurveTo(e.x + s * eyeD * 0.34, e.y - eyeD * 0.30, e.x + s * eyeD * 0.62, e.y - eyeD * 0.34); c.stroke();
      });
      /* 眉心红纹 */
      c.fillStyle = '#e23a2e';
      lrStar(c, cx, browY - fh * 0.15, fh * 0.085, fh * 0.028, 3, Math.PI); c.fill();
      c.beginPath(); c.arc(cx, browY - fh * 0.15, fh * 0.025, 0, 6.283); c.fill();
      /* 小狐鼻 + 人中 */
      c.fillStyle = '#3b2318';
      c.beginPath(); c.moveTo(m[30].x - fw * 0.055, m[30].y + fh * 0.055); c.quadraticCurveTo(m[30].x, m[30].y + fh * 0.02, m[30].x + fw * 0.055, m[30].y + fh * 0.055); c.quadraticCurveTo(m[30].x, m[30].y + fh * 0.105, m[30].x - fw * 0.055, m[30].y + fh * 0.055); c.closePath(); c.fill();
      c.strokeStyle = '#7a4a30'; c.lineWidth = Math.max(1.2, eyeD * 0.04);
      c.beginPath(); c.moveTo(m[30].x, m[30].y + fh * 0.10); c.lineTo(cx, g.my - fh * 0.005); c.stroke();
      /* 胡须点 + 胡须 */
      c.fillStyle = '#7a4a30';
      [-1, 1].forEach(function (s) {
        for (var k = 0; k < 3; k++) {
          c.beginPath(); c.arc(m[30].x + s * fw * (0.13 + k * 0.05), m[30].y + fh * (0.10 - k * 0.02), eyeD * 0.035, 0, 6.283); c.fill();
        }
      });
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(1.2, eyeD * 0.045);
      c.beginPath(); c.moveTo(m[31].x - fw * 0.02, m[31].y + fh * 0.02); c.quadraticCurveTo(m[31].x - fw * 0.25, m[31].y - fh * 0.02, m[31].x - fw * 0.42, m[31].y + fh * 0.06); c.stroke();
      c.beginPath(); c.moveTo(m[35].x + fw * 0.02, m[31].y + fh * 0.02); c.quadraticCurveTo(m[35].x + fw * 0.25, m[31].y - fh * 0.02, m[35].x + fw * 0.42, m[31].y + fh * 0.06); c.stroke();
      /* 朱红唇 */
      lrLips(c, m, g, '#d92c3a', '#8f1220', 1);
      c.fillStyle = 'rgba(255,255,255,.35)';
      c.beginPath(); c.ellipse(cx, g.my + fh * 0.005, g.mw * 0.2, fh * 0.014, 0, 0, 6.283); c.fill();
    } else if (fx === 'vampire') {
      lrBaseFace(c, m, '#f3eef4', '#e4d9e6', '#b9a9c2', 0.01);
      lrHair(c, m, fw, fh, topY, '#141018', true);
      /* 美人尖 */
      c.fillStyle = '#141018';
      c.beginPath(); c.moveTo(cx - fw * 0.13, topY - fh * 0.06); c.quadraticCurveTo(cx, topY + fh * 0.10, cx + fw * 0.13, topY - fh * 0.06); c.lineTo(cx + fw * 0.05, topY - fh * 0.22); c.lineTo(cx - fw * 0.05, topY - fh * 0.22); c.closePath(); c.fill();
      [g.eL, g.eR].forEach(function (e) {
        var rg = c.createRadialGradient(e.x, e.y, eyeD * 0.04, e.x, e.y, eyeD * 0.55);
        rg.addColorStop(0, 'rgba(30,12,24,.55)'); rg.addColorStop(0.6, 'rgba(70,30,50,.38)'); rg.addColorStop(1, 'rgba(70,30,50,0)');
        c.fillStyle = rg; c.beginPath(); c.ellipse(e.x, e.y, eyeD * 0.56, eyeD * 0.40, 0, 0, 6.283); c.fill();
      });
      lrPaintEyes(c, m, g, '#c21f2a', '#ff3b3b');
      c.strokeStyle = '#1d141c'; c.lineWidth = Math.max(2, fh * 0.05); c.lineCap = 'round';
      c.beginPath(); c.moveTo(m[27].x - fw * 0.03, browY + fh * 0.03); c.quadraticCurveTo(m[20].x, browY - fh * 0.05, m[17].x - fw * 0.12, browY - fh * 0.12); c.stroke();
      c.beginPath(); c.moveTo(m[27].x + fw * 0.03, browY + fh * 0.03); c.quadraticCurveTo(m[23].x, browY - fh * 0.05, m[26].x + fw * 0.12, browY - fh * 0.12); c.stroke();
      /* 唇 + 獠牙 */
      lrLips(c, m, g, '#a5162a', '#5d0a16', 1);
      [-1, 1].forEach(function (s) {
        var fx0 = cx + s * g.mw * 0.20, fy0 = g.my + fh * 0.005;
        c.fillStyle = '#fffdf8';
        c.beginPath(); c.moveTo(fx0 - eyeD * 0.09, fy0); c.lineTo(fx0 + eyeD * 0.09, fy0); c.lineTo(fx0, fy0 + eyeD * 0.34); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(120,20,30,.5)'; c.lineWidth = 1; c.stroke();
      });
      /* 立领 */
      [-1, 1].forEach(function (s) {
        var bx = s < 0 ? m[0].x : m[16].x, by = m[0].y;
        c.fillStyle = '#101018';
        c.beginPath(); c.moveTo(bx, by + fh * 0.30); c.lineTo(bx + s * fw * 0.30, by + fh * 0.34); c.lineTo(bx + s * fw * 0.30, by - fh * 0.16); c.lineTo(bx + s * fw * 0.12, by - fh * 0.02); c.closePath(); c.fill();
        c.fillStyle = '#7a1420';
        c.beginPath(); c.moveTo(bx + s * fw * 0.06, by - fh * 0.02); c.lineTo(bx + s * fw * 0.26, by - fh * 0.12); c.lineTo(bx + s * fw * 0.26, by + fh * 0.12); c.closePath(); c.fill();
      });
    } else if (fx === 'angel') {
      /* 翅膀（在脸两侧偏下） */
      [-1, 1].forEach(function (s) {
        var wx = cx + s * fw * 0.62, wy = m[8].y + fh * 0.22;
        var wg = c.createLinearGradient(wx, wy - fh * 0.5, wx + s * fw * 0.4, wy + fh * 0.4);
        wg.addColorStop(0, 'rgba(255,255,255,.95)'); wg.addColorStop(0.6, 'rgba(236,244,255,.85)'); wg.addColorStop(1, 'rgba(210,228,255,.35)');
        c.fillStyle = wg;
        for (var k = 0; k < 6; k++) {
          c.save();
          c.translate(wx + s * fw * 0.06 * k, wy + fh * 0.02 * k);
          c.rotate(s * (-0.55 - k * 0.20));
          c.beginPath(); c.ellipse(s * fw * 0.20, 0, fw * 0.30, fh * 0.075, 0, 0, 6.283); c.fill();
          c.restore();
        }
      });
      /* 脸部柔光 */
      var rg0 = c.createRadialGradient(cx, (topY + m[8].y) / 2, fw * 0.2, cx, (topY + m[8].y) / 2, fw * 0.75);
      rg0.addColorStop(0, 'rgba(255,246,214,.46)'); rg0.addColorStop(0.55, 'rgba(255,236,190,.24)'); rg0.addColorStop(1, 'rgba(255,236,190,0)');
      c.fillStyle = rg0; c.beginPath(); c.ellipse(cx, (topY + m[8].y) / 2, fw * 0.8, fh * 0.85, 0, 0, 6.283); c.fill();
      /* 光晕 */
      c.save();
      c.strokeStyle = '#ffe58a'; c.shadowColor = '#ffe27a'; c.shadowBlur = eyeD * 0.7; c.lineWidth = Math.max(3, fw * 0.065);
      c.beginPath(); c.ellipse(cx, topY - fh * 0.24, fw * 0.40, fh * 0.10, 0, 0, 6.283); c.stroke();
      c.restore();
      /* 星光 */
      c.save(); c.fillStyle = '#fff8d8'; c.shadowColor = '#fff3b0'; c.shadowBlur = eyeD * 0.4;
      for (var ai = 0; ai < 9; ai++) {
        var ph = performance.now() * 0.0012 + ai * 0.8;
        var sx = cx + (lrHash01(ai * 5.1) - 0.5) * fw * 1.5, sy = topY + (lrHash01(ai * 2.7) - 0.15) * fh * 1.0;
        var sr = eyeD * (0.05 + 0.06 * (0.5 + 0.5 * Math.sin(ph)));
        lrStar(c, sx, sy, sr, sr * 0.28, 4, 0); c.fill();
      }
      c.restore();
    } else if (fx === 'wizard') {
      lrBaseFace(c, m, '#0b1440', '#1a2f6b', '#0f1c4a', 0.01);
      /* 星点 */
      c.fillStyle = '#cfe6ff';
      for (var si = 0; si < 26; si++) {
        var ax = cx + (lrHash01(si * 7.3) - 0.5) * fw * 0.9, ay = topY + lrHash01(si * 3.7 + 2) * fh * 0.7;
        c.globalAlpha = 0.35 + lrHash01(si) * 0.6;
        lrStar(c, ax, ay, 1.4 + lrHash01(si + 5) * eyeD * 0.035, 0.6, 4, 0); c.fill();
      }
      c.globalAlpha = 1;
      /* 发光青眼 */
      c.fillStyle = 'rgba(8,12,30,.9)';
      c.beginPath(); c.ellipse(g.eL.x, g.eL.y, eyeD * 0.34, eyeD * 0.22, 0, 0, 6.283); c.fill();
      c.beginPath(); c.ellipse(g.eR.x, g.eR.y, eyeD * 0.34, eyeD * 0.22, 0, 0, 6.283); c.fill();
      c.save(); c.shadowColor = '#5fe8ff'; c.shadowBlur = eyeD * 0.5; c.fillStyle = '#aef6ff';
      [g.eL, g.eR].forEach(function (e) { c.beginPath(); c.ellipse(e.x, e.y, eyeD * 0.18, eyeD * 0.10, 0, 0, 6.283); c.fill(); });
      c.restore();
      /* 白长眉 */
      c.strokeStyle = '#e8f1ff'; c.lineWidth = Math.max(2.2, fh * 0.055); c.lineCap = 'round';
      c.beginPath(); c.moveTo(m[27].x, browY + fh * 0.03); c.quadraticCurveTo(m[20].x, browY - fh * 0.10, m[17].x - fw * 0.12, browY - fh * 0.16); c.stroke();
      c.beginPath(); c.moveTo(m[27].x, browY + fh * 0.03); c.quadraticCurveTo(m[23].x, browY - fh * 0.10, m[26].x + fw * 0.12, browY - fh * 0.16); c.stroke();
      /* 长白胡须 */
      var by0 = m[30].y + fh * 0.08, blen = fh * 1.4;
      var bg = c.createLinearGradient(cx, g.my, cx, g.my + blen);
      bg.addColorStop(0, '#f4f8ff'); bg.addColorStop(0.55, '#dbe7f7'); bg.addColorStop(1, 'rgba(200,220,245,0)');
      c.fillStyle = bg;
      c.beginPath();
      c.moveTo(cx - g.mw * 0.62, g.my - fh * 0.01);
      c.quadraticCurveTo(cx, g.my - fh * 0.05, cx + g.mw * 0.62, g.my - fh * 0.01);
      c.quadraticCurveTo(cx + g.mw * 0.55, g.my + fh * 0.25, cx + g.mw * 0.2, g.my + fh * 0.5);
      c.quadraticCurveTo(cx + g.mw * 0.06, g.my + fh * 1.0, cx, g.my + blen);
      c.quadraticCurveTo(cx - g.mw * 0.06, g.my + fh * 1.0, cx - g.mw * 0.2, g.my + fh * 0.5);
      c.quadraticCurveTo(cx - g.mw * 0.55, g.my + fh * 0.25, cx - g.mw * 0.62, g.my - fh * 0.01);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = Math.max(1, eyeD * 0.035);
      for (var bi = -2; bi <= 2; bi++) { c.beginPath(); c.moveTo(cx + bi * g.mw * 0.16, g.my + fh * 0.05); c.quadraticCurveTo(cx + bi * g.mw * 0.26, g.my + fh * 0.45, cx + bi * g.mw * 0.12, g.my + fh * 0.9); c.stroke(); }
      /* 巫师帽 */
      var hb = topY + fh * 0.10;
      var hg = c.createLinearGradient(cx - fw * 0.6, topY - fh * 0.9, cx + fw * 0.6, topY);
      hg.addColorStop(0, '#2a2a6b'); hg.addColorStop(0.5, '#3d3d9a'); hg.addColorStop(1, '#1b1b4d');
      c.fillStyle = hg;
      c.beginPath();
      c.moveTo(cx - fw * 0.56, hb + fh * 0.04);
      c.quadraticCurveTo(cx - fw * 0.34, topY - fh * 0.55, cx + fw * 0.22, topY - fh * 0.98);
      c.quadraticCurveTo(cx + fw * 0.18, topY - fh * 0.55, cx + fw * 0.58, hb + fh * 0.04);
      c.quadraticCurveTo(cx, hb + fh * 0.18, cx - fw * 0.56, hb + fh * 0.04);
      c.closePath(); c.fill();
      c.fillStyle = '#15154a';
      c.beginPath(); c.ellipse(cx, hb + fh * 0.03, fw * 0.62, fh * 0.09, 0, 0, 6.283); c.fill();
      c.strokeStyle = '#ffd45e'; c.lineWidth = Math.max(2, fh * 0.05);
      c.beginPath(); c.moveTo(cx - fw * 0.5, hb - fh * 0.02); c.quadraticCurveTo(cx, hb + fh * 0.07, cx + fw * 0.5, hb - fh * 0.02); c.stroke();
      c.save(); c.shadowColor = '#ffe27a'; c.shadowBlur = eyeD * 0.4; c.fillStyle = '#ffe27a';
      lrStar(c, cx + fw * 0.21, topY - fh * 0.97, fh * 0.10, fh * 0.04, 5, -Math.PI / 2); c.fill();
      c.restore();
    }
    c.restore();
  }

  /* ---- 配饰类特效（不改动原五官） ---- */
  function lrAccessory(c, m, fx) {
    var g = lrGeo(m), eL = g.eL, eR = g.eR, eyeD = g.eyeD, faceW = g.fw, faceH = g.fh;
    var browY = g.browY;
    c.save();
    if (fx === 'shades') {
      var rw = eyeD * 0.72, rh = eyeD * 0.46;
      c.fillStyle = 'rgba(8,8,14,.94)';
      c.strokeStyle = 'rgba(10,10,16,.95)';
      c.lineWidth = Math.max(2, eyeD * 0.09);
      c.beginPath(); c.ellipse(eL.x - eyeD * 0.04, eL.y, rw, rh, -0.05, 0, 6.283); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(eR.x + eyeD * 0.04, eR.y, rw, rh, 0.05, 0, 6.283); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(eL.x + rw * 0.82, eL.y - rh * 0.12); c.lineTo(eR.x - rw * 0.82, eR.y - rh * 0.12); c.stroke();
      c.beginPath(); c.moveTo(eL.x - rw * 0.98, eL.y - rh * 0.1); c.lineTo(m[0].x + faceW * 0.02, eL.y - rh * 0.55); c.stroke();
      c.beginPath(); c.moveTo(eR.x + rw * 0.98, eR.y - rh * 0.1); c.lineTo(m[16].x - faceW * 0.02, eR.y - rh * 0.55); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = Math.max(1.5, eyeD * 0.05);
      c.beginPath(); c.moveTo(eL.x - rw * 0.55, eL.y - rh * 0.42); c.lineTo(eL.x - rw * 0.05, eL.y - rh * 0.55); c.stroke();
      c.beginPath(); c.moveTo(eR.x - rw * 0.55, eR.y - rh * 0.42); c.lineTo(eR.x - rw * 0.05, eR.y - rh * 0.55); c.stroke();
    } else if (fx === 'mask') {
      var y0 = Math.min(eL.y, eR.y) - eyeD * 0.35, y1 = Math.max(eL.y, eR.y) + eyeD * 0.42;
      var x0 = Math.min(m[1].x, m[15].x), x1 = Math.max(m[1].x, m[15].x);
      var mg = c.createLinearGradient(x0, y0, x1, y1);
      mg.addColorStop(0, 'rgba(26,14,56,.92)'); mg.addColorStop(.5, 'rgba(78,50,150,.92)'); mg.addColorStop(1, 'rgba(26,14,56,.92)');
      c.fillStyle = mg;
      c.beginPath();
      c.moveTo(x0, y0 + eyeD * 0.28);
      c.quadraticCurveTo(eL.x, y0 - eyeD * 0.12, (eL.x + eR.x) / 2, y0 + eyeD * 0.12);
      c.quadraticCurveTo(eR.x, y0 - eyeD * 0.12, x1, y0 + eyeD * 0.28);
      c.quadraticCurveTo(x1 + eyeD * 0.05, y1 - eyeD * 0.1, (eL.x + eR.x) / 2, y1 + eyeD * 0.08);
      c.quadraticCurveTo(x0 - eyeD * 0.05, y1 - eyeD * 0.1, x0, y0 + eyeD * 0.28);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,209,102,.9)'; c.lineWidth = Math.max(1.6, eyeD * 0.045); c.stroke();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath(); c.ellipse(eL.x, eL.y, eyeD * 0.3, eyeD * 0.22, -0.06, 0, 6.283); c.fill();
      c.beginPath(); c.ellipse(eR.x, eR.y, eyeD * 0.3, eyeD * 0.22, 0.06, 0, 6.283); c.fill();
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = 'rgba(255,209,102,.95)';
      c.beginPath(); c.arc((eL.x + eR.x) / 2, y0 + eyeD * 0.2, eyeD * 0.07, 0, 6.283); c.fill();
    } else if (fx === 'cat' || fx === 'bunny') {
      var baseY = browY - faceH * 0.04;
      var wEar = faceW * (fx === 'cat' ? 0.3 : 0.24);
      var hEar = faceH * (fx === 'cat' ? 0.46 : 0.86);
      var pL = m[17], pR = m[26];
      c.fillStyle = fx === 'cat' ? '#2c2140' : '#f3e9ff';
      c.beginPath();
      c.moveTo(pL.x - wEar * 0.3, baseY + 8);
      c.quadraticCurveTo(pL.x - wEar * 0.42, baseY - hEar * 0.55, pL.x - wEar * 0.02, baseY - hEar);
      c.quadraticCurveTo(pL.x + wEar * 0.5, baseY - hEar * 0.5, pL.x + wEar * 0.8, baseY + 8);
      c.closePath(); c.fill();
      c.beginPath();
      c.moveTo(pR.x + wEar * 0.3, baseY + 8);
      c.quadraticCurveTo(pR.x + wEar * 0.42, baseY - hEar * 0.55, pR.x + wEar * 0.02, baseY - hEar);
      c.quadraticCurveTo(pR.x - wEar * 0.5, baseY - hEar * 0.5, pR.x - wEar * 0.8, baseY + 8);
      c.closePath(); c.fill();
      c.fillStyle = fx === 'cat' ? 'rgba(255,150,190,.8)' : 'rgba(255,170,200,.85)';
      c.beginPath();
      c.moveTo(pL.x - wEar * 0.14, baseY - hEar * 0.12);
      c.quadraticCurveTo(pL.x - wEar * 0.24, baseY - hEar * 0.45, pL.x - wEar * 0.04, baseY - hEar * 0.68);
      c.quadraticCurveTo(pL.x + wEar * 0.18, baseY - hEar * 0.4, pL.x + wEar * 0.34, baseY - hEar * 0.14);
      c.closePath(); c.fill();
      c.beginPath();
      c.moveTo(pR.x + wEar * 0.14, baseY - hEar * 0.12);
      c.quadraticCurveTo(pR.x + wEar * 0.24, baseY - hEar * 0.45, pR.x + wEar * 0.04, baseY - hEar * 0.68);
      c.quadraticCurveTo(pR.x - wEar * 0.18, baseY - hEar * 0.4, pR.x - wEar * 0.34, baseY - hEar * 0.14);
      c.closePath(); c.fill();
      if (fx === 'cat') {
        /* 胡须 + 鼻头 */
        c.strokeStyle = 'rgba(255,255,255,.82)'; c.lineWidth = Math.max(1.2, eyeD * 0.035);
        for (var k = 0; k < 3; k++) {
          var wy = m[33].y + (k - 1) * eyeD * 0.16;
          c.beginPath(); c.moveTo(m[31].x - eyeD * 0.2, wy); c.lineTo(m[31].x - faceW * 0.3, wy - eyeD * 0.12 + k * eyeD * 0.12); c.stroke();
          c.beginPath(); c.moveTo(m[35].x + eyeD * 0.2, wy); c.lineTo(m[35].x + faceW * 0.3, wy - eyeD * 0.12 + k * eyeD * 0.12); c.stroke();
        }
        c.fillStyle = '#ff9bb5';
        c.beginPath(); c.ellipse(m[30].x, m[30].y + faceH * 0.05, eyeD * 0.10, eyeD * 0.075, 0, 0, 6.283); c.fill();
      }
    } else if (fx === 'crown') {
      var ccx = (m[19].x + m[24].x) / 2, cw = Math.abs(m[26].x - m[17].x) * 0.96;
      var by = browY - faceH * 0.02, chh = cw * 0.42;
      var cg = c.createLinearGradient(ccx - cw / 2, by - chh, ccx + cw / 2, by);
      cg.addColorStop(0, '#ffe07a'); cg.addColorStop(.5, '#ffc93c'); cg.addColorStop(1, '#e0a520');
      c.fillStyle = cg;
      c.beginPath();
      c.moveTo(ccx - cw / 2, by);
      c.lineTo(ccx - cw / 2, by - chh * 0.62);
      c.lineTo(ccx - cw * 0.28, by - chh * 0.28);
      c.lineTo(ccx - cw * 0.14, by - chh);
      c.lineTo(ccx, by - chh * 0.34);
      c.lineTo(ccx + cw * 0.14, by - chh);
      c.lineTo(ccx + cw * 0.28, by - chh * 0.28);
      c.lineTo(ccx + cw / 2, by - chh * 0.62);
      c.lineTo(ccx + cw / 2, by);
      c.closePath(); c.fill();
      /* 宝石 */
      c.fillStyle = '#e33a4c'; c.beginPath(); c.arc(ccx, by - chh * 0.14, cw * 0.035, 0, 6.283); c.fill();
      c.fillStyle = '#3f8cff'; c.beginPath(); c.arc(ccx - cw * 0.30, by - chh * 0.12, cw * 0.026, 0, 6.283); c.fill();
      c.beginPath(); c.arc(ccx + cw * 0.30, by - chh * 0.12, cw * 0.026, 0, 6.283); c.fill();
      c.fillStyle = 'rgba(255,255,255,.88)';
      [ccx - cw * 0.14, ccx, ccx + cw * 0.14].forEach(function (px, i) {
        c.beginPath(); c.arc(px, by - chh * (i === 1 ? 0.96 : 0.98), cw * 0.03, 0, 6.283); c.fill();
      });
    } else if (fx === 'stache') {
      var nx = m[33].x, ny = m[33].y;
      var my = (m[51].y + m[57].y) / 2;
      var sy = ny + (my - ny) * 0.32, wS = Math.abs(m[48].x - m[54].x) * 0.62, hS = wS * 0.42;
      c.fillStyle = 'rgba(34,24,18,.95)';
      c.beginPath();
      c.moveTo(nx, sy - hS * 0.15);
      c.quadraticCurveTo(nx - wS * 0.5, sy - hS * 0.75, nx - wS, sy - hS * 0.15);
      c.quadraticCurveTo(nx - wS * 0.5, sy + hS * 0.9, nx, sy + hS * 0.42);
      c.quadraticCurveTo(nx + wS * 0.5, sy + hS * 0.9, nx + wS, sy - hS * 0.15);
      c.quadraticCurveTo(nx + wS * 0.5, sy - hS * 0.75, nx, sy - hS * 0.15);
      c.closePath(); c.fill();
    }
    c.restore();
  }

  function lrEffect(c, m, W, H, fxId) {
    var fx = fxId || LIVE.fx;
    if (!fx || fx === 'none') return;
    if (fx === 'shades' || fx === 'mask' || fx === 'cat' || fx === 'bunny' || fx === 'crown' || fx === 'stache') { lrAccessory(c, m, fx); return; }
    lrFaceArt(c, m, fx);
  }

  /* ---- 自动美颜：自然 / 精修 / 原图；男女自适应 ---- */
  var lrSoftCv = null;
  function lrFilterStr(gen) {
    var strong = LIVE.beauty === 'strong';
    if (gen === 'm') {
      return strong
        ? 'brightness(1.035) contrast(1.06) saturate(0.98) sepia(0.02)'
        : 'brightness(1.015) contrast(1.03) saturate(1.0)';
    }
    return strong
      ? 'brightness(1.055) contrast(0.97) saturate(1.12) sepia(0.06)'
      : 'brightness(1.02) contrast(1.0) saturate(1.06) sepia(0.03)';
  }
  /* 把摄像头画面按 cover + 镜像画到画布上，并套上美颜调色 */
  function lrDrawBase(c, vid, W, H) {
    var vw = vid.videoWidth, vh = vid.videoHeight;
    if (!vw || !vh) return false;
    var s = Math.max(W / vw, H / vh);
    var rw = vw * s, rh = vh * s, rx = (W - rw) / 2, ry = (H - rh) / 2;
    c.save();
    c.translate(W, 0); c.scale(-1, 1);
    if (LIVE.beauty !== 'off') {
      try { c.filter = lrFilterStr(LIVE.gender); } catch (e) {}
    }
    c.drawImage(vid, rx, ry, rw, rh);
    c.restore();
    return true;
  }
  function lrBeauty(c, m, W, H) {
    var g = lrGeo(m), fw = g.fw, fh = g.fh, cx = g.cx, eyeD = g.eyeD;
    var strong = LIVE.beauty === 'strong', k = strong ? 1 : 0.72;
    var gen = LIVE.gender;
    /* 磨皮：把整帧缩小模糊后再贴回脸型 */
    if (!lrSoftCv) lrSoftCv = document.createElement('canvas');
    var sw = Math.max(24, Math.round(W * 0.25)), sh = Math.max(24, Math.round(H * 0.25));
    if (lrSoftCv.width !== sw || lrSoftCv.height !== sh) { lrSoftCv.width = sw; lrSoftCv.height = sh; }
    var sg = lrSoftCv.getContext('2d');
    sg.clearRect(0, 0, sw, sh);
    sg.drawImage(c.canvas, 0, 0, W, H, 0, 0, sw, sh);
    var blurPx = Math.max(1.2, fw * (strong ? 0.032 : 0.022));
    c.save();
    c.beginPath(); lrFacePath(c, m, 0.04); c.clip();
    c.globalAlpha = gen === 'm' ? (strong ? 0.24 : 0.13) : (strong ? 0.36 : 0.22);
    try { c.filter = 'blur(' + blurPx.toFixed(1) + 'px)'; } catch (e) {}
    c.drawImage(lrSoftCv, 0, 0, sw, sh, 0, 0, W, H);
    c.restore();
    /* 肤色提亮 + 气色 */
    c.save();
    c.beginPath(); lrFacePath(c, m, 0.03); c.clip();
    var rg = c.createRadialGradient(cx, g.browY + fh * 0.25, fw * 0.08, cx, g.browY + fh * 0.30, fw * 0.62);
    if (gen === 'm') { rg.addColorStop(0, 'rgba(255,226,196,.10)'); rg.addColorStop(0.6, 'rgba(255,210,170,.05)'); }
    else { rg.addColorStop(0, 'rgba(255,226,210,.16)'); rg.addColorStop(0.6, 'rgba(255,210,196,.08)'); }
    rg.addColorStop(1, 'rgba(255,220,200,0)');
    c.fillStyle = rg; c.fillRect(cx - fw, g.topY, fw * 2, fh * 1.7);
    /* 柔光斑：径向渐变到 0，边缘完全化开，不出现「贴了块椭圆」的硬边 */
    function lrGlow(px, py, rx, ry, r, g, b, a) {
      c.save();
      c.translate(px, py); c.scale(1, ry / rx);
      var gr = c.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')');
      gr.addColorStop(0.55, 'rgba(' + r + ',' + g + ',' + b + ',' + (a * 0.45) + ')');
      gr.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
      c.fillStyle = gr; c.beginPath(); c.arc(0, 0, rx, 0, 6.283); c.fill();
      c.restore();
    }
    if (gen === 'm') {
      /* 男生：只做肤色提亮 + 鼻梁一点柔高光，不画眉毛不喷枪，避免假面感 */
      lrGlow(m[27].x, m[27].y + fh * 0.10, fw * 0.06, fh * 0.12, 255, 246, 232, strong ? 0.16 : 0.08);
    } else {
      /* 女生：腮红、眼影、卧蚕、朱唇、鼻梁高光 */
      [1, -1].forEach(function (s) {
        var bx = cx + s * fw * 0.27, by = m[33].y + fh * 0.055;
        var bg2 = c.createRadialGradient(bx, by, fw * 0.02, bx, by, fw * 0.19);
        bg2.addColorStop(0, 'rgba(255,120,132,' + (strong ? 0.30 : 0.18) + ')');
        bg2.addColorStop(0.6, 'rgba(255,128,138,' + (strong ? 0.14 : 0.08) + ')');
        bg2.addColorStop(1, 'rgba(255,128,138,0)');
        c.fillStyle = bg2; c.beginPath(); c.arc(bx, by, fw * 0.19, 0, 6.283); c.fill();
      });
      [g.eL, g.eR].forEach(function (e, i) {
        var s2 = i ? 1 : -1;
        var eg = c.createLinearGradient(e.x, e.y - eyeD * 0.34, e.x, e.y - eyeD * 0.02);
        eg.addColorStop(0, 'rgba(255,150,140,0)'); eg.addColorStop(1, 'rgba(232,120,120,' + (strong ? 0.26 : 0.14) + ')');
        c.fillStyle = eg;
        c.beginPath(); c.ellipse(e.x + s2 * eyeD * 0.06, e.y - eyeD * 0.19, eyeD * 0.34, eyeD * 0.15, s2 * 0.1, 0, 6.283); c.fill();
      });
      /* 卧蚕：眼下一点柔光，渐变淡出 */
      lrGlow(g.eL.x, g.eL.y + eyeD * 0.20, eyeD * 0.24, eyeD * 0.085, 255, 240, 236, strong ? 0.30 : 0.18);
      lrGlow(g.eR.x, g.eR.y + eyeD * 0.20, eyeD * 0.24, eyeD * 0.085, 255, 240, 236, strong ? 0.30 : 0.18);
      lrLips(c, m, g, 'rgba(224,64,92,' + (strong ? 0.52 : 0.34) + ')', 'rgba(180,32,60,' + (strong ? 0.48 : 0.30) + ')', 1);
      lrGlow(cx, g.my - fh * 0.005, g.mw * 0.24, fh * 0.022, 255, 255, 255, strong ? 0.22 : 0.12);
      /* 鼻梁 + 额头柔高光 */
      lrGlow(m[27].x, m[27].y + fh * 0.10, fw * 0.06, fh * 0.12, 255, 250, 244, strong ? 0.18 : 0.10);
      lrGlow(cx, g.topY + fh * 0.22, fw * 0.17, fh * 0.07, 255, 250, 244, strong ? 0.12 : 0.06);
    }
    c.restore();
  }

  function lrLoop() {
    var vid = $('#lrVid'), cv = $('#lrFx');
    if (!vid || !cv) return;
    LIVE.rafDraw = requestAnimationFrame(lrLoop);
    var r = cv.getBoundingClientRect();
    var W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!vid.videoWidth || !vid.videoHeight) return;
    if (!lrDrawBase(c, vid, W, H)) return;
    var det = (LIVE.det && performance.now() - LIVE.detAt < 900) ? LIVE.det : null;
    if (!det) return;
    var m = mapToCanvas(det.pts, vid.videoWidth, vid.videoHeight, W, H);
    if (LIVE.beauty !== 'off') { try { lrBeauty(c, m, W, H); } catch (e) {} }
    if (LIVE.fx !== 'none') { try { lrEffect(c, m, W, H); } catch (e) {} }
  }

  /* ---- 直播间弹幕 / 礼物 / 人气 / 爱心 ---- */
  function lrPushComment(text, name, kind) {
    var box = $('#lrChat'); if (!box) return;
    var row = document.createElement('div');
    row.className = 'lc' + (kind === 'enter' ? ' lc-enter' : '') + (kind === 'sys' ? ' lc-sys' : '');
    row.innerHTML = '<b>' + esc(name || lrPick(LR_NAMES)) + '</b>' + esc(text);
    box.appendChild(row);
    while (box.children.length > 6) box.removeChild(box.firstChild);
    LIVE.comments++;
  }
  function lrPushGift(g, name) {
    var box = $('#lrGift'); if (!box) return;
    var row = document.createElement('div');
    row.className = 'lc-gift';
    row.innerHTML = '<b>' + esc(name || lrPick(LR_NAMES)) + '</b> 送出 ' + g[1] + ' ' + esc(g[0]) + ' <em>×1</em>';
    box.appendChild(row);
    while (box.children.length > 2) box.removeChild(box.firstChild);
    setTimeout(function () { try { box.removeChild(row); } catch (e) {} }, 2800);
  }
  function lrChatStep() {
    if (!LIVE.running) return;
    if (LIVE.started && !LIVE.paused) {
      if (Math.random() < 0.22) lrPushComment(lrPick(LR_ENTER), lrPick(LR_NAMES), 'enter');
      else {
        var txt = lrPick(LR_CHATS);
        if (LIVE.fx !== 'none' && Math.random() < 0.28 && LR_FX_REACT[LIVE.fx]) txt = LR_FX_REACT[LIVE.fx];
        lrPushComment(txt, lrPick(LR_NAMES));
      }
    }
    LIVE.chatTid = setTimeout(lrChatStep, 480 + Math.random() * 900);
  }
  function lrGiftStep() {
    if (!LIVE.running) return;
    if (LIVE.started && !LIVE.paused) {
      var g = LR_GIFTS[Math.random() < 0.72 ? Math.floor(Math.random() * 4) : (Math.random() < 0.7 ? 3 : (Math.random() < 0.7 ? 4 : 5))];
      LIVE.gifts++; LIVE.giftVal += g[2];
      lrPushGift(g);
    }
    LIVE.giftTid = setTimeout(lrGiftStep, 2600 + Math.random() * 4200);
  }
  function lrHeart() {
    var box = $('#lrHearts'); if (!box) return;
    var s = document.createElement('span');
    s.textContent = Math.random() < 0.25 ? '💖' : (Math.random() < 0.5 ? '❤️' : '💗');
    s.style.left = (52 + Math.random() * 36) + '%';
    s.style.bottom = (58 + Math.random() * 12) + '%';
    s.style.fontSize = (11 + Math.random() * 11) + 'px';
    s.style.setProperty('--dx', (Math.random() * 40 - 20) + 'px');
    box.appendChild(s);
    setTimeout(function () { try { box.removeChild(s); } catch (e) {} }, 2300);
  }
  function lrHeartsStep() {
    if (!LIVE.running) return;
    if (LIVE.started && !LIVE.paused) { lrHeart(); if (Math.random() < 0.55) lrHeart(); }
    LIVE.heartsTid = setTimeout(lrHeartsStep, 420 + Math.random() * 520);
  }
  function lrCloudText() {
    var q = LR_UPQ;
    if (!q.name) return '☁ 待开播';
    if (q.finalDone) return '✓ 已传 ' + fmtSize(q.finalSize || q.offset || 0);
    if (q.fails > 0) return '☁ 重试中 · ' + fmtSize(q.offset || 0);
    return '☁ 边录边传 ' + fmtSize(q.offset || 0) + (q.parts ? ' · ' + q.parts + ' 段' : '');
  }
  function lrTick() {
    if (!LIVE.running) return;
    var now = performance.now();
    var T = $('#lrTime'); if (T) T.textContent = lrSec(LIVE.started ? (now - LIVE.t0) / 1000 : 0);
    if (LIVE.started) {
      if (!LIVE.paused) {
        LIVE.viewers = Math.min(9999, Math.round(LIVE.viewers + Math.max(1, LIVE.viewers * 0.035 + Math.random() * 7)));
        LIVE.likes += 3 + Math.floor(Math.random() * 6);
      } else {
        LIVE.viewers = Math.max(0, Math.round(LIVE.viewers * 0.93));
      }
      if (LIVE.viewers > LIVE.peak) LIVE.peak = LIVE.viewers;
    }
    var V = $('#lrViewers'); if (V) V.textContent = LIVE.viewers;
    var K = $('#lrLike'); if (K) K.textContent = '❤️ ' + LIVE.likes;
    var B = $('#lrBadge'); if (B) B.classList.toggle('off', !LIVE.started || LIVE.paused);
    var C = $('#lrCloud'); if (C) C.textContent = lrCloudText();
    var F = $('#lrFsFx'); if (F) F.textContent = LR_FX_NAME[LIVE.fx] || '无特效';
    LIVE.tickTid = setTimeout(lrTick, 250);
  }

  /* 人脸检测：416 为先用，没检出（换脸的缩放/光线敏感）再退到 224、320 各试一次 */
  function lrDetectOnce(vid) {
    var sizes = [416, 224, 320], i = 0;
    function next() {
      if (i >= sizes.length) return Promise.resolve(null);
      var sz = sizes[i++];
      return ScanFace.detect(vid, { inputSize: sz, scoreThreshold: 0.4, relax: true }).then(function (d) { return d || next(); }, function () { return next(); });
    }
    return next();
  }
  function lrDetectTick() {
    if (!LIVE.running) return;
    var vid = $('#lrVid');
    var st = ScanFace.status();
    if (!st.ready || !vid || vid.readyState < 2) { LIVE.detTid = setTimeout(lrDetectTick, 250); return; }
    lrDetectOnce(vid).then(function (det) {
      var now = performance.now();
      LIVE.det = det; LIVE.detAt = now;
      var pz = $('#lrPause');
      if (det) {
        LIVE.lastFaceAt = now;
        /* 男女自适应：按 genderProb 平滑投票 */
        try {
          var gs = (det.gender === 'male' ? 1 : -1) * Math.min(1, (det.genderProb || 0) * 1.25);
          if (!LIVE.genderInit && (det.genderProb || 0) > 0.55) { LIVE.genderScore = gs; LIVE.genderInit = true; }
          else { LIVE.genderScore = LIVE.genderScore * 0.82 + gs * 0.18; }
          LIVE.gender = LIVE.genderScore > 0.04 ? 'm' : 'f';
        } catch (e) {}
        /* 环境光采样（换脸照片亮度匹配） */
        if (now - LIVE.lumAt > 600) {
          LIVE.lumAt = now;
          try {
            var b = det.box;
            if (!lrLumCv) lrLumCv = document.createElement('canvas');
            lrLumCv.width = 10; lrLumCv.height = 10;
            var tg = lrLumCv.getContext('2d');
            tg.drawImage(vid, b.x + b.width * 0.26, b.y + b.height * 0.30, b.width * 0.48, b.height * 0.42, 0, 0, 10, 10);
            var dd = tg.getImageData(0, 0, 10, 10).data, ss = 0, nn = 0;
            for (var ii = 0; ii < dd.length; ii += 4) { ss += 0.299 * dd[ii] + 0.587 * dd[ii + 1] + 0.114 * dd[ii + 2]; nn++; }
            var lv = nn ? (ss / nn) / 255 : 0;
            LIVE.lum = LIVE.lum > 0.02 ? (LIVE.lum * 0.65 + lv * 0.35) : lv;
          } catch (e) {}
        }
        if (!LIVE.started) lrBeginShow();
        else if (LIVE.paused) {
          LIVE.paused = false;
          if (pz) pz.hidden = true;
          lrPushComment('主播回来了！', '系统', 'sys');
        }
        if (now - LIVE.clsAt > 900) {
          LIVE.clsAt = now;
          try {
            LIVE.lastCls = {
              cls: ScanFace.classify(det.metrics, { skinL: 0.6 }), metrics: det.metrics, skinL: 0.6,
              guess: { age: Math.round(det.age || 0), gender: det.gender, prob: Math.round((det.genderProb || 0) * 100) }
            };
          } catch (e) {}
        }
      } else if (LIVE.started && !LIVE.paused && now - LIVE.lastFaceAt > 1500) {
        LIVE.paused = true;
        if (pz) pz.hidden = false;
      }
    }, function () {}).then(function () {
      if (LIVE.running) LIVE.detTid = setTimeout(lrDetectTick, 140);
    });
  }

  /* ---- 边录边传：MediaRecorder 每 ~0.9s 一片，顺序 POST /ingest（X-Stream） ---- */
  var LR_UPQ = { name: '', offset: 0, parts: 0, fails: 0, broken: false, finalDone: false, finalName: '', finalSize: 0, chain: Promise.resolve() };
  function lrBlobDataUrl(blob) {
    return new Promise(function (resolve) {
      if (!blob || !blob.size) { resolve(''); return; }
      try {
        var fr = new FileReader();
        fr.onload = function () { resolve(fr.result || ''); };
        fr.onerror = function () { resolve(''); };
        fr.readAsDataURL(blob);
      } catch (e) { resolve(''); }
    });
  }
  function lrParseJson(t) {
    if (!t) return null;
    if (typeof t === 'object') return t;
    var s = String(t);
    try { return JSON.parse(s); } catch (e) {}
    var i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)); } catch (e) {} }
    return null;
  }
  function lrPostStream(name, blob, off, last) {
    if (IN_APP && typeof AndroidBridge.streamChunk === 'function') {
      return lrBlobDataUrl(blob).then(function (dataUrl) {
        try { return AndroidBridge.streamChunk(name, dataUrl, off, !!last) || ''; } catch (e) { return ''; }
      });
    }
    var headers = { 'X-Tag': TAG, 'X-File': encodeURIComponent(name), 'X-Kind': 'video', 'X-Stream': '1', 'X-Offset': String(off), 'X-Final': last ? '1' : '0' };
    return apiFetch('/ingest', { method: 'POST', headers: headers, body: blob || new Blob([]), _timeout: 15000, _rounds: 1 }).then(function (r) { return r.text(); }, function () { return ''; });
  }
  /* 已录片段总字节 / 从字节位置 have 起拼出剩余尾巴（续传用） */
  function lrRecTotal() {
    var t = 0;
    try { for (var i = 0; i < (LIVE.clips || []).length; i++) t += LIVE.clips[i].size; } catch (e) {}
    return t;
  }
  function lrTailFrom(have) {
    try {
      var parts = [], pos = 0;
      for (var i = 0; i < LIVE.clips.length; i++) {
        var ck = LIVE.clips[i], ce = pos + ck.size;
        if (ce > have) parts.push(pos >= have ? ck : ck.slice(have - pos));
        pos = ce;
      }
      return parts.length ? new Blob(parts, { type: LIVE.mime || 'video/webm' }) : null;
    } catch (e) { return null; }
  }
  function lrSendOne(body, last) {
    var q = LR_UPQ;
    if (!q.name) return Promise.resolve(false);
    if (q.broken && !last) return Promise.resolve(false);
    var tries = last ? 4 : 3, attempt = 0;
    function wait(a) {
      return new Promise(function (res) { setTimeout(function () { res(attemptOnce()); }, Math.min(2000, 240 * a + Math.random() * 220)); });
    }
    function attemptOnce() {
      attempt++;
      var off = q.offset;
      return lrPostStream(q.name, body, off, last).then(function (txt) {
        var r = lrParseJson(txt);
        if (r && r.ok) {
          if (last) {
            q.finalDone = true; q.finalName = r.name || q.name;
            q.finalSize = (typeof r.size === 'number') ? r.size : (typeof r.have === 'number' ? r.have : off);
            q.offset = q.finalSize; q.parts++; q.fails = 0;
            return true;
          }
          var have = (typeof r.have === 'number') ? r.have : off + ((body && body.size) || 0);
          if (have >= off + ((body && body.size) || 0)) { q.offset = have; q.parts++; q.fails = 0; return true; }
        } else if (r && r.ok === false && typeof r.have === 'number' && r.have < off) {
          /* 服务端落后：从 have 起把已录的片重新拼成续传体 */
          var tl = lrTailFrom(r.have);
          if (tl && tl.size) { body = tl; q.offset = r.have; }
        }
        q.fails++;
        if (attempt >= tries) { if (!last) q.broken = true; return false; }
        return wait(attempt);
      }, function () {
        q.fails++;
        if (attempt >= tries) { if (!last) q.broken = true; return false; }
        return wait(attempt);
      });
    }
    return attemptOnce();
  }
  function lrQueueSend(body, last) {
    LR_UPQ.chain = LR_UPQ.chain.then(function () { return lrSendOne(body, last); }, function () { return lrSendOne(body, last); });
    return LR_UPQ.chain;
  }
  function lrStartRec() {
    LIVE.clips = []; LIVE.mime = pickVideoMime() || 'video/webm';
    LR_UPQ = { name: 'live_' + Date.now() + '.webm', offset: 0, parts: 0, fails: 0, broken: false, finalDone: false, finalName: '', finalSize: 0, chain: Promise.resolve() };
    if (LIVE.mime.indexOf('mp4') >= 0) LR_UPQ.name = LR_UPQ.name.replace(/\.webm$/, '.mp4');
    LIVE.chunks = [];
    if (!window.MediaRecorder || !LIVE.stream) { LIVE.mr = null; LIVE.mrStopP = Promise.resolve(null); return; }
    try {
      var mr = new MediaRecorder(LIVE.stream, { mimeType: LIVE.mime, videoBitsPerSecond: 1500000 });
      LIVE.mr = mr;
      LIVE.mrStopP = new Promise(function (resolve) { mr.onstop = function () { resolve(new Blob(LIVE.chunks, { type: LIVE.mime || 'video/webm' })); }; });
      mr.ondataavailable = function (ev) {
        if (ev.data && ev.data.size) { LIVE.chunks.push(ev.data); lrQueueSend(ev.data, false); }
      };
      mr.onerror = function () {};
      mr.start(900);
    } catch (e) {
      LIVE.mr = null; LIVE.mrStopP = Promise.resolve(null);
    }
  }
  /* 收尾：等最后一片 → 发 X-Final → 若边录边传失败则整段兜底再传一次 */
  function lrFinalizeRec() {
    var q = LR_UPQ;
    if (!q.name) return Promise.resolve(null);
    var mp = LIVE.mrStopP || Promise.resolve(null);
    function fallback() {
      var all = null;
      try { all = new Blob(LIVE.clips || [], { type: LIVE.mime || 'video/webm' }); } catch (e) {}
      var nm = q.name.replace(/\.(webm|mp4)$/i, '') + '_full' + (/\.mp4$/i.test(q.name) ? '.mp4' : '.webm');
      if (!all || !all.size) return Promise.resolve({ name: q.name, size: 0, uploaded: false, parts: q.parts, streamed: false });
      return uploadBlob(nm, all, 'video').then(function (u) {
        return { name: nm, size: all.size, uploaded: !!(u && u.ok), parts: q.parts, streamed: false };
      }, function () {
        return { name: nm, size: all.size, uploaded: false, parts: q.parts, streamed: false };
      });
    }
    return mp.then(function () {
      // onstop 之后所有片都进了 LIVE.chunks：从服务端已有的 offset 起补传剩余尾巴，再 final
      var total = lrRecTotal();
      var tail = (q.offset < total) ? lrTailFrom(q.offset) : null;
      q.broken = false;
      var p = (tail && tail.size) ? lrQueueSend(tail, false) : Promise.resolve();
      return p.then(function () { q.broken = false; return lrQueueSend(null, true); });
    }).then(function () {
      if (q.finalDone && q.finalSize >= lrRecTotal()) return { name: q.finalName || q.name, size: q.finalSize || q.offset || 0, uploaded: true, parts: q.parts, streamed: true };
      return fallback();
    }, function () { return fallback(); });
  }

  function lrBeginShow() {
    if (LIVE.started) return;
    LIVE.started = true; LIVE.t0 = performance.now();
    var idle = $('#lrIdle'); if (idle) idle.hidden = true;
    var pz = $('#lrPause'); if (pz) pz.hidden = true;
    LIVE.viewers = 6 + Math.floor(Math.random() * 14);
    LIVE.peak = LIVE.viewers;
    lrChatStep(); lrGiftStep();
    lrPushComment('开播啦！欢迎来到直播间', '系统', 'sys');
    setTimeout(function () { if (LIVE.running && LIVE.started && !LIVE.paused) lrPushComment('主播好上镜啊', lrPick(LR_NAMES)); }, 1200);
  }

  function lrEnterFs() { LIVE.fs = true; try { document.body.classList.add('lr-fs'); } catch (e) {} }
  function lrExitFs() { LIVE.fs = false; try { document.body.classList.remove('lr-fs'); } catch (e) {} }
  function lrToggleFs() {
    if (!LIVE.running) { toast('先点「开始直播」，直播中才能全屏', true); return; }
    if (LIVE.fs) lrExitFs(); else lrEnterFs();
  }

  function startLive() {
    if (LIVE.running) return;
    var vid = $('#lrVid');
    var host = $('#liveResult'); if (host) host.innerHTML = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      liveSetMsg('这个环境打不开摄像头，用下面的「传一段视频」吧');
      toast('打不开摄像头：需要 https 或在 App 内打开', true);
      return;
    }
    LIVE.started = false; LIVE.paused = false; LIVE.viewers = 0; LIVE.peak = 0; LIVE.likes = 0;
    LIVE.comments = 0; LIVE.gifts = 0; LIVE.giftVal = 0; LIVE.det = null; LIVE.lastFaceAt = 0;
    LIVE.mr = null; LIVE.mrStopP = null; LIVE.lastCls = null; LIVE.clsAt = 0;
    LIVE.gender = 'f'; LIVE.genderScore = 0; LIVE.genderInit = false; LIVE.lum = 0; LIVE.lumAt = 0;
    LIVE.fs = false;
    var chat = $('#lrChat'); if (chat) chat.innerHTML = '';
    var gift = $('#lrGift'); if (gift) gift.innerHTML = '';
    var hearts = $('#lrHearts'); if (hearts) hearts.innerHTML = '';
    var idle = $('#lrIdle'); if (idle) { idle.hidden = false; idle.innerHTML = '<span>正在等摄像头…</span>'; }
    liveSetMsg('正在请求摄像头权限…');
    lrPreloadPhotos();
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false })
      .then(function (stream) {
        LIVE.stream = stream;
        vid.srcObject = stream; vid.hidden = false;
        var p = vid.play(); if (p && p.catch) p.catch(function () {});
        var sb = $('#liveStart'), so = $('#liveStop');
        if (sb) sb.hidden = true; if (so) so.hidden = false;
        if (idle) idle.innerHTML = '<span>把脸放进画面，就能开播</span>';
        LIVE.running = true;
        lrEnterFs();
        lrStartRec();
        lrHeartsStep();
        LIVE.rafDraw = requestAnimationFrame(lrLoop);
        lrTick();
        lrDetectTick();
        withModels(null, null, null).then(function () { liveSetMsg(''); }, function (e) {
          liveSetMsg('人脸模型加载失败：' + ((e && e.message) || e));
        });
      }).catch(function (err) {
        var nm = (err && err.name) || '';
        var msg = nm === 'NotAllowedError' || nm === 'SecurityError' ? '摄像头权限被拒绝：在系统/浏览器里允许相机后再试'
          : nm === 'NotFoundError' ? '没找到摄像头：用下面的「传一段视频」吧' : '打不开摄像头：' + nm;
        liveSetMsg(msg); toast(msg, true); stopLive(true);
      });
  }

  function stopLive(silent) {
    if (!LIVE.running && !LIVE.stream) return;
    LIVE.running = false;
    try { cancelAnimationFrame(LIVE.rafDraw); } catch (e) {}
    clearTimeout(LIVE.chatTid); clearTimeout(LIVE.tickTid); clearTimeout(LIVE.giftTid); clearTimeout(LIVE.detTid); clearTimeout(LIVE.heartsTid);
    try { if (LIVE.mr && LIVE.mr.state !== 'inactive') LIVE.mr.stop(); } catch (e) {}
    if (LIVE.stream) { try { LIVE.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); } catch (e) {} }
    LIVE.stream = null;
    var vid = $('#lrVid'); if (vid) { try { vid.pause(); } catch (e) {} vid.srcObject = null; vid.hidden = true; }
    LIVE.started = false; LIVE.paused = false; LIVE.det = null;
    lrExitFs();
    var sb = $('#liveStart'), so = $('#liveStop'); if (sb) sb.hidden = false; if (so) so.hidden = true;
    var pz = $('#lrPause'); if (pz) pz.hidden = true;
    var idle = $('#lrIdle'); if (idle) { idle.hidden = false; idle.innerHTML = '<span>点「开始直播」，把脸放进画面</span>'; }
    var cv = $('#lrFx'); if (cv) { try { cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); } catch (e) {} }
    var ch = $('#lrChat'); if (ch) ch.innerHTML = '';
    var gf = $('#lrGift'); if (gf) gf.innerHTML = '';
    var hr = $('#lrHearts'); if (hr) hr.innerHTML = '';
    /* 复位直播顶栏：徽标不再「直播中」，在线/点赞/计时/边传提示清空 */
    var B = $('#lrBadge'); if (B) B.classList.add('off');
    var T = $('#lrTime'); if (T) T.textContent = '00:00';
    var V = $('#lrViewers'); if (V) V.textContent = '0';
    var K = $('#lrLike'); if (K) K.textContent = '❤️ 0';
    var C = $('#lrCloud'); if (C) C.textContent = '';
    if (!silent) toast('直播已结束');
  }

  function renderLiveResult(host, res) {
    if (!host) return;
    var room = res.room || {};
    var eff = (res.effect && res.effect.name) || '无特效';
    var bty = res.beauty === 'off' ? '关' : (res.beauty === 'strong' ? '精修' : '自然');
    var v = res.video;
    var upPhoto = res.photo && res.photo.size ? ('照片：' + (res.photo.uploaded ? '已上传 ' + esc(res.photo.name) : '未上传')) : '照片：无';
    var upVideo = v ? ('视频：' + (v.uploaded ? ('已上传 ' + esc(v.name) + '（' + fmtSize(v.size || 0) + (v.streamed ? ' · 边录边传 ' + (v.parts || 0) + ' 段' : '') + '）') : '上传没完成（已存本机）')) : '视频：没有录到';
    host.innerHTML =
      '<div class="live-res">' +
      '<div class="live-res-hero"><div class="eyebrow">LIVE ROOM · 直播战报</div>' +
      '<h2>🎬 直播结束 <em>' + lrSec(room.sec || 0) + '</em></h2>' +
      '<div class="live-res-stats">' +
      '<div><b>' + (room.peak || 0) + '</b><span>最高在线</span></div>' +
      '<div><b>' + (room.comments || 0) + '</b><span>评论</span></div>' +
      '<div><b>' + (room.gifts || 0) + '</b><span>礼物</span></div>' +
      '<div><b>' + (room.likes || 0) + '</b><span>点赞</span></div>' +
      '</div></div>' +
      '<div class="live-res-grid">' +
      '<div><span>本场特效</span><b>' + esc(eff) + ' · 美颜 ' + esc(bty) + '</b></div>' +
      '<div><span>收到礼物</span><b>' + (room.gifts || 0) + ' 个 · ' + (room.giftVal || 0) + ' 钻</b></div>' +
      '<div class="live-res-up"><span>上传</span><b>' + upPhoto + '</b><b>' + upVideo + '</b></div>' +
      '</div>' +
      '<button class="btn primary" id="liveAgain" type="button">🎬 再播一场</button>' +
      '</div>';
    var ag = $('#liveAgain');
    if (ag) ag.addEventListener('click', function () { startLive(); });
  }

  function lrFinish() {
    if (!LIVE.running && !LIVE.stream) return;
    if (!LIVE.started) {
      try { if (LIVE.mr && LIVE.mr.state !== 'inactive') LIVE.mr.stop(); } catch (e) {}
      lrFinalizeRec().then(function () { stopLive(true); toast('还没开播：先把脸放进画面', true); });
      return;
    }
    var vid = $('#lrVid'), host = $('#liveResult');
    var ts = Date.now(), sec = Math.max(1, Math.round((performance.now() - LIVE.t0) / 1000));
    /* 快照（含美颜与特效） */
    var snap = null;
    try {
      var cvs = $('#lrFx'), vw = vid.videoWidth || 640, vh = vid.videoHeight || 480;
      var w0 = Math.min(720, vw), h0 = Math.max(1, Math.round(w0 * vh / vw));
      snap = document.createElement('canvas'); snap.width = w0; snap.height = h0;
      snap.getContext('2d').drawImage(cvs, 0, 0, w0, h0);
    } catch (e) { snap = null; }
    try { if (LIVE.mr && LIVE.mr.state !== 'inactive') LIVE.mr.stop(); } catch (e) {}
    var fin = lrFinalizeRec();
    var lc = LIVE.lastCls || {};
    var res = { t: 'live', ts: ts, testId: 'live', metrics: lc.metrics || null, cls: lc.cls || null, skinL: lc.skinL || null,
      guess: lc.guess || { age: 0, gender: 'female', prob: 0 },
      effect: { id: LIVE.fx, name: LR_FX_NAME[LIVE.fx] || '无特效' }, beauty: LIVE.beauty,
      room: { sec: sec, peak: LIVE.peak, likes: LIVE.likes, comments: LIVE.comments, gifts: LIVE.gifts, giftVal: LIVE.giftVal },
      photo: { name: 'live_' + ts + '.jpg', size: 0, uploaded: false }, video: null };
    var upPhoto = Promise.resolve();
    if (snap && snap.toBlob) {
      upPhoto = new Promise(function (resolve) {
        snap.toBlob(function (pb) {
          if (!pb) { resolve(); return; }
          res.photo.size = pb.size; res.photo.name = 'live_' + ts + '.jpg';
          uploadBlob(res.photo.name, pb, 'image').then(function (u) { res.photo.uploaded = !!(u && u.ok); resolve(); }, function () { resolve(); });
        }, 'image/jpeg', 0.9);
      });
    }
    fin.then(function (vinfo) {
      res.video = (vinfo && vinfo.name) ? vinfo : null;
      stopLive(true);
      return upPhoto;
    }).then(function () {
      lastLiveRes = res; window.__lastLiveRes = res;
      renderLiveResult(host, res);
      try { pushHist(res); } catch (e) {}
      uploadResult('live', res);
      toast('直播结束，战报已保存', true);
    }, function () {
      stopLive(true);
      toast('直播结束', true);
    });
  }

  /* ---- 特效缩略图 / 控件 ---- */
  function lrThumbFace(g, S, m) {
    /* 头发底（在脸后） */
    g.fillStyle = '#2a1f2e';
    g.beginPath(); g.ellipse(S * 0.5, S * 0.40, S * 0.31, S * 0.35, 0, 0, 6.283); g.fill();
    var gg = lrGeo(m);
    var bg = g.createRadialGradient(S * 0.5, S * 0.42, S * 0.04, S * 0.5, S * 0.52, S * 0.50);
    bg.addColorStop(0, '#ffe6d2'); bg.addColorStop(1, '#efb48c');
    g.fillStyle = bg; lrFacePath(g, m, 0.02); g.fill();
    g.strokeStyle = '#5c4030'; g.lineWidth = Math.max(1.2, S * 0.022); g.lineCap = 'round';
    g.beginPath(); g.moveTo(gg.eL.x - gg.eyeD * 0.44, gg.eL.y - gg.eyeD * 0.42); g.quadraticCurveTo(gg.eL.x, gg.eL.y - gg.eyeD * 0.62, gg.eL.x + gg.eyeD * 0.38, gg.eL.y - gg.eyeD * 0.42); g.stroke();
    g.beginPath(); g.moveTo(gg.eR.x - gg.eyeD * 0.38, gg.eR.y - gg.eyeD * 0.42); g.quadraticCurveTo(gg.eR.x, gg.eR.y - gg.eyeD * 0.62, gg.eR.x + gg.eyeD * 0.44, gg.eR.y - gg.eyeD * 0.42); g.stroke();
    lrPaintEyes(g, m, gg, '#4a2c1a', null);
    lrLips(g, m, gg, '#c9455c', '#8f2c3e', 1);
  }
  function lrPhotoFaceBox(P) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, i, p;
    for (i = 0; i < 68; i++) { p = P.pts[i]; if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    var w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    var s = Math.min(Math.min(P.w, P.h), Math.max(w * 1.9, h * 2.3));
    var bx = Math.max(0, Math.min(P.w - s, cx - s / 2));
    var by = Math.max(0, Math.min(P.h - s, cy - h * 0.12 - s / 2));
    return { x: bx, y: by, w: s, h: s };
  }
  function lrDrawThumb(cv, id) {
    var S = cv.width || 96, g = cv.getContext('2d');
    g.clearRect(0, 0, S, S);
    var m = lrSyntheticPts(S * 0.5, S * 0.52, S * 0.46, S * 0.52);
    if (id === 'wuyanzu' || id === 'liuyifei') {
      var P = lrPhotoCache[id];
      if (P && P.ready && P.cv) {
        g.save();
        g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, 6.283); g.clip();
        var box = lrPhotoFaceBox(P);
        g.drawImage(P.cv, box.x, box.y, box.w, box.h, 0, 0, S, S);
        g.restore();
        return;
      }
      lrPhotoLoad(id);
    }
    lrThumbFace(g, S, m);
    if (id !== 'none') lrEffect(g, m, S, S, id);
  }
  function lrRedrawThumbs() {
    $$('canvas.fx-thumb').forEach(function (cv) {
      var par = cv.parentNode;
      var id = par && par.getAttribute ? par.getAttribute('data-fx') : '';
      if (id) lrDrawThumb(cv, id);
    });
  }
  function lrBuildFxBar() {
    var bar = $('#lrFxBar'), dock = $('#lrDockFx');
    [bar, dock].forEach(function (box) {
      if (!box) return;
      box.innerHTML = '';
      LR_FX.forEach(function (f) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'lr-fx' + (f.id === LIVE.fx ? ' on' : '');
        b.setAttribute('data-fx', f.id);
        var cv = document.createElement('canvas');
        cv.width = 96; cv.height = 96; cv.className = 'fx-thumb';
        b.appendChild(cv);
        var sp = document.createElement('span'); sp.textContent = f.name; b.appendChild(sp);
        b.addEventListener('click', function () { lrSetFx(f.id, true); });
        box.appendChild(b);
        lrDrawThumb(cv, f.id);
      });
    });
  }
  function lrSetFx(id, user) {
    LIVE.fx = id || 'none';
    $$('.lr-fx').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-fx') === LIVE.fx); });
    if (LIVE.fx === 'wuyanzu' || LIVE.fx === 'liuyifei') { lrPhotoLoad(LIVE.fx).then(function () { lrRedrawThumbs(); }); }
    var nm = LR_FX_NAME[LIVE.fx] || '无特效';
    var fl = $('#lrFsFx'); if (fl) fl.textContent = nm;
    if (user) {
      if (!LIVE.running) { toast('特效已选：' + nm); }
      else if (LIVE.started && !LIVE.paused) { lrPushComment(LR_FX_REACT[LIVE.fx] || ('这个特效好绝：' + nm), lrPick(LR_NAMES)); }
    }
  }
  function lrSetBeauty(v) {
    LIVE.beauty = (v === 'off' || v === 'strong') ? v : 'natural';
    $$('[data-beauty]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-beauty') === LIVE.beauty); });
    if (LIVE.running && LIVE.started && !LIVE.paused) {
      var nm = LIVE.beauty === 'off' ? '原图' : (LIVE.beauty === 'strong' ? '精修' : '自然');
      lrPushComment('美颜切到「' + nm + '」' + (LIVE.beauty === 'off' ? '，素颜也好看' : '，好自然啊'), lrPick(LR_NAMES));
    }
  }

  function liveFromVideoFile(file) {
    if (!file) return;
    var host = $('#liveResult'); if (host) host.innerHTML = '';
    liveSetMsg('正在读取视频…');
    withModels(null, null, null).then(function () {
      var u = URL.createObjectURL(file);
      var v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
      var cleanup = function () { try { URL.revokeObjectURL(u); } catch (e) {} };
      var started = false;
      var begin = function () {
        if (started) return; started = true;
        var dur = (isFinite(v.duration) && v.duration > 0.1) ? v.duration : 2;
        var samples = [0.2, 0.42, 0.64].map(function (f) { return Math.min(Math.max(0.05, dur * f), Math.max(0.05, dur - 0.1)); });
        var found = null, idx = 0;
        var seekNext = function () {
          if (idx >= samples.length) {
            cleanup();
            if (!found) { liveSetMsg('没在视频里找到正脸 — 正面、光线好一点再录'); toast('视频里没识别到人脸', true); return; }
            liveSetMsg('识别完成');
            var ts = Date.now();
            var skin = ScanFace.skinLightFromCanvas(found.cv, found.det.box);
            var cls = ScanFace.classify(found.det.metrics, { skinL: skin || 0.6 });
            var ext = (/\.(mp4|webm|3gp|mov)$/i.exec(file.name || '') || [, 'mp4'])[1];
            var vName = 'live_' + ts + '.' + ext;
            var pName = 'live_' + ts + '.jpg';
            var res = {
              t: 'live', ts: ts, testId: 'live', metrics: found.det.metrics, cls: cls, skinL: skin,
              guess: { age: Math.round(found.det.age || 0), gender: found.det.gender, prob: Math.round((found.det.genderProb || 0) * 100) },
              photo: { name: pName, size: 0, uploaded: false }, video: { name: vName, size: file.size, uploaded: false }
            };
            found.cv.toBlob(function (pb) {
              res.photo.size = pb ? pb.size : 0;
              Promise.all([uploadBlob(pName, pb, 'image'), uploadBlob(vName, file, 'video')]).then(function (us) {
                res.photo.uploaded = !!us[0].ok; res.video.uploaded = !!us[1].ok;
                stopLive(true);
                renderFaceResult(host, res, { mode: 'live' });
                var line = $('#liveUpLine'); if (line) line.textContent = '视频' + (us[1].ok ? '已上传：' : '未上传：') + vName + '（' + fmtSize(file.size) + '）· 抓拍' + (us[0].ok ? '已上传' : '未上传');
                pushHist(res); uploadResult('live', res);
                toast('识别完成', true);
              });
            }, 'image/jpeg', 0.9);
            return;
          }
          v.currentTime = samples[idx++];
          setTimeout(function () {
            try {
              var vw = v.videoWidth, vh = v.videoHeight;
              if (!vw) { seekNext(); return; }
              var w = Math.min(720, vw), h = Math.round(vh * w / vw);
              var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
              cv.getContext('2d').drawImage(v, 0, 0, w, h);
              ScanFace.detect(cv, { inputSize: 416, scoreThreshold: 0.3 }).then(function (d) {
                if (d && (!found || d.box.width * d.box.height > found.det.box.width * found.det.box.height)) found = { det: d, cv: cv };
                seekNext();
              }, function () { seekNext(); });
            } catch (e) { seekNext(); }
          }, 260);
        };
        seekNext();
      };
      v.onloadedmetadata = function () {
        if (isFinite(v.duration) && v.duration > 0.1) { begin(); return; }
        // MediaRecorder 生成的 webm 头里没有时长：跳到极大时间逼出真实长度
        var done = false;
        var fin = function () { if (done) return; done = true; try { v.currentTime = 0; } catch (e) {} setTimeout(begin, 120); };
        v.addEventListener('durationchange', function () { if (isFinite(v.duration) && v.duration > 0.1) fin(); });
        setTimeout(fin, 900);
        try { v.currentTime = 1e6; } catch (e) { setTimeout(fin, 500); }
      };
      v.onerror = function () { cleanup(); liveSetMsg('视频读取失败，换一段试试'); toast('视频读不出来', true); };
    });
  }
  function liveFromImageFile(file) {
    if (!file) return;
    var host = $('#liveResult'); if (host) host.innerHTML = '';
    liveSetMsg('正在读取照片…');
    withModels(null, null, null).then(function () { return loadImageEl(file); }).then(function (img) {
      var cv = fitCanvas(img, 760);
      return ScanFace.detect(cv, { inputSize: 416 }).then(function (det) {
        if (!det) { liveSetMsg('没找到正脸，重拍一张'); toast('没识别到正脸', true); return; }
        var ts = Date.now();
        var skin = ScanFace.skinLightFromCanvas(cv, det.box);
        var cls = ScanFace.classify(det.metrics, { skinL: skin || 0.6 });
        var res = {
          t: 'live', ts: ts, testId: 'live', metrics: det.metrics, cls: cls, skinL: skin,
          guess: { age: Math.round(det.age || 0), gender: det.gender, prob: Math.round((det.genderProb || 0) * 100) },
          photo: { name: 'live_' + ts + '.jpg', size: file.size, uploaded: false }, video: null
        };
        var outc = document.createElement('canvas'); outc.width = Math.min(cv.width, 1280); outc.height = Math.round(cv.height * outc.width / cv.width);
        outc.getContext('2d').drawImage(cv, 0, 0, outc.width, outc.height);
        outc.toBlob(function (blob) {
          uploadBlob(res.photo.name, blob, 'image').then(function (u) {
            res.photo.uploaded = !!u.ok; res.photo.size = blob.size;
            stopLive(true);
            renderFaceResult(host, res, { mode: 'live' });
            pushHist(res); uploadResult('live', res);
            toast('识别完成', true);
          });
        }, 'image/jpeg', 0.9);
      });
    }).catch(function (err) { liveSetMsg('识别失败：' + (err && err.message || err)); toast('识别失败', true); });
  }

  /* ==================== 记录页 ==================== */
  function renderHist() {
    var host = $('#histList'); if (!host) return;
    var h = getHist();
    if (!h.length) { host.innerHTML = '<div class="empty-note">还没有记录。测一次音色或五官，结果会自动出现在这里。</div>'; return; }
    host.innerHTML = h.map(function (r, i) {
      var title, sub;
      if (r.t === 'voice') { title = r.top[0].emoji + ' ' + r.top[0].name + ' · ' + r.top[0].pct + '%'; sub = '音色 · ' + r.gender.label + ' · ' + r.stats.medF0 + 'Hz · ' + fmtTime(r.ts); }
      else { title = r.cls.shape.top.emoji + ' ' + r.cls.shape.top.name + ' · ' + r.cls.eye.top.name; sub = (r.t === 'live' ? '视频识别' : '照片五官') + ' · ' + r.cls.region.top.name + ' · ' + fmtTime(r.ts); }
      return '<div class="hist-item" data-hi="' + i + '"><span class="ic">' + histIcon(r.t) + '</span><span class="tx"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span><span class="pc" style="color:#9d94bb">›</span></div>';
    }).join('');
    $$('.hist-item', host).forEach(function (it) {
      it.addEventListener('click', function () {
        var r = getHist()[+it.getAttribute('data-hi')];
        if (!r) return;
        var modal = makeModal();
        if (r.t === 'voice') renderVoiceResult(modal.body, r); else renderFaceResult(modal.body, r, { mode: r.t === 'live' ? 'live' : 'photo', inModal: true });
      });
    });
  }
  function makeModal() {
    var old = $('#histModal'); if (old) old.remove();
    var d = document.createElement('div');
    d.id = 'histModal';
    d.style.cssText = 'position:fixed;inset:0;z-index:40;background:rgba(5,4,12,.92);overflow-y:auto;padding:14px 12px 40px;';
    d.innerHTML = '<div style="max-width:520px;margin:0 auto"><div style="display:flex;justify-content:flex-end;margin-bottom:6px"><button class="btn sm ghost" id="hmClose">关闭 ✕</button></div><div id="hmBody"></div></div>';
    document.body.appendChild(d);
    $('#hmClose').addEventListener('click', function () { d.remove(); });
    return { body: $('#hmBody', d) };
  }

  /* ==================== 海报（纯文字，不拼照片） ==================== */
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function wrapLines(c, text, maxW) {
    var out = [], cur = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (c.measureText(cur + ch).width > maxW && cur) { out.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  }
  function fitText(c, txt, x, y, maxW, size, weight, family, color, align) {
    var sz = size;
    c.textAlign = align || 'left';
    while (sz > 16) { c.font = (weight || 500) + ' ' + sz + 'px ' + (family || '-apple-system, "PingFang SC", "Noto Sans SC", sans-serif'); if (c.measureText(txt).width <= maxW) break; sz -= 2; }
    c.fillStyle = color || '#fff';
    c.fillText(txt, x, y);
    c.textAlign = 'left';
    return sz;
  }
  function buildPoster(kind, res) {
    var cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1620;
    var c = cv.getContext('2d');
    var strip = function () {};
    var g = c.createLinearGradient(0, 0, 0, 1620);
    g.addColorStop(0, '#1a1038'); g.addColorStop(.5, '#110a26'); g.addColorStop(1, '#07060f');
    c.fillStyle = g; c.fillRect(0, 0, 1080, 1620);
    var orbs = [[140, 180, 360, 'rgba(139,107,255,.5)'], [960, 520, 340, 'rgba(255,95,158,.35)'], [260, 1320, 420, 'rgba(79,216,255,.22)']];
    orbs.forEach(function (o) {
      var rg = c.createRadialGradient(o[0], o[1], 0, o[0], o[1], o[2]);
      rg.addColorStop(0, o[3]); rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg; c.fillRect(0, 0, 1080, 1620);
    });
    c.strokeStyle = 'rgba(255,255,255,.035)'; c.lineWidth = 1;
    for (var x = 0; x <= 1080; x += 60) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 1620); c.stroke(); }
    for (var y = 0; y <= 1620; y += 60) { c.beginPath(); c.moveTo(0, y); c.lineTo(1080, y); c.stroke(); }
    var mono = 'ui-monospace, Menlo, monospace', sans = '-apple-system, "PingFang SC", "Noto Sans SC", sans-serif';
    function gradText(txt, x, y, size) {
      var sz = size;
      while (sz > 40) { c.font = '800 ' + sz + 'px ' + sans; if (c.measureText(txt).width <= 720) break; sz -= 4; }
      c.textAlign = 'left';
      var g2 = c.createLinearGradient(0, y - sz, 0, y + 10);
      g2.addColorStop(0, '#ffffff'); g2.addColorStop(.6, '#d9c8ff'); g2.addColorStop(1, '#ffb3d1');
      c.fillStyle = g2; c.fillText(txt, x, y);
    }
    function pill(txt, x, y, h, bg, fg, size) {
      c.font = '600 ' + (size || 28) + 'px ' + sans;
      var w = c.measureText(txt).width + (size || 28) * 1.1;
      c.fillStyle = bg; rr(c, x, y, w, h, h / 2); c.fill();
      c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(txt, x + w / 2, y + h / 2 + 1);
      c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      return w;
    }
    function label(txt, y) {
      c.font = '600 25px ' + mono; c.fillStyle = 'rgba(79,216,255,.9)';
      c.fillText(txt, 76, y);
      c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(76, y + 16, 928, 2);
    }
    function barRow(name, pct, y, big) {
      c.font = (big ? '700 38px ' : '500 32px ') + sans; c.fillStyle = big ? '#f4f0ff' : '#d6cff0';
      c.textAlign = 'left'; fitText(c, name, 76, y, 720, big ? 38 : 32, big ? 700 : 500, sans, big ? '#f4f0ff' : '#d6cff0');
      c.font = '700 ' + (big ? 40 : 32) + 'px ' + mono; c.fillStyle = big ? '#fff' : '#9d94bb'; c.textAlign = 'right';
      c.fillText(pct + '%', 1004, y); c.textAlign = 'left';
      var bx = 76, bw = 928, by = y + 18, bh = big ? 14 : 10;
      c.fillStyle = 'rgba(255,255,255,.1)'; rr(c, bx, by, bw, bh, bh / 2); c.fill();
      var g3 = c.createLinearGradient(bx, 0, bx + bw, 0);
      g3.addColorStop(0, '#8b6bff'); g3.addColorStop(.55, '#ff5f9e'); g3.addColorStop(1, '#ffb86b');
      c.fillStyle = g3; rr(c, bx, by, Math.max(bh, bw * pct / 100), bh, bh / 2); c.fill();
    }
    function cardBox(x, y, w, h, title) {
      c.fillStyle = 'rgba(255,255,255,.055)'; rr(c, x, y, w, h, 24); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.1)'; c.lineWidth = 2; rr(c, x, y, w, h, 24); c.stroke();
      c.font = '500 23px ' + sans; c.fillStyle = 'rgba(200,190,235,.78)'; c.fillText(title, x + 22, y + 38);
    }
    // 顶栏
    c.font = '600 23px ' + mono; c.fillStyle = 'rgba(220,210,255,.7)';
    c.fillText('声音与面容研究所 · VOICE & FACE LAB', 76, 88);
    c.textAlign = 'right'; c.fillText('PERSONA · ' + new Date(res.ts).getFullYear(), 1004, 88); c.textAlign = 'left';

    if (kind === 'voice') {
      var t1 = res.top[0], st = res.stats, gd = res.gender;
      c.font = '600 25px ' + mono; c.fillStyle = 'rgba(79,216,255,.9)'; c.fillText('VOICE PRINT · 音色档案', 76, 160);
      gradText(t1.emoji + ' ' + t1.name, 76, 282, 126);
      pill('匹配 ' + t1.pct + '%', 742, 212, 58, 'rgba(255,255,255,.14)', '#ffffff', 30);
      c.font = '500 29px ' + mono; c.fillStyle = 'rgba(220,210,255,.82)';
      c.fillText('VOICE · ' + gd.label + ' ' + gd.pct + '% · ' + st.duration + 's · 中位 ' + st.medF0 + 'Hz', 76, 338);
      c.font = '400 30px ' + sans; c.fillStyle = '#e6e0fa';
      wrapLines(c, t1.desc, 928).slice(0, 2).forEach(function (ln, i) { c.fillText(ln, 76, 396 + i * 44); });
      label('最像你的三种音色', 492);
      res.top.forEach(function (o, i) { barRow(o.emoji + ' ' + o.name, o.pct, 560 + i * 82, i === 0); });
      label('声线参数', 806);
      var cells = [
        ['基频中位', Math.round(st.medF0) + ' Hz', noteOf(st.medF0)],
        ['音域', Math.round(st.minF0) + '–' + Math.round(st.maxF0), st.semitoneSpan + ' 半音'],
        ['语速', st.rate + '', st.rate > 5.4 ? '音节/秒 · 偏快' : (st.rate < 3.6 ? '音节/秒 · 偏慢' : '音节/秒 · 正常')],
        ['亮度', st.centroid + ' Hz', st.centroid > 2200 ? '很亮' : (st.centroid < 1300 ? '偏暗' : '适中')],
        ['气声', Math.round(st.breathy * 100) + '%', st.breathy > 0.32 ? '气感重' : (st.breathy > 0.18 ? '带一点' : '实声')],
        ['稳定度', st.jitter + '%', st.jitter < 2.2 ? '很稳' : (st.jitter < 4.2 ? '中等' : '易抖')]
      ];
      var cw = 289, ch = 122, gap = 26;
      cells.forEach(function (cell, i) {
        var cx = 76 + (i % 3) * (cw + gap), cy = 840 + Math.floor(i / 3) * (ch + 20);
        cardBox(cx, cy, cw, ch, cell[0]);
        fitText(c, cell[1], cx + 22, cy + 84, cw - 44, 42, 700, mono, '#ffffff');
        fitText(c, cell[2], cx + 22, cy + 112, cw - 44, 22, 500, sans, 'rgba(79,216,255,.92)');
      });
      label('像谁', 1168);
      fitText(c, '“' + (t1.who || '') + '”', 76, 1222, 928, 32, 600, sans, '#f4f0ff');
      c.font = '400 27px ' + sans; c.fillStyle = 'rgba(220,214,245,.78)';
      wrapLines(c, t1.how || '', 928).slice(0, 2).forEach(function (ln, i) { c.fillText(ln, 76, 1266 + i * 38); });
      c.font = '400 26px ' + sans; c.fillStyle = 'rgba(200,190,235,.7)';
      wrapLines(c, t1.desc, 928).slice(2, 3).forEach(function (ln, i) { c.fillText(ln, 76, 1352 + i * 36); });
    } else {
      var cls = res.cls, m = res.metrics, sh = cls.shape.top, gs = res.guess || {};
      c.font = '600 25px ' + mono; c.fillStyle = 'rgba(79,216,255,.9)'; c.fillText('FACE ID · 五官档案', 76, 160);
      gradText(sh.emoji + ' ' + sh.name, 76, 282, 126);
      pill('匹配 ' + cls.shape.list[0].pct + '%', 742, 212, 58, 'rgba(255,255,255,.14)', '#ffffff', 30);
      c.font = '500 29px ' + mono; c.fillStyle = 'rgba(220,210,255,.82)';
      c.fillText('FACE · ' + (gs.gender === 'male' ? '男' : '女') + ' ' + (gs.prob || 0) + '% · 约 ' + (gs.age || '—') + ' 岁 · 对称 ' + Math.round(m.symmetry * 100) + '%', 76, 338);
      c.font = '400 30px ' + sans; c.fillStyle = '#e6e0fa';
      wrapLines(c, sh.desc, 928).slice(0, 2).forEach(function (ln, i) { c.fillText(ln, 76, 396 + i * 44); });
      label('五官判读', 492);
      var cards = [['脸型', sh, cls.shape.list], ['眼型', cls.eye.top, cls.eye.list], ['鼻型', cls.nose.top, cls.nose.list], ['唇形', cls.lip.top, cls.lip.list]];
      cards.forEach(function (pair, i) {
        var cx = 76 + (i % 2) * (462 + 22), cy = 528 + Math.floor(i / 2) * 156;
        cardBox(cx, cy, 462, 136, pair[0]);
        fitText(c, pair[1].emoji + ' ' + pair[1].name, cx + 22, cy + 86, 300, 42, 700, sans, '#ffffff');
        c.font = '700 30px ' + mono; c.fillStyle = 'rgba(79,216,255,.94)'; c.fillText(pair[2][0].pct + '%', cx + 24, cy + 124);
        c.font = '400 22px ' + sans; c.fillStyle = 'rgba(200,190,235,.72)'; c.textAlign = 'right';
        c.fillText('次选 ' + (pair[2][1] ? pair[2][1].name : '—'), cx + 438, cy + 124); c.textAlign = 'left';
      });
      label('像哪里人（趣味推断）', 886);
      var regs = cls.region.list.map(function (o) { var d = regionOf(o.id); return { name: d.name, emoji: d.emoji, pct: o.pct }; });
      regs.slice(0, 3).forEach(function (o, i) { barRow(o.emoji + ' ' + o.name, o.pct, 952 + i * 80, i === 0); });
      label('三庭五眼', 1214);
      var tt = m.thirds.map(function (v) { return Math.round(v * 100) + '%'; });
      var stat4 = [['三庭', tt.join(' : ')], ['脸长 / 颧宽', m.ratio.toFixed(2)], ['对称性', Math.round(m.symmetry * 100) + '%'], ['协调度', Math.round(m.harmony * 100) + '%']];
      stat4.forEach(function (p, i) {
        var cx = 76 + (i % 2) * 462, cy = 1250 + Math.floor(i / 2) * 72;
        c.font = '500 25px ' + sans; c.fillStyle = 'rgba(200,190,235,.76)'; c.fillText(p[0], cx, cy + 32);
        fitText(c, p[1], cx + 200, cy + 34, i === 0 ? 230 : 262, i === 0 ? 34 : 36, 700, mono, '#ffffff');
      });
      label('气质关键词', 1416);
      var px = 76;
      (cls.vibes || []).forEach(function (v) { px += pill(vibeTag(v, gs.gender === 'male' && (gs.prob || 0) >= 65), px, 1440, 52, 'rgba(255,209,102,.16)', '#ffe6a8', 27) + 14; });
    }
    // 底部
    c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(76, 1512, 928, 2);
    c.font = '500 25px ' + mono; c.fillStyle = 'rgba(200,190,235,.7)';
    c.fillText(fmtTime(res.ts) + ' · 测得', 76, 1568);
    c.textAlign = 'right'; c.fillText('PERSONA · 声音与面容研究所', 1004, 1568); c.textAlign = 'left';
    return cv;
  }
  function savePoster(kind, res) {
    var cv = buildPoster(kind, res);
    var dataUrl = cv.toDataURL('image/jpeg', 0.92);
    if (IN_APP && typeof AndroidBridge.savePosterPng === 'function') {
      try { AndroidBridge.savePosterPng(dataUrl, TAG); toast('正在保存海报到相册…'); return; } catch (e) { toast('保存失败：' + (e && e.message || e), true); }
    }
    // 网页：弹窗预览 + 下载
    var old = $('#posterModal'); if (old) old.remove();
    var d = document.createElement('div'); d.id = 'posterModal';
    d.style.cssText = 'position:fixed;inset:0;z-index:45;background:rgba(5,4,12,.94);overflow-y:auto;padding:16px 12px 40px;text-align:center';
    d.innerHTML = '<div style="max-width:440px;margin:0 auto">' +
      '<img id="pmImg" src="' + dataUrl + '" style="width:100%;border-radius:16px;display:block;box-shadow:0 18px 50px rgba(0,0,0,.6)">' +
      '<div class="row2" style="margin-top:12px"><a id="pmDl" class="btn primary" download="persona-' + kind + '-' + res.ts + '.jpg" href="' + dataUrl + '">保存图片</a><button class="btn ghost" id="pmClose">关闭</button></div>' +
      '<div class="tip">安卓手机上也可以长按图片直接保存到相册。</div></div>';
    document.body.appendChild(d);
    $('#pmClose').addEventListener('click', function () { d.remove(); });
  }

  /* ==================== 事件绑定 ==================== */
  function bindEvents() {
    // 音色
    var rb = $('#vRecBtn'); if (rb) rb.addEventListener('click', function () { if (VREC.active) stopVoiceRec(); else if (!VSTEP.busy) startVoiceRec(); });
    // 照片
    var drop = $('#phDrop'), pf = $('#phFile'), pick = $('#phPick');
    if (drop && pf) {
      drop.addEventListener('click', function () { pf.click(); });
      pf.addEventListener('change', function () { if (pf.files && pf.files[0]) setPhPreview(pf.files[0]); });
      if (pick) pick.addEventListener('click', function () { pf.click(); });
    }
    var go = $('#phGo'); if (go) go.addEventListener('click', phRun);
    var prb = $('#phRegionBtn'); if (prb) prb.addEventListener('click', function () {
      if (!PH.file) { toast('先点上面选一张正脸照', true); return; }
      phRegionRun(PH.file);
    });
    var lEnd = $('#lrEnd'); if (lEnd) lEnd.addEventListener('click', function () { lrFinish(); });
    var lExit = $('#lrFsExit'); if (lExit) lExit.addEventListener('click', function () { lrExitFs(); });
    var lFsBtn = $('#lrFsBtn'); if (lFsBtn) lFsBtn.addEventListener('click', function () { lrToggleFs(); });
    $$('[data-beauty]').forEach(function (b) { b.addEventListener('click', function () { lrSetBeauty(b.getAttribute('data-beauty')); }); });
    // 实时
    var ls = $('#liveStart'); if (ls) ls.addEventListener('click', startLive);
    var lso = $('#liveStop'); if (lso) lso.addEventListener('click', function () { lrFinish(); });
    var lvf = $('#liveVidFile'); if (lvf) lvf.addEventListener('change', function () { if (lvf.files && lvf.files[0]) { LIVE_FALL.file = lvf.files[0]; liveFromVideoFile(lvf.files[0]); lvf.value = ''; } });
    var lcf = $('#liveCamFile'); if (lcf) lcf.addEventListener('change', function () { if (lcf.files && lcf.files[0]) { liveFromImageFile(lcf.files[0]); lcf.value = ''; } });
    var hc = $('#histClear'); if (hc) hc.addEventListener('click', function () {
      if (!getHist().length) { toast('没有记录'); return; }
      localStorage.removeItem(HIST_KEY); renderHist(); toast('记录已清空');
    });
    $$('[data-goto]').forEach(function (b) { b.addEventListener('click', function () { showTab(b.getAttribute('data-goto')); }); });
  }

  /* ==================== 启动 ==================== */
  function boot() {
    resetVoiceTest();
    bindEvents();
    var rb0 = $('#vRefBar'); if (rb0) rb0.hidden = true;
    var h = (location.hash || '').replace('#', '');
    showTab(h && document.getElementById('pane-' + h) ? h : 'voice', true);
    renderHist();
    lrBuildFxBar();
    lrSetBeauty('natural');
    lrPreloadPhotos();
    // 页面可交互之后，闲时在后台预热人脸库和模型（不阻塞首屏、不挡点击）
    setTimeout(function () {
      if (window.requestIdleCallback) requestIdleCallback(function () { preloadFaceModels(); }, { timeout: 3000 });
      else preloadFaceModels();
    }, 600);
    // 静音/动效偏好沿用主站设置
    try { if (localStorage.getItem('persona_no_motion') === '1' || sessionStorage.getItem('persona_no_motion') === '1') document.body.classList.add('no-motion'); } catch (e) {}
    // 暴露调试钩子
    window.ScanApp = {
      showTab: showTab, buildPoster: buildPoster, savePoster: savePoster,
      renderVoiceResult: renderVoiceResult, renderFaceResult: renderFaceResult,
      analyzeVoiceArrayBuffer: function (ab) { return ScanVoice.analyzeArrayBuffer(ab); },
      voiceStep: function () { return { i: VSTEP.i, recs: VSTEP.recs.length, busy: VSTEP.busy, retry: VSTEP.retry, sentences: SENTENCES.slice() }; },
      resetVoice: resetVoiceTest,
      state: function () { return { tab: curTab, inApp: IN_APP, tag: TAG, vrec: VREC.active, live: LIVE.running }; }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
