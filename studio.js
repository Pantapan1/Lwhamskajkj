/* RenPocket Studio v2 — Core State, Projects, Resources Tree & Bridge Controller */
(function () {
  'use strict';

  const hasBridge = typeof window.RenPocketBridge !== 'undefined';
  const E = window.RenPocketEngine;

  const S = window.RPS = {
    hasBridge,
    projects: [],
    activeId: null,
    proj: null,
    mediaUrls: {},
    recentSceneIds: [],
    activeSceneId: 'sc_prologue',
    activeSectionId: 'sec_prol_1',
    activeLineIdx: 0,
    undoStack: [],
    redoStack: [],
    saveTimer: null,
    currentResView: 'images',
    customIconPath: '',
    customKeystorePath: '',
    runtimes: [
      { id: 'android', name: 'Android Runtime (.apk)', desc: 'Шаблон плеера для локальной сборки APK', downloaded: false, bundled: true, sizeText: 'встроен в APK' },
      { id: 'windows', name: 'Windows Launcher (.zip)', desc: 'Портативный RenPocketPlayer.exe', downloaded: false, sizeText: 'не скачан' },
      { id: 'macos', name: 'macOS Wrapper (.zip)', desc: 'Каркас .app без подписи Apple', downloaded: false, sizeText: 'не скачан' }
    ]
  };

  // --- Shared UI Helpers ---
  const elToast = document.getElementById('toast');
  const elSheetBack = document.getElementById('sheet-backdrop');
  const elSheetTitle = document.getElementById('sheet-title');
  const elSheetBody = document.getElementById('sheet-body');
  const elSheetFoot = document.getElementById('sheet-foot');

  S.toast = function (msg) {
    elToast.textContent = msg;
    elToast.classList.remove('hidden');
    clearTimeout(S.toast._t);
    S.toast._t = setTimeout(() => elToast.classList.add('hidden'), 2400);
  };

  S.openSheet = function (title, html, buttons) {
    elSheetTitle.textContent = title;
    elSheetBody.innerHTML = html;
    elSheetFoot.innerHTML = '';
    (buttons || []).forEach((b) => {
      const btn = document.createElement('button');
      btn.className = b.cls || 'btn-outline btn-sm';
      btn.textContent = b.label;
      btn.onclick = () => b.onClick && b.onClick();
      elSheetFoot.appendChild(btn);
    });
    elSheetBack.classList.remove('hidden');
  };
  S.closeSheet = function () { elSheetBack.classList.add('hidden'); };
  document.getElementById('sheet-close').onclick = S.closeSheet;
  elSheetBack.addEventListener('click', (e) => { if (e.target === elSheetBack) S.closeSheet(); });

  S.resUrl = function (file) {
    if (!file) return '';
    if (/^(data:|https?:)/.test(file)) return file;
    if (S.mediaUrls[file]) return S.mediaUrls[file];
    if (hasBridge && S.activeId) {
      return 'https://project.renpocket.local/' + S.activeId + '/' + encodeURIComponent(file);
    }
    return file;
  };

  S.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  };

  S.applyTheme = function (theme) {
    const t = theme || 'graphite';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('rpv2_theme', t);
  };
  S.applyTheme(localStorage.getItem('rpv2_theme') || 'graphite');

  // --- Persistence ---
  const WEB_KEY = 'rpv2_projects_store';

  function loadProjectsList() {
    if (hasBridge) {
      try { S.projects = JSON.parse(window.RenPocketBridge.listProjects()); }
      catch (e) { S.projects = []; S.toast('Ошибка списка: ' + e.message); }
      renderProjects();
      refreshBackupStatus();
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(WEB_KEY) || 'null');
      if (saved && saved.length) {
        S.projects = saved.map((p) => ({ id: p.meta.id, title: p.meta.title, cover: p.meta.cover, resolution: p.meta.resolution, language: p.meta.language }));
        window._rpWebMap = {};
        saved.forEach((p) => { window._rpWebMap[p.meta.id] = p; });
        renderProjects();
        return;
      }
    } catch (_) {}
    fetch('demo_project.json').then((r) => r.json()).then((demo) => {
      window._rpWebMap = { [demo.meta.id]: demo };
      S.projects = [{ id: demo.meta.id, title: demo.meta.title, cover: demo.meta.cover, resolution: demo.meta.resolution, language: demo.meta.language }];
      saveWebAll();
      renderProjects();
    }).catch(() => {
      S.projects = [];
      renderProjects();
    });
  }

  function saveWebAll() {
    if (hasBridge || !window._rpWebMap) return;
    try { localStorage.setItem(WEB_KEY, JSON.stringify(Object.values(window._rpWebMap))); } catch (_) {}
  }

  S.pushUndo = function () {
    if (!S.proj) return;
    S.undoStack.push(JSON.stringify(S.proj));
    if (S.undoStack.length > 40) S.undoStack.shift();
    S.redoStack = [];
  };

  S.undo = function () {
    if (S.undoStack.length <= 1) { S.toast('Нечего отменять'); return; }
    S.redoStack.push(S.undoStack.pop());
    S.proj = JSON.parse(S.undoStack[S.undoStack.length - 1]);
    S.persistProject(true);
    if (window.RPEditor) window.RPEditor.refreshSceneEditor();
    S.toast('Отменено');
  };

  S.redo = function () {
    if (!S.redoStack.length) { S.toast('Нечего повторять'); return; }
    const nxt = S.redoStack.pop();
    S.undoStack.push(nxt);
    S.proj = JSON.parse(nxt);
    S.persistProject(true);
    if (window.RPEditor) window.RPEditor.refreshSceneEditor();
    S.toast('Возвращено');
  };

  S.persistProject = function (immediate) {
    if (!S.proj || !S.activeId) return;
    S.proj.meta.updatedAt = new Date().toISOString();
    const doSave = () => {
      if (hasBridge) {
        window.RenPocketBridge.writeProjectJson(S.activeId, JSON.stringify(S.proj));
      } else {
        window._rpWebMap = window._rpWebMap || {};
        window._rpWebMap[S.activeId] = S.proj;
        saveWebAll();
      }
      renderPassport();
      renderResDashboard();
    };
    clearTimeout(S.saveTimer);
    if (immediate) doSave();
    else S.saveTimer = setTimeout(doSave, 350);
  };

  // --- Projects Screen ---
  function renderProjects() {
    const el = document.getElementById('projects-list');
    el.innerHTML = '';
    if (!S.projects.length) {
      el.innerHTML = '<div class="sheet-card"><span class="muted">Нет проектов. Нажми «+ Создать» сверху.</span></div>';
      return;
    }
    S.projects.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'proj-item';
      const coverUrl = p.cover ? (hasBridge ? 'https://project.renpocket.local/' + p.id + '/' + encodeURIComponent(p.cover) : p.cover) : '';
      card.innerHTML =
        '<div class="proj-thumb">' + (coverUrl ? '<img src="' + coverUrl + '" alt="cover">' : '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M21 15l-5-5L5 21"/></svg>') + '</div>' +
        '<div class="proj-info"><strong>' + E.escapeHtml(p.title) + '</strong><span>' + E.escapeHtml(p.resolution || '1920×1080') + ' · ' + E.escapeHtml((p.language || 'ru').toUpperCase()) + '</span></div>';
      card.onclick = () => openProject(p.id);
      el.appendChild(card);
    });
  }

  function refreshBackupStatus() {
    if (!hasBridge) {
      const t = localStorage.getItem('rpv2_last_backup');
      document.getElementById('backup-time').textContent = t ? ('Последняя резервная копия: ' + t) : 'Веб-режим: данные хранятся локально в браузере';
      return;
    }
    try {
      const st = JSON.parse(window.RenPocketBridge.getBackupStatus());
      document.getElementById('backup-time').textContent = st.lastTime ? ('Последняя резервная копия: ' + st.lastTime) : 'Последняя резервная копия: ещё не создавалась';
      document.getElementById('backup-path-text').textContent = st.path || 'Внутренняя память RenPocket';
    } catch (_) {}
  }

  document.getElementById('btn-change-backup').onclick = () => {
    if (hasBridge) window.RenPocketBridge.pickBackupFolder();
    else S.toast('Выбор папки SAF доступен в Android APK версии');
  };
  document.getElementById('btn-backup-now').onclick = () => {
    const id = S.activeId || (S.projects[0] && S.projects[0].id);
    if (!id) { S.toast('Нет проекта для копии'); return; }
    if (hasBridge) window.RenPocketBridge.backupNow(id);
    else {
      localStorage.setItem('rpv2_last_backup', new Date().toLocaleString('ru-RU'));
      saveWebAll(); refreshBackupStatus(); S.toast('Резервная копия сохранена');
    }
  };

  document.getElementById('btn-create-project').onclick = () => {
    S.openSheet('Новый проект',
      '<div class="form-stack">' +
      '<label>Название<input id="np-title" type="text" placeholder="Моя визуальная новелла"></label>' +
      '<label>Package ID<input id="np-pkg" type="text" value="com.studio.novel"></label>' +
      '<div class="two-col">' +
      '<label>Язык<select id="np-lang"><option value="ru">Русский</option><option value="en">English</option><option value="ja">日本語</option></select></label>' +
      '<label>Разрешение<select id="np-res"><option value="1920x1080">1920 × 1080</option><option value="1280x720">1280 × 720</option><option value="1080x1920">1080 × 1920</option></select></label>' +
      '</div></div>', [
      { label: 'Отмена', onClick: S.closeSheet },
      { label: 'Создать', cls: 'btn-solid btn-sm', onClick: () => {
        const title = document.getElementById('np-title').value.trim() || 'Новая новелла';
        const pkg = document.getElementById('np-pkg').value.trim() || 'com.studio.novel';
        const lang = document.getElementById('np-lang').value;
        const res = document.getElementById('np-res').value;
        if (hasBridge) {
          const id = window.RenPocketBridge.createProject(title, pkg, res, lang);
          loadProjectsList(); S.closeSheet(); openProject(id);
        } else {
          const id = S.uid('proj');
          const base = JSON.parse(JSON.stringify(Object.values(window._rpWebMap)[0] || {}));
          const [w, h] = res.split('x').map(Number);
          base.meta = Object.assign(base.meta || {}, { id, title, packageId: pkg, language: lang, resolution: res, width: w || 1920, height: h || 1080, orientation: h > w ? 'portrait' : 'landscape', version: '1.0.0' });
          window._rpWebMap[id] = base;
          S.projects.push({ id, title, cover: base.meta.cover, resolution: res, language: lang });
          saveWebAll(); renderProjects(); S.closeSheet(); openProject(id);
        }
        S.toast('Проект создан');
      }}
    ]);
  };

  document.getElementById('btn-global-settings').onclick = () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'graphite';
    S.openSheet('Глобальные настройки',
      '<div class="form-stack"><span class="lbl">Оформление редактора</span>' +
      '<div class="seg-group">' +
      '<button data-gt="graphite" class="' + (cur === 'graphite' ? 'active' : '') + '">Графит</button>' +
      '<button data-gt="slate" class="' + (cur === 'slate' ? 'active' : '') + '">Серо-синий</button>' +
      '<button data-gt="oled" class="' + (cur === 'oled' ? 'active' : '') + '">OLED</button>' +
      '</div><span class="muted-xs">Версия движка: RenPocket Studio 2.0.0 (No-Code Route Edition)</span></div>',
      [{ label: 'Готово', cls: 'btn-solid btn-sm', onClick: S.closeSheet }]);
    elSheetBody.querySelectorAll('[data-gt]').forEach((b) => {
      b.onclick = () => {
        elSheetBody.querySelectorAll('[data-gt]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        S.applyTheme(b.dataset.gt);
      };
    });
  };

  function openProject(id) {
    S.activeId = id;
    if (hasBridge) {
      try { S.proj = JSON.parse(window.RenPocketBridge.readProjectJson(id)); }
      catch (e) { S.toast('Ошибка чтения проекта: ' + e.message); return; }
    } else {
      S.proj = window._rpWebMap[id];
    }
    if (!S.proj) return;
    S.undoStack = [JSON.stringify(S.proj)]; S.redoStack = [];
    S.recentSceneIds = (S.proj.scenes || []).slice(0, 3).map((s) => s.id);
    if (S.proj.settings && S.proj.settings.theme) S.applyTheme(S.proj.settings.theme);
    document.getElementById('view-projects').classList.remove('active');
    document.getElementById('view-workspace').classList.add('active');
    renderPassport();
    renderResDashboard();
    loadSettingsTab();
    S.showTab('resources');
  }

  document.getElementById('btn-back-projects').onclick = () => {
    S.persistProject(true);
    document.getElementById('view-workspace').classList.remove('active');
    document.getElementById('view-projects').classList.add('active');
    loadProjectsList();
  };

  document.getElementById('btn-ws-more').onclick = () => {
    if (!S.proj) return;
    S.openSheet(S.proj.meta.title,
      '<div class="form-stack">' +
      '<button class="btn-outline" id="wm-backup">Сделать резервную копию</button>' +
      '<button class="btn-outline" id="wm-exp-zip">Экспорт исходников (.zip)</button>' +
      '<button class="btn-outline" id="wm-imp-zip">Импорт проекта (.zip)</button>' +
      '<button class="btn-danger" id="wm-del">Удалить проект</button>' +
      '</div>', [{ label: 'Закрыть', onClick: S.closeSheet }]);
    document.getElementById('wm-backup').onclick = () => { S.closeSheet(); document.getElementById('btn-backup-now').click(); };
    document.getElementById('wm-exp-zip').onclick = () => {
      S.closeSheet();
      if (hasBridge) window.RenPocketBridge.exportProjectZip(S.activeId);
      else S.toast('Доступно в Android APK версии');
    };
    document.getElementById('wm-imp-zip').onclick = () => {
      S.closeSheet();
      if (hasBridge) window.RenPocketBridge.importProjectZip();
      else S.toast('Доступно в Android APK версии');
    };
    document.getElementById('wm-del').onclick = () => {
      S.openSheet('Удалить проект?', '<p>Проект <strong>' + E.escapeHtml(S.proj.meta.title) + '</strong> будет удалён безвозвратно.</p>', [
        { label: 'Отмена', onClick: S.closeSheet },
        { label: 'Удалить', cls: 'btn-danger', onClick: () => {
          if (hasBridge) window.RenPocketBridge.deleteProject(S.activeId);
          else { delete window._rpWebMap[S.activeId]; saveWebAll(); }
          S.closeSheet(); S.activeId = null; S.proj = null;
          document.getElementById('view-workspace').classList.remove('active');
          document.getElementById('view-projects').classList.add('active');
          loadProjectsList(); S.toast('Удалено');
        }}
      ]);
    };
  };

  // --- Tabs & Passport ---
  const FULL_TABS = new Set(['res-sub', 'layout-editor', 'map-canvas', 'scene-editor']);
  S.showTab = function (tabId) {
    document.querySelectorAll('.ws-tab').forEach((t) => t.classList.remove('active'));
    const target = document.getElementById('tab-' + tabId);
    if (target) target.classList.add('active');
    document.getElementById('proj-passport').classList.toggle('hidden', FULL_TABS.has(tabId));
    document.querySelectorAll('.bottom-nav .nav-btn').forEach((b) => {
      const match = (b.dataset.tab === tabId) ||
        (b.dataset.tab === 'resources' && (tabId === 'res-sub' || tabId === 'layout-editor')) ||
        (b.dataset.tab === 'map-home' && (tabId === 'map-canvas' || tabId === 'scene-editor'));
      b.classList.toggle('active', match);
    });
    if (tabId === 'resources') renderResDashboard();
    if (tabId === 'map-home' && window.RPEditor) window.RPEditor.renderMapHome();
    if (tabId === 'map-canvas' && window.RPEditor) window.RPEditor.renderMapCanvas();
    if (tabId === 'scene-editor' && window.RPEditor) window.RPEditor.refreshSceneEditor();
    if (tabId === 'publish' && window.RPEditor) window.RPEditor.renderPublishHome();
    if (tabId === 'settings') loadSettingsTab();
  };
  document.querySelectorAll('.bottom-nav .nav-btn').forEach((b) => {
    b.onclick = () => S.showTab(b.dataset.tab);
  });

  function renderPassport() {
    if (!S.proj) return;
    document.getElementById('pp-title').textContent = S.proj.meta.title;
    const cov = S.proj.meta.cover || 'demo_bg_rooftop.png';
    document.getElementById('pp-cover').src = S.resUrl(cov);
    const langs = { ru: 'Русский', en: 'English', ja: '日本語' };
    document.getElementById('pp-lang').textContent = langs[S.proj.meta.language] || S.proj.meta.language;
    document.getElementById('pp-res').textContent = (S.proj.meta.width || 1920) + ' × ' + (S.proj.meta.height || 1080);
  }

  // --- Resource Dashboard & Full Tree Drawer ---
  function renderResDashboard() {
    if (!S.proj) return;
    const r = S.proj.resources;
    const imgCount = (r.images.Background.length + r.images.CG.length + r.images.UI.length);
    const audCount = (r.audio.BGM.length + r.audio.SFX.length + (r.audio.Voice ? r.audio.Voice.length : 0));
    const tiles = [
      ['images', 'Изображения', imgCount],
      ['audio', 'Звуки', audCount],
      ['videos', 'Видео', (r.videos || []).length],
      ['characters', 'Персонажи', (S.proj.characters || []).length],
      ['transforms', 'Трансформации', (r.transforms || []).length],
      ['layouts', 'Макеты', (r.layouts || []).length]
    ];
    const grid = document.getElementById('res-counters');
    grid.innerHTML = '';
    tiles.forEach(([id, lbl, num]) => {
      const btn = document.createElement('button');
      btn.className = 'res-tile';
      btn.innerHTML = '<span>' + lbl + '</span><strong>' + num + '</strong>';
      btn.onclick = () => S.openResView(id);
      grid.appendChild(btn);
    });
  }

  S.openResTreeDrawer = function () {
    const groups = [
      { title: 'Ресурсы', items: [['images', 'Изображения'], ['audio', 'Звуки'], ['videos', 'Видео'], ['characters', 'Персонажи'], ['transforms', 'Трансформации']] },
      { title: 'Анимированные ресурсы', items: [['animations', 'Анимации'], ['audioEffects', 'Аудиоэффекты'], ['particles', 'Частицы'], ['spriteSheets', 'Спрайт-листы']] },
      { title: 'Интерфейс', items: [['colors', 'Цвета'], ['fonts', 'Шрифты'], ['textStyles', 'Стили текста'], ['layouts', 'Макеты']] },
      { title: 'Система', items: [['variables', 'Переменные'], ['controls', 'Управление']] }
    ];
    let html = '';
    groups.forEach((g) => {
      html += '<div class="tree-group-lbl">' + g.title + '</div>';
      g.items.forEach(([id, label]) => {
        html += '<button class="act-btn" data-rv="' + id + '">' + label + '</button>';
      });
    });
    S.openSheet('Ресурсы', html, []);
    elSheetBody.querySelectorAll('[data-rv]').forEach((b) => {
      b.onclick = () => { S.closeSheet(); S.openResView(b.dataset.rv); };
    });
  };
  document.getElementById('btn-open-res-tree').onclick = S.openResTreeDrawer;
  document.getElementById('btn-res-sub-menu').onclick = S.openResTreeDrawer;
  document.getElementById('btn-res-sub-back').onclick = () => S.showTab('resources');
  document.getElementById('btn-quick-chars').onclick = () => S.openResView('characters');
  document.getElementById('btn-quick-sprites').onclick = () => S.openResView('characters');
  document.getElementById('btn-quick-layouts').onclick = () => S.openResView('layouts');
  document.getElementById('btn-quick-vars').onclick = () => S.openResView('variables');

  S.pickUpload = function (accept, category, cb) {
    if (hasBridge) {
      window._rpPendingUploadCb = cb;
      window.RenPocketBridge.pickMedia(S.activeId, category);
    } else {
      const inp = document.getElementById('web-file-picker');
      inp.accept = accept || '*/*';
      inp.onchange = () => {
        Array.from(inp.files || []).forEach((file) => {
          const reader = new FileReader();
          reader.onload = () => {
            const safe = file.name.replace(/\s+/g, '_');
            S.mediaUrls[safe] = reader.result;
            if (cb) cb(safe, file);
          };
          reader.readAsDataURL(file);
        });
        inp.value = '';
      };
      inp.click();
    }
  };

  // --- Resource Sub-Views ---
  const RES_TITLES = {
    images: 'Изображения', audio: 'Звуки', videos: 'Видео', characters: 'Персонажи',
    transforms: 'Трансформации', animations: 'Анимации', audioEffects: 'Аудиоэффекты',
    particles: 'Частицы', spriteSheets: 'Спрайт-листы', colors: 'Цвета', fonts: 'Шрифты',
    textStyles: 'Стили текста', layouts: 'Макеты', variables: 'Переменные', controls: 'Управление'
  };

  S.openResView = function (viewId) {
    S.currentResView = viewId;
    document.getElementById('res-sub-title').textContent = RES_TITLES[viewId] || viewId;
    S.showTab('res-sub');
    const body = document.getElementById('res-sub-body');
    body.innerHTML = '';

    if (viewId === 'images') renderImagesView(body);
    else if (viewId === 'audio') renderAudioView(body);
    else if (viewId === 'videos') renderVideosView(body);
    else if (viewId === 'characters') renderCharactersView(body);
    else if (viewId === 'transforms') renderTransformsView(body);
    else if (viewId === 'animations') renderAnimationsView(body);
    else if (viewId === 'audioEffects') renderAudioEffectsView(body);
    else if (viewId === 'particles') renderParticlesView(body);
    else if (viewId === 'spriteSheets') renderSpriteSheetsView(body);
    else if (viewId === 'colors') renderColorsView(body);
    else if (viewId === 'fonts') renderFontsView(body);
    else if (viewId === 'textStyles') renderTextStylesView(body);
    else if (viewId === 'layouts') renderLayoutsView(body);
    else if (viewId === 'variables') renderVariablesView(body);
    else if (viewId === 'controls') renderControlsView(body);
  };

  function renderImagesView(body) {
    ['Background', 'CG', 'UI'].forEach((folder) => {
      const list = S.proj.resources.images[folder] || [];
      const block = document.createElement('div'); block.className = 'folder-block';
      block.innerHTML = '<div class="folder-head"><button class="folder-toggle">▾ 📁 ' + folder + ' (' + list.length + ')</button><button class="btn-solid btn-sm" data-up="' + folder + '">↑ Загрузить</button></div>' +
        '<div class="media-grid">' + list.map((it) => {
          const isUI = folder === 'UI';
          return '<div class="media-card" data-file="' + E.escapeHtml(it.file) + '" data-folder="' + folder + '" data-id="' + it.id + '">' +
            '<div class="media-thumb ' + (isUI ? 'checker contain' : '') + '"><img src="' + S.resUrl(it.file) + '" alt="' + E.escapeHtml(it.name) + '"></div>' +
            '<div class="media-cap">' + E.escapeHtml(it.name) + '</div></div>';
        }).join('') + '</div>';
      block.querySelector('[data-up]').onclick = () => {
        S.pickUpload('image/*', 'image:' + folder, (fname) => {
          S.proj.resources.images[folder].push({ id: S.uid('img'), name: fname.replace(/\.\w+$/, ''), file: fname });
          S.persistProject(true); renderImagesView((body.innerHTML = '', body)); S.toast('Загружено: ' + fname);
        });
      };
      block.querySelectorAll('.media-card').forEach((mc) => {
        mc.onclick = () => {
          const file = mc.dataset.file;
          const used = E.findUsage(S.proj, 'image', file);
          const uHtml = used.length ? used.map((u) => '<div class="muted">• ' + E.escapeHtml(u.sceneTitle) + ' (' + u.count + ')</div>').join('') : '<span class="muted">Пока не используется</span>';
          S.openSheet(file, '<div class="media-thumb checker contain" style="height:150px;border-radius:8px"><img src="' + S.resUrl(file) + '"></div>' +
            '<span class="lbl">Где используется</span>' + uHtml, [
            { label: 'Обложка', onClick: () => { S.proj.meta.cover = file; S.persistProject(true); S.closeSheet(); S.toast('Обложка обновлена'); } },
            { label: 'Удалить', cls: 'btn-danger', onClick: () => {
              S.proj.resources.images[folder] = list.filter((x) => x.id !== mc.dataset.id);
              S.persistProject(true); S.closeSheet(); S.openResView('images');
            }}
          ]);
        };
      });
      body.appendChild(block);
    });
  }

  function drawFakeWave(canvas, seedStr) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width = 300, h = canvas.height = 54;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#9A9A9A';
    let seed = 0; for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) | 0;
    for (let x = 6; x < w - 6; x += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const amp = 4 + (seed % 20);
      ctx.fillRect(x, h / 2 - amp, 2, amp * 2);
    }
  }

  function renderAudioView(body) {
    ['BGM', 'SFX', 'Voice'].forEach((folder) => {
      const list = S.proj.resources.audio[folder] || [];
      const block = document.createElement('div'); block.className = 'folder-block';
      block.innerHTML = '<div class="folder-head"><button class="folder-toggle">▾ 📁 ' + folder + ' (' + list.length + ')</button><button class="btn-solid btn-sm" data-up="' + folder + '">↑ Загрузить</button></div>';
      if (!list.length) {
        const dz = document.createElement('div'); dz.className = 'upload-zone';
        dz.innerHTML = '<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><span>Загрузить ' + folder + ' (MP3 / OGG / WAV)</span>';
        dz.onclick = () => block.querySelector('[data-up]').click();
        block.appendChild(dz);
      } else {
        const grid = document.createElement('div'); grid.className = 'media-grid';
        list.forEach((it) => {
          const card = document.createElement('div'); card.className = 'media-card';
          card.innerHTML = '<canvas class="wave-canvas"></canvas><div class="media-cap">' + E.escapeHtml(it.name) + '</div>';
          drawFakeWave(card.querySelector('canvas'), it.name);
          card.onclick = () => {
            const a = new Audio(S.resUrl(it.file)); a.play().catch(() => {});
            S.toast('▶ ' + it.name);
          };
          grid.appendChild(card);
        });
        block.appendChild(grid);
      }
      block.querySelector('[data-up]').onclick = () => {
        S.pickUpload('audio/*', 'audio:' + folder, (fname) => {
          S.proj.resources.audio[folder].push({ id: S.uid('aud'), name: fname.replace(/\.\w+$/, ''), file: fname, duration: 0 });
          S.persistProject(true); S.openResView('audio'); S.toast('Аудио добавлено');
        });
      };
      body.appendChild(block);
    });
  }

  function renderVideosView(body) {
    const list = S.proj.resources.videos || [];
    body.innerHTML = '<div class="folder-head"><strong>Видеофайлы (' + list.length + ')</strong><button id="up-vid" class="btn-solid btn-sm">↑ Загрузить</button></div>' +
      (list.length ? list.map((v) => '<div class="var-card"><strong>' + E.escapeHtml(v.name) + '</strong><span class="muted-xs">' + E.escapeHtml(v.file) + '</span></div>').join('') :
        '<div class="upload-zone" id="dz-vid"><span>Загрузить MP4 / WebM (для катсцен и фонов)</span></div>');
    const trigger = () => S.pickUpload('video/*', 'video', (fname) => {
      S.proj.resources.videos.push({ id: S.uid('vid'), name: fname, file: fname });
      S.persistProject(true); S.openResView('videos');
    });
    document.getElementById('up-vid').onclick = trigger;
    const dz = document.getElementById('dz-vid'); if (dz) dz.onclick = trigger;
  }

  function renderCharactersView(body) {
    const head = document.createElement('div'); head.className = 'folder-head';
    head.innerHTML = '<span>▾ 📁 Default</span><button class="btn-solid btn-sm" id="add-char">+ Добавить</button>';
    body.appendChild(head);
    head.querySelector('#add-char').onclick = () => {
      S.openSheet('Новый персонаж', '<div class="form-stack"><label>Имя<input id="nc-name" type="text" placeholder="Алиса"></label><label>Цвет имени<input id="nc-col" type="text" value="#EAEAEA"></label></div>', [
        { label: 'Отмена', onClick: S.closeSheet },
        { label: 'Добавить', cls: 'btn-solid btn-sm', onClick: () => {
          const name = document.getElementById('nc-name').value.trim() || 'Герой';
          S.proj.characters.push({ id: S.uid('char'), name, color: document.getElementById('nc-col').value || '#EAEAEA', avatar: '', tags: [], sprites: [] });
          S.persistProject(true); S.closeSheet(); S.openResView('characters');
        }}
      ]);
    };

    (S.proj.characters || []).forEach((ch) => {
      const card = document.createElement('div'); card.className = 'char-card';
      card.innerHTML = '<div class="char-av">' + (ch.avatar ? '<img src="' + S.resUrl(ch.avatar) + '">' : 'Без<br>аватара') + '</div>' +
        '<div><strong>' + E.escapeHtml(ch.name) + '</strong><div class="muted-xs">Спрайтов: ' + (ch.sprites || []).length + '</div></div>';
      card.onclick = () => openCharacterSheet(ch);
      body.appendChild(card);
    });
  }

  function openCharacterSheet(ch) {
    const used = E.findUsage(S.proj, 'character', ch.id);
    const usedHtml = used.length ? used.map((u) => '<div class="row-gap" style="justify-content:space-between"><span>' + E.escapeHtml(u.sceneTitle) + '</span><span class="muted">' + u.count + ' строк</span></div>').join('') : '<span class="muted">Не используется</span>';
    const tagsHtml = (ch.tags || []).map((t) => '<span class="badge">' + E.escapeHtml(t) + '</span>').join('');
    S.openSheet(ch.name,
      '<div class="btn-row"><button class="btn-outline flex-1" id="ch-spr-btn">Спрайты</button><button class="btn-danger flex-1" id="ch-del-btn">Удалить</button></div>' +
      '<div class="form-stack"><label>Имя<input id="ch-rename" type="text" value="' + E.escapeHtml(ch.name) + '"></label></div>' +
      '<div class="lbl">Теги</div><div class="badge-row">' + tagsHtml + '<button class="btn-ghost-xs" id="ch-add-tag">Добавить тег</button></div>' +
      '<div class="lbl">Где используется — ' + used.length + '</div>' + usedHtml,
      [{ label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        ch.name = document.getElementById('ch-rename').value.trim() || ch.name;
        S.persistProject(true); S.closeSheet(); S.openResView('characters');
      }}]);
    document.getElementById('ch-add-tag').onclick = () => {
      ch.tags = ch.tags || []; ch.tags.push('Герой'); S.persistProject(true); openCharacterSheet(ch);
    };
    document.getElementById('ch-del-btn').onclick = () => {
      S.proj.characters = S.proj.characters.filter((x) => x.id !== ch.id);
      S.persistProject(true); S.closeSheet(); S.openResView('characters');
    };
    document.getElementById('ch-spr-btn').onclick = () => { S.closeSheet(); openCharSpritesView(ch); };
  }

  function openCharSpritesView(ch) {
    document.getElementById('res-sub-title').textContent = ch.name;
    const body = document.getElementById('res-sub-body');
    body.innerHTML = '<div class="folder-head"><span>▾ 📁 Спрайты по умолчанию</span><button class="btn-solid btn-sm" id="up-spr">↑ Загрузить</button></div>' +
      '<div class="media-grid">' + (ch.sprites || []).map((sp) =>
        '<div class="media-card"><div class="media-thumb checker contain"><img src="' + S.resUrl(sp.file) + '"></div><div class="media-cap">' + E.escapeHtml(sp.name) + '</div></div>'
      ).join('') + '</div>';
    document.getElementById('up-spr').onclick = () => {
      S.pickUpload('image/png,image/webp', 'sprite', (fname) => {
        ch.sprites.push({ id: S.uid('spr'), name: fname.replace(/\.\w+$/, ''), folder: 'По умолчанию', file: fname });
        if (!ch.avatar) ch.avatar = fname;
        S.persistProject(true); openCharSpritesView(ch); S.toast('Спрайт добавлен');
      });
    };
  }

  function renderTransformsView(body) {
    const list = S.proj.resources.transforms || [];
    const rw = S.proj.meta.width || 1920, rh = S.proj.meta.height || 1080;
    body.innerHTML = '<div class="folder-head"><span>▾ 📁 Default</span><button class="btn-solid btn-sm" id="add-tr">+ Добавить</button></div>' +
      '<div class="media-grid">' + list.map((tr) =>
        '<div class="media-card" data-tid="' + tr.id + '"><div class="tr-preview"><div class="tr-dot" style="left:' + (tr.x / rw * 100) + '%;top:' + (tr.y / rh * 100) + '%"></div></div><div class="media-cap">' + E.escapeHtml(tr.name) + (tr.isAvatar ? ' · Avatar' : '') + '</div></div>'
      ).join('') + '</div>';
    document.getElementById('add-tr').onclick = () => {
      list.push({ id: S.uid('tr'), name: 'Позиция ' + (list.length + 1), folder: 'Default', x: 960, y: 1080, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 1, rotation: 0, pivotX: 960, pivotY: 1080, isAvatar: false });
      S.persistProject(true); S.openResView('transforms');
    };
    body.querySelectorAll('[data-tid]').forEach((card) => {
      card.onclick = () => {
        const tr = list.find((x) => x.id === card.dataset.tid);
        S.openSheet(tr.name,
          '<div class="two-col">' +
          '<label>Позиция X<input id="tr-x" type="number" value="' + tr.x + '"></label>' +
          '<label>Позиция Y<input id="tr-y" type="number" value="' + tr.y + '"></label>' +
          '<label>Масштаб X<input id="tr-sx" type="number" step="0.05" value="' + tr.scaleX + '"></label>' +
          '<label>Масштаб Y<input id="tr-sy" type="number" step="0.05" value="' + tr.scaleY + '"></label>' +
          '<label>Поворот °<input id="tr-rot" type="number" value="' + tr.rotation + '"></label>' +
          '<label>Якорь X (0..1)<input id="tr-ax" type="number" step="0.1" value="' + tr.anchorX + '"></label>' +
          '</div>', [
          { label: 'Отмена', onClick: S.closeSheet },
          { label: 'Применить', cls: 'btn-solid btn-sm', onClick: () => {
            tr.x = +document.getElementById('tr-x').value; tr.y = +document.getElementById('tr-y').value;
            tr.scaleX = +document.getElementById('tr-sx').value; tr.scaleY = +document.getElementById('tr-sy').value;
            tr.rotation = +document.getElementById('tr-rot').value; tr.anchorX = +document.getElementById('tr-ax').value;
            S.persistProject(true); S.closeSheet(); S.openResView('transforms');
          }}
        ]);
      };
    });
  }

  function renderAnimationsView(body) {
    const all = S.proj.resources.animations || [];
    ['Transitions', 'Updates'].forEach((folder) => {
      const list = all.filter((a) => a.folder === folder);
      const b = document.createElement('div'); b.className = 'folder-block';
      b.innerHTML = '<div class="folder-head"><span>▾ 📁 ' + folder + '</span></div>' +
        '<div class="media-grid">' + list.map((an) => {
          const bg = an.cssPreset === 'slideMask' ? 'linear-gradient(90deg,#EAEAEA 25%,#111 60%)' : (an.cssPreset === 'fadeThrough' ? '#080808' : (folder === 'Updates' ? '#EFEFEF' : '#555'));
          return '<div class="media-card"><div class="media-thumb" style="background:' + bg + '"></div><div class="media-cap">' + E.escapeHtml(an.name) + '<br><span class="muted-xs">' + (an.type === 'transition' ? 'Переход' : 'Изменение') + '</span></div></div>';
        }).join('') + '</div>';
      body.appendChild(b);
    });
  }

  function renderAudioEffectsView(body) {
    const list = S.proj.resources.audioEffects || [];
    list.forEach((ae) => {
      const card = document.createElement('div'); card.className = 'var-card';
      const svg = ae.type === 'transition'
        ? '<svg viewBox="0 0 260 52" style="width:100%;height:48px"><path d="M0 10 L260 44 L260 50 L0 50 Z" fill="#444" opacity="0.7"/><line x1="0" y1="10" x2="260" y2="44" stroke="#EAEAEA" stroke-width="2"/><line x1="0" y1="44" x2="260" y2="10" stroke="#9A9A9A" stroke-width="2"/></svg>'
        : '<svg viewBox="0 0 260 40" style="width:100%;height:38px"><line x1="0" y1="' + (ae.fromVol === 0 ? 34 : 8) + '" x2="260" y2="' + (ae.toVol === 0 ? 34 : 8) + '" stroke="#EAEAEA" stroke-width="2.5"/><text x="4" y="16" fill="#9A9A9A" font-size="10">0ms — ' + ae.duration + 'ms</text></svg>';
      card.innerHTML = '<strong>' + E.escapeHtml(ae.name) + '</strong><span class="muted-xs">Тип: ' + (ae.type === 'transition' ? 'Переход' : 'Изменение') + '</span><div class="curve-box">' + svg + '</div>';
      body.appendChild(card);
    });
  }

  function renderParticlesView(body) {
    (S.proj.resources.particles || []).forEach((pt) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(pt.name) + '</strong><span class="badge">' + pt.kind + '</span></div>' +
        '<span class="muted-xs">Плотность: ' + pt.density + ' · Скорость: ' + pt.speed + ' · Размер: ' + pt.size + '</span>';
      body.appendChild(card);
    });
  }

  function renderSpriteSheetsView(body) {
    body.innerHTML = '<div class="upload-zone" id="up-ss"><span>+ Добавить спрайт-лист (PNG-атлас по сетке)</span></div>';
    (S.proj.resources.spriteSheets || []).forEach((ss) => {
      body.innerHTML += '<div class="var-card"><strong>' + E.escapeHtml(ss.name) + '</strong><span class="muted-xs">' + ss.rows + '×' + ss.cols + ' · ' + ss.fps + ' FPS</span></div>';
    });
    document.getElementById('up-ss').onclick = () => {
      S.pickUpload('image/png', 'spritesheet', (fname) => {
        S.proj.resources.spriteSheets.push({ id: S.uid('ss'), name: fname, file: fname, rows: 1, cols: 4, fps: 8, loop: true });
        S.persistProject(true); S.openResView('spriteSheets');
      });
    };
  }

  function renderColorsView(body) {
    const c = S.proj.resources.colors;
    const rows = Object.keys(c).map((k) => '<div class="var-card"><div class="var-top"><strong>' + k + '</strong><input type="text" value="' + E.escapeHtml(c[k]) + '" data-ck="' + k + '" style="width:140px"></div></div>').join('');
    body.innerHTML = rows + '<button class="btn-solid" id="save-cols">Применить цвета</button>';
    document.getElementById('save-cols').onclick = () => {
      body.querySelectorAll('[data-ck]').forEach((inp) => { c[inp.dataset.ck] = inp.value; });
      S.persistProject(true); S.toast('Палитра обновлена');
    };
  }

  function renderFontsView(body) {
    const list = S.proj.resources.fonts || [];
    body.innerHTML = '<button class="btn-solid btn-sm" id="up-font">↑ Загрузить шрифт (.ttf / .otf / .woff2)</button>' +
      list.map((f) => '<div class="var-card"><strong>' + E.escapeHtml(f.name) + '</strong><div style="font-family:' + E.escapeHtml(f.family) + ';font-size:15px">Пример диалога в новелле…</div></div>').join('');
    document.getElementById('up-font').onclick = () => S.pickUpload('.ttf,.otf,.woff2', 'font', (fname) => {
      list.push({ id: S.uid('fnt'), name: fname, family: fname.replace(/\.\w+$/, ''), file: fname });
      S.persistProject(true); S.openResView('fonts');
    });
  }

  function renderTextStylesView(body) {
    (S.proj.resources.textStyles || []).forEach((ts) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(ts.name) + '</strong><span class="badge">' + ts.fontSize + 'px</span></div>' +
        '<div style="color:' + ts.color + ';font-size:14px">Быстрый пример стиля текста</div>';
      body.appendChild(card);
    });
  }

  function renderLayoutsView(body) {
    const list = S.proj.resources.layouts || [];
    const typeLbl = { adv: 'Диалог ADV', nvl: 'Диалог NVL', choice: 'Выбор', universal: 'Универсальный', confirm: 'Подтверждение' };
    body.innerHTML = '<div class="folder-head"><span>▾ 📁 Default</span><button class="btn-solid btn-sm" id="add-lay">+ Добавить</button></div>' +
      '<div class="media-grid">' + list.map((l) =>
        '<div class="media-card" data-lid="' + l.id + '"><div class="media-thumb" style="background:#3A3A3A;font-size:10px;color:#DDD;padding:6px;text-align:center">' + E.escapeHtml(l.name) + '</div>' +
        '<div class="media-cap">' + E.escapeHtml(l.name) + '<br><span class="muted-xs">' + (typeLbl[l.type] || l.type) + (l.isFragment ? ' · фрагм.' : '') + '</span></div></div>'
      ).join('') + '</div>';
    document.getElementById('add-lay').onclick = () => {
      list.push({ id: S.uid('lay'), name: 'Свой макет', folder: 'Default', type: 'universal', isFragment: false, tags: [], elements: [] });
      S.persistProject(true); S.openResView('layouts');
    };
    body.querySelectorAll('[data-lid]').forEach((card) => {
      card.onclick = () => {
        const l = list.find((x) => x.id === card.dataset.lid);
        const used = E.findUsage(S.proj, 'layout', l.id);
        S.openSheet(l.name,
          '<div class="btn-row"><button class="btn-outline flex-1" id="ly-open">Открыть</button><button class="btn-outline flex-1" id="ly-dup">Дублировать</button><button class="btn-danger" id="ly-del">✕</button></div>' +
          '<div class="muted">Тип макета: <strong>' + (typeLbl[l.type] || l.type) + '</strong></div>' +
          '<div class="muted">Фрагмент: <strong>' + (l.isFragment ? 'Да' : 'Нет') + '</strong></div>' +
          '<div class="muted">Где используется: ' + used.length + ' сцен</div>', []);
        document.getElementById('ly-open').onclick = () => { S.closeSheet(); if (window.RPEditor) window.RPEditor.openLayoutEditor(l); };
        document.getElementById('ly-dup').onclick = () => {
          const copy = JSON.parse(JSON.stringify(l)); copy.id = S.uid('lay'); copy.name = l.name + ' (копия)';
          list.push(copy); S.persistProject(true); S.closeSheet(); S.openResView('layouts');
        };
        document.getElementById('ly-del').onclick = () => {
          S.proj.resources.layouts = list.filter((x) => x.id !== l.id);
          S.persistProject(true); S.closeSheet(); S.openResView('layouts');
        };
      };
    });
  }

  function renderVariablesView(body) {
    const scopeLbl = { run: 'Прохождение', device: 'Устройство', account: 'Учётная запись' };
    const typeLbl = { text: 'Текст', number: 'Число', bool: 'Логическое' };
    const head = document.createElement('div'); head.className = 'folder-head';
    head.innerHTML = '<span>▾ 📁 Default</span><button class="btn-solid btn-sm" id="add-var-btn">+ Добавить</button>';
    body.appendChild(head);
    head.querySelector('#add-var-btn').onclick = () => {
      S.openSheet('Добавить',
        '<button class="act-btn" id="av-normal">Переменная</button>' +
        '<button class="act-btn" id="av-comp">Вычисляемая</button>', []);
      document.getElementById('av-normal').onclick = () => openVarForm(false);
      document.getElementById('av-comp').onclick = () => openVarForm(true);
    };
    (S.proj.variables || []).forEach((v) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(v.name) + '</strong><span class="muted-xs">' + (v.computed ? ('ƒ ' + E.escapeHtml(v.formula)) : E.escapeHtml(String(v.defaultValue))) + '</span></div>' +
        '<div class="badge-row"><span class="badge">' + (scopeLbl[v.scope] || v.scope) + '</span><span class="badge">' + (typeLbl[v.type] || v.type) + '</span>' + (v.isEnum ? '<span class="badge">Перечисление</span>' : '') + '</div>';
      card.onclick = () => openVarForm(Boolean(v.computed), v);
      body.appendChild(card);
    });
  }

  function openVarForm(computed, existing) {
    const v = existing || { id: S.uid('var'), name: '', description: '', tags: [], scope: 'run', type: 'text', isEnum: false, enumValues: [], defaultValue: '', computed, formula: '' };
    S.openSheet(existing ? 'Изменить переменную' : (computed ? 'Вычисляемая переменная' : 'Добавить переменную'),
      '<div class="form-stack">' +
      '<label>Имя *<input id="vf-name" type="text" value="' + E.escapeHtml(v.name) + '"></label>' +
      '<label>Описание<textarea id="vf-desc">' + E.escapeHtml(v.description || '') + '</textarea></label>' +
      '<label>Область * <span class="muted-xs">(Прохождение / Устройство / Учётная запись)</span>' +
      '<select id="vf-scope"><option value="run" ' + (v.scope === 'run' ? 'selected' : '') + '>Прохождение (сбрасывается при новой игре)</option>' +
      '<option value="device" ' + (v.scope === 'device' ? 'selected' : '') + '>Устройство (настройки)</option>' +
      '<option value="account" ' + (v.scope === 'account' ? 'selected' : '') + '>Учётная запись (концовки / прогресс)</option></select></label>' +
      '<label>Тип *<select id="vf-type"><option value="text" ' + (v.type === 'text' ? 'selected' : '') + '>Текст</option>' +
      '<option value="number" ' + (v.type === 'number' ? 'selected' : '') + '>Число</option>' +
      '<option value="bool" ' + (v.type === 'bool' ? 'selected' : '') + '>Логическое</option></select></label>' +
      (computed ? '<label>Формула (напр. trust_rin >= 2)<input id="vf-formula" type="text" value="' + E.escapeHtml(v.formula || '') + '"></label>'
        : '<label class="toggle-line"><span>Перечисление</span><input id="vf-enum" type="checkbox" ' + (v.isEnum ? 'checked' : '') + '></label>' +
          '<label>Значения (через запятую для перечисления)<input id="vf-evals" type="text" value="' + E.escapeHtml((v.enumValues || []).join(', ')) + '"></label>' +
          '<label>По умолчанию<input id="vf-def" type="text" value="' + E.escapeHtml(String(v.defaultValue)) + '"></label>') +
      '</div>', [
      ...(existing ? [{ label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.variables = S.proj.variables.filter((x) => x.id !== existing.id); S.persistProject(true); S.closeSheet(); S.openResView('variables'); } }] : []),
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        v.name = document.getElementById('vf-name').value.trim() || 'var_' + Date.now();
        v.description = document.getElementById('vf-desc').value;
        v.scope = document.getElementById('vf-scope').value;
        v.type = document.getElementById('vf-type').value;
        if (computed) v.formula = document.getElementById('vf-formula').value;
        else {
          v.isEnum = document.getElementById('vf-enum').checked;
          v.enumValues = document.getElementById('vf-evals').value.split(',').map((s) => s.trim()).filter(Boolean);
          const raw = document.getElementById('vf-def').value;
          v.defaultValue = v.type === 'number' ? (Number(raw) || 0) : (v.type === 'bool' ? (raw === 'true' || raw === 'Да' || raw === '1') : raw);
        }
        if (!existing) S.proj.variables.push(v);
        S.persistProject(true); S.closeSheet(); S.openResView('variables');
      }}
    ]);
  }

  function renderControlsView(body) {
    const st = S.proj.settings;
    body.innerHTML = '<div class="sheet-card form-stack">' +
      '<label class="toggle-line"><span>Разрешать пропуск непрочитанного</span><input id="ctl-skip" type="checkbox" ' + (st.allowSkipUnread ? 'checked' : '') + '></label>' +
      '<label>Задержка авто-режима (мс)<input id="ctl-auto" type="number" value="' + (st.autoDelay || 2200) + '"></label>' +
      '<label>Клавиша «Далее» (ПК)<input id="ctl-kadv" type="text" value="' + E.escapeHtml((st.keys && st.keys.advance) || 'Space') + '"></label>' +
      '<button id="ctl-save" class="btn-solid btn-sm">Применить</button></div>';
    document.getElementById('ctl-save').onclick = () => {
      st.allowSkipUnread = document.getElementById('ctl-skip').checked;
      st.autoDelay = +document.getElementById('ctl-auto').value || 2200;
      st.keys = st.keys || {}; st.keys.advance = document.getElementById('ctl-kadv').value || 'Space';
      S.persistProject(true); S.toast('Управление сохранено');
    };
  }

  // --- Settings Tab ---
  function loadSettingsTab() {
    if (!S.proj) return;
    document.getElementById('set-title').value = S.proj.meta.title || '';
    document.getElementById('set-lang').value = S.proj.meta.language || 'ru';
    document.getElementById('set-res').value = S.proj.meta.resolution || '1920x1080';
    document.getElementById('set-autodim').checked = Boolean(S.proj.meta.autoDimSpeakers);
    document.getElementById('set-autobounce').checked = Boolean(S.proj.meta.autoSpeakBounce);
    document.getElementById('set-gallery').checked = Boolean(S.proj.meta.endingGalleryEnabled);
    const curTheme = (S.proj.settings && S.proj.settings.theme) || 'graphite';
    document.querySelectorAll('#set-theme-seg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.themePick === curTheme);
      b.onclick = () => {
        document.querySelectorAll('#set-theme-seg button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        S.proj.settings.theme = b.dataset.themePick;
        S.applyTheme(b.dataset.themePick);
      };
    });
    const hudBox = document.getElementById('set-hud-vars'); hudBox.innerHTML = '';
    const sel = new Set(S.proj.meta.showHudVars || []);
    (S.proj.variables || []).forEach((v) => {
      const btn = document.createElement('button');
      btn.className = 'chip-toggle' + (sel.has(v.id) ? ' active' : '');
      btn.textContent = v.name;
      btn.onclick = () => {
        if (sel.has(v.id)) sel.delete(v.id); else sel.add(v.id);
        btn.classList.toggle('active', sel.has(v.id));
        S.proj.meta.showHudVars = Array.from(sel);
      };
      hudBox.appendChild(btn);
    });
  }
  document.getElementById('btn-save-settings').onclick = () => {
    if (!S.proj) return;
    S.proj.meta.title = document.getElementById('set-title').value.trim() || S.proj.meta.title;
    S.proj.meta.language = document.getElementById('set-lang').value;
    const res = document.getElementById('set-res').value;
    const [w, h] = res.split('x').map(Number);
    S.proj.meta.resolution = res; S.proj.meta.width = w; S.proj.meta.height = h;
    S.proj.meta.orientation = h > w ? 'portrait' : 'landscape';
    S.proj.meta.autoDimSpeakers = document.getElementById('set-autodim').checked;
    S.proj.meta.autoSpeakBounce = document.getElementById('set-autobounce').checked;
    S.proj.meta.endingGalleryEnabled = document.getElementById('set-gallery').checked;
    S.persistProject(true); S.toast('Настройки сохранены');
  };

  // --- Fullscreen Play & Live Debug ---
  S.openPlayerOverlay = function (startSceneId, startSectionId, startLineIdx) {
    if (!S.proj) return;
    S.persistProject(true);
    const ov = document.getElementById('player-overlay');
    const iframe = document.getElementById('po-iframe');
    ov.classList.remove('hidden');
    const payload = {
      project: S.proj,
      assetBase: hasBridge ? ('https://project.renpocket.local/' + S.activeId + '/') : '',
      assetMap: hasBridge ? {} : S.mediaUrls,
      mode: 'play',
      startSceneId, startSectionId, startLineIdx
    };
    const send = () => iframe.contentWindow.postMessage({ type: 'RP_BOOT', payload }, '*');
    try { send(); } catch (_) {}
    iframe.onload = send;
  };
  document.getElementById('btn-ws-play').onclick = () => S.openPlayerOverlay();
  document.getElementById('po-close').onclick = () => document.getElementById('player-overlay').classList.add('hidden');
  document.getElementById('po-debug-btn').onclick = () => document.getElementById('po-debug-panel').classList.toggle('hidden');

  window.addEventListener('message', (ev) => {
    if (!ev.data || ev.data.type !== 'RP_DEBUG') return;
    const p = ev.data.payload;
    const dbg = document.getElementById('po-debug-panel');
    if (dbg.classList.contains('hidden')) return;
    const rows = (S.proj.variables || []).map((v) => '<div class="row-gap" style="justify-content:space-between;margin-bottom:4px"><span>' + E.escapeHtml(v.name) + '</span><b>' + E.escapeHtml(p.vars[v.id]) + '</b></div>').join('');
    dbg.innerHTML = '<div class="muted-xs" style="margin-bottom:6px">Сцена: ' + E.escapeHtml(p.sceneId) + ' · строка ' + (p.lineIdx + 1) + '</div>' + rows;
  });

  // --- Native Callbacks from Kotlin ---
  window.RP_ON_MEDIA_ADDED = function (filename) {
    if (window._rpPendingUploadCb) { const cb = window._rpPendingUploadCb; window._rpPendingUploadCb = null; cb(filename); }
    else S.toast('Файл добавлен: ' + filename);
  };
  window.RP_ON_ICON_PICKED = function (path, name) { S.customIconPath = path; S.toast('Иконка: ' + name); };
  window.RP_ON_KEYSTORE_PICKED = function (path, name) { S.customKeystorePath = path; S.toast('Ключ: ' + name); };
  window.RP_ON_BACKUP_UPDATED = function () { refreshBackupStatus(); S.toast('Резервная копия обновлена'); };
  window.RP_ON_PROJECTS_CHANGED = function () { loadProjectsList(); };
  window.RP_ON_PROGRESS = function (title, pct, msg) {
    const box = document.getElementById('export-progress-box');
    box.classList.remove('hidden');
    document.getElementById('exp-prog-title').textContent = title;
    document.getElementById('exp-prog-pct').textContent = pct + '%';
    document.getElementById('exp-prog-bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    document.getElementById('exp-prog-msg').textContent = msg || '';
  };
  window.RP_ON_DONE = function (msg) { window.RP_ON_PROGRESS('Готово', 100, msg); S.toast(msg); };
  window.RP_ON_ERROR = function (msg) {
    window.RP_ON_PROGRESS('Ошибка', 0, msg);
    S.openSheet('Ошибка операции', '<div style="font-family:monospace;font-size:12px;color:#F5B5B5;white-space:pre-wrap">' + E.escapeHtml(msg) + '</div>', [{ label: 'Закрыть', onClick: S.closeSheet }]);
  };

  loadProjectsList();
})();
