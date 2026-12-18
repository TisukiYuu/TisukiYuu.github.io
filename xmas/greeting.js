(() => {
  const canvas = document.getElementById('handwritten-greeting');
  const ink = canvas.getContext('2d');
  const panel = document.querySelector('.wish-panel');
  const poem = document.getElementById('poem-track');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const goldenInk = document.documentElement.dataset.treeTemplate === 'fireworks';
  const inkTheme = goldenInk ? getComputedStyle(document.documentElement) : null;
  const width = 438;
  const height = 239;
  const greetingText = canvas.textContent.trim() || '圣诞快乐';
  const characters = Array.from(greetingText).filter(character => !/\s/u.test(character));
  const isClassicEnglish = /^merry christmas$/iu.test(greetingText);
  const latinText = greetingText.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\s+/gu, ' ');
  const isLatin = typeof latinStrokes !== 'undefined' && /^[\x20-\x7E]+$/u.test(latinText);
  const isSignature = greetingText === '圣诞快乐';
  const duration = isClassicEnglish ? 3880
    : isLatin ? Math.min(11500, Math.max(3250, latinText.length * 250))
    : Math.max(3880, characters.length * 820);
  canvas.setAttribute('aria-label', '手写 ' + greetingText);

  // Centerlines are drawn with a flexible nib, in the order they would be written.
  const letters = {
    M: [54, [[-9,1],[-2,-1],[6,-14],[15,-37],[24,-48],[27,-45],[25,-29],[22,-14],
      [21,-2],[24,-3],[34,-25],[46,-45],[51,-47],[51,-41],[46,-23],[43,-8],[45,-1],[52,0],[59,-7]]],
    e: [25, [[0,0],[8,-5],[17,-13],[21,-20],[20,-24],[16,-25],[11,-21],[7,-14],
      [6,-7],[9,-1],[15,1],[22,-1],[30,-8]]],
    r: [27, [[0,0],[7,-7],[13,-19],[16,-24],[19,-23],[16,-18],[23,-19],[25,-16],
      [23,-12],[20,-5],[22,-1],[28,0],[33,-6]]],
    y: [44, [[0,0],[7,-9],[11,-21],[14,-24],[12,-15],[9,-5],[11,0],[16,-1],[23,-10],
      [30,-23],[29,-14],[25,3],[21,17],[14,25],[8,26],[5,22],[8,17],[18,12],[32,4],[44,-3]]],
    C: [45, [[40,-31],[47,-40],[45,-47],[38,-50],[28,-50],[17,-45],[8,-34],
      [3,-23],[4,-11],[10,-3],[21,1],[33,-2],[44,-12]]],
    h: [34, [[0,0],[7,-13],[13,-31],[20,-46],[26,-50],[28,-47],[25,-38],[18,-29],[10,-22],
      [5,-9],[4,0],[11,-10],[21,-22],[26,-23],[29,-18],[26,-10],[24,-3],[27,0],[33,-1],[40,-7]]],
    i: [19, [[0,0],[6,-9],[12,-23],[13,-23],[10,-14],[8,-6],[10,-1],[15,0],[24,-5]],
      [[14,-34],[15,-35],[16,-36]]],
    s: [26, [[0,0],[8,-10],[15,-23],[18,-26],[20,-24],[18,-18],[20,-12],[22,-6],
      [20,-1],[15,1],[9,0],[6,-4],[10,-6],[19,-2],[25,-1],[32,-6]]],
    t: [26, [[0,0],[7,-10],[16,-27],[23,-41],[25,-44],[23,-39],[17,-25],[11,-11],[9,-4],
      [12,0],[18,0],[25,-3],[33,-10]], [[2,-19],[10,-20],[20,-21],[28,-20],[31,-19]]],
    m: [49, [[0,0],[7,-10],[12,-22],[15,-23],[14,-14],[11,-4],[12,-2],[17,-14],[23,-22],
      [28,-23],[31,-20],[27,-10],[24,-1],[26,-2],[31,-13],[38,-22],[43,-22],[46,-19],
      [45,-13],[42,-6],[43,-1],[49,0],[55,-6]]],
    a: [29, [[0,0],[7,-9],[16,-21],[23,-24],[28,-23],[29,-19],[25,-15],[25,-9],[20,-2],
      [14,1],[9,-2],[7,-7],[8,-14],[13,-21],[21,-24],[28,-22],[28,-13],[25,-5],[28,0],[35,-4]]]
  };

  function addCurves(points, originX, originY, scale, strokes, brush = scale, taper = false) {
    const coords = points.map(([x, y]) => [originX + x * scale, originY + y * scale]);
    const sampled = [coords[0]];
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[Math.max(0, i - 1)];
      const p1 = coords[i];
      const p2 = coords[i + 1];
      const p3 = coords[Math.min(coords.length - 1, i + 2)];
      for (let segment = 1; segment <= 4; segment++) {
        const t = segment / 4;
        sampled.push(p1.map((value, axis) => 0.5 * (
          2 * value + (-p0[axis] + p2[axis]) * t +
          (2 * p0[axis] - 5 * value + 4 * p2[axis] - p3[axis]) * t * t +
          (-p0[axis] + 3 * value - 3 * p2[axis] + p3[axis]) * t * t * t
        )));
      }
    }
    strokes.push({ points: sampled, brush, taper });
  }

  const strokes = [];
  function writeWord(word, left, baseline, scale) {
    const details = [];
    let x = left;
    for (const character of word) {
      const [advance, main, extra] = letters[character];
      addCurves(main, x, baseline, scale, strokes);
      if (extra) details.push([extra, x]);
      x += advance * scale;
    }
    for (const [points, start] of details) addCurves(points, start, baseline, scale, strokes);
  }
  function writeEnglish() {
    writeWord('Merry', 66, 83, 1.55);
    writeWord('Christmas', 23, 177, 1.30);
    addCurves([[388,177],[405,170],[423,163],[425,171],[416,186],[392,200],[350,207],
      [297,207],[241,201],[192,200],[159,205],[147,213],[154,219],[178,215]], 0, 0, 1, strokes);
  }

  function latinLines(text, limit) {
    const lines = [];
    let letters = '';
    let advance = 0;
    const measure = word => Array.from(word, character => latinStrokes[character][0])
      .reduce((total, width) => total + width, 0);

    function pushLine() {
      if (letters) lines.push({ letters, advance });
      letters = '';
      advance = 0;
    }

    for (const word of text.split(' ')) {
      const wordAdvance = measure(word);
      const space = letters ? latinStrokes[' '][0] : 0;
      if (advance + space + wordAdvance > limit) pushLine();
      if (letters) {
        letters += ' ';
        advance += latinStrokes[' '][0];
      }
      for (const character of word) {
        const width = latinStrokes[character][0];
        if (advance + width > limit) pushLine();
        letters += character;
        advance += width;
      }
    }

    pushLine();
    return lines;
  }

  function writeLatin(text) {
    const rowHeight = 35;
    let low = Math.min(0.22, 1 / Math.sqrt(text.length));
    let high = 6.85;
    for (let step = 0; step < 13; step++) {
      const scale = (low + high) / 2;
      const numberOfLines = latinLines(text, (width - 40) / scale).length;
      if (scale * numberOfLines * rowHeight <= height - 26) low = scale;
      else high = scale;
    }
    const scale = low;
    const lines = latinLines(text, (width - 40) / scale);
    const top = (height - lines.length * rowHeight * scale) / 2;

    for (const [row, { letters: line, advance }] of lines.entries()) {
      const originX = (width - advance * scale) / 2;
      const baseline = top + (23 + rowHeight * row) * scale;
      let x = 0;
      let run = [];
      let marks = [];
      let wasLetter = false;
      function trace(path) {
        addCurves(path, originX, baseline, scale, strokes, scale * 0.62, true);
      }
      function endRun() {
        if (run.length) trace(run);
        run = [];
      }
      function endWord() {
        endRun();
        marks.forEach(trace);
        marks = [];
      }

      for (const character of line) {
        const [advance, glyph] = latinStrokes[character];
        if (character === ' ') {
          endWord();
          wasLetter = false;
          x += advance;
          continue;
        }

        const letter = /[A-Za-z]/.test(character);
        if (!letter) endWord();
        const paths = glyph.map(path => path.map(([px, py]) => [x + px, py]));
        if (character === 'i' || character === 'j') marks.push(paths.shift());
        if (character === 't') marks.push(paths.pop());

        for (const [part, path] of paths.entries()) {
          const tail = run.at(-1);
          const head = path[0];
          const dx = tail ? head[0] - tail[0] : 0;
          const dy = tail ? head[1] - tail[1] : 0;
          const join = part === 0 && wasLetter && letter && tail
            && dx >= -1.1 && Math.hypot(dx, dy) < 10.4 && Math.abs(dy) < 7.4;

          if (!join) {
            endRun();
          } else if (Math.hypot(dx, dy) > 1) {
            run.push([tail[0] + dx * 0.33, tail[1] + dy * 0.34 + 0.23],
              [tail[0] + dx * 0.70, tail[1] + dy * 0.76 + 0.12]);
          }
          run.push(...path);
        }
        if (!letter) endWord();
        wasLetter = letter;
        x += advance;
      }

      endWord();
    }
  }

  function writeChristmasSignature() {
    // Original centerlines, shaped as one wordmark. Short exits are drawn with
    // the adjoining stroke so they do not look like separate connecting wires.
    const signature = [
      { x: 19, y: 69, scale: 1.01, runs: [
        [[24,24],[37,21],[57,18],[67,17],[69,21],[64,32],[55,41],[44,49],[30,54],[14,58]],
        [[32,29],[42,36],[57,48],[70,54],[83,55],[91,52]],
        [[32,67],[48,65],[65,63],[70,61]],
        [[53,53],[52,61],[50,72],[49,82],[37,86],[23,88],[18,87],[33,85],[56,83],[76,82],
          [88,84],[95,86],[105,81],[114,74],[124,73]]
      ] },
      { x: 120, y: 68, scale: 0.995, runs: [
        [[18,17],[25,20],[32,26]],
        [[8,44],[18,42],[27,40],[28,44],[25,57],[24,74],[27,76],[36,69]],
        [[88,20],[80,23],[66,30],[55,35]],
        [[73,32],[71,46],[69,60],[76,62],[87,60]],
        [[72,48],[84,45],[91,45]],
        [[57,48],[60,48],[60,54],[58,64],[62,65],[74,63]],
        [[41,35],[48,31],[52,34],[45,47],[46,51],[54,52],[50,64],[44,75],[36,81]],
        [[36,62],[45,66],[56,75],[71,82],[86,84],[99,83],[110,77],[118,68],[126,62]]
      ] },
      { x: 220, y: 64, scale: 0.98, runs: [
        [[17,37],[14,48],[10,54]],
        [[26,14],[29,19],[28,42],[26,67],[25,86]],
        [[34,37],[39,40],[43,44]],
        [[45,36],[56,34],[68,31],[76,32],[76,38],[72,48]],
        [[38,55],[52,53],[70,51],[88,51],[94,53]],
        [[58,13],[59,23],[58,44],[55,58],[52,69],[45,79],[32,86]],
        [[60,57],[66,69],[76,78],[90,85],[99,85],[107,82],[115,77],[122,81]]
      ] },
      { x: 323, y: 65, scale: 0.985, runs: [
        [[74,15],[66,17],[51,22],[36,26],[29,25],[29,32],[26,48],[27,53],[39,52],[57,49],
          [72,47],[84,48],[89,51]],
        [[52,33],[54,41],[54,58],[53,73],[51,84],[45,85],[36,79]],
        [[31,64],[26,73],[17,80]],
        [[70,63],[77,68],[84,75],[90,80],[96,81],[103,78],[108,71]]
      ] }
    ];
    for (const glyph of signature) {
      for (const run of glyph.runs) {
        addCurves(run, glyph.x, glyph.y, glyph.scale, strokes, 2.88, true);
      }
    }
  }

  function joinStrokes(from, to, em) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    if (dx < -em * 0.17 || Math.hypot(dx, dy) > em * 0.80) return false;
    addCurves([from, [from[0] + em * 0.075, from[1] + em * 0.018],
      [from[0] + dx * 0.62, from[1] + dy * 0.75 + em * 0.026], to],
    0, 0, 1, strokes, em * 0.010, true);
    return true;
  }

  function writeChinese() {
    const rows = Math.ceil(characters.length / 5);
    const columns = Math.ceil(characters.length / rows);
    const em = Math.min(108, (width - 36) / columns, (height - 48) / rows);
    const top = (height - em * rows) / 2 - em * 0.075;

    for (let row = 0; row < rows; row++) {
      const line = characters.slice(row * columns, (row + 1) * columns);
      const left = (width - line.length * em) / 2;
      let previous;
      for (const [column, character] of line.entries()) {
        const x = left + column * em;
        const y = top + row * em + Math.sin(column * 1.62 - 0.7) * em * 0.048;
        const glyph = typeof hanziMedians === 'undefined' ? null : hanziMedians[character];
        if (!glyph) {
          strokes.push({ mark: character, x: x + em * 0.5, y: y + em * 0.54, em });
          previous = undefined;
          continue;
        }

        const paths = glyph.map(median => median.map(([horizontal, vertical]) => {
          const lift = (900 - vertical) / 1024;
          return [x + (0.060 + 0.91 * horizontal / 1024 + (0.50 - lift) * 0.16) * em,
            y + (0.062 + 0.87 * lift) * em];
        }));
        if (previous && !joinStrokes(previous, paths[0][0], em)) {
          const endpoints = paths.flatMap(path => [path[0], path.at(-1)]);
          const closest = endpoints.reduce((best, point) => {
            const distance = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
            return distance < best.distance ? { point, distance } : best;
          }, { point: paths[0][0], distance: Infinity });
          joinStrokes(previous, closest.point, em);
        }
        for (const [number, path] of paths.entries()) {
          if (number > 0) {
            const prior = paths[number - 1].at(-1);
            const next = path[0];
            const gap = Math.hypot(next[0] - prior[0], next[1] - prior[1]);
            if (gap < em * 0.25) joinStrokes(prior, next, em * 0.73);
          }
          addCurves(path, 0, 0, 1, strokes, em * 0.028, true);
        }
        previous = paths.at(-1).at(-1);
      }

      if (row === rows - 1 && previous && line.length > 1) {
        const right = Math.min(width - 12, left + line.length * em + 3);
        const low = top + (row + 1) * em + em * 0.23;
        addCurves([previous, [right - em * 0.17, previous[1] - em * 0.025],
          [right, low - em * 0.38], [right - em * 0.29, low - em * 0.13],
          [left + line.length * em * 0.59, low],
          [left + line.length * em * 0.33, low - em * 0.035],
          [left + line.length * em * 0.25, low + em * 0.032]],
        0, 0, 1, strokes, em * 0.015, true);
      }
    }
  }

  if (isSignature) writeChristmasSignature();
  else if (isClassicEnglish) writeEnglish();
  else if (isLatin) writeLatin(latinText);
  else writeChinese();

  const segments = [];
  let distance = 0;
  for (const { points, brush, taper, mark, x: markX, y: markY, em } of strokes) {
    if (mark) {
      segments.push({ mark, x: markX, y: markY, em, start: distance, end: distance + em * 0.37 });
      distance += em * 0.39;
      continue;
    }
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const [endX, endY] = points[i];
      const length = Math.hypot(endX - x, endY - y);
      if (length < 0.01) continue;
      const downstroke = Math.max(0, (endY - y) / length);
      const swell = taper ? 0.75 + 0.27 * Math.sin(Math.PI * (i - 0.35) / points.length) : 1;
      const nib = taper ? 1.58 + 0.46 * downstroke : 1.35 + 1.55 * downstroke;
      const size = nib * brush * swell;
      segments.push({ x, y, endX, endY, start: distance, end: distance + length, size });
      distance += length;
    }
    distance += taper ? 2.8 : 5;
  }

  let painted = 0;
  let index = 0;
  let written = 0;
  function paintTo(progress) {
    const target = distance * progress;
    while (index < segments.length && painted < target) {
      const segment = segments[index];
      if (target <= segment.start) break;
      if (segment.mark) {
        if (target < segment.end) break;
        ink.font = `italic ${segment.em * 0.80}px "Kaiti SC", KaiTi, serif`;
        ink.textAlign = 'center';
        ink.textBaseline = 'middle';
        ink.fillText(segment.mark, segment.x, segment.y);
        painted = segment.end;
        index++;
        continue;
      }
      const end = Math.min(target, segment.end);
      const length = segment.end - segment.start;
      const from = (Math.max(segment.start, painted) - segment.start) / length;
      const to = (end - segment.start) / length;
      const dx = segment.endX - segment.x;
      const dy = segment.endY - segment.y;
      ink.lineWidth = segment.size;
      ink.beginPath();
      ink.moveTo(segment.x + dx * from, segment.y + dy * from);
      ink.lineTo(segment.x + dx * to, segment.y + dy * to);
      ink.stroke();
      painted = end;
      if (end >= segment.end) index++;
    }
  }

  function resizeInk() {
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const { width: displayWidth, height: displayHeight } = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(displayWidth * scale));
    canvas.height = Math.max(1, Math.round(displayHeight * scale));
    ink.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ink.lineCap = ink.lineJoin = 'round';
    const gradient = ink.createLinearGradient(0, 10, width, height - 12);
    gradient.addColorStop(0, goldenInk ? '#fffbf2' : '#fffaf6');
    gradient.addColorStop(0.64, inkTheme ? inkTheme.getPropertyValue('--pink-soft').trim() : '#fff2f7');
    gradient.addColorStop(1, inkTheme ? inkTheme.getPropertyValue('--pink').trim() : '#ffd2e5');
    ink.strokeStyle = gradient;
    ink.fillStyle = gradient;
    painted = index = 0;
    paintTo(written);
  }

  const original = poem.firstElementChild;
  const echo = original.cloneNode(true);
  echo.setAttribute('aria-hidden', 'true');
  poem.append(echo);
  new ResizeObserver(() => {
    poem.style.setProperty('--poem-duration', (original.offsetHeight / 13) + 's');
  }).observe(original);
  new ResizeObserver(resizeInk).observe(canvas);
  resizeInk();

  function revealPoem() {
    canvas.dataset.writing = 'complete';
    panel.classList.add('revealed');
  }

  document.addEventListener('noel:tree-ready', event => {
    let start = event.detail;
    canvas.dataset.writing = 'active';
    panel.classList.add('tree-ready');
    function write(now) {
      start ??= now;
      const time = Math.min(1, (now - start) / duration);
      written = reduce.matches ? 1 : time - 0.104 * Math.sin(time * 2 * Math.PI);
      paintTo(written);
      if (written < 1) requestAnimationFrame(write);
      else revealPoem();
    }
    requestAnimationFrame(write);
  }, { once: true });
})();
