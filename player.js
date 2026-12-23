/* RenPocket Visual Novel Runtime Player (60 FPS Web/Android/Desktop engine) */
(function () {
  'use strict';

  const elStage = document.getElementById('rp-stage');
  const elBgBack = document.getElementById('rp-bg-back');
  const elBgFront = document.getElementById('rp-bg-front');
  const elFlash = document.getElementById('rp-flash');
  const elSprites = document.getElementById('rp-sprites');
  const elCentered = document.getElementById('rp-centered');
  const elTitle = document.getElementById('rp-title');
  const elTitleText = document.getElementById('rp-title-text');
  const elTitleMeta = document.getElementById('rp-title-meta');
  const elBtnStart = document.getElementById('rp-btn-start');
  const elBtnContinue = document.getElementById('rp-btn-continue');
  const elUI = document.getElementById('rp-ui');
  const elChoices = document.getElementById('rp-choices');
  const elDialog = document.getElementById('rp-dialog');
  const elSpeaker = document.getElementById('rp-speaker');
  const elText = document.getElementById('rp-text');
  const elNextDot = document.getElementById('rp-next-dot');
  const elModal = document.getElementById('rp-modal');
  const elModalTitle = document.getElementById('rp-modal-title');
  const elModalBody = document.getElementById('rp-modal-body');
  const elModalClose = document.getElementById('rp-modal-close');
  const qbAuto = document.getElementById('qb-auto');
  const qbSkip = document.getElementById('qb-skip');

  const state = {
    projectId: 'default',
    title: 'Визуальная новелла',
    assetBase: '',
    assetMap: {},
    compiled: null,
    vars: {},
    sprites: {},
    bg: null,
    stack: [],      // [{ nodes, index }]
    callStack: [],  // return frames
    currentLabel: 'start',
    history: [],    // backlog entries
    snapshots: [],  // rollback snapshots
    waitingFor: null, // 'click' | 'choice' | 'centered' | 'pause' | null
    typing: false,
    fullHtml: '',
    fullPlain: '',
    typeTimer: null,
    autoMode: false,
    skipMode: false,
    autoTimer: null,
    skipTimer: null,
    pauseTimer: null,
    settings: { textSpeed: 28, musicVol: 0.7, sfxVol: 0.8, autoDelay: 1800 },
    musicEl: null,
    musicSrc: null
  };

  function storageKey(suffix) {
    return 'renpocket_' + state.projectId + '_' + suffix;
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem('renpocket_global_settings');
      if (raw) Object.assign(state.settings, JSON.parse(raw));
    } catch (_) {}
  }

  function saveSettings() {
    try {
      localStorage.setItem('renpocket_global_settings', JSON.stringify(state.settings));
      if (state.musicEl) state.musicEl.volume = state.settings.musicVol;
    } catch (_) {}
  }

  function resolveAsset(name) {
    if (!name) return '';
    if (name.startsWith('data:') || name.startsWith('http://') || name.startsWith('https://')) return name;
    if (state.assetMap[name]) return state.assetMap[name];
    const exts = ['', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.ogg', '.wav'];
    const base = name.replace(/\s+/g, '_');
    for (const ext of exts) {
      if (state.assetMap[base + ext]) return state.assetMap[base + ext];
    }
    const candidate = /\.[a-z0-9]{2,5}$/i.test(base) ? base : base + '.png';
    return (state.assetBase || '') + candidate;
  }

  function cloneState() {
    return {
      vars: JSON.parse(JSON.stringify(state.vars)),
      sprites: JSON.parse(JSON.stringify(state.sprites)),
      bg: state.bg,
      currentLabel: state.currentLabel,
      stack: state.stack.map((f) => ({ label: f.label, path: f.path, index: f.index })),
      callStack: state.callStack.map((f) => ({ label: f.label, path: f.path, index: f.index })),
      historyLen: state.history.length
    };
  }

  function pushSnapshot(rewindTopBy) {
    const snap = cloneState();
    if (rewindTopBy && snap.stack.length > 0) snap.stack[snap.stack.length - 1].index = Math.max(0, snap.stack[snap.stack.length - 1].index - rewindTopBy);
    state.snapshots.push(snap);
    if (state.snapshots.length > 35) state.snapshots.shift();
  }

  function findNodesByPath(path) {
    const c = state.compiled;
    if (!c) return null;
    if (!path || !path.length) return c.rootNodes;
    if (path[0] === 'label') {
      const lbl = c.labels[path[1]];
      if (!lbl) return null;
      let nodes = lbl.body;
      for (let i = 2; i < path.length; i += 2) {
        const idx = path[i];
        const key = path[i + 1];
        const node = nodes && nodes[idx];
        if (!node) return null;
        if (key === 'choice') nodes = node.choices[path[i + 2]].body, i++;
        else if (key === 'branch') nodes = node.branches[path[i + 2]].body, i++;
        else return null;
      }
      return nodes;
    }
    return null;
  }

  function applyBg(image, transition) {
    state.bg = image;
    if (image === 'black' || image === 'white') {
      elBgFront.style.backgroundImage = 'none';
      elBgFront.style.backgroundColor = image === 'black' ? '#07090F' : '#F8FAFC';
      return;
    }
    const url = resolveAsset(image);
    elBgBack.style.backgroundImage = elBgFront.style.backgroundImage;
    elBgBack.style.backgroundColor = elBgFront.style.backgroundColor;
    if (transition === 'fade' || transition === 'dissolve') {
      elBgFront.style.transition = 'none';
      elBgFront.style.opacity = '0';
      elBgFront.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
      elBgFront.style.backgroundColor = '#0B0D14';
      void elBgFront.offsetWidth;
      elBgFront.style.transition = 'opacity 0.5s ease';
      elBgFront.style.opacity = '1';
    } else {
      elBgFront.style.transition = 'none';
      elBgFront.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
      elBgFront.style.backgroundColor = '#0B0D14';
      elBgFront.style.opacity = '1';
    }
    if (transition === 'flash') triggerFlash();
    if (transition === 'shake') triggerShake();
  }

  function triggerFlash() {
    elFlash.style.transition = 'none';
    elFlash.style.opacity = '0.9';
    void elFlash.offsetWidth;
    elFlash.style.transition = 'opacity 0.45s ease';
    elFlash.style.opacity = '0';
  }

  function triggerShake() {
    elStage.classList.remove('shake');
    void elStage.offsetWidth;
    elStage.classList.add('shake');
  }

  function renderSprites(activeSpeaker) {
    const existing = {};
    Array.from(elSprites.children).forEach((el) => { existing[el.dataset.slot] = el; });
    const keys = Object.keys(state.sprites);
    Object.keys(existing).forEach((slot) => {
      if (!state.sprites[slot]) {
        const el = existing[slot];
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 300);
      }
    });
    keys.forEach((slot) => {
      const sp = state.sprites[slot];
      let el = existing[slot];
      const url = resolveAsset(sp.image);
      if (!el) {
        el = document.createElement('img');
        el.className = 'rp-sprite pos-' + (sp.position || 'center');
        el.dataset.slot = slot;
        el.alt = slot;
        el.style.opacity = '0';
        el.src = url;
        elSprites.appendChild(el);
        requestAnimationFrame(() => { el.style.opacity = '1'; });
      } else {
        if (el.getAttribute('src') !== url) el.src = url;
        el.className = 'rp-sprite pos-' + (sp.position || 'center');
      }
      if (activeSpeaker && keys.length > 1) {
        const isMe = slot === activeSpeaker || (sp.image || '').includes(activeSpeaker);
        el.classList.toggle('dim', !isMe);
        el.classList.toggle('speak', isMe);
      } else {
        el.classList.remove('dim');
        el.classList.remove('speak');
      }
    });
  }

  function playAudio(channel, file, loop) {
    const url = resolveAsset(file);
    if (!url) return;
    if (channel === 'music') {
      if (state.musicEl && state.musicSrc === url) return;
      if (state.musicEl) { try { state.musicEl.pause(); } catch (_) {} }
      const audio = new Audio(url);
      audio.loop = loop !== false;
      audio.volume = state.settings.musicVol;
      state.musicEl = audio;
      state.musicSrc = url;
      audio.play().catch(() => {});
    } else {
      const sfx = new Audio(url);
      sfx.volume = state.settings.sfxVol;
      sfx.play().catch(() => {});
    }
  }

  function stopAudio(channel) {
    if (channel === 'music' && state.musicEl) {
      try { state.musicEl.pause(); } catch (_) {}
      state.musicEl = null;
      state.musicSrc = null;
    }
  }

  function clearTimers() {
    clearInterval(state.typeTimer); state.typeTimer = null;
    clearTimeout(state.autoTimer); state.autoTimer = null;
    clearTimeout(state.skipTimer); state.skipTimer = null;
    clearTimeout(state.pauseTimer); state.pauseTimer = null;
  }

  function startTypewriter(htmlStr, plainText) {
    clearInterval(state.typeTimer);
    state.fullHtml = htmlStr;
    state.fullPlain = plainText;
    elNextDot.style.visibility = 'hidden';

    if (state.skipMode || state.settings.textSpeed >= 95) {
      elText.innerHTML = htmlStr;
      state.typing = false;
      elNextDot.style.visibility = 'visible';
      scheduleAutoOrSkip();
      return;
    }
    state.typing = true;
    const delay = Math.max(8, 65 - state.settings.textSpeed);
    let shown = 0;
    const total = plainText.length;
    elText.textContent = '';
    state.typeTimer = setInterval(() => {
      shown += 1;
      if (shown >= total) {
        clearInterval(state.typeTimer);
        state.typeTimer = null;
        elText.innerHTML = htmlStr;
        state.typing = false;
        elNextDot.style.visibility = 'visible';
        scheduleAutoOrSkip();
      } else {
        elText.textContent = plainText.slice(0, shown);
      }
    }, delay);
  }

  function scheduleAutoOrSkip() {
    clearTimeout(state.autoTimer);
    clearTimeout(state.skipTimer);
    if (state.waitingFor !== 'click') return;
    if (state.skipMode) {
      state.skipTimer = setTimeout(() => step(), 95);
    } else if (state.autoMode) {
      state.autoTimer = setTimeout(() => step(), state.settings.autoDelay);
    }
  }

  function showError(title, details) {
    clearTimers();
    elModalTitle.textContent = title;
    elModalBody.innerHTML = '<div class="rp-error-box">' + window.RenPocketParser.escapeHtml(details) + '</div>';
    elModal.classList.remove('hidden');
  }

  function startFromLabel(labelName, resetVars) {
    if (!state.compiled) return;
    const target = state.compiled.labels[labelName] ? labelName : state.compiled.labelList[0];
    if (!target) {
      showError('Нет сцен', 'Добавьте хотя бы один label start: в скрипт.');
      return;
    }
    clearTimers();
    if (resetVars !== false) {
      state.vars = JSON.parse(JSON.stringify(state.compiled.defaults || {}));
      state.sprites = {};
      state.history = [];
      state.snapshots = [];
      state.callStack = [];
    }
    state.currentLabel = target;
    state.stack = [{ label: target, path: ['label', target], index: 0 }];
    elTitle.classList.add('hidden');
    elCentered.classList.add('hidden');
    elChoices.classList.add('hidden');
    elUI.classList.remove('hidden');
    renderSprites(null);
    step();
  }

  function finishGame() {
    clearTimers();
    state.waitingFor = null;
    state.autoMode = false; state.skipMode = false;
    qbAuto.classList.remove('active'); qbSkip.classList.remove('active');
    elUI.classList.add('hidden');
    elCentered.classList.add('hidden');
    elTitleMeta.textContent = 'История завершена. Можно начать заново или загрузить сейв.';
    elTitle.classList.remove('hidden');
    refreshContinueBtn();
  }

  function step() {
    clearTimers();
    if (!state.compiled) return;
    while (state.stack.length > 0) {
      const top = state.stack[state.stack.length - 1];
      const nodes = findNodesByPath(top.path);
      if (!nodes || top.index >= nodes.length) {
        state.stack.pop();
        if (state.stack.length === 0 && state.callStack.length > 0) {
          state.stack.push(state.callStack.pop());
        }
        continue;
      }
      const node = nodes[top.index];
      const nodeIdx = top.index;
      top.index += 1;

      if (node.type === 'scene') {
        state.sprites = {};
        renderSprites(null);
        applyBg(node.image, node.transition);
        continue;
      }
      if (node.type === 'show') {
        state.sprites[node.slot] = { image: node.image, position: node.position };
        renderSprites(null);
        if (node.transition === 'flash') triggerFlash();
        if (node.transition === 'shake') triggerShake();
        continue;
      }
      if (node.type === 'hide') {
        delete state.sprites[node.slot];
        renderSprites(null);
        continue;
      }
      if (node.type === 'play') {
        playAudio(node.channel, node.file, node.loop);
        continue;
      }
      if (node.type === 'stop') {
        stopAudio(node.channel);
        continue;
      }
      if (node.type === 'set') {
        try {
          const val = window.RenPocketParser.evalExpression(node.expr, state.vars);
          const cur = Number(state.vars[node.varName] || 0);
          if (node.op === '=') state.vars[node.varName] = val;
          else if (node.op === '+=') state.vars[node.varName] = (typeof val === 'string' ? String(state.vars[node.varName] || '') + val : cur + Number(val));
          else if (node.op === '-=') state.vars[node.varName] = cur - Number(val);
          else if (node.op === '*=') state.vars[node.varName] = cur * Number(val);
          else if (node.op === '/=') state.vars[node.varName] = Number(val) === 0 ? 0 : cur / Number(val);
        } catch (e) {
          showError('Ошибка выражения (строка ' + node.line + ')', e.message);
          return;
        }
        continue;
      }
      if (node.type === 'jump') {
        if (!state.compiled.labels[node.target]) {
          showError('Ошибка jump (строка ' + node.line + ')', 'Label "' + node.target + '" не найден');
          return;
        }
        state.currentLabel = node.target;
        state.stack = [{ label: node.target, path: ['label', node.target], index: 0 }];
        continue;
      }
      if (node.type === 'call') {
        if (!state.compiled.labels[node.target]) {
          showError('Ошибка call (строка ' + node.line + ')', 'Label "' + node.target + '" не найден');
          return;
        }
        state.callStack.push(top);
        state.currentLabel = node.target;
        state.stack = [{ label: node.target, path: ['label', node.target], index: 0 }];
        continue;
      }
      if (node.type === 'return') {
        if (state.callStack.length > 0) {
          state.stack = [state.callStack.pop()];
          continue;
        }
        finishGame();
        return;
      }
      if (node.type === 'if') {
        for (let bi = 0; bi < node.branches.length; bi++) {
          const br = node.branches[bi];
          let ok = false;
          if (br.condition === null) {
            ok = true;
          } else {
            try { ok = Boolean(window.RenPocketParser.evalExpression(br.condition, state.vars)); }
            catch (e) { showError('Ошибка if (строка ' + br.line + ')', e.message); return; }
          }
          if (ok) {
            state.stack.push({ label: top.label, path: top.path.concat([nodeIdx, 'branch', bi]), index: 0 });
            break;
          }
        }
        continue;
      }
      if (node.type === 'pause') {
        if (node.duration > 0 && !state.skipMode) {
          state.waitingFor = 'pause';
          state.pauseTimer = setTimeout(() => { state.waitingFor = null; step(); }, node.duration * 1000);
          return;
        }
        continue;
      }
      if (node.type === 'centered') {
        pushSnapshot(1);
        elChoices.classList.add('hidden');
        elCentered.innerHTML = window.RenPocketParser.formatRichText(node.text, state.vars);
        elCentered.classList.remove('hidden');
        state.waitingFor = 'centered';
        state.history.push({ name: null, color: '#22D3EE', text: node.text.replace(/\{[^}]+\}/g, '') });
        return;
      }
      if (node.type === 'say') {
        pushSnapshot(1);
        elCentered.classList.add('hidden');
        elChoices.classList.add('hidden');
        const ch = node.speaker ? state.compiled.characters[node.speaker] : null;
        const displayName = ch ? ch.name : (node.speaker || null);
        const color = ch ? ch.color : '#22D3EE';
        if (displayName) {
          elSpeaker.textContent = displayName;
          elSpeaker.style.color = color;
          elSpeaker.classList.remove('hidden');
        } else {
          elSpeaker.classList.add('hidden');
        }
        renderSprites(node.speaker);
        const html = window.RenPocketParser.formatRichText(node.text, state.vars);
        const plain = html.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '');
        state.waitingFor = 'click';
        state.history.push({ name: displayName, color, text: plain });
        if (state.history.length > 150) state.history.shift();
        startTypewriter(html, plain);
        return;
      }
      if (node.type === 'menu') {
        state.skipMode = false; qbSkip.classList.remove('active');
        elCentered.classList.add('hidden');
        if (node.prompt) {
          elSpeaker.classList.add('hidden');
          const html = window.RenPocketParser.formatRichText(node.prompt, state.vars);
          elText.innerHTML = html;
          elNextDot.style.visibility = 'hidden';
        }
        elChoices.innerHTML = '';
        let visibleCount = 0;
        node.choices.forEach((choice, ci) => {
          if (choice.condition) {
            try { if (!window.RenPocketParser.evalExpression(choice.condition, state.vars)) return; }
            catch (e) { showError('Ошибка условия menu (строка ' + choice.line + ')', e.message); }
          }
          visibleCount++;
          const btn = document.createElement('button');
          btn.className = 'rp-choice-btn';
          btn.innerHTML = window.RenPocketParser.formatRichText(choice.text, state.vars);
          btn.onclick = (ev) => {
            ev.stopPropagation();
            elChoices.classList.add('hidden');
            state.waitingFor = null;
            state.stack.push({ label: top.label, path: top.path.concat([nodeIdx, 'choice', ci]), index: 0 });
            step();
          };
          elChoices.appendChild(btn);
        });
        if (visibleCount === 0) continue;
        elChoices.classList.remove('hidden');
        state.waitingFor = 'choice';
        return;
      }
    }
    finishGame();
  }

  function advanceClick() {
    if (!elModal.classList.contains('hidden')) return;
    if (state.waitingFor === 'centered') {
      elCentered.classList.add('hidden');
      state.waitingFor = null;
      step();
      return;
    }
    if (state.waitingFor === 'click') {
      if (state.typing) {
        clearInterval(state.typeTimer);
        state.typeTimer = null;
        elText.innerHTML = state.fullHtml;
        state.typing = false;
        elNextDot.style.visibility = 'visible';
        scheduleAutoOrSkip();
      } else {
        state.waitingFor = null;
        step();
      }
    }
  }

  function rollback() {
    if (state.snapshots.length < 2) return;
    clearTimers();
    state.snapshots.pop(); // current
    const prev = state.snapshots.pop(); // previous before step
    if (!prev) return;
    state.vars = prev.vars;
    state.sprites = prev.sprites;
    state.currentLabel = prev.currentLabel;
    state.stack = prev.stack;
    state.callStack = prev.callStack;
    state.history = state.history.slice(0, Math.max(0, prev.historyLen));
    if (prev.bg) applyBg(prev.bg, 'none');
    renderSprites(null);
    elChoices.classList.add('hidden');
    elCentered.classList.add('hidden');
    state.waitingFor = null;
    step();
  }

  function getSaves() {
    try { return JSON.parse(localStorage.getItem(storageKey('saves')) || '{}'); }
    catch (_) { return {}; }
  }

  function writeSave(slot) {
    const saves = getSaves();
    saves[slot] = {
      time: new Date().toLocaleString('ru-RU'),
      label: state.currentLabel,
      snap: cloneState(),
      lastText: (state.history[state.history.length - 1] || {}).text || ''
    };
    localStorage.setItem(storageKey('saves'), JSON.stringify(saves));
    refreshContinueBtn();
  }

  function restoreSave(slot) {
    const saves = getSaves();
    const s = saves[slot];
    if (!s || !s.snap) return;
    clearTimers();
    state.vars = s.snap.vars;
    state.sprites = s.snap.sprites;
    state.currentLabel = s.snap.currentLabel;
    state.stack = s.snap.stack;
    state.callStack = s.snap.callStack;
    if (s.snap.bg) applyBg(s.snap.bg, 'none');
    renderSprites(null);
    elTitle.classList.add('hidden');
    elUI.classList.remove('hidden');
    elModal.classList.add('hidden');
    step();
  }

  function refreshContinueBtn() {
    const saves = getSaves();
    const hasSave = Object.keys(saves).length > 0;
    elBtnContinue.classList.toggle('hidden', !hasSave);
  }

  function openModal(kind) {
    state.autoMode = false; state.skipMode = false;
    qbAuto.classList.remove('active'); qbSkip.classList.remove('active');
    if (kind === 'log') {
      elModalTitle.textContent = 'История диалогов';
      elModalBody.innerHTML = state.history.length
        ? state.history.slice(-60).map((e) =>
            '<div class="rp-log-entry">' +
            (e.name ? '<strong style="color:' + e.color + '">' + window.RenPocketParser.escapeHtml(e.name) + '</strong>' : '') +
            '<span>' + window.RenPocketParser.escapeHtml(e.text) + '</span></div>'
          ).join('')
        : '<p style="color:#94A3B8">Пока нет реплик.</p>';
    } else if (kind === 'save' || kind === 'load') {
      elModalTitle.textContent = kind === 'save' ? 'Сохранить игру' : 'Загрузить сохранение';
      const saves = getSaves();
      elModalBody.innerHTML = '';
      for (let i = 1; i <= 6; i++) {
        const s = saves[i];
        const row = document.createElement('div');
        row.className = 'rp-slot';
        const info = document.createElement('div');
        info.className = 'rp-slot-info';
        info.innerHTML = '<strong>Слот ' + i + (s ? ' · ' + s.label : ' (пусто)') + '</strong>' +
          '<span>' + (s ? s.time + ' — ' + window.RenPocketParser.escapeHtml((s.lastText || '').slice(0, 46)) : 'Свободно') + '</span>';
        const btn = document.createElement('button');
        btn.className = 'rp-btn ' + (kind === 'save' ? 'rp-btn-primary' : 'rp-btn-ghost');
        btn.style.minHeight = '40px';
        btn.textContent = kind === 'save' ? 'Записать' : 'Открыть';
        btn.disabled = (kind === 'load' && !s);
        btn.onclick = () => {
          if (kind === 'save') { writeSave(i); openModal('save'); }
          else restoreSave(i);
        };
        row.appendChild(info); row.appendChild(btn);
        elModalBody.appendChild(row);
      }
    } else if (kind === 'menu') {
      elModalTitle.textContent = 'Настройки';
      elModalBody.innerHTML =
        '<div class="rp-range-row"><label>Скорость текста: <span id="lbl-spd">' + state.settings.textSpeed + '</span></label>' +
        '<input id="in-spd" type="range" min="10" max="100" value="' + state.settings.textSpeed + '"></div>' +
        '<div class="rp-range-row"><label>Громкость музыки: <span id="lbl-mus">' + Math.round(state.settings.musicVol * 100) + '%</span></label>' +
        '<input id="in-mus" type="range" min="0" max="100" value="' + Math.round(state.settings.musicVol * 100) + '"></div>' +
        '<div class="rp-range-row"><label>Громкость эффектов: <span id="lbl-sfx">' + Math.round(state.settings.sfxVol * 100) + '%</span></label>' +
        '<input id="in-sfx" type="range" min="0" max="100" value="' + Math.round(state.settings.sfxVol * 100) + '"></div>' +
        '<button id="btn-to-title" class="rp-btn rp-btn-ghost" style="margin-top:8px">На титульный экран</button>';
      document.getElementById('in-spd').oninput = (e) => {
        state.settings.textSpeed = parseInt(e.target.value, 10);
        document.getElementById('lbl-spd').textContent = state.settings.textSpeed;
        saveSettings();
      };
      document.getElementById('in-mus').oninput = (e) => {
        state.settings.musicVol = parseInt(e.target.value, 10) / 100;
        document.getElementById('lbl-mus').textContent = e.target.value + '%';
        saveSettings();
      };
      document.getElementById('in-sfx').oninput = (e) => {
        state.settings.sfxVol = parseInt(e.target.value, 10) / 100;
        document.getElementById('lbl-sfx').textContent = e.target.value + '%';
        saveSettings();
      };
      document.getElementById('btn-to-title').onclick = () => {
        elModal.classList.add('hidden');
        elUI.classList.add('hidden');
        elTitle.classList.remove('hidden');
        refreshContinueBtn();
      };
    }
    elModal.classList.remove('hidden');
  }

  // Controls
  elDialog.addEventListener('click', advanceClick);
  elCentered.addEventListener('click', advanceClick);
  elModalClose.addEventListener('click', () => elModal.classList.add('hidden'));
  elBtnStart.addEventListener('click', () => startFromLabel(state.startLabel || 'start', true));
  elBtnContinue.addEventListener('click', () => {
    const keys = Object.keys(getSaves()).sort();
    if (keys.length) restoreSave(keys[keys.length - 1]);
  });

  document.querySelectorAll('.rp-quickbar button').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'back') rollback();
      else if (act === 'auto') {
        state.autoMode = !state.autoMode;
        if (state.autoMode) state.skipMode = false;
        qbAuto.classList.toggle('active', state.autoMode);
        qbSkip.classList.remove('active');
        if (state.autoMode && !state.typing) scheduleAutoOrSkip();
      } else if (act === 'skip') {
        state.skipMode = !state.skipMode;
        if (state.skipMode) state.autoMode = false;
        qbSkip.classList.toggle('active', state.skipMode);
        qbAuto.classList.remove('active');
        if (state.skipMode) advanceClick();
      } else {
        openModal(act);
      }
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (elTitle.classList.contains('hidden')) { e.preventDefault(); advanceClick(); }
    }
  });

  function boot(cfg) {
    loadSettings();
    state.projectId = cfg.projectId || 'default';
    state.title = cfg.title || 'Визуальная новелла';
    state.assetBase = cfg.assetBase || '';
    state.assetMap = cfg.assetMap || {};
    state.startLabel = cfg.startLabel || 'start';
    elTitleText.textContent = state.title;
    if (cfg.compiled) {
      state.compiled = cfg.compiled;
    } else if (cfg.script) {
      const parsed = window.RenPocketParser.parseScript(cfg.script, cfg.entryScript || 'script.rpy');
      state.compiled = parsed;
      if (!parsed.ok) {
        showError('Ошибки в сценарии (' + parsed.errors.length + ')',
          parsed.errors.map((e) => 'Строка ' + e.line + ': ' + e.message).join('\n'));
      }
    }
    if (cfg.coverBg) {
      applyBg(cfg.coverBg, 'none');
    } else if (state.compiled && state.compiled.assetRefs) {
      const firstBg = state.compiled.assetRefs.find((r) => r.kind === 'bg');
      if (firstBg) applyBg(firstBg.name, 'none');
    }
    elTitleMeta.textContent = 'Сцен: ' + (state.compiled ? state.compiled.stats.labels : 0) +
      ' · Персонажей: ' + (state.compiled ? state.compiled.stats.characters : 0);
    refreshContinueBtn();
    if (cfg.autoStart) {
      startFromLabel(cfg.jumpLabel || state.startLabel || 'start', true);
    }
  }

  window.RenPocketPlayer = { boot, startFromLabel, rollback };

  // Live preview postMessage bridge from RenPocket Studio IDE
  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'RP_BOOT') return;
    boot(event.data.payload);
  });

  // Standalone auto-boot: check embedded window.RP_GAME_DATA or fetch game_data.json
  if (window.RP_GAME_DATA) {
    boot(window.RP_GAME_DATA);
  } else {
    fetch('game_data.json')
      .then((r) => r.ok ? r.json() : null)
      .then((data) => { if (data) boot(data); })
      .catch(() => {});
  }
})();
