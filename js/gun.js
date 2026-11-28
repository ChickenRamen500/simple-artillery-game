/* Simple Artillery Game — орудие: low-poly модель, наводка, отдача, сбитие наводки */
(function () {
  const AR = window.AR = window.AR || {};

  /* Строим low-poly модель буксируемого орудия */
  AR.buildGunMesh = function (def) {
    const mat = new THREE.MeshStandardMaterial({ color: def.color, flatShading: true, roughness: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2c2c28, flatShading: true, roughness: 1 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x3a3a36, flatShading: true, roughness: 1 });
    const root = new THREE.Group();

    // Станины (две, раздвинуты)
    const trailGeo = new THREE.BoxGeometry(0.28, 0.22, 3.4);
    for (const side of [-1, 1]) {
      const trail = new THREE.Mesh(trailGeo, mat);
      trail.position.set(side * 0.75, 0.45, -1.7);
      trail.rotation.y = side * 0.32;
      trail.rotation.x = 0.08;
      trail.castShadow = true;
      root.add(trail);
    }
    // Колёса
    const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.28, 10);
    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.05, 0.55, 0.7);
      wheel.castShadow = true;
      root.add(wheel);
    }
    // Верхний станок (поворот по азимуту)
    const carriage = new THREE.Group();
    carriage.position.y = 0.75;
    root.add(carriage);
    const cradleBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 1.3), mat);
    cradleBase.castShadow = true;
    carriage.add(cradleBase);
    // Щит
    const shield = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 0.09), mat);
    shield.position.set(0, 0.62, 0.78);
    shield.rotation.x = -0.12;
    carriage.add(shield);
    // Качающаяся часть (подъём по углу)
    const cradle = new THREE.Group();
    cradle.position.set(0, 0.28, 0.1);
    carriage.add(cradle);
    const barrelLen = 3.4;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, barrelLen, 10), dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = barrelLen / 2 + 0.4;
    barrel.castShadow = true;
    cradle.add(barrel);
    // Дульный тормоз
    const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 8), mat);
    brake.rotation.x = Math.PI / 2;
    brake.position.z = barrelLen + 0.42;
    cradle.add(brake);
    // Люлька визуально
    const cradleBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 1.4), mat);
    cradleBody.position.z = 0.75;
    cradle.add(cradleBody);

    // Ветровой конус (рукав-индикатор ветра)
    const sock = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.2, 5), dark);
    pole.position.y = 1.6;
    sock.add(pole);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.0, 6),
      new THREE.MeshStandardMaterial({ color: 0xd8732f, flatShading: true, roughness: 1 }));
    cone.rotation.x = Math.PI / 2;
    cone.position.set(0, 3.1, 0.5);
    sock.add(cone);
    sock.position.set(2.6, 0, -2.4);
    root.add(sock);

    return { root: root, carriage: carriage, cradle: cradle, barrel: barrel, sock: sock, sockCone: cone };
  };

  AR.GunEntity = function (def, pos, scene, rng, weather, effects, terrain) {
    this.def = def;
    this.rng = rng;
    this.weather = weather;
    this.effects = effects;
    this.terrain = terrain;
    this.pos = pos.clone();
    const built = AR.buildGunMesh(def);
    this.parts = built;
    this.root = built.root;
    this.root.position.copy(pos);
    scene.add(this.root);
    this.parts.sock.position.set(pos.x + 2.6, terrain.heightAt(pos.x + 2.6, pos.z - 2.4), pos.z - 2.4);
    // sock уже внутри root — ставим относительно root
    this.parts.sock.position.set(2.6, terrain.heightAt(pos.x + 2.6, pos.z - 2.4) - pos.y, -2.4);

    // Состояние
    this.azimuth = 0;            // текущий азимут (рад)
    this.elevation = AR.Util.degToRad(20);
    this.azTarget = 0;
    this.elTarget = AR.Util.degToRad(20);
    this.reloadT = 0;
    this.shotsFired = 0;
    this.wear = 0;
    this.driftAz = 0;            // сбитие наводки (рад)
    this.driftEl = 0;
    this.recoil = 0;
    this.ammo = {};
    this.selectedShell = null;
    this.selectedCharge = 3;
    this.onSoftGround = false;
    this.lastDriftMsg = '';

    for (const [sid, n] of Object.entries(def.barrels)) this.ammo[sid] = n;
    this.selectedShell = Object.keys(def.barrels)[0];
    this.manualMode = false;
    this.manualAz = 0;
    this.manualEl = AR.Util.degToRad(20);

    this.update = function (dt) {
      // Плавный поворот к цели наводки
      const trRate = AR.Util.degToRad(def.traverseRate);
      const elRate = AR.Util.degToRad(def.elevationRate);
      let dAz = this.azTarget - this.azimuth;
      while (dAz > Math.PI) dAz -= Math.PI * 2;
      while (dAz < -Math.PI) dAz += Math.PI * 2;
      const stepAz = trRate * dt;
      this.azimuth += AR.Util.clamp(dAz, -stepAz, stepAz);
      const stepEl = elRate * dt;
      this.elevation += AR.Util.clamp(this.elTarget - this.elevation, -stepEl, stepEl);
      // Применяем к модели
      this.parts.carriage.rotation.y = this.azimuth;
      this.parts.cradle.rotation.x = -(this.elevation);
      // Отдача
      if (this.recoil > 0) {
        this.recoil -= dt * 1.4;
        const k = Math.max(0, this.recoil);
        this.parts.barrel.position.z = 3.4 / 2 + 0.4 - Math.sin(k * Math.PI) * 0.55;
        this.root.rotation.x = -Math.sin(k * Math.PI) * 0.02;
      }
      // Перезарядка
      if (this.reloadT > 0) this.reloadT = Math.max(0, this.reloadT - dt);
      // Ветровой рукав
      const w = weather.baseWind;
      const wDir = Math.atan2(w.x, w.z);
      this.parts.sock.rotation.y = wDir;
      this.parts.sockCone.rotation.x = Math.PI / 2 - AR.Util.clamp(weather.windSpeed / 14, 0.1, 1.1);
    };

    /* Точка дульного среза */
    this.muzzlePos = function (az, el) {
      const dirH = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
      const ce = Math.cos(el), se = Math.sin(el);
      return this.pos.clone().add(new THREE.Vector3(dirH.x * 2.2 * ce, 1.15 + 2.2 * se, dirH.z * 2.2 * ce));
    };

    /* Применить сбитие наводки от мягкого грунта */
    this.applyGroundDrift = function (soil) {
      const hard = AR.SOIL[soil] ? AR.SOIL[soil].hard : 1;
      this.onSoftGround = hard < 0.8;
      if (!this.onSoftGround) { this.lastDriftMsg = ''; return null; }
      const mag = (1 - hard) * 0.011;
      const dAz = AR.Util.gauss(this.rng) * mag;
      const dEl = AR.Util.gauss(this.rng) * mag * 0.55;
      this.driftAz = AR.Util.clamp(this.driftAz + dAz, -0.035, 0.035);
      this.driftEl = AR.Util.clamp(this.driftEl + dEl, -0.02, 0.02);
      const metersAz = Math.abs(dAz) * 900;
      this.lastDriftMsg = 'Мягкий грунт: наводка сбита (~' + metersAz.toFixed(0) + ' м)';
      return this.lastDriftMsg;
    };

    /* Производит выстрел. fireSolution: {azimuth, elev} от солвера (режим огневой задачи)
       или ручные углы. Возвращает данные выстрела или null. */
    this.fire = function (solution) {
      if (this.reloadT > 0) return null;
      const shell = AR.SHELLS[this.selectedShell];
      if (!shell || (this.ammo[this.selectedShell] || 0) <= 0) return null;
      const charges = Object.keys(shell.charges).map(Number).sort((a, b) => a - b);
      let charge = this.selectedCharge;
      if (!shell.charges[charge]) charge = charges[charges.length - 1];
      const v0 = shell.charges[charge];
      this.ammo[this.selectedShell]--;
      this.shotsFired++;
      this.wear++;
      this.reloadT = def.reload;
      this.recoil = 1;

      // Сбитие наводки + разброс вокруг решения
      const az = solution.azimuth + this.driftAz;
      const el = AR.Util.clamp(solution.elev + this.driftEl, AR.Util.degToRad(def.minElev), AR.Util.degToRad(def.maxElev));
      const muz = this.muzzlePos(az, el);
      this.effects.muzzleBlast(muz, { x: Math.sin(az), z: Math.cos(az) }, shell.caliber >= 100);
      this.driftMsg = this.lastDriftMsg;
      return { shell: shell, v0: v0, azimuth: az, elev: el, muzzle: muz, charge: charge };
    };

    /* После разрыва — сбитие наводки если грунт мягкий */
    this.afterShot = function () {
      return this.applyGroundDrift(this.terrain.soilAt(this.pos.x, this.pos.z));
    };

    this.setAimSolution = function (sol) {
      this.azTarget = sol.azimuth;
      this.elTarget = AR.Util.clamp(sol.elev, AR.Util.degToRad(def.minElev), AR.Util.degToRad(def.maxElev));
    };

    this.shellCount = function () { return Object.values(this.ammo).reduce((a, b) => a + b, 0); };
  };
})();
