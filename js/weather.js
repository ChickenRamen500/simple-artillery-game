/* Simple Artillery Game — погода: ветер (с порывами), осадки, видимость.
   Погода фиксируется на миссию (данные миссии), порывы меняются во времени. */
(function () {
  const AR = window.AR = window.AR || {};

  AR.Weather = function (rnd) {
    const presets = [
      { id: 'clear', name: 'Ясно', sky: 0x9db8d8, fog: 0.00045, rain: false, wind: [0.5, 5] },
      { id: 'overcast', name: 'Пасмурно', sky: 0x8a9aa8, fog: 0.0007, rain: false, wind: [1.5, 8] },
      { id: 'rain', name: 'Дождь', sky: 0x6e7d8a, fog: 0.0011, rain: true, wind: [3, 11] }
    ];
    const roll = rnd();
    this.preset = roll < 0.45 ? presets[0] : (roll < 0.78 ? presets[1] : presets[2]);

    this.windDir = rnd() * Math.PI * 2; // куда дует (рад, в плоскости XZ)
    const ws = AR.Util.randRange(rnd, this.preset.wind[0], this.preset.wind[1]);
    this.windSpeed = ws;
    this.baseWind = { x: Math.sin(this.windDir) * ws, z: Math.cos(this.windDir) * ws };
    this.time = 0;
    // Разброс растёт от порывов
    this.dispMult = 1 + ws / 26 + (this.preset.rain ? 0.06 : 0);
    this.visibility = this.preset.rain ? 0.8 : 1.0;

    this.rainPoints = null;

    this.name = function () {
      let s = this.preset.name;
      const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
      let a = Math.atan2(this.baseWind.x, this.baseWind.z) * 180 / Math.PI;
      if (a < 0) a += 360;
      const idx = Math.round(a / 45) % 8;
      s += ', ветер ' + dirs[idx] + ' ' + this.windSpeed.toFixed(1) + ' м/с';
      return s;
    };

    /* Текущий ветер с порывами (возвращает {x, z}) */
    this.windAt = function (t) {
      this.time = t;
      const g1 = Math.sin(t * 0.31) * 0.55 + Math.sin(t * 0.13 + 2.1) * 0.45;
      const g2 = Math.cos(t * 0.23 + 0.7) * 0.6 + Math.sin(t * 0.41) * 0.4;
      const gust = this.windSpeed * 0.28;
      return {
        x: this.baseWind.x + g1 * gust,
        z: this.baseWind.z + g2 * gust
      };
    };

    this.applyScene = function (scene) {
      scene.background = new THREE.Color(this.preset.sky);
      scene.fog = new THREE.FogExp2(this.preset.sky, this.preset.fog);
    };

    /* Дождь — частицы вокруг камеры */
    this.buildRain = function (scene) {
      if (!this.preset.rain) return;
      const N = 1200;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        pos[i * 3] = AR.Util.randRange(Math.random, -140, 140);
        pos[i * 3 + 1] = AR.Util.randRange(Math.random, 0, 90);
        pos[i * 3 + 2] = AR.Util.randRange(Math.random, -140, 140);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({ color: 0xaac4dd, size: 0.55, transparent: true, opacity: 0.55 });
      this.rainPoints = new THREE.Points(geo, mat);
      this.rainPoints.frustumCulled = false;
      scene.add(this.rainPoints);
    };

    this.update = function (dt, camera) {
      if (this.rainPoints && camera) {
        const pos = this.rainPoints.geometry.attributes.position;
        const c = camera.position;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - dt * 55;
          if (y < 0) {
            y = 80;
            pos.setX(i, c.x + AR.Util.randRange(Math.random, -140, 140));
            pos.setZ(i, c.z + AR.Util.randRange(Math.random, -140, 140));
          }
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }
    };
  };
})();
