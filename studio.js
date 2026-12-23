/* RenPocket Studio v2.1 — Core State, Full 15-Section Resource Manager, Rotation-Aware Player Overlay & Bridge */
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
    collapsedFolders: {},
    activeAudio: null,
    resPreviewRafs: [],
    poOrientation: 'landscape',
    poFitMode: 'wide', // 'wide' | 'port' | 'fill' | 'rot90'
    lastDebugVars: {},
    runtimes: [
      { id: 'android', name: 'Android Runtime (.apk)', desc: 'Шаблон плеера для локальной сборки APK', downloaded: false, bundled: true, sizeText: 'встроен в APK' },
      { id: 'windows', name: 'Windows Launcher (.zip)', desc: 'Портативный RenPocketPlayer.exe', downloaded: false, sizeText: 'не скачан' },
      { id: 'macos', name: 'macOS Wrapper (.zip)', desc: 'Каркас .app без подписи Apple', downloaded: false, sizeText: 'не скачан' }
    ]
  };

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
    if (window.RPEditor && window.RPEditor.resetMapPointers) window.RPEditor.resetMapPointers();
    elSheetBack.classList.remove('hidden');
  };
  S.closeSheet = function () { elSheetBack.classList.add('hidden'); };
  document.getElementById('sheet-close').onclick = S.closeSheet;
  elSheetBack.addEventListener('click', (e) => { if (e.target === elSheetBack) S.closeSheet(); });

  S.resUrl = function (file) {
    if (!file) return '';
    if (/^(data:|https?:)/.test(file)) return file;
    if (S.mediaUrls[file]) return S.mediaUrls[file];
    if (hasBridge && S.activeId) return 'https://project.renpocket.local/' + S.activeId + '/' + encodeURIComponent(file);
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

  // Global error safety net (surfaces real errors instead of silent no-ops!)
  window.addEventListener('error', (ev) => {
    const m = (ev && ev.message) || 'Неизвестная ошибка';
    if (S.toast) S.toast('⚠ ' + m);
    console.error('[RenPocket]', ev.error || m);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const m = (ev && ev.reason && (ev.reason.message || String(ev.reason))) || 'Ошибка выполнения';
    if (S.toast) S.toast('⚠ ' + m);
    console.error('[RenPocket Promise]', ev.reason);
  });

  // Android soft keyboard compact mode (keeps inputs & buttons visible!)
  (function initKbWatch() {
    const baseH = window.innerHeight;
    const check = () => {
      const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      const isFocused = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      document.body.classList.toggle('kb-open', Boolean(isFocused && (baseH - vh > 130)));
    };
    if (window.visualViewport) window.visualViewport.addEventListener('resize', check);
    window.addEventListener('focusin', () => setTimeout(check, 80));
    window.addEventListener('focusout', () => setTimeout(() => document.body.classList.remove('kb-open'), 100));
  })();

  S.stopAllResPreviews = function () {
    S.resPreviewRafs.forEach((id) => { cancelAnimationFrame(id); clearInterval(id); });
    S.resPreviewRafs = [];
    if (S.activeAudio) { try { S.activeAudio.pause(); } catch (_) {} S.activeAudio = null; }
  };

  S.setDeviceOrientation = function (mode) {
    if (hasBridge && window.RenPocketBridge.setOrientation) {
      try { window.RenPocketBridge.setOrientation(mode); } catch (_) {}
    }
  };

  // Android Back button handler
  window.RP_HANDLE_BACK = function () {
    if (!elSheetBack.classList.contains('hidden')) { S.closeSheet(); return true; }
    const po = document.getElementById('player-overlay');
    if (!po.classList.contains('hidden')) { closePlayerOverlay(); return true; }
    const active = document.querySelector('.ws-tab.active');
    if (active && active.id === 'tab-layout-editor') { S.openResView('layouts'); return true; }
    if (active && active.id === 'tab-res-sub') { S.showTab('resources'); return true; }
    if (active && active.id === 'tab-scene-editor') { S.showTab('map-canvas'); return true; }
    if (active && active.id === 'tab-map-canvas') { S.showTab('map-home'); return true; }
    return false;
  };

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

  function ensureResourcesSchema() {
    if (!S.proj) return;
    S.proj.resources = S.proj.resources || {};
    const r = S.proj.resources;
    r.images = r.images || { Background: [], CG: [], UI: [] };
    r.images.Background = r.images.Background || [];
    r.images.CG = r.images.CG || [];
    r.images.UI = r.images.UI || [];
    r.audio = r.audio || { BGM: [], SFX: [], Voice: [] };
    r.audio.BGM = r.audio.BGM || [];
    r.audio.SFX = r.audio.SFX || [];
    r.audio.Voice = r.audio.Voice || [];
    r.videos = r.videos || [];
    r.transforms = r.transforms || [];
    r.animations = r.animations || [];
    r.audioEffects = r.audioEffects || [];
    r.particles = r.particles || [];
    r.spriteSheets = r.spriteSheets || [];
    r.colors = r.colors || { bg: '#141414', panel: '#1E1E1E', border: '#3A3A3A', text: '#F0F0F0', muted: '#9A9A9A', accent: '#EAEAEA', choiceBg: 'rgba(24,24,24,0.88)', choiceBorder: '#5E5E5E' };
    r.fonts = r.fonts || [];
    r.textStyles = r.textStyles || [];
    r.layouts = r.layouts || [];
    S.proj.characters = S.proj.characters || [];
    S.proj.variables = S.proj.variables || [];
    S.proj.scenes = S.proj.scenes || [];
    S.proj.triggers = S.proj.triggers || [];
    S.proj.settings = S.proj.settings || { theme: 'graphite', textSpeed: 34, autoDelay: 2200, allowSkipUnread: true, quickButtons: ['back', 'skip', 'auto', 'save', 'option'], keys: { advance: 'Space', skip: 'Control', auto: 'a', save: 's', back: 'ArrowLeft', log: 'l' } };
    S.proj.settings.quickButtons = S.proj.settings.quickButtons || ['back', 'skip', 'auto', 'save', 'option'];
    S.proj.settings.keys = S.proj.settings.keys || { advance: 'Space', skip: 'Control', auto: 'a', save: 's', back: 'ArrowLeft', log: 'l' };
    // v2.3 auto-migration: make existing Title layout editable AND active in runtime!
    const btnActionByName = { 'start button': 'start', 'начать': 'start', 'load button': 'load', 'загрузить': 'load', 'gallery button': 'gallery', 'галерея': 'gallery', 'options button': 'options', 'настройки': 'options', 'continue': 'continue', 'продолжить': 'continue' };
    r.layouts.forEach((l) => {
      if (l.id === 'lay_title' || l.type === 'title') {
        if (l.useCustomRuntime === undefined) l.useCustomRuntime = true;
        if (l.type === 'universal' && l.id === 'lay_title') l.type = 'title';
        const walk = (els) => (els || []).forEach((el) => {
          if (el.id === 'et_bg' && !el.objectFit) el.objectFit = 'cover';
          const key = String(el.name || el.text || '').trim().toLowerCase();
          const txtKey = String(el.text || '').trim().toLowerCase();
          if ((el.type === 'text' || el.type === 'button') && (!el.action || el.action === 'none')) {
            const mapped = btnActionByName[key] || btnActionByName[txtKey];
            if (mapped) { el.type = 'button'; el.action = mapped; }
          }
          if (el.children) walk(el.children);
        });
        walk(l.elements);
      }
    });
  }

  S.persistProject = function (immediate) {
    if (!S.proj || !S.activeId) return;
    S.proj.meta.updatedAt = new Date().toISOString();
    const doSave = () => {
      if (hasBridge) window.RenPocketBridge.writeProjectJson(S.activeId, JSON.stringify(S.proj));
      else {
        window._rpWebMap = window._rpWebMap || {};
        window._rpWebMap[S.activeId] = S.proj;
        saveWebAll();
      }
      renderPassport();
      renderResDashboard();
    };
    clearTimeout(S.saveTimer);
    if (immediate) doSave();
    else S.saveTimer = setTimeout(doSave, 300);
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
      '<label>Разрешение<select id="np-res"><option value="1920x1080">1920 × 1080 (16:9)</option><option value="1280x720">1280 × 720 (16:9)</option><option value="1080x1920">1080 × 1920 (9:16)</option><option value="720x1280">720 × 1280 (9:16)</option></select></label>' +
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
      '</div><span class="muted-xs">Версия движка: RenPocket Studio 2.3.0 (UX Fix Edition)</span></div>',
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
    } else S.proj = window._rpWebMap[id];
    if (!S.proj) return;
    ensureResourcesSchema();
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
    S.stopAllResPreviews();
    S.persistProject(true);
    S.setDeviceOrientation('unspecified');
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
    document.getElementById('wm-exp-zip').onclick = () => { S.closeSheet(); if (hasBridge) window.RenPocketBridge.exportProjectZip(S.activeId); else S.toast('Доступно в Android APK версии'); };
    document.getElementById('wm-imp-zip').onclick = () => { S.closeSheet(); if (hasBridge) window.RenPocketBridge.importProjectZip(); else S.toast('Доступно в Android APK версии'); };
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
    S.stopAllResPreviews();
    document.querySelectorAll('.ws-tab').forEach((t) => t.classList.remove('active'));
    const target = document.getElementById('tab-' + tabId);
    if (target) target.classList.add('active');
    const isFull = FULL_TABS.has(tabId);
    document.getElementById('proj-passport').classList.toggle('hidden', isFull);
    document.getElementById('view-workspace').classList.toggle('in-full-tab', isFull);
    if (window.RPEditor && window.RPEditor.resetMapPointers) window.RPEditor.resetMapPointers();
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
  document.querySelectorAll('.bottom-nav .nav-btn').forEach((b) => { b.onclick = () => S.showTab(b.dataset.tab); });

  function renderPassport() {
    if (!S.proj) return;
    document.getElementById('pp-title').textContent = S.proj.meta.title;
    const cov = S.proj.meta.cover || 'demo_bg_rooftop.png';
    document.getElementById('pp-cover').src = S.resUrl(cov);
    const langs = { ru: 'Русский', en: 'English', ja: '日本語' };
    document.getElementById('pp-lang').textContent = langs[S.proj.meta.language] || S.proj.meta.language;
    document.getElementById('pp-res').textContent = (S.proj.meta.width || 1920) + ' × ' + (S.proj.meta.height || 1080);
    const ori = S.proj.meta.orientation || ((S.proj.meta.height > S.proj.meta.width) ? 'portrait' : 'landscape');
    document.getElementById('pp-ori').textContent = ori === 'portrait' ? '9:16 (верт.)' : (ori === 'auto' ? 'Авто' : '16:9 (гор.)');
  }

  // --- ALL 15 Resource Sections Dashboard ---
  function renderResDashboard() {
    if (!S.proj) return;
    ensureResourcesSchema();
    const r = S.proj.resources;
    const imgCount = Object.values(r.images).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
    const audCount = Object.values(r.audio).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
    const groups = [
      { title: 'Основные ресурсы', items: [
        ['images', 'Изображения', imgCount, 'Background · CG · UI'],
        ['audio', 'Звуки', audCount, 'BGM · SFX · Voice'],
        ['videos', 'Видео', r.videos.length, 'MP4 · WebM'],
        ['characters', 'Персонажи', S.proj.characters.length, 'Аватары · спрайты'],
        ['transforms', 'Трансформации', r.transforms.length, 'Позиции · якоря']
      ]},
      { title: 'Анимированные ресурсы', items: [
        ['animations', 'Анимации', r.animations.length, 'Переходы · правки'],
        ['audioEffects', 'Аудиоэффекты', r.audioEffects.length, 'Кривые · фильтры'],
        ['particles', 'Частицы', r.particles.length, 'Снег · дождь · пыль'],
        ['spriteSheets', 'Спрайт-листы', r.spriteSheets.length, 'PNG-атласы']
      ]},
      { title: 'Интерфейс', items: [
        ['colors', 'Цвета', Object.keys(r.colors || {}).length, 'Палитра игры'],
        ['fonts', 'Шрифты', r.fonts.length, 'TTF · OTF · WOFF2'],
        ['textStyles', 'Стили текста', r.textStyles.length, 'Размер · тень · цвет'],
        ['layouts', 'Макеты', r.layouts.length, 'ADV · NVL · Title']
      ]},
      { title: 'Система', items: [
        ['variables', 'Переменные', S.proj.variables.length, 'Числа · флаги · текст'],
        ['triggers', 'Триггеры', (S.proj.triggers || []).length, 'Глобальные события'],
        ['controls', 'Управление', (S.proj.settings.quickButtons || []).length, 'Кнопки · клавиши']
      ]}
    ];

    const wrap = document.getElementById('res-dashboard-groups');
    wrap.innerHTML = '';
    groups.forEach((g) => {
      const h = document.createElement('div'); h.className = 'res-group-title'; h.textContent = g.title;
      wrap.appendChild(h);
      const grid = document.createElement('div'); grid.className = 'res-grid';
      g.items.forEach(([id, lbl, num, hint]) => {
        const btn = document.createElement('button');
        btn.className = 'res-tile';
        btn.innerHTML = '<div class="res-tile-top"><span>' + lbl + '</span><span>›</span></div><strong>' + num + '</strong><span class="res-tile-hint">' + hint + '</span>';
        btn.onclick = () => S.openResView(id);
        grid.appendChild(btn);
      });
      wrap.appendChild(grid);
    });
  }

  S.openResTreeDrawer = function () {
    const groups = [
      { title: 'Основные ресурсы', items: [['images', 'Изображения'], ['audio', 'Звуки'], ['videos', 'Видео'], ['characters', 'Персонажи'], ['transforms', 'Трансформации']] },
      { title: 'Анимированные ресурсы', items: [['animations', 'Анимации'], ['audioEffects', 'Аудиоэффекты'], ['particles', 'Частицы'], ['spriteSheets', 'Спрайт-листы']] },
      { title: 'Интерфейс', items: [['colors', 'Цвета'], ['fonts', 'Шрифты'], ['textStyles', 'Стили текста'], ['layouts', 'Макеты']] },
      { title: 'Система', items: [['variables', 'Переменные'], ['triggers', 'Триггеры'], ['controls', 'Управление']] }
    ];
    let html = '';
    groups.forEach((g) => {
      html += '<div class="tree-group-lbl">' + g.title + '</div>';
      g.items.forEach(([id, label]) => { html += '<button class="act-btn" data-rv="' + id + '">' + label + '</button>'; });
    });
    S.openSheet('Дерево ресурсов', html, []);
    elSheetBody.querySelectorAll('[data-rv]').forEach((b) => { b.onclick = () => { S.closeSheet(); S.openResView(b.dataset.rv); }; });
  };
  document.getElementById('btn-open-res-tree').onclick = S.openResTreeDrawer;
  document.getElementById('btn-res-sub-menu').onclick = S.openResTreeDrawer;
  document.getElementById('btn-res-sub-back').onclick = () => S.showTab('resources');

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

  function checkImageTransparency(url, cb) {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 16; c.height = 16;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 16, 16);
        const corners = [ctx.getImageData(0, 0, 1, 1).data, ctx.getImageData(15, 0, 1, 1).data, ctx.getImageData(0, 15, 1, 1).data, ctx.getImageData(15, 15, 1, 1).data];
        const opaqueWhite = corners.filter((p) => p[3] > 240 && p[0] > 235 && p[1] > 235 && p[2] > 235).length;
        cb({ w: img.naturalWidth, h: img.naturalHeight, opaqueWhite: opaqueWhite >= 3 });
      } catch (_) { cb({ w: img.naturalWidth, h: img.naturalHeight, opaqueWhite: false }); }
    };
    img.onerror = () => cb(null);
    img.src = url;
  }

  // --- Resource Sub-Views (FULL CRUD!) ---
  const RES_TITLES = {
    images: 'Изображения', audio: 'Звуки', videos: 'Видео', characters: 'Персонажи',
    transforms: 'Трансформации', animations: 'Анимации', audioEffects: 'Аудиоэффекты',
    particles: 'Частицы', spriteSheets: 'Спрайт-листы', colors: 'Цвета', fonts: 'Шрифты',
    textStyles: 'Стили текста', layouts: 'Макеты', variables: 'Переменные', triggers: 'Триггеры', controls: 'Управление'
  };

  S.openResView = function (viewId) {
    S.stopAllResPreviews();
    ensureResourcesSchema();
    S.currentResView = viewId;
    document.getElementById('res-sub-title').textContent = RES_TITLES[viewId] || viewId;
    S.showTab('res-sub');
    const body = document.getElementById('res-sub-body');
    body.innerHTML = '';

    const map = {
      images: renderImagesView, audio: renderAudioView, videos: renderVideosView,
      characters: renderCharactersView, transforms: renderTransformsView,
      animations: renderAnimationsView, audioEffects: renderAudioEffectsView,
      particles: renderParticlesView, spriteSheets: renderSpriteSheetsView,
      colors: renderColorsView, fonts: renderFontsView, textStyles: renderTextStylesView,
      layouts: renderLayoutsView, variables: renderVariablesView, triggers: renderTriggersView, controls: renderControlsView
    };
    if (map[viewId]) map[viewId](body);
  };

  // 1. IMAGES
  function renderImagesView(body) {
    const folders = Object.keys(S.proj.resources.images);
    const top = document.createElement('div'); top.className = 'row-gap'; top.style.justifyContent = 'flex-end';
    top.innerHTML = '<button class="btn-outline btn-sm" id="img-add-folder">+ Папка</button>';
    body.appendChild(top);
    top.querySelector('#img-add-folder').onclick = () => {
      S.openSheet('Новая папка изображений', '<input id="if-name" type="text" placeholder="Предметы">', [
        { label: 'Отмена', onClick: S.closeSheet },
        { label: 'Создать', cls: 'btn-solid btn-sm', onClick: () => {
          const nm = document.getElementById('if-name').value.trim();
          if (nm && !S.proj.resources.images[nm]) { S.proj.resources.images[nm] = []; S.persistProject(true); }
          S.closeSheet(); S.openResView('images');
        }}
      ]);
    };

    folders.forEach((folder) => {
      const list = S.proj.resources.images[folder] || [];
      const fk = 'img_' + folder;
      const collapsed = Boolean(S.collapsedFolders[fk]);
      const block = document.createElement('div'); block.className = 'folder-block';
      block.innerHTML = '<div class="folder-head"><button class="folder-toggle" data-ft="' + fk + '">' + (collapsed ? '▸' : '▾') + ' 📁 ' + E.escapeHtml(folder) + ' (' + list.length + ')</button><button class="btn-solid btn-sm" data-up="' + E.escapeHtml(folder) + '">↑ Загрузить</button></div>';
      if (!collapsed) {
        const grid = document.createElement('div'); grid.className = 'media-grid';
        list.forEach((it) => {
          const isUI = folder === 'UI';
          const card = document.createElement('div'); card.className = 'media-card';
          card.innerHTML = '<div class="media-thumb ' + (isUI ? 'checker contain' : '') + '"><img src="' + S.resUrl(it.file) + '" alt="' + E.escapeHtml(it.name) + '"></div><div class="media-cap">' + E.escapeHtml(it.name) + '</div>';
          card.onclick = () => {
            const used = E.findUsage(S.proj, 'image', it.file);
            const uHtml = used.length ? used.map((u) => '<div class="muted">• ' + E.escapeHtml(u.sceneTitle) + ' (' + u.count + ')</div>').join('') : '<span class="muted">Пока не используется</span>';
            const fOpts = folders.map((fn) => '<option value="' + E.escapeHtml(fn) + '" ' + (fn === folder ? 'selected' : '') + '>' + E.escapeHtml(fn) + '</option>').join('');
            S.openSheet(it.name,
              '<div class="media-thumb checker contain" style="height:140px;border-radius:8px"><img src="' + S.resUrl(it.file) + '"></div>' +
              '<div id="img-dim-info" class="muted-xs">Проверка размера…</div>' +
              '<div class="form-stack"><label>Название<input id="im-ren" type="text" value="' + E.escapeHtml(it.name) + '"></label>' +
              '<label>Папка<select id="im-fld">' + fOpts + '</select></label></div>' +
              '<span class="lbl">Где используется</span>' + uHtml, [
              { label: 'Обложка', onClick: () => { S.proj.meta.cover = it.file; S.persistProject(true); S.closeSheet(); S.toast('Обложка обновлена'); } },
              { label: 'Удалить', cls: 'btn-danger', onClick: () => {
                S.proj.resources.images[folder] = list.filter((x) => x.id !== it.id);
                S.persistProject(true); S.closeSheet(); S.openResView('images');
              }},
              { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
                it.name = document.getElementById('im-ren').value.trim() || it.name;
                const newF = document.getElementById('im-fld').value;
                if (newF !== folder) {
                  S.proj.resources.images[folder] = list.filter((x) => x.id !== it.id);
                  S.proj.resources.images[newF].push(it);
                }
                S.persistProject(true); S.closeSheet(); S.openResView('images');
              }}
            ]);
            checkImageTransparency(S.resUrl(it.file), (info) => {
              const el = document.getElementById('img-dim-info');
              if (el && info) el.textContent = info.w + '×' + info.h + ' px · ' + it.file + (info.opaqueWhite ? ' ⚠ Похоже на непрозрачный белый фон' : '');
            });
          };
          grid.appendChild(card);
        });
        block.appendChild(grid);
      }
      block.querySelector('[data-ft]').onclick = () => { S.collapsedFolders[fk] = !collapsed; S.openResView('images'); };
      block.querySelector('[data-up]').onclick = () => {
        S.pickUpload('image/*', 'image:' + folder, (fname, file) => {
          S.proj.resources.images[folder].push({ id: S.uid('img'), name: (file && file.prettyName) || fname.replace(/\.\w+$/, ''), file: fname });
          S.persistProject(true); S.openResView('images'); S.toast('Загружено: ' + fname);
        });
      };
      body.appendChild(block);
    });
  }

  // 2. AUDIO (Real waveform decoding + Play/Stop + Rename + Delete!)
  function drawWave(canvas, seedStr, audioUrl) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width = 300, h = canvas.height = 52;
    const renderFallback = () => {
      ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#8F8F8F';
      let seed = 0; for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) | 0;
      for (let x = 4; x < w - 4; x += 4) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const amp = 4 + (seed % 19); ctx.fillRect(x, h / 2 - amp, 2, amp * 2); }
    };
    renderFallback();
    if (!audioUrl || !window.AudioContext) return;
    fetch(audioUrl).then((r) => r.arrayBuffer()).then((buf) => {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      return ac.decodeAudioData(buf).then((ab) => {
        const data = ab.getChannelData(0); const step = Math.max(1, Math.floor(data.length / (w / 3)));
        ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#CCCCCC';
        for (let x = 0; x < w; x += 3) {
          let max = 0; const start = Math.floor(x / 3) * step;
          for (let j = 0; j < step && start + j < data.length; j++) { const v = Math.abs(data[start + j]); if (v > max) max = v; }
          const bar = Math.max(2, max * (h - 6));
          ctx.fillRect(x, (h - bar) / 2, 2, bar);
        }
        ac.close();
      });
    }).catch(() => {});
  }

  function renderAudioView(body) {
    ['BGM', 'SFX', 'Voice'].forEach((folder) => {
      const list = S.proj.resources.audio[folder] || [];
      const fk = 'aud_' + folder; const collapsed = Boolean(S.collapsedFolders[fk]);
      const block = document.createElement('div'); block.className = 'folder-block';
      block.innerHTML = '<div class="folder-head"><button class="folder-toggle" data-ft="' + fk + '">' + (collapsed ? '▸' : '▾') + ' 📁 ' + folder + ' (' + list.length + ')</button><button class="btn-solid btn-sm" data-up="' + folder + '">↑ Загрузить</button></div>';
      if (!collapsed) {
        if (!list.length) {
          const dz = document.createElement('div'); dz.className = 'upload-zone';
          dz.innerHTML = '<span>Нажми, чтобы загрузить ' + folder + ' (MP3 / OGG / WAV)</span>';
          dz.onclick = () => block.querySelector('[data-up]').click();
          block.appendChild(dz);
        } else {
          const grid = document.createElement('div'); grid.className = 'media-grid';
          list.forEach((it) => {
            const card = document.createElement('div'); card.className = 'media-card';
            card.innerHTML = '<canvas class="wave-canvas"></canvas><div class="media-cap">' + E.escapeHtml(it.name) + '</div>';
            drawWave(card.querySelector('canvas'), it.name, S.resUrl(it.file));
            card.onclick = () => {
              const used = E.findUsage(S.proj, 'audio', it.file);
              S.openSheet(it.name,
                '<div class="btn-row"><button class="btn-solid flex-1" id="au-play">▶ Слушать</button><button class="btn-outline flex-1" id="au-stop">■ Стоп</button></div>' +
                '<label class="lbl">Название<input id="au-ren" type="text" value="' + E.escapeHtml(it.name) + '"></label>' +
                '<div class="muted-xs">Используется в сцен: ' + used.length + '</div>', [
                { label: 'Удалить', cls: 'btn-danger', onClick: () => { S.stopAllResPreviews(); S.proj.resources.audio[folder] = list.filter((x) => x.id !== it.id); S.persistProject(true); S.closeSheet(); S.openResView('audio'); } },
                { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => { it.name = document.getElementById('au-ren').value.trim() || it.name; S.persistProject(true); S.closeSheet(); S.openResView('audio'); } }
              ]);
              document.getElementById('au-play').onclick = () => { S.stopAllResPreviews(); S.activeAudio = new Audio(S.resUrl(it.file)); S.activeAudio.play().catch(() => S.toast('Не удалось воспроизвести')); };
              document.getElementById('au-stop').onclick = () => S.stopAllResPreviews();
            };
            grid.appendChild(card);
          });
          block.appendChild(grid);
        }
      }
      block.querySelector('[data-ft]').onclick = () => { S.collapsedFolders[fk] = !collapsed; S.openResView('audio'); };
      block.querySelector('[data-up]').onclick = () => {
        S.pickUpload('audio/*', 'audio:' + folder, (fname, file) => {
          S.proj.resources.audio[folder].push({ id: S.uid('aud'), name: (file && file.prettyName) || fname.replace(/\.\w+$/, ''), file: fname, duration: 0 });
          S.persistProject(true); S.openResView('audio'); S.toast('Аудио добавлено');
        });
      };
      body.appendChild(block);
    });
  }

  // 3. VIDEOS
  function renderVideosView(body) {
    const list = S.proj.resources.videos || [];
    body.innerHTML = '<div class="folder-head"><strong>Видеофайлы (' + list.length + ')</strong><button id="up-vid" class="btn-solid btn-sm">↑ Загрузить</button></div>';
    if (!list.length) { const dzEl = document.createElement('div'); dzEl.className = 'upload-zone'; dzEl.id = 'dz-vid'; dzEl.innerHTML = '<span>+ Нажми, чтобы загрузить MP4 / WebM</span>'; body.appendChild(dzEl); }
    list.forEach((v) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(v.name) + '</strong><span class="badge">Видео</span></div><span class="muted-xs">' + E.escapeHtml(v.file) + '</span>';
      card.onclick = () => {
        S.openSheet(v.name, '<video controls playsinline src="' + S.resUrl(v.file) + '" style="width:100%;border-radius:8px;background:#000"></video>' +
          '<label class="lbl">Название<input id="vd-ren" type="text" value="' + E.escapeHtml(v.name) + '"></label>', [
          { label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.videos = list.filter((x) => x.id !== v.id); S.persistProject(true); S.closeSheet(); S.openResView('videos'); } },
          { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => { v.name = document.getElementById('vd-ren').value.trim() || v.name; S.persistProject(true); S.closeSheet(); S.openResView('videos'); } }
        ]);
      };
      body.appendChild(card);
    });
    const trigger = () => S.pickUpload('video/*', 'video', (fname) => {
      list.push({ id: S.uid('vid'), name: fname.replace(/\.\w+$/, ''), file: fname });
      S.persistProject(true); S.openResView('videos');
    });
    document.getElementById('up-vid').onclick = trigger;
    const dz = document.getElementById('dz-vid'); if (dz) dz.onclick = trigger;
  }

  // 4. CHARACTERS + SPRITES (with rename, avatar, custom tags, transparency detector, folders)
  function renderCharactersView(body) {
    const head = document.createElement('div'); head.className = 'folder-head';
    head.innerHTML = '<span>▾ 📁 Персонажи (' + S.proj.characters.length + ')</span><button class="btn-solid btn-sm" id="add-char">+ Добавить</button>';
    body.appendChild(head);
    head.querySelector('#add-char').onclick = () => {
      S.openSheet('Новый персонаж', '<div class="form-stack"><label>Имя<input id="nc-name" type="text" placeholder="Алиса"></label><div class="row-gap"><span class="muted">Цвет имени</span><input id="nc-col" type="color" value="#EAEAEA"></div></div>', [
        { label: 'Отмена', onClick: S.closeSheet },
        { label: 'Добавить', cls: 'btn-solid btn-sm', onClick: () => {
          const name = document.getElementById('nc-name').value.trim() || 'Герой';
          S.proj.characters.push({ id: S.uid('char'), name, color: document.getElementById('nc-col').value || '#EAEAEA', avatar: '', tags: [], sprites: [] });
          S.persistProject(true); S.closeSheet(); S.openResView('characters');
        }}
      ]);
    };
    S.proj.characters.forEach((ch) => {
      const card = document.createElement('div'); card.className = 'char-card';
      card.innerHTML = '<div class="char-av">' + (ch.avatar ? '<img src="' + S.resUrl(ch.avatar) + '">' : 'Без<br>аватара') + '</div>' +
        '<div class="flex-1"><strong>' + E.escapeHtml(ch.name) + '</strong><div class="muted-xs">Спрайтов: ' + (ch.sprites || []).length + '</div></div>' +
        '<span class="badge" style="color:' + E.escapeHtml(ch.color || '#EAEAEA') + '">●</span>';
      card.onclick = () => openCharacterSheet(ch);
      body.appendChild(card);
    });
  }

  function openCharacterSheet(ch) {
    const used = E.findUsage(S.proj, 'character', ch.id);
    const usedHtml = used.length ? used.map((u) => '<button class="act-btn" data-uj="' + u.sceneId + '" style="justify-content:space-between;min-height:36px"><span>' + E.escapeHtml(u.sceneTitle) + '</span><span class="muted-xs">' + u.count + ' стр.</span></button>').join('') : '<span class="muted">Не используется</span>';
    const tagsHtml = (ch.tags || []).map((t, ti) => '<span class="badge">' + E.escapeHtml(t) + ' <b data-trm="' + ti + '" style="cursor:pointer">×</b></span>').join('');
    S.openSheet(ch.name,
      '<div class="btn-row"><button class="btn-outline flex-1" id="ch-spr-btn">Спрайты</button><button class="btn-outline flex-1" id="ch-av-btn">Аватар</button><button class="btn-danger" id="ch-del-btn">✕</button></div>' +
      '<div class="form-stack"><label>Имя<input id="ch-rename" type="text" value="' + E.escapeHtml(ch.name) + '"></label>' +
      '<div class="row-gap"><span class="muted">Цвет имени</span><input id="ch-col" type="color" value="' + E.escapeHtml((ch.color || '#EAEAEA').slice(0, 7)) + '"></div></div>' +
      '<div class="lbl">Теги</div><div class="badge-row">' + tagsHtml + '<input id="ch-tag-inp" type="text" placeholder="+ тег" style="width:90px;padding:4px 8px;font-size:11.5px"><button class="btn-ghost-xs" id="ch-add-tag">ОК</button></div>' +
      '<div class="lbl">Где используется — ' + used.length + '</div>' + usedHtml,
      [{ label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        ch.name = document.getElementById('ch-rename').value.trim() || ch.name;
        ch.color = document.getElementById('ch-col').value;
        S.persistProject(true); S.closeSheet(); S.openResView('characters');
      }}]);
    elSheetBody.querySelectorAll('[data-trm]').forEach((b) => { b.onclick = () => { ch.tags.splice(+b.dataset.trm, 1); S.persistProject(true); openCharacterSheet(ch); }; });
    elSheetBody.querySelectorAll('[data-uj]').forEach((b) => { b.onclick = () => { S.closeSheet(); if (window.RPEditor) window.RPEditor.openScene(b.dataset.uj); }; });
    document.getElementById('ch-add-tag').onclick = () => {
      const val = document.getElementById('ch-tag-inp').value.trim();
      if (val) { ch.tags = ch.tags || []; ch.tags.push(val); S.persistProject(true); openCharacterSheet(ch); }
    };
    document.getElementById('ch-av-btn').onclick = () => S.pickUpload('image/*', 'sprite', (fname) => { ch.avatar = fname; S.persistProject(true); openCharacterSheet(ch); S.toast('Аватар обновлён'); });
    document.getElementById('ch-del-btn').onclick = () => { S.proj.characters = S.proj.characters.filter((x) => x.id !== ch.id); S.persistProject(true); S.closeSheet(); S.openResView('characters'); };
    document.getElementById('ch-spr-btn').onclick = () => { S.closeSheet(); openCharSpritesView(ch); };
  }

  function openCharSpritesView(ch) {
    document.getElementById('res-sub-title').textContent = ch.name + ' · Спрайты';
    const body = document.getElementById('res-sub-body');
    const folders = Array.from(new Set(['По умолчанию'].concat((ch.sprites || []).map((s) => s.folder || 'По умолчанию'))));
    body.innerHTML = '';
    folders.forEach((folder) => {
      const items = (ch.sprites || []).filter((s) => (s.folder || 'По умолчанию') === folder);
      const block = document.createElement('div'); block.className = 'folder-block';
      block.innerHTML = '<div class="folder-head"><span>▾ 📁 ' + E.escapeHtml(folder) + ' (' + items.length + ')</span><button class="btn-solid btn-sm" data-ups="' + E.escapeHtml(folder) + '">↑ Загрузить</button></div>';
      const grid = document.createElement('div'); grid.className = 'media-grid';
      items.forEach((sp) => {
        const card = document.createElement('div'); card.className = 'media-card';
        card.innerHTML = '<div class="media-thumb checker contain"><img src="' + S.resUrl(sp.file) + '"></div><div class="media-cap">' + E.escapeHtml(sp.name) + '</div>';
        card.onclick = () => {
          S.openSheet(sp.name,
            '<div class="media-thumb checker contain" style="height:150px;border-radius:8px"><img src="' + S.resUrl(sp.file) + '"></div>' +
            '<div id="spr-chk" class="muted-xs">Проверка прозрачности…</div>' +
            '<div class="form-stack"><label>Название эмоции/позы<input id="sp-rn" type="text" value="' + E.escapeHtml(sp.name) + '"></label>' +
            '<label>Папка костюма<input id="sp-fd" type="text" value="' + E.escapeHtml(sp.folder || 'По умолчанию') + '"></label></div>', [
            { label: 'Аватар', onClick: () => { ch.avatar = sp.file; S.persistProject(true); S.closeSheet(); S.toast('Сделано аватаром'); } },
            { label: 'Удалить', cls: 'btn-danger', onClick: () => { ch.sprites = ch.sprites.filter((x) => x.id !== sp.id); S.persistProject(true); S.closeSheet(); openCharSpritesView(ch); } },
            { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
              sp.name = document.getElementById('sp-rn').value.trim() || sp.name;
              sp.folder = document.getElementById('sp-fd').value.trim() || 'По умолчанию';
              S.persistProject(true); S.closeSheet(); openCharSpritesView(ch);
            }}
          ]);
          checkImageTransparency(S.resUrl(sp.file), (info) => {
            const el = document.getElementById('spr-chk');
            if (el && info) el.textContent = info.w + '×' + info.h + ' px' + (info.opaqueWhite ? ' · ⚠ Похоже на непрозрачный белый фон!' : ' · ✓ Прозрачный фон в порядке');
          });
        };
        grid.appendChild(card);
      });
      block.appendChild(grid);
      block.querySelector('[data-ups]').onclick = () => S.pickUpload('image/png,image/webp', 'sprite', (fname) => {
        ch.sprites.push({ id: S.uid('spr'), name: fname.replace(/\.\w+$/, ''), folder, file: fname });
        if (!ch.avatar) ch.avatar = fname;
        S.persistProject(true); openCharSpritesView(ch); S.toast('Спрайт добавлен');
      });
      body.appendChild(block);
    });
  }

  // 5. TRANSFORMS (Full CRUD)
  function renderTransformsView(body) {
    const list = S.proj.resources.transforms || [];
    const rw = S.proj.meta.width || 1920, rh = S.proj.meta.height || 1080;
    body.innerHTML = '<div class="folder-head"><span>▾ 📁 Позиции (' + list.length + ')</span><button class="btn-solid btn-sm" id="add-tr">+ Добавить</button></div>' +
      '<div class="media-grid">' + list.map((tr) =>
        '<div class="media-card" data-tid="' + tr.id + '"><div class="tr-preview"><div class="tr-dot" style="left:' + (tr.x / rw * 100) + '%;top:' + (tr.y / rh * 100) + '%"></div></div><div class="media-cap">' + E.escapeHtml(tr.name) + (tr.isAvatar ? ' · Avatar' : '') + '</div></div>'
      ).join('') + '</div>';
    document.getElementById('add-tr').onclick = () => {
      list.push({ id: S.uid('tr'), name: 'Позиция ' + (list.length + 1), folder: 'Default', x: Math.round(rw / 2), y: rh, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 1, rotation: 0, pivotX: Math.round(rw / 2), pivotY: rh, isAvatar: false });
      S.persistProject(true); S.openResView('transforms');
    };
    body.querySelectorAll('[data-tid]').forEach((card) => {
      card.onclick = () => {
        const tr = list.find((x) => x.id === card.dataset.tid);
        S.openSheet(tr.name,
          '<div class="form-stack"><label>Название<input id="tr-nm" type="text" value="' + E.escapeHtml(tr.name) + '"></label></div>' +
          '<div class="two-col">' +
          '<label>Позиция X<input id="tr-x" type="number" value="' + tr.x + '"></label><label>Позиция Y<input id="tr-y" type="number" value="' + tr.y + '"></label>' +
          '<label>Масштаб X<input id="tr-sx" type="number" step="0.05" value="' + tr.scaleX + '"></label><label>Масштаб Y<input id="tr-sy" type="number" step="0.05" value="' + tr.scaleY + '"></label>' +
          '<label>Якорь X<input id="tr-ax" type="number" step="0.1" value="' + tr.anchorX + '"></label><label>Якорь Y<input id="tr-ay" type="number" step="0.1" value="' + tr.anchorY + '"></label>' +
          '<label>Поворот °<input id="tr-rot" type="number" value="' + tr.rotation + '"></label><label class="toggle-line"><span>Avatar</span><input id="tr-av" type="checkbox" ' + (tr.isAvatar ? 'checked' : '') + '></label>' +
          '</div>', [
          { label: 'Копия', onClick: () => { const c = JSON.parse(JSON.stringify(tr)); c.id = S.uid('tr'); c.name += ' (копия)'; list.push(c); S.persistProject(true); S.closeSheet(); S.openResView('transforms'); } },
          { label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.transforms = list.filter((x) => x.id !== tr.id); S.persistProject(true); S.closeSheet(); S.openResView('transforms'); } },
          { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
            tr.name = document.getElementById('tr-nm').value.trim() || tr.name;
            tr.x = +document.getElementById('tr-x').value; tr.y = +document.getElementById('tr-y').value;
            tr.scaleX = +document.getElementById('tr-sx').value; tr.scaleY = +document.getElementById('tr-sy').value;
            tr.anchorX = +document.getElementById('tr-ax').value; tr.anchorY = +document.getElementById('tr-ay').value;
            tr.rotation = +document.getElementById('tr-rot').value; tr.isAvatar = document.getElementById('tr-av').checked;
            S.persistProject(true); S.closeSheet(); S.openResView('transforms');
          }}
        ]);
      };
    });
  }

  // 6. ANIMATIONS (Full CRUD + live preview!)
  function renderAnimationsView(body) {
    const all = S.proj.resources.animations;
    const head = document.createElement('div'); head.className = 'folder-head';
    head.innerHTML = '<span>Анимации (' + all.length + ')</span><button class="btn-solid btn-sm" id="add-an">+ Добавить</button>';
    body.appendChild(head);
    head.querySelector('#add-an').onclick = () => openAnimForm(null);
    ['Transitions', 'Updates'].forEach((folder) => {
      const list = all.filter((a) => a.folder === folder);
      const b = document.createElement('div'); b.className = 'folder-block';
      b.innerHTML = '<div class="folder-head"><span>▾ 📁 ' + folder + ' (' + list.length + ')</span></div>';
      const grid = document.createElement('div'); grid.className = 'media-grid';
      list.forEach((an) => {
        const bg = an.cssPreset === 'slideMask' ? 'linear-gradient(90deg,#EAEAEA 25%,#111 60%)' : (an.cssPreset === 'fadeThrough' ? '#080808' : (folder === 'Updates' ? '#D6D6D6' : '#555'));
        const card = document.createElement('div'); card.className = 'media-card';
        card.innerHTML = '<div class="media-thumb" style="background:' + bg + '"></div><div class="media-cap">' + E.escapeHtml(an.name) + ' · ' + an.duration + 'с</div>';
        card.onclick = () => openAnimForm(an);
        grid.appendChild(card);
      });
      b.appendChild(grid); body.appendChild(b);
    });
  }

  function openAnimForm(existing) {
    const an = existing || { id: S.uid('an'), name: 'Новая анимация', folder: 'Transitions', type: 'transition', duration: 0.6, cssPreset: 'fade' };
    S.openSheet(existing ? an.name : 'Новая анимация',
      '<div class="media-thumb" style="height:76px;border-radius:8px"><div id="an-demo" class="anim-demo-box"></div></div>' +
      '<button class="btn-outline btn-sm" id="an-play-demo">▶ Проиграть превью</button>' +
      '<div class="form-stack"><label>Название<input id="an-nm" type="text" value="' + E.escapeHtml(an.name) + '"></label>' +
      '<div class="two-col"><label>Тип<select id="an-tp"><option value="transition" ' + (an.type === 'transition' ? 'selected' : '') + '>Переход</option><option value="update" ' + (an.type === 'update' ? 'selected' : '') + '>Изменение</option></select></label>' +
      '<label>Длительность (с)<input id="an-dur" type="number" step="0.1" value="' + an.duration + '"></label></div>' +
      '<label>Пресет эффекта<select id="an-pr"><option value="fade">Crossfade</option><option value="fadeThrough">Fade-through</option><option value="slideMask">Slide Mask</option><option value="move">Смещение</option><option value="pulseFade">Пульс прозрачности</option></select></label></div>', [
      ...(existing ? [{ label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.animations = S.proj.resources.animations.filter((x) => x.id !== existing.id); S.persistProject(true); S.closeSheet(); S.openResView('animations'); } }] : []),
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        an.name = document.getElementById('an-nm').value.trim() || an.name;
        an.type = document.getElementById('an-tp').value; an.folder = an.type === 'transition' ? 'Transitions' : 'Updates';
        an.duration = +document.getElementById('an-dur').value || 0.5; an.cssPreset = document.getElementById('an-pr').value;
        if (!existing) S.proj.resources.animations.push(an);
        S.persistProject(true); S.closeSheet(); S.openResView('animations');
      }}
    ]);
    document.getElementById('an-pr').value = an.cssPreset || 'fade';
    document.getElementById('an-play-demo').onclick = () => {
      const box = document.getElementById('an-demo'); const p = document.getElementById('an-pr').value;
      box.style.transition = 'none'; box.style.opacity = '1'; box.style.transform = 'translateX(0)';
      void box.offsetWidth;
      box.style.transition = 'all ' + (+document.getElementById('an-dur').value || 0.5) + 's ease';
      if (p === 'fade' || p === 'fadeThrough' || p === 'pulseFade') { box.style.opacity = '0.08'; setTimeout(() => { box.style.opacity = '1'; }, 450); }
      else { box.style.transform = 'translateX(60px)'; setTimeout(() => { box.style.transform = 'translateX(0)'; }, 450); }
    };
  }

  // 7. AUDIO EFFECTS (Full CRUD + live SVG curve!)
  function renderAudioEffectsView(body) {
    const list = S.proj.resources.audioEffects;
    body.innerHTML = '<div class="folder-head"><span>Аудиоэффекты (' + list.length + ')</span><button class="btn-solid btn-sm" id="add-ae">+ Добавить</button></div>';
    body.querySelector('#add-ae').onclick = () => openAudioEffectForm(null);
    list.forEach((ae) => {
      const card = document.createElement('div'); card.className = 'var-card';
      const svg = ae.type === 'transition'
        ? '<svg viewBox="0 0 260 52" style="width:100%;height:48px"><path d="M0 10 L260 44 L260 50 L0 50 Z" fill="#444" opacity="0.7"/><line x1="0" y1="10" x2="260" y2="44" stroke="#EAEAEA" stroke-width="2"/><line x1="0" y1="44" x2="260" y2="10" stroke="#9A9A9A" stroke-width="2"/></svg>'
        : '<svg viewBox="0 0 260 40" style="width:100%;height:38px"><line x1="0" y1="' + (36 - (ae.fromVol || 0) * 0.28) + '" x2="260" y2="' + (36 - (ae.toVol || 0) * 0.28) + '" stroke="#EAEAEA" stroke-width="2.5"/><text x="4" y="14" fill="#9A9A9A" font-size="10">' + ae.duration + 'ms · ' + ae.filter + '</text></svg>';
      card.innerHTML = '<strong>' + E.escapeHtml(ae.name) + '</strong><span class="muted-xs">Тип: ' + (ae.type === 'transition' ? 'Переход' : 'Изменение') + '</span><div class="curve-box">' + svg + '</div>';
      card.onclick = () => openAudioEffectForm(ae);
      body.appendChild(card);
    });
  }

  function openAudioEffectForm(existing) {
    const ae = existing || { id: S.uid('ae'), name: 'Новый эффект', folder: 'Default', type: 'update', duration: 1000, fromVol: 0, toVol: 100, filter: 'none' };
    S.openSheet(existing ? ae.name : 'Новый аудиоэффект',
      '<div class="form-stack"><label>Название<input id="ae-nm" type="text" value="' + E.escapeHtml(ae.name) + '"></label>' +
      '<div class="two-col"><label>Тип<select id="ae-tp"><option value="update">Изменение</option><option value="transition">Переход</option></select></label>' +
      '<label>Длительность (мс)<input id="ae-du" type="number" value="' + ae.duration + '"></label></div>' +
      '<div class="two-col"><label>Громкость ОТ (%)<input id="ae-fv" type="number" min="0" max="100" value="' + ae.fromVol + '"></label>' +
      '<label>Громкость ДО (%)<input id="ae-tv" type="number" min="0" max="100" value="' + ae.toVol + '"></label></div>' +
      '<label>Фильтр<select id="ae-fl"><option value="none">Без фильтра</option><option value="radio">Рация</option><option value="muffled">За дверью</option><option value="echo">Эхо</option></select></label></div>', [
      ...(existing ? [{ label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.audioEffects = S.proj.resources.audioEffects.filter((x) => x.id !== existing.id); S.persistProject(true); S.closeSheet(); S.openResView('audioEffects'); } }] : []),
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        ae.name = document.getElementById('ae-nm').value.trim() || ae.name;
        ae.type = document.getElementById('ae-tp').value; ae.duration = +document.getElementById('ae-du').value || 0;
        ae.fromVol = +document.getElementById('ae-fv').value; ae.toVol = +document.getElementById('ae-tv').value;
        ae.filter = document.getElementById('ae-fl').value;
        if (!existing) S.proj.resources.audioEffects.push(ae);
        S.persistProject(true); S.closeSheet(); S.openResView('audioEffects');
      }}
    ]);
    document.getElementById('ae-tp').value = ae.type; document.getElementById('ae-fl').value = ae.filter || 'none';
  }

  // 8. PARTICLES (Full CRUD + live canvas preview!)
  function renderParticlesView(body) {
    const list = S.proj.resources.particles;
    body.innerHTML = '<div class="folder-head"><span>Частицы (' + list.length + ')</span><button class="btn-solid btn-sm" id="add-pt">+ Добавить</button></div>';
    body.querySelector('#add-pt').onclick = () => openParticleForm(null);
    list.forEach((pt) => {
      const card = document.createElement('div'); card.className = 'media-card';
      card.innerHTML = '<canvas width="280" height="58" style="width:100%;height:58px;display:block;background:#0D0D0D"></canvas>' +
        '<div class="media-cap" style="display:flex;justify-content:space-between"><span>' + E.escapeHtml(pt.name) + '</span><span class="muted-xs">' + pt.kind + ' · ' + pt.density + '</span></div>';
      const cv = card.querySelector('canvas'); const ctx = cv.getContext('2d');
      const dots = Array.from({ length: Math.min(40, pt.density || 20) }, () => ({ x: Math.random() * 280, y: Math.random() * 58, s: (pt.size || 2) * (0.6 + Math.random() * 0.7) }));
      const timer = setInterval(() => {
        ctx.clearRect(0, 0, 280, 58); ctx.fillStyle = pt.color || '#EAEAEA';
        dots.forEach((d) => {
          d.y += (pt.kind === 'sparks' || pt.kind === 'dust' ? -0.5 * pt.speed : 0.8 * pt.speed);
          if (d.y > 60) d.y = -2; if (d.y < -2) d.y = 60;
          ctx.beginPath(); ctx.arc(d.x, d.y, d.s, 0, Math.PI * 2); ctx.fill();
        });
      }, 50);
      S.resPreviewRafs.push(timer);
      card.onclick = () => openParticleForm(pt);
      body.appendChild(card);
    });
  }

  function openParticleForm(existing) {
    const pt = existing || { id: S.uid('pt'), name: 'Новый эффект', kind: 'snow', density: 40, speed: 1.0, size: 3, color: '#EAEAEA' };
    S.openSheet(existing ? pt.name : 'Новый пресет частиц',
      '<div class="form-stack"><label>Название<input id="pt-nm" type="text" value="' + E.escapeHtml(pt.name) + '"></label>' +
      '<div class="two-col"><label>Тип<select id="pt-kd"><option value="dust">Пыль</option><option value="snow">Снег</option><option value="rain">Дождь</option><option value="petals">Лепестки</option><option value="sparks">Искры</option></select></label>' +
      '<label>Цвет<input id="pt-cl" type="color" value="' + E.escapeHtml((pt.color || '#EAEAEA').slice(0, 7)) + '"></label></div>' +
      '<div class="three-col"><label>Плотн.<input id="pt-dn" type="number" value="' + pt.density + '"></label><label>Скор.<input id="pt-sp" type="number" step="0.1" value="' + pt.speed + '"></label><label>Размер<input id="pt-sz" type="number" value="' + pt.size + '"></label></div></div>', [
      ...(existing ? [{ label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.particles = S.proj.resources.particles.filter((x) => x.id !== existing.id); S.persistProject(true); S.closeSheet(); S.openResView('particles'); } }] : []),
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        pt.name = document.getElementById('pt-nm').value.trim() || pt.name;
        pt.kind = document.getElementById('pt-kd').value; pt.color = document.getElementById('pt-cl').value;
        pt.density = +document.getElementById('pt-dn').value || 30; pt.speed = +document.getElementById('pt-sp').value || 1;
        pt.size = +document.getElementById('pt-sz').value || 3;
        if (!existing) S.proj.resources.particles.push(pt);
        S.persistProject(true); S.closeSheet(); S.openResView('particles');
      }}
    ]);
    document.getElementById('pt-kd').value = pt.kind || 'dust';
  }

  // 9. SPRITE SHEETS (Full CRUD + animated preview!)
  function renderSpriteSheetsView(body) {
    const list = S.proj.resources.spriteSheets;
    body.innerHTML = '<div class="upload-zone" id="up-ss"><span>+ Загрузить спрайт-лист (PNG-атлас по сетке)</span></div>';
    list.forEach((ss) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(ss.name) + '</strong><span class="badge">' + ss.rows + '×' + ss.cols + ' · ' + ss.fps + ' FPS</span></div>';
      card.onclick = () => {
        S.openSheet(ss.name,
          '<div class="form-stack"><label>Название<input id="ss-nm" type="text" value="' + E.escapeHtml(ss.name) + '"></label>' +
          '<div class="three-col"><label>Строк<input id="ss-rw" type="number" min="1" value="' + ss.rows + '"></label><label>Столбцов<input id="ss-cl" type="number" min="1" value="' + ss.cols + '"></label><label>FPS<input id="ss-fp" type="number" min="1" value="' + ss.fps + '"></label></div>' +
          '<label class="toggle-line"><span>Зациклить</span><input id="ss-lp" type="checkbox" ' + (ss.loop !== false ? 'checked' : '') + '></label></div>', [
          { label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.spriteSheets = list.filter((x) => x.id !== ss.id); S.persistProject(true); S.closeSheet(); S.openResView('spriteSheets'); } },
          { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
            ss.name = document.getElementById('ss-nm').value.trim() || ss.name;
            ss.rows = Math.max(1, +document.getElementById('ss-rw').value || 1);
            ss.cols = Math.max(1, +document.getElementById('ss-cl').value || 1);
            ss.fps = Math.max(1, +document.getElementById('ss-fp').value || 8);
            ss.loop = document.getElementById('ss-lp').checked;
            S.persistProject(true); S.closeSheet(); S.openResView('spriteSheets');
          }}
        ]);
      };
      body.appendChild(card);
    });
    document.getElementById('up-ss').onclick = () => S.pickUpload('image/png', 'spritesheet', (fname) => {
      list.push({ id: S.uid('ss'), name: fname.replace(/\.\w+$/, ''), file: fname, rows: 1, cols: 4, fps: 8, loop: true });
      S.persistProject(true); S.openResView('spriteSheets');
    });
  }

  // 10. COLORS (visual color picker + reset!)
  function renderColorsView(body) {
    const c = S.proj.resources.colors;
    const labels = { bg: 'Фон сцены', panel: 'Панель окна', border: 'Рамка', text: 'Основной текст', muted: 'Вторичный текст', accent: 'Акцент', choiceBg: 'Фон выбора', choiceBorder: 'Рамка выбора' };
    body.innerHTML = Object.keys(c).map((k) => {
      const val = c[k] || '#141414'; const hex = /^#[0-9A-Fa-f]{6}$/.test(val) ? val : '#222222';
      return '<div class="var-card"><div class="var-top"><strong>' + (labels[k] || k) + '</strong><div class="row-gap"><input type="color" data-cp="' + k + '" value="' + hex + '"><input type="text" value="' + E.escapeHtml(val) + '" data-ck="' + k + '" style="width:128px"></div></div></div>';
    }).join('') + '<div class="btn-row"><button class="btn-outline flex-1" id="reset-cols">Сброс</button><button class="btn-solid flex-1" id="save-cols">Применить цвета</button></div>';
    body.querySelectorAll('[data-cp]').forEach((cp) => { cp.oninput = () => { body.querySelector('[data-ck="' + cp.dataset.cp + '"]').value = cp.value; }; });
    document.getElementById('reset-cols').onclick = () => {
      S.proj.resources.colors = { bg: '#141414', panel: '#1E1E1E', border: '#3A3A3A', text: '#F0F0F0', muted: '#9A9A9A', accent: '#EAEAEA', choiceBg: 'rgba(24,24,24,0.88)', choiceBorder: '#5E5E5E' };
      S.persistProject(true); S.openResView('colors'); S.toast('Сброшено');
    };
    document.getElementById('save-cols').onclick = () => {
      body.querySelectorAll('[data-ck]').forEach((inp) => { c[inp.dataset.ck] = inp.value; });
      S.persistProject(true); S.toast('Палитра сохранена');
    };
  }

  // 11. FONTS (CRUD)
  function renderFontsView(body) {
    const list = S.proj.resources.fonts;
    body.innerHTML = '<button class="btn-solid btn-sm" id="up-font">↑ Загрузить шрифт (.ttf / .otf / .woff2)</button>';
    list.forEach((f) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(f.name) + '</strong>' + (f.file ? '<button class="btn-danger" style="min-height:26px;padding:0 8px" data-fd="' + f.id + '">✕</button>' : '<span class="badge">Встроен</span>') + '</div>' +
        '<div style="font-family:' + E.escapeHtml(f.family) + ';font-size:15px">Пример диалога в визуальной новелле…</div>';
      const del = card.querySelector('[data-fd]');
      if (del) del.onclick = (e) => { e.stopPropagation(); S.proj.resources.fonts = list.filter((x) => x.id !== f.id); S.persistProject(true); S.openResView('fonts'); };
      body.appendChild(card);
    });
    document.getElementById('up-font').onclick = () => S.pickUpload('.ttf,.otf,.woff2', 'font', (fname) => {
      list.push({ id: S.uid('fnt'), name: fname.replace(/\.\w+$/, ''), family: fname.replace(/\.\w+$/, ''), file: fname });
      S.persistProject(true); S.openResView('fonts'); S.toast('Шрифт загружен');
    });
  }

  // 12. TEXT STYLES (Full CRUD!)
  function renderTextStylesView(body) {
    const list = S.proj.resources.textStyles;
    body.innerHTML = '<div class="folder-head"><span>Стили текста (' + list.length + ')</span><button class="btn-solid btn-sm" id="add-ts">+ Добавить</button></div>';
    body.querySelector('#add-ts').onclick = () => openTextStyleForm(null);
    list.forEach((ts) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(ts.name) + '</strong><span class="badge">' + ts.fontSize + 'px</span></div>' +
        '<div style="color:' + E.escapeHtml(ts.color) + ';font-weight:' + (ts.bold ? 700 : 400) + ';font-style:' + (ts.italic ? 'italic' : 'normal') + ';font-size:14px">Быстрый пример стиля текста</div>';
      card.onclick = () => openTextStyleForm(ts);
      body.appendChild(card);
    });
  }

  function openTextStyleForm(existing) {
    const ts = existing || { id: S.uid('ts'), name: 'Новый стиль', fontId: (S.proj.resources.fonts[0] && S.proj.resources.fonts[0].id) || 'fnt_sans', fontSize: 22, lineHeight: 1.45, color: '#F0F0F0', bold: false, italic: false, underline: false, shadow: true, align: 'left' };
    const fOpts = S.proj.resources.fonts.map((f) => '<option value="' + f.id + '" ' + (f.id === ts.fontId ? 'selected' : '') + '>' + E.escapeHtml(f.name) + '</option>').join('');
    S.openSheet(existing ? ts.name : 'Новый стиль текста',
      '<div class="form-stack"><label>Название<input id="ts-nm" type="text" value="' + E.escapeHtml(ts.name) + '"></label>' +
      '<label>Шрифт<select id="ts-fn">' + fOpts + '</select></label>' +
      '<div class="three-col"><label>Размер<input id="ts-sz" type="number" value="' + ts.fontSize + '"></label><label>Интервал<input id="ts-lh" type="number" step="0.05" value="' + (ts.lineHeight || 1.45) + '"></label><label>Цвет<input id="ts-cl" type="color" value="' + E.escapeHtml((ts.color || '#F0F0F0').slice(0, 7)) + '"></label></div>' +
      '<label>Выравнивание<select id="ts-al"><option value="left">Слева</option><option value="center">Центр</option><option value="right">Справа</option></select></label>' +
      '<div class="two-col"><label class="toggle-line"><span>Жирный</span><input id="ts-bd" type="checkbox" ' + (ts.bold ? 'checked' : '') + '></label><label class="toggle-line"><span>Курсив</span><input id="ts-it" type="checkbox" ' + (ts.italic ? 'checked' : '') + '></label></div>' +
      '<label class="toggle-line"><span>Тень текста</span><input id="ts-sh" type="checkbox" ' + (ts.shadow ? 'checked' : '') + '></label></div>', [
      ...(existing ? [{ label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.textStyles = S.proj.resources.textStyles.filter((x) => x.id !== existing.id); S.persistProject(true); S.closeSheet(); S.openResView('textStyles'); } }] : []),
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        ts.name = document.getElementById('ts-nm').value.trim() || ts.name;
        ts.fontId = document.getElementById('ts-fn').value; ts.fontSize = +document.getElementById('ts-sz').value || 20;
        ts.lineHeight = +document.getElementById('ts-lh').value || 1.45; ts.color = document.getElementById('ts-cl').value;
        ts.align = document.getElementById('ts-al').value; ts.bold = document.getElementById('ts-bd').checked;
        ts.italic = document.getElementById('ts-it').checked; ts.shadow = document.getElementById('ts-sh').checked;
        if (!existing) S.proj.resources.textStyles.push(ts);
        S.persistProject(true); S.closeSheet(); S.openResView('textStyles');
      }}
    ]);
    document.getElementById('ts-al').value = ts.align || 'left';
  }

  // 13. LAYOUTS
  function renderLayoutsView(body) {
    const list = S.proj.resources.layouts;
    const typeLbl = { adv: 'Диалог ADV', nvl: 'Диалог NVL', choice: 'Выбор', title: 'Титульный', universal: 'Универсальный', confirm: 'Подтверждение' };
    body.innerHTML = '<div class="folder-head"><span>Макеты (' + list.length + ')</span><button class="btn-solid btn-sm" id="add-lay">+ Добавить</button></div>' +
      '<div class="media-grid">' + list.map((l) =>
        '<div class="media-card" data-lid="' + l.id + '"><div class="media-thumb" style="background:#323232;font-size:11px;color:#EEE;padding:6px;text-align:center;flex-direction:column;gap:3px"><strong>' + E.escapeHtml(l.name) + '</strong><span class="muted-xs">' + (l.elements ? l.elements.length : 0) + ' элем.</span></div>' +
        '<div class="media-cap">' + (typeLbl[l.type] || l.type) + (l.isFragment ? ' · фрагм.' : '') + (l.useCustomRuntime ? ' · ★ вкл.' : '') + '</div></div>'
      ).join('') + '</div>';
    document.getElementById('add-lay').onclick = () => {
      const nl = { id: S.uid('lay'), name: 'Свой макет ' + (list.length + 1), folder: 'Default', type: 'universal', isFragment: false, useCustomRuntime: true, previewBg: 'demo_bg_room.png', tags: [], elements: [
        { id: S.uid('el'), type: 'panel', name: 'Подложка', x: 960, y: 880, wMode: 'fixed', w: 1680, hMode: 'fixed', h: 260, anchor: 'mc', rotation: 0, opacity: 0.9, bgColor: '#1E1E1E', borderColor: '#5E5E5E', borderWidth: 2, borderRadius: 12, padding: 16, visible: true, children: [] },
        { id: S.uid('el'), type: 'text', name: 'Текст', x: 960, y: 880, wMode: 'fixed', w: 1500, hMode: 'auto', h: 120, anchor: 'mc', rotation: 0, opacity: 1, text: 'Пример текста', color: '#F0F0F0', fontSize: 28, align: 'left', visible: true, children: [] }
      ] };
      list.push(nl); S.persistProject(true);
      if (window.RPEditor) window.RPEditor.openLayoutEditor(nl);
    };
    body.querySelectorAll('[data-lid]').forEach((card) => {
      card.onclick = () => {
        const l = list.find((x) => x.id === card.dataset.lid);
        if (window.RPEditor) window.RPEditor.openLayoutEditor(l);
      };
    });
  }

  // 14. VARIABLES (with scope filter + duplicate + usage jump!)
  let varFilterScope = 'all';
  function renderVariablesView(body) {
    const scopeLbl = { run: 'Прохождение', device: 'Устройство', account: 'Учётная запись' };
    const typeLbl = { text: 'Текст', number: 'Число', bool: 'Логическое' };
    body.innerHTML = '<div class="folder-head"><span>Переменные (' + S.proj.variables.length + ')</span><button class="btn-solid btn-sm" id="add-var-btn">+ Добавить</button></div>' +
      '<div class="seg-group" id="vf-filt">' +
      [['all', 'Все'], ['run', 'Прохожд.'], ['device', 'Устройств.'], ['account', 'Аккаунт']].map(([k, l]) => '<button data-sc="' + k + '" class="' + (varFilterScope === k ? 'active' : '') + '">' + l + '</button>').join('') + '</div>';
    body.querySelectorAll('#vf-filt button').forEach((b) => { b.onclick = () => { varFilterScope = b.dataset.sc; S.openResView('variables'); }; });
    body.querySelector('#add-var-btn').onclick = () => {
      S.openSheet('Добавить', '<button class="act-btn" id="av-normal">Переменная</button><button class="act-btn" id="av-comp">Вычисляемая</button>', []);
      document.getElementById('av-normal').onclick = () => openVarForm(false);
      document.getElementById('av-comp').onclick = () => openVarForm(true);
    };
    S.proj.variables.filter((v) => varFilterScope === 'all' || v.scope === varFilterScope).forEach((v) => {
      const card = document.createElement('div'); card.className = 'var-card';
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(v.name) + '</strong><span class="muted-xs">' + (v.computed ? ('ƒ ' + E.escapeHtml(v.formula)) : E.escapeHtml(String(v.defaultValue))) + '</span></div>' +
        '<div class="badge-row"><span class="badge">' + (scopeLbl[v.scope] || v.scope) + '</span><span class="badge">' + (typeLbl[v.type] || v.type) + '</span>' + (v.isEnum ? '<span class="badge">Перечисление</span>' : '') + '</div>';
      card.onclick = () => openVarForm(Boolean(v.computed), v);
      body.appendChild(card);
    });
  }

  function openVarForm(computed, existing) {
    const v = existing || { id: S.uid('var'), name: '', description: '', tags: [], scope: 'run', type: 'text', isEnum: false, enumValues: [], defaultValue: '', computed, formula: '' };
    const used = existing ? E.findUsage(S.proj, 'variable', existing.id) : [];
    const usedHtml = used.length ? '<div class="lbl">Где используется</div>' + used.map((u) => '<div class="muted-xs">• ' + E.escapeHtml(u.sceneTitle) + ' (' + u.count + ')</div>').join('') : '';
    S.openSheet(existing ? 'Изменить переменную' : (computed ? 'Вычисляемая переменная' : 'Добавить переменную'),
      '<div class="form-stack">' +
      '<label>Имя *<input id="vf-name" type="text" value="' + E.escapeHtml(v.name) + '"></label>' +
      '<label>Описание<textarea id="vf-desc">' + E.escapeHtml(v.description || '') + '</textarea></label>' +
      '<label>Область *<select id="vf-scope"><option value="run">Прохождение</option><option value="device">Устройство</option><option value="account">Учётная запись</option></select></label>' +
      '<label>Тип *<select id="vf-type"><option value="text">Текст</option><option value="number">Число</option><option value="bool">Логическое</option></select></label>' +
      (computed ? '<label>Формула (напр. trust_rin >= 2)<input id="vf-formula" type="text" value="' + E.escapeHtml(v.formula || '') + '"></label>'
        : '<label class="toggle-line"><span>Перечисление</span><input id="vf-enum" type="checkbox" ' + (v.isEnum ? 'checked' : '') + '></label>' +
          '<label>Значения (через запятую)<input id="vf-evals" type="text" value="' + E.escapeHtml((v.enumValues || []).join(', ')) + '"></label>' +
          '<label>По умолчанию<input id="vf-def" type="text" value="' + E.escapeHtml(String(v.defaultValue)) + '"></label>') + usedHtml + '</div>', [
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
    document.getElementById('vf-scope').value = v.scope || 'run';
    document.getElementById('vf-type').value = v.type || 'text';
  }

  // ===== v2.2 SHARED EVENT LOGIC BUILDERS (Scenes/Sections, Multi-Rules AND/OR, Sub-Action Chains, Global Triggers) =====
  S.allImageList = function () {
    const r = (S.proj && S.proj.resources && S.proj.resources.images) || {};
    return Object.values(r).reduce((acc, arr) => acc.concat(Array.isArray(arr) ? arr : []), []);
  };
  S.allAudioList = function (folder) {
    const a = (S.proj && S.proj.resources && S.proj.resources.audio) || {};
    if (folder) return a[folder] || [];
    return [].concat(a.BGM || [], a.SFX || [], a.Voice || []);
  };
  S.sceneOptionsHtml = function (selId, includeEmpty, emptyLbl) {
    return (includeEmpty ? '<option value="">' + (emptyLbl || 'Нет') + '</option>' : '') +
      (S.proj.scenes || []).map((s) => '<option value="' + s.id + '" ' + (s.id === selId ? 'selected' : '') + '>' + E.escapeHtml(s.title) + '</option>').join('');
  };
  S.sectionOptionsHtml = function (sceneId, selSecId) {
    const sc = (S.proj.scenes || []).find((s) => s.id === sceneId);
    if (!sc || !(sc.sections || []).length) return '<option value="">По умолчанию</option>';
    return sc.sections.map((sx) => '<option value="' + sx.id + '" ' + (sx.id === selSecId ? 'selected' : '') + '>' + E.escapeHtml(sx.name) + '</option>').join('');
  };
  S.sceneSectionPairHtml = function (scId, secId, curScene, curSec, emptyLbl) {
    return '<div class="two-col">' +
      '<label class="lbl">Сцена<select id="' + scId + '">' + S.sceneOptionsHtml(curScene, true, emptyLbl || 'Нет') + '</select></label>' +
      '<label class="lbl">Раздел<select id="' + secId + '">' + S.sectionOptionsHtml(curScene, curSec) + '</select></label>' +
      '</div>';
  };
  S.bindSceneSectionPair = function (root, scId, secId) {
    const scEl = root.querySelector('#' + scId);
    const secEl = root.querySelector('#' + secId);
    if (!scEl || !secEl) return;
    scEl.onchange = () => { secEl.innerHTML = S.sectionOptionsHtml(scEl.value, ''); };
  };

  S.renderRulesEditor = function (container, rules, logic, onUpdate) {
    const ops = ['==', '!=', '>=', '>', '<=', '<', 'contains'];
    const vars = S.proj.variables || [];
    const render = () => {
      const varOpts = vars.map((v) => '<option value="' + v.id + '">' + E.escapeHtml(v.name) + '</option>').join('');
      container.innerHTML =
        '<div class="rule-box">' +
        '<div class="row-gap" style="justify-content:space-between">' +
        '<span class="muted-xs" style="font-weight:700">Условия (' + rules.length + ')</span>' +
        '<div class="seg-mini" data-rlog="1">' +
        '<button data-lg="AND" class="' + (logic !== 'OR' ? 'active' : '') + '">Все (И)</button>' +
        '<button data-lg="OR" class="' + (logic === 'OR' ? 'active' : '') + '">Любое (ИЛИ)</button>' +
        '</div></div>' +
        (rules.length ? rules.map((r, i) =>
          '<div class="rule-row">' +
          '<select data-rv="' + i + '">' + varOpts + '</select>' +
          '<select data-ro="' + i + '">' + ops.map((o) => '<option value="' + o + '">' + o + '</option>').join('') + '</select>' +
          '<input type="text" data-rval="' + i + '" value="' + E.escapeHtml(r.value == null ? '' : String(r.value)) + '" placeholder="значение">' +
          '<button class="btn-danger" style="min-height:30px;padding:0 7px" data-rdel="' + i + '">✕</button>' +
          '</div>'
        ).join('') : '<span class="muted-xs">Без условий — срабатывает всегда.</span>') +
        '<button class="btn-outline btn-sm" data-radd="1">+ Добавить условие</button>' +
        '</div>';

      rules.forEach((r, i) => {
        const vs = container.querySelector('[data-rv="' + i + '"]');
        const os = container.querySelector('[data-ro="' + i + '"]');
        const vl = container.querySelector('[data-rval="' + i + '"]');
        if (vs) { vs.value = r.varId || (vars[0] && vars[0].id) || ''; vs.onchange = () => { r.varId = vs.value; onUpdate && onUpdate(rules, logic); }; }
        if (os) { os.value = r.op || '=='; os.onchange = () => { r.op = os.value; onUpdate && onUpdate(rules, logic); }; }
        if (vl) { vl.oninput = () => { r.value = vl.value; onUpdate && onUpdate(rules, logic); }; }
      });
      container.querySelectorAll('[data-rdel]').forEach((b) => { b.onclick = () => { rules.splice(+b.dataset.rdel, 1); render(); onUpdate && onUpdate(rules, logic); }; });
      container.querySelectorAll('[data-lg]').forEach((b) => { b.onclick = () => { logic = b.dataset.lg; render(); onUpdate && onUpdate(rules, logic); }; });
      const addBtn = container.querySelector('[data-radd]');
      if (addBtn) addBtn.onclick = () => {
        rules.push({ varId: (vars[0] && vars[0].id) || '', op: '>=', value: '1' });
        render(); onUpdate && onUpdate(rules, logic);
      };
    };
    render();
  };

  S.subActionLabel = function (type) {
    const map = {
      varSet: 'Переменная', char: 'Спрайт персонажа', bg: 'Фон', sfx: 'Звук (SFX)',
      bgm: 'Музыка (BGM)', particles: 'Частицы', screen: 'Эффект экрана',
      toast: 'Уведомление (тост)', unlock: 'Достижение / Галерея', control: 'Команда', jump: 'Переход в сцену'
    };
    return map[type] || type;
  };

  S.defaultSubAction = function (type) {
    const v0 = (S.proj.variables[0] && S.proj.variables[0].id) || '';
    const c0 = (S.proj.characters[0] && S.proj.characters[0].id) || '';
    const img0 = (S.allImageList()[0] && S.allImageList()[0].file) || 'demo_bg_room.png';
    if (type === 'varSet') return { id: S.uid('sa'), type, varId: v0, op: '+=', value: '1' };
    if (type === 'char') return { id: S.uid('sa'), type, charId: c0, file: 'demo_char_rin_happy.png', transformId: 'tr_bc', remove: false };
    if (type === 'bg') return { id: S.uid('sa'), type, file: img0, filter: 'none', animId: 'an_crossfade' };
    if (type === 'sfx') return { id: S.uid('sa'), type, file: '', volume: 100, loop: false, applyMode: 'line' };
    if (type === 'bgm') return { id: S.uid('sa'), type, file: '', volume: 80, loop: true, stop: false };
    if (type === 'particles') return { id: S.uid('sa'), type, presetId: (S.proj.resources.particles[0] && S.proj.resources.particles[0].id) || 'pt_dust', enabled: true };
    if (type === 'screen') return { id: S.uid('sa'), type, mode: 'flash' };
    if (type === 'toast') return { id: S.uid('sa'), type, text: '✦ Событие сработало!' };
    if (type === 'unlock') return { id: S.uid('sa'), type, key: 'ach_' + Date.now().toString(36), title: 'Новое достижение', img: img0 };
    if (type === 'control') return { id: S.uid('sa'), type, cmd: 'gallery' };
    return { id: S.uid('sa'), type: 'jump', sceneId: '', sectionId: '' };
  };

  S.renderSubActionsEditor = function (container, heading, list, onUpdate) {
    const types = ['varSet', 'char', 'bg', 'sfx', 'bgm', 'particles', 'screen', 'toast', 'unlock', 'control', 'jump'];
    const render = () => {
      const imgs = S.allImageList();
      const chars = S.proj.characters || [];
      const vars = S.proj.variables || [];
      const pts = S.proj.resources.particles || [];
      const trs = S.proj.resources.transforms || [];
      const sfxs = S.allAudioList('SFX');
      const bgms = S.allAudioList('BGM');

      const cardsHtml = list.map((sa, i) => {
        let body = '';
        if (sa.type === 'varSet') {
          body = '<div class="rule-row" style="grid-template-columns:1.2fr 0.7fr 1fr">' +
            '<select data-sf="varId" data-i="' + i + '">' + vars.map((v) => '<option value="' + v.id + '" ' + (v.id === sa.varId ? 'selected' : '') + '>' + E.escapeHtml(v.name) + '</option>').join('') + '</select>' +
            '<select data-sf="op" data-i="' + i + '">' + ['=', '+=', '-=', '*=', 'toggle'].map((o) => '<option value="' + o + '" ' + (o === sa.op ? 'selected' : '') + '>' + o + '</option>').join('') + '</select>' +
            '<input type="text" data-sf="value" data-i="' + i + '" value="' + E.escapeHtml(sa.value == null ? '' : sa.value) + '"></div>';
        } else if (sa.type === 'char') {
          const curCh = chars.find((c) => c.id === sa.charId);
          const sprs = (curCh && curCh.sprites && curCh.sprites.length) ? curCh.sprites : imgs;
          body = '<div class="two-col">' +
            '<select data-sf="charId" data-i="' + i + '">' + chars.map((c) => '<option value="' + c.id + '" ' + (c.id === sa.charId ? 'selected' : '') + '>' + E.escapeHtml(c.name) + '</option>').join('') + '</select>' +
            '<select data-sf="file" data-i="' + i + '">' + sprs.map((sp) => '<option value="' + E.escapeHtml(sp.file) + '" ' + (sp.file === sa.file ? 'selected' : '') + '>' + E.escapeHtml(sp.name) + '</option>').join('') + '</select></div>' +
            '<div class="two-col"><select data-sf="transformId" data-i="' + i + '">' + trs.map((t) => '<option value="' + t.id + '" ' + (t.id === sa.transformId ? 'selected' : '') + '>' + E.escapeHtml(t.name) + '</option>').join('') + '</select>' +
            '<label class="toggle-line"><span>Скрыть</span><input type="checkbox" data-sc="remove" data-i="' + i + '" ' + (sa.remove ? 'checked' : '') + '></label></div>';
        } else if (sa.type === 'bg') {
          body = '<div class="two-col"><select data-sf="file" data-i="' + i + '">' + imgs.map((im) => '<option value="' + E.escapeHtml(im.file) + '" ' + (im.file === sa.file ? 'selected' : '') + '>' + E.escapeHtml(im.name) + '</option>').join('') + '</select>' +
            '<select data-sf="filter" data-i="' + i + '">' + ['none', 'night', 'sunset', 'cold', 'sepia', 'blur', 'vhs'].map((fl) => '<option value="' + fl + '" ' + (fl === sa.filter ? 'selected' : '') + '>' + fl + '</option>').join('') + '</select></div>';
        } else if (sa.type === 'sfx') {
          body = '<select data-sf="file" data-i="' + i + '"><option value="">Не выбрано</option>' + sfxs.map((a) => '<option value="' + E.escapeHtml(a.file) + '" ' + (a.file === sa.file ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('') + '</select>';
        } else if (sa.type === 'bgm') {
          body = '<div class="two-col"><select data-sf="file" data-i="' + i + '"><option value="">Остановить</option>' + bgms.map((a) => '<option value="' + E.escapeHtml(a.file) + '" ' + (a.file === sa.file ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('') + '</select>' +
            '<label class="toggle-line"><span>Стоп</span><input type="checkbox" data-sc="stop" data-i="' + i + '" ' + (sa.stop ? 'checked' : '') + '></label></div>';
        } else if (sa.type === 'particles') {
          body = '<div class="two-col"><select data-sf="presetId" data-i="' + i + '">' + pts.map((p) => '<option value="' + p.id + '" ' + (p.id === sa.presetId ? 'selected' : '') + '>' + E.escapeHtml(p.name) + '</option>').join('') + '</select>' +
            '<label class="toggle-line"><span>Вкл</span><input type="checkbox" data-sc="enabled" data-i="' + i + '" ' + (sa.enabled !== false ? 'checked' : '') + '></label></div>';
        } else if (sa.type === 'screen') {
          body = '<select data-sf="mode" data-i="' + i + '">' + [['flash', 'Вспышка'], ['shake', 'Тряска'], ['fadeBlack', 'Затемнение'], ['fadeWhite', 'Засветка'], ['tint', 'Тонировка'], ['none', 'Сброс']].map(([k, l]) => '<option value="' + k + '" ' + (k === sa.mode ? 'selected' : '') + '>' + l + '</option>').join('') + '</select>';
        } else if (sa.type === 'toast') {
          body = '<input type="text" data-sf="text" data-i="' + i + '" value="' + E.escapeHtml(sa.text || '') + '" placeholder="Текст уведомления">';
        } else if (sa.type === 'unlock') {
          body = '<div class="two-col"><input type="text" data-sf="title" data-i="' + i + '" value="' + E.escapeHtml(sa.title || '') + '" placeholder="Название"><select data-sf="img" data-i="' + i + '">' + imgs.map((im) => '<option value="' + E.escapeHtml(im.file) + '" ' + (im.file === sa.img ? 'selected' : '') + '>' + E.escapeHtml(im.name) + '</option>').join('') + '</select></div>';
        } else if (sa.type === 'control') {
          body = '<select data-sf="cmd" data-i="' + i + '">' + [['gallery', 'Открыть галерею'], ['title', 'На титульный'], ['lockSave', 'Запрет сейва'], ['unlockSave', 'Разрешить сейв'], ['lockSkip', 'Запрет пропуска'], ['unlockSkip', 'Разрешить пропуск']].map(([k, l]) => '<option value="' + k + '" ' + (k === sa.cmd ? 'selected' : '') + '>' + l + '</option>').join('') + '</select>';
        } else if (sa.type === 'jump') {
          body = '<div class="two-col"><select data-sf="sceneId" data-i="' + i + '">' + S.sceneOptionsHtml(sa.sceneId, true, 'Выберите сцену') + '</select>' +
            '<select data-sf="sectionId" data-i="' + i + '">' + S.sectionOptionsHtml(sa.sceneId, sa.sectionId) + '</select></div>';
        }
        return '<div class="subact-card"><div class="subact-head"><strong>' + (i + 1) + '. ' + S.subActionLabel(sa.type) + '</strong>' +
          '<div class="row-gap"><button class="btn-ghost-xs" data-sup="' + i + '">↑</button><button class="btn-ghost-xs" data-sdn="' + i + '">↓</button><button class="btn-danger" style="min-height:24px;padding:0 7px;font-size:11px" data-sdel="' + i + '">✕</button></div></div>' + body + '</div>';
      }).join('');

      container.innerHTML =
        '<div class="subact-box">' +
        '<span class="muted-xs" style="font-weight:700">' + E.escapeHtml(heading) + ' (' + list.length + ')</span>' +
        (list.length ? cardsHtml : '<span class="muted-xs">Действий пока нет.</span>') +
        '<div class="row-gap"><select data-satype="1" style="flex:1">' + types.map((t) => '<option value="' + t + '">' + S.subActionLabel(t) + '</option>').join('') + '</select>' +
        '<button class="btn-outline btn-sm" data-sadd="1">+ Добавить</button></div>' +
        '</div>';

      container.querySelectorAll('[data-sf]').forEach((el) => {
        const i = +el.dataset.i, k = el.dataset.sf;
        const handler = () => {
          list[i][k] = el.value;
          if (k === 'charId' || k === 'sceneId') render();
          onUpdate && onUpdate(list);
        };
        if (el.tagName === 'SELECT') el.onchange = handler;
        else el.oninput = handler;
      });
      container.querySelectorAll('[data-sc]').forEach((el) => {
        const i = +el.dataset.i, k = el.dataset.sc;
        el.onchange = () => { list[i][k] = el.checked; onUpdate && onUpdate(list); };
      });
      container.querySelectorAll('[data-sdel]').forEach((b) => { b.onclick = () => { list.splice(+b.dataset.sdel, 1); render(); onUpdate && onUpdate(list); }; });
      container.querySelectorAll('[data-sup]').forEach((b) => { b.onclick = () => { const i = +b.dataset.sup; if (i > 0) { const t = list[i]; list[i] = list[i - 1]; list[i - 1] = t; render(); onUpdate && onUpdate(list); } }; });
      container.querySelectorAll('[data-sdn]').forEach((b) => { b.onclick = () => { const i = +b.dataset.sdn; if (i < list.length - 1) { const t = list[i]; list[i] = list[i + 1]; list[i + 1] = t; render(); onUpdate && onUpdate(list); } }; });
      const addB = container.querySelector('[data-sadd]');
      if (addB) addB.onclick = () => {
        const t = container.querySelector('[data-satype]').value;
        list.push(S.defaultSubAction(t));
        render(); onUpdate && onUpdate(list);
      };
    };
    render();
  };

  // 16. GLOBAL TRIGGERS (Система -> Триггеры)
  function renderTriggersView(body) {
    const list = S.proj.triggers = S.proj.triggers || [];
    const evLbl = { varChanged: 'Изменилась переменная', sceneEnter: 'Вход в сцену', conditionMet: 'Условие выполнилось' };
    body.innerHTML = '<div class="folder-head"><span>Глобальные триггеры (' + list.length + ')</span><button class="btn-solid btn-sm" id="add-trig-btn">+ Добавить</button></div>' +
      '<div class="muted-xs">Автоматические реакции по всему проекту: например, «как только доверие ≥ 2 — показать достижение или сменить музыку».</div>';
    body.querySelector('#add-trig-btn').onclick = () => openTriggerForm(null);
    if (!list.length) { const dzEl = document.createElement('div'); dzEl.className = 'upload-zone'; dzEl.id = 'dz-trig'; dzEl.innerHTML = '<span>+ Создать первый триггер</span>'; body.appendChild(dzEl); }
    list.forEach((tr) => {
      const card = document.createElement('div'); card.className = 'var-card';
      const wv = tr.watchVarId ? E.getVarById(S.proj, tr.watchVarId) : null;
      const ws = tr.sceneId ? (S.proj.scenes || []).find((s) => s.id === tr.sceneId) : null;
      card.innerHTML = '<div class="var-top"><strong>' + E.escapeHtml(tr.name) + '</strong><span class="badge ' + (tr.enabled !== false ? 'badge-trig-on' : 'badge-trig-off') + '">' + (tr.enabled !== false ? 'Вкл' : 'Выкл') + '</span></div>' +
        '<div class="badge-row"><span class="badge">' + (evLbl[tr.event] || tr.event) + '</span>' +
        (wv ? '<span class="badge">' + E.escapeHtml(wv.name) + '</span>' : '') +
        (ws ? '<span class="badge">' + E.escapeHtml(ws.title) + '</span>' : '') +
        (tr.once ? '<span class="badge">1 раз</span>' : '') +
        '<span class="badge">Действий: ' + (tr.actions || []).length + '</span></div>';
      card.onclick = () => openTriggerForm(tr);
      body.appendChild(card);
    });
    const dz = document.getElementById('dz-trig'); if (dz) dz.onclick = () => openTriggerForm(null);
  }

  function openTriggerForm(existing) {
    const tr = existing ? JSON.parse(JSON.stringify(existing)) : {
      id: S.uid('trig'), name: 'Новый триггер', enabled: true, once: true,
      event: 'varChanged', watchVarId: (S.proj.variables[0] && S.proj.variables[0].id) || '',
      sceneId: '', logic: 'AND', rules: [], actions: [S.defaultSubAction('toast')]
    };
    const vOpts = '<option value="">Любая переменная</option>' + (S.proj.variables || []).map((v) => '<option value="' + v.id + '" ' + (v.id === tr.watchVarId ? 'selected' : '') + '>' + E.escapeHtml(v.name) + '</option>').join('');
    S.openSheet(existing ? ('Триггер: ' + existing.name) : 'Новый глобальный триггер',
      '<div class="form-stack">' +
      '<label>Название<input id="tg-nm" type="text" value="' + E.escapeHtml(tr.name) + '"></label>' +
      '<div class="two-col"><label class="toggle-line"><span>Включён</span><input id="tg-en" type="checkbox" ' + (tr.enabled !== false ? 'checked' : '') + '></label>' +
      '<label class="toggle-line"><span>Сработать 1 раз</span><input id="tg-on" type="checkbox" ' + (tr.once !== false ? 'checked' : '') + '></label></div>' +
      '<label>Событие запуска<select id="tg-ev"><option value="varChanged">Когда изменилась переменная</option><option value="sceneEnter">При входе в сцену</option><option value="conditionMet">При любом изменении / входе</option></select></label>' +
      '<label id="tg-vw">Отслеживаемая переменная<select id="tg-var">' + vOpts + '</select></label>' +
      '<label id="tg-sw">Целевая сцена<select id="tg-sc">' + S.sceneOptionsHtml(tr.sceneId, true, 'Любая сцена') + '</select></label>' +
      '<div id="tg-rules"></div>' +
      '<div id="tg-acts"></div>' +
      '</div>', [
      ...(existing ? [{ label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.triggers = S.proj.triggers.filter((x) => x.id !== existing.id); S.persistProject(true); S.closeSheet(); S.openResView('triggers'); } }] : []),
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        tr.name = document.getElementById('tg-nm').value.trim() || 'Триггер';
        tr.enabled = document.getElementById('tg-en').checked;
        tr.once = document.getElementById('tg-on').checked;
        tr.event = document.getElementById('tg-ev').value;
        tr.watchVarId = document.getElementById('tg-var').value;
        tr.sceneId = document.getElementById('tg-sc').value;
        if (existing) Object.assign(existing, tr);
        else S.proj.triggers.push(tr);
        S.persistProject(true); S.closeSheet(); S.openResView('triggers'); S.toast('Триггер сохранён');
      }}
    ]);
    const evSel = document.getElementById('tg-ev'); evSel.value = tr.event || 'varChanged';
    const syncVis = () => {
      document.getElementById('tg-vw').classList.toggle('hidden', evSel.value !== 'varChanged');
      document.getElementById('tg-sw').classList.toggle('hidden', evSel.value !== 'sceneEnter');
    };
    evSel.onchange = syncVis; syncVis();
    S.renderRulesEditor(document.getElementById('tg-rules'), tr.rules, tr.logic, (r, l) => { tr.rules = r; tr.logic = l; });
    S.renderSubActionsEditor(document.getElementById('tg-acts'), 'Что выполнить', tr.actions, (l) => { tr.actions = l; });
  }

  // 15. CONTROLS (Full quickbar & keybindings configurator!)
  function renderControlsView(body) {
    const st = S.proj.settings;
    const allQ = [['back', 'Back'], ['skip', 'Skip'], ['auto', 'Auto'], ['save', 'Save'], ['load', 'Load'], ['log', 'Log'], ['option', 'Option'], ['hide', 'Hide UI']];
    const activeQ = new Set(st.quickButtons || ['back', 'skip', 'auto', 'save', 'option']);
    const k = st.keys || {};
    body.innerHTML = '<div class="sheet-card form-stack">' +
      '<div class="lbl">Кнопки быстрой панели в игре</div>' +
      '<div class="chip-wrap" id="ctl-qwrap">' + allQ.map(([id, lb]) => '<button class="chip-toggle ' + (activeQ.has(id) ? 'active' : '') + '" data-qb="' + id + '">' + lb + '</button>').join('') + '</div>' +
      '<label class="toggle-line"><span>Разрешать пропуск непрочитанного</span><input id="ctl-skip" type="checkbox" ' + (st.allowSkipUnread ? 'checked' : '') + '></label>' +
      '<label>Скорость текста (10–100)<input id="ctl-spd" type="number" min="10" max="100" value="' + (st.textSpeed || 34) + '"></label>' +
      '<label>Задержка авто-режима (мс)<input id="ctl-auto" type="number" value="' + (st.autoDelay || 2200) + '"></label>' +
      '<div class="lbl">Клавиши для ПК</div>' +
      '<div class="two-col"><label>Далее<input id="ctl-kadv" type="text" value="' + E.escapeHtml(k.advance || 'Space') + '"></label><label>Назад<input id="ctl-kbk" type="text" value="' + E.escapeHtml(k.back || 'ArrowLeft') + '"></label>' +
      '<label>Сейв<input id="ctl-ksv" type="text" value="' + E.escapeHtml(k.save || 's') + '"></label><label>Лог<input id="ctl-klg" type="text" value="' + E.escapeHtml(k.log || 'l') + '"></label></div>' +
      '<button id="ctl-save" class="btn-solid btn-sm">Применить</button></div>';
    body.querySelectorAll('[data-qb]').forEach((b) => { b.onclick = () => { const id = b.dataset.qb; if (activeQ.has(id)) activeQ.delete(id); else activeQ.add(id); b.classList.toggle('active'); }; });
    document.getElementById('ctl-save').onclick = () => {
      st.quickButtons = Array.from(activeQ);
      st.allowSkipUnread = document.getElementById('ctl-skip').checked;
      st.textSpeed = Math.max(10, Math.min(100, +document.getElementById('ctl-spd').value || 34));
      st.autoDelay = +document.getElementById('ctl-auto').value || 2200;
      st.keys = { advance: document.getElementById('ctl-kadv').value || 'Space', back: document.getElementById('ctl-kbk').value || 'ArrowLeft', save: document.getElementById('ctl-ksv').value || 's', log: document.getElementById('ctl-klg').value || 'l' };
      S.persistProject(true); S.toast('Управление сохранено');
    };
  }

  // --- Settings Tab ---
  function loadSettingsTab() {
    if (!S.proj) return;
    document.getElementById('set-title').value = S.proj.meta.title || '';
    document.getElementById('set-lang').value = S.proj.meta.language || 'ru';
    document.getElementById('set-res').value = S.proj.meta.resolution || '1920x1080';
    document.getElementById('set-ori').value = S.proj.meta.orientation || ((S.proj.meta.height > S.proj.meta.width) ? 'portrait' : 'landscape');
    document.getElementById('set-autodim').checked = Boolean(S.proj.meta.autoDimSpeakers);
    document.getElementById('set-autobounce').checked = Boolean(S.proj.meta.autoSpeakBounce);
    document.getElementById('set-gallery').checked = Boolean(S.proj.meta.endingGalleryEnabled);
    const curTheme = (S.proj.settings && S.proj.settings.theme) || 'graphite';
    document.querySelectorAll('#set-theme-seg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.themePick === curTheme);
      b.onclick = () => {
        document.querySelectorAll('#set-theme-seg button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active'); S.proj.settings.theme = b.dataset.themePick; S.applyTheme(b.dataset.themePick);
      };
    });
    const hudBox = document.getElementById('set-hud-vars'); hudBox.innerHTML = '';
    const sel = new Set(S.proj.meta.showHudVars || []);
    (S.proj.variables || []).forEach((v) => {
      const btn = document.createElement('button');
      btn.className = 'chip-toggle' + (sel.has(v.id) ? ' active' : ''); btn.textContent = v.name;
      btn.onclick = () => { if (sel.has(v.id)) sel.delete(v.id); else sel.add(v.id); btn.classList.toggle('active', sel.has(v.id)); S.proj.meta.showHudVars = Array.from(sel); };
      hudBox.appendChild(btn);
    });
  }
  document.getElementById('btn-save-settings').onclick = () => {
    if (!S.proj) return;
    S.proj.meta.title = document.getElementById('set-title').value.trim() || S.proj.meta.title;
    S.proj.meta.language = document.getElementById('set-lang').value;
    const res = document.getElementById('set-res').value; const [w, h] = res.split('x').map(Number);
    S.proj.meta.resolution = res; S.proj.meta.width = w; S.proj.meta.height = h;
    S.proj.meta.orientation = document.getElementById('set-ori').value;
    S.proj.meta.autoDimSpeakers = document.getElementById('set-autodim').checked;
    S.proj.meta.autoSpeakBounce = document.getElementById('set-autobounce').checked;
    S.proj.meta.endingGalleryEnabled = document.getElementById('set-gallery').checked;
    S.persistProject(true); S.toast('Настройки сохранены');
  };

  // --- Fullscreen Play Overlay with REAL Orientation Rotation + Fit/90° + Interactive Debug! ---
  function applyPlayerFitMode(mode) {
    S.poFitMode = mode;
    const host = document.getElementById('po-stage-host');
    const iframe = document.getElementById('po-iframe');
    host.className = 'po-stage-host mode-' + mode;
    if (mode === 'rot90' && iframe) {
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || (window.innerHeight - 48);
      iframe.style.width = h + 'px';
      iframe.style.height = w + 'px';
    } else if (iframe) {
      iframe.style.width = '';
      iframe.style.height = '';
    }
    const lbl = { wide: '16:9', port: '9:16', fill: 'Весь', rot90: '90°' };
    document.getElementById('po-fit').textContent = lbl[mode] || mode;
  }
  window.addEventListener('resize', () => {
    const ov = document.getElementById('player-overlay');
    if (ov && !ov.classList.contains('hidden') && S.poFitMode === 'rot90') applyPlayerFitMode('rot90');
  });

  S.openPlayerOverlay = function (startSceneId, startSectionId, startLineIdx) {
    if (!S.proj) return;
    S.stopAllResPreviews();
    S.persistProject(true);
    const ori = S.proj.meta.orientation || ((S.proj.meta.height > S.proj.meta.width) ? 'portrait' : 'landscape');
    S.poOrientation = ori === 'portrait' ? 'portrait' : 'landscape';
    S.setDeviceOrientation(ori === 'auto' ? 'sensor' : S.poOrientation);
    applyPlayerFitMode(S.poOrientation === 'portrait' ? 'port' : 'wide');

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

  function closePlayerOverlay() {
    document.getElementById('player-overlay').classList.add('hidden');
    document.getElementById('po-debug-panel').classList.add('hidden');
    S.setDeviceOrientation('unspecified');
  }

  document.getElementById('btn-ws-play').onclick = () => S.openPlayerOverlay();
  document.getElementById('po-close').onclick = closePlayerOverlay;
  document.getElementById('po-rotate').onclick = () => {
    S.poOrientation = S.poOrientation === 'landscape' ? 'portrait' : 'landscape';
    S.setDeviceOrientation(S.poOrientation);
    // Also toggle frame mode so even with OS rotation lock ON or on desktop the preview flips visibly!
    if (S.poOrientation === 'portrait') applyPlayerFitMode('port');
    else applyPlayerFitMode(S.poFitMode === 'wide' ? 'rot90' : 'wide');
    S.toast(S.poOrientation === 'landscape' ? 'Горизонтальный режим (если автоповорот выкл — жми кадр 90°)' : 'Вертикальный режим');
  };
  document.getElementById('po-fit').onclick = () => {
    const order = ['wide', 'port', 'fill', 'rot90'];
    const nxt = order[(order.indexOf(S.poFitMode) + 1) % order.length];
    applyPlayerFitMode(nxt);
  };
  document.getElementById('po-restart').onclick = () => {
    document.getElementById('po-iframe').contentWindow.postMessage({ type: 'RP_RESTART' }, '*');
  };
  document.getElementById('po-debug-btn').onclick = () => {
    const dbg = document.getElementById('po-debug-panel');
    dbg.classList.toggle('hidden');
    if (!dbg.classList.contains('hidden')) renderDebugPanel(S.lastDebugVars);
  };

  function renderDebugPanel(payload) {
    const dbg = document.getElementById('po-debug-panel');
    if (!dbg || dbg.classList.contains('hidden') || !S.proj) return;
    const vars = (payload && payload.vars) || {};
    const iframe = document.getElementById('po-iframe');
    const scOpts = (S.proj.scenes || []).map((s) => '<option value="' + s.id + '" ' + (payload && payload.sceneId === s.id ? 'selected' : '') + '>' + E.escapeHtml(s.title) + '</option>').join('');
    const tlog = (payload && payload.triggerLog) || [];
    const logHtml = '<div class="dbg-log"><span class="muted-xs" style="font-weight:700">Сработавшие триггеры (' + tlog.length + ')</span>' +
      (tlog.length ? tlog.slice(0, 6).map((t) => '<div class="dbg-log-item">' + E.escapeHtml(t.time) + ' · ' + E.escapeHtml(t.name) + '</div>').join('') : '<span class="muted-xs">Пока не срабатывали</span>') + '</div>';
    dbg.innerHTML = '<div class="muted-xs">Сцена: ' + E.escapeHtml((payload && payload.sceneId) || '—') + ' · стр. ' + (((payload && payload.lineIdx) || 0) + 1) + '</div>' +
      '<select id="dbg-jump" style="padding:5px;font-size:12px">' + scOpts + '</select>' +
      (S.proj.variables || []).map((v) => '<div class="row-gap" style="justify-content:space-between;font-size:11.5px"><span>' + E.escapeHtml(v.name) + '</span>' +
        '<div class="row-gap"><b>' + E.escapeHtml(vars[v.id] != null ? vars[v.id] : v.defaultValue) + '</b>' +
        (v.type === 'number' ? '<button class="btn-ghost-xs" data-dv="' + v.id + '" data-d="1">+1</button>' : '') +
        (v.type === 'bool' ? '<button class="btn-ghost-xs" data-dt="' + v.id + '">⇄</button>' : '') + '</div></div>').join('') + logHtml;
    document.getElementById('dbg-jump').onchange = (e) => iframe.contentWindow.postMessage({ type: 'RP_JUMP', sceneId: e.target.value }, '*');
    dbg.querySelectorAll('[data-dv]').forEach((b) => { b.onclick = () => iframe.contentWindow.postMessage({ type: 'RP_SET_VAR', varId: b.dataset.dv, value: (Number(vars[b.dataset.dv] || 0) + 1) }, '*'); });
    dbg.querySelectorAll('[data-dt]').forEach((b) => { b.onclick = () => iframe.contentWindow.postMessage({ type: 'RP_SET_VAR', varId: b.dataset.dt, value: !Boolean(vars[b.dataset.dt]) }, '*'); });
  }

  window.addEventListener('message', (ev) => {
    if (!ev.data || ev.data.type !== 'RP_DEBUG') return;
    S.lastDebugVars = ev.data.payload;
    renderDebugPanel(ev.data.payload);
  });

  // --- Native Callbacks ---
  window.RP_ON_MEDIA_ADDED = function (filename, origName) {
    if (window._rpPendingUploadCb) { const cb = window._rpPendingUploadCb; window._rpPendingUploadCb = null; cb(filename, { prettyName: origName || '' }); }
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
