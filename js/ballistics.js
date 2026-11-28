/* Simple Artillery Game — баллистика: интеграция полёта снаряда, солвер огневой задачи,
   разброс (дисперсия) с учётом порывов ветра и износа. */
(function () {
  const AR = window.AR = window.AR || {};
  const G = AR.CONFIG.G;

  /* Полёт снаряда: гравитация, квадратичное сопротивление, ветер.
     collideTargets(pos, prevPos) -> цель или null (проверка прямых попаданий).
     Возвращает {points:[{p,t}], impact, apex, flightTime}. */
  AR.simulateShot = function (muzzle, azRad, elRad, v0, shell, windVec, terrain, opts) {
    opts = opts || {};
    const dt = opts.dt || 0.03;
    const collect = opts.collect !== false;
    const maxT = opts.maxT || 120;
    const dirH = Math.sin(azRad), dirV = Math.cos(azRad);
    const ce = Math.cos(elRad), se = Math.sin(elRad);
    const vel = new THREE.Vector3(dirH * ce * v0, se * v0, dirV * ce * v0);
    const pos = muzzle.clone();
    const prevPos = pos.clone();
    const points = collect ? [{ p: pos.clone(), t: 0 }] : null;
    let t = 0, apex = pos.y;
    const w = new THREE.Vector3();
    let impact = null;
    const tmp = new THREE.Vector3();

    function checkTargetHit(p, pp) {
      if (!opts.collideTargets) return null;
      return opts.collideTargets(p, pp);
    }

    while (t < maxT) {
      prevPos.copy(pos);
      w.set(windVec.x, 0, windVec.z);
      tmp.copy(vel).sub(w);
      const sp = tmp.length();
      const acc = tmp.multiplyScalar(-shell.dragK * sp);
      acc.y -= G;
      vel.addScaledVector(acc, dt);
      pos.addScaledVector(vel, dt);
      t += dt;
      if (pos.y > apex) apex = pos.y;

      // Прямое попадание в цель (с проверкой туннелирования)
      const tgt = checkTargetHit(pos, prevPos);
      if (tgt) {
        impact = {
          point: pos.clone(), target: tgt, water: false, obstacle: null,
          vy: vel.y, speed: vel.length(), steepness: Math.abs(vel.y) / vel.length(), time: t
        };
        if (points) points.push({ p: impact.point, t: t });
        break;
      }
      const hit = terrain.checkImpact(pos);
      if (hit) {
        impact = {
          point: hit.point, water: hit.water, obstacle: hit.obstacle || null,
          vy: vel.y, speed: vel.length(), steepness: Math.abs(vel.y) / vel.length(), time: t
        };
        if (points) points.push({ p: impact.point, t: t });
        break;
      }
      if (collect && (Math.floor(t / (dt * 4)) !== Math.floor((t - dt) / (dt * 4)))) {
        points.push({ p: pos.clone(), t: t });
      }
    }
    if (!impact) impact = { point: pos.clone(), water: false, obstacle: null, target: null, vy: vel.y, speed: vel.length(), steepness: 0, time: t };
    return { points: points, impact: impact, apex: apex, flightTime: t };
  };

  /* Горизонтальная дальность точки вдоль направления стрельбы */
  function alongDist(muzzle, azRad, p) {
    const dx = p.x - muzzle.x, dz = p.z - muzzle.z;
    return dx * Math.sin(azRad) + dz * Math.cos(azRad);
  }

  /* Подбор угла возвышения под дальность (бисекция по ветви траектории) */
  function solveElev(muzzle, azRad, shell, v0, terrain, range, branch, elevMin, elevMax) {
    function rangeAt(elev) {
      const r = AR.simulateShot(muzzle, azRad, elev, v0, shell, { x: 0, z: 0 }, terrain, { collect: false, dt: 0.05, maxT: 120 });
      return alongDist(muzzle, azRad, r.impact.point);
    }
    let a, b, inc;
    if (branch === 'low') {
      a = AR.Util.degToRad(elevMin + 2);
      b = AR.Util.degToRad(Math.min(43, elevMax));
      inc = true;
    } else {
      a = AR.Util.degToRad(Math.max(45, elevMin));
      b = AR.Util.degToRad(elevMax - 1);
      inc = false;
    }
    if (b <= a) return null;
    for (let i = 0; i < 16; i++) {
      const m = (a + b) / 2;
      const dm = rangeAt(m);
      if (inc ? (dm < range) : (dm > range)) a = m; else b = m;
    }
    return (a + b) / 2;
  }

  /* Боковое отклонение точки падения от линии прицеливания (для компенсации ветра) */
  function lateralError(muzzle, azRad, elev, shell, v0, windVec, terrain) {
    const r = AR.simulateShot(muzzle, azRad, elev, v0, shell, windVec, terrain, { collect: false, dt: 0.05, maxT: 120 });
    const dx = r.impact.point.x - muzzle.x, dz = r.impact.point.z - muzzle.z;
    return dx * Math.cos(azRad) - dz * Math.sin(azRad);
  }

  /* Солвер огневой задачи: угол ВЫ + компенсация азимута на снос ветром.
     pref: 'high'|'low', с автоматическим откатом на другую ветвь. */
  AR.solveFire = function (muzzle, gunPos, aim, shell, v0, windVec, terrain, pref, elevMinDeg, elevMaxDeg) {
    const dx = aim.x - gunPos.x, dz = aim.z - gunPos.z;
    const range = Math.sqrt(dx * dx + dz * dz);
    const bearing = Math.atan2(dx, dz);
    elevMinDeg = elevMinDeg === undefined ? -5 : elevMinDeg;
    elevMaxDeg = elevMaxDeg === undefined ? 70 : elevMaxDeg;

    let order = [pref];
    if (pref === 'low') order.push('high'); else order.push('low');

    for (const branch of order) {
      const elev = solveElev(muzzle, bearing, shell, v0, terrain, range, branch, elevMinDeg, elevMaxDeg);
      if (elev === null) continue;
      // Проверка точности попадания без ветра
      const check = AR.simulateShot(muzzle, bearing, elev, v0, shell, { x: 0, z: 0 }, terrain, { collect: false, dt: 0.04, maxT: 120 });
      const got = alongDist(muzzle, bearing, check.impact.point);
      if (Math.abs(got - range) > 30) continue;
      // Компенсация бокового сноса ветром (как баллистический вычислитель)
      let azComp = 0;
      if (AR.SETTINGS.ballisticComputer) {
        for (let i = 0; i < 3; i++) {
          const lat = lateralError(muzzle, bearing + azComp, elev, shell, v0, windVec, terrain);
          azComp -= Math.atan2(lat, Math.max(range, 100));
          if (Math.abs(lat) < 1.2) break;
        }
      }
      return { azimuth: bearing + azComp, elev: elev, range: range, branch: branch };
    }
    return null;
  };

  /* Разброс: смещение точки падения по дальности (dr) и в бок (dl), гауссово */
  AR.applyDispersion = function (gunDef, range, weather, wear, rnd) {
    const base = 1 + wear * 0.06;
    const sigmaR = gunDef.dispersionRange * (range / 1000) * weather.dispMult * base;
    const sigmaL = gunDef.dispersionLat * (range / 1000) * weather.dispMult * base;
    return {
      dr: AR.Util.gauss(rnd) * sigmaR,
      dl: AR.Util.gauss(rnd) * sigmaL,
      sigmaR: sigmaR, sigmaL: sigmaL
    };
  };
})();
