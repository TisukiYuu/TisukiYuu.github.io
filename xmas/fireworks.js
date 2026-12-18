const noelFireworks = (() => {
  const { clamp, lerp, smoothstep } = THREE.MathUtils;
  const TAU = Math.PI * 2;
  const launch = 1.08;
  const crownTime = 6.04;
  const finaleTime = 6.52;
  const ready = 8.18;
  const orbits = [[0.92, 26.95], [0.48, -24.80], [3.18, 23.25], [4.20, -26.20]];
  const trails = orbits.length;
  const photoHeights = [0.17, 0.31, 0.43, 0.54, 0.66, 0.76];
  const displays = [
    [0.08, -1.69, 2.82, 0.62, 1.00, 0.32],
    [0.33, 1.74, 4.46, -0.42, 0.86, 0.96],
    [0.62, -0.35, 4.87, -1.19, 0.77, 0.48],
    [0.93, 2.31, 2.44, 0.14, 1.02, 0.15],
    [1.32, -1.28, 5.31, -0.78, 0.87, 0.78],
    [1.98, 1.90, 5.50, -0.44, 0.99, 0.13],
    [2.51, -2.37, 4.42, -1.16, 0.77, 0.61],
    [3.01, 0.44, 5.86, -1.60, 0.86, 0.44],
    [3.56, 2.36, 5.09, -0.79, 0.75, 0.90],
    [4.06, -1.92, 5.67, -1.44, 0.73, 0.24],
    [4.62, 1.65, 5.89, -1.70, 0.74, 0.72],
    [6.39, -2.31, 5.08, -0.47, 1.19, 0.92],
    [6.47, 2.24, 4.98, -0.45, 1.17, 0.69],
    [6.52, 0.00, 5.61, -1.32, 1.14, 0.41],
    [6.63, -3.48, 3.82, 0.92, 1.12, 0.24],
    [6.68, 3.53, 3.63, 0.73, 1.16, 0.56],
    [6.86, -1.75, 3.37, 1.18, 0.92, 0.31],
    [6.92, 1.69, 3.46, 0.91, 0.98, 0.08],
    [7.12, -2.83, 4.73, -0.34, 1.02, 0.81],
    [7.23, 2.95, 5.10, -0.12, 0.91, 0.47]
  ];

  function cameraView(elapsed, motion) {
    const pullback = motion ? smoothstep(elapsed, 0.56, 2.58) : 1;
    return { zoom: lerp(1.52, 1, pullback), pitch: lerp(0.12, 0, pullback), shift: lerp(0.08, 0, pullback) };
  }

  function create(scene, camera, engine, mobile) {
    const theme = document.documentElement.dataset.treeTheme;
    const palettes = new Map([
      ['rose', [1.65, 0.65, 1.22]], ['ice', [0.54, 1.05, 1.98]], ['pine', [0.39, 1.26, 0.72]]
    ]);
    const accent = palettes.get(theme) ?? [1, 1, 1];
    const palette = `
      vec3 sceneLight(vec3 color, float hue) {
        if (${!palettes.has(theme) && theme !== 'festive'}) return color;
        float strength = dot(color, vec3(0.2126, 0.7152, 0.0722));
        vec3 tint = vec3(${accent.map(value => value.toFixed(2)).join(', ')});
        if (${theme === 'festive'}) {
          tint = 0.93 + 0.57 * cos(6.2831853 * (hue + vec3(0.0, 0.667, 0.333)));
        }
        float white = smoothstep(0.80, 2.05, strength) * 0.37;
        return strength * mix(tint, vec3(1.0), white);
      }
    `;
    let seed = 321467;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const spread = width => (random() - 0.5) * width;
    const optics = {
      time: engine.clock, elapsed: engine.intro, motion: engine.motion,
      yaw: engine.sceneYaw, resolution: engine.screenSize,
      pixelScale: engine.pixelScale, pointScale: engine.pointScale, zoom: engine.particleZoom,
      brush: engine.brush, brushActive: engine.brushActive
    };
    const angles = orbits.map(([offset, rate]) => `(${offset.toFixed(2)} + h * (${rate.toFixed(2)}))`);

    const flight = `
      uniform float time, elapsed, motion, yaw, pixelScale, pointScale, zoom;
      uniform vec2 resolution;

      float progression(float id) {
        float t = clamp((elapsed - ${launch.toFixed(2)} - id * 0.095) / (4.86 - id * 0.075), 0.0, 1.0);
        return mix(t, smoothstep(0.0, 1.0, t), 0.31);
      }

      vec3 track(float h, float id) {
        float theta = id < 0.5 ? ${angles[0]} :
          id < 1.5 ? ${angles[1]} : id < 2.5 ? ${angles[2]} : ${angles[3]};
        theta -= yaw;
        float radius = 0.045 + 2.32 * pow(1.0 - h, 0.94);
        radius *= 1.0 + 0.038 * sin(theta * 2.0 + id * 1.75) * (1.0 - h);
        radius *= 1.0 - smoothstep(0.955, 1.0, h);
        float lift = 0.045 * sin(theta + id) * (1.0 - h);
        return vec3(radius * cos(theta), mix(0.38 + id * 0.115, 5.56, h) + lift, radius * sin(theta));
      }
    `;

    const vertex = `
      attribute vec4 data;
      attribute vec4 spark;
      uniform float kind, brushActive;
      uniform sampler2D brush;
      varying vec3 lightColor;
      varying float power, profile, tilt;
      ${flight}
      ${palette}

      void main() {
        vec3 point = position;
        float size = data.w;
        float phase = spark.w;
        float h = position.x, id = position.y;
        vec3 velocity = vec3(0.0);
        power = 0.0;
        profile = 0.0;
        tilt = 0.0;
        lightColor = vec3(1.0, 0.60, 0.23);

        if (kind < 0.5) {
          float progress = progression(id);
          point = track(h, id);
          vec2 radial = normalize(point.xz + vec2(0.00001));
          vec2 tangent = vec2(-radial.y, radial.x);
          float reveal = smoothstep(h - 0.006, h + 0.017, progress);
          float linger = exp(-31.0 * abs(progress - h));
          float drift = motion * sin(phase + time * 1.8 + h * 31.0);
          point.xz += radial * (data.x + drift * 0.011) + tangent * data.z;
          point.y += data.y + drift * 0.012;
          float face = smoothstep(-0.55, 0.56, point.z / (length(point.xz) + 0.02));
          float blink = 0.64 + 0.36 * pow(0.5 + 0.5 * sin(time * motion * 3.9 + phase), 4.0);
          lightColor = mix(vec3(0.60, 0.24, 0.060), vec3(1.32, 0.90, 0.42), spark.x);
          power = reveal * blink * spark.y * (0.40 + 0.51 * face + 0.43 * linger);
          profile = spark.z;
        } else if (kind < 1.5) {
          point = track(h, id);
          vec2 radial = normalize(point.xz + vec2(0.00001));
          point.xz += radial * data.x + vec2(-radial.y, radial.x) * data.z;
          point.y += data.y;
          float reveal = smoothstep(h + 0.006, h + 0.050, progression(id));
          float flicker = 0.80 + 0.20 * sin(time * motion * (1.6 + 0.54 * fract(phase)) + phase);
          lightColor = spark.rgb * 1.88;
          power = reveal * flicker;
          profile = 2.0;
        } else if (kind < 2.5) {
          float current = progression(id);
          float tail = data.x;
          float along = current - tail * 0.146;
          point = track(clamp(along, 0.0, 1.0), id);
          point.xz += vec2(data.y, data.z) * tail * 0.22;
          point.y += spark.x * tail * 0.17;
          float enter = smoothstep(0.0, 0.023, along);
          float converge = 1.0 - smoothstep(0.965, 1.0, current);
          lightColor = mix(vec3(1.32, 0.66, 0.22), vec3(2.65, 1.77, 0.87), 1.0 - tail);
          power = enter * converge * exp(-tail * 3.56) * spark.y;
          profile = spark.z;
        } else if (kind < 3.5) {
          float age = elapsed - spark.x - spark.y;
          float t = max(0.0, age);
          float life = spark.z;
          float aspect = resolution.x / max(1.0, resolution.y);
          point.x *= mix(0.58, 1.0, smoothstep(0.44, 1.3, aspect));
          point += data.xyz * (1.0 - exp(-t * 2.11)) / 2.11;
          point.y -= 0.52 * t * t;
          float live = smoothstep(0.0, 0.072, age) * (1.0 - smoothstep(life * 0.42, life, t));
          float wink = 0.59 + 0.41 * pow(0.5 + 0.5 * sin(t * (13.0 + phase * 4.0) + phase * 7.0), 3.0);
          float core = 1.0 - smoothstep(0.03, 0.42, t);
          lightColor = mix(vec3(1.34, 0.62, 0.19), vec3(2.6, 1.80, 0.91), core + 0.14 * (1.0 - core));
          power = live * wink * (1.11 + core * 0.94);
          if (fract(phase * 2.35) < 0.46) {
            profile = 4.0;
            velocity = data.xyz * exp(-t * 2.11) - vec3(0.0, 1.04 * t, 0.0);
            size *= 1.45 + 1.12 * core;
          }
        } else {
          float spin = yaw + time * motion * 0.13;
          point.xz = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * point.xz;
          float pulse = motion * exp(-pow((elapsed - ${finaleTime.toFixed(2)} - 0.25) * 2.9, 2.0));
          float fade = smoothstep(1.45, 3.82, elapsed);
          lightColor = vec3(0.72, 0.36, 0.12) * (1.0 + pulse * 0.85);
          power = fade * spark.x * (0.26 + 0.27 * pulse);
        }

        if (kind < 0.5 || kind >= 1.5) {
          float hue = kind > 2.5 ? spark.x * 0.33 + position.x * 0.09 : h * 0.69 + id * 0.19;
          lightColor = sceneLight(lightColor, hue);
        }
        vec4 view = modelViewMatrix * vec4(point, 1.0);
        if (profile > 3.5) {
          vec3 ray = mat3(modelViewMatrix) * velocity;
          vec2 flow = ray.xy - view.xy * ray.z / view.z;
          tilt = atan(flow.x, -flow.y);
        }
        vec4 clip = projectionMatrix * view;
        if (kind < 1.5 && brushActive > 0.5) {
          vec2 screenPoint = clip.xy / clip.w * 0.5 + 0.5;
          vec2 shove = (texture2D(brush, screenPoint).rg * 255.0 - 128.0) / 9.0;
          clip.xy += shove * 2.0 * pixelScale / resolution * clip.w;
        }
        gl_Position = clip;
        float diameter = size * (11.0 / -view.z) * pointScale * zoom;
        gl_PointSize = clamp(diameter, 0.85, 95.0);
        float area = min(1.0, diameter / gl_PointSize);
        power *= area * area;
      }
    `;

    const fragment = `
      varying vec3 lightColor;
      varying float power, profile, tilt;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        float core = 1.0 - smoothstep(0.035, 0.62, r);
        float edge = 1.0 - smoothstep(0.59, 1.0, r);
        float light = 0.60 * core + 0.31 * exp(-5.5 * r * r) * edge;
        vec3 color = lightColor;
        if (profile > 3.5) {
          vec2 ray = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p;
          light = (0.87 * exp(-26.0 * abs(ray.x) - 2.95 * ray.y * ray.y)
            + 0.11 * exp(-7.0 * r * r)) * edge;
        } else if (profile > 2.5) {
          float cross = exp(-abs(p.x) * 2.7 - abs(p.y) * 49.0)
            + 0.44 * exp(-abs(p.x) * 37.0 - abs(p.y) * 4.6);
          light = (cross * 0.92 + exp(-18.0 * r * r) * 0.3) * edge;
        } else if (profile > 1.5) {
          float lens = exp(-45.0 * r * r);
          light = (0.95 * lens + 0.37 * exp(-8.5 * r * r)) * edge;
          color = mix(color, vec3(1.55, 1.40, 1.16), lens * 0.27);
        } else if (profile > 0.5) {
          light = 0.44 * exp(-5.7 * r * r) * edge;
        }
        float opacity = light * power;
        if (opacity < 0.003) discard;
        gl_FragColor = vec4(color, opacity);
      }
    `;

    function makePoints(name, kind, count, sample) {
      const positions = new Float32Array(count * 3);
      const data = new Float32Array(count * 4);
      const sparks = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        const p = sample(i);
        positions.set(p[0], i * 3);
        data.set(p[1], i * 4);
        sparks.set(p[2], i * 4);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('data', new THREE.BufferAttribute(data, 4));
      geometry.setAttribute('spark', new THREE.BufferAttribute(sparks, 4));
      const material = new THREE.ShaderMaterial({
        uniforms: { ...optics, kind: { value: kind } },
        vertexShader: vertex, fragmentShader: fragment,
        transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false
      });
      const points = new THREE.Points(geometry, material);
      points.name = name;
      points.frustumCulled = false;
      scene.add(points);
      return points;
    }

    function makeLines() {
      const vertices = [];
      const indices = [];
      const steps = 610;
      for (let k = 0; k < trails; k++) {
        for (let i = 0; i <= steps; i++) {
          const s = vertices.length / 3;
          vertices.push(i / steps, -1, k, i / steps, 1, k);
          if (i < steps) indices.push(s, s + 1, s + 2, s + 1, s + 3, s + 2);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(indices);
      const material = new THREE.ShaderMaterial({
        uniforms: optics,
        vertexShader: `
          varying float across, h, face, reveal, seed;
          ${flight}
          vec4 projected(float t, float k) {
            return projectionMatrix * modelViewMatrix * vec4(track(clamp(t, 0.0, 1.0), k), 1.0);
          }
          void main() {
            h = position.x;
            seed = position.z;
            across = position.y;
            vec4 center = projected(h, seed);
            vec4 a = projected(h - 0.002, seed), b = projected(h + 0.002, seed);
            vec2 tangent = normalize((b.xy / b.w - a.xy / a.w) * resolution + vec2(0.00001));
            vec2 normal = vec2(-tangent.y, tangent.x);
            center.xy += normal * across * pixelScale * mix(6.7, 4.2, h) * center.w / resolution;
            gl_Position = center;
            vec3 point = track(h, seed);
            face = smoothstep(-0.62, 0.62, point.z / (length(point.xz) + 0.03));
            reveal = smoothstep(h - 0.019, h + 0.008, progression(seed))
              * smoothstep(0.0, 0.018, h) * (1.0 - smoothstep(0.982, 1.0, h));
          }
        `,
        fragmentShader: `
          uniform float time, motion;
          varying float across, h, face, reveal, seed;
          ${palette}
          void main() {
            float x = abs(across);
            float filament = exp(-37.0 * x * x);
            float halo = exp(-6.5 * x * x) * (1.0 - smoothstep(0.67, 1.0, x));
            float sparkle = 0.73 + 0.27 * sin(h * 430.0 + seed * 31.0 + time * motion * 2.9);
            gl_FragColor = vec4(sceneLight(vec3(1.20, 0.77, 0.31), h * 0.69 + seed * 0.19), reveal * sparkle * mix(0.27, 0.76, face)
              * (0.64 * filament + 0.16 * halo));
          }
        `,
        side: THREE.DoubleSide, transparent: true, forceSinglePass: true,
        blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'fireworks-gold-tracks';
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    }

    function makeFlare(name, x, y, z, ground) {
      const material = new THREE.ShaderMaterial({
        uniforms: { strength: { value: 0 }, ground: { value: Number(ground) }, hue: { value: x * 0.11 + y * 0.095 } },
        vertexShader: `
          varying vec2 lens;
          void main() {
            lens = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float strength, ground, hue;
          varying vec2 lens;
          ${palette}
          float spoke(vec2 p, float width) {
            return exp(-abs(p.y) * width) * exp(-abs(p.x) * 4.2)
              * (1.0 - smoothstep(0.44, 1.0, abs(p.x)));
          }
          void main() {
            float r = length(lens);
            vec2 diagonal = vec2(lens.x + lens.y, lens.x - lens.y) * 0.7071;
            float rays = spoke(lens, 65.0) * 0.90 + spoke(lens.yx, 76.0) * 0.77
              + 0.62 * spoke(diagonal, 50.0) + 0.67 * spoke(diagonal.yx, 57.0);
            float fog = 0.31 * exp(-10.0 * r * r) + 0.075 * exp(-2.75 * r * r)
              * (1.0 - smoothstep(0.58, 1.0, r));
            float core = exp(-180.0 * r * r);
            float light = (1.8 * core + fog + rays * mix(0.79, 0.25, ground)) * strength;
            vec3 gold = mix(vec3(1.45, 0.63, 0.17), vec3(2.45, 1.84, 0.96), clamp(core + rays * 0.40, 0.0, 1.0));
            gl_FragColor = vec4(sceneLight(gold, hue), light);
          }
        `,
        transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      mesh.name = name;
      mesh.position.set(x, y, z);
      scene.add(mesh);
      return mesh;
    }

    const lines = makeLines();
    const dust = makePoints('fireworks-track-sparks', 0, mobile ? 9700 : 16900, i => {
      const core = random() < 0.72;
      const height = Math.pow(random(), 1.24);
      const width = core ? 0.046 : 0.33;
      const haze = i % 33 === 0;
      return [[height, i % trails, 0],
        [spread(width), spread(width * 1.12), spread(width * 0.75),
          haze ? 8 + random() * 8 : 0.86 + random() ** 1.7 * 4.1],
        [random(), core ? 0.39 + random() * 0.43 : 0.15 + random() * 0.29, haze ? 1 : 0, random() * TAU]];
    });

    const bulbColors = [0xff475a, 0xffd15c, 0x65ff9a, 0x75b6ff, 0xf18dff, 0xfff1ba, 0x6ff6dd]
      .map(hex => new THREE.Color(hex));
    const pointsPerTrail = mobile ? 34 : 43;
    const lightSamples = Array.from({ length: pointsPerTrail * trails }, (_, i) => {
      const height = 0.025 + 0.937 * Math.pow((Math.floor(i / trails) + 0.12 + random() * 0.7) / pointsPerTrail, 1.28);
      const hue = bulbColors[Math.floor(random() * bulbColors.length)];
      return [[height, i % trails, 0],
        [spread(0.13), spread(0.14), spread(0.10), 7.9 + random() ** 1.5 * 13.2],
        [hue.r, hue.g, hue.b, random() * TAU]];
    });
    const photos = noelPhotoFrames.photos.map((photo, index) => {
      const desiredHeight = photoHeights[index];
      const side = index % 2 ? 0.43 : -0.43;
      function score([[height, id]]) {
        const [phase, rate] = orbits[id];
        const angle = phase + height * rate;
        const x = Math.cos(angle);
        return Math.abs(height - desiredHeight) * 9 + Math.abs(x - side) * 0.65
          + (x * side < 0.08 ? 0.20 : 0) + (Math.sin(angle) < 0 ? 0.90 : 0);
      }
      const chosen = lightSamples.reduce((best, sample, i) => {
        const rank = score(sample);
        return rank < best.rank ? { i, rank } : best;
      }, { i: 0, rank: Infinity });
      const [[[height, id], [offset, lift, tangent]]] = lightSamples.splice(chosen.i, 1);
      return { holder: noelPhotoFrames.hang(photo, scene), height, id, offset, lift, tangent };
    });
    const lights = makePoints('fireworks-colored-lights', 1, lightSamples.length, i => lightSamples[i]);
    const heads = makePoints('fireworks-meteors', 2, trails * 160, i => {
      const index = i % 160;
      const core = index < 3;
      return [[0, Math.floor(i / 160), 0],
        [core ? 0 : random(), spread(0.47), spread(0.47),
          core ? [63, 39, 21][index] : 1.9 + random() ** 1.36 * 5.2],
        [spread(0.65), core ? [0.85, 1.11, 1.24][index] : 0.72 + random() * 0.72,
          core ? [3, 1, 2][index] : 0, 0]];
    });

    const spokes = mobile ? 40 : 66;
    const grains = mobile ? 8 : 11;
    const burstData = [];
    for (const [start, x, y, z, radius, hue] of displays) {
      for (let ray = 0; ray < spokes; ray++) {
        const theta = ray * TAU / spokes + spread(0.14);
        const depth = spread(1.65);
        const shell = Math.sqrt(1 - depth * depth);
        const speed = radius * (2.40 + random() * 1.80);
        const vx = Math.cos(theta) * shell * speed;
        const vy = Math.sin(theta) * shell * speed;
        const vz = depth * speed * 0.69;
        const directionLife = 0.68 + random() * 0.70;
        for (let j = 0; j < grains; j++) {
          const tail = j / grains;
          const jitter = 0.09 + 0.18 * tail;
          burstData.push([[x, y, z],
            [vx + spread(jitter), vy + spread(jitter), vz + spread(jitter),
              1.05 + (1 - tail) * 2.3 + random() * 1.5],
            [start, tail * (0.34 + hue * 0.21) + random() * 0.032,
              directionLife + tail * 0.24, random() * TAU]]);
        }
      }
    }
    const bursts = makePoints('fireworks-bursts', 3, burstData.length, i => burstData[i]);
    const embers = makePoints('fireworks-ground', 4, mobile ? 1150 : 2100, i => {
      const radius = 0.31 + Math.sqrt(random()) * 2.65;
      const theta = random() * TAU;
      return [[Math.cos(theta) * radius, 0.035 + random() ** 2 * 0.15, Math.sin(theta) * radius],
        [0, 0, 0, 0.9 + random() ** 2 * 3.5], [0.52 + random() * 0.43, 0, 0, 0]];
    });
    const crown = makeFlare('fireworks-crown', 0, 5.56, 0, false);
    const ground = makeFlare('fireworks-reflection', 0, 0.25, 1.16, true);
    const bloom = displays.map(([start, x, y, z, radius]) => ({
      start, x, radius, mesh: makeFlare('fireworks-burst-core', x, y, z, false)
    }));

    function update(elapsed, motion) {
      lines.visible = dust.visible = lights.visible = elapsed >= launch;
      for (const { holder, height, id, offset, lift, tangent } of photos) {
        const fraction = clamp((elapsed - launch - id * 0.095) / (4.86 - id * 0.075), 0, 1);
        const front = lerp(fraction, smoothstep(fraction, 0, 1), 0.31);
        const appear = smoothstep(front, height + 0.008, height + 0.087);
        holder.visible = appear > 0;
        if (!holder.visible) continue;
        const [phase, rate] = orbits[id];
        const angle = phase + height * rate - engine.sceneYaw.value;
        const radius = (0.045 + 2.32 * (1 - height) ** 0.94)
          * (1 + 0.038 * Math.sin(angle * 2 + id * 1.75) * (1 - height)) + offset + 0.09;
        holder.position.set(
          radius * Math.cos(angle) - Math.sin(angle) * tangent,
          lerp(0.38 + id * 0.115, 5.56, height) + 0.045 * Math.sin(angle + id) * (1 - height) + lift,
          radius * Math.sin(angle) + Math.cos(angle) * tangent
        );
        holder.rotation.set(0, Math.PI / 2 - angle,
          Math.sin(engine.clock.value * 2.26 + height * 48) * 0.075 * motion);
        holder.scale.setScalar(appear * lerp(1.16, 0.69, height));
      }
      heads.visible = Boolean(motion) && elapsed >= launch && elapsed < crownTime + 0.10;
      bursts.visible = Boolean(motion) && elapsed >= displays[0][0] && elapsed < 9.13;
      embers.visible = elapsed > 1.45;
      const flare = motion * smoothstep(elapsed, crownTime - 0.12, crownTime + 0.20)
        * (1 - smoothstep(elapsed, crownTime + 0.30, crownTime + 1.13));
      const gleam = smoothstep(elapsed, crownTime - 0.18, crownTime + 0.20);
      crown.visible = gleam > 0;
      crown.quaternion.copy(camera.quaternion);
      crown.scale.setScalar(1.47 + 2.14 * flare);
      crown.material.uniforms.strength.value = 0.84 * gleam + 2.36 * flare;
      const reflection = motion * Math.exp(-Math.pow((elapsed - (finaleTime + 0.16)) * 2.92, 2));
      ground.visible = reflection > 0.007;
      ground.quaternion.copy(camera.quaternion);
      ground.scale.set(2.6, 0.87, 1);
      ground.material.uniforms.strength.value = 1.84 * reflection;
      const frame = smoothstep(engine.screenSize.value.x / Math.max(1, engine.screenSize.value.y), 0.44, 1.3);
      for (const { start, x, radius, mesh } of bloom) {
        const age = elapsed - start;
        const flash = smoothstep(age, 0, 0.055) * (1 - smoothstep(age, 0.06, 0.30));
        mesh.visible = Boolean(motion) && flash > 0.005;
        if (!mesh.visible) continue;
        mesh.position.x = x * lerp(0.58, 1, frame);
        mesh.quaternion.copy(camera.quaternion);
        mesh.scale.setScalar(radius * (0.54 + flash * 0.67));
        mesh.material.uniforms.strength.value = flash * 0.98;
      }
    }

    return { update };
  }

  return { launch, ready, crownTime, finaleTime, cameraView, create };
})();
