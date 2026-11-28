/* Тест генерации миссии: проверка дистанций позиций орудия до противника.
   Запуск из корня репозитория: node scripts/test_mission.js */
global.window = global;

/* Минимальный стаб THREE для логики (без рендера) */
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  clone() { return new V3(this.x, this.y, this.z); }
  copy(p) { this.x = p.x; this.y = p.y; this.z = p.z; return this; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
}
class Stub {
  constructor(...args) {
    this.args = args;
    this.position = new V3();
    this.rotation = { set() { }, x: 0, y: 0, z: 0 };
    this.scale = { set() { }, multiplyScalar() { }, x: 1, y: 1, z: 1 };
    this.children = [];
  }
  add(...o) { this.children.push(...o); }
  traverse(fn) { fn(this); this.children.forEach(c => c.traverse && c.traverse(fn)); }
}
const THREEStub = {
  Vector3: V3,
  Scene: class extends Stub { },
  Group: class extends Stub { },
  Mesh: class extends Stub { },
  Points: class extends Stub { },
  Sprite: class extends Stub { },
  Line: class extends Stub { },
};
for (const g of ['BoxGeometry', 'CylinderGeometry', 'ConeGeometry', 'IcosahedronGeometry', 'SphereGeometry',
  'PlaneGeometry', 'RingGeometry', 'CircleGeometry', 'TorusGeometry', 'BufferGeometry']) {
  THREEStub[g] = class extends Stub { };
}
for (const m of ['MeshStandardMaterial', 'MeshBasicMaterial', 'MeshLambertMaterial', 'SpriteMaterial', 'PointsMaterial', 'LineDashedMaterial']) {
  THREEStub[m] = class { constructor(p) { Object.assign(this, p || {}); } };
}
THREEStub.BufferAttribute = class { constructor(arr, n) { this.array = arr; this.itemSize = n; } };
THREEStub.Color = class { constructor(c) { this.c = c; } };
THREEStub.FogExp2 = class { constructor(c, d) { } };
THREEStub.CanvasTexture = class { constructor(c) { } };
global.THREE = THREEStub;

require('../js/util.js');
require('../js/config.js');
require('../js/weather.js');
require('../js/terrain.js');
require('../js/gun.js');
require('../js/targets.js');
require('../js/mission.js');
const AR = global.window.AR;

const fakeScene = { add() { }, traverse() { } };

let problems = 0;
for (let seed = 1; seed <= 12; seed++) {
  const m = new AR.Mission({ gunId: 'zis3', seed: seed * 7919 });
  m.generate(fakeScene);
  const ec = m.enemyCenter;
  const dists = m.gunCandidates.map(c => ({
    label: c.label,
    d: Math.round(Math.sqrt(Math.pow(c.x - ec.x, 2) + Math.pow(c.z - ec.z, 2))),
    x: Math.round(c.x), z: Math.round(c.z), soil: c.desc
  }));
  const ok = dists.every(d => d.d >= 640);
  if (!ok) problems++;
  console.log(`seed ${seed * 7919}: center=(${ec.x.toFixed(0)},${ec.z.toFixed(0)}) targets=${m.targets.length}`,
    dists.map(d => `${d.label}:${d.d}м`).join(' '), ok ? 'OK' : '<<< ПЛОХО');
  // проверка целей не в воде
  for (const t of m.targets) {
    if (m.terrain.isWaterAt(t.pos.x, t.pos.z)) { console.log('  ЦЕЛЬ В ВОДЕ!', t.def.name); problems++; }
  }
}
console.log(problems === 0 ? '\nВСЕ ОК' : `\nПРОБЛЕМ: ${problems}`);
