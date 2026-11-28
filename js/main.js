/* Simple Artillery Game — главный модуль: состояние, ввод, камера, игровой цикл */
(function () {
  const AR = window.AR = window.AR || {};

  AR.Game = function () {
    this.state = 'menu';
    this.paused = false;
    this.mission = null;
    this.corStep = 50;
    this.renderer = null;
    this.camera = null;
    this.scene = null;
    this.clock = null;
    this.terrainMesh = null;
    this.aimMarker = null;
    this.previewLine = null;
    this.camYaw = 0;
    this.camPitch = 0.55;
    this.camDist = 300;
    this.hudTimer = 0;
    this.miniTimer = 0;
    this.reported = false;
    this.finishAt = 0;
    this.ammoEmptyAt = 0;
    this._lastCorrection = '';
    this.raycaster = new THREE.Raycaster();
    this._downPos = null;
    this._orbiting = false;
  };

  AR.Game.prototype = {
    /* ---------------- ИНИЦИАЛИЗАЦИЯ ---------------- */
    init: function () {
      try {
        const saved = localStorage.getItem('sag-settings');
        if (saved) Object.assign(AR.SETTINGS, JSON.parse(saved));
      } catch (e) { }

      const canvas = document.getElementById('gl');
      this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = AR.SETTINGS.shadows;
      this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 1, 4000);
      this.clock = new THREE.Clock();

      window.addEventListener('resize', () => {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
      });

      this.bindInput(canvas);
      AR.UI.init(this);
      AR.UI.showScreen('menu');

      const loop = () => {
        requestAnimationFrame(loop);
        this.tick();
      };
      loop();
    },

    /* ---------------- ВВОД ---------------- */
    bindInput: function (canvas) {
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      canvas.addEventListener('pointerdown', (e) => {
        this._downPos = { x: e.clientX, y: e.clientY, btn: e.button };
        if (e.button === 2) this._orbiting = true;
      });
      canvas.addEventListener('pointermove', (e) => {
        if (this._orbiting && (this._downPos && this._downPos.btn === 2)) {
          const dx = e.movementX || 0, dy = e.movementY || 0;
          this.camYaw -= dx * 0.004 * AR.SETTINGS.camSens;
          this.camPitch = AR.Util.clamp(this.camPitch + dy * 0.004 * AR.SETTINGS.camSens, 0.12, 1.45);
        } else if (this._downPos && this._downPos.btn === 0) {
          const dx = e.clientX - this._downPos.x, dy = e.clientY - this._downPos.y;
          if (Math.sqrt(dx * dx + dy * dy) > 8) {
            this._downPos.moved = true;
            // перетаскивание ЛКМ тоже вращает камеру
            this.camYaw -= (e.movementX || 0) * 0.004 * AR.SETTINGS.camSens;
            this.camPitch = AR.Util.clamp(this.camPitch + (e.movementY || 0) * 0.004 * AR.SETTINGS.camSens, 0.12, 1.45);
          }
        }
      });
      canvas.addEventListener('pointerup', (e) => {
        if (e.button === 0 && this._downPos && !this._downPos.moved) {
          this.clickAim(e);
        }
        this._downPos = null;
        this._orbiting = false;
      });
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const f = e.deltaY > 0 ? 1.12 : 0.89;
        this.camDist = AR.Util.clamp(this.camDist * f, 45, 900);
      }, { passive: false });

      window.addEventListener('keydown', (e) => {
        if (AR.UI.anyModalOpen()) {
          if (e.key === 'Escape') { AR.UI.closeModal(); if (this.state === 'mission') this.paused = false; }
          return;
        }
        if (this.state !== 'mission') return;
        switch (e.code) {
          case 'Space': e.preventDefault(); this.tryFire(); break;
          case 'Escape': this.togglePause(); break;
          case 'KeyM': this.toggleManual(); break;
          case 'KeyC': AR.SETTINGS.trajectoryPreview = !AR.SETTINGS.trajectoryPreview; this.refreshPreview(); break;
          case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
            e.preventDefault();
            this.onArrow(e.code, e.shiftKey);
            break;
          case 'BracketLeft': case 'BracketRight': this.cycleCharge(e.code === 'BracketRight' ? 1 : -1); break;
        }
        if (e.key >= '1' && e.key <= '4') {
          const gun = this.mission && this.mission.gun;
          if (gun) {
            const ids = Object.keys(gun.def.barrels);
            const idx = parseInt(e.key) - 1;
            if (idx < ids.length) this.selectShell(ids[idx]);
          }
        }
      });
    },

    clickAim: function (e) {
      if (this.state !== 'mission' || this.paused || !this.mission || !this.mission.gun) return;
      if (this.mission.gun.manualMode) return;
      const ndc = new THREE.Vector2(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObject(this.terrainMesh);
      if (hits.length > 0) {
        const p = hits[0].point;
        this.setAimPoint(p.x, p.z);
      }
    },

    setAimPoint: function (x, z) {
      const m = this.mission;
      const S = AR.CONFIG.MAP_SIZE / 2 - 20;
      x = AR.Util.clamp(x, -S, S); z = AR.Util.clamp(z, -S, S);
      m.aimPoint = new THREE.Vector3(x, m.terrain.heightAt(x, z), z);
      this.updateAimMarker();
      this.refreshSolution();
    },

    onArrow: function (code, shift) {
      const gun = this.mission && this.mission.gun;
      if (!gun) return;
      if (gun.manualMode) {
        const fine = shift ? 0.1 : 1;
        const dAz = AR.Util.degToRad(0.6 * fine);
        const dEl = AR.Util.degToRad(0.4 * fine);
        if (code === 'ArrowLeft') gun.manualAz -= dAz;
        if (code === 'ArrowRight') gun.manualAz += dAz;
        if (code === 'ArrowUp') gun.manualEl = AR.Util.clamp(gun.manualEl + dEl, AR.Util.degToRad(gun.def.minElev), AR.Util.degToRad(gun.def.maxElev));
        if (code === 'ArrowDown') gun.manualEl = AR.Util.clamp(gun.manualEl - dEl, AR.Util.degToRad(gun.def.minElev), AR.Util.degToRad(gun.def.maxElev));
        gun.azTarget = gun.manualAz;
        gun.elTarget = gun.manualEl;
        this.refreshPreview();
      } else {
        if (code === 'ArrowUp') this.correctAim('farther');
        if (code === 'ArrowDown') this.correctAim('closer');
        if (code === 'ArrowLeft') this.correctAim('left');
        if (code === 'ArrowRight') this.correctAim('right');
      }
    },

    correctAim: function (dir) {
      const m = this.mission;
      if (!m || !m.gun) return;
      if (m.gun.manualMode) { AR.UI.toast('Ручной режим: стрелки управляют орудием'); return; }
      if (!m.aimPoint) { AR.UI.toast('Сначала укажите точку прицеливания'); return; }
      const dx = m.aimPoint.x - m.gun.pos.x, dz = m.aimPoint.z - m.gun.pos.z;
      const bearing = Math.atan2(dx, dz);
      const dirX = Math.sin(bearing), dirZ = Math.cos(bearing);
      const perpX = Math.cos(bearing), perpZ = -Math.sin(bearing);
      let x = m.aimPoint.x, z = m.aimPoint.z;
      const st = this.corStep;
      if (dir === 'farther') { x += dirX * st; z += dirZ * st; }
      if (dir === 'closer') { x -= dirX * st; z -= dirZ * st; }
      if (dir === 'right') { x += perpX * st; z += perpZ * st; }
      if (dir === 'left') { x -= perpX * st; z -= perpZ * st; }
      this.setAimPoint(x, z);
    },

    selectShell: function (sid) {
      const gun = this.mission && this.mission.gun;
      if (!gun) return;
      gun.selectedShell = sid;
      gun.selectedCharge = Math.max(...Object.keys(AR.SHELLS[sid].charges).map(Number));
      AR.UI.buildGunPanel(this.mission);
      AR.UI.refreshChargeButtons(gun);
      this.refreshSolution();
    },

    selectCharge: function (c) {
      const gun = this.mission && this.mission.gun;
      if (!gun) return;
      gun.selectedCharge = c;
      AR.UI.refreshChargeButtons(gun);
      this.refreshSolution();
    },

    cycleCharge: function (dir) {
      const gun = this.mission && this.mission.gun;
      if (!gun) return;
      const sh = AR.SHELLS[gun.selectedShell];
      const charges = Object.keys(sh.charges).map(Number).sort((a, b) => a - b);
      let idx = charges.indexOf(gun.selectedCharge);
      if (idx < 0) idx = charges.length - 1;
      idx = (idx + dir + charges.length) % charges.length;
      this.selectCharge(charges[idx]);
    },

    toggleManual: function () {
      const gun = this.mission && this.mission.gun;
      if (!gun) return;
      gun.manualMode = !gun.manualMode;
      if (gun.manualMode) {
        gun.manualAz = gun.azimuth;
        gun.manualEl = Math.max(gun.elevation, AR.Util.degToRad(gun.def.minElev + 1));
        gun.azTarget = gun.manualAz;
        gun.elTarget = gun.manualEl;
        AR.UI.toast('РУЧНОЕ НАВЕДЕНИЕ: стрелки управляют орудием, Shift — точная наводка');
        this.hideAimVisuals();
      } else {
        AR.UI.toast('Огневая задача: укажите точку кликом по местности');
        if (this.mission.aimPoint) this.updateAimMarker();
        this.refreshSolution();
      }
      AR.UI.setHudText('hud-mode', gun.manualMode ? 'РУЧНОЕ НАВЕДЕНИЕ' : 'ОГНЕВАЯ ЗАДАЧА');
    },

    tryFire: function () {
      if (this.state !== 'mission' || this.paused || !this.mission) return;
      const gun = this.mission.gun;
      const res = this.mission.fire();
      if (res && res.error) { AR.UI.toast(res.error); return; }
      if (res) {
        gun.azTarget = res.azimuth;
        gun.elTarget = res.elev;
        AR.UI.buildGunPanel(this.mission);
        if (gun.shellCount() === 0) AR.UI.toast('Боекомплект по данному снаряду исчерпан');
      }
    },

    /* ---------------- ПЕРЕХОДЫ СОСТОЯНИЙ ---------------- */
    startBriefing: function (gunId) {
      this.backToMenuCleanup();
      const seed = (Date.now() % 1000000) ^ (Math.floor(Math.random() * 100000) << 3);
      const mission = new AR.Mission({ gunId: gunId, seed: seed >>> 0 });
      this.mission = mission;

      // Сцена
      const scene = new THREE.Scene();
      this.scene = scene;
      mission.weather.applyScene(scene);
      const hemi = new THREE.HemisphereLight(0xdfe8f2, 0x5a5244, 0.9);
      scene.add(hemi);
      const sun = new THREE.DirectionalLight(0xfff2dc, 1.0);
      sun.position.set(300, 500, 200);
      sun.castShadow = AR.SETTINGS.shadows;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -700; sun.shadow.camera.right = 700;
      sun.shadow.camera.top = 700; sun.shadow.camera.bottom = -700;
      sun.shadow.camera.far = 1600;
      scene.add(sun);
      this.sunLight = sun;

      mission.terrain.buildMesh(scene);
      this.terrainMesh = mission.terrain.mesh;
      mission.generate(scene);
      const avoid = mission.targets.map(t => ({ x: t.pos.x, z: t.pos.z }))
        .concat(mission.gunCandidates.map(c => ({ x: c.x, z: c.z })));
      mission.terrain.scatter(scene, avoid);

      const effects = new AR.Effects(scene, mission.terrain);
      mission.effects = effects;
      this.effects = effects;
      for (const t of mission.targets) t._effects = effects;

      AR.UI.buildMinimapBase(mission);
      AR.UI.showBriefing(mission);
      this.state = 'briefing';
    },

    deployAndStart: function (posIdx) {
      const mission = this.mission;
      if (!mission) return;
      mission.deploy(this.scene, posIdx);
      this.state = 'mission';
      this.paused = false;
      this.reported = false;
      AR.UI.showScreen('hud');
      AR.UI.buildGunPanel(mission);
      AR.UI.refreshChargeButtons(mission.gun);
      // Камера за орудием в сторону противника
      const dx = mission.enemyCenter.x - mission.gun.pos.x;
      const dz = mission.enemyCenter.z - mission.gun.pos.z;
      this.camYaw = Math.atan2(dx, dz) + Math.PI;
      this.camPitch = 0.45;
      this.camDist = 150;
      if (AR.SETTINGS.shadows && this.sunLight) {
        this.sunLight.target = mission.gun.root;
        this.scene.add(this.sunLight.target);
      }
      AR.UI.toast('Укажите точку прицеливания кликом по местности. Пробел — огонь.');
    },

    backToMenuCleanup: function () {
      if (this.scene) this.disposeScene(this.scene);
      this.scene = null;
      this.terrainMesh = null;
      this.mission = null;
      this.aimMarker = null;
      this.previewLine = null;
      this.effects = null;
    },

    backToMenu: function () {
      this.backToMenuCleanup();
      this.state = 'menu';
      this.paused = false;
      AR.UI.showScreen('menu');
      AR.UI.buildMenu();
    },

    retryMission: function () {
      const gunId = this.mission ? this.mission.gunId : AR.GUNS_STAGE1[0];
      this.startBriefing(gunId);
    },

    togglePause: function () {
      if (this.state !== 'mission') return;
      this.paused = !this.paused;
      if (this.paused) {
        const html =
          '<h3>Пауза</h3>' +
          '<button class="btn btn-primary" id="p-continue">Продолжить</button>' +
          '<button class="btn" id="p-help">Управление</button>' +
          '<button class="btn" id="p-settings">Настройки</button>' +
          '<button class="btn" id="p-exit">Выйти в ангар</button>';
        AR.UI.showModal(html);
        AR.UI.el('p-continue').addEventListener('click', () => { AR.UI.closeModal(); this.paused = false; });
        AR.UI.el('p-help').addEventListener('click', () => AR.UI.showHelp());
        AR.UI.el('p-settings').addEventListener('click', () => AR.UI.showSettings());
        AR.UI.el('p-exit').addEventListener('click', () => { AR.UI.closeModal(); this.backToMenu(); });
      } else {
        AR.UI.closeModal();
      }
    },

    /* ---------------- ВИЗУАЛЬНЫЕ ЭЛЕМЕНТЫ ---------------- */
    updateAimMarker: function () {
      const m = this.mission;
      if (!m || !m.aimPoint) return;
      if (!this.aimMarker) {
        const g = new THREE.Group();
        const ringGeo = new THREE.RingGeometry(2.2, 3.0, 24);
        ringGeo.rotateX(-Math.PI / 2);
        const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
        g.add(ring);
        const poleGeo = new THREE.CylinderGeometry(0.12, 0.12, 8, 5);
        const pole = new THREE.Mesh(poleGeo, new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.7 }));
        pole.position.y = 4;
        g.add(pole);
        this.aimMarker = g;
        this._aimRing = ring;
        this.scene.add(g);
      }
      this.aimMarker.visible = true;
      this.aimMarker.position.copy(m.aimPoint);
    },

    hideAimVisuals: function () {
      if (this.aimMarker) this.aimMarker.visible = false;
      if (this.previewLine) this.previewLine.visible = false;
    },

    /* Решение огневой задачи и предпросмотр траектории */
    refreshSolution: function () {
      const m = this.mission;
      if (!m || !m.gun || m.gun.manualMode || !m.aimPoint) { this.refreshPreview(); return; }
      const gun = m.gun;
      const shell = AR.SHELLS[gun.selectedShell];
      const chargeKeys = Object.keys(shell.charges).map(Number).sort((a, b) => a - b);
      let chargeN = gun.selectedCharge;
      if (!shell.charges[chargeN]) chargeN = chargeKeys[chargeKeys.length - 1];
      const v0 = shell.charges[chargeN];
      const wind = m.weather.windAt(m.time);
      const muz0 = gun.muzzlePos(Math.atan2(m.aimPoint.x - gun.pos.x, m.aimPoint.z - gun.pos.z), AR.Util.degToRad(20));
      const sol = AR.solveFire(muz0, gun.pos, m.aimPoint, shell, v0, wind, m.terrain,
        gun.def.trajectory === 'low' ? 'low' : 'high', gun.def.minElev, gun.def.maxElev);
      if (sol) {
        gun.setAimSolution(sol);
        this._currentSol = sol;
      } else {
        this._currentSol = null;
        AR.UI.toast('Точка вне досягаемости для текущего заряда');
      }
      this.refreshPreview();
    },

    refreshPreview: function () {
      const m = this.mission;
      if (!m || this.state !== 'mission') return;
      const gun = m.gun;
      // Убираем старую линию
      if (this.previewLine) {
        this.scene.remove(this.previewLine);
        this.previewLine.geometry.dispose();
        this.previewLine.material.dispose();
        this.previewLine = null;
      }
      if (!AR.SETTINGS.trajectoryPreview || gun.manualMode) {
        if (this.aimMarker) this.aimMarker.visible = !!m.aimPoint && !gun.manualMode;
        return;
      }
      const shell = AR.SHELLS[gun.selectedShell];
      const chargeKeys = Object.keys(shell.charges).map(Number).sort((a, b) => a - b);
      let chargeN = gun.selectedCharge;
      if (!shell.charges[chargeN]) chargeN = chargeKeys[chargeKeys.length - 1];
      const v0 = shell.charges[chargeN];
      const wind = m.weather.windAt(m.time);
      let az, el;
      if (gun.manualMode) { az = gun.manualAz; el = gun.manualEl; }
      else if (this._currentSol) { az = this._currentSol.azimuth; el = this._currentSol.elev; }
      else return;
      const muz = gun.muzzlePos(az, el);
      const sim = AR.simulateShot(muz, az, el, v0, shell, wind, m.terrain, { collect: true, dt: 0.05, maxT: 120 });
      const pts = sim.points.filter((_, i) => i % 2 === 0).map(p => p.p);
      if (pts.length < 2) return;
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineDashedMaterial({ color: 0xbfe3ff, dashSize: 6, gapSize: 5, transparent: true, opacity: 0.55 });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      this.previewLine = line;
      this.scene.add(line);
      if (this.aimMarker) this.aimMarker.visible = !!m.aimPoint && !gun.manualMode;
    },

    applyShadows: function () {
      this.renderer.shadowMap.enabled = AR.SETTINGS.shadows;
      if (this.sunLight) this.sunLight.castShadow = AR.SETTINGS.shadows;
      if (this.scene) this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    },

    disposeScene: function (scene) {
      scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && !o.material.__shared) {
          if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
          else o.material.dispose();
        }
      });
    },

    /* ---------------- ЦИКЛ ---------------- */
    tick: function () {
      const dt = Math.min(this.clock ? this.clock.getDelta() : 0.016, 0.05);
      if (this.state === 'menu') {
        if (this.renderer) {
          this.renderer.setClearColor(0x10141a);
          this.renderer.clear();
        }
        return;
      }
      const m = this.mission;
      if (!m) return;

      if (this.state === 'mission' && !this.paused) {
        m.update(dt);
        m.weather.update(dt, this.camera);
        this.effects.update(dt);
        if (this.aimMarker && this.aimMarker.visible && this._aimRing) {
          const s = 1 + Math.sin(m.time * 4) * 0.12;
          this._aimRing.scale.set(s, 1, s);
        }
        // Корректирующий доклад
        if (m.lastCorrection && m.lastCorrection !== this._lastCorrection) {
          this._lastCorrection = m.lastCorrection;
          AR.UI.showCorrection(m.lastCorrection);
        }
        // Условия завершения
        if (m.finished && !this.reported) {
          if (!this.finishAt) this.finishAt = m.time;
          if (m.time - this.finishAt > 2.2) {
            this.reported = true;
            this.paused = true;
            AR.UI.showReport(m.report());
          }
        }
        const gun = m.gun;
        if (!m.finished && gun && gun.shellCount() === 0 && m.shellsInFlight.length === 0 && gun.reloadT <= 0) {
          if (!this.ammoEmptyAt) this.ammoEmptyAt = m.time;
          if (m.time - this.ammoEmptyAt > 2.5) {
            m.finished = true;
            m.victory = false;
          }
        } else {
          this.ammoEmptyAt = 0;
        }
        // HUD
        this.hudTimer -= dt;
        if (this.hudTimer <= 0) {
          this.hudTimer = 0.1;
          AR.UI.updateHUD(m);
        }
        this.miniTimer -= dt;
        if (this.miniTimer <= 0) {
          this.miniTimer = 0.25;
          AR.UI.drawMinimap(m);
        }
      }

      // Камера
      const target = m.gun ? m.gun.pos : new THREE.Vector3(m.enemyCenter.x, 0, m.enemyCenter.z);
      const cy = Math.max(m.terrain.heightAt(target.x, target.z), 0);
      const cx = Math.cos(this.camPitch) * this.camDist;
      const camPos = new THREE.Vector3(
        target.x - Math.sin(this.camYaw) * cx,
        cy + Math.sin(this.camPitch) * this.camDist + 6,
        target.z - Math.cos(this.camYaw) * cx
      );
      const groundY = m.terrain.heightAt(camPos.x, camPos.z) + 3;
      if (camPos.y < groundY) camPos.y = groundY;
      this.camera.position.copy(camPos);
      this.camera.lookAt(target.x, cy + 3, target.z);

      if (this.renderer && this.scene) this.renderer.render(this.scene, this.camera);
    }
  };

  window.addEventListener('DOMContentLoaded', () => {
    const game = new AR.Game();
    window.game = game;
    game.init();
  });
})();
