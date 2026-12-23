/* RenPocket Studio v2.2 — JSON-Native Visual Novel Runtime (Inline IF Actions + Global Triggers + Locked Choices) */
(function () {
  'use strict';

  const E = window.RenPocketEngine;
  const elStage = document.getElementById('rp-stage');
  const elBgBack = document.getElementById('rp-bg-back');
  const elBgFront = document.getElementById('rp-bg-front');
  const elVideo = document.getElementById('rp-video');
  const elTint = document.getElementById('rp-tint');
  const elSprites = document.getElementById('rp-sprites');
  const elVisuals = document.getElementById('rp-visuals');
  const elSheets = document.getElementById('rp-sheets');
  const elParticles = document.getElementById('rp-particles');
  const elHotspots = document.getElementById('rp-hotspots');
  const elFlash = document.getElementById('rp-flash');
  const elHud = document.getElementById('rp-hud');
  const elToastBanner = document.getElementById('rp-toast-banner');
  const elSplash = document.getElementById('rp-splash');
  const elTitle = document.getElementById('rp-title');
  const elTitleCustom = document.getElementById('rp-title-custom');
  const elTitleDefault = document.getElementById('rp-title-default');
  const elTitleText = document.getElementById('rp-title-text');
  const elBtnStart = document.getElementById('rp-btn-start');
  const elBtnContinue = document.getElementById('rp-btn-continue');
  const elBtnLoad = document.getElementById('rp-btn-load');
  const elBtnGallery = document.getElementById('rp-btn-gallery');
  const elBtnOptions = document.getElementById('rp-btn-options');
  const elUI = document.getElementById('rp-ui');
  const elTimerWrap = document.getElementById('rp-timer-wrap');
  const elTimerBar = document.getElementById('rp-timer-bar');
  const elChoices = document.getElementById('rp-choices');
  const elNvl = document.getElementById('rp-nvl-box');
  const elDialog = document.getElementById('rp-dialog');
  const elAvatar = document.getElementById('rp-avatar');
  const elSpeaker = document.getElementById('rp-speaker');
  const elText = document.getElementById('rp-text');
  const elNextDot = document.getElementById('rp-next-dot');
  const elQuickbar = document.getElementById('rp-quickbar');
  const elUnhideBtn = document.getElementById('rp-unhide-btn');
  const elInputOverlay = document.getElementById('rp-input-overlay');
  const elInputPrompt = document.getElementById('rp-input-prompt');
  const elInputField = document.getElementById('rp-input-field');
  const elInputOk = document.getElementById('rp-input-ok');
  const elEnding = document.getElementById('rp-ending');
  const elEndBadge = document.getElementById('rp-end-badge');
  const elEndTitle = document.getElementById('rp-end-title');
  const elEndDesc = document.getElementById('rp-end-desc');
  const elModal = document.getElementById('rp-modal');
  const elModalTitle = document.getElementById('rp-modal-title');
  const elModalBody = document.getElementById('rp-modal-body');
  const elModalClose = document.getElementById('rp-modal-close');

  const st = {
    proj: null,
    assetBase: '',
    assetMap: {},
    mode: 'play', // 'play' | 'frame'
    vars: {},
    sprites: {},
    bgFile: '',
    bgFilter: 'none',
    visuals: [],
    sheetTimers: [],
    activeParticle: null,
    particleList: [],
    particleRaf: null,
    sceneId: '',
    sectionId: '',
    lineIdx: 0,
    nvlLines: [],
    history: [],
    snapshots: [],
    firedTriggers: [],
    firedHotspots: [],
    triggerLog: [],
    triggerDepth: 0,
    locks: { save: false, skip: false, back: false },
    autoMode: false,
    skipMode: false,
    uiHidden: false,
    typing: false,
    fullText: '',
    typeTimer: null,
    autoTimer: null,
    skipTimer: null,
    lineAutoTimer: null,
    choiceTimer: null,
    toastTimer: null,
    bgmAudio: null,
    bgmFile: '',
    sfxPersistAudio: null,
    sfxLineAudio: null,
    waitingFor: null,
    _pendingConds: [],
    _pendingJump: null,
    _pendingRand: null,
    _pendingEnding: null,
    _pendingTitle: false,
    _activeSpeakerId: '',
    settings: { textSpeed: 34, musicVol: 0.75, sfxVol: 0.85, autoDelay: 2200 }
  };

  function pid() { return (st.proj && st.proj.meta && st.proj.meta.id) || 'demo'; }
  function sKey(name) { return 'rpv2_' + pid() + '_' + name; }
  function resUrl(file) {
    if (!file) return '';
    if (/^(data:|https?:)/.test(file)) return file;
    if (st.assetMap[file]) return st.assetMap[file];
    return (st.assetBase || '') + file;
  }

  function showToastBanner(text) {
    if (!text || st.mode === 'frame') return;
    elToastBanner.textContent = E.interpolateText(text, st.proj, st.vars);
    elToastBanner.classList.remove('hidden');
    clearTimeout(st.toastTimer);
    st.toastTimer = setTimeout(() => elToastBanner.classList.add('hidden'), 2800);
  }

  function playStageAnim(animId) {
    if (!animId) return;
    const anim = ((st.proj.resources && st.proj.resources.animations) || []).find((x) => x.id === animId);
    if (!anim) return;
    elStage.classList.remove('anim-fade', 'anim-fadethru', 'anim-slidemask');
    void elStage.offsetWidth;
    if (anim.cssPreset === 'fade') elStage.classList.add('anim-fade');
    else if (anim.cssPreset === 'fadeThrough') elStage.classList.add('anim-fadethru');
    else if (anim.cssPreset === 'slideMask' || anim.cssPreset === 'move') elStage.classList.add('anim-slidemask');
  }

  function loadGlobalSettings() {
    try {
      const raw = localStorage.getItem('rpv2_global_prefs');
      if (raw) Object.assign(st.settings, JSON.parse(raw));
    } catch (_) {}
    if (st.proj && st.proj.settings && st.proj.settings.autoDelay) {
      st.settings.autoDelay = st.proj.settings.autoDelay;
    }
  }
  function saveGlobalSettings() {
    try { localStorage.setItem('rpv2_global_prefs', JSON.stringify(st.settings)); } catch (_) {}
    if (st.bgmAudio) st.bgmAudio.volume = st.settings.musicVol;
  }

  function applyProjectThemeAndFonts() {
    if (!st.proj || !st.proj.resources) return;
    const c = st.proj.resources.colors || {};
    const root = document.documentElement.style;
    if (c.bg) root.setProperty('--rp-bg', c.bg);
    if (c.panel) root.setProperty('--rp-panel', c.panel);
    if (c.border) root.setProperty('--rp-border', c.border);
    if (c.text) root.setProperty('--rp-text', c.text);
    if (c.muted) root.setProperty('--rp-muted', c.muted);
    if (c.accent) root.setProperty('--rp-accent', c.accent);
    if (c.choiceBg) root.setProperty('--rp-choice-bg', c.choiceBg);
    if (c.choiceBorder) root.setProperty('--rp-choice-border', c.choiceBorder);

    let styleEl = document.getElementById('rp-custom-fonts');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'rp-custom-fonts';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = (st.proj.resources.fonts || []).filter((f) => f.file).map((f) =>
      '@font-face{font-family:"' + f.family.replace(/"/g, '') + '";src:url("' + resUrl(f.file) + '");}'
    ).join('\n');

    const uiList = (st.proj.resources.images && st.proj.resources.images.UI) || [];
    const findUi = (nm) => { const f = uiList.find((x) => x.name === nm); return f ? resUrl(f.file) : ''; };
    const dlgSkin = findUi('dialogue_box');
    const nvlSkin = findUi('dialogue_box_nvl');
    if (dlgSkin) elDialog.style.backgroundImage = 'url("' + dlgSkin.replace(/"/g, '%22') + '")';
    if (nvlSkin) elNvl.style.backgroundImage = 'url("' + nvlSkin.replace(/"/g, '%22') + '")';

    renderQuickbar();
  }

  function renderQuickbar() {
    const btns = (st.proj && st.proj.settings && st.proj.settings.quickButtons) || ['back', 'skip', 'auto', 'save', 'option'];
    const labels = { back: 'Back', skip: 'Skip', auto: 'Auto', save: 'Save', load: 'Load', log: 'Log', option: 'Option', hide: 'Hide' };
    elQuickbar.innerHTML = '';
    btns.forEach((act) => {
      const b = document.createElement('button');
      b.dataset.act = act === 'option' ? 'menu' : act;
      b.textContent = labels[act] || act;
      if (act === 'skip') b.id = 'qb-skip';
      if (act === 'auto') b.id = 'qb-auto';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        handleQuickAction(b.dataset.act);
      });
      elQuickbar.appendChild(b);
    });
  }

  function handleQuickAction(act) {
    if (act === 'back') rollback();
    else if (act === 'skip' && !st.locks.skip) {
      st.skipMode = !st.skipMode; if (st.skipMode) st.autoMode = false;
      const qbSkip = document.getElementById('qb-skip'); const qbAuto = document.getElementById('qb-auto');
      if (qbSkip) qbSkip.classList.toggle('active', st.skipMode);
      if (qbAuto) qbAuto.classList.remove('active');
      if (st.skipMode) advance();
    } else if (act === 'auto') {
      st.autoMode = !st.autoMode; if (st.autoMode) st.skipMode = false;
      const qbSkip = document.getElementById('qb-skip'); const qbAuto = document.getElementById('qb-auto');
      if (qbAuto) qbAuto.classList.toggle('active', st.autoMode);
      if (qbSkip) qbSkip.classList.remove('active');
      if (st.autoMode && !st.typing) advance();
    } else if (act === 'save' && !st.locks.save) openModal('save');
    else if (act === 'load') openModal('load');
    else if (act === 'log') openModal('log');
    else if (act === 'hide') { st.uiHidden = true; elUI.classList.add('hidden'); elUnhideBtn.classList.remove('hidden'); }
    else if (act === 'menu') openModal('menu');
  }

  elUnhideBtn.onclick = (e) => { e.stopPropagation(); st.uiHidden = false; elUnhideBtn.classList.add('hidden'); elUI.classList.remove('hidden'); };

  function getTextStyleCss(styleId) {
    const list = (st.proj && st.proj.resources && st.proj.resources.textStyles) || [];
    const ts = list.find((x) => x.id === styleId);
    if (!ts) return {};
    const fnt = ((st.proj.resources && st.proj.resources.fonts) || []).find((f) => f.id === ts.fontId);
    return {
      fontFamily: fnt ? fnt.family : '',
      fontSize: ts.fontSize ? Math.max(12, Math.round(ts.fontSize * 0.72)) + 'px' : '',
      lineHeight: ts.lineHeight || '',
      color: ts.color || '',
      fontWeight: ts.bold ? '700' : '400',
      fontStyle: ts.italic ? 'italic' : 'normal',
      textAlign: ts.align || 'left',
      textDecoration: ts.underline ? 'underline' : 'none',
      textShadow: ts.shadow ? '0 2px 6px rgba(0,0,0,0.8)' : 'none'
    };
  }

  function applyLayoutToDialogue(lay) {
    if (!lay) return;
    const isNvl = lay.type === 'nvl';
    const boxEl = (lay.elements || []).find((e) => e.type === 'image' || e.type === 'panel');
    const txtEl = (lay.elements || []).find((e) => e.type === 'text');
    const targetBox = isNvl ? elNvl : elDialog;
    if (boxEl) {
      targetBox.style.opacity = String(boxEl.opacity == null ? 1 : boxEl.opacity);
      if (boxEl.bgColor) targetBox.style.backgroundColor = boxEl.bgColor;
      if (boxEl.borderRadius != null) targetBox.style.borderRadius = boxEl.borderRadius + 'px';
      if (boxEl.borderColor) targetBox.style.borderColor = boxEl.borderColor;
      if (boxEl.borderWidth != null) targetBox.style.borderWidth = boxEl.borderWidth + 'px';
      if (boxEl.borderWidth > 0) targetBox.style.borderStyle = 'solid';
      if (boxEl.padding != null) targetBox.style.padding = boxEl.padding + 'px';
      if (boxEl.src) targetBox.style.backgroundImage = 'url("' + resUrl(boxEl.src).replace(/"/g, '%22') + '")';
    }
    if (txtEl) {
      const css = getTextStyleCss(txtEl.textStyleId);
      const tTarget = isNvl ? elNvl : elText;
      Object.keys(css).forEach((k) => { if (css[k]) tTarget.style[k] = css[k]; });
      if (txtEl.color) tTarget.style.color = txtEl.color;
      if (txtEl.fontSize) tTarget.style.fontSize = Math.max(12, Math.round(txtEl.fontSize * 0.72)) + 'px';
      if (txtEl.align) tTarget.style.textAlign = txtEl.align;
      if (txtEl.bold != null) tTarget.style.fontWeight = txtEl.bold ? '700' : '400';
      if (txtEl.italic != null) tTarget.style.fontStyle = txtEl.italic ? 'italic' : 'normal';
    }
  }

  function guessTitleAction(el) {
    if (el.action && el.action !== 'none') return el.action;
    const k = String(el.text || el.name || '').trim().toLowerCase();
    if (/^(начать|start|start button|play)$/.test(k)) return 'start';
    if (/^(продолжить|continue)$/.test(k)) return 'continue';
    if (/^(загрузить|load|load button)$/.test(k)) return 'load';
    if (/^(галерея|gallery|gallery button)$/.test(k)) return 'gallery';
    if (/^(настройки|options|options button|settings)$/.test(k)) return 'options';
    return '';
  }

  function renderTitleScreenLayout() {
    const lay = ((st.proj.resources && st.proj.resources.layouts) || []).find((l) => l.id === 'lay_title' || l.type === 'title');
    if (lay && lay.elements && lay.elements.length && lay.useCustomRuntime !== false) {
      elTitleDefault.classList.add('hidden');
      elTitleCustom.classList.remove('hidden');
      elTitleCustom.innerHTML = '';
      const rw = (st.proj.meta && st.proj.meta.width) || 1920;
      const rh = (st.proj.meta && st.proj.meta.height) || 1080;
      const sw = elStage.clientWidth || window.innerWidth || 800;
      const scale = Math.max(0.28, Math.min(1.2, sw / rw));

      // Clear meta.cover rooftop if layout defines its own full background image or previewBg!
      const bgImgEl = lay.elements.find((e) => e.visible !== false && e.type === 'image' && e.src && (e.id === 'et_bg' || (e.w || 0) >= rw * 0.8));
      if (bgImgEl) applyBg('', 'none', 'none');
      else if (lay.previewBg) applyBg(lay.previewBg, 'none', 'none');

      const renderEl = (el, parent) => {
        if (el.visible === false) return;
        let node;
        if (el.type === 'container') {
          node = document.createElement('div');
          node.style.display = 'flex';
          node.style.flexDirection = el.direction === 'row' ? 'row' : 'column';
          node.style.gap = Math.max(4, Math.round((el.gap || 10) * scale)) + 'px';
          node.style.alignItems = el.alignItems || 'center';
          node.style.justifyContent = el.justify || 'center';
        } else if (el.type === 'image') {
          node = document.createElement('img');
          node.src = resUrl(el.src);
          node.style.objectFit = el.objectFit || (el.id === 'et_bg' ? 'cover' : 'contain');
          node.style.pointerEvents = 'none';
        } else if (el.type === 'button' || el.type === 'text') {
          const act = guessTitleAction(el);
          const isBtn = Boolean(act) || el.type === 'button';
          node = document.createElement(isBtn ? 'button' : 'div');
          node.textContent = el.text || el.name;
          if (isBtn) {
            node.style.cursor = 'pointer';
            node.style.background = el.bgColor || 'transparent';
            node.style.border = el.borderWidth ? (el.borderWidth + 'px solid ' + (el.borderColor || '#555')) : '0';
            node.style.textShadow = '0 2px 8px rgba(0,0,0,0.85)';
            node.style.letterSpacing = '0.08em';
            node.style.padding = Math.max(4, Math.round((el.padding || 8) * scale)) + 'px ' + Math.max(10, Math.round((el.padding || 16) * scale * 1.4)) + 'px';
            if (act === 'continue' && Object.keys(getSaves()).length === 0) node.classList.add('hidden');
            node.onclick = () => runLayoutAction(act || 'start', el.targetSceneId);
          }
          const css = getTextStyleCss(el.textStyleId);
          Object.keys(css).forEach((k) => { if (css[k]) node.style[k] = css[k]; });
          if (el.color) node.style.color = el.color;
          if (el.fontSize) node.style.fontSize = Math.max(13, Math.round(el.fontSize * Math.max(0.55, scale))) + 'px';
          if (el.align) node.style.textAlign = el.align;
          if (el.bold) node.style.fontWeight = '700';
          if (el.italic) node.style.fontStyle = 'italic';
        } else {
          node = document.createElement('div');
        }
        if (parent === elTitleCustom) {
          node.style.position = 'absolute';
          const ex = el.x != null ? el.x : rw / 2;
          const ey = el.y != null ? el.y : rh / 2;
          node.style.left = (ex / rw * 100) + '%';
          node.style.top = (ey / rh * 100) + '%';
          node.style.transform = 'translate(-50%,-50%) rotate(' + (el.rotation || 0) + 'deg)';
        }
        if (el.wMode === 'fixed' && el.w) node.style.width = (el.w / rw * 100) + '%';
        if (el.hMode === 'fixed' && el.h) node.style.height = (el.h / rh * 100) + '%';
        if (el.bgColor && el.type !== 'button') node.style.background = el.bgColor;
        if (el.borderRadius != null) node.style.borderRadius = el.borderRadius + 'px';
        if (el.borderWidth && el.type !== 'button') node.style.border = el.borderWidth + 'px solid ' + (el.borderColor || '#555');
        if (el.padding != null && el.type !== 'button') node.style.padding = Math.max(2, Math.round(el.padding * scale)) + 'px';
        node.style.opacity = String(el.opacity == null ? 1 : el.opacity);
        parent.appendChild(node);
        (el.children || []).forEach((ch) => renderEl(ch, node));
      };
      lay.elements.forEach((el) => renderEl(el, elTitleCustom));
      return;
    }
    elTitleCustom.classList.add('hidden');
    elTitleDefault.classList.remove('hidden');
    elTitleText.textContent = (st.proj.meta && st.proj.meta.title) || 'Визуальная новелла';
    elBtnContinue.classList.toggle('hidden', Object.keys(getSaves()).length === 0);
  }

  function runLayoutAction(action, targetSceneId) {
    if (action === 'start') {
      initVariables(); st.sprites = {}; st.firedTriggers = []; st.firedHotspots = []; st.triggerLog = [];
      goScene(getScene('sc_prologue') ? 'sc_prologue' : (st.proj.scenes[0] && st.proj.scenes[0].id));
    } else if (action === 'continue') { const keys = Object.keys(getSaves()).sort(); if (keys.length) loadSave(keys[keys.length - 1]); }
    else if (action === 'load') openModal('load');
    else if (action === 'save') openModal('save');
    else if (action === 'gallery') openModal('gallery');
    else if (action === 'options') openModal('menu');
    else if (action === 'title') goScene('sc_title');
    else if (action === 'jump' && targetSceneId) goScene(targetSceneId);
  }

  function initVariables() {
    st.vars = {};
    const vars = (st.proj && st.proj.variables) || [];
    let dev = {}, acc = {};
    try { dev = JSON.parse(localStorage.getItem(sKey('scope_device')) || '{}'); } catch (_) {}
    try { acc = JSON.parse(localStorage.getItem(sKey('scope_account')) || '{}'); } catch (_) {}
    vars.forEach((v) => {
      if (v.scope === 'device' && Object.prototype.hasOwnProperty.call(dev, v.id)) st.vars[v.id] = dev[v.id];
      else if (v.scope === 'account' && Object.prototype.hasOwnProperty.call(acc, v.id)) st.vars[v.id] = acc[v.id];
      else st.vars[v.id] = v.defaultValue;
    });
    recomputeVars();
  }

  function persistScopedVar(v) {
    if (!v || (v.scope !== 'device' && v.scope !== 'account')) return;
    const key = sKey('scope_' + v.scope);
    try {
      const bag = JSON.parse(localStorage.getItem(key) || '{}');
      bag[v.id] = st.vars[v.id];
      localStorage.setItem(key, JSON.stringify(bag));
    } catch (_) {}
  }

  function recomputeVars() {
    const vars = (st.proj && st.proj.variables) || [];
    const byName = {};
    vars.forEach((v) => { byName[v.name] = st.vars[v.id]; byName[v.id] = st.vars[v.id]; });
    vars.forEach((v) => {
      if (v.computed && v.formula) {
        const val = E.safeEval(v.formula, byName);
        if (val !== null) { st.vars[v.id] = val; byName[v.name] = val; }
      }
    });
    renderHud();
  }

  function applyMutation(varId, op, rawVal, silentTriggers) {
    const v = E.getVarById(st.proj, varId);
    if (!v) return;
    const prev = st.vars[v.id];
    if (v.type === 'number') {
      const n = Number(rawVal) || 0; const cn = Number(prev) || 0;
      if (op === '+=') st.vars[v.id] = cn + n;
      else if (op === '-=') st.vars[v.id] = cn - n;
      else if (op === '*=') st.vars[v.id] = cn * n;
      else if (op === '/=') st.vars[v.id] = n === 0 ? 0 : cn / n;
      else st.vars[v.id] = n;
    } else if (v.type === 'bool') {
      if (op === 'toggle') st.vars[v.id] = !Boolean(prev);
      else st.vars[v.id] = (rawVal === true || rawVal === 'true' || rawVal === '1' || rawVal === 'Да');
    } else {
      if (op === '+=') st.vars[v.id] = String(prev || '') + String(rawVal || '');
      else st.vars[v.id] = String(rawVal == null ? '' : rawVal);
    }
    persistScopedVar(v);
    recomputeVars();
    if (!silentTriggers && st.mode === 'play' && prev !== st.vars[v.id]) {
      fireTriggers('varChanged', { varId: v.id });
    }
  }

  function renderHud() {
    if (!st.proj || !st.proj.meta || st.mode === 'frame' || !elTitle.classList.contains('hidden')) {
      elHud.classList.add('hidden'); return;
    }
    const ids = st.proj.meta.showHudVars || [];
    if (!ids.length) { elHud.classList.add('hidden'); return; }
    elHud.innerHTML = ids.map((id) => {
      const v = E.getVarById(st.proj, id);
      if (!v) return '';
      return '<div class="rp-hud-pill">' + E.escapeHtml(v.name) + ': ' + E.escapeHtml(st.vars[v.id]) + '</div>';
    }).join('');
    elHud.classList.remove('hidden');
  }

  function findTransform(act) {
    if (act.transformMode === 'manual' && act.transform) return act.transform;
    const list = (st.proj.resources && st.proj.resources.transforms) || [];
    return list.find((t) => t.id === act.transformId) || { x: 960, y: 1080, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 1, rotation: 0 };
  }

  function applyBg(file, filter, anim) {
    st.bgFile = file; st.bgFilter = filter || 'none';
    const url = resUrl(file);
    elBgBack.style.backgroundImage = elBgFront.style.backgroundImage;
    elBgFront.className = 'rp-bg' + (st.bgFilter !== 'none' ? ' filter-' + st.bgFilter : '');
    if (anim === 'fade' || anim === 'fadeThrough') {
      elBgFront.style.transition = 'none'; elBgFront.style.opacity = '0';
      elBgFront.style.backgroundImage = url ? 'url("' + url.replace(/"/g, '%22') + '")' : 'none';
      void elBgFront.offsetWidth;
      elBgFront.style.transition = 'opacity 0.45s ease'; elBgFront.style.opacity = '1';
    } else {
      elBgFront.style.backgroundImage = url ? 'url("' + url.replace(/"/g, '%22') + '")' : 'none';
      elBgFront.style.opacity = '1';
    }
  }

  function renderSprites(activeCharId) {
    const existing = {};
    Array.from(elSprites.children).forEach((el) => { existing[el.dataset.slot] = el; });
    Object.keys(existing).forEach((slot) => { if (!st.sprites[slot]) existing[slot].remove(); });
    const keys = Object.keys(st.sprites);
    const autoDim = st.proj && st.proj.meta && st.proj.meta.autoDimSpeakers;
    const autoBounce = st.proj && st.proj.meta && st.proj.meta.autoSpeakBounce;
    const rw = (st.proj && st.proj.meta && st.proj.meta.width) || 1920;
    const rh = (st.proj && st.proj.meta && st.proj.meta.height) || 1080;
    keys.forEach((slot) => {
      const sp = st.sprites[slot]; let el = existing[slot];
      if (!el) { el = document.createElement('img'); el.className = 'rp-sprite'; el.dataset.slot = slot; elSprites.appendChild(el); }
      const url = resUrl(sp.file);
      if (el.getAttribute('src') !== url) el.src = url;
      const tr = sp.tr || { x: rw / 2, y: rh, scaleX: 1, scaleY: 1, rotation: 0 };
      const leftPct = Math.max(8, Math.min(92, (Number(tr.x || rw / 2) / rw) * 100));
      el.style.left = leftPct + '%';
      el.style.transform = 'translateX(-50%) scale(' + (tr.scaleX || 1) + ',' + (tr.scaleY || 1) + ') rotate(' + (tr.rotation || 0) + 'deg)';
      const isSpeaker = activeCharId && sp.charId === activeCharId;
      el.classList.toggle('dim', Boolean(autoDim && activeCharId && keys.length > 1 && !isSpeaker));
      if (autoBounce && isSpeaker && st.mode === 'play') { el.classList.remove('bounce'); void el.offsetWidth; el.classList.add('bounce'); }
    });
  }

  function renderVisuals() {
    elVisuals.innerHTML = '';
    const rw = (st.proj && st.proj.meta && st.proj.meta.width) || 1920;
    const rh = (st.proj && st.proj.meta && st.proj.meta.height) || 1080;
    st.visuals.forEach((it) => {
      if (!it.file) return;
      const im = document.createElement('img'); im.className = 'rp-visual-item'; im.src = resUrl(it.file);
      const tr = ((st.proj.resources && st.proj.resources.transforms) || []).find((t) => t.id === it.transformId) || { x: rw / 2, y: rh / 2 };
      im.style.left = (tr.x / rw * 100) + '%'; im.style.top = (tr.y / rh * 100) + '%';
      im.style.opacity = String(it.opacity == null ? 1 : it.opacity);
      im.style.transform = 'translate(-50%,-50%) scale(' + (it.scale || 1) + ') rotate(' + (it.rotation || 0) + 'deg)';
      elVisuals.appendChild(im);
    });
  }

  function stopSheets() { st.sheetTimers.forEach((t) => clearInterval(t)); st.sheetTimers = []; elSheets.innerHTML = ''; }
  function playSpriteSheet(sheetId, xPct, yPct, sizePx) {
    const ss = ((st.proj.resources && st.proj.resources.spriteSheets) || []).find((s) => s.id === sheetId);
    if (!ss || !ss.file) return;
    const rows = Math.max(1, ss.rows || 1), cols = Math.max(1, ss.cols || 1), total = rows * cols;
    const div = document.createElement('div'); div.className = 'rp-sheet-anim';
    div.style.left = (xPct || 50) + '%'; div.style.top = (yPct || 50) + '%';
    div.style.width = (sizePx || 120) + 'px'; div.style.height = (sizePx || 120) + 'px';
    div.style.backgroundImage = 'url("' + resUrl(ss.file).replace(/"/g, '%22') + '")';
    div.style.backgroundSize = (cols * 100) + '% ' + (rows * 100) + '%';
    elSheets.appendChild(div);
    let idx = 0;
    const timer = setInterval(() => {
      const r = Math.floor(idx / cols), c = idx % cols;
      div.style.backgroundPosition = (cols > 1 ? (c / (cols - 1) * 100) : 0) + '% ' + (rows > 1 ? (r / (rows - 1) * 100) : 0) + '%';
      idx++; if (idx >= total) { if (ss.loop !== false) idx = 0; else clearInterval(timer); }
    }, Math.max(40, Math.round(1000 / Math.max(1, ss.fps || 8))));
    st.sheetTimers.push(timer);
  }

  function stopParticles() {
    if (st.particleRaf) cancelAnimationFrame(st.particleRaf);
    st.particleRaf = null; st.activeParticle = null;
    const ctx = elParticles.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, elParticles.width, elParticles.height);
  }
  function resizeParticles() { elParticles.width = elStage.clientWidth || 640; elParticles.height = elStage.clientHeight || 360; }
  window.addEventListener('resize', () => { resizeParticles(); if (st.proj && !elTitle.classList.contains('hidden')) renderTitleScreenLayout(); });

  function startParticles(preset) {
    stopParticles(); if (!preset) return;
    st.activeParticle = preset; resizeParticles();
    const count = Math.min(100, preset.density || 30);
    st.particleList = [];
    for (let i = 0; i < count; i++) {
      st.particleList.push({ x: Math.random() * elParticles.width, y: Math.random() * elParticles.height, r: (preset.size || 3) * (0.6 + Math.random() * 0.8), vx: (preset.kind === 'rain' ? -0.6 : (Math.random() - 0.5) * 0.45), vy: (preset.speed || 0.7) * (0.7 + Math.random() * 0.7), a: 0.25 + Math.random() * 0.55 });
    }
    const ctx = elParticles.getContext('2d');
    function tick() {
      if (!st.activeParticle) return;
      ctx.clearRect(0, 0, elParticles.width, elParticles.height);
      st.particleList.forEach((p) => {
        p.x += p.vx; p.y += (preset.kind === 'sparks' || preset.kind === 'dust' ? -p.vy * 0.45 : p.vy);
        if (p.y > elParticles.height + 10) { p.y = -6; p.x = Math.random() * elParticles.width; }
        if (p.y < -10) { p.y = elParticles.height + 6; p.x = Math.random() * elParticles.width; }
        if (p.x < -10) p.x = elParticles.width + 6;
        if (p.x > elParticles.width + 10) p.x = -6;
        ctx.globalAlpha = p.a; ctx.fillStyle = preset.color || '#EAEAEA';
        if (preset.kind === 'rain') ctx.fillRect(p.x, p.y, 1.5, p.r * 5);
        else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
      });
      st.particleRaf = requestAnimationFrame(tick);
    }
    tick();
  }

  function unlockGallery(key, title, img) {
    try {
      const g = JSON.parse(localStorage.getItem(sKey('gallery')) || '{}');
      g[key] = { title, img, unlockedAt: Date.now() };
      localStorage.setItem(sKey('gallery'), JSON.stringify(g));
    } catch (_) {}
  }

  function getScene(id) { return (st.proj && st.proj.scenes || []).find((s) => s.id === id) || null; }
  function getSection(sc, secId) { return sc ? ((sc.sections || []).find((x) => x.id === secId) || (sc.sections || [])[0] || null) : null; }

  function clearTimers() {
    clearInterval(st.typeTimer); st.typeTimer = null;
    clearTimeout(st.autoTimer); st.autoTimer = null;
    clearTimeout(st.skipTimer); st.skipTimer = null;
    clearTimeout(st.lineAutoTimer); st.lineAutoTimer = null;
    clearInterval(st.choiceTimer); st.choiceTimer = null;
    elTimerWrap.classList.add('hidden');
  }

  function playSfx(file, vol, loop, persist) {
    if (!file || st.mode === 'frame') return;
    if (st.sfxLineAudio) { try { st.sfxLineAudio.pause(); } catch (_) {} st.sfxLineAudio = null; }
    const a = new Audio(resUrl(file));
    a.loop = Boolean(loop);
    a.volume = Math.max(0, Math.min(1, ((vol == null ? 100 : vol) / 100) * st.settings.sfxVol));
    if (persist) { if (st.sfxPersistAudio) { try { st.sfxPersistAudio.pause(); } catch (_) {} } st.sfxPersistAudio = a; }
    else st.sfxLineAudio = a;
    a.play().catch(() => {});
  }

  function playBgm(file, vol, loop, stop, effectId) {
    if (st.mode === 'frame') return;
    const eff = ((st.proj.resources && st.proj.resources.audioEffects) || []).find((x) => x.id === effectId);
    if (stop || !file) {
      if (st.bgmAudio) {
        if (eff && eff.fromVol > eff.toVol && eff.duration > 0) {
          const old = st.bgmAudio; const stepMs = 40; const steps = Math.max(1, eff.duration / stepMs); let s = 0;
          const fadeT = setInterval(() => { s++; old.volume = Math.max(0, old.volume * (1 - s / steps)); if (s >= steps) { clearInterval(fadeT); old.pause(); } }, stepMs);
        } else { try { st.bgmAudio.pause(); } catch (_) {} }
        st.bgmAudio = null; st.bgmFile = '';
      }
      return;
    }
    if (st.bgmAudio && st.bgmFile === file) return;
    if (st.bgmAudio) { try { st.bgmAudio.pause(); } catch (_) {} }
    const a = new Audio(resUrl(file)); a.loop = loop !== false;
    const targetVol = Math.max(0, Math.min(1, ((vol == null ? 80 : vol) / 100) * st.settings.musicVol));
    if (eff && eff.fromVol === 0 && eff.duration > 0) {
      a.volume = 0; let cur = 0; const steps = Math.max(1, eff.duration / 40);
      const t = setInterval(() => { cur++; a.volume = Math.min(targetVol, targetVol * (cur / steps)); if (cur >= steps) clearInterval(t); }, 40);
    } else a.volume = targetVol;
    st.bgmAudio = a; st.bgmFile = file; a.play().catch(() => {});
  }

  function applyScreen(act) {
    if (act.mode === 'flash') {
      elFlash.style.transition = 'none'; elFlash.style.opacity = '0.9';
      void elFlash.offsetWidth;
      elFlash.style.transition = 'opacity 0.45s ease'; elFlash.style.opacity = '0';
    } else if (act.mode === 'shake') { elStage.classList.remove('shake'); void elStage.offsetWidth; elStage.classList.add('shake'); }
    else if (act.mode === 'fadeBlack') elTint.style.background = 'rgba(0,0,0,0.92)';
    else if (act.mode === 'fadeWhite') elTint.style.background = 'rgba(255,255,255,0.88)';
    else if (act.mode === 'tint') elTint.style.background = act.color || 'rgba(0,0,0,0.28)';
    else if (act.mode === 'none') elTint.style.background = 'transparent';
  }

  // ===== v2.2 REUSABLE SUB-ACTION EXECUTOR (used by Condition IF/ELSE branches AND Global Triggers!) =====
  function executeSubAction(sa, deferJumpTarget) {
    if (!sa || !sa.type) return null;
    if (sa.type === 'varSet') {
      if (st.mode === 'play') applyMutation(sa.varId, sa.op || '=', sa.value, false);
    } else if (sa.type === 'char') {
      const slot = sa.slot || sa.charId || 'ch';
      if (sa.remove) delete st.sprites[slot];
      else if (sa.file) st.sprites[slot] = { charId: sa.charId, file: sa.file, tr: findTransform(sa) };
      renderSprites(st._activeSpeakerId);
    } else if (sa.type === 'bg') {
      if (sa.file) {
        const anim = ((st.proj.resources && st.proj.resources.animations) || []).find((x) => x.id === sa.animId);
        applyBg(sa.file, sa.filter || 'none', anim ? anim.cssPreset : 'none');
      }
    } else if (sa.type === 'bgm') {
      playBgm(sa.file, sa.volume, sa.loop, sa.stop, sa.effectId);
    } else if (sa.type === 'sfx') {
      playSfx(sa.file, sa.volume, sa.loop, sa.applyMode === 'persist');
    } else if (sa.type === 'voice') {
      playSfx(sa.file, sa.volume, false, false);
    } else if (sa.type === 'particles') {
      if (sa.enabled === false) stopParticles();
      else {
        const p = ((st.proj.resources && st.proj.resources.particles) || []).find((x) => x.id === sa.presetId);
        startParticles(p);
      }
    } else if (sa.type === 'screen') {
      applyScreen(sa);
    } else if (sa.type === 'toast') {
      showToastBanner(sa.text || '');
    } else if (sa.type === 'unlock') {
      if (st.mode === 'play' && (sa.key || sa.title)) {
        unlockGallery(sa.key || ('ach_' + sa.title), sa.title || sa.key, sa.img || st.bgFile);
      }
    } else if (sa.type === 'control') {
      if (sa.cmd === 'lockSave') st.locks.save = true;
      else if (sa.cmd === 'unlockSave') st.locks.save = false;
      else if (sa.cmd === 'lockSkip') st.locks.skip = true;
      else if (sa.cmd === 'unlockSkip') st.locks.skip = false;
      else if (sa.cmd === 'lockBack') st.locks.back = true;
      else if (sa.cmd === 'unlockBack') st.locks.back = false;
      else if (sa.cmd === 'gallery' && st.mode === 'play') openModal('gallery');
      else if (sa.cmd === 'title' && st.mode === 'play') return { jumpSceneId: 'sc_title' };
    } else if (sa.type === 'jump' && sa.sceneId) {
      if (deferJumpTarget) return { sceneId: sa.sceneId, sectionId: sa.sectionId || '' };
      if (st.mode === 'play') return { sceneId: sa.sceneId, sectionId: sa.sectionId || '' };
    }
    return null;
  }

  // ===== v2.2 GLOBAL TRIGGERS (recursion-safe!) =====
  function fireTriggers(eventName, info) {
    if (st.mode !== 'play' || !st.proj) return;
    if (st.triggerDepth >= 5) return;
    const triggers = st.proj.triggers || [];
    if (!triggers.length) return;
    st.triggerDepth += 1;
    let pendingJump = null;
    try {
      for (const tr of triggers) {
        if (!tr || tr.enabled === false) continue;
        if (tr.once && st.firedTriggers.includes(tr.id)) continue;
        const ev = tr.event || 'varChanged';
        if (ev === 'varChanged' && eventName !== 'varChanged' && eventName !== 'conditionMet') continue;
        if (ev === 'varChanged' && tr.watchVarId && info && info.varId && tr.watchVarId !== info.varId) continue;
        if (ev === 'sceneEnter' && eventName !== 'sceneEnter') continue;
        if (ev === 'sceneEnter' && tr.sceneId && info && info.sceneId && tr.sceneId !== info.sceneId) continue;
        if (ev === 'conditionMet' && eventName !== 'varChanged' && eventName !== 'sceneEnter' && eventName !== 'conditionMet') continue;

        const rules = tr.rules || [];
        if (!E.evalRules(rules, tr.logic || 'AND', st.vars)) continue;

        if (tr.once) st.firedTriggers.push(tr.id);
        st.triggerLog.unshift({ name: tr.name, event: eventName, time: new Date().toLocaleTimeString('ru-RU') });
        if (st.triggerLog.length > 20) st.triggerLog.pop();

        for (const sa of (tr.actions || [])) {
          const j = executeSubAction(sa, true);
          if (j && j.sceneId) pendingJump = j;
        }
      }
    } finally {
      st.triggerDepth -= 1;
    }
    notifyDebug();
    if (pendingJump && pendingJump.sceneId && st.triggerDepth === 0) {
      setTimeout(() => { if (st.mode === 'play') goScene(pendingJump.sceneId, pendingJump.sectionId); }, 10);
    }
  }

  function notifyDebug() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: 'RP_DEBUG',
          payload: {
            sceneId: st.sceneId, sectionId: st.sectionId, lineIdx: st.lineIdx,
            vars: st.vars, triggerLog: st.triggerLog, firedTriggers: st.firedTriggers
          }
        }, '*');
      }
    } catch (_) {}
  }

  function runConditionAction(a) {
    const rules = E.getConditionRules(a);
    const ok = E.evalRules(rules, a.logic || 'AND', st.vars);
    const branchActions = ok ? (a.thenActions || []) : (a.elseActions || []);
    let jumpTarget = null;
    for (const sa of branchActions) {
      const res = executeSubAction(sa, true);
      if (res && res.sceneId) jumpTarget = res;
      if (res && res.jumpSceneId) jumpTarget = { sceneId: res.jumpSceneId, sectionId: '' };
    }
    if (!jumpTarget) {
      const sId = ok ? a.thenSceneId : a.elseSceneId;
      const secId = ok ? a.thenSectionId : a.elseSectionId;
      if (sId) jumpTarget = { sceneId: sId, sectionId: secId || '' };
    }
    return jumpTarget;
  }

  function executeLineVisuals(line) {
    st._activeSpeakerId = line.speakerId || '';
    const flags = { choiceAct: null, inputAct: null, condsAdvance: [], jumpAct: null, randAct: null, ctrlAct: null, transAct: null };
    (line.actions || []).forEach((a) => {
      if (a.type === 'bg') {
        const anim = ((st.proj.resources && st.proj.resources.animations) || []).find((x) => x.id === a.animId);
        applyBg(a.file, a.filter || 'none', anim ? anim.cssPreset : 'none');
        if (a.galleryCg && a.file && st.mode === 'play') unlockGallery('cg_' + a.file, a.file, a.file);
      } else if (a.type === 'char') {
        const slot = a.slot || a.charId || 'ch';
        if (a.remove) delete st.sprites[slot];
        else st.sprites[slot] = { charId: a.charId, file: a.file, tr: findTransform(a) };
      } else if (a.type === 'visuals') { st.visuals = a.items || []; renderVisuals(); }
      else if (a.type === 'spriteSheet') { stopSheets(); if (a.sheetId) playSpriteSheet(a.sheetId, a.xPct || 50, a.yPct || 50, a.sizePx || 120); }
      else if (a.type === 'hotspots') renderHotspots(a.items || []);
      else if (a.type === 'particles') {
        if (a.enabled === false) stopParticles();
        else startParticles(((st.proj.resources && st.proj.resources.particles) || []).find((x) => x.id === a.presetId));
      } else if (a.type === 'video') {
        if (a.file) { elVideo.src = resUrl(a.file); elVideo.loop = Boolean(a.loop); elVideo.classList.remove('hidden'); if (st.mode === 'play') elVideo.play().catch(() => {}); }
        else { elVideo.pause(); elVideo.classList.add('hidden'); }
      } else if (a.type === 'bgm') playBgm(a.file, a.volume, a.loop, a.stop, a.effectId);
      else if (a.type === 'sfx') playSfx(a.file, a.volume, a.loop, a.applyMode === 'persist');
      else if (a.type === 'voice') playSfx(a.file, a.volume, false, false);
      else if (a.type === 'screen') applyScreen(a);
      else if (a.type === 'varSet' && st.mode === 'play') applyMutation(a.varId, a.op || '=', a.value, false);
      else if (a.type === 'condition') {
        const timing = a.execWhen || (a.thenActions || a.elseActions ? 'enter' : 'advance');
        if (timing === 'enter') {
          const jt = runConditionAction(a);
          if (jt && st.mode === 'play') flags.jumpAct = jt;
        } else {
          flags.condsAdvance.push(a);
        }
      } else if (a.type === 'choice') flags.choiceAct = a;
      else if (a.type === 'textInput') flags.inputAct = a;
      else if (a.type === 'random') flags.randAct = a;
      else if (a.type === 'jump') flags.jumpAct = a;
      else if (a.type === 'control') flags.ctrlAct = a;
      else if (a.type === 'transition') flags.transAct = a;
    });
    renderSprites(line.speakerId);
    return flags;
  }

  function renderHotspots(items) {
    elHotspots.innerHTML = '';
    items.forEach((h) => {
      if (h.once && st.mode === 'play' && st.firedHotspots.includes(h.id)) return;
      const div = document.createElement('div');
      div.className = 'rp-hotspot' + (st.mode === 'frame' ? ' debug' : '');
      div.style.left = (h.x || 10) + '%'; div.style.top = (h.y || 10) + '%';
      div.style.width = (h.w || 18) + '%'; div.style.height = (h.h || 18) + '%';
      div.title = h.tooltip || h.name || '';
      div.onclick = (e) => {
        e.stopPropagation();
        if (st.mode !== 'play') return;
        if (h.once) { st.firedHotspots.push(h.id); div.remove(); }
        if (h.tooltip) showToastBanner(h.tooltip);
        (h.mutations || []).forEach((m) => applyMutation(m.varId, m.op || '=', m.value, false));
        if (h.targetSceneId) goScene(h.targetSceneId, h.targetSectionId || '');
      };
      elHotspots.appendChild(div);
    });
  }

  function goScene(sceneId, sectionId, lineIndex) {
    clearTimers();
    const sc = getScene(sceneId); if (!sc) return;
    st.sceneId = sc.id;
    if (sc.type === 'system_splash') {
      elTitle.classList.add('hidden'); elUI.classList.add('hidden'); elEnding.classList.add('hidden');
      elSplash.classList.remove('hidden');
      if (st.mode === 'play') setTimeout(() => { elSplash.classList.add('hidden'); goScene(sc.nextSceneId || 'sc_title'); }, 1100);
      return;
    }
    if (sc.type === 'system_title') {
      elSplash.classList.add('hidden'); elUI.classList.add('hidden'); elEnding.classList.add('hidden'); elHud.classList.add('hidden');
      applyBg((st.proj.meta && st.proj.meta.cover) || 'demo_bg_rooftop.png', 'none', 'none');
      st.sprites = {}; renderSprites('');
      renderTitleScreenLayout();
      elTitle.classList.remove('hidden');
      return;
    }
    elSplash.classList.add('hidden'); elTitle.classList.add('hidden'); elEnding.classList.add('hidden');
    if (!st.uiHidden) elUI.classList.remove('hidden');
    const sec = getSection(sc, sectionId); if (!sec) return;
    st.sectionId = sec.id; st.lineIdx = lineIndex || 0; st.nvlLines = [];
    if (st.mode === 'play') fireTriggers('sceneEnter', { sceneId: sc.id, sectionId: sec.id });
    renderCurrentLine();
  }

  function renderCurrentLine() {
    clearTimers();
    const sc = getScene(st.sceneId); const sec = getSection(sc, st.sectionId);
    if (!sc || !sec) return;
    const lines = sec.lines || [];
    if (st.lineIdx >= lines.length) {
      if (sc.isEnding) { showEnding(sc); return; }
      if (sc.nextSceneId) { goScene(sc.nextSceneId, sc.nextSectionId); return; }
      goScene('sc_title'); return;
    }
    const line = lines[st.lineIdx];
    const flags = executeLineVisuals(line);
    notifyDebug();

    const ch = (st.proj.characters || []).find((c) => c.id === line.speakerId);
    const speakerName = line.useCustomName ? line.customName : (ch ? ch.name : '');
    if (speakerName) {
      elSpeaker.textContent = speakerName; elSpeaker.style.color = (ch && ch.color) || 'var(--rp-accent)';
      elSpeaker.classList.remove('hidden');
    } else elSpeaker.classList.add('hidden');

    const lay = ((st.proj.resources && st.proj.resources.layouts) || []).find((l) => l.id === (line.layoutId || sc.layoutId));
    const isNvl = lay && lay.type === 'nvl';
    applyLayoutToDialogue(lay);
    const hasAv = lay && lay.id === 'lay_adv_av' && ch && ch.avatar;
    elAvatar.classList.toggle('hidden', !hasAv);
    if (hasAv) elAvatar.src = resUrl(ch.avatar);

    const renderedText = E.interpolateText(line.text || '', st.proj, st.vars);
    if (isNvl) {
      elDialog.classList.add('hidden'); elNvl.classList.remove('hidden');
      if (!line.appendPrev) st.nvlLines = [];
      if (renderedText) st.nvlLines.push({ speaker: speakerName, text: renderedText });
      elNvl.innerHTML = st.nvlLines.map((e) => '<div class="rp-nvl-entry">' + (e.speaker ? '<strong>' + E.escapeHtml(e.speaker) + '</strong>' : '') + E.escapeHtml(e.text) + '</div>').join('');
    } else {
      elNvl.classList.add('hidden'); elDialog.classList.remove('hidden');
      st.fullText = line.appendPrev ? ((st.fullText ? st.fullText + ' ' : '') + renderedText) : renderedText;
      if (st.mode === 'frame' || st.skipMode || st.settings.textSpeed >= 95) {
        elText.textContent = st.fullText; st.typing = false; elNextDot.style.visibility = 'visible';
      } else {
        st.typing = true; elNextDot.style.visibility = 'hidden';
        let k = 0; const txt = st.fullText; elText.textContent = '';
        st.typeTimer = setInterval(() => {
          k += 1;
          if (k >= txt.length) {
            clearInterval(st.typeTimer); st.typeTimer = null;
            elText.textContent = txt; st.typing = false; elNextDot.style.visibility = 'visible';
            scheduleAutoSkip(flags);
          } else elText.textContent = txt.slice(0, k);
        }, Math.max(8, 60 - st.settings.textSpeed));
      }
    }

    if (st.mode === 'play' && renderedText) {
      st.history.push({ speaker: speakerName, text: renderedText });
      if (st.history.length > 150) st.history.shift();
      st.snapshots.push({
        sceneId: st.sceneId, sectionId: st.sectionId, lineIdx: st.lineIdx,
        vars: JSON.parse(JSON.stringify(st.vars)), sprites: JSON.parse(JSON.stringify(st.sprites)),
        bgFile: st.bgFile, firedTriggers: st.firedTriggers.slice(), firedHotspots: st.firedHotspots.slice()
      });
      if (st.snapshots.length > 35) st.snapshots.shift();
    }

    // Choice overlay (v2.2: full condOp + condVal + hide/disable + lockHint + animId!)
    if (flags.choiceAct) {
      st.skipMode = false;
      const qbSkip = document.getElementById('qb-skip'); if (qbSkip) qbSkip.classList.remove('active');
      elChoices.innerHTML = '';
      const uiList = (st.proj.resources.images && st.proj.resources.images.UI) || [];
      const chSkin = uiList.find((x) => x.name === 'choice_box');
      (flags.choiceAct.choices || []).forEach((c) => {
        const condPass = !c.condVar || E.compareVal(st.vars[c.condVar], c.condOp || '==', c.condVal);
        const mode = c.condMode || 'hide';
        if (!condPass && mode === 'hide' && st.mode === 'play') return;

        const btn = document.createElement('button');
        btn.className = 'rp-choice-btn' + (!condPass ? ' locked' : '');
        if (chSkin) btn.style.backgroundImage = 'url("' + resUrl(chSkin.file).replace(/"/g, '%22') + '")';
        const labelText = E.interpolateText(c.text, st.proj, st.vars);
        if (!condPass) {
          btn.innerHTML = '<span>🔒 ' + E.escapeHtml(labelText) + '</span>' + (c.lockHint ? '<span class="rp-choice-lock-hint">' + E.escapeHtml(c.lockHint) + '</span>' : '');
          btn.disabled = st.mode === 'play';
        } else {
          btn.textContent = labelText;
        }
        btn.onclick = (e) => {
          e.stopPropagation();
          if (st.mode !== 'play' || !condPass) return;
          clearInterval(st.choiceTimer); elTimerWrap.classList.add('hidden');
          if (c.animId) playStageAnim(c.animId);
          (c.mutations || []).forEach((m) => applyMutation(m.varId, m.op || '=', m.value, false));
          elChoices.classList.add('hidden');
          if (c.action === 'jump' && c.sceneId) goScene(c.sceneId, c.sectionId || '');
          else { st.lineIdx += 1; renderCurrentLine(); }
        };
        elChoices.appendChild(btn);
      });
      elChoices.classList.remove('hidden');
      st.waitingFor = 'choice';
      if (flags.choiceAct.timerSec > 0 && st.mode === 'play') {
        const totalMs = flags.choiceAct.timerSec * 1000; let leftMs = totalMs;
        elTimerWrap.classList.remove('hidden'); elTimerBar.style.width = '100%';
        st.choiceTimer = setInterval(() => {
          leftMs -= 100;
          elTimerBar.style.width = Math.max(0, (leftMs / totalMs) * 100) + '%';
          if (leftMs <= 0) {
            clearInterval(st.choiceTimer); elTimerWrap.classList.add('hidden'); elChoices.classList.add('hidden');
            if (flags.choiceAct.timeoutSceneId) goScene(flags.choiceAct.timeoutSceneId, flags.choiceAct.timeoutSectionId || '');
            else { st.lineIdx += 1; renderCurrentLine(); }
          }
        }, 100);
      }
      return;
    }
    elChoices.classList.add('hidden');

    if (st.mode === 'play') {
      if (flags.inputAct) {
        st.waitingFor = 'input';
        elInputPrompt.textContent = flags.inputAct.prompt || 'Введите значение';
        elInputField.value = flags.inputAct.defaultValue || '';
        elInputOverlay.classList.remove('hidden');
        elInputOk.onclick = () => {
          applyMutation(flags.inputAct.varId, '=', elInputField.value.trim() || flags.inputAct.defaultValue || '', false);
          elInputOverlay.classList.add('hidden');
          st.lineIdx += 1; renderCurrentLine();
        };
        return;
      }
      if (flags.ctrlAct) {
        const cmd = flags.ctrlAct.cmd;
        if (cmd === 'ending' && sc.isEnding) { st.waitingFor = 'click'; st._pendingEnding = sc; return; }
        if (cmd === 'title') { st.waitingFor = 'click'; st._pendingTitle = true; return; }
        if (cmd === 'gallery') { openModal('gallery'); return; }
        if (cmd === 'lockSave') st.locks.save = true;
        if (cmd === 'unlockSave') st.locks.save = false;
        if (cmd === 'lockSkip') st.locks.skip = true;
        if (cmd === 'unlockSkip') st.locks.skip = false;
        if (cmd === 'lockBack') st.locks.back = true;
        if (cmd === 'unlockBack') st.locks.back = false;
      }
      st._pendingConds = flags.condsAdvance;
      st._pendingRand = flags.randAct;
      st._pendingJump = flags.jumpAct;
      if (flags.transAct && flags.transAct.autoSec > 0) st.lineAutoTimer = setTimeout(advance, flags.transAct.autoSec * 1000);
    }
    st.waitingFor = 'click';
    if (!st.typing) scheduleAutoSkip(flags);
  }

  function scheduleAutoSkip(flags) {
    if (st.mode !== 'play' || st.waitingFor !== 'click' || (flags && flags.choiceAct)) return;
    if (st.skipMode && !st.locks.skip) st.skipTimer = setTimeout(advance, 120);
    else if (st.autoMode) st.autoTimer = setTimeout(advance, st.settings.autoDelay);
  }

  function showEnding(sc) {
    clearTimers();
    unlockGallery('end_' + sc.id, sc.endingTitle || sc.title, sc.galleryCg || st.bgFile);
    elEndBadge.textContent = sc.endingType === 'good' ? 'ХОРОШАЯ КОНЦОВКА' : (sc.endingType === 'bad' ? 'ПЛОХАЯ КОНЦОВКА' : (sc.endingType === 'secret' ? 'СЕКРЕТНАЯ КОНЦОВКА' : 'КОНЦОВКА'));
    elEndTitle.textContent = sc.endingTitle || sc.title;
    elEndDesc.textContent = sc.endingDesc || '';
    elEnding.classList.remove('hidden');
  }

  function advance() {
    if (st.mode !== 'play' || !elModal.classList.contains('hidden') || !elInputOverlay.classList.contains('hidden') || !elEnding.classList.contains('hidden')) return;
    if (st.waitingFor === 'choice') return;
    if (st.typing) {
      clearInterval(st.typeTimer); st.typeTimer = null;
      elText.textContent = st.fullText; st.typing = false; elNextDot.style.visibility = 'visible';
      return;
    }
    if (st._pendingEnding) { const sc = st._pendingEnding; st._pendingEnding = null; showEnding(sc); return; }
    if (st._pendingTitle) { st._pendingTitle = false; goScene('sc_title'); return; }
    if (st._pendingConds && st._pendingConds.length) {
      const list = st._pendingConds.slice(); st._pendingConds = [];
      for (const c of list) {
        const jt = runConditionAction(c);
        if (jt && jt.sceneId) { goScene(jt.sceneId, jt.sectionId || ''); return; }
      }
    }
    if (st._pendingRand) {
      const r = st._pendingRand; st._pendingRand = null;
      const br = r.branches || []; const sum = br.reduce((s, b) => s + (Number(b.weight) || 1), 0);
      let roll = Math.random() * sum;
      for (const b of br) { roll -= (Number(b.weight) || 1); if (roll <= 0 && b.sceneId) { goScene(b.sceneId, b.sectionId || ''); return; } }
    }
    if (st._pendingJump) {
      const j = st._pendingJump; st._pendingJump = null;
      if (j.sceneId) { goScene(j.sceneId, j.sectionId || ''); return; }
    }
    st.lineIdx += 1;
    renderCurrentLine();
  }

  function rollback() {
    if (st.locks.back || st.snapshots.length < 2) return;
    st.snapshots.pop();
    const prev = st.snapshots.pop(); if (!prev) return;
    st.vars = prev.vars; st.sprites = prev.sprites;
    st.firedTriggers = prev.firedTriggers || [];
    st.firedHotspots = prev.firedHotspots || [];
    if (prev.bgFile) applyBg(prev.bgFile, 'none', 'none');
    goScene(prev.sceneId, prev.sectionId, prev.lineIdx);
  }

  function getSaves() { try { return JSON.parse(localStorage.getItem(sKey('saves')) || '{}'); } catch (_) { return {}; } }
  function writeSave(slot) {
    const saves = getSaves();
    saves[slot] = {
      time: new Date().toLocaleString('ru-RU'),
      sceneId: st.sceneId, sectionId: st.sectionId, lineIdx: st.lineIdx,
      vars: st.vars, sprites: st.sprites, bgFile: st.bgFile,
      firedTriggers: st.firedTriggers, firedHotspots: st.firedHotspots
    };
    localStorage.setItem(sKey('saves'), JSON.stringify(saves));
  }
  function loadSave(slot) {
    const s = getSaves()[slot]; if (!s) return;
    st.vars = s.vars || {}; st.sprites = s.sprites || {};
    st.firedTriggers = s.firedTriggers || [];
    st.firedHotspots = s.firedHotspots || [];
    if (s.bgFile) applyBg(s.bgFile, 'none', 'none');
    elModal.classList.add('hidden');
    goScene(s.sceneId, s.sectionId, s.lineIdx);
  }

  function openModal(kind) {
    st.autoMode = false; st.skipMode = false;
    const qbSkip = document.getElementById('qb-skip'); const qbAuto = document.getElementById('qb-auto');
    if (qbAuto) qbAuto.classList.remove('active'); if (qbSkip) qbSkip.classList.remove('active');
    if (kind === 'log') {
      elModalTitle.textContent = 'История диалогов';
      elModalBody.innerHTML = st.history.length
        ? st.history.slice(-60).map((e) => '<div class="rp-log-entry">' + (e.speaker ? '<strong>' + E.escapeHtml(e.speaker) + '</strong>' : '') + E.escapeHtml(e.text) + '</div>').join('')
        : '<span style="color:var(--rp-muted)">Пока нет реплик.</span>';
    } else if (kind === 'save' || kind === 'load') {
      elModalTitle.textContent = kind === 'save' ? 'Сохранить игру' : 'Загрузить игру';
      const saves = getSaves(); elModalBody.innerHTML = '';
      for (let i = 1; i <= 6; i++) {
        const s = saves[i]; const row = document.createElement('div'); row.className = 'rp-slot';
        row.innerHTML = '<div class="rp-slot-meta"><strong>Слот ' + i + (s ? ' · ' + s.sceneId : '') + '</strong><span>' + (s ? s.time : 'Пусто') + '</span></div>';
        const btn = document.createElement('button');
        btn.className = kind === 'save' ? 'rp-btn-solid' : 'rp-btn-ghost';
        btn.textContent = kind === 'save' ? 'Записать' : 'Открыть';
        btn.disabled = (kind === 'load' && !s);
        btn.onclick = () => { if (kind === 'save') { writeSave(i); openModal('save'); } else loadSave(i); };
        row.appendChild(btn); elModalBody.appendChild(row);
      }
    } else if (kind === 'gallery') {
      elModalTitle.textContent = 'Галерея концовок и достижений';
      let g = {}; try { g = JSON.parse(localStorage.getItem(sKey('gallery')) || '{}'); } catch (_) {}
      const endings = (st.proj.scenes || []).filter((s) => s.isEnding);
      const grid = document.createElement('div'); grid.className = 'rp-gallery-grid';
      const shownKeys = new Set();
      endings.forEach((sc) => {
        const k = 'end_' + sc.id; shownKeys.add(k); const hit = g[k];
        const card = document.createElement('div'); card.className = 'rp-gal-card' + (hit ? '' : ' locked');
        card.innerHTML = hit ? '<img src="' + resUrl(hit.img || sc.galleryCg || 'demo_bg_rooftop.png') + '"><div class="rp-gal-cap">' + E.escapeHtml(sc.endingTitle || sc.title) + '</div>' : 'Закрыто';
        grid.appendChild(card);
      });
      Object.keys(g).forEach((k) => {
        if (shownKeys.has(k)) return;
        const hit = g[k];
        const card = document.createElement('div'); card.className = 'rp-gal-card';
        card.innerHTML = (hit.img ? '<img src="' + resUrl(hit.img) + '">' : '') + '<div class="rp-gal-cap">✦ ' + E.escapeHtml(hit.title || k) + '</div>';
        grid.appendChild(card);
      });
      elModalBody.innerHTML = ''; elModalBody.appendChild(grid);
    } else if (kind === 'menu') {
      elModalTitle.textContent = 'Настройки';
      elModalBody.innerHTML =
        '<div class="rp-range-row"><label>Скорость текста: ' + st.settings.textSpeed + '</label><input id="opt-spd" type="range" min="10" max="100" value="' + st.settings.textSpeed + '"></div>' +
        '<div class="rp-range-row"><label>Громкость музыки: ' + Math.round(st.settings.musicVol * 100) + '%</label><input id="opt-mus" type="range" min="0" max="100" value="' + Math.round(st.settings.musicVol * 100) + '"></div>' +
        '<div class="rp-range-row"><label>Громкость SFX: ' + Math.round(st.settings.sfxVol * 100) + '%</label><input id="opt-sfx" type="range" min="0" max="100" value="' + Math.round(st.settings.sfxVol * 100) + '"></div>' +
        '<div class="rp-row" style="margin-top:8px"><button id="opt-log" class="rp-btn-ghost">Лог</button><button id="opt-load" class="rp-btn-ghost">Загрузить</button><button id="opt-title" class="rp-btn-ghost">Титульный</button></div>';
      document.getElementById('opt-spd').oninput = (e) => { st.settings.textSpeed = +e.target.value; saveGlobalSettings(); };
      document.getElementById('opt-mus').oninput = (e) => { st.settings.musicVol = (+e.target.value) / 100; saveGlobalSettings(); };
      document.getElementById('opt-sfx').oninput = (e) => { st.settings.sfxVol = (+e.target.value) / 100; saveGlobalSettings(); };
      document.getElementById('opt-log').onclick = () => openModal('log');
      document.getElementById('opt-load').onclick = () => openModal('load');
      document.getElementById('opt-title').onclick = () => { elModal.classList.add('hidden'); goScene('sc_title'); };
    }
    elModal.classList.remove('hidden');
  }

  elDialog.addEventListener('click', advance);
  elNvl.addEventListener('click', advance);
  elModalClose.addEventListener('click', () => elModal.classList.add('hidden'));
  elBtnStart.addEventListener('click', () => runLayoutAction('start'));
  elBtnContinue.addEventListener('click', () => runLayoutAction('continue'));
  elBtnLoad.addEventListener('click', () => openModal('load'));
  elBtnGallery.addEventListener('click', () => openModal('gallery'));
  elBtnOptions.addEventListener('click', () => openModal('menu'));
  document.getElementById('rp-end-gallery').onclick = () => { elEnding.classList.add('hidden'); openModal('gallery'); };
  document.getElementById('rp-end-title-btn').onclick = () => { elEnding.classList.add('hidden'); goScene('sc_title'); };

  window.addEventListener('keydown', (e) => {
    if (st.mode !== 'play') return;
    const keys = (st.proj && st.proj.settings && st.proj.settings.keys) || {};
    if (e.code === (keys.advance || 'Space') || e.code === 'Enter') { if (elTitle.classList.contains('hidden')) { e.preventDefault(); advance(); } }
    else if (e.code === (keys.back || 'ArrowLeft')) rollback();
    else if (e.key === (keys.save || 's')) openModal('save');
    else if (e.key === (keys.log || 'l')) openModal('log');
  });

  function boot(cfg) {
    st.proj = cfg.project;
    st.assetBase = cfg.assetBase || '';
    st.assetMap = cfg.assetMap || {};
    st.mode = cfg.mode || 'play';
    st.firedTriggers = []; st.firedHotspots = []; st.triggerLog = [];
    loadGlobalSettings(); applyProjectThemeAndFonts(); initVariables(); stopSheets();
    if (cfg.mode === 'frame') {
      const sc = getScene(cfg.sceneId); const sec = getSection(sc, cfg.sectionId);
      st.sprites = {}; st.visuals = []; stopParticles();
      if (sc && sec) {
        const upTo = Math.min(cfg.lineIdx || 0, Math.max(0, (sec.lines || []).length - 1));
        for (let i = 0; i <= upTo; i++) if (sec.lines[i]) executeLineVisuals(sec.lines[i]);
        goScene(sc.id, sec.id, upTo);
      } else goScene(cfg.sceneId || 'sc_title');
      return;
    }
    const startId = cfg.startSceneId || (getScene('sc_splash') ? 'sc_splash' : (getScene('sc_title') ? 'sc_title' : (st.proj.scenes[0] && st.proj.scenes[0].id)));
    goScene(startId, cfg.startSectionId, cfg.startLineIdx || 0);
  }

  window.addEventListener('message', (ev) => {
    if (!ev.data) return;
    if (ev.data.type === 'RP_BOOT') boot(ev.data.payload);
    else if (ev.data.type === 'RP_SET_VAR') {
      applyMutation(ev.data.varId, '=', ev.data.value, false);
      // Refresh current frame choices/sprites if paused on a choice!
      if (st.waitingFor === 'choice') renderCurrentLine();
      notifyDebug();
    } else if (ev.data.type === 'RP_JUMP') goScene(ev.data.sceneId, ev.data.sectionId || '', 0);
    else if (ev.data.type === 'RP_RESTART') {
      initVariables(); st.sprites = {}; st.firedTriggers = []; st.firedHotspots = []; st.triggerLog = [];
      goScene(getScene('sc_splash') ? 'sc_splash' : (getScene('sc_title') ? 'sc_title' : (st.proj.scenes[0] && st.proj.scenes[0].id)));
    }
  });

  if (window.RP_GAME_DATA) boot({ project: window.RP_GAME_DATA, mode: 'play' });
  else {
    fetch('game_data.json').then((r) => r.ok ? r.json() : null).then((d) => {
      if (d) boot({ project: d, mode: 'play' });
    }).catch(() => {});
  }
})();
