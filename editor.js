/* RenPocket Studio v2 — Scene Map, Split-Screen Editor, Action Inspectors, Layout Editor & Publication */
(function () {
  'use strict';

  const S = window.RPS;
  const E = window.RenPocketEngine;
  let currentLayout = null, selectedElId = null;

  function getScene(id) { return (S.proj.scenes || []).find((s) => s.id === id) || null; }
  function getSection(sc, secId) { return sc ? ((sc.sections || []).find((x) => x.id === secId) || sc.sections[0] || null) : null; }

  // ===== SCENE MAP HOME =====
  function renderMapHome() {
    const rec = document.getElementById('recent-scenes'); rec.innerHTML = '';
    const scenes = S.proj.scenes || [];
    const list = S.recentSceneIds.map(getScene).filter(Boolean);
    (list.length ? list : scenes.slice(0, 3)).forEach((sc) => {
      const btn = document.createElement('button'); btn.className = 'list-row-btn';
      btn.innerHTML = '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="14" y2="12"/></svg><span>' + E.escapeHtml(sc.title) + '</span>';
      btn.onclick = () => openScene(sc.id);
      rec.appendChild(btn);
    });
  }
  document.getElementById('btn-open-map-canvas').onclick = () => S.showTab('map-canvas');
  document.getElementById('btn-audit-graph').onclick = () => {
    const issues = E.auditProject(S.proj);
    if (!issues.length) { S.toast('Сюжет проверен — проблем нет!'); return; }
    const html = issues.map((i) => '<button class="act-btn" data-sid="' + i.sceneId + '" style="border-left:3px solid ' + (i.level === 'error' ? '#E05A5A' : '#E5A93C') + '">' + E.escapeHtml(i.message) + '</button>').join('');
    S.openSheet('Аудит сюжета (' + issues.length + ')', html, [{ label: 'Закрыть', onClick: S.closeSheet }]);
    document.querySelectorAll('#sheet-body [data-sid]').forEach((b) => {
      b.onclick = () => { S.closeSheet(); openScene(b.dataset.sid); };
    });
  };

  // ===== INTERACTIVE SCENE MAP CANVAS (dotted grid + minimap + draggable nodes) =====
  function renderMapCanvas() {
    const vp = document.getElementById('map-viewport');
    const nodesEl = document.getElementById('map-nodes');
    const edgesEl = document.getElementById('map-edges');
    const miniNodes = document.getElementById('map-mini-nodes');
    nodesEl.innerHTML = ''; edgesEl.innerHTML = ''; miniNodes.innerHTML = '';
    const issues = E.auditProject(S.proj);
    const issueSet = new Set(issues.map((i) => i.sceneId));

    // Start circle connected to Title / first scene
    const first = getScene('sc_title') || S.proj.scenes[0];
    if (first) {
      const st = document.createElement('div'); st.className = 'map-start-circle';
      st.style.left = Math.max(20, (first.x || 280) - 96) + 'px';
      st.style.top = ((first.y || 290) + 10) + 'px';
      st.textContent = 'Старт';
      nodesEl.appendChild(st);
      addEdge(edgesEl, Math.max(20, (first.x || 280) - 48), (first.y || 290) + 34, first.x || 280, (first.y || 290) + 34, '#CCCCCC');
    }

    (S.proj.scenes || []).forEach((sc) => {
      E.getSceneOutLinks(sc).forEach((lk) => {
        const tgt = getScene(lk.to);
        if (!tgt) return;
        const col = lk.kind === 'choice' ? '#EAEAEA' : (lk.kind === 'cond' ? '#9BA8C7' : '#8A8A8A');
        addEdge(edgesEl, (sc.x || 0) + 156, (sc.y || 0) + 34, tgt.x || 0, (tgt.y || 0) + 34, col);
      });
    });

    (S.proj.scenes || []).forEach((sc) => {
      const node = document.createElement('div');
      node.className = 'map-node' + (sc.id === S.activeSceneId ? ' selected' : '') + (sc.isEnding ? ' is-ending' : '') + (issueSet.has(sc.id) ? ' has-issue' : '');
      node.style.left = (sc.x || 280) + 'px';
      node.style.top = (sc.y || 200) + 'px';
      node.innerHTML = (sc.note ? '<span class="map-note-dot" title="' + E.escapeHtml(sc.note) + '"></span>' : '') +
        '<strong>' + E.escapeHtml(sc.title) + '</strong>' +
        '<span>' + (sc.isEnding ? 'Концовка' : (sc.tag || ((sc.sections || []).reduce((n, s) => n + s.lines.length, 0) + ' стр.'))) + '</span>';

      // Tap to open, drag to move
      let sx = 0, sy = 0, ox = 0, oy = 0, moved = false;
      node.onpointerdown = (e) => {
        sx = e.clientX; sy = e.clientY; ox = sc.x || 0; oy = sc.y || 0; moved = false;
        node.setPointerCapture(e.pointerId);
      };
      node.onpointermove = (e) => {
        if (!node.hasPointerCapture(e.pointerId)) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
        if (moved) {
          sc.x = Math.max(12, Math.round(ox + dx)); sc.y = Math.max(12, Math.round(oy + dy));
          node.style.left = sc.x + 'px'; node.style.top = sc.y + 'px';
        }
      };
      node.onpointerup = (e) => {
        if (moved) { S.persistProject(true); renderMapCanvas(); }
        else openScene(sc.id);
      };
      nodesEl.appendChild(node);

      // Minimap dot
      const md = document.createElement('div'); md.className = 'map-mini-dot';
      md.style.left = ((sc.x || 0) / 1560 * 132) + 'px';
      md.style.top = ((sc.y || 0) / 900 * 78) + 'px';
      md.style.width = '14px'; md.style.height = '7px';
      miniNodes.appendChild(md);
    });

    const syncMini = () => {
      const mv = document.getElementById('map-mini-view');
      mv.style.left = (vp.scrollLeft / 1560 * 132) + 'px';
      mv.style.top = (vp.scrollTop / 900 * 78) + 'px';
      mv.style.width = Math.min(132, vp.clientWidth / 1560 * 132) + 'px';
      mv.style.height = Math.min(78, vp.clientHeight / 900 * 78) + 'px';
    };
    vp.onscroll = syncMini; syncMini();
  }

  function addEdge(svg, x1, y1, x2, y2, color) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const mx = (x1 + x2) / 2;
    line.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ', ' + mx + ' ' + y2 + ', ' + x2 + ' ' + y2);
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', '2');
    line.setAttribute('fill', 'none');
    svg.appendChild(line);
  }

  document.getElementById('btn-map-add').onclick = () => {
    const id = S.uid('sc');
    S.proj.scenes.push({
      id, title: 'Сцена ' + (S.proj.scenes.length + 1), type: 'story',
      x: 560, y: 120 + (S.proj.scenes.length * 40) % 400,
      nextSceneId: '', nextSectionId: '', layoutId: 'lay_adv', isEnding: false,
      note: '', tag: 'Черновик',
      sections: [{ id: S.uid('sec'), name: 'Раздел 1', lines: [{ id: S.uid('ln'), text: 'Новая строка', speakerId: '', actions: [] }] }]
    });
    S.persistProject(true); renderMapCanvas(); S.toast('Сцена создана');
  };
  document.getElementById('btn-map-fit').onclick = () => {
    const vp = document.getElementById('map-viewport'); vp.scrollTo({ left: 160, top: 40, behavior: 'smooth' });
  };
  document.getElementById('btn-map-menu').onclick = () => {
    const html = (S.proj.scenes || []).map((sc) => '<button class="act-btn" data-go="' + sc.id + '">' + E.escapeHtml(sc.title) + '</button>').join('');
    S.openSheet('Перейти к сцене', html, [{ label: 'Закрыть', onClick: S.closeSheet }]);
    document.querySelectorAll('#sheet-body [data-go]').forEach((b) => { b.onclick = () => { S.closeSheet(); openScene(b.dataset.go); }; });
  };

  function openScene(sceneId, sectionId) {
    const sc = getScene(sceneId); if (!sc) return;
    S.activeSceneId = sc.id;
    const sec = getSection(sc, sectionId);
    S.activeSectionId = sec ? sec.id : '';
    S.activeLineIdx = 0;
    S.recentSceneIds = [sc.id].concat(S.recentSceneIds.filter((x) => x !== sc.id)).slice(0, 4);
    S.showTab('scene-editor');
    showSeLines();
  }

  // ===== SPLIT-SCREEN SCENE EDITOR =====
  function showSeLines() {
    document.getElementById('se-action-view').classList.remove('active');
    document.getElementById('se-lines-view').classList.add('active');
    document.getElementById('se-cursor-bar').classList.add('hidden');
  }
  function showSeAction(crumbTitle) {
    document.getElementById('se-lines-view').classList.remove('active');
    document.getElementById('se-action-view').classList.add('active');
    document.getElementById('act-crumb-sep').classList.toggle('hidden', !crumbTitle);
    document.getElementById('act-crumb-title').textContent = crumbTitle || '';
  }

  document.getElementById('btn-toggle-se-prev').onclick = () => {
    document.getElementById('se-preview-box').classList.toggle('collapsed');
  };
  document.getElementById('btn-se-debug').onclick = () => {
    const rows = (S.proj.variables || []).map((v) => '<div class="row-gap" style="justify-content:space-between"><span>' + E.escapeHtml(v.name) + '</span><span class="badge">' + E.escapeHtml(String(v.defaultValue)) + '</span></div>').join('');
    S.openSheet('Переменные проекта (Debug)', rows, [{ label: 'Закрыть', onClick: S.closeSheet }]);
  };

  function updateSplitPreview() {
    const iframe = document.getElementById('se-iframe');
    if (!S.proj || !iframe) return;
    const payload = {
      project: S.proj,
      assetBase: S.hasBridge ? ('https://project.renpocket.local/' + S.activeId + '/') : '',
      assetMap: S.hasBridge ? {} : S.mediaUrls,
      mode: 'frame',
      sceneId: S.activeSceneId,
      sectionId: S.activeSectionId,
      lineIdx: S.activeLineIdx
    };
    const send = () => iframe.contentWindow.postMessage({ type: 'RP_BOOT', payload }, '*');
    try { send(); } catch (_) {}
    iframe.onload = send;
  }

  function refreshSceneEditor() {
    const sc = getScene(S.activeSceneId) || S.proj.scenes[0];
    if (!sc) return;
    const sec = getSection(sc, S.activeSectionId);
    if (!sec) return;
    document.getElementById('se-section-title').textContent = sc.title + ' · ' + sec.name;
    const listEl = document.getElementById('se-lines-list');
    listEl.innerHTML = '';
    (sec.lines || []).forEach((ln, idx) => {
      const row = document.createElement('div');
      row.className = 'se-line' + (idx === S.activeLineIdx ? ' active' : '');
      const icons = (ln.actions || []).map((a) => {
        if (a.type === 'bg' && a.file) return '<img class="mini-act-thumb" src="' + S.resUrl(a.file) + '">';
        if (a.type === 'char' && a.file) return '<img class="mini-act-thumb" src="' + S.resUrl(a.file) + '">';
        if (a.type === 'sfx' || a.type === 'bgm' || a.type === 'voice') return '<span class="muted-xs">♪</span>';
        if (a.type === 'choice' || a.type === 'condition' || a.type === 'jump' || a.type === 'random') return '<span class="muted-xs">⑂</span>';
        return '';
      }).join('');
      row.innerHTML = '<div class="se-ln">' + (idx + 1) + '</div>' +
        '<div class="se-ltxt ' + (ln.text ? '' : 'empty') + '">' + (ln.text ? E.formatInlineChips(ln.text, S.proj) : '(пустая строка)') + '</div>' +
        '<div class="se-licons">' + icons + '</div>';
      row.onclick = () => {
        S.activeLineIdx = idx;
        refreshSceneEditor();
      };
      listEl.appendChild(row);
    });
    updateSplitPreview();
  }

  function getActiveLine() {
    const sc = getScene(S.activeSceneId);
    const sec = getSection(sc, S.activeSectionId);
    if (!sc || !sec) return null;
    if (!sec.lines.length) sec.lines.push({ id: S.uid('ln'), text: '', speakerId: '', actions: [] });
    S.activeLineIdx = Math.max(0, Math.min(sec.lines.length - 1, S.activeLineIdx));
    return { sc, sec, line: sec.lines[S.activeLineIdx] };
  }

  // Batch Text Import
  document.getElementById('btn-se-batch').onclick = () => {
    S.openSheet('Вставить черновик текстом',
      '<p class="muted-xs">Каждая непустая строка станет отдельной строкой-битом в текущем разделе:</p>' +
      '<textarea id="bt-area" style="min-height:140px" placeholder="Привет!\nКак дела?\nПойдём на крышу..."></textarea>', [
      { label: 'Отмена', onClick: S.closeSheet },
      { label: 'Разбить на строки', cls: 'btn-solid btn-sm', onClick: () => {
        const ctx = getActiveLine(); if (!ctx) return;
        const rows = document.getElementById('bt-area').value.split('\n').map((s) => s.trim()).filter(Boolean);
        S.pushUndo();
        rows.forEach((t) => ctx.sec.lines.push({ id: S.uid('ln'), text: t, speakerId: '', useCustomName: false, customName: '', appendPrev: false, layoutId: ctx.sc.layoutId || 'lay_adv', actions: [] }));
        S.persistProject(true); S.closeSheet(); refreshSceneEditor(); S.toast('Добавлено строк: ' + rows.length);
      }}
    ]);
  };

  // Bottom sticky toolbar (< ^ v > + ↺ ↻ ⋯)
  document.getElementById('tb-up').onclick = () => { if (S.activeLineIdx > 0) { S.activeLineIdx--; refreshSceneEditor(); } };
  document.getElementById('tb-down').onclick = () => {
    const ctx = getActiveLine();
    if (ctx && S.activeLineIdx < ctx.sec.lines.length - 1) { S.activeLineIdx++; refreshSceneEditor(); }
  };
  document.getElementById('tb-prev').onclick = () => document.getElementById('tb-up').click();
  document.getElementById('tb-next').onclick = () => document.getElementById('tb-down').click();
  document.getElementById('tb-undo').onclick = S.undo;
  document.getElementById('tb-redo').onclick = S.redo;
  document.getElementById('tb-add').onclick = openActionPicker;
  document.getElementById('btn-act-back').onclick = openActionPicker;
  document.getElementById('btn-act-close').onclick = showSeLines;

  document.getElementById('tb-more').onclick = () => {
    S.openSheet('Меню сцены',
      '<button class="act-btn" id="tm-prev">▶ Предпросмотр с этой строки</button>' +
      '<button class="act-btn" id="tm-addline">+ Добавить пустую строку</button>' +
      '<button class="act-btn" id="tm-secs">≡ Разделы сцены</button>' +
      '<button class="act-btn" id="tm-scset">⚙ Настройки / концовка / заметка</button>' +
      '<button class="act-btn" id="tm-map">⊞ Вернуться на карту сцен</button>' +
      '<button class="btn-danger" id="tm-delline">Удалить выбранную строку</button>', []);
    document.getElementById('tm-prev').onclick = () => { S.closeSheet(); S.openPlayerOverlay(S.activeSceneId, S.activeSectionId, S.activeLineIdx); };
    document.getElementById('tm-addline').onclick = () => {
      const ctx = getActiveLine(); if (!ctx) return; S.pushUndo();
      ctx.sec.lines.splice(S.activeLineIdx + 1, 0, { id: S.uid('ln'), text: '', speakerId: '', useCustomName: false, customName: '', appendPrev: false, layoutId: ctx.sc.layoutId || 'lay_adv', actions: [] });
      S.activeLineIdx++; S.persistProject(true); S.closeSheet(); refreshSceneEditor();
    };
    document.getElementById('tm-secs').onclick = () => {
      const ctx = getActiveLine(); if (!ctx) return;
      const html = ctx.sc.sections.map((s) => '<button class="act-btn" data-sec="' + s.id + '">' + E.escapeHtml(s.name) + ' (' + s.lines.length + ' стр.)</button>').join('') +
        '<button class="btn-solid btn-sm" id="add-new-sec">+ Новый раздел</button>';
      S.openSheet('Разделы «' + ctx.sc.title + '»', html, []);
      document.querySelectorAll('#sheet-body [data-sec]').forEach((b) => { b.onclick = () => { S.activeSectionId = b.dataset.sec; S.activeLineIdx = 0; S.closeSheet(); refreshSceneEditor(); }; });
      document.getElementById('add-new-sec').onclick = () => {
        const ns = { id: S.uid('sec'), name: 'Раздел ' + (ctx.sc.sections.length + 1), lines: [{ id: S.uid('ln'), text: '', speakerId: '', actions: [] }] };
        ctx.sc.sections.push(ns); S.activeSectionId = ns.id; S.activeLineIdx = 0; S.persistProject(true); S.closeSheet(); refreshSceneEditor();
      };
    };
    document.getElementById('tm-scset').onclick = () => {
      const sc = getScene(S.activeSceneId); if (!sc) return;
      S.openSheet('Настройки сцены',
        '<div class="form-stack">' +
        '<label>Название<input id="ss-title" type="text" value="' + E.escapeHtml(sc.title) + '"></label>' +
        '<label>Заметка / стикер<input id="ss-note" type="text" value="' + E.escapeHtml(sc.note || '') + '"></label>' +
        '<label>Следующая сцена (авто-переход)<select id="ss-next"><option value="">Нет</option>' + sceneOpts(sc.nextSceneId) + '</select></label>' +
        '<label class="toggle-line"><span>Это концовка</span><input id="ss-end" type="checkbox" ' + (sc.isEnding ? 'checked' : '') + '></label>' +
        '<label>Тип концовки<select id="ss-etype"><option value="good" ' + (sc.endingType === 'good' ? 'selected' : '') + '>Хорошая</option><option value="neutral" ' + (sc.endingType === 'neutral' ? 'selected' : '') + '>Нейтральная</option><option value="bad" ' + (sc.endingType === 'bad' ? 'selected' : '') + '>Плохая</option><option value="secret" ' + (sc.endingType === 'secret' ? 'selected' : '') + '>Секретная</option></select></label>' +
        '</div>', [{ label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
          sc.title = document.getElementById('ss-title').value.trim() || sc.title;
          sc.note = document.getElementById('ss-note').value;
          sc.nextSceneId = document.getElementById('ss-next').value;
          sc.isEnding = document.getElementById('ss-end').checked;
          sc.endingType = document.getElementById('ss-etype').value;
          S.persistProject(true); S.closeSheet(); refreshSceneEditor();
        }}]);
    };
    document.getElementById('tm-map').onclick = () => { S.closeSheet(); S.showTab('map-canvas'); };
    document.getElementById('tm-delline').onclick = () => {
      const ctx = getActiveLine(); if (!ctx || ctx.sec.lines.length <= 1) { S.toast('Нужна хотя бы 1 строка'); return; }
      S.pushUndo(); ctx.sec.lines.splice(S.activeLineIdx, 1); S.activeLineIdx = Math.max(0, S.activeLineIdx - 1);
      S.persistProject(true); S.closeSheet(); refreshSceneEditor();
    };
  };
  document.getElementById('btn-se-sec-more').onclick = () => document.getElementById('tb-more').click();

  function sceneOpts(selectedId) {
    return (S.proj.scenes || []).map((s) => '<option value="' + s.id + '" ' + (s.id === selectedId ? 'selected' : '') + '>' + E.escapeHtml(s.title) + '</option>').join('');
  }
  function varOpts(selectedId) {
    return (S.proj.variables || []).map((v) => '<option value="' + v.id + '" ' + (v.id === selectedId ? 'selected' : '') + '>' + E.escapeHtml(v.name) + '</option>').join('');
  }
  function animOpts(selectedId) {
    return '<option value="">Выберите анимацию</option>' + (S.proj.resources.animations || []).map((a) => '<option value="' + a.id + '" ' + (a.id === selectedId ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('');
  }
  function allImageFiles() {
    const r = S.proj.resources.images;
    return [].concat(r.Background || [], r.CG || [], r.UI || []);
  }
  function findOrCreateAct(line, type, defaults) {
    let a = (line.actions || []).find((x) => x.type === type);
    if (!a) { a = Object.assign({ id: S.uid('act'), type }, defaults || {}); line.actions.push(a); }
    return a;
  }

  // ===== FULL ACTION PICKER (RouteVN Categories) =====
  function openActionPicker() {
    showSeAction('');
    const body = document.getElementById('se-action-body');
    const groups = [
      ['Диалог', [['text', 'Текстовое окно']]],
      ['Графика', [['screen', 'Экран'], ['bg', 'Фон'], ['char', 'Спрайты персонажей'], ['visuals', 'Визуальные элементы'], ['hotspots', 'Кликабельные зоны (Hotspots)'], ['particles', 'Частицы']]],
      ['Аудио', [['bgm', 'Фоновая музыка'], ['voice', 'Голос'], ['sfx', 'Звуковые эффекты']]],
      ['Навигация', [['choice', 'Варианты выбора'], ['textInput', 'Ввод текста'], ['transition', 'Настройки перехода между строками'], ['jump', 'Переход к разделу'], ['control', 'Управление']]],
      ['Логика', [['varSet', 'Изменение переменной'], ['random', 'Случайный выбор'], ['condition', 'Условие']]]
    ];
    body.innerHTML = groups.map(([g, items]) =>
      '<div class="act-group-title">' + g + '</div>' + items.map(([k, lbl]) => '<button class="act-btn" data-ak="' + k + '">' + lbl + '</button>').join('')
    ).join('');
    body.querySelectorAll('[data-ak]').forEach((b) => { b.onclick = () => openInspector(b.dataset.ak); });
  }

  function openInspector(kind) {
    const ctx = getActiveLine(); if (!ctx) return;
    const { line } = ctx;
    const body = document.getElementById('se-action-body');
    const curBar = document.getElementById('se-cursor-bar');
    curBar.classList.add('hidden');

    if (kind === 'text') {
      showSeAction('Текстовое окно');
      curBar.classList.remove('hidden');
      const lays = (S.proj.resources.layouts || []).map((l) => '<option value="' + l.id + '" ' + (l.id === line.layoutId ? 'selected' : '') + '>' + E.escapeHtml(l.name) + '</option>').join('');
      const chars = '<option value="">Нет (нарратор)</option>' + (S.proj.characters || []).map((c) => '<option value="' + c.id + '" ' + (c.id === line.speakerId ? 'selected' : '') + '>' + E.escapeHtml(c.name) + '</option>').join('');
      body.innerHTML =
        '<label class="lbl">Макет<select id="in-lay">' + lays + '</select></label>' +
        '<label class="lbl">Текст реплики<textarea id="in-txt" style="min-height:84px">' + E.escapeHtml(line.text || '') + '</textarea></label>' +
        '<div class="row-gap"><button id="in-insvar" class="btn-outline btn-sm">+ Переменная</button></div>' +
        '<label class="lbl">Говорящий<select id="in-spk">' + chars + '</select></label>' +
        '<div class="lbl">Своё имя *</div><div class="seg-group" id="in-cname-seg"><button data-v="0" class="' + (!line.useCustomName ? 'active' : '') + '">Нет</button><button data-v="1" class="' + (line.useCustomName ? 'active' : '') + '">Да</button></div>' +
        '<input id="in-cname" type="text" placeholder="Имя в плашке (напр. ???)" value="' + E.escapeHtml(line.customName || '') + '" class="' + (line.useCustomName ? '' : 'hidden') + '">' +
        '<div class="lbl">Дописать к предыдущей строке *</div><div class="seg-group" id="in-app-seg"><button data-v="0" class="' + (!line.appendPrev ? 'active' : '') + '">Нет</button><button data-v="1" class="' + (line.appendPrev ? 'active' : '') + '">Да</button></div>' +
        '<button id="in-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      let useCustom = Boolean(line.useCustomName), appendPrev = Boolean(line.appendPrev);
      body.querySelectorAll('#in-cname-seg button').forEach((b) => { b.onclick = () => { useCustom = b.dataset.v === '1'; body.querySelectorAll('#in-cname-seg button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); document.getElementById('in-cname').classList.toggle('hidden', !useCustom); }; });
      body.querySelectorAll('#in-app-seg button').forEach((b) => { b.onclick = () => { appendPrev = b.dataset.v === '1'; body.querySelectorAll('#in-app-seg button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
      const ta = document.getElementById('in-txt');
      document.getElementById('in-insvar').onclick = () => {
        const html = (S.proj.variables || []).map((v) => '<button class="act-btn" data-vi="' + v.id + '">' + E.escapeHtml(v.name) + '</button>').join('');
        S.openSheet('Вставить переменную', html, []);
        document.querySelectorAll('#sheet-body [data-vi]').forEach((b) => {
          b.onclick = () => {
            const p = ta.selectionStart || ta.value.length;
            ta.value = ta.value.slice(0, p) + '{{var:' + b.dataset.vi + '}}' + ta.value.slice(p);
            S.closeSheet(); ta.focus();
          };
        });
      };
      curBar.querySelectorAll('[data-cur]').forEach((b) => {
        b.onclick = () => {
          const act = b.dataset.cur;
          if (act === 'home') ta.setSelectionRange(0, 0);
          else if (act === 'end') ta.setSelectionRange(ta.value.length, ta.value.length);
          else if (act === 'left') ta.setSelectionRange(Math.max(0, ta.selectionStart - 1), Math.max(0, ta.selectionStart - 1));
          else if (act === 'right') ta.setSelectionRange(Math.min(ta.value.length, ta.selectionStart + 1), Math.min(ta.value.length, ta.selectionStart + 1));
          else if (act === 'var') document.getElementById('in-insvar').click();
          else if (act === 'copy') { navigator.clipboard && navigator.clipboard.writeText(ta.value).catch(() => {}); S.toast('Скопировано'); }
          else if (act === 'paste') { navigator.clipboard && navigator.clipboard.readText().then((t) => { ta.value += t; }).catch(() => {}); }
          ta.focus();
        };
      });
      document.getElementById('in-apply').onclick = () => {
        S.pushUndo(); line.layoutId = document.getElementById('in-lay').value;
        line.text = ta.value; line.speakerId = document.getElementById('in-spk').value;
        line.useCustomName = useCustom; line.customName = document.getElementById('in-cname').value;
        line.appendPrev = appendPrev; S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'bg') {
      showSeAction('Фон');
      const act = findOrCreateAct(line, 'bg', { file: 'demo_bg_room.png', transformMode: 'list', transformId: 'tr_cc', animId: 'an_crossfade', filter: 'none', galleryCg: false });
      const imgs = allImageFiles().map((i) => '<option value="' + i.file + '" ' + (i.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(i.name) + '</option>').join('');
      const tr = (S.proj.resources.transforms || []).find((t) => t.id === act.transformId) || { x: 960, y: 540, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 0.5, rotation: 0, pivotX: 960, pivotY: 540 };
      body.innerHTML =
        '<div class="media-card"><div class="media-thumb" style="height:108px"><img id="bg-prev" src="' + S.resUrl(act.file) + '"></div><div class="media-cap"><select id="bg-file">' + imgs + '</select></div></div>' +
        '<div class="lbl">Трансформация</div><div class="seg-group" id="bg-tmode"><button data-m="list" class="' + (act.transformMode !== 'manual' ? 'active' : '') + '">Из списка</button><button data-m="manual" class="' + (act.transformMode === 'manual' ? 'active' : '') + '">Вручную</button></div>' +
        '<div class="coords-box"><div>Позиция <b>' + tr.x + '; ' + tr.y + '</b></div><div>Масштаб <b>' + tr.scaleX + ' x ' + tr.scaleY + '</b></div><div>Якорь <b>' + tr.anchorX + '; ' + tr.anchorY + '</b></div><div>Поворот <b>' + tr.rotation + '°</b></div></div>' +
        '<label class="lbl">Анимация<select id="bg-anim">' + animOpts(act.animId) + '</select></label>' +
        '<label class="lbl">Фильтр атмосферы<select id="bg-flt"><option value="none">Без фильтра</option><option value="night">Ночь</option><option value="sunset">Закат</option><option value="cold">Холод</option><option value="sepia">Сепия</option><option value="blur">Размытие</option><option value="vhs">VHS</option></select></label>' +
        '<label class="toggle-line"><span>Открыть в Галерее CG</span><input id="bg-cg" type="checkbox" ' + (act.galleryCg ? 'checked' : '') + '></label>' +
        '<button id="bg-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('bg-flt').value = act.filter || 'none';
      document.getElementById('bg-file').onchange = (e) => { document.getElementById('bg-prev').src = S.resUrl(e.target.value); };
      body.querySelectorAll('#bg-tmode button').forEach((b) => { b.onclick = () => { act.transformMode = b.dataset.m; body.querySelectorAll('#bg-tmode button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
      document.getElementById('bg-apply').onclick = () => {
        S.pushUndo(); act.file = document.getElementById('bg-file').value; act.animId = document.getElementById('bg-anim').value;
        act.filter = document.getElementById('bg-flt').value; act.galleryCg = document.getElementById('bg-cg').checked;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'char') {
      showSeAction('Персонажи');
      const act = findOrCreateAct(line, 'char', { charId: (S.proj.characters[0] && S.proj.characters[0].id) || '', file: 'demo_char_rin_happy.png', slot: 'rin', remove: false, transformMode: 'list', transformId: 'tr_bc', animId: 'an_posauto' });
      const chOpts = (S.proj.characters || []).map((c) => '<option value="' + c.id + '" ' + (c.id === act.charId ? 'selected' : '') + '>' + E.escapeHtml(c.name) + '</option>').join('');
      const trOpts = (S.proj.resources.transforms || []).map((t) => '<option value="' + t.id + '" ' + (t.id === act.transformId ? 'selected' : '') + '>' + E.escapeHtml(t.name) + '</option>').join('');
      const curChar = (S.proj.characters || []).find((c) => c.id === act.charId);
      const spOpts = curChar ? (curChar.sprites || []).map((sp) => '<option value="' + sp.file + '" ' + (sp.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(sp.name) + '</option>').join('') : '';
      body.innerHTML =
        '<label class="lbl">Персонаж<select id="ch-sel">' + chOpts + '</select></label>' +
        '<div class="media-card"><div class="media-thumb checker contain" style="height:126px"><img id="ch-prev" src="' + S.resUrl(act.file) + '"></div><div class="media-cap"><select id="ch-spr">' + spOpts + '</select></div></div>' +
        '<div class="lbl">Позиция</div><div class="seg-group" id="ch-tmode"><button data-m="list" class="' + (act.transformMode !== 'manual' ? 'active' : '') + '">Из списка</button><button data-m="manual" class="' + (act.transformMode === 'manual' ? 'active' : '') + '">Вручную</button></div>' +
        '<select id="ch-tr">' + trOpts + '</select>' +
        '<label class="lbl">Анимация<select id="ch-anim">' + animOpts(act.animId) + '</select></label>' +
        '<label class="toggle-line"><span>Скрыть персонажа со сцены</span><input id="ch-rem" type="checkbox" ' + (act.remove ? 'checked' : '') + '></label>' +
        '<button id="ch-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('ch-spr').onchange = (e) => { document.getElementById('ch-prev').src = S.resUrl(e.target.value); };
      document.getElementById('ch-apply').onclick = () => {
        S.pushUndo(); act.charId = document.getElementById('ch-sel').value; act.slot = act.charId;
        act.file = document.getElementById('ch-spr').value || act.file; act.transformId = document.getElementById('ch-tr').value;
        act.animId = document.getElementById('ch-anim').value; act.remove = document.getElementById('ch-rem').checked;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'visuals') {
      showSeAction('Визуальные элементы');
      const act = findOrCreateAct(line, 'visuals', { items: [] });
      body.innerHTML = '<div class="lbl">Передний план</div>' +
        (act.items || []).map((it, idx) => '<div class="var-card"><div class="var-top"><strong>' + E.escapeHtml(it.name || it.file) + '</strong><button class="btn-danger" style="min-height:28px;padding:0 8px" data-rm="' + idx + '">✕</button></div><span class="muted-xs">Непрозрачность: ' + (it.opacity == null ? 1 : it.opacity) + '</span></div>').join('') +
        '<button id="vs-add" class="btn-outline">+ Добавить визуальный элемент</button>' +
        '<button id="vs-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('vs-add').onclick = () => {
        const imgs = allImageFiles();
        act.items.push({ id: S.uid('vi'), name: 'Оверлей ' + (act.items.length + 1), file: (imgs[0] && imgs[0].file) || 'ui_dialogue_box.png', layoutId: 'lay_adv', transformId: 'tr_cc', opacity: 0.9 });
        openInspector('visuals');
      };
      body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { act.items.splice(+b.dataset.rm, 1); openInspector('visuals'); }; });
      document.getElementById('vs-apply').onclick = () => { S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'hotspots') {
      showSeAction('Кликабельные зоны');
      const act = findOrCreateAct(line, 'hotspots', { items: [] });
      body.innerHTML = (act.items || []).map((h, i) => '<div class="var-card"><strong>' + E.escapeHtml(h.name) + '</strong><span class="muted-xs">X:' + h.x + '% Y:' + h.y + '% W:' + h.w + '% H:' + h.h + '%</span></div>').join('') +
        '<button id="hs-add" class="btn-outline">+ Добавить зону на кадр</button>' +
        '<button id="hs-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('hs-add').onclick = () => {
        act.items.push({ id: S.uid('hs'), name: 'Зона ' + (act.items.length + 1), x: 35, y: 35, w: 22, h: 20, targetSceneId: '', mutations: [] });
        openInspector('hotspots');
      };
      document.getElementById('hs-apply').onclick = () => { S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'bgm') {
      showSeAction('Фоновая музыка');
      const act = findOrCreateAct(line, 'bgm', { file: '', stop: false, loop: true, volume: 80, effectId: '' });
      const bgms = '<option value="">Не выбрано</option>' + (S.proj.resources.audio.BGM || []).map((a) => '<option value="' + a.file + '" ' + (a.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('');
      body.innerHTML =
        '<div class="row-gap" style="justify-content:space-between"><span class="muted">Канал фоновой музыки</span><span class="muted">0:00</span></div>' +
        '<select id="bgm-file">' + bgms + '</select>' +
        '<label class="lbl">Громкость: ' + act.volume + '<input id="bgm-vol" type="range" min="0" max="100" value="' + act.volume + '"></label>' +
        '<label class="toggle-line"><span>Остановить музыку</span><input id="bgm-stop" type="checkbox" ' + (act.stop ? 'checked' : '') + '></label>' +
        '<button id="bgm-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('bgm-apply').onclick = () => {
        act.file = document.getElementById('bgm-file').value; act.volume = +document.getElementById('bgm-vol').value;
        act.stop = document.getElementById('bgm-stop').checked; S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'sfx' || kind === 'voice') {
      showSeAction(kind === 'sfx' ? 'Звуковые эффекты' : 'Голос');
      const act = findOrCreateAct(line, kind, { file: '', loop: false, applyMode: 'line', stopMode: 'instant', volume: 100 });
      const pool = kind === 'sfx' ? (S.proj.resources.audio.SFX || []) : (S.proj.resources.audio.Voice || []);
      const opts = '<option value="">Не выбрано</option>' + pool.map((a) => '<option value="' + a.file + '" ' + (a.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('');
      body.innerHTML =
        '<select id="sx-file">' + opts + '</select>' +
        '<div class="lbl">Зациклить</div><div class="seg-group" id="sx-loop"><button data-v="0" class="' + (!act.loop ? 'active' : '') + '">Не зацикливать</button><button data-v="1" class="' + (act.loop ? 'active' : '') + '">Зациклить</button></div>' +
        '<div class="lbl">Режим применения</div><div class="seg-group" id="sx-mode"><button data-v="line" class="' + (act.applyMode === 'line' ? 'active' : '') + '">На одну строку</button><button data-v="persist" class="' + (act.applyMode === 'persist' ? 'active' : '') + '">Постоянно</button></div>' +
        '<div class="lbl">Прерывание</div><div class="seg-group" id="sx-stop"><button data-v="instant" class="' + (act.stopMode === 'instant' ? 'active' : '') + '">Сразу</button><button data-v="endloop" class="' + (act.stopMode === 'endloop' ? 'active' : '') + '">В конце цикла</button></div>' +
        '<label class="lbl">Громкость<input id="sx-vol" type="range" min="0" max="100" value="' + act.volume + '"></label>' +
        '<button id="sx-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      ['sx-loop', 'sx-mode', 'sx-stop'].forEach((gid) => {
        body.querySelectorAll('#' + gid + ' button').forEach((b) => { b.onclick = () => { body.querySelectorAll('#' + gid + ' button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
      });
      document.getElementById('sx-apply').onclick = () => {
        act.file = document.getElementById('sx-file').value;
        act.loop = body.querySelector('#sx-loop .active').dataset.v === '1';
        act.applyMode = body.querySelector('#sx-mode .active').dataset.v;
        act.stopMode = body.querySelector('#sx-stop .active').dataset.v;
        act.volume = +document.getElementById('sx-vol').value;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'choice') {
      openChoiceListInspector(line);
    } else if (kind === 'condition') {
      showSeAction('Условие');
      const act = findOrCreateAct(line, 'condition', { varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '>=', value: '1', thenSceneId: '', elseSceneId: '' });
      body.innerHTML =
        '<label class="lbl">Переменная<select id="cd-var">' + varOpts(act.varId) + '</select></label>' +
        '<div class="two-col"><label class="lbl">Оператор<select id="cd-op"><option>==</option><option>!=</option><option>&gt;=</option><option>&gt;</option><option>&lt;=</option><option>&lt;</option></select></label><label class="lbl">Значение<input id="cd-val" type="text" value="' + E.escapeHtml(act.value) + '"></label></div>' +
        '<label class="lbl">Если ДА → сцена<select id="cd-then"><option value="">Продолжить</option>' + sceneOpts(act.thenSceneId) + '</select></label>' +
        '<label class="lbl">Если НЕТ → сцена<select id="cd-else"><option value="">Продолжить</option>' + sceneOpts(act.elseSceneId) + '</select></label>' +
        '<button id="cd-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('cd-op').value = act.op || '>=';
      document.getElementById('cd-apply').onclick = () => {
        act.varId = document.getElementById('cd-var').value; act.op = document.getElementById('cd-op').value;
        act.value = document.getElementById('cd-val').value; act.thenSceneId = document.getElementById('cd-then').value;
        act.elseSceneId = document.getElementById('cd-else').value; S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'varSet') {
      showSeAction('Изменение переменной');
      const act = findOrCreateAct(line, 'varSet', { varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '+=', value: '1' });
      body.innerHTML =
        '<label class="lbl">Переменная<select id="vs-var">' + varOpts(act.varId) + '</select></label>' +
        '<div class="two-col"><label class="lbl">Операция<select id="vs-op"><option value="=">=</option><option value="+=">+=</option><option value="-=">-=</option><option value="*=">*=</option><option value="toggle">Переключить флаг</option></select></label><label class="lbl">Значение<input id="vs-val" type="text" value="' + E.escapeHtml(act.value) + '"></label></div>' +
        '<button id="vs-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('vs-op').value = act.op || '+=';
      document.getElementById('vs-app').onclick = () => {
        act.varId = document.getElementById('vs-var').value; act.op = document.getElementById('vs-op').value; act.value = document.getElementById('vs-val').value;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'random') {
      showSeAction('Случайный выбор');
      const act = findOrCreateAct(line, 'random', { branches: [{ id: S.uid('rb'), weight: 50, sceneId: '' }, { id: S.uid('rb'), weight: 50, sceneId: '' }] });
      body.innerHTML = act.branches.map((br, i) => '<div class="two-col"><input type="number" data-rw="' + i + '" value="' + br.weight + '" placeholder="Вес"><select data-rs="' + i + '"><option value="">Продолжить</option>' + sceneOpts(br.sceneId) + '</select></div>').join('') +
        '<button id="rn-add" class="btn-outline">+ Добавить исход</button><button id="rn-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('rn-add').onclick = () => { act.branches.push({ id: S.uid('rb'), weight: 25, sceneId: '' }); openInspector('random'); };
      document.getElementById('rn-app').onclick = () => {
        act.branches.forEach((br, i) => { br.weight = +body.querySelector('[data-rw="' + i + '"]').value || 1; br.sceneId = body.querySelector('[data-rs="' + i + '"]').value; });
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'jump') {
      showSeAction('Переход к разделу');
      const act = findOrCreateAct(line, 'jump', { sceneId: '', sectionId: '' });
      body.innerHTML = '<label class="lbl">Сцена<select id="jm-sc"><option value="">Не выбрано</option>' + sceneOpts(act.sceneId) + '</select></label>' +
        '<button id="jm-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('jm-app').onclick = () => { act.sceneId = document.getElementById('jm-sc').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'textInput') {
      showSeAction('Ввод текста');
      const act = findOrCreateAct(line, 'textInput', { varId: 'var_player_name', prompt: 'Как тебя зовут?', defaultValue: 'Путник' });
      body.innerHTML = '<label class="lbl">Переменная<select id="ti-var">' + varOpts(act.varId) + '</select></label>' +
        '<label class="lbl">Подсказка игроку<input id="ti-pr" type="text" value="' + E.escapeHtml(act.prompt) + '"></label>' +
        '<label class="lbl">По умолчанию<input id="ti-def" type="text" value="' + E.escapeHtml(act.defaultValue) + '"></label>' +
        '<button id="ti-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('ti-app').onclick = () => { act.varId = document.getElementById('ti-var').value; act.prompt = document.getElementById('ti-pr').value; act.defaultValue = document.getElementById('ti-def').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'particles') {
      showSeAction('Частицы');
      const act = findOrCreateAct(line, 'particles', { presetId: 'pt_dust', enabled: true });
      const opts = (S.proj.resources.particles || []).map((p) => '<option value="' + p.id + '" ' + (p.id === act.presetId ? 'selected' : '') + '>' + E.escapeHtml(p.name) + '</option>').join('');
      body.innerHTML = '<label class="lbl">Эффект<select id="pt-sel">' + opts + '</select></label>' +
        '<label class="toggle-line"><span>Включить частицы</span><input id="pt-on" type="checkbox" ' + (act.enabled !== false ? 'checked' : '') + '></label>' +
        '<button id="pt-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('pt-app').onclick = () => { act.presetId = document.getElementById('pt-sel').value; act.enabled = document.getElementById('pt-on').checked; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'screen') {
      showSeAction('Экран');
      const act = findOrCreateAct(line, 'screen', { mode: 'flash' });
      body.innerHTML = '<label class="lbl">Эффект<select id="scr-m"><option value="none">Сбросить</option><option value="flash">Вспышка</option><option value="shake">Тряска экрана</option><option value="fadeBlack">Затемнение</option><option value="fadeWhite">Засветка</option><option value="tint">Тонировка</option></select></label>' +
        '<button id="scr-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('scr-m').value = act.mode || 'flash';
      document.getElementById('scr-app').onclick = () => { act.mode = document.getElementById('scr-m').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'control') {
      showSeAction('Управление');
      const act = findOrCreateAct(line, 'control', { cmd: 'ending' });
      body.innerHTML = '<label class="lbl">Команда<select id="ct-cmd"><option value="ending">Показать концовку</option><option value="title">На титульный экран</option><option value="gallery">Открыть галерею</option><option value="lockSave">Запретить сохранение</option><option value="unlockSave">Разрешить сохранение</option><option value="lockSkip">Запретить пропуск</option><option value="unlockSkip">Разрешить пропуск</option></select></label>' +
        '<button id="ct-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('ct-cmd').value = act.cmd || 'ending';
      document.getElementById('ct-app').onclick = () => { act.cmd = document.getElementById('ct-cmd').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else {
      showSeAction('Настройки перехода');
      const act = findOrCreateAct(line, 'transition', { autoSec: 0, allowSkip: true });
      body.innerHTML = '<label class="lbl">Авто-переход (сек, 0 = по тапу)<input id="tr-auto" type="number" step="0.5" value="' + (act.autoSec || 0) + '"></label>' +
        '<label class="toggle-line"><span>Разрешить пропуск</span><input id="tr-sk" type="checkbox" ' + (act.allowSkip !== false ? 'checked' : '') + '></label>' +
        '<button id="tr-app" class="btn-solid" style="align-self:flex-end">Применить</button>';
      document.getElementById('tr-app').onclick = () => { act.autoSec = +document.getElementById('tr-auto').value || 0; act.allowSkip = document.getElementById('tr-sk').checked; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    }
  }

  // Two-level Choice Inspector (RouteVN exact flow!)
  function openChoiceListInspector(line) {
    showSeAction('Варианты выбора');
    const body = document.getElementById('se-action-body');
    const act = findOrCreateAct(line, 'choice', { layoutId: 'lay_choice', timerSec: 0, timeoutSceneId: '', choices: [] });
    const lays = (S.proj.resources.layouts || []).map((l) => '<option value="' + l.id + '" ' + (l.id === act.layoutId ? 'selected' : '') + '>' + E.escapeHtml(l.name) + '</option>').join('');
    body.innerHTML =
      '<label class="lbl">Макет выбора<select id="cl-lay">' + lays + '</select></label>' +
      '<label class="lbl">Таймер выбора (сек, 0 = без таймера)<input id="cl-timer" type="number" value="' + (act.timerSec || 0) + '"></label>' +
      '<div class="lbl">Варианты выбора</div>' +
      (act.choices || []).map((c, idx) => '<button class="act-btn" data-ci="' + idx + '" style="justify-content:space-between"><span>' + E.escapeHtml(c.text.slice(0, 28)) + '</span><span class="muted-xs">' + (c.action === 'jump' ? 'Перейти к разделу' : 'Продолжить') + '</span></button>').join('') +
      '<button id="cl-add" class="btn-outline">+ Добавить вариант выбора</button>' +
      '<button id="cl-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
    body.querySelectorAll('[data-ci]').forEach((b) => { b.onclick = () => openChoiceEditInspector(line, act, +b.dataset.ci); });
    document.getElementById('cl-add').onclick = () => {
      act.choices.push({ id: S.uid('ch'), text: 'Новый вариант', action: 'continue', sceneId: '', sectionId: '', animId: '', condVar: '', condOp: '==', condVal: '', mutations: [] });
      openChoiceEditInspector(line, act, act.choices.length - 1);
    };
    document.getElementById('cl-apply').onclick = () => {
      act.layoutId = document.getElementById('cl-lay').value;
      act.timerSec = +document.getElementById('cl-timer').value || 0;
      S.persistProject(true); showSeLines(); refreshSceneEditor();
    };
  }

  function openChoiceEditInspector(line, act, idx) {
    const ch = act.choices[idx];
    showSeAction('Варианты выбора › Изменить');
    const body = document.getElementById('se-action-body');
    body.innerHTML =
      '<label class="lbl">Текст варианта *<input id="ce-txt" type="text" value="' + E.escapeHtml(ch.text) + '"></label>' +
      '<div class="lbl">Действие *</div><div class="seg-group" id="ce-act"><button data-a="continue" class="' + (ch.action !== 'jump' ? 'active' : '') + '">Продолжить</button><button data-a="jump" class="' + (ch.action === 'jump' ? 'active' : '') + '">Перейти к разделу</button></div>' +
      '<label class="lbl">Сцена<select id="ce-sc"><option value="">Нет</option>' + sceneOpts(ch.sceneId) + '</select></label>' +
      '<label class="lbl">Анимация<select id="ce-anim">' + animOpts(ch.animId) + '</select></label>' +
      '<label class="lbl">Условие показа (опционально)<select id="ce-cv"><option value="">Всегда показывать</option>' + varOpts(ch.condVar) + '</select></label>' +
      '<div class="lbl">Изменение переменных</div>' +
      (ch.mutations || []).map((m, mi) => {
        const v = E.getVarById(S.proj, m.varId);
        return '<div class="var-card"><div class="var-top"><span>' + E.escapeHtml((v && v.name) || m.varId) + ' ' + m.op + ' ' + m.value + '</span><button class="btn-danger" style="min-height:26px;padding:0 8px" data-mdel="' + mi + '">✕</button></div></div>';
      }).join('') +
      '<button id="ce-addm" class="btn-outline">+ Добавить изменение переменной</button>' +
      '<div class="btn-row"><button id="ce-cancel" class="btn-outline flex-1">Отмена</button><button id="ce-save" class="btn-solid flex-1">Сохранить вариант выбора</button></div>';
    body.querySelectorAll('#ce-act button').forEach((b) => { b.onclick = () => { ch.action = b.dataset.a; body.querySelectorAll('#ce-act button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
    body.querySelectorAll('[data-mdel]').forEach((b) => { b.onclick = () => { ch.mutations.splice(+b.dataset.mdel, 1); openChoiceEditInspector(line, act, idx); }; });
    document.getElementById('ce-addm').onclick = () => {
      ch.mutations = ch.mutations || [];
      ch.mutations.push({ varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '+=', value: '1' });
      const m = ch.mutations[ch.mutations.length - 1];
      S.openSheet('Изменение переменной', '<div class="form-stack"><select id="mm-v">' + varOpts(m.varId) + '</select><select id="mm-op"><option value="=">=</option><option value="+=">+=</option><option value="-=">-=</option></select><input id="mm-val" type="text" value="1"></div>', [
        { label: 'ОК', cls: 'btn-solid btn-sm', onClick: () => {
          m.varId = document.getElementById('mm-v').value; m.op = document.getElementById('mm-op').value; m.value = document.getElementById('mm-val').value;
          S.closeSheet(); openChoiceEditInspector(line, act, idx);
        }}
      ]);
    };
    document.getElementById('ce-cancel').onclick = () => openChoiceListInspector(line);
    document.getElementById('ce-save').onclick = () => {
      ch.text = document.getElementById('ce-txt').value.trim() || ch.text;
      ch.sceneId = document.getElementById('ce-sc').value;
      ch.animId = document.getElementById('ce-anim').value;
      ch.condVar = document.getElementById('ce-cv').value;
      S.persistProject(true); openChoiceListInspector(line);
    };
  }

  // ===== LAYOUT VISUAL EDITOR =====
  function openLayoutEditor(layout) {
    currentLayout = layout;
    selectedElId = (layout.elements[0] && layout.elements[0].id) || null;
    document.getElementById('lay-ed-title').textContent = layout.name;
    S.showTab('layout-editor');
    renderLayoutEditor();
  }
  document.getElementById('btn-lay-back').onclick = () => S.openResView('layouts');
  document.getElementById('lay-add').onclick = () => {
    if (!currentLayout) return;
    const types = [['container', 'Контейнер'], ['image', 'Изображение'], ['spritesheet', 'Анимация спрайт-листа'], ['particles', 'Частицы'], ['video', 'Видео'], ['text', 'Текст'], ['slider', 'Ползунок'], ['fragment', 'Фрагмент']];
    S.openSheet('Добавить элемент', types.map(([t, l]) => '<button class="act-btn" data-et="' + t + '">' + l + '</button>').join(''), []);
    document.querySelectorAll('#sheet-body [data-et]').forEach((b) => {
      b.onclick = () => {
        const ne = { id: S.uid('el'), type: b.dataset.et, name: b.textContent, x: 960, y: 540, wMode: 'auto', w: 300, hMode: 'auto', h: 60, anchor: 'mc', rotation: 0, opacity: 1, text: b.textContent, visible: true, children: [] };
        currentLayout.elements.push(ne); selectedElId = ne.id;
        S.persistProject(true); S.closeSheet(); renderLayoutEditor();
      };
    });
  };
  document.getElementById('lay-up').onclick = () => {
    if (!currentLayout || !selectedElId) return;
    const arr = currentLayout.elements, i = arr.findIndex((x) => x.id === selectedElId);
    if (i > 0) { const t = arr[i]; arr[i] = arr[i - 1]; arr[i - 1] = t; S.persistProject(true); renderLayoutEditor(); }
  };
  document.getElementById('lay-down').onclick = () => {
    if (!currentLayout || !selectedElId) return;
    const arr = currentLayout.elements, i = arr.findIndex((x) => x.id === selectedElId);
    if (i >= 0 && i < arr.length - 1) { const t = arr[i]; arr[i] = arr[i + 1]; arr[i + 1] = t; S.persistProject(true); renderLayoutEditor(); }
  };

  function renderLayoutEditor() {
    if (!currentLayout) return;
    const canvas = document.getElementById('lay-canvas');
    const tree = document.getElementById('lay-tree');
    const insp = document.getElementById('lay-inspector');
    canvas.innerHTML = ''; tree.innerHTML = '';
    const rw = S.proj.meta.width || 1920, rh = S.proj.meta.height || 1080;

    currentLayout.elements.forEach((el) => {
      if (el.visible !== false) {
        const box = document.createElement('div');
        box.className = 'lay-el-box' + (el.id === selectedElId ? ' selected' : '');
        box.style.left = (el.x / rw * 100) + '%'; box.style.top = (el.y / rh * 100) + '%';
        box.style.width = Math.max(14, (el.w / rw * 100)) + '%'; box.style.height = Math.max(10, (el.h / rh * 100)) + '%';
        box.style.opacity = String(el.opacity == null ? 1 : el.opacity);
        box.style.transform = 'translate(-50%,-50%) rotate(' + (el.rotation || 0) + 'deg)';
        box.textContent = el.text || el.name;
        box.onclick = () => { selectedElId = el.id; renderLayoutEditor(); };
        canvas.appendChild(box);
      }
      const row = document.createElement('div');
      row.className = 'lay-node' + (el.id === selectedElId ? ' active' : '');
      row.innerHTML = '<span>' + E.escapeHtml(el.name) + '</span><button class="ic-btn-plain" data-eye="1">' + (el.visible === false ? '◌' : '◉') + '</button>';
      row.onclick = () => { selectedElId = el.id; renderLayoutEditor(); };
      row.querySelector('[data-eye]').onclick = (e) => { e.stopPropagation(); el.visible = (el.visible === false); S.persistProject(true); renderLayoutEditor(); };
      tree.appendChild(row);
    });

    const cur = currentLayout.elements.find((x) => x.id === selectedElId);
    if (!cur) { insp.classList.add('hidden'); return; }
    insp.classList.remove('hidden');
    const anchors = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
    insp.innerHTML =
      '<div class="two-col"><label class="lbl">Позиция X<input id="le-x" type="number" value="' + cur.x + '"></label><label class="lbl">Позиция Y<input id="le-y" type="number" value="' + cur.y + '"></label></div>' +
      '<div class="two-col"><label class="lbl">Ширина<input id="le-w" type="number" value="' + cur.w + '"></label><label class="lbl">Поворот °<input id="le-rot" type="number" value="' + (cur.rotation || 0) + '"></label></div>' +
      '<div class="row-gap" style="justify-content:space-between"><div><span class="lbl">Якорь</span><div class="anchor-grid">' + anchors.map((a) => '<button data-anc="' + a + '" class="' + (cur.anchor === a ? 'active' : '') + '">•</button>').join('') + '</div></div>' +
      '<div class="flex-1 form-stack"><label class="lbl">Непрозрачность<input id="le-op" type="number" step="0.1" min="0" max="1" value="' + (cur.opacity == null ? 1 : cur.opacity) + '"></label>' +
      '<label class="lbl">Текст<input id="le-txt" type="text" value="' + E.escapeHtml(cur.text || '') + '"></label></div></div>' +
      '<button id="le-save" class="btn-solid btn-sm">Применить</button>';
    insp.querySelectorAll('[data-anc]').forEach((b) => { b.onclick = () => { cur.anchor = b.dataset.anc; renderLayoutEditor(); }; });
    document.getElementById('le-save').onclick = () => {
      cur.x = +document.getElementById('le-x').value; cur.y = +document.getElementById('le-y').value;
      cur.w = +document.getElementById('le-w').value; cur.rotation = +document.getElementById('le-rot').value;
      cur.opacity = +document.getElementById('le-op').value; cur.text = document.getElementById('le-txt').value;
      S.persistProject(true); renderLayoutEditor();
    };
  }

  // ===== PUBLICATION, VERSIONS, EXPORT MODAL, L10N & RUNTIMES =====
  function renderPublishHome() {
    document.getElementById('pub-panel').innerHTML = '';
    openVersionsPanel();
  }
  document.getElementById('btn-open-versions').onclick = openVersionsPanel;
  document.getElementById('btn-open-platforms').onclick = openPlatformsPanel;
  document.getElementById('btn-open-l10n').onclick = openL10nPanel;
  document.getElementById('btn-open-runtimes').onclick = openRuntimesPanel;

  function gatherCfg() {
    S.persistProject(true);
    const ap = (S.proj.platforms && S.proj.platforms.android) || {};
    return JSON.stringify({
      projectId: S.activeId,
      title: ap.title || S.proj.meta.title,
      packageId: ap.packageId || S.proj.meta.packageId || 'com.renpocket.game',
      version: ap.version || S.proj.meta.version || '1.0.0',
      orientation: ap.orientation || S.proj.meta.orientation || 'landscape',
      iconPath: S.customIconPath || '',
      keystorePath: S.customKeystorePath || ''
    });
  }

  function openVersionsPanel() {
    const p = document.getElementById('pub-panel');
    const vs = S.proj.versions || [];
    p.innerHTML = '<div class="sheet-card"><div class="section-head"><h3>Версии</h3><button id="pub-add-ver" class="btn-outline btn-sm">+ Создать версию</button></div>' +
      vs.map((v) => '<div class="var-card"><strong>' + E.escapeHtml(v.name) + '</strong><span class="muted-xs">Действие ' + v.actionsCount + ' • ' + E.escapeHtml(v.note || '') + '</span></div>').join('') +
      '<button id="pub-export-modal" class="btn-solid" style="margin-top:8px">Экспортировать для…</button></div>';
    document.getElementById('pub-add-ver').onclick = () => {
      const next = '1.' + vs.length;
      vs.unshift({ id: S.uid('ver'), name: next, actionsCount: E.countTotalActions(S.proj), createdAt: new Date().toISOString(), note: 'Снимок версии' });
      S.persistProject(true); openVersionsPanel(); S.toast('Версия ' + next + ' создана');
    };
    document.getElementById('pub-export-modal').onclick = openExportGridSheet;
  }

  function openExportGridSheet() {
    const html =
      '<div class="export-grid">' +
      '<button class="export-tile" data-exp="android"><svg viewBox="0 0 24 24"><rect x="6" y="7" width="12" height="12" rx="2"/><path d="M8 7a4 4 0 0 1 8 0"/></svg><span>Android APK</span></button>' +
      '<button class="export-tile" data-exp="web"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg><span>Веб / PWA</span></button>' +
      '<button class="export-tile" data-exp="windows"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/></svg><span>Windows</span></button>' +
      '<button class="export-tile" data-exp="macos"><svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/></svg><span>macOS .app</span></button>' +
      '</div><span class="muted-xs" style="text-align:center">iOS (.ipa) и подписанный macOS (.dmg) запускаются в облаке из «Настройки платформ».</span>';
    S.openSheet('Экспортировать для', html, [{ label: 'Закрыть', onClick: S.closeSheet }]);
    document.querySelectorAll('#sheet-body [data-exp]').forEach((b) => {
      b.onclick = () => {
        const t = b.dataset.exp; S.closeSheet();
        if (!S.hasBridge) { S.toast('Локальная сборка ' + t + ' работает в установленном Android APK'); return; }
        window.RP_ON_PROGRESS('Экспорт ' + t, 12, 'Подготовка файлов…');
        if (t === 'android') window.RenPocketBridge.exportApk(gatherCfg());
        if (t === 'web') window.RenPocketBridge.exportWebZip(gatherCfg());
        if (t === 'windows') window.RenPocketBridge.exportWindowsZip(gatherCfg());
        if (t === 'macos') window.RenPocketBridge.exportMacAppZip(gatherCfg());
      };
    });
  }

  function openPlatformsPanel() {
    const ap = (S.proj.platforms && S.proj.platforms.android) || {};
    const p = document.getElementById('pub-panel');
    p.innerHTML = '<div class="sheet-card form-stack"><h3>Настройки платформ</h3>' +
      '<label>Название игры<input id="pl-title" type="text" value="' + E.escapeHtml(ap.title || S.proj.meta.title) + '"></label>' +
      '<label>Package ID (Android)<input id="pl-pkg" type="text" value="' + E.escapeHtml(ap.packageId || S.proj.meta.packageId) + '"></label>' +
      '<div class="two-col"><label>Версия<input id="pl-ver" type="text" value="' + E.escapeHtml(ap.version || '1.0.0') + '"></label><label>Ориентация<select id="pl-ori"><option value="landscape">16:9</option><option value="portrait">9:16</option></select></label></div>' +
      '<div class="btn-row"><button id="pl-icon" class="btn-outline flex-1">Иконка</button><button id="pl-ks" class="btn-outline flex-1">Ключ .p12</button></div>' +
      '<div class="lbl" style="margin-top:6px">Облачная сборка GitHub Actions (iOS / macOS / EXE)</div>' +
      '<input id="pl-repo" type="text" placeholder="username/my-repo" value="' + E.escapeHtml(localStorage.getItem('rpv2_gh_repo') || '') + '">' +
      '<input id="pl-tok" type="password" placeholder="GitHub Token (scope: workflow)">' +
      '<div class="btn-row"><button data-cl="ios" class="btn-outline flex-1">iOS</button><button data-cl="macos" class="btn-outline flex-1">macOS</button><button data-cl="windows" class="btn-outline flex-1">EXE</button></div>' +
      '<button id="pl-save" class="btn-solid">Сохранить профиль</button></div>';
    document.getElementById('pl-ori').value = ap.orientation || 'landscape';
    document.getElementById('pl-icon').onclick = () => S.hasBridge ? window.RenPocketBridge.pickExportIcon() : S.toast('Доступно в APK');
    document.getElementById('pl-ks').onclick = () => S.hasBridge ? window.RenPocketBridge.pickKeystore() : S.toast('Доступно в APK');
    document.getElementById('pl-save').onclick = () => {
      S.proj.platforms.android = { title: document.getElementById('pl-title').value, packageId: document.getElementById('pl-pkg').value, version: document.getElementById('pl-ver').value, orientation: document.getElementById('pl-ori').value };
      S.persistProject(true); S.toast('Профиль сохранён');
    };
    p.querySelectorAll('[data-cl]').forEach((b) => {
      b.onclick = () => {
        const repo = document.getElementById('pl-repo').value.trim(), tok = document.getElementById('pl-tok').value.trim();
        if (!repo || !tok) { S.toast('Укажи репозиторий и токен'); return; }
        localStorage.setItem('rpv2_gh_repo', repo);
        if (S.hasBridge) window.RenPocketBridge.triggerCloudBuild(repo, tok, b.dataset.cl, gatherCfg());
        else S.toast('Облачный запуск доступен из Android APK');
      };
    });
  }

  function openL10nPanel() {
    const rows = E.extractLocalization(S.proj);
    const p = document.getElementById('pub-panel');
    p.innerHTML = '<div class="sheet-card form-stack"><h3>Локализация (' + rows.length + ' строк)</h3>' +
      '<span class="muted-xs">Выгружает все реплики и варианты выбора в CSV без потери сцен, фонов и звуков.</span>' +
      '<button id="l10n-exp" class="btn-solid btn-sm">Экспортировать CSV</button></div>';
    document.getElementById('l10n-exp').onclick = () => {
      const csv = 'key,scene,kind,ru,en\n' + rows.map((r) => [r.key, r.scene, r.kind, r.ru, r.en].map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
      if (S.hasBridge) window.RenPocketBridge.shareTextFile('localization.csv', csv, 'text/csv');
      else S.toast('Сформирован CSV (' + rows.length + ' строк)');
    };
  }

  function openRuntimesPanel() {
    if (S.hasBridge) {
      try {
        JSON.parse(window.RenPocketBridge.getRuntimesStatus()).forEach((it) => {
          const rt = S.runtimes.find((x) => x.id === it.id);
          if (rt) { rt.downloaded = it.downloaded; rt.bundled = it.bundled; rt.sizeText = it.sizeText; }
        });
      } catch (_) {}
    }
    const p = document.getElementById('pub-panel');
    p.innerHTML = '<div class="sheet-card form-stack"><h3>Модули экспорта (рантаймы)</h3>' +
      S.runtimes.map((rt) => '<div class="var-card"><div class="var-top"><strong>' + rt.name + '</strong><span class="badge">' + rt.sizeText + '</span></div><span class="muted-xs">' + rt.desc + '</span>' +
        '<div class="btn-row" style="margin-top:6px"><button class="btn-outline btn-sm flex-1" data-rdl="' + rt.id + '">' + (rt.downloaded ? 'Обновить' : 'Скачать') + '</button></div></div>').join('') + '</div>';
    p.querySelectorAll('[data-rdl]').forEach((b) => {
      b.onclick = () => S.hasBridge ? window.RenPocketBridge.downloadRuntime(b.dataset.rdl) : S.toast('Доступно в Android APK');
    });
  }

  window.RPEditor = { renderMapHome, renderMapCanvas, refreshSceneEditor, openLayoutEditor, renderPublishHome, openScene };
})();
