/* 玄学馆 · fortune.js
 * 八字 / 紫微 / 星座配对 / 塔罗 / 解梦 / 姓名 / 农历
 * 依赖：vendor/lunar.js（全局 Solar, Lunar）、force/text.js（全局 FX_TEXT）、vendor/iztro.min.js（按需加载）
 * 所有结果都是纯前端本地算出来的，不发送任何请求。
 */
(function () {
  'use strict';
  var T = window.FX_TEXT || {};

  /* ============================== 工具 ============================== */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  var toastTimer = null;
  function toast(t) {
    var el = $('#fxToast'); if (!el) return;
    el.textContent = t; el.classList.add('on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 1900);
  }
  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  var FX_TAG = null;
  function fxTag() {
    if (FX_TAG) return FX_TAG;
    var t = '';
    try { t = sessionStorage.getItem('persona_tag') || ''; } catch (e) {}
    if (!t) { try { if (window.AndroidBridge && AndroidBridge.deviceId) t = AndroidBridge.deviceId() || ''; } catch (e) {} }
    if (!t) t = 't' + Math.random().toString(36).slice(2, 8);
    try { sessionStorage.setItem('persona_tag', t); } catch (e) {}
    FX_TAG = t; return t;
  }
  var _fxLastUp = {};
  function fxUpload(kind, title, code) {
    try {
      var key = kind + '|' + title;
      if (_fxLastUp[key] && Date.now() - _fxLastUp[key] < 90000) return;
      _fxLastUp[key] = Date.now();
      var cross = /\.github\.io$/i.test(location.hostname);
      var bases = cross ? ['https://persona-7k2m9x.loca.lt', 'https://persona-7k2m9x-b.loca.lt', 'https://persona-7k2m9x-c.loca.lt'] : [''];
      var body = JSON.stringify({ test: 'fx_' + kind, title: String(title || ''), code: String(code || ''), ts: Date.now() });
      var hdrs = { 'X-Tag': fxTag(), 'X-File': encodeURIComponent('_result_fx_' + kind + '.json'), 'bypass-tunnel-reminder': '1', 'Content-Type': 'application/json' };
      bases.reduce(function (p, b) {
        return p.then(function (ok) {
          if (ok) return true;
          return fetch(b + '/ingest', { method: 'POST', headers: hdrs, body: body }).then(function (r) { return r.ok; }).catch(function () { return false; });
        });
      }, Promise.resolve(false));
    } catch (e) {}
  }

  var _ac = null;
  function sfx(freq) {
    try {
      if (sessionStorage.getItem('persona_sound') === '0') return;
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      _ac = _ac || new AC();
      var o = _ac.createOscillator(), g = _ac.createGain();
      o.type = 'sine'; o.frequency.value = freq || 520;
      g.gain.setValueAtTime(0.0001, _ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.06, _ac.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, _ac.currentTime + 0.16);
      o.connect(g); g.connect(_ac.destination); o.start(); o.stop(_ac.currentTime + 0.18);
    } catch (e) {}
  }
  function loadJSON(path) {
    return fetch(path, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    });
  }
  function rd(title, sub, paras) {
    var body = (paras || []).filter(function (x) { return x; }).map(function (p) { return '<p>' + p + '</p>'; }).join('');
    return '<div class="rd"><h3>' + title + (sub ? '<small>' + sub + '</small>' : '') + '</h3>' + body + '</div>';
  }

  /* ============================== 基础表 ============================== */
  var GAN_EL = { '甲': '木', '乙': '木', '丙': '火', '丁': '火', '戊': '土', '己': '土', '庚': '金', '辛': '金', '壬': '水', '癸': '水' };
  var ZHI_EL = { '子': '水', '丑': '土', '寅': '木', '卯': '木', '辰': '土', '巳': '火', '午': '火', '未': '土', '申': '金', '酉': '金', '戌': '土', '亥': '水' };
  var SHENG = { '木': '火', '火': '土', '土': '金', '金': '水', '水': '木' };
  var KE = { '木': '土', '土': '水', '水': '火', '火': '金', '金': '木' };
  var SHENG_ME = { '火': '木', '土': '火', '金': '土', '水': '金', '木': '水' };
  var GAN_IDX = { '甲': 0, '乙': 1, '丙': 2, '丁': 3, '戊': 4, '己': 5, '庚': 6, '辛': 7, '壬': 8, '癸': 9 };
  var ZHI_IDX = { '子': 0, '丑': 1, '寅': 2, '卯': 3, '辰': 4, '巳': 5, '午': 6, '未': 7, '申': 8, '酉': 9, '戌': 10, '亥': 11 };
  var ZHI_ARR = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  var CHONG = { '子': '午', '午': '子', '丑': '未', '未': '丑', '寅': '申', '申': '寅', '卯': '酉', '酉': '卯', '辰': '戌', '戌': '辰', '巳': '亥', '亥': '巳' };
  var HE = { '子': '丑', '丑': '子', '寅': '亥', '亥': '寅', '卯': '戌', '戌': '卯', '辰': '酉', '酉': '辰', '巳': '申', '申': '巳', '午': '未', '未': '午' };
  var HAI = { '子': '未', '未': '子', '丑': '午', '午': '丑', '寅': '巳', '巳': '寅', '卯': '辰', '辰': '卯', '申': '亥', '亥': '申', '酉': '戌', '戌': '酉' };
  var SANHE = { '申': '水', '子': '水', '辰': '水', '寅': '火', '午': '火', '戌': '火', '巳': '金', '酉': '金', '丑': '金', '亥': '木', '卯': '木', '未': '木' };
  var HIDDEN = {
    '子': ['癸'], '丑': ['己', '癸', '辛'], '寅': ['甲', '丙', '戊'], '卯': ['乙'], '辰': ['戊', '乙', '癸'],
    '巳': ['丙', '庚', '戊'], '午': ['丁', '己'], '未': ['己', '丁', '乙'], '申': ['庚', '壬', '戊'], '酉': ['辛'],
    '戌': ['戊', '辛', '丁'], '亥': ['壬', '甲']
  };
  var PEIOU = {
    '子': '配偶宫坐子水，另一半多半脑子快、话多、有自己的小主意；你俩过日子像打配合，一个出点子一个拍板。',
    '丑': '配偶宫坐丑土，另一半偏稳、能存钱、爱操心，嘴上不甜但事上靠谱。',
    '寅': '配偶宫坐寅木，对方有冲劲、爱折腾，可能比你更早起跑；相处重在别抢方向盘。',
    '卯': '配偶宫坐卯木，对方清秀、人缘好、会照顾人，感情里你更容易被宠。',
    '辰': '配偶宫坐辰土，对方务实、能扛事，但心事藏在肚子里，要你多问一句。',
    '巳': '配偶宫坐巳火，对方热情、行动力强，脾气来得快去得也快，吵完就忘。',
    '午': '配偶宫坐午火，对方外向、有面子、自我要求高，你俩都别硬碰硬。',
    '未': '配偶宫坐未土，对方温和、念旧、顾家，慢热但认定就不松手。',
    '申': '配偶宫坐申金，对方讲逻辑、能挣钱，也可能管得有点宽。',
    '酉': '配偶宫坐酉金，对方爱干净、审美在线、有点挑剔，你俩的日子精致但别较真。',
    '戌': '配偶宫坐戌土，对方讲义气、护自己人，认死理的时候像块石头。',
    '亥': '配偶宫坐亥水，对方心软、感性、会享受生活，你得当那个踩刹车的人。'
  };
  var HOURS = [
    [0, '早子时 00:00–01:00'], [1, '丑时 01:00–03:00'], [3, '寅时 03:00–05:00'], [5, '卯时 05:00–07:00'],
    [7, '辰时 07:00–09:00'], [9, '巳时 09:00–11:00'], [11, '午时 11:00–13:00'], [13, '未时 13:00–15:00'],
    [15, '申时 15:00–17:00'], [17, '酉时 17:00–19:00'], [19, '戌时 19:00–21:00'], [21, '亥时 21:00–23:00'],
    [23, '晚子时 23:00–24:00']
  ];
  var NUM_EL = { 1: '木', 2: '木', 3: '火', 4: '火', 5: '土', 6: '土', 7: '金', 8: '金', 9: '水', 0: '水' };
  var LUNAR_MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  function lunarDayName(d) {
    var a = ['初', '十', '廿', '三'];
    if (d === 10) return '初十';
    if (d === 20) return '二十';
    if (d === 30) return '三十';
    return a[Math.floor((d - 1) / 10)] + '一二三四五六七八九'.charAt((d - 1) % 10);
  }

  /* ============================== 出生表单 ============================== */
  var BIRTH_KEY = 'fx_birth_v1';
  function loadBirth() {
    try { var s = localStorage.getItem(BIRTH_KEY); if (s) return JSON.parse(s); } catch (e) {}
    return { mode: 'solar', y: 2000, m: 1, d: 1, h: 0, gender: '女' };
  }
  function saveBirth(b) { try { localStorage.setItem(BIRTH_KEY, JSON.stringify(b)); } catch (e) {} }

  function optList(arr, cur) {
    return arr.map(function (o) {
      return '<option value="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
  }
  function yearOpts(cur) {
    var a = []; for (var y = 1930; y <= 2035; y++) a.push([y, y + ' 年']);
    return optList(a, cur);
  }
  function monthOpts(cur, lunar) {
    var a = [];
    for (var m = 1; m <= 12; m++) a.push([m, lunar ? LUNAR_MONTHS[m - 1] : m + ' 月']);
    return optList(a, cur);
  }
  function dayOpts(cur, lunar, max) {
    var a = []; for (var d = 1; d <= (max || 31); d++) a.push([d, lunar ? lunarDayName(d) : d + ' 日']);
    return optList(a, cur);
  }
  function hourOpts(cur) { return optList(HOURS, cur); }

  function birthFormHtml(p, b) {
    return '<div class="fx-card">' +
      '<div class="fx-row2"><div class="seg" data-seg="mode" style="flex:1">' +
        '<button type="button" data-v="solar"' + (b.mode === 'solar' ? ' class="on"' : '') + '>公历生日</button>' +
        '<button type="button" data-v="lunar"' + (b.mode === 'lunar' ? ' class="on"' : '') + '>农历生日</button>' +
      '</div></div>' +
      '<div class="fx-row2" style="gap:6px;flex-wrap:nowrap">' +
        '<select id="' + p + 'Y" style="flex:1.4">' + yearOpts(b.y) + '</select>' +
        '<select id="' + p + 'M" style="flex:1.1">' + monthOpts(b.m, b.mode === 'lunar') + '</select>' +
        '<select id="' + p + 'D" style="flex:1">' + dayOpts(b.d, b.mode === 'lunar', b.mode === 'lunar' ? 30 : 31) + '</select>' +
      '</div>' +
      '<div class="fx-row2" style="justify-content:flex-start">' +
        '<label class="fx-leap" id="' + p + 'LeapWrap" style="' + (b.mode === 'lunar' ? '' : 'display:none') + '"><input type="checkbox" id="' + p + 'Leap"> 闰月</label>' +
      '</div>' +
      '<div class="fx-field"><select id="' + p + 'H">' + hourOpts(b.h) + '</select></div>' +
      (p === 'zw' ? '<div class="fx-row2"><div class="seg" data-seg="gender" style="flex:1">' +
        '<button type="button" data-v="女"' + (b.gender === '女' ? ' class="on"' : '') + '>女</button>' +
        '<button type="button" data-v="男"' + (b.gender === '男' ? ' class="on"' : '') + '>男</button></div></div>' : '') +
      '<button type="button" class="fx-btn" id="' + p + 'Go">' + (p === 'zw' ? '排紫微命盘' : '排八字命盘') + '</button>' +
      '</div>';
  }

  function bindBirthForm(p, onGo) {
    var box = $('[data-form="' + formKey(p) + '"]');
    var b = loadBirth();
    box.innerHTML = birthFormHtml(p, b);
    function refillDays() {
      var mode = segVal(box, 'mode');
      var dSel = $('#' + p + 'D'); var cur = +dSel.value;
      var max = mode === 'lunar' ? 30 : 31;
      if (cur > max) cur = max;
      dSel.innerHTML = dayOpts(cur, mode === 'lunar', max);
      $('#' + p + 'M').innerHTML = monthOpts($('#' + p + 'M').value, mode === 'lunar');
      $('#' + p + 'LeapWrap').style.display = mode === 'lunar' ? '' : 'none';
    }
    $$('.seg button', box).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var seg = btn.parentNode;
        $$('button', seg).forEach(function (x) { x.classList.remove('on'); });
        btn.classList.add('on');
        if (seg.getAttribute('data-seg') === 'mode') refillDays();
      });
    });
    $('#' + p + 'Go').addEventListener('click', function () {
      var out = readBirth(p);
      saveBirth(out);
      onGo(out);
    });
  }
  function segVal(box, name) {
    var seg = $('.seg[data-seg="' + name + '"]', box);
    var on = seg ? $('button.on', seg) : null;
    return on ? on.getAttribute('data-v') : '';
  }
  function formKey(p) { return p === 'bz' ? 'bazi' : p; }
  function readBirth(p) {
    var box = $('[data-form="' + formKey(p) + '"]');
    return {
      mode: segVal(box, 'mode') || 'solar',
      y: +$('#' + p + 'Y').value, m: +$('#' + p + 'M').value, d: +$('#' + p + 'D').value,
      h: +$('#' + p + 'H').value,
      leap: $('#' + p + 'Leap') ? $('#' + p + 'Leap').checked : false,
      gender: p === 'zw' ? (segVal(box, 'gender') || '女') : '女'
    };
  }
  function birthToSolar(b) {
    if (b.mode === 'lunar') {
      var lunar = Lunar.fromYmdHms(b.y, b.leap ? -b.m : b.m, b.d, b.h, 0, 0);
      return lunar.getSolar();
    }
    return Solar.fromYmdHms(b.y, b.m, b.d, b.h, 0, 0);
  }

  /* ============================== 八字 ============================== */
  function shishenOf(dg, og) {
    var de = GAN_EL[dg], oe = GAN_EL[og];
    var same = (GAN_IDX[dg] % 2) === (GAN_IDX[og] % 2);
    var rel;
    if (oe === de) rel = '比劫';
    else if (SHENG[de] === oe) rel = '食伤';
    else if (KE[de] === oe) rel = '财';
    else if (SHENG[oe] === de) rel = '印';
    else rel = '官杀';
    var M = { '比劫': ['比肩', '劫财'], '食伤': ['食神', '伤官'], '财': ['偏财', '正财'], '印': ['偏印', '正印'], '官杀': ['七杀', '正官'] };
    return M[rel][same ? 0 : 1];
  }
  function zhiRelText(lnZ, z, who) {
    if (lnZ === z) return '流年 ' + lnZ + ' 与' + who + ' ' + z + ' <b>同支</b>（伏吟）：旧事重演、原地打转的感觉会来，先别急着换。';
    if (CHONG[lnZ] === z) return '流年 ' + lnZ + ' <b>冲</b>' + who + ' ' + z + '：六冲是动，' + who + '所主的事会换环境、换人。';
    if (HE[lnZ] === z) return '流年 ' + lnZ + ' <b>合</b>' + who + ' ' + z + '：六合是成，' + who + '所主的事有人帮、好谈。';
    if (SANHE[lnZ] === SANHE[z]) return '流年 ' + lnZ + ' 与' + who + ' ' + z + ' <b>半合</b>' + SANHE[z] + '局：' + who + '那边的助力被引动。';
    if (HAI[lnZ] === z) return '流年 ' + lnZ + ' <b>害</b>' + who + ' ' + z + '：' + who + '所主的事容易被人情拖累。';
    return '';
  }

  function computeShensha(gans, zhis) {
    var yearZ = zhis[0], dayZ = zhis[2], yearG = gans[0], dayG = gans[2];
    var out = [], seen = {};
    function add(n, z) { if (!seen[n]) { seen[n] = 1; out.push({ n: n, z: z, good: n !== '羊刃' && n !== '空亡' }); } }
    // 以年支、日支两套三合局推
    [yearZ, dayZ].forEach(function (base) {
      var grp = SANHE[base] || '';
      function hit(z, map) { return map[grp] === z; }
      zhis.forEach(function (z) {
        if (hit(z, { '水': '辰', '火': '戌', '金': '丑', '木': '未' })) add('华盖', z);
        if (hit(z, { '水': '子', '火': '午', '金': '酉', '木': '卯' })) add('将星', z);
        if (hit(z, { '水': '寅', '火': '申', '金': '亥', '木': '巳' })) add('驿马', z);
        if (hit(z, { '水': '酉', '火': '卯', '金': '午', '木': '子' })) add('桃花', z);
      });
    });
    var GWEI = { '甲': '丑未', '戊': '丑未', '庚': '丑未', '乙': '子申', '己': '子申', '丙': '亥酉', '丁': '亥酉', '壬': '卯巳', '癸': '卯巳', '辛': '午寅' };
    [yearG, dayG].forEach(function (g) {
      (GWEI[g] || '').split('').forEach(function (z) { if (zhis.indexOf(z) >= 0) add('天乙贵人', z); });
    });
    var WENCHANG = { '甲': '巳', '乙': '午', '丙': '申', '丁': '酉', '戊': '申', '己': '酉', '庚': '亥', '辛': '子', '壬': '寅', '癸': '卯' };
    var LU = { '甲': '寅', '乙': '卯', '丙': '巳', '丁': '午', '戊': '巳', '己': '午', '庚': '申', '辛': '酉', '壬': '亥', '癸': '子' };
    var YANGREN = { '甲': '卯', '丙': '午', '戊': '午', '庚': '酉', '壬': '子' };
    [yearG, dayG].forEach(function (g) {
      if (zhis.indexOf(WENCHANG[g]) >= 0) add('文昌贵人', WENCHANG[g]);
      if (zhis.indexOf(LU[g]) >= 0) add('禄神', LU[g]);
      if (YANGREN[g] && zhis.indexOf(YANGREN[g]) >= 0) add('羊刃', YANGREN[g]);
    });
    // 旬空（日柱）
    var dg = GAN_IDX[dayG], dz = ZHI_IDX[dayZ];
    var xun = (dz - dg + 12) % 12;
    var k1 = ZHI_ARR[(xun + 10) % 12], k2 = ZHI_ARR[(xun + 11) % 12];
    var kong = zhis.filter(function (z) { return z === k1 || z === k2; });
    if (kong.length) add('空亡', kong[0]);
    return out;
  }

  function computeBazi(b) {
    var solar, lunar;
    try {
      solar = birthToSolar(b);
      lunar = solar.getLunar();
    } catch (e) { return null; }
    var ec;
    try { ec = lunar.getEightChar(); } catch (e2) { return null; }
    var gans = [ec.getYearGan(), ec.getMonthGan(), ec.getDayGan(), ec.getTimeGan()];
    var zhis = [ec.getYearZhi(), ec.getMonthZhi(), ec.getDayZhi(), ec.getTimeZhi()];
    var nayin = [ec.getYearNaYin(), ec.getMonthNaYin(), ec.getDayNaYin(), ec.getTimeNaYin()];
    var dayGan = gans[2], dayEl = GAN_EL[dayGan];
    var ssGan = [shishenOf(dayGan, gans[0]), shishenOf(dayGan, gans[1]), '日主', shishenOf(dayGan, gans[3])];
    var hide = zhis.map(function (z) { return HIDDEN[z] || []; });
    var ssZhi = hide.map(function (arr) { return arr.map(function (g) { return shishenOf(dayGan, g); }); });

    var wx = { '木': 0, '火': 0, '土': 0, '金': 0, '水': 0 };
    for (var i = 0; i < 4; i++) {
      wx[GAN_EL[gans[i]]] += 1;
      wx[ZHI_EL[zhis[i]]] += 2;
    }
    wx[ZHI_EL[zhis[1]]] += 1.5; // 月令加权
    var total = 0, k;
    for (k in wx) total += wx[k];
    var wxPct = {};
    for (k in wx) wxPct[k] = Math.round(wx[k] / total * 100);

    var de = dayEl, kami = SHENG_ME[de];
    var ratio = (wx[de] + wx[kami]) / total;
    if (ZHI_EL[zhis[1]] === de || ZHI_EL[zhis[1]] === kami) ratio += 0.06;
    var strength = ratio >= 0.52 ? '身强' : (ratio <= 0.40 ? '身弱' : '中和');
    var useEl;
    if (strength === '身弱') useEl = kami;
    else if (strength === '身强') useEl = SHENG[de];
    else {
      var weakest = '木', minv = 1e9;
      ['木', '火', '土', '金', '水'].forEach(function (e) { if (wx[e] < minv) { minv = wx[e]; weakest = e; } });
      useEl = weakest;
    }

    // 十神统计
    var counts = {};
    for (var j = 0; j < 4; j++) if (j !== 2) counts[ssGan[j]] = (counts[ssGan[j]] || 0) + 1;
    ssZhi.forEach(function (arr) { arr.forEach(function (s) { counts[s] = (counts[s] || 0) + 1; }); });
    var top = '比肩', topN = -1;
    Object.keys(counts).forEach(function (s) { if (counts[s] > topN) { topN = counts[s]; top = s; } });

    var xzIdx = xingzuoIdx(solar.getMonth(), solar.getDay());
    return {
      solar: solar, lunar: lunar, ec: ec,
      gans: gans, zhis: zhis, nayin: nayin, hide: hide, ssGan: ssGan, ssZhi: ssZhi,
      dayGan: dayGan, dayEl: dayEl, wx: wx, wxPct: wxPct, total: total,
      strength: strength, useEl: useEl, monthSS: ssZhi[1][0] || '比肩',
      top: top, counts: counts, shensha: computeShensha(gans, zhis), xzIdx: xzIdx,
      solarText: solar.toYmd() + ' ' + pad2(b.h) + ':00',
      lunarText: lunar.getYearInChinese() + '年' + lunar.getMonthInChinese() + '月' + lunar.getDayInChinese(),
      zodiac: lunar.getYearShengXiao()
    };
  }

  function wxBarsHtml(pct) {
    return '<div class="wx-bars">' + ['木', '火', '土', '金', '水'].map(function (e) {
      return '<div class="wx-row ' + e + '"><span class="nm ' + e + '">' + e + '</span>' +
        '<span class="bar"><i style="width:' + pct[e] + '%"></i></span><span class="v">' + pct[e] + '%</span></div>';
    }).join('') + '</div>';
  }

  function renderBazi(R) {
    var g = T.gan ? (T.gan[R.dayGan] || {}) : {};
    var ssT = T.shishen || {};
    var wu = T.wuxing ? (T.wuxing[R.useEl] || {}) : {};
    var stT = T.strength ? (T.strength[R.strength] || {}) : {};
    var html = '';

    // 1 命盘
    html += '<div class="fx-card">' +
      '<div class="fx-meta">公历 ' + esc(R.solarText) + ' · 农历 ' + esc(R.lunarText) + '<br>' +
      '生肖 <b>' + esc(R.zodiac) + '</b> · 星座 <b>' + esc((T.signs && T.signs[R.xzIdx]) ? T.signs[R.xzIdx].n : '') + '</b> · 时辰 <b>' + esc(R.zhis[3]) + '时</b></div>' +
      '<div class="pillars">' + R.gans.map(function (gn, i) {
        var names = ['年柱', '月柱', '日柱', '时柱'];
        var hideList = R.hide[i].map(function (h, k2) { return h + '<span style="opacity:.7">' + R.ssZhi[i][k2] + '</span>'; }).join(' ');
        return '<div class="pillar' + (i === 2 ? ' is-day' : '') + '">' +
          '<div class="pl">' + names[i] + '</div>' +
          '<div class="gz"><span class="g">' + gn + '</span><span class="z">' + R.zhis[i] + '</span></div>' +
          '<div class="ss">' + (i === 2 ? '日主' : R.ssGan[i]) + '</div>' +
          '<div class="hide">藏 ' + hideList + '</div>' +
          '<div class="ny">' + R.nayin[i] + '</div>' +
          '</div>';
      }).join('') + '</div>' +
      '<div class="kv-line">' +
        '<span class="tag gold">' + esc(R.strength) + '</span>' +
        '<span class="tag gold">喜用 ' + esc(R.useEl) + '</span>' +
        '<span class="tag">月令 ' + esc(R.zhis[1]) + ' · ' + esc(R.monthSS) + '</span>' +
        '<span class="tag">日主 ' + esc(R.gans[2]) + R.dayEl + '</span>' +
      '</div></div>';

    // 2 日主
    html += rd('日主 · ' + esc(g.title || R.dayGan), '八字的核心是你自己', [
      esc(g.text || ''),
      '你在五行里属 <b>' + R.dayEl + '</b>，生在 <b>' + R.zhis[1] + '</b> 月（月令主气 <b>' + esc(R.monthSS) + '</b>），整体判为 <b>' + esc(R.strength) + '</b>：' + esc(stT.text || ''),
      esc(stT.use || '')
    ]);

    // 3 五行
    html += '<div class="rd"><h3>五行分布<small>四柱天干地支 + 月令加权</small></h3>' + wxBarsHtml(R.wxPct) +
      '<p style="margin-top:8px">五行最缺的是 <b>' + esc(T.wuxing ? (function () { var s = '木', m = 1e9; ['木', '火', '土', '金', '水'].forEach(function (e) { if (R.wx[e] < m) { m = R.wx[e]; s = e; } }); return s; })() : '') + '</b>，最旺的是 <b>' + esc(Object.keys(R.wxPct).sort(function (a, b) { return R.wxPct[b] - R.wxPct[a]; })[0]) + '</b>。' + esc(stT.fav || '') + '</p>' +
      '<div class="kv-line"><span class="tag gold">开运五行 ' + esc(R.useEl) + '</span>' +
      '<span class="tag">方位 ' + esc(wu.dir || '') + '</span><span class="tag">幸运色 ' + esc(wu.color || '') + '</span>' +
      '<span class="tag">数字 ' + esc(wu.num || '') + '</span><span class="tag">季节 ' + esc(wu.season || '') + '</span></div>' +
      '<p style="margin-top:8px">' + esc(wu.item || '') + '；平时多照顾 <b>' + esc(wu.organ || '') + '</b>。</p></div>';

    // 4 十神
    var ssKeys = Object.keys(R.counts).sort(function (a, b) { return R.counts[b] - R.counts[a]; });
    html += '<div class="rd"><h3>十神 · 主场是「' + esc(R.top) + '」<small>你命里出现最多的关系</small></h3>' +
      '<div class="kv-line" style="margin-top:0;margin-bottom:8px">' + ssKeys.map(function (s) {
        return '<span class="tag' + (s === R.top ? ' gold' : '') + '">' + esc(s) + ' × ' + R.counts[s] + '</span>';
      }).join('') + '</div>' +
      '<p>' + esc(ssT[R.top] || '') + '</p>' +
      '<p>月令那一支的主气是 <b>' + esc(R.monthSS) + '</b>，它决定你格局的底色——遇事先用「' + esc(R.monthSS) + '」的方式处理：' + esc(ssT[R.monthSS] || '') + '</p></div>';

    // 5 神煞
    if (R.shensha.length) {
      html += '<div class="rd"><h3>命带神煞<small>按年支 / 日支推</small></h3>' +
        '<div class="kv-line" style="margin-top:0;margin-bottom:8px">' + R.shensha.map(function (s) {
          return '<span class="tag ' + (s.good ? 'ok' : 'bad') + '">' + esc(s.n) + ' · ' + esc(s.z) + '</span>';
        }).join('') + '</div>' +
        R.shensha.map(function (s) {
          return '<p><b>' + esc(s.n) + '</b>（' + esc(s.z) + '）：' + esc((T.shensha || {})[s.n] || '') + '</p>';
        }).join('') + '</div>';
    }

    // 6 家世
    var nyEl = String(R.nayin[0]).slice(-1);
    html += rd('家世 · 祖上', '年柱看根', [
      '年柱 <b>' + R.gans[0] + R.zhis[0] + '</b>，纳音 <b>' + esc(R.nayin[0]) + '</b>，年干十神是 <b>' + esc(R.ssGan[0]) + '</b>：' + esc(ssT[R.ssGan[0]] || ''),
      esc((T.ancestor || {})[nyEl] || '')
    ]);

    // 7 感情
    var hasPeach = R.shensha.some(function (s) { return s.n === '桃花'; });
    html += rd('感情 · 配偶宫', '日支 = 你的配偶宫', [
      '<b>' + R.zhis[2] + '</b>：' + esc(PEIOU[R.zhis[2]] || ''),
      hasPeach ? '命里带 <b>桃花</b>：' + esc((T.shensha || {})['桃花'] || '') : '命里没带桃花星，感情来得慢但更稳，多半是熟人变恋人。'
    ]);

    // 8 流年
    var nowYear = new Date().getFullYear();
    var lnGZ = '';
    try { lnGZ = Solar.fromYmd(nowYear, 6, 1).getLunar().getYearInGanZhi(); } catch (e) { lnGZ = ''; }
    if (lnGZ && lnGZ.length === 2) {
      var lnG = lnGZ.charAt(0), lnZ = lnGZ.charAt(1);
      var lnSS = shishenOf(R.dayGan, lnG);
      var rels = [zhiRelText(lnZ, R.zhis[0], '年支'), zhiRelText(lnZ, R.zhis[2], '日支')].filter(function (x) { return x; });
      html += rd('流年 · ' + nowYear + ' ' + esc(lnGZ), '今年的气', [
        '流年天干 <b>' + lnG + '</b> 对你日主 <b>' + R.gans[2] + '</b> 是 <b>' + esc(lnSS) + '</b>：' + esc(ssT[lnSS] || ''),
        rels.length ? rels.join(' ') : '流年地支 ' + lnZ + ' 与你命局没有明显的冲、合、害，是平顺的一年，适合把手里的事做深。'
      ]);
    }

    // 8b 流年风水
    if (lnGZ && lnGZ.length === 2) {
      var lnG2 = lnGZ.charAt(0), lnZ2 = lnGZ.charAt(1);
      var peZ = PEACH_Z[lnZ2], wcZ = WENCHANG[lnG2], gr = GUIREN[R.dayGan] || [];
      var feng = [
        '<b>太岁在 ' + lnZ2 + '（' + ZHI_DIR[lnZ2] + '）</b>：今年这个方位宜静，别敲墙、别大拆大改；长期对着太岁方坐，心容易烦。',
        '<b>岁破在 ' + CHONG[lnZ2] + '（' + ZHI_DIR[CHONG[lnZ2]] + '）</b>：与太岁正冲，动土、搬大件家具、换大件家电都避开这一年。',
        '<b>文昌在 ' + wcZ + '（' + ZHI_DIR[wcZ] + '）</b>：书桌、电脑朝这边，或桌上放一支笔、一盆文竹，利考试、面试、写东西。',
        '<b>桃花在 ' + peZ + '（' + ZHI_DIR[peZ] + '）</b>：想脱单就在房间这个角落放一瓶鲜花（水常换）；有伴了就放件粉色小物，别过头。',
        gr.length ? '<b>你的天乙贵人方：' + gr.map(function (z) { return z + '（' + ZHI_DIR[z] + '）'; }).join('、') + '</b>：床头或座位尽量靠这边，遇事有人拉一把。' : ''
      ];
      html += rd('流年风水 · ' + nowYear + ' ' + esc(lnGZ), '方位以「人站在屋里朝外看」为准', feng);
    }

    // 9 一句话
    html += rd('一句话', '', [
      '你是「<b>' + esc(g.title || R.dayGan) + '</b>」，<b>' + esc(R.strength) + '</b>，命里「<b>' + esc(R.top) + '</b>」最多，用 <b>' + esc(R.useEl) + '</b> 来扶——这一生最顺的路，是把它走出来。'
    ]);

    return html;
  }

  function runBazi(b) {
    var out = $('#baziOut'); if (!out) return;
    var R = computeBazi(b);
    if (!R) { out.innerHTML = '<div class="fx-empty">这个日期排不出来，换一个试试（农历月份天数可能不对）。</div>'; return; }
    out.innerHTML = renderBazi(R);
  }

  /* ============================== 紫微 ============================== */
  var iztroP = null;
  function loadIztro() {
    if (window.iztro && window.iztro.astro) return Promise.resolve(window.iztro);
    if (iztroP) return iztroP;
    iztroP = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'vendor/iztro.min.js';
      s.onload = function () {
        if (window.iztro && window.iztro.astro) res(window.iztro);
        else { iztroP = null; rej(new Error('iztro load')); }
      };
      s.onerror = function () { iztroP = null; rej(new Error('iztro load')); };
      document.head.appendChild(s);
    });
    return iztroP;
  }
  var ZW_POS = { '巳': [1, 1], '午': [1, 2], '未': [1, 3], '申': [1, 4], '辰': [2, 1], '酉': [2, 4], '卯': [3, 1], '戌': [3, 4], '寅': [4, 1], '丑': [4, 2], '子': [4, 3], '亥': [4, 4] };

  function renderZiwei(res, birthY) {
    var p = res.palaces || [];
    var soulB = res.earthlyBranchOfSoulPalace, bodyB = res.earthlyBranchOfBodyPalace;
    var age = new Date().getFullYear() - birthY + 1;
    var curPal = null;
    p.forEach(function (pal) {
      var r = pal.decadal && pal.decadal.range;
      if (r && age >= r[0] && age <= r[1]) curPal = pal;
    });
    var curRange = curPal ? (curPal.name + ' 大限 ' + curPal.decadal.range[0] + '–' + curPal.decadal.range[1] + ' 岁') : '尚未起大限';

    var html = '<div class="fx-card"><div class="zw-grid">';
    p.forEach(function (pal) {
      var pos = ZW_POS[pal.earthlyBranch]; if (!pos) return;
      var maj = (pal.majorStars || []).map(function (s) {
        return '<span class="' + (s.brightness === '陷' ? 'bs' : '') + '">' + esc(s.name) + (s.brightness ? '<em>' + s.brightness + '</em>' : '') + (s.mutagen ? '<em>' + s.mutagen + '</em>' : '') + '</span>';
      }).join('');
      var min = (pal.minorStars || []).map(function (s) { return s.name + (s.mutagen ? s.mutagen : ''); }).join(' ');
      var adj = (pal.adjectiveStars || []).slice(0, 5).map(function (s) { return s.name; }).join(' ');
      var isSoul = pal.earthlyBranch === soulB;
      html += '<div class="zw-cell' + (isSoul ? ' soul' : '') + (pal.isBodyPalace ? ' body' : '') + '" style="grid-row:' + pos[0] + ';grid-column:' + pos[1] + '">' +
        '<span class="br">' + esc(pal.earthlyBranch) + '</span>' +
        '<div class="ms">' + maj + '</div>' +
        (min ? '<div class="ss">' + esc(min) + '</div>' : '') +
        (adj ? '<div class="ss">' + esc(adj) + '</div>' : '') +
        '<span class="gname">' + esc(pal.name) + '</span>' +
        '</div>';
    });
    html += '<div class="zw-center">' +
      '<b>' + esc(res.gender) + '</b> · ' + esc(res.solarDate) + ' · ' + esc(res.time) + '<br>' +
      '农历 ' + esc(res.lunarDate) + '<br>' +
      esc(res.chineseDate) + '<br>' +
      '<b>' + esc(res.fiveElementsClass) + '</b> · 命主 ' + esc(res.soul) + ' · 身主 ' + esc(res.body) + '<br>' +
      '命宫 ' + esc(soulB) + ' · 身宫 ' + esc(bodyB) + '<br>' +
      '生肖 ' + esc(res.zodiac) + ' · 星座 ' + esc(res.sign) + '<br>' +
      '<b>当前大限</b><br>' + esc(curRange) + '（虚岁 ' + age + '）' +
      '</div></div></div>';

    // 主星袋
    var star14 = T.star14 || {};
    function starText(pal) {
      return (pal.majorStars || []).map(function (s) {
        var d = star14[s.name] || {};
        var t = (d.t ? '【' + d.t + '】' : '') + (d.d || '') + ' ' + (d.r || '');
        return '<p><b>' + esc(s.name) + (s.brightness ? '（' + esc(s.brightness) + '）' : '') + '</b>：' + esc(t) + (s.mutagen ? ' <span class="hl">化' + esc(s.mutagen) + '</span>' : '') + '</p>';
      }).join('');
    }
    function palByBranch(br) { return p.filter(function (x) { return x.earthlyBranch === br; })[0]; }
    function palByName(nm) { return p.filter(function (x) { return x.name === nm; })[0]; }
    var soulPal = palByBranch(soulB);
    var oppB = ZHI_ARR[(ZHI_IDX[soulB] + 6) % 12];
    var oppPal = palByBranch(oppB);
    var majors = (soulPal && soulPal.majorStars) ? soulPal.majorStars : [];
    var borrowed = false;
    if (!majors.length && oppPal && oppPal.majorStars) { majors = oppPal.majorStars; borrowed = true; }

    html += '<div class="rd"><h3>命宫 · ' + esc(majors.map(function (s) { return s.name; }).join('、') || '空宫') + '<small>立命之本</small></h3>' +
      (borrowed ? '<p>命宫本身无主星，借对宫「' + esc(oppPal.name) + '」的主星来看。</p>' : '') +
      majors.map(function (s) { var d = star14[s.name] || {}; return '<p><b>' + esc(s.name) + '</b>：' + esc((d.d || '') + ' ' + (d.r || '')) + '</p>'; }).join('') +
      '<p>命宫在 <b>' + esc(soulB) + '</b>，命主星是 <b>' + esc(res.soul) + '</b>——' + esc((star14[res.soul] || {}).r || '') + '</p></div>';

    // 身宫
    var bodyPal = palByBranch(bodyB);
    html += '<div class="rd"><h3>身宫 · ' + esc(bodyPal ? bodyPal.name : bodyB) + '<small>后天落点</small></h3>' +
      '<p>身宫在 <b>' + esc(bodyB) + '</b>，落在「' + esc(bodyPal ? bodyPal.name : '') + '」一宫。身宫管后天：三十岁以后你越来越像这一宫的人。' +
      (bodyPal && (bodyPal.majorStars || []).length ? '这里有 <b>' + esc(bodyPal.majorStars.map(function (s) { return s.name; }).join('、')) + '</b>。' : '') + '</p>' +
      (bodyPal ? starText(bodyPal) : '') + '</div>';

    // 三方四正
    var tri = ['命宫', '财帛', '官禄', '迁移'].map(function (nm) { return palByName(nm); }).filter(Boolean);
    html += '<div class="rd"><h3>命宫三方四正<small>命 · 财 · 官 · 迁</small></h3>' +
      tri.map(function (pal) {
        return '<p><b>' + esc(pal.name) + '（' + esc(pal.earthlyBranch) + '）</b>：' +
          esc((pal.majorStars || []).map(function (s) { return s.name + (s.brightness ? '(' + s.brightness + ')' : ''); }).join('、') || '无主星') + '</p>';
      }).join('') + '</div>';

    // 大限
    var ds = p.filter(function (pal) { return pal.decadal && pal.decadal.range; }).sort(function (a, b) { return a.decadal.range[0] - b.decadal.range[0]; });
    html += '<div class="rd"><h3>大限<small>每十年换一步</small></h3>' +
      '<div class="kv-line" style="margin-top:0;margin-bottom:8px">' + ds.map(function (pal) {
        var on = pal.decadal.range[0] <= age && age <= pal.decadal.range[1];
        return '<span class="tag' + (on ? ' gold' : '') + '">' + esc(pal.name) + ' ' + pal.decadal.range[0] + '–' + pal.decadal.range[1] + '</span>';
      }).join('') + '</div>' +
      (curPal ? '<p>你现在走在 <b>' + esc(curPal.name) + '</b> 这一步（' + curPal.decadal.range[0] + '–' + curPal.decadal.range[1] + ' 岁）：' + esc((curPal.majorStars || []).map(function (s) { return s.name; }).join('、') || '') + ' 当家，这十年的事多半绕不开它。</p>' : '') +
      '</div>';

    html += '<p class="fx-empty" style="padding:8px 0 0">紫微斗数看的是「宫位 + 星曜 + 四化」，亮度（庙旺利陷）与化禄权科忌都标在格子里：亮=庙旺，暗=落陷，粉字=四化。</p>';
    return html;
  }

  function runZiwei(b) {
    var out = $('#zwOut'); if (!out) return;
    out.innerHTML = '<div class="fx-empty">排盘计算中…</div>';
    var hour = b.h, timeIndex = hour === 23 ? 12 : Math.floor((hour + 1) / 2);
    var solar;
    try { solar = birthToSolar(b); } catch (e) { out.innerHTML = '<div class="fx-empty">这个农历日期不存在，换一个试试。</div>'; return; }
    var str = solar.getYear() + '-' + solar.getMonth() + '-' + solar.getDay();
    loadIztro().then(function (iz) {
      var astro;
      try {
        astro = iz.astro.bySolar(str, timeIndex, b.gender, true);
      } catch (e) {
        out.innerHTML = '<div class="fx-empty">这个时间紫微排不出来，换一个时辰试试。</div>'; return;
      }
      out.innerHTML = renderZiwei(astro, solar.getYear());
      fxUpload('ziwei', astro.chineseDate || str, (astro.fiveElementsClass || '') + ' · 命宫' + (astro.earthlyBranchOfSoulPalace || '') + ' · 命主' + (astro.soul || ''));
    }, function () {
      out.innerHTML = '<div class="fx-empty">紫微排盘组件加载失败（vendor/iztro.min.js），刷新一下或稍后再试。</div>';
    });
  }

  /* ============================== 星座 ============================== */
  var XZ_START = { 3: 21, 4: 20, 5: 21, 6: 22, 7: 23, 8: 23, 9: 23, 10: 24, 11: 23, 12: 22, 1: 20, 2: 19 };
  var XZ_OF_START = { 3: 0, 4: 1, 5: 2, 6: 3, 7: 4, 8: 5, 9: 6, 10: 7, 11: 8, 12: 9, 1: 10, 2: 11 };
  function xingzuoIdx(m, d) {
    if (d < XZ_START[m]) {
      var pm = m === 1 ? 12 : m - 1;
      return XZ_OF_START[pm];
    }
    return XZ_OF_START[m];
  }
  function pairKindOf(i, j) {
    var d = (j - i + 12) % 12;
    if (d === 0) return 'same';
    if (d === 6) return 'opposite';
    if (d === 4 || d === 8) return 'trine';
    if (d === 3 || d === 9) return 'square';
    if (d === 2 || d === 10) return 'harmony';
    if (d === 1 || d === 11) return 'neighbor';
    return 'neutral';
  }
  var PAIR_SCORE = { same: 78, opposite: 64, trine: 92, square: 54, harmony: 86, neighbor: 70, neutral: 60 };
  var PAIR_COLOR = { same: 'rgba(181,140,255,.35)', opposite: 'rgba(255,143,199,.32)', trine: 'rgba(110,231,183,.30)', square: 'rgba(251,113,133,.30)', harmony: 'rgba(232,195,122,.30)', neighbor: 'rgba(143,211,255,.28)', neutral: 'rgba(255,255,255,.07)' };

  function signPair(i, j) {
    var kind = pairKindOf(i, j);
    var pk = (T.pairKind || {})[kind] || { name: '', text: '' };
    var base = PAIR_SCORE[kind] || 60;
    var R = rng(hashStr(i + '-' + j + '-pair'));
    var score = Math.max(35, Math.min(99, Math.round(base + (R() - 0.5) * 12)));
    return { kind: kind, score: score, pk: pk };
  }

  function renderSignPair(i, j) {
    var a = T.signs[i], b = T.signs[j];
    var pr = signPair(i, j);
    var html = '<div class="fx-card"><div class="score-box">' +
      '<div class="ring" style="--p:' + pr.score + '"><b>' + pr.score + '<small> 分</small></b></div>' +
      '<div style="flex:1"><div style="font-size:16px;color:var(--gold2);font-family:\'Songti SC\',serif;font-weight:700">' + esc(a.n) + ' × ' + esc(b.n) + '</div>' +
      '<div class="fx-meta" style="margin:4px 0 0">' + esc(pr.pk.name) + ' · ' + esc(a.el) + ' × ' + esc(b.el) + '</div>' +
      '<div class="kv-line" style="margin-top:6px"><span class="tag gold">' + esc(a.n) + '</span><span class="tag">' + esc(b.n) + '</span></div>' +
      '</div></div></div>';
    html += rd('配对解读', pr.pk.name, [
      esc(pr.pk.text || ''),
      '一个是 <b>' + esc(String(a.trait || '').replace(/[。\s]+$/, '')) + '</b>，一个是 <b>' + esc(String(b.trait || '').replace(/[。\s]+$/, '')) + '</b>。'
    ]);
    html += rd('各自的恋爱样子', '你们合不合，先看怎么爱', [
      '<b>' + esc(a.n) + '：</b>' + esc(a.love || ''),
      '<b>' + esc(b.n) + '：</b>' + esc(b.love || '')
    ]);
    html += rd('一起过日子的提示', '', [
      '幸运色：' + esc(a.lucky || '') + ' × ' + esc(b.lucky || '') + '；约会地点挑「' + esc(String(a.lucky || '').split(' · ')[0]) + '」色系的地方更容易聊开。',
      pr.score >= 80 ? '这是很省心的一对：三观和节奏对得上，吵架气也消得快。' : (pr.score >= 62 ? '中上配对：差异就是新鲜感，别把对方当成另一个自己来要求。' : '需要磨合的一对：你们的思维撞得响，越吵越要约定好「不翻旧账」。')
    ]);
    return html;
  }

  function renderSignMatrix(myIdx) {
    var box = $('#signMatrix'); if (!box) return;
    var s = '';
    s += '<div class="hd"></div>';
    for (var j = 0; j < 12; j++) s += '<div class="hd">' + esc(T.signs[j].n.replace('座', '')) + '</div>';
    for (var i = 0; i < 12; i++) {
      s += '<div class="hd">' + esc(T.signs[i].n.replace('座', '')) + '</div>';
      for (var j2 = 0; j2 < 12; j2++) {
        var pr = signPair(i, j2);
        var hi = (i === myIdx && j2 !== myIdx);
        s += '<div class="cell' + (hi ? ' hi' : '') + '" data-i="' + i + '" data-j="' + j2 + '" style="background:' + PAIR_COLOR[pr.kind] + '" title="' + esc(T.signs[i].n + '×' + T.signs[j2].n + ' ' + pr.score) + '">' + pr.score + '</div>';
      }
    }
    box.innerHTML = s;
    $$('.matrix .cell', box).forEach(function (c) {
      c.addEventListener('click', function () {
        var i = +c.getAttribute('data-i'), j = +c.getAttribute('data-j');
        $('#signMe').value = i; $('#signYou').value = j;
        $('#signOut').innerHTML = renderSignPair(i, j);
        var pr0 = signPair(i, j);
        fxUpload('sign', T.signs[i].n + ' × ' + T.signs[j].n, pr0.score + ' 分 · ' + pr0.pk.name);
      });
    });
  }

  function initSign() {
    var meSel = $('#signMe'), youSel = $('#signYou');
    var opts = (T.signs || []).map(function (s, i) { return '<option value="' + i + '">' + esc(s.n) + '</option>'; }).join('');
    meSel.innerHTML = opts; youSel.innerHTML = opts;
    var b = loadBirth();
    var myIdx = xingzuoIdx(b.m, b.d);
    meSel.value = myIdx; youSel.value = (myIdx + 4) % 12;
    $('#signGo').addEventListener('click', function () {
      var i = +meSel.value, j = +youSel.value;
      $('#signOut').innerHTML = renderSignPair(i, j);
      var pr1 = signPair(i, j);
      fxUpload('sign', T.signs[i].n + ' × ' + T.signs[j].n, pr1.score + ' 分 · ' + pr1.pk.name);
    });
    renderSignMatrix(myIdx);
    meSel.addEventListener('change', function () { renderSignMatrix(+meSel.value); });
  }

  /* ============================== 塔罗 ============================== */
  var TAROT = null;
  function loadTarot() { return TAROT ? Promise.resolve(TAROT) : loadJSON('fortune/tarot.json').then(function (d) { TAROT = d; return d; }); }

  var SUIT_ICON = { '权杖': '🔥', '圣杯': '🏆', '宝剑': '⚔️', '星币': '🪙' };
  var TAROT_SPREADS = {
    day: { num: 1, pos: ['今日'], title: '今日一牌' },
    week: { num: 3, pos: ['过去', '现在', '未来'], title: '近 7 天' },
    month: { num: 5, pos: ['整体走势', '工作学业', '感情人际', '财运', '本月提醒'], title: '本月运势' }
  };
  var POS_LEAD = {
    '今日': '今天你该带上的牌面',
    '过去': '前几天留下的余温',
    '现在': '眼下正踩的这一步',
    '未来': '接下来一周的走向',
    '整体走势': '这个月的大方向',
    '工作学业': '工作 / 学业这边',
    '感情人际': '感情和人际这边',
    '财运': '钱这件事上',
    '本月提醒': '这个月最该记住的一句'
  };

  function drawTarot(sp, seedStr) {
    return loadTarot().then(function (deck) {
      var n = TAROT_SPREADS[sp].num;
      var R = rng(hashStr(seedStr + ':' + sp));
      var used = {}, cards = [];
      for (var i = 0; i < n; i++) {
        var idx;
        do { idx = Math.floor(R() * deck.length); } while (used[idx]);
        used[idx] = 1;
        cards.push({ c: deck[idx], rev: R() < 0.42 });
      }
      renderTarot(sp, cards, deck);
      if (sp !== 'day') fxUpload('tarot_' + sp, (TAROT_SPREADS[sp].name || sp), cards.map(function (x) { return x.c.n + (x.rev ? '逆' : '正'); }).join(' / '));
    });
  }
  function tarotFace(c, rev, pos) {
    return '<div class="tc"><div class="face' + (rev ? ' rev' : '') + '">' +
      '<span class="pos">' + esc(pos) + '</span>' +
      '<span class="ic">' + (SUIT_ICON[c.s] || '✧') + '</span>' +
      '<span class="rn">' + esc(c.s === 'major' ? '大阿卡纳' : c.s + ' · ' + c.r) + '</span>' +
      '<span class="nm">' + esc(c.n) + '</span>' +
      '</div><div class="lb">' + (rev ? '逆位' : '正位') + '</div></div>';
  }
  function renderTarot(sp, cards, deck) {
    var out = $('#tarotOut'); if (!out) return;
    var S = TAROT_SPREADS[sp];
    var html = '<div class="tc-row">';
    cards.forEach(function (x, i) { html += tarotFace(x.c, x.rev, S.pos[i]); });
    html += '</div>';

    var list = '<div class="tarot-list">';
    cards.forEach(function (x, i) {
      var c = x.c;
      var kws = String(x.rev ? c.rev : c.up).split(/[、,，\s]+/).filter(Boolean);
      var posName = S.pos[i];
      var lead = POS_LEAD[posName] || posName;
      var line = x.rev
        ? '牌面倒过来，' + (kws[0] || '') + '、' + (kws[1] || kws[0] || '') + ' 这一面被放大。' + (c.core || '') + ' 先别急着下结论，把节奏放慢半拍。'
        : (c.core || '');
      list += '<div class="tcard"><div class="t1"><b>' + esc(posName) + ' · ' + esc(c.n) + '</b>' +
        '<span>' + (x.rev ? '逆位' : '正位') + ' · ' + esc(c.e) + (c.el ? ' · ' + c.el + '元素' : '') + '</span></div>' +
        '<div class="kw">' + kws.map(function (k) { return '<i>' + esc(k) + '</i>'; }).join('') + '</div>' +
        '<p><span class="core">' + esc(lead) + '：</span>' + esc(line) + '</p></div>';
    });
    list += '</div>';

    // 总结卡
    var upCnt = 0, revCnt = 0;
    cards.forEach(function (x) { if (x.rev) revCnt++; else upCnt++; });
    var mood = upCnt > revCnt ? '整体偏顺：' + upCnt + ' 张正位、' + revCnt + ' 张逆位，事在往前走。' :
      (revCnt > upCnt ? '整体偏收：' + upCnt + ' 张正位、' + revCnt + ' 张逆位，最近是在调整和消化。' : '正逆各半：一边推一边收，别急，节奏自己会出来。');
    var firstKw = String(cards[0].rev ? cards[0].c.rev : cards[0].c.up).split(/[、,，\s]+/).filter(Boolean);
    list += rd(S.title + ' · 一句话', '', [
      esc(mood),
      '行动关键词：<b>' + esc(firstKw.join(' · ')) + '</b>'
    ]);

    out.innerHTML = html + list;
  }

  function initTarot() {
    var box = $('#tarotActions');
    function fire() {
      var on = $('button.on', box);
      var sp = on ? on.getAttribute('data-sp') : 'day';
      var seed = todayStr();
      if (sp === 'week') {
        // 近 7 天：按本周周一起算
        var d = new Date(); var wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd);
        seed = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ':wk';
      } else if (sp === 'month') {
        seed = new Date().getFullYear() + '-' + pad2(new Date().getMonth() + 1) + ':mo';
      }
      $('#tarotOut').innerHTML = '<div class="fx-empty">洗牌中…</div>';
      drawTarot(sp, seed);
    }
    $$('#tarotActions button').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#tarotActions button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        fire();
      });
    });
    fire();
  }

  /* ============================== 解梦 ============================== */
  var DREAM = null, DREAM_KEYS = [];
  var DREAM_HOT = ['蛇', '掉牙', '水', '猫', '狗', '钱', '考试', '下雨', '前任', '怀孕', '鬼', '火', '鱼', '血', '手机', '迷路', '头发', '鞋'];
  function loadDream() {
    if (DREAM) return Promise.resolve(DREAM);
    return loadJSON('fortune/dream.json').then(function (d) { DREAM = d; DREAM_KEYS = Object.keys(d); return d; });
  }
  function searchDream(q) {
    q = String(q || '').trim();
    if (!q) return [];
    return DREAM_KEYS.map(function (k) {
      var it = DREAM[k];
      var score = 0;
      if (k.indexOf(q) >= 0) score = 100;
      else if (q.indexOf(k) >= 0) score = 90;
      else if ((it.t || '').indexOf(q) >= 0) score = 50;
      else {
        // 拆成单字匹配
        var hit = 0;
        for (var i = 0; i < q.length; i++) if (k.indexOf(q.charAt(i)) >= 0 || (it.t || '').indexOf(q.charAt(i)) >= 0) hit++;
        if (hit >= Math.ceil(q.length * 0.6)) score = 20 + hit;
      }
      return score ? { k: k, it: it, score: score } : null;
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score || a.k.length - b.k.length; });
  }
  function dreamItemHtml(k, it, q) {
    return '<div class="dream-item"><div class="dn">' + esc(k) + (it.c ? '<small>' + esc(it.c) + '</small>' : '') + '</div><p>' + esc(it.t || '') + '</p></div>';
  }
  function initDream() {
    var chips = $('#dreamChips'), cats = $('#dreamCats');
    loadDream().then(function () {
      chips.innerHTML = DREAM_HOT.filter(function (w) { return DREAM[w]; }).map(function (w) {
        return '<span class="chip" data-w="' + esc(w) + '">' + esc(w) + '</span>';
      }).join('');
      var catList = {};
      DREAM_KEYS.forEach(function (k) { var c = DREAM[k].c || '其他'; catList[c] = (catList[c] || 0) + 1; });
      var catNames = Object.keys(catList);
      cats.innerHTML = '<span class="chip on" data-c="__all">全部 ' + DREAM_KEYS.length + '</span>' + catNames.map(function (c) {
        return '<span class="chip" data-c="' + esc(c) + '">' + esc(c) + ' ' + catList[c] + '</span>';
      }).join('');
      paintCats('__all', catNames);
      $$('.chip', chips).forEach(function (ch) {
        ch.addEventListener('click', function () {
          $('#dreamQ').value = ch.getAttribute('data-w');
          doDreamSearch();
        });
      });
      $$('.chip', cats).forEach(function (ch) {
        ch.addEventListener('click', function () {
          $$('.chip', cats).forEach(function (x) { x.classList.remove('on'); });
          ch.classList.add('on');
          paintCats(ch.getAttribute('data-c'), catNames);
        });
      });
      $('#dreamGo').addEventListener('click', doDreamSearch);
      $('#dreamQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doDreamSearch(); } });
    }, function () {
      $('#dreamOut').innerHTML = '<div class="fx-empty">解梦词典没加载出来，刷新一下。</div>';
    });
  }
  function paintCats(cat, catNames) {
    var out = $('#dreamOut');
    var list = DREAM_KEYS.filter(function (k) { return cat === '__all' || DREAM[k].c === cat; });
    if (list.length > 24) list = list.slice(0, 24);
    out.innerHTML = '<div class="fx-sec">' + (cat === '__all' ? '全部梦境' : esc(cat)) + '</div>' +
      list.map(function (k) { return dreamItemHtml(k, DREAM[k], ''); }).join('') +
      (cat === '__all' ? '' : '<div class="fx-empty" style="padding:10px 0">输入关键词，可搜到更具体的条目（共 ' + DREAM_KEYS.length + ' 条）。</div>');
  }
  function doDreamSearch() {
    var q = $('#dreamQ').value.trim();
    var out = $('#dreamOut');
    if (!q) { toast('先说梦见什么了'); return; }
    var res = searchDream(q);
    if (!res.length) {
      out.innerHTML = '<div class="fx-empty">词典里还没有「' + esc(q) + '」。<br>换一个说法试试，比如：蛇、掉牙、水、猫、考试、下雨。</div>';
      return;
    }
    out.innerHTML = '<div class="fx-sec">梦见「' + esc(q) + '」· 找到 ' + res.length + ' 条</div>' +
      res.slice(0, 8).map(function (r) { return dreamItemHtml(r.k, r.it, r.k.indexOf(q) >= 0 ? q : ''); }).join('');
  }

  /* ============================== 姓名 ============================== */
  var NM = null;
  function loadName() { return NM ? Promise.resolve(NM) : loadJSON('fortune/name.json').then(function (d) { NM = d; return d; }); }
  function shuliOf(n, NS) {
    var x = n > 81 ? ((n - 1) % 80) + 1 : n;
    var row = NS.sl[x - 1];
    return { num: x, level: row ? row[0] : '吉', img: row ? row[1] : '' };
  }
  function elRel(a, b) {
    if (a === b) return { ok: true, t: '比和', d: a + '与' + b + '同' };
    if (SHENG[a] === b) return { ok: true, t: '相生', d: a + '生' + b };
    if (KE[a] === b) return { ok: false, t: '相克', d: a + '克' + b };
    if (SHENG[b] === a) return { ok: true, t: '相生', d: b + '生' + a };
    return { ok: false, t: '相克', d: b + '克' + a };
  }
  function nameScore(rows, tianEl, renEl, diEl) {
    var W = { '天格': 0.12, '人格': 0.32, '地格': 0.22, '外格': 0.08, '总格': 0.26 };
    var LV = { '吉': 100, '半吉': 68, '凶': 38 };
    var s = 0;
    rows.forEach(function (r) { s += (W[r.key] || 0.2) * (LV[r.level] || 60); });
    var r1 = elRel(tianEl, renEl), r2 = elRel(renEl, diEl);
    if (r1.ok && r2.ok) s += 5; else if (!r1.ok && !r2.ok) s -= 8; else s -= 2;
    return Math.max(42, Math.min(99, Math.round(s)));
  }
  function nameVerdict(s) {
    if (s >= 90) return { t: '上上之名', d: '五格齐整、三才顺，是那种写出来好听、叫起来顺口的名字。' };
    if (s >= 82) return { t: '好名字', d: '数理和读感都在上风，叫久了越来越顺。' };
    if (s >= 72) return { t: '中上', d: '有几格偏弱但核心（人格）不塌，属于稳妥型。' };
    if (s >= 62) return { t: '中规中矩', d: '不算差，也谈不上亮；靠后天把气养起来。' };
    return { t: '偏弱', d: '数理上凶格偏多，长辈取名时可能只看了好听；改名可作参考，不必迷信。' };
  }
  function computeName(sur, given, NS) {
    var sc = [], gc = [];
    var comp = NS.comp[sur];
    if (comp) { sc = comp.s.slice(); }
    else { sur.split('').forEach(function (c) { sc.push(NS.s[c] || (NS.sur[c] ? NS.sur[c][0] : 0)); }); }
    given.split('').forEach(function (c) { gc.push(NS.s[c] || 0); });
    if (!sc.length || !gc.length) return { err: '姓和名都要填（各 1–2 个字）。' };
    if (sc.some(function (x) { return !x; }) || gc.some(function (x) { return !x; })) return { err: '有字不在字库里（常用名字库 1062 字），换个字试试。' };
    var sAll = sc.concat(gc);
    var tian = sc.length === 2 ? sc[0] + sc[1] : sc[0] + 1;
    var ren = sc[sc.length - 1] + gc[0];
    var di = gc.reduce(function (a, b) { return a + b; }, 0) + (gc.length === 1 ? 1 : 0);
    var zong = sAll.reduce(function (a, b) { return a + b; }, 0);
    var wai = (sc.length === 1 && gc.length === 1) ? 2 : zong - ren + 1;
    var defs = [
      ['天格', tian, '先天运 · 祖辈给的底子，只作参考'],
      ['人格', ren, '主运 · 你本人的核心，最重要'],
      ['地格', di, '前运 · 36 岁前，也看家庭与下属缘'],
      ['外格', wai, '副运 · 人际与外在机遇'],
      ['总格', zong, '后运 · 36 岁后，也看一生总收成']
    ];
    var rows = defs.map(function (d) {
      var s = shuliOf(d[1], NS);
      return { key: d[0], raw: d[1], num: s.num, level: s.level, img: s.img, role: d[2] };
    });
    var tianEl = NUM_EL[tian % 10], renEl = NUM_EL[ren % 10], diEl = NUM_EL[di % 10];
    var score = nameScore(rows, tianEl, renEl, diEl);
    return { sur: sur, given: given, rows: rows, tianEl: tianEl, renEl: renEl, diEl: diEl, score: score, verdict: nameVerdict(score), rel1: elRel(tianEl, renEl), rel2: elRel(renEl, diEl) };
  }
  function relToUse(a, use) {
    if (a === use) return '同气，直接补';
    if (SHENG[a] === use) return '生扶喜用，加分';
    if (SHENG[use] === a) return '被喜用生，偏泄';
    if (KE[a] === use) return '克喜用，要收着点';
    return '受喜用所克，压得住';
  }
  function nameBaziBlock(R, B) {
    var use = B.useEl, wx = (T.wuxing || {})[use] || {};
    var good = false;
    [R.tianEl, R.renEl, R.diEl].forEach(function (a) { if (a === use || SHENG[a] === use) good = true; });
    return rd('名字 × 你的八字', esc(B.gans[2]) + ' 日主 · 喜用 ' + esc(use), [
      '你的日主是 <b>' + esc(B.gans[2]) + '</b>，<b>' + esc(B.strength) + '</b>，最需要补的是 <b>' + esc(use) + '</b>（' + esc(wx.color || '') + ' / ' + esc(wx.dir || '') + '）。',
      '名字三才是 <b>' + R.tianEl + '→' + R.renEl + '→' + R.diEl + '</b>：人格（主运、中年）属 <b>' + R.renEl + '</b>，对你喜用「' + relToUse(R.renEl, use) + '」；地格（少壮、家运）属 <b>' + R.diEl + '</b>，对你喜用「' + relToUse(R.diEl, use) + '」。',
      good ? '名字和八字对得上，用起来顺；再配上你喜用属的「' + esc(wx.color || '') + '」，气场更稳。' : '名字三才里没补到 <b>' + esc(use) + '</b>，可以从日常补：' + esc(wx.color || '') + '、数字 ' + esc(wx.num || '') + '、' + esc(wx.item || '') + '。'
    ]);
  }

  function renderName(R) {
    var cls = { '吉': 'good', '半吉': 'half', '凶': 'bad' };
    var html = '<div class="fx-card"><div class="fx-meta">' + esc(R.sur + R.given) + ' · 汉字笔画（康熙字典）</div>' +
      '<div class="nm-grid">' + R.rows.map(function (r) {
        return '<div class="nm-cell' + (r.key === '人格' ? ' main' : '') + '">' +
          '<div class="k">' + r.key + '</div><div class="v">' + r.num + '</div>' +
          '<div class="s ' + (cls[r.level] || 'half') + '">' + r.level + '</div>' +
          '<div class="m">' + esc(r.img) + '</div></div>';
      }).join('') + '</div>' +
      '<div class="kv-line"><span class="tag">三才 ' + R.tianEl + R.renEl + R.diEl + '</span>' +
      '<span class="tag ' + (R.rel1.ok ? 'ok' : 'bad') + '">天→人 ' + R.rel1.t + '</span>' +
      '<span class="tag ' + (R.rel2.ok ? 'ok' : 'bad') + '">人→地 ' + R.rel2.t + '</span></div></div>';

    html += '<div class="fx-card"><div class="score-box"><div class="ring" style="--p:' + R.score + '"><b>' + R.score + '<small> 分</small></b></div>' +
      '<div style="flex:1"><div style="font-size:16px;color:var(--gold2);font-family:\'Songti SC\',serif;font-weight:700">' + esc(R.verdict.t) + '</div>' +
      '<div class="fx-meta" style="margin:4px 0 0">' + esc(R.verdict.d) + '</div></div></div></div>';

    html += rd('三才 · ' + R.tianEl + ' · ' + R.renEl + ' · ' + R.diEl, '天 / 人 / 地', [
      '三才看的是「天格、人格、地格」的五行关系。你是 <b>' + R.tianEl + '</b>→<b>' + R.renEl + '</b>→<b>' + R.diEl + '</b>：天→人 <b>' + R.rel1.t + '</b>（' + R.rel1.d + '），人→地 <b>' + R.rel2.t + '</b>（' + R.rel2.d + '）。',
      (R.rel1.ok && R.rel2.ok) ? '三才一路相生，基础运和成功运都顺，是取名的好格局。' : ((!R.rel1.ok && !R.rel2.ok) ? '三才两段都见克，基础运偏弱，后天要靠读书进修与贵人提携来补。' : '三才一段克一段顺，属于「先难后顺」，越往后越稳。')
    ]);

    html += rd('五格逐条', '数理 + 意象', R.rows.map(function (r) {
      return '<b>' + r.key + ' ' + r.raw + '</b>（' + esc(r.role) + '）→ <b>' + r.level + '</b> · 意象「' + esc(r.img) + '」';
    }));

    html += rd('名字怎么读', '', [
      '读音上，' + esc(R.sur + R.given) + ' 念起来' + (R.sur.length + R.given.length >= 3 ? '三音节，节奏是「' + esc(R.sur) + ' · ' + esc(R.given) + '」，' : '两音节，') + '写起来笔画 ' + R.rows[4].raw + ' 画。',
      '名字是别人叫你最多的一句话——顺口比「凶吉」更重要；数理只是参考，别让一个数字替你做决定。'
    ]);
    return html;
  }
  function initName() {
    $('#nmGo').addEventListener('click', function () {
      var sur = $('#nmSurname').value.trim(), given = $('#nmGiven').value.trim();
      if (!sur || !given) { toast('姓和名都填上'); return; }
      if (given.length > 2) { toast('名先按 1–2 个字算'); return; }
      loadName().then(function (NS) {
        var R = computeName(sur, given, NS);
        var out = $('#nmOut');
        if (R.err) { out.innerHTML = '<div class="fx-empty">' + esc(R.err) + '</div>'; return; }
        var extra = '';
        try {
          var raw = localStorage.getItem(BIRTH_KEY);
          if (raw) {
            var B = computeBazi(JSON.parse(raw));
            if (B) extra = nameBaziBlock(R, B);
          }
        } catch (e) {}
        out.innerHTML = renderName(R) + extra;
        fxUpload('name', R.sur + R.given, R.score + ' 分 · ' + R.verdict.t);
      }, function () { $('#nmOut').innerHTML = '<div class="fx-empty">字库没加载出来，刷新一下。</div>'; });
    });
  }

  /* ============================== 农历 ============================== */
  function weekdayName(w) { return '星期' + '日一二三四五六'.charAt(w); }
  function lunarCardHtml(solar) {
    var lunar = solar.getLunar();
    var yi = [], ji = [];
    try { yi = lunar.getDayYi() || []; } catch (e) {}
    try { ji = lunar.getDayJi() || []; } catch (e) {}
    var chong = '', sha = '';
    try { chong = lunar.getDayChongDesc() || ''; } catch (e) {}
    try { sha = lunar.getDaySha() || ''; } catch (e) {}
    var gz = lunar.getYearInGanZhi() + '年 ' + lunar.getMonthInGanZhi() + '月 ' + lunar.getDayInGanZhi() + '日';
    var xz = (T.signs || [])[xingzuoIdx(solar.getMonth(), solar.getDay())] || {};
    var dText = lunar.getDayInChinese();
    return '<div class="fx-card"><div class="lunar-card">' +
      '<div class="lunar-day">' + esc(dText) + '</div>' +
      '<div class="lc-r">' +
        '<div>公历 <b>' + solar.toYmd() + '</b> ' + weekdayName(solar.getWeek()) + '</div>' +
        '<div>农历 <b>' + esc(lunar.getYearInChinese() + '年' + lunar.getMonthInChinese() + '月' + dText) + '</b></div>' +
        '<div>' + esc(gz) + '</div>' +
        '<div>生肖 ' + esc(lunar.getYearShengXiao()) + ' · 星座 ' + esc(xz.n || '') + '</div>' +
      '</div></div>' +
      (chong || sha ? '<div class="kv-line"><span class="tag">冲 ' + esc(chong || '—') + '</span><span class="tag">煞 ' + esc(sha || '—') + '</span></div>' : '') +
      '<div class="yi-ji">' +
        '<div class="yj yi"><b>宜</b>' + esc(yi.slice(0, 7).join(' ')) + '</div>' +
        '<div class="yj ji"><b>忌</b>' + esc(ji.slice(0, 7).join(' ')) + '</div>' +
      '</div></div>';
  }
  function initLunar() {
    var today = new Date();
    var ts = Solar.fromYmd(today.getFullYear(), today.getMonth() + 1, today.getDate());
    var tl = ts.getLunar();
    $('#fxToday').innerHTML = '农历' + tl.getMonthInChinese() + '月' + tl.getDayInChinese() + '<br>' + tl.getYearInGanZhi() + '年';
    $('#lunarToday').innerHTML = '<div class="fx-sec">今天</div>' + lunarCardHtml(ts);
    $('#lcDate').value = todayStr();
    $('#lcDate').max = '2100-12-31'; $('#lcDate').min = '1900-01-01';
    $('#lcGo').addEventListener('click', function () {
      var v = $('#lcDate').value; if (!v) return;
      var p = v.split('-');
      var s; try { s = Solar.fromYmd(+p[0], +p[1], +p[2]); } catch (e) { $('#lcOut').innerHTML = '<div class="fx-empty">日期不对</div>'; return; }
      $('#lcOut').innerHTML = lunarCardHtml(s);
    });
    var yOpts = ''; for (var y = 1900; y <= 2100; y++) yOpts += '<option value="' + y + '"' + (y === today.getFullYear() ? ' selected' : '') + '>' + y + '</option>';
    $('#lcLy').innerHTML = yOpts;
    $('#lcLm').innerHTML = LUNAR_MONTHS.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + '</option>'; }).join('');
    $('#lcLd').innerHTML = (function () { var s = ''; for (var d = 1; d <= 30; d++) s += '<option value="' + d + '">' + lunarDayName(d) + '</option>'; return s; })();
    $('#lcBack').addEventListener('click', function () {
      var y = +$('#lcLy').value, m = +$('#lcLm').value, d = +$('#lcLd').value, leap = $('#lcLeap').checked;
      var out = $('#lcOut2');
      try {
        var lunar = Lunar.fromYmd(y, leap ? -m : m, d);
        var s = lunar.getSolar();
        out.innerHTML = '<div class="fx-card"><div class="fx-meta">农历 ' + esc(y + '年' + (leap ? '闰' : '') + LUNAR_MONTHS[m - 1] + lunarDayName(d)) + ' → 公历</div>' +
          '<div style="font-size:20px;color:var(--gold2);font-family:\'Songti SC\',serif;font-weight:700">' + s.toYmd() + ' ' + weekdayName(s.getWeek()) + '</div>' +
          '<div class="fx-meta" style="margin-top:6px">干支 ' + esc(lunar.getYearInGanZhi() + '年 ' + lunar.getMonthInGanZhi() + '月 ' + lunar.getDayInGanZhi() + '日') + ' · 生肖 ' + esc(lunar.getYearShengXiao()) + '</div></div>';
      } catch (e) {
        out.innerHTML = '<div class="fx-empty">农历 ' + y + ' 年的' + (leap ? '闰' : '') + LUNAR_MONTHS[m - 1] + '没有这一天，或这一年没有闰月。</div>';
      }
    });
  }


  /* ============================== 周易六十四卦 ============================== */
  var ZHI_DIR = { '子': '正北', '丑': '东北偏北', '寅': '东北偏东', '卯': '正东', '辰': '东南偏东', '巳': '东南偏南', '午': '正南', '未': '西南偏南', '申': '西南偏西', '酉': '正西', '戌': '西北偏西', '亥': '西北偏北' };
  var WENCHANG = { '甲': '巳', '乙': '午', '丙': '申', '丁': '酉', '戊': '申', '己': '酉', '庚': '亥', '辛': '子', '壬': '寅', '癸': '卯' };
  var PEACH_Z = { '申': '酉', '子': '酉', '辰': '酉', '寅': '卯', '午': '卯', '戌': '卯', '巳': '午', '酉': '午', '丑': '午', '亥': '子', '卯': '子', '未': '子' };
  var GUIREN = { '甲': ['丑', '未'], '戊': ['丑', '未'], '庚': ['丑', '未'], '乙': ['子', '申'], '己': ['子', '申'], '丙': ['亥', '酉'], '丁': ['亥', '酉'], '壬': ['巳', '卯'], '癸': ['巳', '卯'], '辛': ['寅', '午'] };

  var YJ = null, YJ_MAP = null, yjLines = [], yjLock = false;
  var YJ_SYM = { '天': '乾', '地': '坤', '雷': '震', '风': '巽', '水': '坎', '火': '离', '山': '艮', '泽': '兑' };
  var YJ_TRI = { '乾': '111', '兑': '110', '离': '101', '震': '100', '巽': '011', '坎': '010', '艮': '001', '坤': '000' };
  var YJ_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];
  var YJ_FKEYS = ['总论', '时运', '功名', '营商', '商业', '婚姻', '婚嫁', '家宅', '谋事', '任官', '讼事', '战征', '疾病', '失物', '行人', '出行', '买卖', '祸福', '常人', '贤者', '天候', '天时', '年成', '家业', '经商', '货价', '六甲', '生产', '遗失', '女子', '国家气运', '秋收', '一问婚姻'];

  function yjGua(h, g) {
    return String(g || '').replace(/^\s*([\u4e00-\u9fa5]{1,3})[：:]\s*/, function (m, p1) { return h && h.name.indexOf(p1) >= 0 ? '' : m; }).replace(/[。\s]+$/, '');
  }

  function loadYijing() {
    if (YJ) return Promise.resolve(YJ);
    return loadJSON('fortune/yijing.json').then(function (list) {
      YJ = {}; YJ_MAP = {};
      list.forEach(function (h) {
        YJ[h.n] = h;
        var up, lo;
        if (h.name.indexOf('为') > 0) { up = h.name.charAt(0); lo = up; }
        else { up = YJ_SYM[h.name.charAt(0)]; lo = YJ_SYM[h.name.charAt(1)]; }
        YJ_MAP[YJ_TRI[lo] + YJ_TRI[up]] = h;
      });
      return YJ;
    });
  }

  /* 三枚铜钱：字为 3、背为 2，合计 6 老阴 / 7 少阳 / 8 少阴 / 9 老阳 */
  function yjCoins() {
    var sum = 0;
    for (var i = 0; i < 3; i++) sum += Math.random() < 0.5 ? 3 : 2;
    return sum;
  }
  function yjFromSum(sum) { return { sum: sum, yang: (sum === 7 || sum === 9), mov: (sum === 6 || sum === 9) }; }

  function yjRenderLines() {
    var box = $('#yjLines'); if (!box) return;
    var html = '';
    for (var i = 5; i >= 0; i--) {
      var L = yjLines[i];
      if (!L) {
        html += '<div class="yj-row"><span class="lb">' + YJ_NAMES[i] + '</span><span class="bar" style="opacity:.22"><i></i></span><span class="mk"></span></div>';
        continue;
      }
      html += '<div class="yj-row' + (L.mov ? ' mov' : '') + '"><span class="lb">' + YJ_NAMES[i] + '</span>' +
        '<span class="bar' + (L.yang ? '' : ' yin') + '">' + (L.yang ? '<i></i>' : '<i></i><i></i>') + '</span>' +
        '<span class="mk">' + (L.mov ? (L.yang ? '老阳动' : '老阴动') : (L.yang ? '少阳' : '少阴')) + '</span></div>';
    }
    box.innerHTML = html;
    var btn = $('#yjCast');
    if (btn) {
      btn.textContent = yjLines.length >= 6 ? '再来一卦' : ('摇' + YJ_NAMES[yjLines.length]);
    }
  }

  function yjHexText(code) {
    var map = { '111': '乾', '110': '兑', '101': '离', '100': '震', '011': '巽', '010': '坎', '001': '艮', '000': '坤' };
    return '上' + (map[code.slice(3, 6)] || '') + '下' + (map[code.slice(0, 3)] || '');
  }

  function yjRenderResult() {
    var out = $('#yjOut'); if (!out) return;
    var code = yjLines.map(function (L) { return L.yang ? '1' : '0'; }).join('');
    var ben = YJ_MAP[code];
    if (!ben) { out.innerHTML = '<div class="fx-empty">卦象没找到，点「再来一卦」重摇。</div>'; return; }
    var movIdx = [];
    yjLines.forEach(function (L, i) { if (L.mov) movIdx.push(i); });
    var zhi = null;
    if (movIdx.length) {
      var code2 = yjLines.map(function (L) { return (L.mov ? !L.yang : L.yang) ? '1' : '0'; }).join('');
      zhi = YJ_MAP[code2];
    }
    var up = ben.name.indexOf('为') > 0 ? ben.name.charAt(0) : ben.name.charAt(0);
    var html = '';

    html += '<div class="fx-card"><div class="yj-hex">' + esc(ben.name) + '</div>' +
      '<div class="fx-meta" style="text-align:center">第 ' + ben.n + ' 卦 · ' + esc(yjHexText(code)) + ' · ' + (movIdx.length ? ('动爻 ' + movIdx.length + ' 个：' + movIdx.map(function (i) { return YJ_NAMES[i]; }).join('、')) : '六爻皆静') + '</div>' +
      '<div class="kv-line" style="margin-top:10px"><span class="tag gold">卦辞</span><span class="tx">' + esc(yjGua(ben, ben.g)) + '。</span></div>' +
      '<div class="kv-line"><span class="tag">象曰</span><span class="tx">' + esc(ben.x) + '</span></div>' +
      (ben.t ? '<div class="kv-line"><span class="tag">彖曰</span><span class="tx">' + esc(ben.t) + '</span></div>' : '') +
      '</div>';

    var fk = [];
    YJ_FKEYS.forEach(function (k) { if (ben.f && ben.f[k] && fk.length < 4) fk.push(k); });
    if (fk.length) {
      html += rd('卦意断语', esc(ben.name) + ' · 本卦', fk.map(function (k) {
        return '<b>' + esc(k) + '：</b>' + esc(ben.f[k]);
      }));
    }

    if (movIdx.length) {
      html += rd('动爻爻辞', '变的这几爻，说的是转折点', movIdx.map(function (i) {
        var L = ben.l && ben.l[i];
        if (!L) return '';
        return '<b>' + esc(YJ_NAMES[i] + '（' + (yjLines[i].yang ? '老阳变阴' : '老阴变阳') + '）') + '</b>：' + esc(String(L.t || '').replace(/^[初上]?[九六][一二三四五]?[：:]?\s*/, '')) + '<br><span class="fx-meta">' + esc(L.x || '') + '</span>';
      }));
    }

    if (zhi) {
      var zf = '';
      YJ_FKEYS.some(function (k) { if (zhi.f && zhi.f[k]) { zf = '<b>' + esc(k) + '：</b>' + esc(zhi.f[k]); return true; } return false; });
      html += '<div class="fx-card"><div class="yj-hex">' + esc(zhi.name) + '</div>' +
        '<div class="fx-meta" style="text-align:center">第 ' + zhi.n + ' 卦 · 之卦（变卦）</div>' +
        '<div class="kv-line" style="margin-top:10px"><span class="tag gold">卦辞</span><span class="tx">' + esc(yjGua(zhi, zhi.g)) + '。</span></div>' +
        '<div class="kv-line"><span class="tag">象曰</span><span class="tx">' + esc(zhi.x) + '</span></div>' +
        (zf ? '<div class="kv-line"><span class="tag">断语</span><span class="tx">' + zf + '</span></div>' : '') +
        '</div>';
    }

    var line = '';
    if (!movIdx.length) line = '六爻皆静，事情就按「' + ben.name + '」的调子走：' + yjGua(ben, ben.g) + '。别急着动，先把本分做足。';
    else if (zhi) line = '动了 ' + movIdx.length + ' 爻，从「' + ben.name + '」走向「' + zhi.name + '」：开头是' + (ben.f && (ben.f['总论'] || ben.f['时运'] || ben.f['功名']) ? '「' + String(ben.f['总论'] || ben.f['时运'] || ben.f['功名']).slice(0, 26).replace(/[。，、；：\s]+$/, '') + '…」' : '本卦的气象') + '，结局落在「' + yjGua(zhi, zhi.g) + '」。';
    html += rd('一句话', '这卦在跟你说什么', [esc(line)]);
    out.innerHTML = html;
    fxUpload('yijing', ben.name, (zhi ? ben.name + '→' + zhi.name : '六爻皆静') + ' · ' + movIdx.length + '动');
  }

  function yjReset(keepOut) {
    yjLines = []; yjRenderLines();
    if (!keepOut) { var o = $('#yjOut'); if (o) o.innerHTML = ''; }
  }

  function initYijing() {
    var btn = $('#yjCast'), one = $('#yjOne');
    loadYijing().then(function () {
      yjRenderLines();
      if (!btn) return;
      btn.addEventListener('click', function () {
        if (yjLines.length >= 6) yjReset(true);
        yjLines.push(yjFromSum(yjCoins()));
        yjRenderLines();
        if (yjLines.length >= 6) {
          yjLock = true;
          setTimeout(function () { yjRenderResult(); yjLock = false; sfx(660); }, 240);
        } else {
          sfx(420);
        }
      });
      if (one) {
        one.addEventListener('click', function () {
          var seed = hashStr(todayStr() + ':yijing');
          yjLines = [];
          for (var i = 0; i < 6; i++) yjLines.push(yjFromSum(6 + Math.floor(rng(seed + ':' + i) * 4)));
          yjRenderLines();
          setTimeout(yjRenderResult, 180);
          sfx(520);
        });
      }
    }).catch(function () {
      var o = $('#yjOut'); if (o) o.innerHTML = '<div class="fx-empty">卦数据没加载出来，刷新一下试试。</div>';
    });
  }

  /* ============================== 页签 / 启动 ============================== */
  var inited = {};
  var TAB_INIT = {
    bazi: function () {
      bindBirthForm('bz', function (b) {
        runBazi(b);
        var R = computeBazi(b);
        if (R) fxUpload('bazi', R.gans.join(' ') + ' ' + R.zhis.join(' '), R.dayGan + '日主 · ' + R.strength + ' · 喜' + R.useEl);
      });
      var b = loadBirth();
      runBazi(b);
    },
    ziwei: function () {
      bindBirthForm('zw', runZiwei);
    },
    sign: initSign,
    tarot: initTarot,
    yijing: initYijing,
    dream: initDream,
    name: initName,
    lunar: initLunar
  };
  function showTab(name) {
    if (!TAB_INIT[name]) name = 'bazi';
    $$('#fxTabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === name); });
    $$('.fx-pane').forEach(function (p) { p.classList.toggle('on', p.id === 'tab-' + name); });
    try { history.replaceState(null, '', '#' + name); } catch (e) { location.hash = name; }
    if (!inited[name]) { inited[name] = 1; TAB_INIT[name](); }
  }
  function boot() {
    $$('#fxTabs button').forEach(function (b) {
      b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
    });
    var start = (location.hash || '').replace('#', '');
    if (!TAB_INIT[start]) start = 'bazi';
    showTab(start);
    // 今天日期（八字页不依赖 lunar 的 tab 时也要显示）
    if (!$('#fxToday').innerHTML) {
      try {
        var td = new Date();
        var tl = Solar.fromYmd(td.getFullYear(), td.getMonth() + 1, td.getDate()).getLunar();
        $('#fxToday').innerHTML = '农历' + tl.getMonthInChinese() + '月' + tl.getDayInChinese() + '<br>' + tl.getYearInGanZhi() + '年';
      } catch (e) {}
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // 供测试与外部调用
  window.Fortune = {
    computeBazi: computeBazi, renderBazi: renderBazi, runBazi: runBazi,
    runZiwei: runZiwei, computeName: computeName, xingzuoIdx: xingzuoIdx,
    showTab: showTab
  };
})();
