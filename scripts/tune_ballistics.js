/* Калибровка баллистики v2: фиксированный масштаб сопротивления (близкий к физическому),
   подбираем начальные скорости (v0) под целевые дальности.
   Запуск из корня репозитория: node scripts/tune_ballistics.js */
global.window = {};
require('../js/util.js');
require('../js/config.js');
const AR = global.window.AR;
const G = AR.CONFIG.G;

function simulate(v0, elevRad, dragK, windX, dt) {
  let x = 0, y = 0;
  let vx = v0 * Math.cos(elevRad), vy = v0 * Math.sin(elevRad);
  let t = 0;
  const wind = { x: windX || 0, y: 0 };
  while (t < 200) {
    const rx = vx - wind.x, ry = vy - wind.y;
    const sp = Math.sqrt(rx * rx + ry * ry);
    vx += (-dragK * sp * rx) * dt;
    vy += (-dragK * sp * ry - G) * dt;
    x += vx * dt; y += vy * dt; t += dt;
    if (y <= 0 && t > 0.5) break;
  }
  if (vy < 0) {
    const f = y / (-vy * dt);
    x -= vx * dt * f; t -= dt * f;
  }
  return { x, t };
}

function angleForRange(v0, k, target) {
  // ищем угол дальности = target: до max-range угла (возраст.), после (убыв.)
  let bestA = 0, bestR = 0;
  for (let d = 2; d <= 88; d += 0.5) {
    const r = simulate(v0, d * Math.PI / 180, k, 0, 0.05).x;
    if (r > bestR) { bestR = r; bestA = d; }
  }
  if (target > bestR) return null;
  function bisect(a, b, inc) {
    for (let i = 0; i < 34; i++) {
      const m = (a + b) / 2;
      const rm = simulate(v0, m, k, 0, 0.05).x;
      if (inc ? (rm < target) : (rm > target)) a = m; else b = m;
    }
    return (a + b) / 2;
  }
  return {
    low: bisect(2 * Math.PI / 180, bestA * Math.PI / 180, true),
    high: bisect(bestA * Math.PI / 180, 88 * Math.PI / 180, false),
    bestA
  };
}

// масштаб сопротивления: k = C * (площадь/масса), C подбираем
const AREA_M = {};
for (const id of Object.keys(AR.SHELLS)) {
  const s = AR.SHELLS[id];
  AREA_M[id] = Math.PI * Math.pow(s.caliber / 2000, 2) / s.mass;
}

const TARGET_RANGES = { of350: 1250, br350b: 1600, of462: 1450, bp463: 950 };
const C = parseFloat(process.argv[2] || '0.17');

console.log(`=== Масштаб сопротивления C=${C} (k = C*A/m) ===`);
for (const id of Object.keys(AR.SHELLS)) {
  const s = AR.SHELLS[id];
  const k = C * AREA_M[id];
  // подбираем v0 полного заряда под целевую макс. дальность
  let lo = 60, hi = 400;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    // максимальная дальность при этом v0
    let best = 0;
    for (let d = 2; d <= 88; d += 2) best = Math.max(best, simulate(mid, d * Math.PI / 180, k, 0, 0.06).x);
    if (best < TARGET_RANGES[id]) lo = mid; else hi = mid;
  }
  const v0 = Math.round((lo + hi) / 2);
  const m = simulate(v0, 45 * Math.PI / 180, k, 0, 0.05);
  const ang = angleForRange(v0, k, 1000);
  console.log(`\n${id}: k=${k.toExponential(3)}  v0_полн=${v0} м/с`);
  console.log(`  дальность(45°)=${m.x.toFixed(0)}м t=${m.t.toFixed(1)}с`);
  if (ang) {
    for (const n of ['low', 'high']) {
      const e = ang[n];
      const no = simulate(v0, e, k, 0, 0.02);
      const w = simulate(v0, e, k, 8, 0.02);
      console.log(`  ${n} @1000м: угол=${(e * 180 / Math.PI).toFixed(1)}° t=${no.t.toFixed(1)}с снос@8м/с=${(w.x - no.x).toFixed(1)}м`);
    }
  }
  // заряды 1 и 2 как доли от полного
  const f1 = 0.58, f2 = 0.78;
  const r1 = Math.max(...Array.from({ length: 87 }, (_, i) => simulate(v0 * f1, (2 + i) * Math.PI / 180, k, 0, 0.06).x));
  const r2 = Math.max(...Array.from({ length: 87 }, (_, i) => simulate(v0 * f2, (2 + i) * Math.PI / 180, k, 0, 0.06).x));
  console.log(`  заряд1 (v0=${Math.round(v0 * f1)}): дальн.макс=${r1.toFixed(0)}м; заряд2 (v0=${Math.round(v0 * f2)}): ${r2.toFixed(0)}м`);
}
