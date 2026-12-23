/* RenPocket Studio v2 — JSON-Native Visual Novel Runtime */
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
  const elParticles = document.getElementById('rp-particles');
  const elHotspots = document.getElementById('rp-hotspots');
  const elFlash = document.getElementById('rp-flash');
  const elHud = document.getElementById('rp-hud');
  const elSplash = document.getElementById('rp-splash');
  const elTitle = document.getElementById('rp-title');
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
  const qbSkip = document.getElementById('qb-skip');
  const qbAuto = document.getElementById('qb-auto');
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
    activeParticle: null,
    particleList: [],
    particleRaf: null,
    sceneId: '',
    sectionId: '',
    lineIdx: 0,
    nvlLines: [],
    history: [],
    snapshots: [],
    locks: { save: false, skip: false, back: false },
    autoMode: false,
    skipMode: false,
    typing: false,
    fullText: '',
    typeTimer: null,
    autoTimer: null,
    skipTimer: null,
    choiceTimer: null,
    bgmAudio: null,
    bgmFile: '',
    sfxPersistAudio: null,
    sfxLineAudio: null,
    waitingFor: null,
    settings: { textSpeed: 34, musicVol: 0.75, sfxVol: 0.85, autoDelay: 2200 },
    audioCtx: null
  };

  function pid() { return (st.proj && st.proj.meta && st.proj.meta.id) || 'demo'; }
  function sKey(name) { return 'rpv2_' + pid() + '_' + name; }
  function resUrl(file) {
    if (!file) return '';
    if (/^(data:|https?:)/.test(file)) return file;
    if (st.assetMap[file]) return st.assetMap[file];
    return (st.assetBase || '') + file;
  }

  function loadGlobalSettings() {
    try {
      const raw = localStorage.getItem('rpv2_global_prefs');
      if (raw) Object.assign(st.settings, JSON.parse(raw));
    } catch (_) {}
  }
  function saveGlobalSettings() {
    try { localStorage.setItem('rpv2_global_prefs', JSON.stringify(st.settings)); } catch (_) {}
    if (st.bgmAudio) st.bgmAudio.volume = st.settings.musicVol;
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
        if (val !== null) {
          st.vars[v.id] = val;
          byName[v.name] = val;
        }
      }
    });
    renderHud();
  }

  function applyMutation(varId, op, rawVal) {
    const v = E.getVarById(st.proj, varId);
    if (!v) return;
    let cur = st.vars[v.id];
    if (v.type === 'number') {
      const n = Number(rawVal) || 0;
      const cn = Number(cur) || 0;
      if (op === '+=') st.vars[v.id] = cn + n;
      else if (op === '-=') st.vars[v.id] = cn - n;
      else if (op === '*=') st.vars[v.id] = cn * n;
      else if (op === '/=') st.vars[v.id] = n === 0 ? 0 : cn / n;
      else st.vars[v.id] = n;
    } else if (v.type === 'bool') {
      if (op === 'toggle') st.vars[v.id] = !Boolean(cur);
      else st.vars[v.id] = (rawVal === true || rawVal === 'true' || rawVal === '1' || rawVal === 'Да');
    } else {
      if (op === '+=') st.vars[v.id] = String(cur || '') + String(rawVal || '');
      else st.vars[v.id] = String(rawVal == null ? '' : rawVal);
    }
    persistScopedVar(v);
    recomputeVars();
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
    st.bgFile = file;
    st.bgFilter = filter || 'none';
    const url = resUrl(file);
    elBgBack.style.backgroundImage = elBgFront.style.backgroundImage;
    elBgFront.className = 'rp-bg' + (st.bgFilter !== 'none' ? ' filter-' + st.bgFilter : '');
    if (anim === 'fade' || anim === 'fadeThrough') {
      elBgFront.style.transition = 'none';
      elBgFront.style.opacity = '0';
      elBgFront.style.backgroundImage = url ? 'url("' + url.replace(/"/g, '%22') + '")' : 'none';
      void elBgFront.offsetWidth;
      elBgFront.style.transition = 'opacity 0.45s ease';
      elBgFront.style.opacity = '1';
    } else {
      elBgFront.style.backgroundImage = url ? 'url("' + url.replace(/"/g, '%22') + '")' : 'none';
      elBgFront.style.opacity = '1';
    }
  }

  function renderSprites(activeCharId) {
    const existing = {};
    Array.from(elSprites.children).forEach((el) => { existing[el.dataset.slot] = el; });
    Object.keys(existing).forEach((slot) => {
      if (!st.sprites[slot]) { existing[slot].remove(); }
    });
    const keys = Object.keys(st.sprites);
    const autoDim = st.proj && st.proj.meta && st.proj.meta.autoDimSpeakers;
    const autoBounce = st.proj && st.proj.meta && st.proj.meta.autoSpeakBounce;
    const rw = (st.proj && st.proj.meta && st.proj.meta.width) || 1920;
    const rh = (st.proj && st.proj.meta && st.proj.meta.height) || 1080;
    keys.forEach((slot) => {
      const sp = st.sprites[slot];
      let el = existing[slot];
      if (!el) {
        el = document.createElement('img');
        el.className = 'rp-sprite';
        el.dataset.slot = slot;
        elSprites.appendChild(el);
      }
      const url = resUrl(sp.file);
      if (el.getAttribute('src') !== url) el.src = url;
      const tr = sp.tr || { x: 960, y: 1080, scaleX: 1, scaleY: 1, rotation: 0 };
      const leftPct = Math.max(8, Math.min(92, (Number(tr.x || 960) / rw) * 100));
      el.style.left = leftPct + '%';
      el.style.transform = 'translateX(-50%) scale(' + (tr.scaleX || 1) + ',' + (tr.scaleY || 1) + ') rotate(' + (tr.rotation || 0) + 'deg)';
      const isSpeaker = activeCharId && sp.charId === activeCharId;
      el.classList.toggle('dim', Boolean(autoDim && activeCharId && keys.length > 1 && !isSpeaker));
      if (autoBounce && isSpeaker && st.mode === 'play') {
        el.classList.remove('bounce'); void el.offsetWidth; el.classList.add('bounce');
      }
    });
  }

  function renderVisuals() {
    elVisuals.innerHTML = '';
    const rw = (st.proj && st.proj.meta && st.proj.meta.width) || 1920;
    const rh = (st.proj && st.proj.meta && st.proj.meta.height) || 1080;
    st.visuals.forEach((it) => {
      if (!it.file) return;
      const im = document.createElement('img');
      im.className = 'rp-visual-item';
      im.src = resUrl(it.file);
      const tr = ((st.proj.resources && st.proj.resources.transforms) || []).find((t) => t.id === it.transformId) || { x: 960, y: 540 };
      im.style.left = (tr.x / rw * 100) + '%';
      im.style.top = (tr.y / rh * 100) + '%';
      im.style.opacity = String(it.opacity == null ? 1 : it.opacity);
      elVisuals.appendChild(im);
    });
  }

  function stopParticles() {
    if (st.particleRaf) cancelAnimationFrame(st.particleRaf);
    st.particleRaf = null;
    st.activeParticle = null;
    const ctx = elParticles.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, elParticles.width, elParticles.height);
  }

  function startParticles(preset) {
    stopParticles();
    if (!preset) return;
    st.activeParticle = preset;
    elParticles.width = elStage.clientWidth || 640;
    elParticles.height = elStage.clientHeight || 360;
    const count = Math.min(90, preset.density || 30);
    st.particleList = [];
    for (let i = 0; i < count; i++) {
      st.particleList.push({
        x: Math.random() * elParticles.width,
        y: Math.random() * elParticles.height,
        r: (preset.size || 3) * (0.6 + Math.random() * 0.8),
        vx: (preset.kind === 'rain' ? -0.6 : (Math.random() - 0.5) * 0.45),
        vy: (preset.speed || 0.7) * (0.7 + Math.random() * 0.7),
        a: 0.25 + Math.random() * 0.55
      });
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
        ctx.globalAlpha = p.a;
        ctx.fillStyle = preset.color || '#EAEAEA';
        if (preset.kind === 'rain') { ctx.fillRect(p.x, p.y, 1.5, p.r * 5); }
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
    clearInterval(st.choiceTimer); st.choiceTimer = null;
    elTimerWrap.classList.add('hidden');
  }

  function playSfx(file, vol, loop, persist) {
    if (!file || st.mode === 'frame') return;
    if (st.sfxLineAudio) { try { st.sfxLineAudio.pause(); } catch (_) {} st.sfxLineAudio = null; }
    const a = new Audio(resUrl(file));
    a.loop = Boolean(loop);
    a.volume = Math.max(0, Math.min(1, ((vol == null ? 100 : vol) / 100) * st.settings.sfxVol));
    if (persist) {
      if (st.sfxPersistAudio) { try { st.sfxPersistAudio.pause(); } catch (_) {} }
      st.sfxPersistAudio = a;
    } else {
      st.sfxLineAudio = a;
    }
    a.play().catch(() => {});
  }

  function playBgm(file, vol, loop, stop) {
    if (st.mode === 'frame') return;
    if (stop || !file) {
      if (st.bgmAudio) { try { st.bgmAudio.pause(); } catch (_) {} st.bgmAudio = null; st.bgmFile = ''; }
      return;
    }
    if (st.bgmAudio && st.bgmFile === file) return;
    if (st.bgmAudio) { try { st.bgmAudio.pause(); } catch (_) {} }
    const a = new Audio(resUrl(file));
    a.loop = loop !== false;
    a.volume = Math.max(0, Math.min(1, ((vol == null ? 80 : vol) / 100) * st.settings.musicVol));
    st.bgmAudio = a; st.bgmFile = file;
    a.play().catch(() => {});
  }

  function notifyDebug() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'RP_DEBUG', payload: { sceneId: st.sceneId, sectionId: st.sectionId, lineIdx: st.lineIdx, vars: st.vars } }, '*');
      }
    } catch (_) {}
  }

  function applyScreen(act) {
    if (act.mode === 'flash') {
      elFlash.style.transition = 'none'; elFlash.style.opacity = '0.9';
      void elFlash.offsetWidth;
      elFlash.style.transition = 'opacity 0.45s ease'; elFlash.style.opacity = '0';
    } else if (act.mode === 'shake') {
      elStage.classList.remove('shake'); void elStage.offsetWidth; elStage.classList.add('shake');
    } else if (act.mode === 'fadeBlack') {
      elTint.style.background = 'rgba(0,0,0,0.92)';
    } else if (act.mode === 'fadeWhite') {
      elTint.style.background = 'rgba(255,255,255,0.88)';
    } else if (act.mode === 'tint') {
      elTint.style.background = act.color || 'rgba(0,0,0,0.28)';
    } else if (act.mode === 'none') {
      elTint.style.background = 'transparent';
    }
  }

  function executeLineVisuals(line) {
    let choiceAct = null, inputAct = null, condAct = null, randAct = null, jumpAct = null, ctrlAct = null;
    (line.actions || []).forEach((a) => {
      if (a.type === 'bg') {
        const anim = ((st.proj.resources && st.proj.resources.animations) || []).find((x) => x.id === a.animId);
        applyBg(a.file, a.filter || 'none', anim ? anim.cssPreset : 'none');
        if (a.galleryCg && a.file && st.mode === 'play') unlockGallery('cg_' + a.file, a.file, a.file);
      } else if (a.type === 'char') {
        const slot = a.slot || a.charId || 'ch';
        if (a.remove) delete st.sprites[slot];
        else st.sprites[slot] = { charId: a.charId, file: a.file, tr: findTransform(a) };
      } else if (a.type === 'visuals') {
        st.visuals = a.items || [];
        renderVisuals();
      } else if (a.type === 'hotspots') {
        renderHotspots(a.items || []);
      } else if (a.type === 'particles') {
        if (a.enabled === false) stopParticles();
        else {
          const p = ((st.proj.resources && st.proj.resources.particles) || []).find((x) => x.id === a.presetId);
          startParticles(p);
        }
      } else if (a.type === 'video') {
        if (a.file) {
          elVideo.src = resUrl(a.file); elVideo.loop = Boolean(a.loop);
          elVideo.classList.remove('hidden'); if (st.mode === 'play') elVideo.play().catch(() => {});
        } else { elVideo.pause(); elVideo.classList.add('hidden'); }
      } else if (a.type === 'bgm') {
        playBgm(a.file, a.volume, a.loop, a.stop);
      } else if (a.type === 'sfx') {
        playSfx(a.file, a.volume, a.loop, a.applyMode === 'persist');
      } else if (a.type === 'voice') {
        playSfx(a.file, a.volume, false, false);
      } else if (a.type === 'screen') {
        applyScreen(a);
      } else if (a.type === 'varSet' && st.mode === 'play') {
        applyMutation(a.varId, a.op, a.value);
      } else if (a.type === 'choice') choiceAct = a;
      else if (a.type === 'textInput') inputAct = a;
      else if (a.type === 'condition') condAct = a;
      else if (a.type === 'random') randAct = a;
      else if (a.type === 'jump') jumpAct = a;
      else if (a.type === 'control') ctrlAct = a;
    });
    renderSprites(line.speakerId);
    return { choiceAct, inputAct, condAct, randAct, jumpAct, ctrlAct };
  }

  function renderHotspots(items) {
    elHotspots.innerHTML = '';
    items.forEach((h) => {
      const div = document.createElement('div');
      div.className = 'rp-hotspot' + (st.mode === 'frame' ? ' debug' : '');
      div.style.left = (h.x || 10) + '%'; div.style.top = (h.y || 10) + '%';
      div.style.width = (h.w || 18) + '%'; div.style.height = (h.h || 18) + '%';
      div.title = h.name || '';
      div.onclick = (e) => {
        e.stopPropagation();
        if (st.mode !== 'play') return;
        (h.mutations || []).forEach((m) => applyMutation(m.varId, m.op, m.value));
        if (h.targetSceneId) goScene(h.targetSceneId, h.targetSectionId);
      };
      elHotspots.appendChild(div);
    });
  }

  function goScene(sceneId, sectionId, lineIndex) {
    clearTimers();
    const sc = getScene(sceneId);
    if (!sc) return;
    st.sceneId = sc.id;
    if (sc.type === 'system_splash') {
      elTitle.classList.add('hidden'); elUI.classList.add('hidden'); elEnding.classList.add('hidden');
      elSplash.classList.remove('hidden');
      if (st.mode === 'play') {
        setTimeout(() => { elSplash.classList.add('hidden'); goScene(sc.nextSceneId || 'sc_title'); }, 1100);
      }
      return;
    }
    if (sc.type === 'system_title') {
      elSplash.classList.add('hidden'); elUI.classList.add('hidden'); elEnding.classList.add('hidden');
      elHud.classList.add('hidden');
      elTitleText.textContent = (st.proj.meta && st.proj.meta.title) || 'Визуальная новелла';
      const cover = (st.proj.meta && st.proj.meta.cover) || 'demo_bg_rooftop.png';
      applyBg(cover, 'none', 'none');
      st.sprites = {}; renderSprites('');
      elBtnContinue.classList.toggle('hidden', Object.keys(getSaves()).length === 0);
      elTitle.classList.remove('hidden');
      return;
    }
    elSplash.classList.add('hidden'); elTitle.classList.add('hidden'); elEnding.classList.add('hidden');
    elUI.classList.remove('hidden');
    const sec = getSection(sc, sectionId);
    if (!sec) return;
    st.sectionId = sec.id;
    st.lineIdx = lineIndex || 0;
    st.nvlLines = [];
    renderCurrentLine();
  }

  function renderCurrentLine() {
    clearTimers();
    const sc = getScene(st.sceneId);
    const sec = getSection(sc, st.sectionId);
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

    // Update speaker & avatar
    const ch = (st.proj.characters || []).find((c) => c.id === line.speakerId);
    const speakerName = line.useCustomName ? line.customName : (ch ? ch.name : '');
    if (speakerName) {
      elSpeaker.textContent = speakerName;
      elSpeaker.style.color = (ch && ch.color) || '#EAEAEA';
      elSpeaker.classList.remove('hidden');
    } else elSpeaker.classList.add('hidden');

    const lay = ((st.proj.resources && st.proj.resources.layouts) || []).find((l) => l.id === (line.layoutId || sc.layoutId));
    const isNvl = lay && lay.type === 'nvl';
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
      if (line.appendPrev) {
        st.fullText = (st.fullText ? st.fullText + ' ' : '') + renderedText;
      } else {
        st.fullText = renderedText;
      }
      if (st.mode === 'frame' || st.skipMode || st.settings.textSpeed >= 95) {
        elText.textContent = st.fullText;
        st.typing = false;
        elNextDot.style.visibility = 'visible';
      } else {
        st.typing = true; elNextDot.style.visibility = 'hidden';
        let k = 0; const txt = st.fullText;
        elText.textContent = '';
        st.typeTimer = setInterval(() => {
          k += 1;
          if (k >= txt.length) {
            clearInterval(st.typeTimer); st.typeTimer = null;
            elText.textContent = txt; st.typing = false;
            elNextDot.style.visibility = 'visible';
            scheduleAutoSkip(flags);
          } else elText.textContent = txt.slice(0, k);
        }, Math.max(8, 60 - st.settings.textSpeed));
      }
    }

    if (st.mode === 'play' && renderedText) {
      st.history.push({ speaker: speakerName, text: renderedText });
      if (st.history.length > 150) st.history.shift();
      st.snapshots.push({ sceneId: st.sceneId, sectionId: st.sectionId, lineIdx: st.lineIdx, vars: JSON.parse(JSON.stringify(st.vars)), sprites: JSON.parse(JSON.stringify(st.sprites)), bgFile: st.bgFile });
      if (st.snapshots.length > 35) st.snapshots.shift();
    }

    // Choice overlay
    if (flags.choiceAct) {
      st.skipMode = false; qbSkip.classList.remove('active');
      elChoices.innerHTML = '';
      (flags.choiceAct.choices || []).forEach((c) => {
        if (c.condVar && st.mode === 'play') {
          if (!E.compareVal(st.vars[c.condVar], c.condOp || '==', c.condVal)) return;
        }
        const btn = document.createElement('button');
        btn.className = 'rp-choice-btn';
        btn.textContent = E.interpolateText(c.text, st.proj, st.vars);
        btn.onclick = (e) => {
          e.stopPropagation();
          if (st.mode !== 'play') return;
          clearInterval(st.choiceTimer); elTimerWrap.classList.add('hidden');
          (c.mutations || []).forEach((m) => applyMutation(m.varId, m.op, m.value));
          elChoices.classList.add('hidden');
          if (c.action === 'jump' && c.sceneId) goScene(c.sceneId, c.sectionId);
          else { st.lineIdx += 1; renderCurrentLine(); }
        };
        elChoices.appendChild(btn);
      });
      elChoices.classList.remove('hidden');
      st.waitingFor = 'choice';
      if (flags.choiceAct.timerSec > 0 && st.mode === 'play') {
        const totalMs = flags.choiceAct.timerSec * 1000;
        let leftMs = totalMs;
        elTimerWrap.classList.remove('hidden'); elTimerBar.style.width = '100%';
        st.choiceTimer = setInterval(() => {
          leftMs -= 100;
          elTimerBar.style.width = Math.max(0, (leftMs / totalMs) * 100) + '%';
          if (leftMs <= 0) {
            clearInterval(st.choiceTimer); elTimerWrap.classList.add('hidden');
            elChoices.classList.add('hidden');
            if (flags.choiceAct.timeoutSceneId) goScene(flags.choiceAct.timeoutSceneId);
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
          applyMutation(flags.inputAct.varId, '=', elInputField.value.trim() || flags.inputAct.defaultValue || '');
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
      st._pendingCond = flags.condAct;
      st._pendingRand = flags.randAct;
      st._pendingJump = flags.jumpAct;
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
    elEndBadge.textContent = sc.endingType === 'good' ? 'ХОРОШАЯ КОНЦОВКА' : (sc.endingType === 'bad' ? 'ПЛОХАЯ КОНЦОВКА' : 'КОНЦОВКА');
    elEndTitle.textContent = sc.endingTitle || sc.title;
    elEndDesc.textContent = sc.endingDesc || '';
    elEnding.classList.remove('hidden');
  }

  function advance() {
    if (st.mode !== 'play' || !elModal.classList.contains('hidden') || !elInputOverlay.classList.contains('hidden') || !elEnding.classList.contains('hidden')) return;
    if (st.waitingFor === 'choice') return;
    if (st.typing) {
      clearInterval(st.typeTimer); st.typeTimer = null;
      elText.textContent = st.fullText; st.typing = false;
      elNextDot.style.visibility = 'visible';
      return;
    }
    if (st._pendingEnding) { const sc = st._pendingEnding; st._pendingEnding = null; showEnding(sc); return; }
    if (st._pendingTitle) { st._pendingTitle = false; goScene('sc_title'); return; }
    if (st._pendingCond) {
      const c = st._pendingCond; st._pendingCond = null;
      const ok = E.compareVal(st.vars[c.varId], c.op || '==', c.value);
      if (ok && c.thenSceneId) { goScene(c.thenSceneId, c.thenSectionId); return; }
      if (!ok && c.elseSceneId) { goScene(c.elseSceneId, c.elseSectionId); return; }
    }
    if (st._pendingRand) {
      const r = st._pendingRand; st._pendingRand = null;
      const br = r.branches || [];
      const sum = br.reduce((s, b) => s + (Number(b.weight) || 1), 0);
      let roll = Math.random() * sum;
      for (const b of br) {
        roll -= (Number(b.weight) || 1);
        if (roll <= 0 && b.sceneId) { goScene(b.sceneId, b.sectionId); return; }
      }
    }
    if (st._pendingJump) {
      const j = st._pendingJump; st._pendingJump = null;
      if (j.sceneId) { goScene(j.sceneId, j.sectionId); return; }
    }
    st.lineIdx += 1;
    renderCurrentLine();
  }

  function rollback() {
    if (st.locks.back || st.snapshots.length < 2) return;
    st.snapshots.pop();
    const prev = st.snapshots.pop();
    if (!prev) return;
    st.vars = prev.vars; st.sprites = prev.sprites;
    if (prev.bgFile) applyBg(prev.bgFile, 'none', 'none');
    goScene(prev.sceneId, prev.sectionId, prev.lineIdx);
  }

  function getSaves() { try { return JSON.parse(localStorage.getItem(sKey('saves')) || '{}'); } catch (_) { return {}; } }
  function writeSave(slot) {
    const saves = getSaves();
    saves[slot] = { time: new Date().toLocaleString('ru-RU'), sceneId: st.sceneId, sectionId: st.sectionId, lineIdx: st.lineIdx, vars: st.vars, sprites: st.sprites, bgFile: st.bgFile };
    localStorage.setItem(sKey('saves'), JSON.stringify(saves));
  }
  function loadSave(slot) {
    const s = getSaves()[slot]; if (!s) return;
    st.vars = s.vars || {}; st.sprites = s.sprites || {};
    if (s.bgFile) applyBg(s.bgFile, 'none', 'none');
    elModal.classList.add('hidden');
    goScene(s.sceneId, s.sectionId, s.lineIdx);
  }

  function openModal(kind) {
    st.autoMode = false; st.skipMode = false; qbAuto.classList.remove('active'); qbSkip.classList.remove('active');
    if (kind === 'save' || kind === 'load') {
      elModalTitle.textContent = kind === 'save' ? 'Сохранить игру' : 'Загрузить игру';
      const saves = getSaves(); elModalBody.innerHTML = '';
      for (let i = 1; i <= 6; i++) {
        const s = saves[i];
        const row = document.createElement('div'); row.className = 'rp-slot';
        row.innerHTML = '<div class="rp-slot-meta"><strong>Слот ' + i + (s ? ' · ' + s.sceneId : '') + '</strong><span>' + (s ? s.time : 'Пусто') + '</span></div>';
        const btn = document.createElement('button');
        btn.className = kind === 'save' ? 'rp-btn-solid' : 'rp-btn-ghost';
        btn.textContent = kind === 'save' ? 'Записать' : 'Открыть';
        btn.disabled = (kind === 'load' && !s);
        btn.onclick = () => { if (kind === 'save') { writeSave(i); openModal('save'); } else loadSave(i); };
        row.appendChild(btn); elModalBody.appendChild(row);
      }
    } else if (kind === 'gallery') {
      elModalTitle.textContent = 'Галерея концовок и CG';
      let g = {}; try { g = JSON.parse(localStorage.getItem(sKey('gallery')) || '{}'); } catch (_) {}
      const endings = (st.proj.scenes || []).filter((s) => s.isEnding);
      const grid = document.createElement('div'); grid.className = 'rp-gallery-grid';
      endings.forEach((sc) => {
        const hit = g['end_' + sc.id];
        const card = document.createElement('div'); card.className = 'rp-gal-card' + (hit ? '' : ' locked');
        card.innerHTML = hit ? '<img src="' + resUrl(hit.img || sc.galleryCg || 'demo_bg_rooftop.png') + '"><div class="rp-gal-cap">' + E.escapeHtml(sc.endingTitle || sc.title) + '</div>' : 'Закрыто';
        grid.appendChild(card);
      });
      elModalBody.innerHTML = ''; elModalBody.appendChild(grid);
    } else if (kind === 'menu') {
      elModalTitle.textContent = 'Настройки';
      elModalBody.innerHTML =
        '<div class="rp-range-row"><label>Скорость текста: ' + st.settings.textSpeed + '</label><input id="opt-spd" type="range" min="10" max="100" value="' + st.settings.textSpeed + '"></div>' +
        '<div class="rp-range-row"><label>Громкость музыки: ' + Math.round(st.settings.musicVol * 100) + '%</label><input id="opt-mus" type="range" min="0" max="100" value="' + Math.round(st.settings.musicVol * 100) + '"></div>' +
        '<div class="rp-range-row"><label>Громкость SFX: ' + Math.round(st.settings.sfxVol * 100) + '%</label><input id="opt-sfx" type="range" min="0" max="100" value="' + Math.round(st.settings.sfxVol * 100) + '"></div>' +
        '<div class="rp-row" style="margin-top:8px"><button id="opt-load" class="rp-btn-ghost">Загрузить</button><button id="opt-title" class="rp-btn-ghost">На титульный</button></div>';
      document.getElementById('opt-spd').oninput = (e) => { st.settings.textSpeed = +e.target.value; saveGlobalSettings(); };
      document.getElementById('opt-mus').oninput = (e) => { st.settings.musicVol = (+e.target.value) / 100; saveGlobalSettings(); };
      document.getElementById('opt-sfx').oninput = (e) => { st.settings.sfxVol = (+e.target.value) / 100; saveGlobalSettings(); };
      document.getElementById('opt-load').onclick = () => openModal('load');
      document.getElementById('opt-title').onclick = () => { elModal.classList.add('hidden'); goScene('sc_title'); };
    }
    elModal.classList.remove('hidden');
  }

  elDialog.addEventListener('click', advance);
  elNvl.addEventListener('click', advance);
  elModalClose.addEventListener('click', () => elModal.classList.add('hidden'));
  elBtnStart.addEventListener('click', () => { initVariables(); st.sprites = {}; goScene('sc_prologue'); });
  elBtnContinue.addEventListener('click', () => { const keys = Object.keys(getSaves()).sort(); if (keys.length) loadSave(keys[keys.length - 1]); });
  elBtnLoad.addEventListener('click', () => openModal('load'));
  elBtnGallery.addEventListener('click', () => openModal('gallery'));
  elBtnOptions.addEventListener('click', () => openModal('menu'));
  document.getElementById('rp-end-gallery').onclick = () => { elEnding.classList.add('hidden'); openModal('gallery'); };
  document.getElementById('rp-end-title-btn').onclick = () => { elEnding.classList.add('hidden'); goScene('sc_title'); };

  elQuickbar.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'back') rollback();
      else if (act === 'skip' && !st.locks.skip) {
        st.skipMode = !st.skipMode; if (st.skipMode) st.autoMode = false;
        qbSkip.classList.toggle('active', st.skipMode); qbAuto.classList.remove('active');
        if (st.skipMode) advance();
      } else if (act === 'auto') {
        st.autoMode = !st.autoMode; if (st.autoMode) st.skipMode = false;
        qbAuto.classList.toggle('active', st.autoMode); qbSkip.classList.remove('active');
        if (st.autoMode && !st.typing) advance();
      } else if (act === 'save' && !st.locks.save) openModal('save');
      else if (act === 'menu') openModal('menu');
    });
  });

  window.addEventListener('keydown', (e) => {
    if (st.mode !== 'play') return;
    if (e.code === 'Space' || e.code === 'Enter') { if (elTitle.classList.contains('hidden')) { e.preventDefault(); advance(); } }
    else if (e.code === 'ArrowLeft') rollback();
  });

  function boot(cfg) {
    loadGlobalSettings();
    st.proj = cfg.project;
    st.assetBase = cfg.assetBase || '';
    st.assetMap = cfg.assetMap || {};
    st.mode = cfg.mode || 'play';
    initVariables();
    if (cfg.mode === 'frame') {
      // Static split-screen preview of a single line (accumulating bg/sprites up to that line!)
      const sc = getScene(cfg.sceneId);
      const sec = getSection(sc, cfg.sectionId);
      st.sprites = {}; st.visuals = []; stopParticles();
      if (sc && sec) {
        const upTo = Math.min(cfg.lineIdx || 0, Math.max(0, (sec.lines || []).length - 1));
        for (let i = 0; i <= upTo; i++) {
          if (sec.lines[i]) executeLineVisuals(sec.lines[i]);
        }
        goScene(sc.id, sec.id, upTo);
      } else {
        goScene(cfg.sceneId || 'sc_title');
      }
      return;
    }
    const startId = cfg.startSceneId || (getScene('sc_splash') ? 'sc_splash' : (getScene('sc_title') ? 'sc_title' : (st.proj.scenes[0] && st.proj.scenes[0].id)));
    goScene(startId, cfg.startSectionId, cfg.startLineIdx || 0);
  }

  window.addEventListener('message', (ev) => {
    if (!ev.data) return;
    if (ev.data.type === 'RP_BOOT') boot(ev.data.payload);
    else if (ev.data.type === 'RP_SET_VAR') { applyMutation(ev.data.varId, '=', ev.data.value); notifyDebug(); }
    else if (ev.data.type === 'RP_JUMP') goScene(ev.data.sceneId, ev.data.sectionId, 0);
  });

  if (window.RP_GAME_DATA) boot({ project: window.RP_GAME_DATA, mode: 'play' });
  else {
    fetch('game_data.json').then((r) => r.ok ? r.json() : null).then((d) => {
      if (d) boot({ project: d, mode: 'play' });
    }).catch(() => {});
  }
})();
