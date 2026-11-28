/* Simple Artillery Game — процедурный ландшафт: рельеф, река, грунты, деревья, постройки */
(function () {
  const AR = window.AR = window.AR || {};

  const SOIL = {
    grass: { name: 'Луг (твёрдый)', hard: 1.0, color: [0.42, 0.55, 0.31] },
    field: { name: 'Пашня (мягкий)', hard: 0.45, color: [0.60, 0.53, 0.35] },
    sand:  { name: 'Песок (очень мягкий)', hard: 0.25, color: [0.78, 0.70, 0.50] }
  };
  AR.SOIL = SOIL;

  AR.Terrain = function (seed) {
    this.seed = seed;
    const size = AR.CONFIG.MAP_SIZE;
    const half = size / 2;
    this.size = size;
    const seg = 110;
    this.seg = seg;
    const cell = size / seg;

    const hNoise = new AR.Noise2D(seed);
    const sNoise = new AR.Noise2D(seed ^ 0x9E3779B9);
    const fNoise = new AR.Noise2D(seed ^ 0x51ED2701);
    const rnd = AR.Util.makeRng(seed ^ 0x1234567);

    // Река: путь вдоль X с колебаниями по Z
    const ph1 = rnd() * 6.28, ph2 = rnd() * 6.28, ph3 = rnd() * 6.28;
    this.riverZ = function (x) {
      return 320 * Math.sin(x / 560 + ph1) + 180 * Math.sin(x / 260 + ph2) + 140 * Math.sin(x / 900 + ph3);
    };
    this.riverDist = function (x, z) { return Math.abs(z - this.riverZ(x)); };

    // Высота
    function rawHeight(x, z) {
      const n = hNoise.fbm((x + half) / 430, (z + half) / 430, 4, 2.0, 0.5);
      // База выше уровня воды, холмы положительные, редкие низины у воды
      let h = 3 + Math.max(0, n - 0.30) * 85 - Math.max(0, 0.30 - n) * 15;
      // Река: русло
      const dR = Math.abs(z - (320 * Math.sin(x / 560 + ph1) + 180 * Math.sin(x / 260 + ph2) + 140 * Math.sin(x / 900 + ph3)));
      const bed = 50;
      if (dR < bed) {
        const t = 1 - dR / bed;
        const s = Math.min(1, t * t * 2.2);
        h = AR.Util.lerp(h, -6.0, s);
      }
      // Край карты: подъём, чтобы видеть границу
      const edge = Math.max(Math.abs(x), Math.abs(z));
      if (edge > half - 90) h += (edge - (half - 90)) * 0.16;
      return h;
    }

    // Сетка высот (совпадает с мешем)
    const H = new Float32Array((seg + 1) * (seg + 1));
    for (let i = 0; i <= seg; i++) {
      for (let j = 0; j <= seg; j++) {
        const x = -half + i * cell, z = -half + j * cell;
        H[i * (seg + 1) + j] = rawHeight(x, z);
      }
    }
    this._H = H;

    this.heightAt = function (x, z) {
      const fx = (x + half) / cell, fz = (z + half) / cell;
      const i = AR.Util.clamp(Math.floor(fx), 0, seg - 1), j = AR.Util.clamp(Math.floor(fz), 0, seg - 1);
      const tx = fx - i, tz = fz - j;
      const h00 = H[i * (seg + 1) + j], h10 = H[(i + 1) * (seg + 1) + j];
      const h01 = H[i * (seg + 1) + j + 1], h11 = H[(i + 1) * (seg + 1) + j + 1];
      return AR.Util.lerp(AR.Util.lerp(h00, h10, tx), AR.Util.lerp(h01, h11, tx), tz);
    };

    this.slopeAt = function (x, z) {
      const d = cell;
      const hx = this.heightAt(x + d, z) - this.heightAt(x - d, z);
      const hz = this.heightAt(x, z + d) - this.heightAt(x, z - d);
      return Math.sqrt(hx * hx + hz * hz) / (2 * d);
    };

    // Грунт
    this.soilAt = function (x, z) {
      const dR = this.riverDist(x, z);
      if (dR < 62) return 'sand';
      const n = sNoise.fbm((x + half) / 340, (z + half) / 340, 3, 2.0, 0.55);
      if (n > 0.56) return 'field';
      return 'grass';
    };

    // Вода: точка над руслом?
    this.isWaterAt = function (x, z) {
      return this.heightAt(x, z) < AR.CONFIG.WATER_Y && this.riverDist(x, z) < 120;
    };

    /* Препятствия (столкновения снарядов) */
    this.obstacles = []; // {type:'tree'|'building'|'rock', x,z,r,h, mesh, hp}
    this.addObstacle = function (o) { this.obstacles.push(o); };

    /* Список коллизий снаряда с рельефом/водой/препятствием */
    this.checkImpact = function (p) {
      const h = this.heightAt(p.x, p.z);
      if (p.y <= h) {
        return { point: p.clone(), ground: true, water: this.isWaterAt(p.x, p.z) };
      }
      if (p.y <= AR.CONFIG.WATER_Y && this.heightAt(p.x, p.z) < AR.CONFIG.WATER_Y) {
        return { point: new THREE.Vector3(p.x, AR.CONFIG.WATER_Y, p.z), ground: false, water: true };
      }
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.dead) continue;
        const dx = p.x - o.x, dz = p.z - o.z, dy = p.y - o.y0;
        if (dx * dx + dz * dz < o.r * o.r && dy > -1 && dy < o.h) {
          return { point: p.clone(), ground: false, water: false, obstacle: o };
        }
      }
      return null;
    };

    /* ---------------- МЕШ ---------------- */
    this.buildMesh = function (scene) {
      const geo = new THREE.PlaneGeometry(size, size, seg, seg);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const y = this.heightAt(x, z);
        pos.setY(i, y);
        let c = SOIL[this.soilAt(x, z)].color;
        let r = c[0], g = c[1], b = c[2];
        // вариации и высотная подсветка
        const v = fNoise.get((x + half) / 30, (z + half) / 30);
        const shade = AR.Util.clamp(0.82 + v * 0.3 + y * 0.006, 0.6, 1.15);
        r *= shade; g *= shade; b *= shade;
        if (y < AR.CONFIG.WATER_Y + 1.2) { r = 0.55; g = 0.50; b = 0.36; } // русло
        colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1.0, metalness: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      scene.add(mesh);
      this.mesh = mesh;

      // Вода
      const wGeo = new THREE.PlaneGeometry(size, size, 1, 1);
      wGeo.rotateX(-Math.PI / 2);
      const wMat = new THREE.MeshStandardMaterial({ color: 0x3d6e8f, transparent: true, opacity: 0.75, roughness: 0.4 });
      const water = new THREE.Mesh(wGeo, wMat);
      water.position.y = AR.CONFIG.WATER_Y;
      scene.add(water);
      this.waterMesh = water;
    };

    /* ---------------- ДЕКОР ---------------- */
    this.scatter = function (scene, avoidPoints) {
      avoidPoints = avoidPoints || [];
      function farFromAvoid(x, z, minD) {
        for (let k = 0; k < avoidPoints.length; k++) {
          const dx = x - avoidPoints[k].x, dz = z - avoidPoints[k].z;
          if (dx * dx + dz * dz < minD * minD) return false;
        }
        return true;
      }
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4d2e, flatShading: true, roughness: 1 });
      const pineMat = new THREE.MeshStandardMaterial({ color: 0x2e5230, flatShading: true, roughness: 1 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x5a7d3a, flatShading: true, roughness: 1 });
      let placed = 0, attempts = 0;
      while (placed < 95 && attempts < 1400) {
        attempts++;
        const x = AR.Util.randRange(rnd, -half + 40, half - 40);
        const z = AR.Util.randRange(rnd, -half + 40, half - 40);
        if (this.riverDist(x, z) < 80) continue;
        if (this.isWaterAt(x, z)) continue;
        const slope = this.slopeAt(x, z);
        if (slope > 0.45) continue;
        if (!farFromAvoid(x, z, 30)) continue;
        const forest = fNoise.fbm((x + half) / 260, (z + half) / 260, 3, 2, 0.5);
        if (forest < 0.52 && rnd() > 0.18) continue;
        const y = this.heightAt(x, z);
        const s = AR.Util.randRange(rnd, 0.8, 1.5);
        const g = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * s, 0.3 * s, 2.4 * s, 5), trunkMat);
        trunk.position.y = 1.2 * s;
        g.add(trunk);
        let topH;
        if (rnd() > 0.5) {
          topH = 3.6 * s;
          const crown = new THREE.Mesh(new THREE.ConeGeometry(1.5 * s, topH, 6), pineMat);
          crown.position.y = 2.2 * s + topH / 2;
          g.add(crown);
        } else {
          topH = 2.8 * s;
          const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 * s, 0), leafMat);
          crown.position.y = 2.2 * s + 1.2 * s;
          crown.scale.y = 0.85;
          g.add(crown);
        }
        g.position.set(x, y, z);
        g.rotation.y = rnd() * 6.28;
        trunk.castShadow = true;
        scene.add(g);
        this.addObstacle({ type: 'tree', x: x, z: z, y0: y, r: 0.8, h: 2.4 * s + topH, mesh: g, hp: 1, s: s });
        placed++;
      }

      // Камни
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a8a84, flatShading: true, roughness: 1 });
      for (let i = 0; i < 14; i++) {
        const x = AR.Util.randRange(rnd, -half + 60, half - 60);
        const z = AR.Util.randRange(rnd, -half + 60, half - 60);
        if (this.isWaterAt(x, z) || this.riverDist(x, z) < 70) continue;
        if (!farFromAvoid(x, z, 26)) continue;
        const y = this.heightAt(x, z);
        const s = AR.Util.randRange(rnd, 0.8, 2.6);
        const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), rockMat);
        rock.position.set(x, y + s * 0.35, z);
        rock.scale.y = 0.7;
        rock.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
        rock.castShadow = true;
        scene.add(rock);
        this.addObstacle({ type: 'rock', x: x, z: z, y0: y, r: s * 0.8, h: s, mesh: rock, hp: 3, s: s });
      }

      // Деревня (несколько домов кластером)
      let vx, vz, tries = 0;
      do {
        vx = AR.Util.randRange(rnd, -half + 260, half - 260);
        vz = AR.Util.randRange(rnd, -half + 260, half - 260);
        tries++;
      } while (tries < 200 && (this.isWaterAt(vx, vz) || this.riverDist(vx, vz) < 110));
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xb9a98c, flatShading: true, roughness: 1 });
      const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a4a38, flatShading: true, roughness: 1 });
      this.villageCenter = { x: vx, z: vz };
      const nH = AR.Util.randInt(rnd, 5, 8);
      for (let i = 0; i < nH; i++) {
        const ang = rnd() * 6.28, dist = AR.Util.randRange(rnd, 8, 42);
        const x = vx + Math.sin(ang) * dist, z = vz + Math.cos(ang) * dist;
        if (this.isWaterAt(x, z)) continue;
        const y = this.heightAt(x, z);
        const w = AR.Util.randRange(rnd, 6, 10), l = AR.Util.randRange(rnd, 6, 10), h = AR.Util.randRange(rnd, 3.4, 5.5);
        const house = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), wallMat);
        house.position.set(x, y + h / 2, z);
        house.rotation.y = rnd() * 6.28;
        house.castShadow = true;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, l) * 0.75, h * 0.55, 4), roofMat);
        roof.position.y = h * 0.5 + h * 0.28;
        roof.rotation.y = house.rotation.y + Math.PI / 4;
        house.add(roof);
        scene.add(house);
        this.addObstacle({ type: 'building', x: x, z: z, y0: y, r: Math.max(w, l) * 0.62, h: h * 1.1, mesh: house, hp: 4 });
      }
    };

    /* Топ-вид для миникарты/брифинга */
    this.renderTopView = function (canvas, markers) {
      const ctx = canvas.getContext('2d');
      const W = canvas.width, Hh = canvas.height;
      const img = ctx.createImageData(W, Hh);
      for (let py = 0; py < Hh; py++) {
        for (let px = 0; px < W; px++) {
          const x = (px / W - 0.5) * size;
          const z = (py / Hh - 0.5) * size;
          const y = this.heightAt(x, z);
          let r, g, b;
          if (y < AR.CONFIG.WATER_Y) { r = 40; g = 80; b = 110; }
          else {
            const c = SOIL[this.soilAt(x, z)].color;
            const shade = AR.Util.clamp(0.65 + y * 0.02, 0.45, 1.35);
            r = c[0] * shade * 255; g = c[1] * shade * 255; b = c[2] * shade * 255;
          }
          const idx = (py * W + px) * 4;
          img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      if (markers) {
        ctx.font = 'bold 13px sans-serif';
        for (const m of markers) {
          const px = (m.x / size + 0.5) * W, py = (m.z / size + 0.5) * Hh;
          ctx.strokeStyle = m.color; ctx.fillStyle = m.color;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(px, py, 7, 0, 6.28); ctx.stroke();
          ctx.fillText(m.label, px + 10, py + 4);
        }
      }
    };
  };
})();
