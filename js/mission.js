/* Simple Artillery Game — миссия: генерация, брифинг, ход боя, корректировка, отчёт */
(function () {
  const AR = window.AR = window.AR || {};

  AR.Mission = function (opts) {
    this.gunId = opts.gunId;
    this.gunDef = AR.GUNS[opts.gunId];
    this.seed = opts.seed >>> 0;
    this.rng = AR.Util.makeRng(this.seed);
    this.weather = new AR.Weather(this.rng);
    this.terrain = new AR.Terrain(this.seed);
    this.targets = [];
    this.gun = null;
    this.shellsInFlight = [];
    this.time = 0;
    this.shots = 0;
    this.directHits = 0;
    this.shellSpent = {};
    this.killFeed = [];
    this.lastCorrection = '';
    this.finished = false;
    this.victory = false;
    this.gunCandidates = [];
    this.effects = null; // назначается снаружи

    /* --- Генерация карты и целей --- */
    this.generate = function (scene) {
      const rnd = this.rng;
      let cx, cz, tries = 0;
      do {
        cx = AR.Util.randRange(rnd, -420, 420);
        cz = AR.Util.randRange(rnd, -420, 420);
        tries++;
      } while (tries < 100 && this.terrain.isWaterAt(cx, cz));
      this.enemyCenter = { x: cx, z: cz };

      const comp = [];
      for (const item of AR.MISSION_COMPOSITION) {
        const def = AR.TARGET_DEFS[item.def];
        if (def.era !== this.gunDef.era) continue;
        if (item.chance !== undefined) {
          if (rnd() < item.chance) comp.push(item.def);
        } else {
          const n = AR.Util.randInt(rnd, item.min, item.max);
          for (let i = 0; i < n; i++) comp.push(item.def);
        }
      }
      if (!comp.includes('pz4')) comp.push('pz4');
      if (!comp.includes('squad')) comp.push('squad');

      function placeAround(radiusMin, radiusMax) {
        for (let t = 0; t < 60; t++) {
          const a = rnd() * 6.28;
          const d = AR.Util.randRange(rnd, radiusMin, radiusMax);
          const x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
          if (Math.abs(x) > 600 || Math.abs(z) > 600) continue;
          return { x: x, z: z };
        }
        return { x: cx, z: cz };
      }

      const placed = [];
      for (const defId of comp) {
        let p = placeAround(defId === 'squad' ? 30 : 55, defId === 'squad' ? 150 : 170);
        if (defId === 'mgbunker') p = placeAround(15, 60);
        for (let t = 0; t < 30 && this.terrain.isWaterAt(p.x, p.z); t++) p = placeAround(30, 170);
        const target = new AR.TargetEntity(defId, new THREE.Vector3(p.x, 0, p.z), scene, this.terrain, rnd,
          (k) => { this.killFeed.push({ name: k.def.name, reason: k.deathReason }); });
        target._obstacles = this.terrain.obstacles;
        this.targets.push(target);
        placed.push(p);
      }

      // Одиночные цели поодаль (рассредоточение)
      const extraN = AR.Util.randInt(rnd, 1, 2);
      for (let i = 0; i < extraN; i++) {
        const defId = AR.Util.pick(rnd, ['opel', 'sdkfz251', 'squad']);
        const a = rnd() * 6.28;
        const d = AR.Util.randRange(rnd, 220, 380);
        let x = AR.Util.clamp(cx + Math.sin(a) * d, -550, 550);
        let z = AR.Util.clamp(cz + Math.cos(a) * d, -550, 550);
        if (this.terrain.isWaterAt(x, z)) continue;
        const target = new AR.TargetEntity(defId, new THREE.Vector3(x, 0, z), scene, this.terrain, rnd,
          (k) => { this.killFeed.push({ name: k.def.name, reason: k.deathReason }); });
        target._obstacles = this.terrain.obstacles;
        this.targets.push(target);
        placed.push({ x: x, z: z });
      }

      // 3 позиции орудия: разные условия (высота, грунт), гарантированная дистанция
      const candidates = [];
      const avoid = placed.concat([{ x: cx, z: cz }]);
      const labels = ['А', 'Б', 'В'];
      const chosenAngles = [];
      function angDiff(a, b) {
        let d = Math.abs(a - b) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        return d;
      }
      for (let s = 0; s < 3; s++) {
        let bestP = null, bestScore = -1e9;
        let minD = 700, maxD = 1300;
        for (let relax = 0; relax < 3 && !bestP; relax++) {
          for (let t = 0; t < 400 && !bestP; t++) {
            const ang = rnd() * Math.PI * 2;
            const d = AR.Util.randRange(rnd, minD, maxD);
            const x = cx + Math.sin(ang) * d, z = cz + Math.cos(ang) * d;
            if (Math.abs(x) > 600 || Math.abs(z) > 600) continue;
            let ok = true;
            for (const pa of chosenAngles) {
              if (angDiff(ang, pa) < 0.6) { ok = false; break; }
            }
            if (!ok) continue;
            if (this.terrain.isWaterAt(x, z)) continue;
            if (this.terrain.riverDist(x, z) < 70) continue;
            for (const av of avoid) {
              const dx = x - av.x, dz = z - av.z;
              if (dx * dx + dz * dz < 55 * 55) { ok = false; break; }
            }
            if (!ok) continue;
            const slope = this.terrain.slopeAt(x, z);
            if (slope > 0.3) continue;
            const h = this.terrain.heightAt(x, z);
            const soil = this.terrain.soilAt(x, z);
            const hard = AR.SOIL[soil].hard;
            const score = h * 0.8 + hard * 30 + AR.Util.randRange(rnd, 0, 10);
            if (score > bestScore) { bestScore = score; bestP = { x: x, z: z, h: h, soil: soil, ang: ang }; }
          }
          if (!bestP) { minD = 650; maxD = 1350; }
        }
        if (!bestP) {
          // Резерв: 8 компасных направлений, 800 м от противника, внутри карты
          const dirs = [[0, 1], [0.707, 0.707], [1, 0], [0.707, -0.707], [0, -1], [-0.707, -0.707], [-1, 0], [-0.707, 0.707]];
          for (const dv of dirs) {
            const x = cx + dv[0] * 800, z = cz + dv[1] * 800;
            if (Math.abs(x) > 600 || Math.abs(z) > 600) continue;
            if (this.terrain.isWaterAt(x, z) || this.terrain.riverDist(x, z) < 60) continue;
            bestP = { x: x, z: z, h: this.terrain.heightAt(x, z), soil: this.terrain.soilAt(x, z), ang: Math.atan2(dv[0], dv[1]) };
            break;
          }
          if (!bestP) bestP = { x: AR.Util.clamp(cx, -600, 600), z: AR.Util.clamp(cz - 800, -600, 600), h: 0, soil: 'grass', ang: 0 };
          bestP.h = bestP.h === undefined ? 0 : bestP.h;
        }
        chosenAngles.push(bestP.ang !== undefined ? bestP.ang : Math.atan2(bestP.x - cx, bestP.z - cz));
        const soilInfo = AR.SOIL[bestP.soil];
        const hill = bestP.h > 12 ? 'возвышенность' : (bestP.h < -4 ? 'низина' : 'ровная местность');
        const soft = AR.SOIL[bestP.soil].hard < 0.8;
        candidates.push({
          label: labels[s],
          x: bestP.x, z: bestP.z,
          desc: hill + ', ' + soilInfo.name.toLowerCase() + (soft ? ' — наводка может сбиваться' : bestP.h > 12 ? ' — плюс к дальности' : '')
        });
      }
      this.gunCandidates = candidates;
      return this;
    };

    /* --- Развёртывание на выбранной позиции --- */
    this.deploy = function (scene, positionIndex) {
      const c = this.gunCandidates[positionIndex];
      this.gunPos = new THREE.Vector3(c.x, this.terrain.heightAt(c.x, c.z), c.z);
      this.gun = new AR.GunEntity(this.gunDef, this.gunPos, scene, this.rng, this.weather, this.effects, this.terrain);
      const soil = this.terrain.soilAt(c.x, c.z);
      this.gun.soil = soil;
      this.gun.onSoftGround = AR.SOIL[soil].hard < 0.8;
      this.aimPoint = null;
      return this.gun;
    };

    /* --- Прямое попадание в цели (сегмент полёта, против туннелирования) --- */
    this.checkTargets = function (pos, prevPos) {
      for (const t of this.targets) {
        if (t.hitSegment(pos, prevPos)) return t;
      }
      return null;
    };

    /* --- Выстрел --- */
    this.fire = function () {
      const gun = this.gun;
      if (!gun || gun.reloadT > 0) return null;
      const shell = AR.SHELLS[gun.selectedShell];
      if (!shell || (gun.ammo[gun.selectedShell] || 0) <= 0) return null;

      // Заряд
      const chargeKeys = Object.keys(shell.charges).map(Number).sort((a, b) => a - b);
      let chargeN = gun.selectedCharge;
      if (!shell.charges[chargeN]) chargeN = chargeKeys[chargeKeys.length - 1];
      const v0 = shell.charges[chargeN];

      let solution;
      if (gun.manualMode) {
        // Ручной режим: разброс вокруг выставленных углов (СКО в радианах)
        const sigmaAz = gun.def.dispersionLat / 1000 * this.weather.dispMult;
        const sigmaEl = gun.def.dispersionRange / 1000 * this.weather.dispMult;
        solution = {
          azimuth: gun.manualAz + AR.Util.gauss(this.rng) * sigmaAz,
          elev: AR.Util.clamp(gun.manualEl + AR.Util.gauss(this.rng) * sigmaEl,
            AR.Util.degToRad(gun.def.minElev), AR.Util.degToRad(gun.def.maxElev))
        };
      } else {
        if (!this.aimPoint) return { error: 'Сначала укажите точку прицеливания (клик по местности)' };
        const dx = this.aimPoint.x - gun.pos.x, dz = this.aimPoint.z - gun.pos.z;
        const range = Math.sqrt(dx * dx + dz * dz);
        const disp = AR.applyDispersion(gun.def, range, this.weather, gun.wear, this.rng);
        const bearing = Math.atan2(dx, dz);
        const dirX = Math.sin(bearing), dirZ = Math.cos(bearing);
        const perpX = Math.cos(bearing), perpZ = -Math.sin(bearing);
        const firedAim = new THREE.Vector3(
          this.aimPoint.x + dirX * disp.dr + perpX * disp.dl,
          this.aimPoint.y,
          this.aimPoint.z + dirZ * disp.dr + perpZ * disp.dl
        );
        const wind = this.weather.windAt(this.time);
        const muz0 = gun.muzzlePos(bearing, AR.Util.degToRad(20));
        solution = AR.solveFire(muz0, gun.pos, firedAim, shell, v0, wind, this.terrain,
          gun.def.trajectory === 'low' ? 'low' : 'high', gun.def.minElev, gun.def.maxElev);
        if (!solution) {
          return { error: 'Дальность ' + range.toFixed(0) + ' м вне досягаемости — выберите заряд или точку ближе' };
        }
      }

      const shot = gun.fire(solution);
      if (!shot) return null;
      this.shots++;
      this.shellSpent[shot.shell.id] = (this.shellSpent[shot.shell.id] || 0) + 1;

      const wind = this.weather.windAt(this.time);
      const sim = AR.simulateShot(shot.muzzle, shot.azimuth, shot.elev, shot.v0, shot.shell, wind, this.terrain, {
        collect: true, dt: 0.03, maxT: 120, collideTargets: this.checkTargets.bind(this)
      });
      sim.shot = shot;
      sim.visT = 0;
      sim.lastIdx = 0;
      // Меш снаряда
      const mgeo = new THREE.SphereGeometry(0.22, 6, 5);
      sim.mesh = new THREE.Mesh(mgeo, new THREE.MeshBasicMaterial({ color: shot.shell.trail ? 0xffe0a0 : 0xcfd6dd }));
      sim.mesh.position.copy(sim.points[0].p);
      this.effects.scene.add(sim.mesh);
      this.shellsInFlight.push(sim);
      return shot;
    };

    /* --- Обновление боя --- */
    this.update = function (dt) {
      this.time += dt;
      if (this.gun) this.gun.update(dt);

      for (let i = this.shellsInFlight.length - 1; i >= 0; i--) {
        const sim = this.shellsInFlight[i];
        sim.visT = (sim.visT || 0) + dt * (AR.SETTINGS.timeScale || 2);
        const pts = sim.points;
        // индекс сегмента по времени
        let idx = pts.length - 2;
        for (let k = 0; k < pts.length - 1; k++) {
          if (pts[k].t <= sim.visT && pts[k + 1].t > sim.visT) { idx = k; break; }
        }
        if (idx >= 0 && idx !== sim.lastIdx) {
          sim.lastIdx = idx;
          const a = pts[idx].p, b = pts[idx + 1].p;
          const f = AR.Util.clamp((sim.visT - pts[idx].t) / Math.max(0.001, pts[idx + 1].t - pts[idx].t), 0, 1);
          sim.mesh.position.lerpVectors(a, b, f);
          sim.mesh.lookAt(b);
        }
        if (sim.visT >= sim.flightTime) {
          this.resolveImpact(sim);
          if (sim.mesh) this.effects.scene.remove(sim.mesh);
          this.shellsInFlight.splice(i, 1);
        }
      }
      for (const t of this.targets) t.update(dt, this.effects);
      this.checkWin();
    };

    /* --- Разрыв снаряда --- */
    this.resolveImpact = function (sim) {
      const imp = sim.impact;
      const shell = sim.shot.shell;
      if (imp.water) {
        this.effects.explosion(imp.point, shell, true, false);
        this.lastCorrection = 'Разрыв в воде.';
        return;
      }
      if (imp.obstacle) {
        this.effects.explosion(imp.point, shell, false, true);
        const o = imp.obstacle;
        o.hp = (o.hp || 1) - 1;
        if (o.hp <= 0 && !o.dead) {
          o.dead = true;
          if (o.type === 'tree') {
            o.mesh.rotation.z = 1.4;
            o.mesh.position.y -= 0.4;
          } else if (o.type === 'rock') {
            o.mesh.scale.multiplyScalar(0.6);
            o.mesh.position.y -= 0.3;
          } else if (o.type === 'building') {
            o.mesh.traverse(m => { if (m.isMesh && m.material && m.material.color) m.material = m.material.clone().setColorHex ? m.material : m.material; });
          }
        }
      } else {
        this.effects.explosion(imp.point, shell, false, false);
      }

      // Урон целям
      const steep = imp.steepness || 0;
      let directHit = false;
      for (const t of this.targets) {
        const events = t.applyExplosion(imp.point, shell, steep, this.effects, null);
        for (const ev of events) {
          if (ev.direct) directHit = true;
        }
      }
      if (directHit) this.directHits++;

      // Сбивание наводки на мягком грунте
      const driftMsg = this.gun.afterShot();
      if (driftMsg) this.lastCorrection = driftMsg + '. ';
      // Доклад наблюдателя
      if (!imp.target) this.lastCorrection += this.makeCorrection(imp.point);
    };

    /* Доклад корректировщика: отклонение разрыва от ближайшей цели */
    this.makeCorrection = function (point) {
      let best = null, bestD = 1e9;
      for (const t of this.targets) {
        if (t.dead) continue;
        const dx = point.x - t.pos.x, dz = point.z - t.pos.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < bestD) { bestD = d; best = t; }
      }
      if (!best || bestD > 200) return 'Разрыв отмечен. Целей поблизости нет.';
      const gun = this.gun;
      const dx = best.pos.x - gun.pos.x, dz = best.pos.z - gun.pos.z;
      const bearing = Math.atan2(dx, dz);
      const dirX = Math.sin(bearing), dirZ = Math.cos(bearing);
      const perpX = Math.cos(bearing), perpZ = -Math.sin(bearing);
      const dxp = point.x - best.pos.x, dzp = point.z - best.pos.z;
      const along = dxp * dirX + dzp * dirZ;
      const side = dxp * perpX + dzp * perpZ;
      let s = best.def.name + ': ';
      if (Math.abs(along) < 8) s += 'точно по дальности. ';
      else s += (along > 0 ? 'перелёт ' : 'недолёт ') + Math.abs(along).toFixed(0) + ' м. ';
      if (Math.abs(side) < 6) s += 'по боку точно.';
      else s += (side > 0 ? 'разрыв правее на ' : 'разрыв левее на ') + Math.abs(side).toFixed(0) + ' м.';
      return s;
    };

    this.checkWin = function () {
      if (this.finished) return;
      if (this.targets.every(t => t.dead)) {
        this.finished = true;
        this.victory = true;
      }
    };

    this.targetsAlive = function () { return this.targets.filter(t => !t.dead).length; };

    this.report = function () {
      const acc = this.shots > 0 ? Math.round(this.directHits / this.shots * 100) : 0;
      return {
        shots: this.shots,
        directHits: this.directHits,
        accuracy: acc,
        shellSpent: this.shellSpent,
        time: this.time,
        killed: this.targets.filter(t => t.dead).map(t => t.def.name),
        survived: this.targets.filter(t => !t.dead).map(t => t.def.name),
        victory: this.victory
      };
    };
  };
})();
