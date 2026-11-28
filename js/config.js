/* Simple Artillery Game — данные: орудия, снаряды, цели
   ТТХ реальные упрощены и адаптированы под масштаб игровой карты (дальности ~0.3-1.5 км).
   Начальные скорости и коэффициенты сопротивления подобраны так, чтобы ветер, вес снаряда
   и тип траектории заметно влияли на полёт. */
(function () {
  const AR = window.AR = window.AR || {};

  AR.CONFIG = {
    MAP_SIZE: 1600,          // метров
    WATER_Y: -0.6,           // уровень воды
    G: 9.81,                 // гравитация
    TIME_SCALE_DEFAULT: 2.0, // ускорение playback снаряда (физика та же)
    MAX_DECEL_MARKS: 40,
    ERA_LABEL: { ww2: 'Вторая мировая', modern: 'Современность' },
    TYPE_LABEL: { towed: 'Буксируемое', static_gun: 'Стационарное', selfprop: 'Самоходное', tank: 'Танк' }
  };

  /* ---------------- СНАРЯДЫ ---------------- */
  /* charges — игровые начальные скорости по номерам заряда (м/с)
     dragK — коэф. квадратичного сопротивления (подобран калибровкой) */
  AR.SHELLS = {
    of350: {
      id: 'of350', name: 'ОФ-350', short: 'ОФ',
      full: 'Осколочно-фугасный 76,2 мм ОФ-350',
      mass: 6.2, caliber: 76,
      charges: { 1: 72, 2: 97, 3: 124 },
      dragK: 0.0002195,
      splash: 15, splashInfantry: 18, dmg: 85,
      ap: false, heat: false,
      trail: true,
      desc: 'Универсальный снаряд. Мощный по пехоте и небронированной технике, слаб против брони.'
    },
    br350b: {
      id: 'br350b', name: 'БР-350Б', short: 'ББ',
      full: 'Бронебойный 76,2 мм БР-350Б',
      mass: 5.67, caliber: 76,
      charges: { 1: 86, 2: 115, 3: 148 },
      dragK: 0.00024,
      splash: 5, splashInfantry: 6, dmg: 140,
      ap: true, heat: false,
      trail: false,
      desc: 'Прямое попадание в корпус брони — почти гарантированное уничтожение. Слабый осколочный эффект.'
    },
    of462: {
      id: 'of462', name: 'ОФ-462', short: 'ОФ',
      full: 'Осколочно-фугасный 122 мм ОФ-462',
      mass: 21.76, caliber: 122,
      charges: { 1: 76, 2: 102, 3: 131 },
      dragK: 0.0001612,
      splash: 22, splashInfantry: 26, dmg: 150,
      ap: false, heat: false,
      trail: true,
      desc: 'Тяжёлый фугас. Большой радиус поражения пехоты, крышу танка пробивает, в лоб брони почти не помогает.'
    },
    bp463: {
      id: 'bp463', name: 'БП-463', short: 'КС',
      full: 'Кумулятивный 122 мм БП-463',
      mass: 13.4, caliber: 122,
      charges: { 3: 107 },
      dragK: 0.0002617,
      splash: 6, splashInfantry: 7, dmg: 180,
      ap: false, heat: true,
      trail: false,
      desc: 'Кумулятив: точное прямое попадание жжёт броню, но радиус осколков мал. Только полный заряд.'
    }
  };

  /* ---------------- ОРУДИЯ ---------------- */
  /* dispersionRange / dispersionLat — СКО разброса (м) на дистанции 1000 м
     reload — игровое время перезарядки (с) */
  AR.GUNS = {
    zis3: {
      id: 'zis3', name: 'ЗиС-3', era: 'ww2', type: 'towed',
      full: '76-мм дивизионная пушка обр. 1942 г.',
      realRange: '13,3 км', rof: '12 выстр/мин',
      reload: 5.5,
      dispersionRange: 12, dispersionLat: 5,
      traverseRate: 7, elevationRate: 5,
      minElev: -5, maxElev: 37,
      trajectory: 'low',
      barrels: { of350: 14, br350b: 6 },
      desc: 'Массовая советская дивизионная пушка. Настильная траектория, быстрая наводка, отлична против техники прямым попаданием.',
      color: 0x4e5d3a
    },
    m30: {
      id: 'm30', name: 'М-30', era: 'ww2', type: 'towed',
      full: '122-мм гаубица обр. 1938 г. (М-30)',
      realRange: '11,8 км', rof: '5-6 выстр/мин',
      reload: 8,
      dispersionRange: 16, dispersionLat: 7,
      traverseRate: 3.2, elevationRate: 2.4,
      minElev: -3, maxElev: 63,
      trajectory: 'high',
      barrels: { of462: 12 },
      desc: 'Тяжёлая гаубица. Навесная стрельба накрывает цели за холмами и бьёт по крышам брони. Медленная наводка, заметный разброс.',
      color: 0x51603c
    },
    d30: {
      id: 'd30', name: 'Д-30', era: 'ww2', type: 'towed',
      full: '122-мм гаубица Д-30 (2А18)',
      realRange: '15,4 км', rof: '7 выстр/мин',
      reload: 7,
      dispersionRange: 10, dispersionLat: 4,
      traverseRate: 6, elevationRate: 4,
      minElev: -7, maxElev: 70,
      trajectory: 'high',
      barrels: { of462: 12, bp463: 4 },
      desc: 'Точная послевоенная гаубица, круговой обстрел. Кумулятивный снаряд против брони, мощный ОФ по площадям.',
      color: 0x57653f
    },
    gvozdika: {
      id: 'gvozdika', name: '2С1 «Гвоздика»', era: 'modern', type: 'selfprop',
      full: '122-мм самоходная гаубица 2С1 «Гвоздика»',
      realRange: '15,2 км', rof: '5 выстр/мин',
      reload: 9,
      dispersionRange: 15, dispersionLat: 6,
      traverseRate: 14, elevationRate: 5,
      minElev: -3, maxElev: 70,
      trajectory: 'high',
      barrels: { of462: 14, bp463: 4 },
      desc: 'САУ на базе МТ-ЛБ. Быстро меняет позицию после выстрела — важно против контрбатарейного огня (этап 5).',
      color: 0x4a5a38
    }
  };
  // Доступные на этапе 1 (остальные подключаются по мере этапов)
  AR.GUNS_STAGE1 = ['zis3', 'm30', 'd30'];

  /* ---------------- ЦЕЛИ (пул противника) ---------------- */
  /* modules: hull(корпус), tracks(гусеницы/ход), gun(орудие), roof — спец-зона
     armorFactor — доля урона от осколков, которая проходит по небронированным корпусам (0 = софт-скин) */
  AR.TARGET_DEFS = {
    pz4: {
      id: 'pz4', name: 'Танк Pz.Kpfw. IV Ausf. H', cls: 'armor', era: 'ww2',
      size: { w: 3.3, l: 5.9, h: 2.7 },
      modules: { hull: 110, tracks: 55, gun: 45 },
      armorFactor: 0.82,        // осколки почти не берут корпус
      armorSplashMult: 0.14,    // часть урона от сплеша по корпусу
      tracksSplashMult: 0.65,   // гусеницы уязвимы к осколкам
      desc: 'Средний танк. Рядом — выдержит, в крышу — ваншот, ББ/КС в корпус — ваншот.'
    },
    opel: {
      id: 'opel', name: 'Грузовик Opel Blitz', cls: 'soft', era: 'ww2',
      size: { w: 2.4, l: 6.1, h: 2.9 },
      modules: { hull: 30 },
      armorFactor: 0, armorSplashMult: 1.0, tracksSplashMult: 0,
      desc: 'Небронированный грузовик. Гибнет даже от близкого разрыва.'
    },
    sdkfz251: {
      id: 'sdkfz251', name: 'БТР Sd.Kfz. 251', cls: 'soft_armor', era: 'ww2',
      size: { w: 2.2, l: 5.8, h: 2.2 },
      modules: { hull: 55 },
      armorFactor: 0.35, armorSplashMult: 0.65, tracksSplashMult: 0.4,
      desc: 'Полубронированный транспортёр. Осколки держит лучше грузовика, прямой фугас — нет.'
    },
    pak40: {
      id: 'pak40', name: 'ПТ-орудие PaK 40', cls: 'gun_empl', era: 'ww2',
      size: { w: 2.2, l: 4.0, h: 1.5 },
      modules: { hull: 35 },
      armorFactor: 0.1, armorSplashMult: 0.9, tracksSplashMult: 0.3,
      desc: 'Противотанковая пушка на позиции. Уязвима для осколков, если не уничтожить — стреляет в ответ (этап 4).'
    },
    squad: {
      id: 'squad', name: 'Пехотное отделение', cls: 'infantry', era: 'ww2',
      count: 4,
      soldierR: 0.6,
      desc: 'Живая сила. Гибнет от близкого разрыва ОФ почти гарантированно.'
    },
    mgbunker: {
      id: 'mgbunker', name: 'Пулемётный ДЗОТ', cls: 'fort', era: 'ww2',
      size: { w: 5.5, l: 5.5, h: 2.0 },
      modules: { hull: 999 },
      armorFactor: 1, armorSplashMult: 0, tracksSplashMult: 0,
      directOnly: true,
      desc: 'Укрепление. Осколки и близкие разрывы не берут — только прямое попадание снаряда.'
    }
  };

  /* Состав миссии: какие и сколько целей генерируются */
  AR.MISSION_COMPOSITION = [
    { def: 'pz4', min: 1, max: 1 },
    { def: 'opel', min: 1, max: 2 },
    { def: 'sdkfz251', min: 0, max: 1 },
    { def: 'pak40', min: 0, max: 1 },
    { def: 'squad', min: 1, max: 2 },
    { def: 'mgbunker', chance: 0.65 }
  ];

  AR.SETTINGS = {
    trajectoryPreview: true,
    ballisticComputer: true,   // ВУ компенсирует ветер (упрощение для игрока)
    timeScale: 2.0,
    shadows: true,
    camSens: 1.0
  };
})();
