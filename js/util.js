/* Simple Artillery Game — утилиты: ПСЧ, шум, математика */
(function () {
  const AR = window.AR = window.AR || {};

  AR.Util = {
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    degToRad: function (d) { return d * Math.PI / 180; },
    radToDeg: function (r) { return r * 180 / Math.PI; },
    randRange: function (rnd, a, b) { return a + (b - a) * rnd(); },
    randInt: function (rnd, a, b) { return Math.floor(a + (b - a + 1) * rnd()); },
    pick: function (rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; },

    /* Нормальное распределение (Бокс-Мюллер) */
    gauss: function (rnd) {
      let u = 0, v = 0;
      while (u === 0) u = rnd();
      while (v === 0) v = rnd();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },

    /* Детерминированный ПСЧ mulberry32 */
    makeRng: function (seed) {
      let t = seed >>> 0;
      return function () {
        t += 0x6D2B79F5;
        let r = t;
        r = Math.imul(r ^ (r >>> 15), r | 1);
        r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
      };
    },

    hashStr: function (s) {
      let h = 1779033703 ^ s.length;
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
      }
      return h >>> 0;
    },

    /* Форматирование углов/дистанций */
    fmt: function (v, digits) { return Number(v).toFixed(digits === undefined ? 0 : digits); },

    azimuthDeg: function (dx, dz) {
      // 0 = север (+Z), 90 = восток (+X), по часовой
      let d = Math.atan2(dx, dz) * 180 / Math.PI;
      if (d < 0) d += 360;
      return d;
    },

    bearingVec: function (azDeg) {
      const r = azDeg * Math.PI / 180;
      return { x: Math.sin(r), z: Math.cos(r) };
    }
  };

  /* Значение-шум 2D с fbm */
  AR.Noise2D = function (seed) {
    const rnd = AR.Util.makeRng(seed);
    const perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

    function val(ix, iz) {
      return perm[(perm[ix & 255] + iz) & 255] / 255;
    }
    function smooth(t) { return t * t * (3 - 2 * t); }

    this.get = function (x, z) {
      const ix = Math.floor(x), iz = Math.floor(z);
      const fx = x - ix, fz = z - iz;
      const a = val(ix, iz), b = val(ix + 1, iz), c = val(ix, iz + 1), d = val(ix + 1, iz + 1);
      const u = smooth(fx), v = smooth(fz);
      return AR.Util.lerp(AR.Util.lerp(a, b, u), AR.Util.lerp(c, d, u), v);
    };

    this.fbm = function (x, z, oct, lac, gain) {
      oct = oct || 4; lac = lac || 2; gain = gain || 0.5;
      let amp = 1, freq = 1, sum = 0, norm = 0;
      for (let i = 0; i < oct; i++) {
        sum += amp * this.get(x * freq, z * freq);
        norm += amp; amp *= gain; freq *= lac;
      }
      return sum / norm;
    };
  };
})();
