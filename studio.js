/* RenPocket Studio — Mobile IDE Controller (Android Bridge + Web Fallback) */
(function () {
  'use strict';

  const hasBridge = typeof window.RenPocketBridge !== 'undefined';

  const state = {
    projects: [],
    activeProject: null,
    scripts: [],
    activeScript: 'demo_script.rpy',
    assets: [],
    lastCompiled: null,
    undoStack: [],
    redoStack: [],
    saveTimer: null,
    runtimes: [
      { id: 'android', name: 'Android Runtime (.apk)', desc: 'Лёгкий шаблон плеера для локальной сборки APK', size: '~2 МБ', downloaded: false },
      { id: 'windows', name: 'Windows Launcher (.zip)', desc: 'Портативный RenPocketPlayer.exe для Windows 10/11', size: '~1 МБ', downloaded: false },
      { id: 'macos', name: 'macOS Wrapper (.zip)', desc: 'Каркас .app бандла без Apple-подписи', size: '~1 МБ', downloaded: false }
    ],
    customIconPath: null,
    customKeystorePath: null
  };

  // Fallback in-memory project for PC/browser preview without Android APK
  const webStore = {
    init() {
      const saved = localStorage.getItem('rp_web_projects_v1');
      if (saved) {
        try { return JSON.parse(saved); } catch (_) {}
      }
      const demo = {
        id: 'demo_sunset',
        title: 'Последний рейс до заката',
        packageId: 'com.renpocket.demo.sunset',
        version: '1.0.0',
        orientation: 'landscape',
        entryScript: 'demo_script.rpy',
        scripts: {
          'demo_script.rpy': '# Загрузи demo_script.rpy или редактируй прямо здесь!\ndefine rin = Character("Рин", color="#7CE8FF")\ndefault trust = 0\n\nlabel start:\n    scene demo_bg_room with fade\n    show demo_char_rin_happy as rin at center with dissolve\n    rin "Привет! Это предпросмотр RenPocket Studio прямо в браузере."\n    menu:\n        "Что делаем дальше?"\n        "Пойти на крышу":\n            $ trust += 1\n            jump rooftop\n        "Остаться в студии":\n            rin "Тогда допишем ещё пару сцен!"\n            return\n\nlabel rooftop:\n    scene demo_bg_rooftop with fade\n    show demo_char_rin_think as rin at center with dissolve\n    rin "С крыши весь город как на ладони. Доверие: [trust]."\n    return\n'
        },
        assets: [
          { name: 'demo_bg_room.png', url: 'demo_bg_room.png', kind: 'image' },
          { name: 'demo_bg_rooftop.png', url: 'demo_bg_rooftop.png', kind: 'image' },
          { name: 'demo_char_rin_happy.png', url: 'demo_char_rin_happy.png', kind: 'image' },
          { name: 'demo_char_rin_think.png', url: 'demo_char_rin_think.png', kind: 'image' }
        ]
      };
      // Try fetching demo_script.rpy if served locally
      fetch('demo_script.rpy').then(r => r.ok ? r.text() : null).then(txt => {
        if (txt && state.activeProject && state.activeProject.id === 'demo_sunset' && !localStorage.getItem('rp_web_projects_v1')) {
          demo.scripts['demo_script.rpy'] = txt;
          if (state.activeScript === 'demo_script.rpy') {
            elCode.value = txt;
            syncEditor();
          }
          this.save([demo]);
        }
      }).catch(() => {});
      return [demo];
    },
    save(list) {
      try { localStorage.setItem('rp_web_projects_v1', JSON.stringify(list)); } catch (_) {}
    }
  };

  // DOM refs
  const elHdrProj = document.getElementById('hdr-project');
  const elHdrStatus = document.getElementById('hdr-status');
  const elProjList = document.getElementById('projects-list');
  const elFileSelect = document.getElementById('file-select');
  const elCode = document.getElementById('code-input');
  const elHighlight = document.getElementById('code-highlight');
  const elGutter = document.getElementById('line-gutter');
  const elDiagBtn = document.getElementById('btn-diagnostics');
  const elLblScene = document.getElementById('lbl-current-scene');
  const elAssetsGrid = document.getElementById('assets-grid');
  const elPreviewFrame = document.getElementById('preview-frame');
  const elPreviewWrap = document.getElementById('preview-wrap');
  const elPreviewLabel = document.getElementById('preview-label-select');
  const elRuntimesList = document.getElementById('runtimes-list');
  const elModal = document.getElementById('studio-modal');
  const elModalTitle = document.getElementById('modal-title');
  const elModalBody = document.getElementById('modal-body');
  const elModalFoot = document.getElementById('modal-foot');
  const elToast = document.getElementById('toast');
  const elUndo = document.getElementById('btn-undo');
  const elRedo = document.getElementById('btn-redo');

  function toast(msg) {
    elToast.textContent = msg;
    elToast.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => elToast.classList.add('hidden'), 2600);
  }

  function setStatus(text, cls) {
    elHdrStatus.textContent = text;
    elHdrStatus.className = 'status-pill ' + (cls || '');
  }

  function openModal(title, bodyHtml, buttons) {
    elModalTitle.textContent = title;
    elModalBody.innerHTML = bodyHtml;
    elModalFoot.innerHTML = '';
    (buttons || []).forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm ' + (b.cls || 'btn-ghost');
      btn.textContent = b.label;
      btn.onclick = () => b.onClick && b.onClick();
      elModalFoot.appendChild(btn);
    });
    elModal.classList.remove('hidden');
  }
  function closeModal() { elModal.classList.add('hidden'); }
  document.getElementById('modal-close').onclick = closeModal;

  // --- Tabs ---
  function switchTab(name) {
    document.querySelectorAll('.nav-btn').forEach((b) => {
      const active = b.dataset.tab === name;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    document.getElementById('tab-' + name).classList.add('active');
    if (name === 'play') launchPreview(false);
    if (name === 'export') refreshRuntimeStatuses();
    if (name === 'assets') renderAssets();
  }
  document.querySelectorAll('.nav-btn').forEach((b) => b.onclick = () => switchTab(b.dataset.tab));

  // Onboarding dismiss
  if (localStorage.getItem('rp_hide_onboarding') === '1') {
    document.getElementById('onboarding-card').classList.add('hidden');
  }
  document.getElementById('btn-dismiss-onboarding').onclick = () => {
    localStorage.setItem('rp_hide_onboarding', '1');
    document.getElementById('onboarding-card').classList.add('hidden');
  };

  // --- Bridge / Storage abstraction ---
  function loadProjects() {
    if (hasBridge) {
      try {
        state.projects = JSON.parse(window.RenPocketBridge.listProjects());
      } catch (e) { toast('Ошибка чтения проектов: ' + e.message); state.projects = []; }
    } else {
      state.projects = webStore.init();
    }
    if (!state.activeProject && state.projects.length > 0) {
      openProject(state.projects[0].id);
    }
    renderProjects();
  }

  function renderProjects() {
    elProjList.innerHTML = '';
    if (!state.projects.length) {
      elProjList.innerHTML = '<div class="info-card"><p class="muted-note">Пока нет проектов. Нажми «+ Новый» сверху!</p></div>';
      return;
    }
    state.projects.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'proj-card' + (state.activeProject && state.activeProject.id === p.id ? ' active' : '');
      card.innerHTML =
        '<div class="proj-top"><div class="proj-meta"><strong>' + escapeHtml(p.title) + '</strong>' +
        '<span>' + escapeHtml(p.packageId || 'com.renpocket.game') + ' · v' + escapeHtml(p.version || '1.0.0') + '</span></div>' +
        '<span class="chip chip-violet">' + escapeHtml(p.orientation === 'portrait' ? '9:16' : '16:9') + '</span></div>' +
        '<div class="proj-actions">' +
        '<button class="btn btn-primary btn-sm" data-act="open">Открыть</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="play">Играть</button>' +
        '<button class="btn btn-danger btn-sm" data-act="del">Удалить</button>' +
        '</div>';
      card.querySelector('[data-act="open"]').onclick = () => { openProject(p.id); switchTab('code'); };
      card.querySelector('[data-act="play"]').onclick = () => { openProject(p.id); switchTab('play'); launchPreview(true); };
      card.querySelector('[data-act="del"]').onclick = () => confirmDeleteProject(p);
      elProjList.appendChild(card);
    });
  }

  function openProject(id) {
    const p = state.projects.find((x) => x.id === id);
    if (!p) return;
    state.activeProject = p;
    elHdrProj.textContent = p.title;
    document.getElementById('exp-title').value = p.title || '';
    document.getElementById('exp-pkg').value = p.packageId || 'com.renpocket.game';
    document.getElementById('exp-ver').value = p.version || '1.0.0';
    document.getElementById('exp-orient').value = p.orientation || 'landscape';

    if (hasBridge) {
      state.scripts = JSON.parse(window.RenPocketBridge.listScripts(id));
      state.assets = JSON.parse(window.RenPocketBridge.listAssets(id));
    } else {
      state.scripts = Object.keys(p.scripts || {});
      state.assets = p.assets || [];
    }
    state.activeScript = state.scripts.includes(p.entryScript) ? p.entryScript : (state.scripts[0] || 'script.rpy');
    renderFileSelect();
    loadScript(state.activeScript);
    renderProjects();
    renderAssets();
  }

  function confirmDeleteProject(p) {
    openModal('Удалить проект?', '<p>Проект <strong>' + escapeHtml(p.title) + '</strong> и все его скрипты/ассеты будут удалены без возможности отмены.</p>', [
      { label: 'Отмена', onClick: closeModal },
      { label: 'Удалить', cls: 'btn-danger', onClick: () => {
        if (hasBridge) window.RenPocketBridge.deleteProject(p.id);
        else { state.projects = state.projects.filter(x => x.id !== p.id); webStore.save(state.projects); }
        if (state.activeProject && state.activeProject.id === p.id) state.activeProject = null;
        closeModal(); loadProjects(); toast('Проект удалён');
      }}
    ]);
  }

  document.getElementById('btn-new-project').onclick = () => {
    openModal('Новый проект',
      '<label style="display:flex;flex-direction:column;gap:4px">Название<input id="np-title" placeholder="Летняя история"></label>' +
      '<label style="display:flex;flex-direction:column;gap:4px">Package ID<input id="np-pkg" value="com.studio.novel"></label>', [
      { label: 'Отмена', onClick: closeModal },
      { label: 'Создать', cls: 'btn-primary', onClick: () => {
        const title = document.getElementById('np-title').value.trim() || 'Новая новелла';
        const pkg = document.getElementById('np-pkg').value.trim() || 'com.studio.novel';
        if (hasBridge) {
          const id = window.RenPocketBridge.createProject(title, pkg);
          loadProjects(); openProject(id);
        } else {
          const id = 'proj_' + Date.now();
          state.projects.push({
            id, title, packageId: pkg, version: '1.0.0', orientation: 'landscape',
            entryScript: 'script.rpy',
            scripts: { 'script.rpy': 'define hero = Character("Герой", color="#22D3EE")\n\nlabel start:\n    scene black\n    hero "Начало новой истории!"\n    return\n' },
            assets: []
          });
          webStore.save(state.projects); loadProjects(); openProject(id);
        }
        closeModal(); switchTab('code'); toast('Проект создан');
      }}
    ]);
  };

  // --- Editor ---
  function renderFileSelect() {
    elFileSelect.innerHTML = '';
    state.scripts.forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name; opt.textContent = name;
      if (name === state.activeScript) opt.selected = true;
      elFileSelect.appendChild(opt);
    });
  }
  elFileSelect.onchange = () => { saveCurrentScript(true); state.activeScript = elFileSelect.value; loadScript(state.activeScript); };

  document.getElementById('btn-new-script').onclick = () => {
    openModal('Новый файл скрипта', '<input id="ns-name" placeholder="chapter2.rpy">', [
      { label: 'Отмена', onClick: closeModal },
      { label: 'Создать', cls: 'btn-primary', onClick: () => {
        let name = (document.getElementById('ns-name').value.trim() || 'chapter.rpy').replace(/[^a-zA-Z0-9._-]/g, '_');
        if (!name.endsWith('.rpy')) name += '.rpy';
        if (hasBridge) window.RenPocketBridge.writeScript(state.activeProject.id, name, '# Новый файл ' + name + '\n\nlabel scene_new:\n    "Текст..."\n    return\n');
        else state.activeProject.scripts[name] = '# Новый файл ' + name + '\n\nlabel scene_new:\n    "Текст..."\n    return\n';
        if (!state.scripts.includes(name)) state.scripts.push(name);
        state.activeScript = name; renderFileSelect(); loadScript(name); closeModal(); toast('Создан ' + name);
      }}
    ]);
  };

  function loadScript(name) {
    if (!state.activeProject) return;
    let txt = '';
    if (hasBridge) txt = window.RenPocketBridge.readScript(state.activeProject.id, name);
    else txt = (state.activeProject.scripts || {})[name] || '';
    elCode.value = txt;
    state.undoStack = [txt]; state.redoStack = [];
    updateUndoButtons();
    syncEditor();
  }

  function saveCurrentScript(silent) {
    if (!state.activeProject || !state.activeScript) return;
    const val = elCode.value;
    if (hasBridge) window.RenPocketBridge.writeScript(state.activeProject.id, state.activeScript, val);
    else { state.activeProject.scripts[state.activeScript] = val; webStore.save(state.projects); }
    if (!silent) setStatus('Сохранено', 'saved');
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function highlightLine(line) {
    let out = escapeHtml(line);
    if (/^\s*#/.test(line)) return '<span class="hl-com">' + out + '</span>';
    out = out.replace(/(&quot;[^&]*&quot;|'[^']*')/g, '<span class="hl-str">$1</span>');
    out = out.replace(/\b(label|menu|if|elif|else|jump|call|return|define|default|Character)\b/g, '<span class="hl-kw">$1</span>');
    out = out.replace(/\b(scene|show|hide|with|at|as|play|stop|music|sound|voice|pause|centered|fade|dissolve|flash|shake)\b/g, '<span class="hl-cmd">$1</span>');
    out = out.replace(/(\$)/g, '<span class="hl-var">$1</span>');
    out = out.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="hl-num">$1</span>');
    return out;
  }

  function findCursorLabel() {
    const pos = elCode.selectionStart || 0;
    const upTo = elCode.value.slice(0, pos).split('\n');
    for (let i = upTo.length - 1; i >= 0; i--) {
      const m = upTo[i].match(/^\s*label\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/);
      if (m) return m[1];
    }
    return 'start';
  }

  function syncEditor() {
    const src = elCode.value;
    const lines = src.split('\n');
    let nums = '';
    for (let i = 1; i <= lines.length; i++) nums += i + '\n';
    elGutter.textContent = nums;
    elHighlight.innerHTML = lines.map(highlightLine).join('\n') + '\n';
    elLblScene.textContent = findCursorLabel();

    const parsed = window.RenPocketParser.parseScript(src, state.activeScript);
    state.lastCompiled = parsed;
    const eCnt = parsed.errors.length;
    const wCnt = parsed.warnings.length;
    if (eCnt > 0) {
      elDiagBtn.className = 'diag-pill err';
      elDiagBtn.textContent = eCnt + '!';
      setStatus(eCnt + ' ош.', 'error');
    } else if (wCnt > 0) {
      elDiagBtn.className = 'diag-pill warn';
      elDiagBtn.textContent = wCnt;
    } else {
      elDiagBtn.className = 'diag-pill ok';
      elDiagBtn.textContent = 'OK';
    }
    // Update label selector in Preview tab
    const curVal = elPreviewLabel.value;
    elPreviewLabel.innerHTML = '';
    (parsed.labelList.length ? parsed.labelList : ['start']).forEach((lbl) => {
      const o = document.createElement('option');
      o.value = lbl; o.textContent = lbl;
      if (lbl === curVal) o.selected = true;
      elPreviewLabel.appendChild(o);
    });
  }

  elCode.addEventListener('scroll', () => {
    elHighlight.scrollTop = elCode.scrollTop;
    elHighlight.scrollLeft = elCode.scrollLeft;
    elGutter.scrollTop = elCode.scrollTop;
  });
  elCode.addEventListener('click', () => { elLblScene.textContent = findCursorLabel(); });
  elCode.addEventListener('keyup', () => { elLblScene.textContent = findCursorLabel(); });

  elCode.addEventListener('input', () => {
    setStatus('Сохраняю…', 'saving');
    syncEditor();
    const cur = elCode.value;
    if (state.undoStack[state.undoStack.length - 1] !== cur) {
      state.undoStack.push(cur);
      if (state.undoStack.length > 60) state.undoStack.shift();
      state.redoStack = [];
      updateUndoButtons();
    }
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => saveCurrentScript(false), 550);
  });

  function updateUndoButtons() {
    elUndo.disabled = state.undoStack.length <= 1;
    elRedo.disabled = state.redoStack.length === 0;
  }
  elUndo.onclick = () => {
    if (state.undoStack.length <= 1) return;
    state.redoStack.push(state.undoStack.pop());
    elCode.value = state.undoStack[state.undoStack.length - 1];
    syncEditor(); saveCurrentScript(false); updateUndoButtons();
  };
  elRedo.onclick = () => {
    if (!state.redoStack.length) return;
    const nxt = state.redoStack.pop();
    state.undoStack.push(nxt);
    elCode.value = nxt;
    syncEditor(); saveCurrentScript(false); updateUndoButtons();
  };

  elDiagBtn.onclick = () => {
    const p = state.lastCompiled;
    if (!p || (!p.errors.length && !p.warnings.length)) {
      toast('Ошибок нет — можно запускать!');
      return;
    }
    const rows = p.errors.map((e) => '<div class="diag-row" data-line="' + e.line + '"><strong>Ошибка · строка ' + e.line + '</strong><div>' + escapeHtml(e.message) + '</div></div>')
      .concat(p.warnings.map((w) => '<div class="diag-row warn" data-line="' + w.line + '"><strong>Предупр. · строка ' + w.line + '</strong><div>' + escapeHtml(w.message) + '</div></div>'))
      .join('');
    openModal('Диагностика сценария', rows, [{ label: 'Закрыть', onClick: closeModal }]);
    elModalBody.querySelectorAll('.diag-row').forEach((r) => {
      r.onclick = () => {
        const ln = parseInt(r.dataset.line, 10) || 1;
        const lines = elCode.value.split('\n');
        let pos = 0;
        for (let i = 0; i < Math.min(ln - 1, lines.length); i++) pos += lines[i].length + 1;
        closeModal(); elCode.focus(); elCode.setSelectionRange(pos, pos);
      };
    });
  };

  // Snippet bar insertion
  function insertAtCursor(txt, cursorBack) {
    const s = elCode.selectionStart || 0;
    const e = elCode.selectionEnd || 0;
    const v = elCode.value;
    elCode.value = v.slice(0, s) + txt + v.slice(e);
    const target = s + txt.length - (cursorBack || 0);
    elCode.focus();
    elCode.setSelectionRange(target, target);
    elCode.dispatchEvent(new Event('input'));
  }
  const SNIPPETS = {
    tab: ['    ', 0],
    colon: [':', 0],
    quotes: ['""', 1],
    label: ['\nlabel scene_name:\n    ', 0],
    scene: ['scene bg_name with fade\n    ', 0],
    show: ['show sprite_name as ch at center with dissolve\n    ', 0],
    hide: ['hide ch with fade\n    ', 0],
    menu: ['menu:\n        "Выбор 1":\n            "Ответ 1"\n        "Выбор 2":\n            "Ответ 2"\n    ', 0],
    jump: ['jump target_label\n    ', 0],
    if: ['if trust >= 1:\n        "Да!"\n    else:\n        "Нет."\n    ', 0],
    var: ['$ trust += 1\n    ', 0],
    play: ['play music "theme.mp3"\n    ', 0],
    color: ['{color=#22D3EE}текст{/color}', 8]
  };
  document.querySelectorAll('.snippet-bar button').forEach((b) => {
    b.onclick = () => {
      const sp = SNIPPETS[b.dataset.snip];
      if (sp) insertAtCursor(sp[0], sp[1]);
    };
  });

  // --- Assets ---
  function renderAssets() {
    elAssetsGrid.innerHTML = '';
    if (!state.assets.length) {
      elAssetsGrid.innerHTML = '<div class="info-card" style="grid-column:1/-1"><p class="muted-note">Нет ассетов. Добавь PNG/JPG/WebP фоны, спрайты или MP3/OGG/WAV аудио.</p></div>';
      return;
    }
    state.assets.forEach((a) => {
      const isImg = /\.(png|jpg|jpeg|webp|gif)$/i.test(a.name);
      const url = hasBridge ? ('https://project.renpocket.local/' + state.activeProject.id + '/' + encodeURIComponent(a.name)) : (a.url || a.name);
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.innerHTML =
        '<div class="asset-thumb">' + (isImg ? '<img src="' + url + '" alt="' + escapeHtml(a.name) + '">' : '<span style="font-size:28px;color:#22D3EE">♪</span>') + '</div>' +
        '<div class="asset-body"><div class="asset-name" title="' + escapeHtml(a.name) + '">' + escapeHtml(a.name) + '</div>' +
        '<div class="asset-foot"><button class="btn btn-ghost btn-sm" style="flex:1;min-height:30px;font-size:11px" data-act="ins">Вставить</button>' +
        '<button class="btn btn-danger btn-sm" style="min-height:30px;padding:0 8px" data-act="del">✕</button></div></div>';
      card.querySelector('[data-act="ins"]').onclick = () => {
        const clean = a.name.replace(/\.(png|jpg|jpeg|webp)$/i, '');
        const line = isImg ? (clean.includes('bg') ? ('scene ' + clean + ' with fade\n    ') : ('show ' + clean + ' as ch at center with dissolve\n    ')) : ('play music "' + a.name + '"\n    ');
        switchTab('code'); insertAtCursor(line, 0); toast('Команда вставлена');
      };
      card.querySelector('[data-act="del"]').onclick = () => {
        openModal('Удалить файл?', '<p>Удалить ассет <strong>' + escapeHtml(a.name) + '</strong>?</p>', [
          { label: 'Отмена', onClick: closeModal },
          { label: 'Удалить', cls: 'btn-danger', onClick: () => {
            if (hasBridge) { window.RenPocketBridge.deleteAsset(state.activeProject.id, a.name); state.assets = JSON.parse(window.RenPocketBridge.listAssets(state.activeProject.id)); }
            else { state.assets = state.assets.filter(x => x.name !== a.name); state.activeProject.assets = state.assets; webStore.save(state.projects); }
            closeModal(); renderAssets(); toast('Файл удалён');
          }}
        ]);
      };
      elAssetsGrid.appendChild(card);
    });
  }

  document.getElementById('btn-add-asset').onclick = () => {
    if (hasBridge) {
      window.RenPocketBridge.pickAsset(state.activeProject.id);
    } else {
      const picker = document.getElementById('web-file-picker');
      picker.accept = 'image/*,audio/*';
      picker.onchange = () => {
        Array.from(picker.files || []).forEach((file) => {
          const reader = new FileReader();
          reader.onload = () => {
            state.assets.push({ name: file.name.replace(/\s+/g, '_'), url: reader.result, kind: file.type.startsWith('audio') ? 'audio' : 'image' });
            state.activeProject.assets = state.assets;
            renderAssets(); toast('Добавлен ' + file.name);
          };
          reader.readAsDataURL(file);
        });
      };
      picker.click();
    }
  };

  // --- Live Preview ---
  function launchPreview(autoStart, jumpLabel) {
    if (!state.activeProject) return;
    saveCurrentScript(true);
    const assetBase = hasBridge ? ('https://project.renpocket.local/' + state.activeProject.id + '/') : '';
    const assetMap = {};
    if (!hasBridge) {
      state.assets.forEach((a) => {
        assetMap[a.name] = a.url || a.name;
        assetMap[a.name.replace(/\.(png|jpg|jpeg|webp)$/i, '')] = a.url || a.name;
      });
    }
    const payload = {
      projectId: state.activeProject.id,
      title: state.activeProject.title,
      entryScript: state.activeScript,
      script: elCode.value,
      assetBase,
      assetMap,
      startLabel: 'start',
      jumpLabel: jumpLabel || elPreviewLabel.value || 'start',
      autoStart: Boolean(autoStart)
    };
    const send = () => elPreviewFrame.contentWindow.postMessage({ type: 'RP_BOOT', payload }, '*');
    try { send(); } catch (_) {}
    elPreviewFrame.onload = send;
  }

  document.getElementById('btn-run-top').onclick = () => { switchTab('play'); launchPreview(true, 'start'); };
  document.getElementById('btn-play-label').onclick = () => {
    const lbl = findCursorLabel();
    switchTab('play'); launchPreview(true, lbl);
  };
  document.getElementById('btn-reload-preview').onclick = () => launchPreview(true, elPreviewLabel.value);
  document.querySelectorAll('.seg-btn').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('.seg-btn').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      elPreviewWrap.className = 'preview-wrap aspect-' + b.dataset.aspect;
    };
  });

  // --- Export & Runtimes ---
  function showProgress(title, pct, msg) {
    const box = document.getElementById('export-progress-box');
    box.classList.remove('hidden');
    document.getElementById('exp-prog-title').textContent = title;
    document.getElementById('exp-prog-pct').textContent = pct + '%';
    document.getElementById('exp-prog-bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    document.getElementById('exp-prog-msg').textContent = msg || '';
  }

  function refreshRuntimeStatuses() {
    if (hasBridge) {
      try {
        const list = JSON.parse(window.RenPocketBridge.getRuntimesStatus());
        list.forEach((item) => {
          const rt = state.runtimes.find(r => r.id === item.id);
          if (rt) { rt.downloaded = item.downloaded; rt.sizeText = item.sizeText || rt.size; rt.bundled = item.bundled; }
        });
      } catch (_) {}
    }
    elRuntimesList.innerHTML = '';
    state.runtimes.forEach((rt) => {
      const row = document.createElement('div');
      row.className = 'export-item';
      const badge = rt.bundled ? '<span class="chip chip-ok">Встроен</span>' : (rt.downloaded ? '<span class="chip chip-ok">Готов</span>' : '<span class="chip chip-warn">Не скачан</span>');
      row.innerHTML =
        '<div class="export-meta"><strong>' + rt.name + ' ' + badge + '</strong><span>' + rt.desc + ' · ' + (rt.sizeText || rt.size) + '</span></div>' +
        '<div class="row-actions"><button class="btn btn-primary btn-sm" data-act="dl">' + (rt.downloaded ? 'Обновить' : 'Скачать') + '</button>' +
        (rt.downloaded ? '<button class="btn btn-danger btn-sm" data-act="rm">✕</button>' : '') + '</div>';
      row.querySelector('[data-act="dl"]').onclick = () => {
        if (!hasBridge) { toast('Загрузка шаблонов доступна в Android APK версии RenPocket Studio'); return; }
        showProgress('Загрузка ' + rt.name, 5, 'Подключение к GitHub Releases…');
        window.RenPocketBridge.downloadRuntime(rt.id);
      };
      const rmBtn = row.querySelector('[data-act="rm"]');
      if (rmBtn) rmBtn.onclick = () => { window.RenPocketBridge.deleteRuntime(rt.id); refreshRuntimeStatuses(); toast('Кэш очищен'); };
      elRuntimesList.appendChild(row);
    });
  }

  function gatherExportConfig() {
    saveCurrentScript(true);
    return JSON.stringify({
      projectId: state.activeProject.id,
      title: document.getElementById('exp-title').value.trim() || state.activeProject.title,
      packageId: document.getElementById('exp-pkg').value.trim() || 'com.renpocket.game',
      version: document.getElementById('exp-ver').value.trim() || '1.0.0',
      orientation: document.getElementById('exp-orient').value || 'landscape',
      entryScript: state.activeScript,
      iconPath: state.customIconPath || '',
      keystorePath: state.customKeystorePath || ''
    });
  }

  document.getElementById('btn-pick-icon').onclick = () => {
    if (hasBridge) window.RenPocketBridge.pickExportIcon();
    else toast('Доступно в Android APK');
  };
  document.getElementById('btn-pick-keystore').onclick = () => {
    if (hasBridge) window.RenPocketBridge.pickKeystore();
    else toast('Доступно в Android APK');
  };
  document.getElementById('btn-export-apk').onclick = () => {
    if (!hasBridge) { toast('Сборка APK работает в Android-приложении RenPocket Studio'); return; }
    showProgress('Сборка Android APK', 10, 'Проверка шаблона и ассетов…');
    window.RenPocketBridge.exportApk(gatherExportConfig());
  };
  document.getElementById('btn-export-web').onclick = () => {
    if (!hasBridge) { toast('В браузере доступен экспорт кода — для PWA ZIP установи APK RenPocket Studio'); return; }
    showProgress('Экспорт Web / PWA', 15, 'Упаковка HTML5, Service Worker и медиа…');
    window.RenPocketBridge.exportWebZip(gatherExportConfig());
  };
  document.getElementById('btn-export-win').onclick = () => {
    if (!hasBridge) { toast('Доступно в Android APK'); return; }
    showProgress('Экспорт Windows ZIP', 15, 'Сборка портативного пакета…');
    window.RenPocketBridge.exportWindowsZip(gatherExportConfig());
  };
  document.getElementById('btn-export-mac').onclick = () => {
    if (!hasBridge) { toast('Доступно в Android APK'); return; }
    showProgress('Экспорт macOS .app', 15, 'Формирование бандла .app…');
    window.RenPocketBridge.exportMacAppZip(gatherExportConfig());
  };
  document.getElementById('btn-export-proj-zip').onclick = () => {
    if (hasBridge) window.RenPocketBridge.exportProjectZip(state.activeProject.id);
    else toast('Доступно в Android APK');
  };
  document.getElementById('btn-import-proj-zip').onclick = () => {
    if (hasBridge) window.RenPocketBridge.importProjectZip();
    else toast('Доступно в Android APK');
  };

  // Cloud GitHub Actions trigger
  document.getElementById('gh-repo').value = localStorage.getItem('rp_gh_repo') || '';
  document.querySelectorAll('.cloud-btn').forEach((btn) => {
    btn.onclick = () => {
      const repo = document.getElementById('gh-repo').value.trim();
      const token = document.getElementById('gh-token').value.trim();
      if (!repo || !token) { toast('Укажи репозиторий user/repo и GitHub Token'); return; }
      localStorage.setItem('rp_gh_repo', repo);
      if (!hasBridge) { toast('Облачный запуск доступен из Android APK'); return; }
      showProgress('GitHub Actions (' + btn.dataset.cloud + ')', 20, 'Отправка workflow_dispatch…');
      window.RenPocketBridge.triggerCloudBuild(repo, token, btn.dataset.cloud, gatherExportConfig());
    };
  });

  // Native callbacks from Kotlin
  window.RP_ON_PROGRESS = function (title, pct, msg) { showProgress(title, pct, msg); };
  window.RP_ON_DONE = function (msg) { showProgress('Готово', 100, msg); toast(msg); refreshRuntimeStatuses(); };
  window.RP_ON_ERROR = function (msg) {
    showProgress('Ошибка', 0, msg);
    openModal('Ошибка операции', '<div style="color:#FCA5A5;font-family:monospace;white-space:pre-wrap;font-size:12px">' + escapeHtml(msg) + '</div>', [{ label: 'Понятно', onClick: closeModal }]);
  };
  window.RP_ON_ASSETS_CHANGED = function () {
    if (!state.activeProject || !hasBridge) return;
    state.assets = JSON.parse(window.RenPocketBridge.listAssets(state.activeProject.id));
    renderAssets(); toast('Ассет добавлен');
  };
  window.RP_ON_ICON_PICKED = function (path, name) {
    state.customIconPath = path;
    document.getElementById('exp-icon-label').textContent = name || 'выбрана иконка';
    toast('Иконка выбрана');
  };
  window.RP_ON_KEYSTORE_PICKED = function (path, name) {
    state.customKeystorePath = path;
    toast('Ключ: ' + (name || 'подключён'));
  };
  window.RP_ON_PROJECTS_CHANGED = function () { loadProjects(); };

  loadProjects();
  refreshRuntimeStatuses();
})();
