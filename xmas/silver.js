const noelSilver = (() => {
  const { clamp, lerp, smoothstep } = THREE.MathUtils;
  const TAU = 2 * Math.PI;
  const timing = {
    launch: 2.08, summit: 6.62, chase: 7.02, beadTravel: 22.8,
    decorate: 8.53, decorateEnd: 10.42, ready: 10.78
  };
  const helix = { turns: 6.0, phase: 0.82 };
  const contacts = [
    { time: 0.69, x: -1.29, z: 1.04 },
    { time: 1.62, x: 0.20, z: 1.27 }
  ];

  function climb(elapsed) {
    const t = clamp((elapsed - timing.launch) / (timing.summit - timing.launch), 0, 1);
    return lerp(t, smoothstep(t, 0, 1), 0.36);
  }

  function sampleHelix(point, height, yaw, bottom, top) {
    const theta = helix.phase - height * helix.turns * TAU;
    const radius = 0.035 + 2.38 * (1 - height) ** 0.96;
    const x = Math.cos(theta - yaw) * radius;
    const z = Math.sin(theta - yaw) * radius;
    const near = smoothstep(z / radius, -0.35, 0.62);
    point.set(x, lerp(bottom, top - 0.04, height) + 0.085 * x / radius * near * (1 - height), z);
    return point;
  }

  function makeStar() {
    const positions = [];
    const outline = Array.from({ length: 10 }, (_, i) => {
      const angle = Math.PI / 2 + i * Math.PI / 5;
      const radius = i % 2 === 0 ? 1 : 0.435;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius, 0];
    });
    for (let i = 0; i < 10; i++) {
      const next = outline[(i + 1) % 10];
      positions.push(0, 0, 0.41, ...outline[i], ...next, 0, 0, -0.41, ...next, ...outline[i]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 facet, local;
        void main() {
          facet = normalize(normalMatrix * normal);
          local = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 facet, local;
        void main() {
          vec3 n = normalize(facet);
          float key = smoothstep(-0.20, 0.88, dot(n, normalize(vec3(-0.47, 0.8, 0.65))));
          float glint = pow(max(0.0, dot(n, normalize(vec3(0.62, 0.27, 0.84)))), 12.0);
          float center = exp(-6.8 * dot(local.xy, local.xy));
          vec3 metal = mix(vec3(0.25, 0.40, 0.58), vec3(1.08, 1.24, 1.43), key);
          gl_FragColor = vec4(metal + vec3(0.82, 0.91, 1.0) * (glint + center * 0.38), 1.0);
        }
      `
    });
    return new THREE.Mesh(geometry, material);
  }

  function makeFlare() {
    return new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { intensity: { value: 1 }, settled: { value: 0 } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: `
        varying vec2 spot;
        void main() {
          spot = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float intensity, settled;
        varying vec2 spot;
        float spike(vec2 p, float width, float falloff) {
          return exp(-abs(p.y) * width) * exp(-abs(p.x) * falloff)
            * (1.0 - smoothstep(0.54, 1.0, abs(p.x)));
        }
        void main() {
          float r = length(spot);
          vec2 diagonal = vec2(spot.x + spot.y, spot.x - spot.y) * 0.7071;
          float horizontal = spike(spot, 230.0, 4.8);
          float vertical = spike(spot.yx, 184.0, 6.1);
          float facets = spike(diagonal, 148.0, 8.3) + spike(diagonal.yx, 154.0, 8.3);
          float shafts = 0.85 * horizontal + 0.62 * vertical + 0.36 * facets;
          float core = 1.5 * exp(-r * r * 133.0);
          float mist = 0.13 * exp(-r * r * 16.0);
          float light = (core * 0.62 + mist + shafts * (0.26 + 0.74 * settled)) * intensity;
          gl_FragColor = vec4(0.70, 0.89, 1.2, light);
        }
      `
    }));
  }

  function wire(points, material) {
    return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), material);
  }

  function bellFactory() {
    const profile = [[0.023, 0.04], [0.083, 0.024], [0.116, -0.042],
      [0.130, -0.134], [0.181, -0.209]];
    const ribs = [];
    const at = ([r, y], angle) => new THREE.Vector3(r * Math.cos(angle), y, r * Math.sin(angle));
    for (let i = 0; i < 16; i++) {
      const angle = i * TAU / 16;
      for (let j = 1; j < profile.length; j++) ribs.push(at(profile[j - 1], angle), at(profile[j], angle));
    }
    for (const ring of [profile[1], profile[3], profile[4]]) {
      for (let i = 0; i < 32; i++) ribs.push(at(ring, i * TAU / 32), at(ring, (i + 1) * TAU / 32));
    }
    const edge = new THREE.LineBasicMaterial({ color: 0xdfa856 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xd7a05e, emissive: 0x4c2d08,
      emissiveIntensity: 0.54, roughness: 0.34, metalness: 0.22 });
    const clapper = new THREE.SphereGeometry(0.032, 10, 7);
    const lip = new THREE.TorusGeometry(0.180, 0.009, 6, 28);
    return () => {
      const bell = new THREE.Group();
      bell.add(wire(ribs, edge));
      const rim = new THREE.Mesh(lip, metal);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = -0.209;
      bell.add(rim);
      const tongue = new THREE.Mesh(clapper, metal);
      tongue.position.y = -0.226;
      bell.add(tongue);
      return bell;
    };
  }

  function bulbFactory() {
    const glass = new THREE.LatheGeometry([[0, -0.18], [0.043, -0.164], [0.080, -0.117],
      [0.097, -0.051], [0.082, 0.012], [0.047, 0.055], [0.036, 0.073]]
      .map(([x, y]) => new THREE.Vector2(x, y)), 14);
    const socket = new THREE.CylinderGeometry(0.034, 0.047, 0.065, 10);
    const base = new THREE.MeshStandardMaterial({ color: 0xb59b75, metalness: 0.38, roughness: 0.38 });
    const colors = [0xe32a52, 0xffc65b, 0x46bb9b, 0x80baff, 0xc17bfc, 0xf0e5ce];
    const materials = colors.map(color => new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 1.32, roughness: 0.24, metalness: 0.08
    }));
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = glowCanvas.height = 96;
    const context = glowCanvas.getContext('2d');
    const glow = context.createRadialGradient(48, 48, 0, 48, 48, 48);
    glow.addColorStop(0, 'rgba(255,255,255,.96)');
    glow.addColorStop(0.19, 'rgba(255,255,255,.54)');
    glow.addColorStop(0.44, 'rgba(255,255,255,.22)');
    glow.addColorStop(0.71, 'rgba(255,255,255,.045)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, 96, 96);
    const glowTexture = new THREE.CanvasTexture(glowCanvas);
    const halos = colors.map(color => new THREE.SpriteMaterial({
      map: glowTexture, color, opacity: 0.68,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true
    }));
    return index => {
      const bulb = new THREE.Group();
      const hue = index % colors.length;
      bulb.add(new THREE.Mesh(glass, materials[hue]));
      const cap = new THREE.Mesh(socket, base);
      cap.position.y = 0.079;
      const halo = new THREE.Sprite(halos[hue]);
      halo.position.y = -0.058;
      halo.scale.setScalar(0.64);
      halo.name = 'bulb-halo';
      bulb.add(cap, halo);
      return bulb;
    };
  }

  function snowflakeFactory() {
    const points = [];
    const vertex = (x, y) => new THREE.Vector3(x, y - 0.118, 0);
    for (let i = 0; i < 6; i++) {
      const angle = i * TAU / 6;
      const x = Math.cos(angle), y = Math.sin(angle);
      points.push(vertex(0, 0), vertex(x * 0.146, y * 0.146));
      for (const side of [-1, 1]) {
        points.push(vertex(x * 0.089, y * 0.089),
          vertex(x * 0.125 + side * y * 0.038, y * 0.125 - side * x * 0.038));
      }
    }
    const material = new THREE.LineBasicMaterial({ color: 0xa9d7f0 });
    return () => wire(points, material);
  }

  function create(scene, camera, bottom, top) {
    const star = makeStar();
    const flare = makeFlare();
    star.renderOrder = 10;
    flare.renderOrder = 11;
    scene.add(star, flare);

    const makeBell = bellFactory();
    const makeBulb = bulbFactory();
    const makeSnowflake = snowflakeFactory();
    const { photos, makeFrame } = noelPhotoFrames;
    const photoSlots = [3, 10, 15, 16, 21, 28];
    const hook = new THREE.LineBasicMaterial({ color: 0xc6a46b });
    const strand = [new THREE.Vector3(0, 0.085, 0), new THREE.Vector3(0, 0, 0)];
    const decorations = Array.from({ length: 32 }, (_, i) => {
      const photo = photos[photoSlots.indexOf(i)];
      const item = photo ? makeFrame(photo) : i % 5 === 2 ? makeBell() : i % 7 === 4 ? makeSnowflake() : makeBulb(i);
      const angle = i * 1.618;
      const holder = new THREE.Group();
      holder.add(item, wire(strand, hook));
      scene.add(holder);
      return { holder, item, angle, photo, height: 0.045 + i * 0.028 };
    });

    const starPoint = new THREE.Vector3();
    const takeoff = new THREE.Vector3();
    function update(elapsed, yaw, motion, time) {
      if (elapsed < timing.launch) {
        const [first, second] = contacts;
        if (elapsed < first.time) {
          const t = elapsed / first.time;
          starPoint.set(lerp(-2.08, first.x, t), 0.27 + 0.91 * (1 - t * t), lerp(0.78, first.z, t));
        } else if (elapsed < second.time) {
          const t = (elapsed - first.time) / (second.time - first.time);
          starPoint.set(lerp(first.x, second.x, t), 0.27 + 2.65 * t * (1 - t), lerp(first.z, second.z, t));
        } else {
          const t = (elapsed - second.time) / (timing.launch - second.time);
          sampleHelix(takeoff, 0, yaw, bottom, top);
          starPoint.set(lerp(second.x, takeoff.x, t), lerp(0.27, takeoff.y + 0.09, t) + 0.24 * t * (1 - t),
            lerp(second.z, takeoff.z, t));
        }
      } else {
        const height = climb(elapsed);
        sampleHelix(starPoint, height, yaw, bottom, top);
        starPoint.y += 0.09 + 0.35 * smoothstep(height, 0.78, 1);
        starPoint.x *= 1 - smoothstep(height, 0.97, 1);
        starPoint.z *= 1 - smoothstep(height, 0.97, 1);
      }

      const settled = smoothstep(elapsed, timing.summit - 0.06, timing.summit + 0.52);
      const firstBounce = Math.exp(-Math.pow((elapsed - contacts[0].time) * 15, 2));
      const secondBounce = Math.exp(-Math.pow((elapsed - contacts[1].time) * 15, 2));
      const hit = firstBounce + secondBounce;
      starPoint.y -= 0.062 * hit;
      star.position.copy(starPoint);
      star.rotation.set(0.12 * Math.sin(time * 2.5) * motion,
        -yaw + motion * (1 - settled) * Math.sin(elapsed * 4.1) * 0.62,
        motion * (1 - settled) * (0.42 * Math.sin(elapsed * 5.7) + elapsed * 1.72));
      star.scale.set(0.275 + hit * 0.037, 0.275 - hit * 0.055, 0.275);
      flare.position.copy(starPoint);
      flare.quaternion.copy(camera.quaternion);
      flare.scale.setScalar(lerp(0.74, 1.42, settled));
      flare.material.uniforms.settled.value = settled;
      flare.material.uniforms.intensity.value = 0.40 + 0.42 * settled + hit * 0.80
        + 0.26 * motion * Math.exp(-Math.pow((elapsed - timing.summit - 0.24) * 2.4, 2));

      const reveal = (elapsed - timing.decorate) / (timing.decorateEnd - timing.decorate);
      for (const { holder, item, angle, photo, height } of decorations) {
        const appear = smoothstep(reveal, height - 0.045, height + 0.085);
        holder.visible = appear > 0;
        if (!holder.visible) continue;
        sampleHelix(holder.position, height, yaw, bottom, top);
        holder.position.y -= 0.09 * (1 - height) + 0.028;
        const scale = lerp(1.14, 0.60, height);
        holder.scale.setScalar(scale * appear);
        holder.rotation.y = -yaw + 0.52 * Math.sin(angle);
        if (photo) {
          const facing = helix.phase - height * helix.turns * TAU - yaw;
          holder.position.x += 0.079 * Math.cos(facing);
          holder.position.z += 0.079 * Math.sin(facing);
          holder.rotation.y = Math.PI / 2 - facing;
        }
        item.rotation.z = motion * (0.085 + 0.23 * (1 - appear)) * Math.sin(time * 2.2 + angle);
      }
    }

    return { update };
  }

  return { timing, helix, contacts, create };
})();
