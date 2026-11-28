/* Simple Artillery Game — эффекты: взрывы, дым, трассеры, воронки, маркеры */
(function () {
  const AR = window.AR = window.AR || {};

  function makeTexture(draw) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    return t;
  }

  AR.Effects = function (scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.explosions = [];
    this.smokes = [];       // горящие цели и затяжной дым
    this.tracers = [];
    this.marks = [];        // маркеры разрывов
    this.decals = [];
    this.muzzleFx = [];
    this.time = 0;

    const smokeTex = makeTexture(function (ctx) {
      const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      g.addColorStop(0, 'rgba(120,110,100,0.85)');
      g.addColorStop(0.6, 'rgba(100,95,88,0.4)');
      g.addColorStop(1, 'rgba(90,90,90,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    });
    const flashTex = makeTexture(function (ctx) {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,240,190,1)');
      g.addColorStop(0.35, 'rgba(255,180,80,0.9)');
      g.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    });
    const dirtTex = makeTexture(function (ctx) {
      const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      g.addColorStop(0, 'rgba(110,85,55,0.9)');
      g.addColorStop(1, 'rgba(90,70,45,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    });
    this.smokeTex = smokeTex;
    this.flashTex = flashTex;
    this.dirtTex = dirtTex;

    const decalGeo = new THREE.CircleGeometry(1, 12);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshBasicMaterial({ color: 0x201a12, transparent: true, opacity: 0.75, depthWrite: false });
    this._decalGeo = decalGeo; this._decalMat = decalMat;

    function spawnSprite(scene, tex, pos, scale, color, opacity) {
      const m = new THREE.SpriteMaterial({ map: tex, color: color || 0xffffff, transparent: true, opacity: opacity === undefined ? 1 : opacity, depthWrite: false });
      const s = new THREE.Sprite(m);
      s.position.copy(pos);
      s.scale.set(scale, scale, 1);
      scene.add(s);
      return s;
    }
    this._spawnSprite = spawnSprite;

    /* Взрыв снаряда */
    this.explosion = function (point, shell, isWater, isObstacle) {
      const R = shell.splash;
      const ex = {
        t: 0, point: point.clone(), R: R, particles: [], sprites: [], isWater: isWater
      };
      // Вспышка
      const flash = spawnSprite(this.scene, this.flashTex, point.clone().add(new THREE.Vector3(0, 1.5, 0)), R * 0.9, 0xffffff, 1);
      ex.sprites.push({ s: flash, life: 0.3, t: 0, grow: R * 2.2 });
      // Огненный шар
      const fire = new THREE.Mesh(new THREE.IcosahedronGeometry(R * 0.22, 1),
        new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.95 }));
      fire.position.copy(point).add(new THREE.Vector3(0, R * 0.12, 0));
      this.scene.add(fire);
      ex.fireball = fire;
      // Грунт / вода
      const nP = isWater ? 14 : 22;
      for (let i = 0; i < nP; i++) {
        const spr = spawnSprite(this.scene, isWater ? this.smokeTex : this.dirtTex, point.clone().add(new THREE.Vector3(0, 0.5, 0)), AR.Util.randRange(Math.random, R * 0.2, R * 0.45), isWater ? 0xdff0fa : 0xffffff, 0.95);
        const a = Math.random() * 6.28, up = AR.Util.randRange(Math.random, 0.5, 1.0);
        ex.particles.push({
          s: spr, v: new THREE.Vector3(Math.sin(a) * AR.Util.randRange(Math.random, 3, 14), up * AR.Util.randRange(Math.random, 9, 20), Math.cos(a) * AR.Util.randRange(Math.random, 3, 14)),
          life: AR.Util.randRange(Math.random, 0.9, 1.8), t: 0, gravity: 26
        });
      }
      // Дымовой столб
      for (let i = 0; i < 6; i++) {
        const spr = spawnSprite(this.scene, this.smokeTex, point.clone().add(new THREE.Vector3(AR.Util.randRange(Math.random, -2, 2), 1 + i * R * 0.12, AR.Util.randRange(Math.random, -2, 2))), AR.Util.randRange(Math.random, R * 0.5, R * 0.9), 0x8d8d88, 0.8);
        ex.particles.push({
          s: spr, v: new THREE.Vector3(AR.Util.randRange(Math.random, -1.5, 1.5), AR.Util.randRange(Math.random, 2.5, 5), AR.Util.randRange(Math.random, -1.5, 1.5)),
          life: AR.Util.randRange(Math.random, 2.5, 4.5), t: 0, grow: R * 0.35, gravity: 0
        });
      }
      this.explosions.push(ex);
      if (this.explosions.length > 24) this.explosions.shift();
      // Воронка
      if (!isWater) {
        const decal = new THREE.Mesh(this._decalGeo, this._decalMat.clone());
        const y = this.terrain.heightAt(point.x, point.z);
        decal.position.set(point.x, y + 0.06, point.z);
        decal.scale.set(R * 0.5, 1, R * 0.5);
        this.scene.add(decal);
        this.decals.push(decal);
        if (this.decals.length > AR.CONFIG.MAX_DECEL_MARKS) {
          const old = this.decals.shift();
          this.scene.remove(old);
        }
        // Маркер разрыва
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.8, 20),
          new THREE.MeshBasicMaterial({ color: 0xffcc55, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
        ring.geometry.rotateX(-Math.PI / 2);
        ring.position.set(point.x, y + 0.12, point.z);
        this.scene.add(ring);
        this.marks.push({ mesh: ring, t: 0, life: 14 });
      }
    };

    /* Дым горящей цели */
    this.addFireSmoke = function (point, duration) {
      this.smokes.push({ point: point.clone(), t: 0, dur: duration, next: 0 });
    };

    /* След снаряда */
    this.tracer = function (mesh) { this.tracers.push(mesh); };

    this.muzzleBlast = function (pos, dir, big) {
      const s = big ? 6 : 4;
      const flash = spawnSprite(this.scene, this.flashTex, pos, s * 0.8, 0xffffff, 1);
      this.muzzleFx.push({ s: flash, t: 0, life: 0.14 });
      // Пыль позади орудия (дульная волна)
      const back = pos.clone().addScaledVector(new THREE.Vector3(dir.x, 0, dir.z), -(big ? 5 : 3));
      for (let i = 0; i < 5; i++) {
        const spr = spawnSprite(this.scene, this.dirtTex, back.clone().add(new THREE.Vector3(AR.Util.randRange(Math.random, -1.5, 1.5), AR.Util.randRange(Math.random, 0.2, 1.2), AR.Util.randRange(Math.random, -1.5, 1.5))), s, 0xbfae90, 0.8);
        this.explosions.push({
          t: 0, particles: [{
            s: spr, v: new THREE.Vector3(AR.Util.randRange(Math.random, -2, 2) - dir.x * 4, AR.Util.randRange(Math.random, 1.5, 3.5), AR.Util.randRange(Math.random, -2, 2) - dir.z * 4),
            life: AR.Util.randRange(Math.random, 1, 2), t: 0, grow: s * 0.5, gravity: 2
          }], sprites: [], isMuzzle: true
        });
      }
    };

    this.update = function (dt) {
      this.time += dt;
      // Взрывы
      for (let i = this.explosions.length - 1; i >= 0; i--) {
        const ex = this.explosions[i];
        ex.t += dt;
        let alive = false;
        if (ex.fireball) {
          const f = 1 + ex.t * 3.2;
          ex.fireball.scale.set(f, f * 0.8, f);
          ex.fireball.material.opacity = Math.max(0, 0.95 - ex.t * 1.6);
          if (ex.t < 0.7) alive = true; else { this.scene.remove(ex.fireball); ex.fireball = null; }
        }
        for (const sp of (ex.sprites || [])) {
          sp.t += dt;
          const k = sp.t / sp.life;
          if (k < 1) {
            alive = true;
            sp.s.material.opacity = 1 - k;
            const sc = sp.s.scale.x + (sp.grow || 0) * dt;
            sp.s.scale.set(sc, sc, 1);
          } else { this.scene.remove(sp.s); }
        }
        ex.sprites = (ex.sprites || []).filter(sp => sp.t < sp.life);
        for (const p of (ex.particles || [])) {
          p.t += dt;
          const k = p.t / p.life;
          if (k < 1) {
            alive = true;
            p.v.y -= (p.gravity || 0) * dt;
            p.s.position.addScaledVector(p.v, dt);
            p.s.material.opacity = 0.9 * (1 - k);
            if (p.grow) { const sc = p.s.scale.x + p.grow * dt; p.s.scale.set(sc, sc, 1); }
          } else { this.scene.remove(p.s); }
        }
        ex.particles = (ex.particles || []).filter(p => p.t < p.life);
        if (!alive && !ex.fireball && (ex.sprites || []).length === 0 && (ex.particles || []).length === 0) {
          this.explosions.splice(i, 1);
        }
      }
      // Горение
      for (let i = this.smokes.length - 1; i >= 0; i--) {
        const sm = this.smokes[i];
        sm.t += dt;
        if (sm.t > sm.dur) { this.smokes.splice(i, 1); continue; }
        sm.next -= dt;
        if (sm.next <= 0) {
          sm.next = 0.45;
          const spr = spawnSprite(this.scene, this.smokeTex,
            sm.point.clone().add(new THREE.Vector3(AR.Util.randRange(Math.random, -1.2, 1.2), 0.5, AR.Util.randRange(Math.random, -1.2, 1.2))),
            AR.Util.randRange(Math.random, 3, 5), 0x555555, 0.75);
          this.explosions.push({
            t: 0, particles: [{
              s: spr, v: new THREE.Vector3(AR.Util.randRange(Math.random, -0.8, 0.8), AR.Util.randRange(Math.random, 2.5, 4.5), AR.Util.randRange(Math.random, -0.8, 0.8)),
              life: AR.Util.randRange(Math.random, 3, 5), t: 0, grow: 2.2, gravity: -1
            }], sprites: [], isSmoke: true
          });
        }
      }
      // Маркеры
      for (let i = this.marks.length - 1; i >= 0; i--) {
        const m = this.marks[i];
        m.t += dt;
        const k = m.t / m.life;
        m.mesh.material.opacity = 0.9 * (1 - k);
        const pulse = 1 + Math.sin(this.time * 5) * 0.12;
        m.mesh.scale.set(pulse, 1, pulse);
        if (m.t >= m.life) { this.scene.remove(m.mesh); this.marks.splice(i, 1); }
      }
      // Дульные вспышки
      for (let i = this.muzzleFx.length - 1; i >= 0; i--) {
        const m = this.muzzleFx[i];
        m.t += dt;
        m.s.material.opacity = Math.max(0, 1 - m.t / m.life);
        if (m.t >= m.life) { this.scene.remove(m.s); this.muzzleFx.splice(i, 1); }
      }
    };
  };
})();
