const noelInput = (() => {
  const sky = document.getElementById('sky');
  const context = sky.getContext('2d');
  const scene = document.getElementById('scene');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 880px)');
  const flakes = Array.from({ length: matchMedia('(pointer: coarse)').matches ? 360 : 660 }, () => {
    const depth = Math.pow(Math.random(), 1.72);
    return {
      x: Math.random(),
      y: Math.random(),
      depth,
      speed: 16 + depth * 54 + Math.random() * 13,
      drift: 1.8 + depth * 17,
      phase: Math.random() * Math.PI * 2,
      size: 0.5 + depth * 2.1 + Math.random() * 0.43,
      alpha: 0.21 + depth * 0.46 + Math.random() * 0.16
    };
  });

  const snowSprite = document.createElement('canvas');
  snowSprite.width = snowSprite.height = 20;
  const snowBrush = snowSprite.getContext('2d');
  const ice = snowBrush.createRadialGradient(10, 10, 0, 10, 10, 10);
  ice.addColorStop(0, 'rgba(255,252,253,1)');
  ice.addColorStop(0.28, 'rgba(255,250,255,.91)');
  ice.addColorStop(0.65, 'rgba(239,235,250,.29)');
  ice.addColorStop(1, 'rgba(227,221,245,0)');
  snowBrush.fillStyle = ice;
  snowBrush.fillRect(0, 0, 20, 20);

  let yaw = 0, targetYaw = 0;
  let pitch = 0, targetPitch = 0;
  let zoom = 1, targetZoom = 1;
  let cursorStrength = 0, hasPointer = false;
  let cursorX = 0, cursorY = 0, goalX = 0, goalY = 0;
  let previous = null;
  let width = 1, height = 1;
  let lastTime;
  let sceneRect;
  const fingers = new Map();
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

  function resize() {
    width = sky.clientWidth;
    height = sky.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.55);
    sky.width = Math.round(width * ratio);
    sky.height = Math.round(height * ratio);
    context.setTransform(sky.width / width, 0, 0, sky.height / height, 0, 0);
    sceneRect = scene.getBoundingClientRect();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', () => { sceneRect = scene.getBoundingClientRect(); }, { passive: true });
  new ResizeObserver(resize).observe(scene);
  resize();

  function aim(x, y) {
    goalX = x;
    goalY = y;
    if (!hasPointer && cursorStrength < 0.02) {
      cursorX = x;
      cursorY = y;
    }
    hasPointer = true;
  }

  function multiplyZoom(multiplier) {
    targetZoom = clamp(targetZoom * multiplier, 0.68, compact.matches ? 1.28 : 1.42);
  }

  function rotate(dx, dy) {
    targetYaw += dx * 0.0057;
    targetPitch = clamp(targetPitch + dy * 0.0035, -0.23, 0.37);
  }

  window.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('a, button, input, textarea, .wish-panel')) return;
    if (event.pointerType === 'touch' && event.target !== scene) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    previous = null;
    aim(event.clientX, event.clientY);
  });

  window.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch' || fingers.has(event.pointerId)) aim(event.clientX, event.clientY);
    const last = fingers.get(event.pointerId);
    if (!last) return;
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) {
      release(event);
      return;
    }
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size === 1) {
      rotate(event.clientX - last.x, event.clientY - last.y);
      return;
    }
    const [a, b] = fingers.values();
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (previous > 0 && distance > 0) multiplyZoom(distance / previous);
    previous = distance;
  });

  function release(event) {
    fingers.delete(event.pointerId);
    previous = null;
    if (event.pointerType === 'touch') hasPointer = false;
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('pointerout', event => {
    if (event.relatedTarget === null) {
      hasPointer = false;
      fingers.delete(event.pointerId);
      previous = null;
    }
  });
  window.addEventListener('blur', () => {
    fingers.clear();
    previous = null;
    hasPointer = false;
  });

  window.addEventListener('wheel', event => {
    if (compact.matches && event.target !== scene && !event.ctrlKey) return;
    event.preventDefault();
    multiplyZoom(Math.exp(-clamp(event.deltaY, -230, 230) * 0.0015));
  }, { passive: false });

  const wrap = (value, range) => (value % range + range) % range;
  const auroraCanvas = document.createElement('canvas');
  const auroraContext = auroraCanvas.getContext('2d');
  const curtains = [
    { base: 0.62, wave: 0.19, frequency: 5.5, phase: 0.75, rise: 0.42, alpha: 0.36,
      edge: [99, 249, 181], crown: [63, 122, 178] },
    { base: 0.50, wave: 0.12, frequency: 7.4, phase: 1.95, rise: 0.33, alpha: 0.25,
      edge: [88, 190, 227], crown: [148, 101, 222] },
    { base: 0.385, wave: 0.115, frequency: 5.6, phase: 2.05, rise: 0.23, alpha: 0.19,
      edge: [111, 205, 177], crown: [153, 107, 190] }
  ];
  function paintAurora(columns, rows) {
    auroraCanvas.width = columns;
    auroraCanvas.height = rows;
    const image = auroraContext.createImageData(columns, rows);
    const pixels = new Float32Array(image.data.length);
    for (const curtain of curtains) {
      const { base, wave, frequency, phase, rise, alpha, edge, crown } = curtain;
      for (let x = 0; x < columns; x++) {
        const u = x / (columns - 1);
        const curve = u * frequency + phase;
        const foot = base + wave * Math.sin(curve) + 0.041 * Math.sin(curve * 2.32);
        const heightAtX = rise * (0.83 + 0.19 * Math.cos(curve));
        const ray = 0.65 + 0.19 * Math.sin(u * 116 + Math.sin(curve) * 6) + 0.11 * Math.sin(u * 231);
        const waveLight = 0.65 + 0.35 * Math.sin(curve * 1.62) ** 2;
        const silhouette = 0.51 + 0.49 * Math.sin(Math.PI * u) ** 0.72;
        const brightness = alpha * ray * waveLight * silhouette;
        const first = Math.max(0, Math.floor((foot - heightAtX) * rows));
        const last = Math.min(rows - 1, Math.ceil((foot + heightAtX * 0.22) * rows));
        for (let y = first; y <= last; y++) {
          const skyY = (y + 0.5) / rows;
          const lift = (foot - skyY) / heightAtX;
          const strength = lift >= 0 ? Math.max(0, 1 - lift) ** 2.65 : Math.max(0, 1 + lift / 0.22) ** 3;
          const horizon = 1 - THREE.MathUtils.smoothstep(skyY, 0.64, 0.91);
          const blend = clamp(lift * 1.48, 0, 1);
          const i = (y * columns + x) * 4;
          const light = brightness * strength * horizon * (1 - pixels[i + 3]);
          for (let channel = 0; channel < 3; channel++) {
            pixels[i + channel] += (edge[channel] + (crown[channel] - edge[channel]) * blend) * light;
          }
          pixels[i + 3] += light;
        }
      }
    }
    for (let i = 0; i < pixels.length; i += 4) {
      const alpha = pixels[i + 3];
      const inverse = alpha > 0.001 ? 1 / alpha : 0;
      for (let channel = 0; channel < 3; channel++) {
        image.data[i + channel] = pixels[i + channel] * inverse;
      }
      image.data[i + 3] = alpha * 255;
    }
    auroraContext.putImageData(image, 0, 0);
  }

  paintAurora(360, 168);

  let snowTime = 0;
  function drawSnow(delta) {
    if (!reduce.matches) snowTime += delta;
    context.clearRect(0, 0, width, height);
    const travel = width + 28;
    const fall = height + 28;
    for (const flake of flakes) {
      const sway = Math.sin(snowTime * (0.7 + flake.depth * 0.36) + flake.phase) * flake.drift;
      const wind = snowTime * (3 + 12 * flake.depth);
      const x = wrap(flake.x * travel + sway + wind + yaw * (41 + 80 * flake.depth), travel) - 14;
      const y = wrap(flake.y * fall + snowTime * flake.speed, fall) - 14;
      const radius = flake.size;
      context.globalAlpha = flake.alpha;
      context.drawImage(snowSprite, x - radius, y - radius * 1.14, 2 * radius, 2.28 * radius);
    }
    context.globalAlpha = 1;
  }

  const cursor = new THREE.Vector3();
  function update(now) {
    const delta = lastTime === undefined ? 1 / 60 : clamp((now - lastTime) / 1000, 0, 0.1);
    lastTime = now;
    const ease = 1 - Math.exp(-delta * 12);
    yaw += (targetYaw - yaw) * ease;
    pitch += (targetPitch - pitch) * ease;
    zoom += (targetZoom - zoom) * ease;
    cursorX += (goalX - cursorX) * ease;
    cursorY += (goalY - cursorY) * ease;
    const pointerHeight = 1 - 2 * (goalY - sceneRect.top) / Math.max(1, sceneRect.height);
    const pointerSide = 2 * (goalX - sceneRect.left) / Math.max(1, sceneRect.width) - 1;
    const halfWidth = 0.32 + 0.64 * clamp((0.68 - pointerHeight) / 1.35, 0, 1);
    const edge = clamp((halfWidth - Math.abs(pointerSide)) / 0.29, 0, 1);
    const vertical = clamp((0.87 - Math.abs(pointerHeight + 0.025)) / 0.18, 0, 1);
    const targetSpread = hasPointer ? Math.pow(edge * vertical, 1.2) : 0;
    const pressure = 1 - Math.exp(-delta * (targetSpread > cursorStrength ? 13.4 : 9.3));
    cursorStrength += (targetSpread - cursorStrength) * pressure;
    if (targetSpread === 0 && cursorStrength < 0.001) cursorStrength = 0;
    cursor.set(clamp(2 * (cursorX - sceneRect.left) / Math.max(1, sceneRect.width) - 1, -1, 1),
      clamp(1 - 2 * (cursorY - sceneRect.top) / Math.max(1, sceneRect.height), -1, 1), cursorStrength);
    drawSnow(delta);
  }

  return { update, cursor, aurora: auroraCanvas, get dragging() { return fingers.size > 0; }, get yaw() { return yaw; }, get pitch() { return pitch; }, get zoom() { return zoom; } };
})();
