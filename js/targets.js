/* Simple Artillery Game — цели: low-poly модели, модули, модель урона.
   Бронетехника: рядом выдержит, в крышу — ваншот, ББ/КС в корпус — ваншот,
   гусеницы/орудие — отдельные модули. Пехота гибнет от близкого разрыва.
   Укрепления — только прямое попадание. */
(function () {
  const AR = window.AR = window.AR || {};

  const M = {
    germanGray: new THREE.MeshStandardMaterial({ color: 0x7d8271, flatShading: true, roughness: 1 }),
    germanDark: new THREE.MeshStandardMaterial({ color: 0x5b6052, flatShading: true, roughness: 1 }),
    truckGray: new THREE.MeshStandardMaterial({ color: 0x6f6f60, flatShading: true, roughness: 1 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x26261f, flatShading: true, roughness: 1 }),
    khaki: new THREE.MeshStandardMaterial({ color: 0x8a8154, flatShading: true, roughness: 1 }),
    helmet: new THREE.MeshStandardMaterial({ color: 0x4a4a3c, flatShading: true, roughness: 1 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x9a9a92, flatShading: true, roughness: 1 }),
    burnt: new THREE.MeshStandardMaterial({ color: 0x2b2622, flatShading: true, roughness: 1 })
  };

  /* --- Модели --- */
  function buildTank() {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.0, 5.2), M.germanGray);
    hull.position.y = 1.05;
    hull.castShadow = true;
    g.add(hull);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.55, 4.6), M.germanDark);
    upper.position.y = 1.75;
    g.add(upper);
    const turret = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.75, 2.4), M.germanGray);
    turret.position.set(0, 2.3, 0.4);
    turret.castShadow = true;
    g.add(turret);
    const gunTube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.6, 6), M.germanDark);
    gunTube.rotation.x = Math.PI / 2;
    gunTube.position.set(0, 2.3, 2.2);
    g.add(gunTube);
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, 5.4), M.tire);
      track.position.set(side * 1.55, 0.5, 0);
      g.add(track);
    }
    return { root: g, turret: turret, gunTube: gunTube };
  }

  function buildTruck() {
    const g = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 1.7), M.truckGray);
    cab.position.set(0, 1.45, 1.9);
    cab.castShadow = true;
    g.add(cab);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.3, 3.4), M.truckGray);
    bed.position.set(0, 1.35, -0.6);
    g.add(bed);
    const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 8);
    for (const side of [-1, 1]) {
      for (const z of [1.9, -0.4, -1.7]) {
        const w = new THREE.Mesh(wheelGeo, M.tire);
        w.rotation.z = Math.PI / 2;
        w.position.set(side * 1.1, 0.45, z);
        g.add(w);
      }
    }
    return { root: g };
  }

  function buildBTR() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.3, 5.4), M.germanGray);
    body.position.y = 1.25;
    body.castShadow = true;
    g.add(body);
    const hullLow = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.6, 5.0), M.germanDark);
    hullLow.position.y = 0.7;
    g.add(hullLow);
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 8);
    for (const side of [-1, 1]) {
      for (const z of [2.0, 0.7, -0.7, -2.0]) {
        const w = new THREE.Mesh(wheelGeo, M.tire);
        w.rotation.z = Math.PI / 2;
        w.position.set(side * 1.15, 0.42, z);
        g.add(w);
      }
    }
    return { root: g };
  }

  function buildPak() {
    const g = new THREE.Group();
    const shield = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.0, 0.1), M.germanGray);
    shield.position.y = 0.95;
    g.add(shield);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.0, 6), M.germanDark);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 1.0, 0.9);
    g.add(tube);
    const trail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.25, 2.4), M.germanDark);
    trail.position.set(0, 0.4, -1.2);
    g.add(trail);
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.25, 8), M.tire);
      w.rotation.z = Math.PI / 2;
      w.position.set(side * 0.8, 0.42, 0.2);
      g.add(w);
    }
    return { root: g };
  }

  function buildSoldier() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.95, 6), M.khaki);
    body.position.y = 0.62;
    body.castShadow = true;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), M.khaki);
    head.position.y = 1.3;
    g.add(head);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 5, 0, 6.28, 0, 1.6), M.helmet);
    helm.position.y = 1.34;
    g.add(helm);
    return { root: g };
  }

  function buildBunker() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.4, 1.2, 8), M.concrete);
    base.position.y = 0.6;
    base.castShadow = true;
    g.add(base);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 1.0, 8), M.concrete);
    top.position.y = 1.7;
    g.add(top);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.35, 0.4), M.burnt);
    slot.position.set(0, 1.55, 2.35);
    g.add(slot);
    return { root: g };
  }

  /* --- Сущность цели --- */
  AR.TargetEntity = function (defId, pos, scene, terrain, rng, onKill) {
    const def = AR.TARGET_DEFS[defId];
    this.def = def;
    this.defId = defId;
    this._onKill = onKill || null;
    this._notifyKill = function (overrideCb) {
      const cb = overrideCb || this._onKill;
      if (cb) cb(this);
    };
    this.pos = pos.clone();
    this.pos.y = terrain.heightAt(pos.x, pos.z);
    this.scene = scene;
    this.rng = rng;
    this.dead = false;
    this.immobilized = false;
    this.gunBroken = false;
    this.soldiers = [];
    this.bounds = { r: def.size ? Math.max(def.size.w, def.size.l) / 2 + 0.4 : 1, h: def.size ? def.size.h : 1 };

    const isSquad = def.cls === 'infantry';
    if (isSquad) {
      for (let i = 0; i < def.count; i++) {
        const b = buildSoldier();
        const a = (i / def.count) * 6.28 + rng() * 0.8;
        const d = AR.Util.randRange(rng, 0.8, 3.2);
        b.root.position.set(this.pos.x + Math.sin(a) * d, this.pos.y, this.pos.z + Math.cos(a) * d);
        b.root.rotation.y = rng() * 6.28;
        scene.add(b.root);
        this.soldiers.push({ mesh: b.root, dead: false, baseY: this.pos.y });
      }
      this.bounds = { r: 4.2, h: 1.8 };
    } else {
      let built;
      if (defId === 'pz4') built = buildTank();
      else if (defId === 'opel') built = buildTruck();
      else if (defId === 'sdkfz251') built = buildBTR();
      else if (defId === 'pak40') built = buildPak();
      else if (defId === 'mgbunker') built = buildBunker();
      else built = buildTruck();
      built.root.position.copy(this.pos);
      built.root.rotation.y = rng() * 6.28;
      scene.add(built.root);
      this.mesh = built.root;
      this.parts = built;
    }

    this.modules = {};
    if (def.modules) for (const [k, v] of Object.entries(def.modules)) this.modules[k] = { hp: v, maxHp: v };

    /* Прямое попадание снаряда (точка внутри габарита) */
    this.containsPoint = function (p) {
      if (isSquad) {
        for (const s of this.soldiers) {
          if (s.dead) continue;
          const dx = p.x - s.mesh.position.x, dz = p.z - s.mesh.position.z;
          if (dx * dx + dz * dz < 1.0 && p.y > this.pos.y - 0.3 && p.y < this.pos.y + 2.2) return true;
        }
        return false;
      }
      if (this.dead) return false;
      const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
      const r = this.bounds.r + 0.3;
      if (dx * dx + dz * dz > r * r) return false;
      return p.y > this.pos.y - 0.2 && p.y < this.pos.y + this.bounds.h + 0.6;
    };

    /* Сегмент полёта снаряда пересекает габарит (защита от туннелирования) */
    function segNearY(a, b, cx, cz, r, y0, y1) {
      const abx = b.x - a.x, abz = b.z - a.z;
      const len2 = abx * abx + abz * abz;
      let t = len2 > 0.0001 ? ((cx - a.x) * abx + (cz - a.z) * abz) / len2 : 0;
      t = AR.Util.clamp(t, 0, 1);
      const px = a.x + abx * t, pz = a.z + abz * t;
      const dx = px - cx, dz = pz - cz;
      if (dx * dx + dz * dz > r * r) return false;
      const py = a.y + (b.y - a.y) * t;
      return py > y0 && py < y1;
    }
    this.hitSegment = function (p, pp) {
      if (this.dead) return false;
      if (isSquad) {
        for (const s of this.soldiers) {
          if (s.dead) continue;
          if (segNearY(pp, p, s.mesh.position.x, s.mesh.position.z, 1.2, this.pos.y - 0.3, this.pos.y + 2.4)) return true;
        }
        return false;
      }
      return segNearY(pp, p, this.pos.x, this.pos.z, this.bounds.r + 0.25, this.pos.y - 0.2, this.pos.y + this.bounds.h + 0.6);
    };

    /* Попадание в крышу: разрыв высоко на корпусе при крутом снижении */
    this.isRoofHit = function (p, steepness) {
      if (def.cls !== 'armor' && def.cls !== 'soft_armor') return false;
      return steepness > 0.55 && p.y > this.pos.y + this.bounds.h * 0.62;
    };

    /* Применение взрыва */
    this.applyExplosion = function (point, shell, steepness, effects, onKill) {
      if (this.dead) return [];
      const events = [];
      const R = shell.splash;
      const Rinf = shell.splashInfantry;

      // Укрепление: только прямое
      if (def.directOnly) {
        const dx = point.x - this.pos.x, dz = point.z - this.pos.z;
        const inside = (dx * dx + dz * dz) < Math.pow(this.bounds.r * 0.95, 2) && point.y < this.pos.y + this.bounds.h + 0.5;
        if (inside) {
          this.destroy('Прямое попадание в ДЗОТ');
          events.push({ target: this, type: 'destroy', direct: true });
          this._notifyKill(onKill);
        }
        return events;
      }

      // Прямое попадание (точка разрыва внутри габарита цели)
      const direct = this.containsPoint(point);

      if (isSquad) {
        for (const s of this.soldiers) {
          if (s.dead) continue;
          const dx = point.x - s.mesh.position.x, dz = point.z - s.mesh.position.z;
          const d = Math.sqrt(dx * dx + dz * dz);
          if (d < 1.6) {
            this.killSoldier(s);
            events.push({ target: this, type: 'soldier' });
          } else if (d < Rinf) {
            let ch = (1 - d / Rinf) * 1.35;
            if (this.hasCover(s.mesh.position, point)) ch *= 0.3;
            if (this.rng() < ch) {
              this.killSoldier(s);
              events.push({ target: this, type: 'soldier' });
            }
          }
        }
        this.checkSquadDead(onKill);
        return events;
      }

      if (direct) {
        const roof = this.isRoofHit(point, steepness);
        if (def.cls === 'armor') {
          if (roof) {
            this.destroy('Прямое попадание в крышу — детонация');
            this.popTurret(effects);
            events.push({ target: this, type: 'destroy_roof', direct: true });
            this._notifyKill(onKill);
          } else if (shell.ap || shell.heat) {
            this.destroy((shell.ap ? 'Прямое попадание ББ' : 'Прямое попадание КС') + ' в корпус');
            events.push({ target: this, type: 'destroy_pen', direct: true });
            this._notifyKill(onKill);
          } else {
            // ОФ в борт/лоб: тяжёлые повреждения (122-мм ОФ ломает бронемашину)
            this.modules.hull.hp -= shell.dmg * 0.75;
            this.modules.tracks.hp -= shell.dmg * 0.8;
            this.modules.gun.hp -= shell.dmg * 0.4;
            events.push({ target: this, type: 'direct_he', direct: true });
            this.postDamage(effects);
          }
        } else if (def.cls === 'soft_armor') {
          if (shell.ap || shell.heat) {
            this.destroy('Прямое попадание в БТР');
            events.push({ target: this, type: 'destroy', direct: true });
            this._notifyKill(onKill);
          } else {
            this.modules.hull.hp -= shell.dmg * 0.95;
            events.push({ target: this, type: 'direct_he', direct: true });
            this.postDamage(effects);
          }
        } else {
          // мягкая техника / орудие: прямое — смерть
          this.destroy('Прямое попадание');
          events.push({ target: this, type: 'destroy', direct: true });
          this._notifyKill(onKill);
        }
      } else {
        // Непрямое: сплеш
        const dx = point.x - this.pos.x, dz = point.z - this.pos.z;
        const dH = Math.sqrt(dx * dx + dz * dz);
        if (dH < R) {
          const falloff = 1 - dH / R;
          if (def.cls === 'armor') {
            this.modules.hull.hp -= shell.dmg * falloff * def.armorSplashMult;
            this.modules.tracks.hp -= shell.dmg * falloff * def.tracksSplashMult;
            this.modules.gun.hp -= shell.dmg * falloff * 0.15;
            events.push({ target: this, type: 'splash' });
            this.postDamage(effects);
          } else {
            const mult = def.armorSplashMult;
            this.modules.hull.hp -= shell.dmg * falloff * mult;
            events.push({ target: this, type: 'splash' });
            this.postDamage(effects);
          }
        }
      }
      return events;
    };

    this.hasCover = function (soldierPos, explPos) {
      // Есть ли препятствие между солдатом и точкой разрыва (2D)
      const obstacles = this._obstacles || [];
      for (const o of obstacles) {
        if (o.dead) continue;
        if (o.type !== 'tree' && o.type !== 'building') continue;
        const hit = segCircle(explPos, soldierPos, o.x, o.z, o.r + 0.5);
        if (hit) return true;
      }
      return false;
    };

    function segCircle(a, b, cx, cz, r) {
      const abx = b.x - a.x, abz = b.z - a.z;
      const len2 = abx * abx + abz * abz;
      if (len2 < 0.001) return false;
      let t = ((cx - a.x) * abx + (cz - a.z) * abz) / len2;
      t = AR.Util.clamp(t, 0, 1);
      const px = a.x + abx * t, pz = a.z + abz * t;
      const dx = px - cx, dz = pz - cz;
      return dx * dx + dz * dz < r * r;
    }

    this.killSoldier = function (s) {
      s.dead = true;
      s.mesh.rotation.x = Math.PI / 2 * (this.rng() > 0.5 ? 1 : -1);
      s.mesh.position.y = this.pos.y + 0.25;
    };
    this.checkSquadDead = function (onKill) {
      if (this.soldiers.every(s => s.dead) && !this.dead) {
        this.dead = true;
        this._notifyKill(onKill);
      }
    };

    this.postDamage = function (effects) {
      if (this.modules.tracks && this.modules.tracks.hp <= 0 && !this.immobilized) {
        this.immobilized = true;
      }
      if (this.modules.gun && this.modules.gun.hp <= 0 && !this.gunBroken) {
        this.gunBroken = true;
      }
      if (this.modules.hull && this.modules.hull.hp <= 0 && !this.dead) {
        this.destroy('Накопленные повреждения корпуса');
        if (this._onKill) this._onKill(this);
      }
    };

    this.popTurret = function (effects) {
      if (!this.parts || !this.parts.turret) return;
      this._turretFly = { t: 0, mesh: this.parts.turret, v: new THREE.Vector3(AR.Util.randRange(this.rng, -3, 3), 11, AR.Util.randRange(this.rng, -3, 3)) };
    };

    this.destroy = function (reason) {
      this.dead = true;
      this.deathReason = reason;
      // Обугливаем
      const target = this.mesh || null;
      if (target) {
        target.traverse(o => {
          if (o.isMesh) {
            o.material = M.burnt;
          }
        });
      }
      for (const s of this.soldiers) if (!s.dead) this.killSoldier(s);
      if (this._effects) this._effects.addFireSmoke(this.pos, 45);
    };

    this.update = function (dt, effects) {
      if (this._turretFly) {
        const tf = this._turretFly;
        tf.t += dt;
        tf.v.y -= 20 * dt;
        tf.mesh.position.addScaledVector(tf.v, dt);
        tf.mesh.rotation.x += dt * 3;
        tf.mesh.rotation.z += dt * 2;
        if (tf.t > 2.5) {
          this.scene.remove(tf.mesh);
          this._turretFly = null;
        }
      }
    };

    this.aliveCount = function () {
      if (this.def.cls === 'infantry') return this.soldiers.filter(s => !s.dead).length;
      return this.dead ? 0 : 1;
    };
  };
})();
