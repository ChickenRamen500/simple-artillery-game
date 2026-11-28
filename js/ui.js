/* Simple Artillery Game — интерфейс: меню, брифинг, HUD, отчёт, модалки */
(function () {
  const AR = window.AR = window.AR || {};

  const UI = AR.UI = {
    game: null,
    previewRenderer: null,

    el: function (id) { return document.getElementById(id); },

    init: function (game) {
      this.game = game;
      this.el('btn-settings').addEventListener('click', () => this.showSettings());
      this.el('btn-help').addEventListener('click', () => this.showHelp());
      this.el('btn-battle').addEventListener('click', () => {
        if (this.selectedGun) this.game.startBriefing(this.selectedGun);
      });
      this.el('btn-brief-back').addEventListener('click', () => this.showScreen('menu'));
      this.el('btn-deploy').addEventListener('click', () => {
        if (this.selectedPos !== undefined) this.game.deployAndStart(this.selectedPos);
      });
      this.el('btn-pause').addEventListener('click', () => this.game.togglePause());
      this.el('btn-fire').addEventListener('click', () => this.game.tryFire());
      this.bindCorrection('btn-cor-left', 'left');
      this.bindCorrection('btn-cor-right', 'right');
      this.bindCorrection('btn-cor-closer', 'closer');
      this.bindCorrection('btn-cor-farther', 'farther');
      this.el('hud-step').addEventListener('change', (e) => { this.game.corStep = parseInt(e.target.value); });
      this.el('btn-report-menu').addEventListener('click', () => this.game.backToMenu());
      this.el('btn-report-retry').addEventListener('click', () => this.game.retryMission());
      this.buildMenu();
    },

    bindCorrection: function (id, dir) {
      this.el(id).addEventListener('click', () => this.game.correctAim(dir));
    },

    showScreen: function (name) {
      for (const s of ['menu', 'briefing', 'hud', 'report']) {
        this.el('screen-' + s).classList.toggle('hidden', s !== name);
      }
    },

    anyModalOpen: function () {
      return !this.el('modal').classList.contains('hidden');
    },

    closeModal: function () { this.el('modal').classList.add('hidden'); },

    showModal: function (html) {
      const m = this.el('modal');
      m.innerHTML = '<div class="modal-box"><button class="modal-close" id="modal-x">×</button>' + html + '</div>';
      m.classList.remove('hidden');
      this.el('modal-x').addEventListener('click', () => this.closeModal());
    },

    /* ---------------- МЕНЮ ---------------- */
    selectedGun: null,

    buildMenu: function () {
      const car = this.el('menu-carousel');
      car.innerHTML = '';
      const guns = AR.GUNS_STAGE1;
      for (const id of guns) {
        const def = AR.GUNS[id];
        const card = document.createElement('div');
        card.className = 'gun-card' + (this.selectedGun === id ? ' selected' : '');
        card.innerHTML =
          '<div class="gun-preview" id="prev-' + id + '"><div class="gun-preview-load">...</div></div>' +
          '<div class="gun-name">' + def.name + '</div>' +
          '<div class="gun-full">' + def.full + '</div>' +
          '<div class="gun-stats">' +
          '<span>Дальность ' + def.realRange + '</span>' +
          '<span>Перезарядка ' + def.reload + ' с</span>' +
          '<span>Эпоха: ' + AR.CONFIG.ERA_LABEL[def.era] + '</span>' +
          '</div>' +
          '<div class="gun-desc">' + def.desc + '</div>';
        card.addEventListener('click', () => {
          this.selectedGun = id;
          this.buildMenu();
        });
        car.appendChild(card);
      }
      // Превью отрисуем после вставки в DOM
      setTimeout(() => {
        for (const id of guns) this.renderCardPreview(id);
      }, 30);
      const loadout = this.el('menu-loadout');
      if (this.selectedGun) {
        const def = AR.GUNS[this.selectedGun];
        let rows = '';
        for (const [sid, n] of Object.entries(def.barrels)) {
          const sh = AR.SHELLS[sid];
          rows += '<div class="load-row"><span class="load-name" title="' + sh.desc + '">' + sh.name + '</span><span class="load-count">' + n + ' шт</span></div>';
        }
        loadout.innerHTML = '<div class="load-title">Боекомплект</div>' + rows +
          '<div class="load-note">Снаряды подбираются автоматически. Разброс орудия: ' +
          def.dispersionRange + ' м по дальности на 1 км.</div>';
      } else {
        loadout.innerHTML = '<div class="load-note">Выберите орудие из парка слева.</div>';
      }
      this.el('btn-battle').disabled = !this.selectedGun;
    },

    renderCardPreview: function (gunId) {
      const holder = this.el('prev-' + gunId);
      if (!holder) return;
      try {
        const def = AR.GUNS[gunId];
        if (!this.previewRenderer) {
          this.previewRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
          this.previewRenderer.setSize(250, 130);
        }
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x666644, 1.0));
        const dl = new THREE.DirectionalLight(0xffffff, 0.8);
        dl.position.set(5, 8, 6);
        scene.add(dl);
        const gun = AR.buildGunMesh(def);
        gun.carriage.rotation.y = AR.Util.degToRad(38);
        gun.cradle.rotation.x = -AR.Util.degToRad(28);
        gun.root.rotation.y = AR.Util.degToRad(-30);
        scene.add(gun.root);
        const cam = new THREE.PerspectiveCamera(35, 250 / 130, 0.1, 100);
        cam.position.set(4.5, 3.2, 6.5);
        cam.lookAt(0, 1.0, 0);
        this.previewRenderer.render(scene, cam);
        const url = this.previewRenderer.domElement.toDataURL();
        holder.innerHTML = '<img src="' + url + '" width="250" height="130"/>';
        // освобождаем геометрию
        scene.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
      } catch (e) {
        holder.innerHTML = '<div class="gun-preview-fallback">' + (AR.GUNS[gunId].name) + '</div>';
      }
    },

    /* ---------------- БРИФИНГ ---------------- */
    selectedPos: undefined,

    showBriefing: function (mission) {
      this.showScreen('briefing');
      this.selectedPos = undefined;
      this.el('btn-deploy').disabled = true;
      const task = this.el('brief-task');
      task.innerHTML =
        'Задача: уничтожить опорный пункт противника. Разведка отметила скопление техники ' +
        'и живой силы в обозначенном секторе. Выберите огневую позицию — от грунта и высоты ' +
        'зависит устойчивость наводки и дальность стрельбы.';
      this.el('brief-weather').textContent = mission.weather.name();
      this.el('brief-seed').textContent = 'Код карты: ' + mission.seed;
      // Состав противника
      const counts = {};
      for (const t of mission.targets) {
        const key = t.def.name;
        counts[key] = (counts[key] || 0) + (t.def.cls === 'infantry' ? 1 : 1);
      }
      let enemyHtml = '';
      for (const [name, n] of Object.entries(counts)) {
        enemyHtml += '<div class="enemy-row">' + name + ' × ' + n + '</div>';
      }
      this.el('brief-enemy').innerHTML = enemyHtml;

      const map = this.el('brief-map');
      map.width = 460; map.height = 460;
      const markers = mission.targets.map(t => ({ x: t.pos.x, z: t.pos.z, label: '', color: '#e05548' }));
      markers.push({ x: mission.enemyCenter.x, z: mission.enemyCenter.z, label: 'Противник', color: '#e05548' });
      mission.gunCandidates.forEach((c, i) => {
        markers.push({ x: c.x, z: c.z, label: c.label, color: '#5db2e8' });
      });
      mission.terrain.renderTopView(map, markers);

      // Позиции
      const posBox = this.el('brief-positions');
      posBox.innerHTML = '';
      mission.gunCandidates.forEach((c, i) => {
        const card = document.createElement('div');
        card.className = 'pos-card';
        card.innerHTML = '<div class="pos-label">Позиция ' + c.label + '</div><div class="pos-desc">' + c.desc + '</div>';
        card.addEventListener('click', () => {
          this.selectedPos = i;
          posBox.querySelectorAll('.pos-card').forEach(x => x.classList.remove('selected'));
          card.classList.add('selected');
          this.el('btn-deploy').disabled = false;
        });
        posBox.appendChild(card);
      });
    },

    /* ---------------- HUD ---------------- */
    hudCache: {},

    setHudText: function (id, text) {
      if (this.hudCache[id] !== text) {
        this.hudCache[id] = text;
        this.el(id).textContent = text;
      }
    },

    updateHUD: function (mission) {
      const gun = mission.gun;
      if (!gun) return;
      this.setHudText('hud-task', 'Целей осталось: ' + mission.targetsAlive() + ' из ' + mission.targets.length);
      const m = Math.floor(mission.time / 60), s = Math.floor(mission.time % 60);
      this.setHudText('hud-timer', (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s);
      this.setHudText('hud-weather', mission.weather.name());
      this.setHudText('hud-mode', gun.manualMode ? 'РУЧНОЕ НАВЕДЕНИЕ' : 'ОГНЕВАЯ ЗАДАЧА');
      this.setHudText('hud-soil', gun.onSoftGround ? 'Грунт: мягкий — наводка сбивается' : 'Грунт: твёрдый');
      this.setHudText('hud-drift', gun.lastDriftMsg || '');

      const azDeg = gun.manualMode ? gun.manualAz : gun.azTarget;
      const elDeg = gun.manualMode ? gun.manualEl : gun.elTarget;
      this.setHudText('hud-azimuth', 'Азимут: ' + AR.Util.radToDeg(azDeg).toFixed(1) + '°');
      this.setHudText('hud-elev', 'Угол: ' + AR.Util.radToDeg(elDeg).toFixed(1) + '°');
      let rangeTxt = '—';
      if (!gun.manualMode && mission.aimPoint) {
        const d = Math.sqrt(Math.pow(mission.aimPoint.x - gun.pos.x, 2) + Math.pow(mission.aimPoint.z - gun.pos.z, 2));
        rangeTxt = d.toFixed(0) + ' м';
      }
      this.setHudText('hud-range', 'Дальность: ' + rangeTxt);
      // Перезарядка
      const rel = gun.reloadT > 0 ? (gun.reloadT / gun.def.reload) : 0;
      const bar = this.el('hud-reload-bar');
      bar.style.width = (rel * 100) + '%';
      this.el('btn-fire').disabled = gun.reloadT > 0 || gun.shellCount() === 0 ||
        (!gun.manualMode && !mission.aimPoint);
      this.setHudText('btn-fire', gun.reloadT > 0 ? 'ПЕРЕЗАРЯДКА...' : 'ОГОНЬ');
      this.el('btn-fire').classList.toggle('ready', gun.reloadT <= 0 && gun.shellCount() > 0);
    },

    buildGunPanel: function (mission) {
      const gun = mission.gun;
      // Снаряды
      const shellBox = this.el('hud-shells');
      shellBox.innerHTML = '';
      let keyIdx = 1;
      for (const sid of Object.keys(gun.def.barrels)) {
        const sh = AR.SHELLS[sid];
        const btn = document.createElement('button');
        btn.className = 'shell-btn' + (gun.selectedShell === sid ? ' selected' : '');
        btn.innerHTML = '<b>' + keyIdx + '</b> ' + sh.name + ' <span class="ammo" id="ammo-' + sid + '">' + gun.ammo[sid] + '</span>';
        btn.addEventListener('click', () => this.game.selectShell(sid));
        btn.id = 'shellbtn-' + sid;
        shellBox.appendChild(btn);
        keyIdx++;
      }
      // Заряды
      const sh = AR.SHELLS[gun.selectedShell];
      const chargeBox = this.el('hud-charges');
      chargeBox.innerHTML = '<span class="hud-label">Заряд:</span>';
      const charges = Object.keys(sh.charges).map(Number).sort((a, b) => a - b);
      const chargeNames = { 1: 'малый', 2: 'средний', 3: 'полный' };
      for (const c of charges) {
        const btn = document.createElement('button');
        btn.className = 'charge-btn' + (gun.selectedCharge === c ? ' selected' : '');
        btn.textContent = chargeNames[c] || ('№' + c);
        btn.title = 'v0 = ' + sh.charges[c] + ' м/с';
        btn.addEventListener('click', () => this.game.selectCharge(c));
        chargeBox.appendChild(btn);
      }
      // Обновляем доступность снарядов
      for (const sid of Object.keys(gun.def.barrels)) {
        const btn = this.el('shellbtn-' + sid);
        if (btn) {
          this.el('ammo-' + sid).textContent = gun.ammo[sid];
          btn.classList.toggle('empty', gun.ammo[sid] <= 0);
          btn.classList.toggle('selected', gun.selectedShell === sid);
        }
      }
    },

    refreshChargeButtons: function (gun) {
      const sh = AR.SHELLS[gun.selectedShell];
      const chargeBox = this.el('hud-charges');
      chargeBox.innerHTML = '<span class="hud-label">Заряд:</span>';
      const charges = Object.keys(sh.charges).map(Number).sort((a, b) => a - b);
      const chargeNames = { 1: 'малый', 2: 'средний', 3: 'полный' };
      for (const c of charges) {
        const btn = document.createElement('button');
        btn.className = 'charge-btn' + (gun.selectedCharge === c ? ' selected' : '');
        btn.textContent = chargeNames[c] || ('№' + c);
        btn.title = 'v0 = ' + sh.charges[c] + ' м/с';
        btn.addEventListener('click', () => this.game.selectCharge(c));
        chargeBox.appendChild(btn);
      }
    },

    showCorrection: function (text) {
      const elx = this.el('hud-corr');
      elx.textContent = text;
      elx.classList.remove('hidden');
      clearTimeout(this._corrTimer);
      this._corrTimer = setTimeout(() => elx.classList.add('hidden'), 9000);
    },

    toast: function (text) {
      const elx = this.el('toast');
      elx.textContent = text;
      elx.classList.remove('hidden');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => elx.classList.add('hidden'), 3500);
    },

    /* Миникарта */
    miniBase: null,
    buildMinimapBase: function (mission) {
      const c = document.createElement('canvas');
      c.width = 190; c.height = 190;
      mission.terrain.renderTopView(c, null);
      this.miniBase = c;
    },

    drawMinimap: function (mission) {
      const map = this.el('hud-minimap');
      const ctx = map.getContext('2d');
      if (this.miniBase) ctx.drawImage(this.miniBase, 0, 0, map.width, map.height);
      else { ctx.fillStyle = '#223'; ctx.fillRect(0, 0, map.width, map.height); }
      const S = AR.CONFIG.MAP_SIZE;
      const px = (x) => (x / S + 0.5) * map.width;
      const pz = (z) => (z / S + 0.5) * map.height;
      // Точки разрывов
      for (const m of mission.effects.marks) {
        ctx.fillStyle = 'rgba(255,180,80,0.9)';
        ctx.beginPath();
        ctx.arc(px(m.mesh.position.x), pz(m.mesh.position.z), 2.5, 0, 6.28);
        ctx.fill();
      }
      // Цели
      for (const t of mission.targets) {
        if (t.dead) continue;
        ctx.fillStyle = '#ff5548';
        ctx.fillRect(px(t.pos.x) - 3, pz(t.pos.z) - 3, 6, 6);
      }
      // Точка прицеливания
      if (mission.aimPoint && !mission.gun.manualMode) {
        ctx.strokeStyle = '#ffd84a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px(mission.aimPoint.x) - 5, pz(mission.aimPoint.z));
        ctx.lineTo(px(mission.aimPoint.x) + 5, pz(mission.aimPoint.z));
        ctx.moveTo(px(mission.aimPoint.x), pz(mission.aimPoint.z) - 5);
        ctx.lineTo(px(mission.aimPoint.x), pz(mission.aimPoint.z) + 5);
        ctx.stroke();
      }
      // Орудие
      if (mission.gun) {
        ctx.fillStyle = '#5db2e8';
        ctx.beginPath();
        ctx.arc(px(mission.gun.pos.x), pz(mission.gun.pos.z), 4, 0, 6.28);
        ctx.fill();
        // Вектор ветра
        const w = mission.weather.baseWind;
        const cx = px(mission.gun.pos.x), cy = pz(mission.gun.pos.z);
        const len = 8 + mission.weather.windSpeed * 2.2;
        ctx.strokeStyle = '#9fd0f5';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + (w.x / mission.weather.windSpeed) * len, cy + (w.z / mission.weather.windSpeed) * len);
        ctx.stroke();
      }
    },

    /* ---------------- ОТЧЁТ ---------------- */
    showReport: function (rep) {
      this.showScreen('report');
      this.el('report-title').textContent = rep.victory ? 'ПОБЕДА' : 'БОЕКОМПЛЕКТ ИСЧЕРПАН';
      let html = '';
      html += '<div class="rep-grid">';
      html += '<div>Выстрелов</div><div>' + rep.shots + '</div>';
      html += '<div>Прямых попаданий</div><div>' + rep.directHits + '</div>';
      html += '<div>Точность</div><div>' + rep.accuracy + '%</div>';
      const mm = Math.floor(rep.time / 60), ss = Math.floor(rep.time % 60);
      html += '<div>Время</div><div>' + mm + ':' + (ss < 10 ? '0' : '') + ss + '</div>';
      html += '</div>';
      html += '<div class="rep-sec">Расход снарядов</div><div class="rep-grid">';
      for (const [sid, n] of Object.entries(rep.shellSpent)) {
        html += '<div>' + AR.SHELLS[sid].name + '</div><div>' + n + '</div>';
      }
      if (Object.keys(rep.shellSpent).length === 0) html += '<div>—</div><div>0</div>';
      html += '</div>';
      html += '<div class="rep-sec">Уничтожено (' + rep.killed.length + ')</div>';
      html += rep.killed.length ? '<ul class="rep-list">' + rep.killed.map(n => '<li>' + n + '</li>').join('') + '</ul>' : '<div class="rep-note">—</div>';
      html += '<div class="rep-sec">Уцелело (' + rep.survived.length + ')</div>';
      html += rep.survived.length ? '<ul class="rep-list">' + rep.survived.map(n => '<li>' + n + '</li>').join('') + '</ul>' : '<div class="rep-note">—</div>';
      this.el('report-body').innerHTML = html;
    },

    /* ---------------- МОДАЛКИ ---------------- */
    showSettings: function () {
      const st = AR.SETTINGS;
      const html =
        '<h3>Настройки</h3>' +
        '<label class="set-row"><input type="checkbox" id="st-prev" ' + (st.trajectoryPreview ? 'checked' : '') + '/> Предпросмотр траектории</label>' +
        '<label class="set-row"><input type="checkbox" id="st-comp" ' + (st.ballisticComputer ? 'checked' : '') + '/> Баллистический вычислитель (компенсация ветра)</label>' +
        '<label class="set-row"><input type="checkbox" id="st-shadow" ' + (st.shadows ? 'checked' : '') + '/> Тени</label>' +
        '<label class="set-row">Скорость полёта снаряда: <select id="st-ts">' +
        '<option value="1"' + (st.timeScale === 1 ? ' selected' : '') + '>1x (реалистично)</option>' +
        '<option value="2"' + (st.timeScale === 2 ? ' selected' : '') + '>2x</option>' +
        '<option value="3"' + (st.timeScale === 3 ? ' selected' : '') + '>3x</option>' +
        '</select></label>' +
        '<label class="set-row">Чувствительность камеры: <input type="range" id="st-sens" min="0.4" max="2" step="0.1" value="' + st.camSens + '"/></label>';
      this.showModal(html);
      this.el('st-prev').addEventListener('change', (e) => { st.trajectoryPreview = e.target.checked; this.game.refreshPreview(); });
      this.el('st-comp').addEventListener('change', (e) => { st.ballisticComputer = e.target.checked; });
      this.el('st-shadow').addEventListener('change', (e) => { st.shadows = e.target.checked; this.game.applyShadows(); });
      this.el('st-ts').addEventListener('change', (e) => { st.timeScale = parseFloat(e.target.value); });
      this.el('st-sens').addEventListener('input', (e) => { st.camSens = parseFloat(e.target.value); });
      try { localStorage.setItem('sag-settings', JSON.stringify(st)); } catch (e) { }
    },

    showHelp: function () {
      const html =
        '<h3>Управление</h3>' +
        '<div class="help-row"><b>ЛКМ по местности</b> — точка прицеливания (огневая задача)</div>' +
        '<div class="help-row"><b>ПКМ (зажать)</b> — вращение камеры, колесо — зум</div>' +
        '<div class="help-row"><b>Стрелки</b> — поправки: дальше/ближе/левее/правее (шаг справа)</div>' +
        '<div class="help-row"><b>1-4</b> — выбор снаряда, <b>[ / ]</b> — заряд</div>' +
        '<div class="help-row"><b>M</b> — ручное наведение (стрелки крутят орудие, Shift — точнее)</div>' +
        '<div class="help-row"><b>C</b> — предпросмотр траектории</div>' +
        '<div class="help-row"><b>Пробел</b> — ОГОНЬ</div>' +
        '<div class="help-row"><b>Esc</b> — пауза</div>' +
        '<h3>Как стрелять</h3>' +
        '<div class="help-row">Укажите точку, орудие наведётся автоматически. Ветер и мягкий грунт сбивают прицел — смотрите доклад корректировщика после разрыва и вводите поправки стрелками.</div>' +
        '<div class="help-row">ОФ — по пехоте и небронированной технике. ББ/КС — прямое попадание в броню. В крышу танка — ваншот ОФ с навесной траектории. ДЗОТ — только прямое попадание.</div>';
      this.showModal(html);
    }
  };
})();
