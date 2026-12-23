/* RenPocket Studio v2.1 — Interactive Scene Map (Pan/Pinch/Drag/LongPress/Link), Split-Screen Editor & Full Layout Editor */
(function () {
  'use strict';

  const S = window.RPS;
  const E = window.RenPocketEngine;

  // Map camera state
  const mapSt = { panX: 40, panY: 30, zoom: 0.78, bound: false, resetPtrs: null };
  // Layout editor state
  const laySt = { layout: null, selId: null, mode: 'edit', pane: 'tree', undo: [], redo: [], previewBg: 'demo_bg_room.png', saveTimer: null };

  function getScene(id) { return (S.proj.scenes || []).find((s) => s.id === id) || null; }
  function getSection(sc, secId) { return sc ? ((sc.sections || []).find((x) => x.id === secId) || sc.sections[0] || null) : null; }
  function allImageFiles() {
    const r = S.proj.resources.images;
    return Object.values(r).reduce((acc, arr) => acc.concat(Array.isArray(arr) ? arr : []), []);
  }
  function sceneOpts(selId) { return (S.proj.scenes || []).map((s) => '<option value="' + s.id + '" ' + (s.id === selId ? 'selected' : '') + '>' + E.escapeHtml(s.title) + '</option>').join(''); }
  function varOpts(selId) { return (S.proj.variables || []).map((v) => '<option value="' + v.id + '" ' + (v.id === selId ? 'selected' : '') + '>' + E.escapeHtml(v.name) + '</option>').join(''); }
  function animOpts(selId) { return '<option value="">Без анимации</option>' + (S.proj.resources.animations || []).map((a) => '<option value="' + a.id + '" ' + (a.id === selId ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join(''); }
  function aeOpts(selId) { return '<option value="">Без эффекта</option>' + (S.proj.resources.audioEffects || []).map((a) => '<option value="' + a.id + '" ' + (a.id === selId ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join(''); }
  function findOrCreateAct(line, type, defaults) {
    let a = (line.actions || []).find((x) => x.type === type);
    if (!a) { a = Object.assign({ id: S.uid('act'), type }, defaults || {}); line.actions.push(a); }
    return a;
  }
  function removeAct(line, type) {
    line.actions = (line.actions || []).filter((x) => x.type !== type);
  }

  // ===== SCENE MAP HOME =====
  function renderMapHome() {
    const rec = document.getElementById('recent-scenes'); rec.innerHTML = '';
    const scenes = S.proj.scenes || [];
    const list = S.recentSceneIds.map(getScene).filter(Boolean);
    (list.length ? list : scenes.slice(0, 4)).forEach((sc) => {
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
    document.querySelectorAll('#sheet-body [data-sid]').forEach((b) => { b.onclick = () => { S.closeSheet(); openScene(b.dataset.sid); }; });
  };

  // ===== INTERACTIVE SCENE MAP CANVAS =====
  function applyMapTransform() {
    const world = document.getElementById('map-world');
    world.style.transform = 'translate(' + mapSt.panX + 'px, ' + mapSt.panY + 'px) scale(' + mapSt.zoom + ')';
    document.getElementById('map-zoom-pill').textContent = Math.round(mapSt.zoom * 100) + '%';
    syncMinimap();
  }

  function syncMinimap() {
    const vp = document.getElementById('map-viewport');
    const mv = document.getElementById('map-mini-view');
    if (!vp || !mv) return;
    const W = 2800, H = 1800, mw = 128, mh = 80;
    const vx = -mapSt.panX / mapSt.zoom;
    const vy = -mapSt.panY / mapSt.zoom;
    const vw = vp.clientWidth / mapSt.zoom;
    const vh = vp.clientHeight / mapSt.zoom;
    mv.style.left = Math.max(0, Math.min(mw - 8, vx / W * mw)) + 'px';
    mv.style.top = Math.max(0, Math.min(mh - 8, vy / H * mh)) + 'px';
    mv.style.width = Math.max(10, Math.min(mw, vw / W * mw)) + 'px';
    mv.style.height = Math.max(8, Math.min(mh, vh / H * mh)) + 'px';
  }

  function zoomAt(factor, cx, cy) {
    const vp = document.getElementById('map-viewport');
    const rect = vp.getBoundingClientRect();
    const px = cx != null ? (cx - rect.left) : rect.width / 2;
    const py = cy != null ? (cy - rect.top) : rect.height / 2;
    const prev = mapSt.zoom;
    const next = Math.max(0.32, Math.min(1.8, prev * factor));
    const wx = (px - mapSt.panX) / prev;
    const wy = (py - mapSt.panY) / prev;
    mapSt.zoom = next;
    mapSt.panX = px - wx * next;
    mapSt.panY = py - wy * next;
    applyMapTransform();
  }

  function fitMapToScenes() {
    const vp = document.getElementById('map-viewport');
    const scenes = S.proj.scenes || [];
    if (!scenes.length || !vp) return;
    let minX = 99999, minY = 99999, maxX = -99999, maxY = -99999;
    scenes.forEach((s) => {
      minX = Math.min(minX, (s.x || 0) - 90);
      minY = Math.min(minY, s.y || 0);
      maxX = Math.max(maxX, (s.x || 0) + 190);
      maxY = Math.max(maxY, (s.y || 0) + 90);
    });
    const bw = Math.max(200, maxX - minX + 80);
    const bh = Math.max(200, maxY - minY + 120);
    const zw = (vp.clientWidth || 360) / bw;
    const zh = (vp.clientHeight || 520) / bh;
    mapSt.zoom = Math.max(0.36, Math.min(1.05, Math.min(zw, zh)));
    mapSt.panX = ((vp.clientWidth || 360) - bw * mapSt.zoom) / 2 - (minX - 40) * mapSt.zoom;
    mapSt.panY = ((vp.clientHeight || 520) - bh * mapSt.zoom) / 2 - (minY - 60) * mapSt.zoom;
    applyMapTransform();
  }

  function autoArrangeMap() {
    const scenes = S.proj.scenes || [];
    if (!scenes.length) return;
    const map = {}; scenes.forEach((s) => { map[s.id] = s; });
    const startId = (map.sc_splash && 'sc_splash') || (map.sc_title && 'sc_title') || scenes[0].id;
    const depth = {}; depth[startId] = 0;
    const q = [startId];
    while (q.length) {
      const id = q.shift();
      E.getSceneOutLinks(map[id]).forEach((lk) => {
        if (map[lk.to] && depth[lk.to] == null) { depth[lk.to] = depth[id] + 1; q.push(lk.to); }
      });
    }
    const cols = {};
    scenes.forEach((s) => { const d = depth[s.id] != null ? depth[s.id] : 0; cols[d] = cols[d] || []; cols[d].push(s); });
    Object.keys(cols).forEach((d) => {
      cols[d].forEach((sc, rowIdx) => { sc.x = 180 + Number(d) * 240; sc.y = 140 + rowIdx * 130; });
    });
    S.persistProject(true);
    renderMapCanvas();
    fitMapToScenes();
    S.toast('Сцены аккуратно выровнены');
  }

  function addEdgeSvg(svg, x1, y1, x2, y2, color, dashed) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
    path.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2);
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', dashed ? '2.5' : '2');
    if (dashed) path.setAttribute('stroke-dasharray', '6 5');
    path.setAttribute('fill', 'none');
    svg.appendChild(path);
    // Arrowhead dot
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('cx', x2); dot.setAttribute('cy', y2); dot.setAttribute('r', '4'); dot.setAttribute('fill', color);
    svg.appendChild(dot);
  }

  function drawMapEdges(tempLine) {
    const edgesEl = document.getElementById('map-edges');
    if (!edgesEl) return;
    edgesEl.innerHTML = '';
    const first = getScene('sc_title') || S.proj.scenes[0];
    if (first) {
      const sx = Math.max(20, (first.x || 280) - 96);
      const sy = (first.y || 290) + 10;
      addEdgeSvg(edgesEl, sx + 52, sy + 26, first.x || 280, (first.y || 290) + 35, '#EAEAEA', false);
    }
    (S.proj.scenes || []).forEach((sc) => {
      E.getSceneOutLinks(sc).forEach((lk) => {
        const tgt = getScene(lk.to);
        if (!tgt) return;
        const col = lk.kind === 'choice' ? '#EAEAEA' : (lk.kind === 'cond' ? '#9BA8C7' : '#8A8A8A');
        addEdgeSvg(edgesEl, (sc.x || 0) + 162, (sc.y || 0) + 35, tgt.x || 0, (tgt.y || 0) + 35, col, lk.kind === 'cond');
      });
    });
    if (tempLine) addEdgeSvg(edgesEl, tempLine.x1, tempLine.y1, tempLine.x2, tempLine.y2, '#4CAF50', true);
  }

  function createSceneAt(x, y, kind, linkFromScene) {
    const id = S.uid('sc');
    const isEnd = kind === 'ending';
    const count = S.proj.scenes.length + 1;
    const sc = {
      id,
      title: isEnd ? ('Концовка ' + count) : (kind === 'choice' ? ('Развилка ' + count) : (kind === 'cond' ? ('Проверка ' + count) : ('Сцена ' + count))),
      type: 'story',
      x: Math.max(20, Math.round(x)),
      y: Math.max(20, Math.round(y)),
      nextSceneId: '', nextSectionId: '', layoutId: isEnd ? 'lay_nvl' : 'lay_adv',
      isEnding: isEnd, endingType: 'good', endingTitle: 'Финал ' + count, endingDesc: '',
      note: '', tag: isEnd ? 'Финал' : 'Черновик',
      sections: [{
        id: S.uid('sec'), name: 'Раздел 1',
        lines: [{
          id: S.uid('ln'),
          text: isEnd ? 'Конец истории.' : (kind === 'choice' ? 'Что выберешь?' : 'Новая строка сцены'),
          speakerId: '', useCustomName: false, customName: '', appendPrev: false,
          layoutId: isEnd ? 'lay_nvl' : 'lay_adv',
          actions: kind === 'choice'
            ? [{ id: S.uid('act'), type: 'choice', layoutId: 'lay_choice', timerSec: 0, timeoutSceneId: '', choices: [{ id: S.uid('ch'), text: 'Вариант 1', action: 'continue', sceneId: '', sectionId: '', animId: '', condVar: '', condOp: '==', condVal: '', mutations: [] }] }]
            : (kind === 'cond'
              ? [{ id: S.uid('act'), type: 'condition', varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '>=', value: '1', thenSceneId: '', elseSceneId: '' }]
              : (isEnd ? [{ id: S.uid('act'), type: 'control', cmd: 'ending' }] : []))
        }]
      }]
    };
    S.proj.scenes.push(sc);
    if (linkFromScene) linkFromScene.nextSceneId = sc.id;
    S.activeSceneId = sc.id;
    S.persistProject(true);
    renderMapCanvas();
    S.toast('Создана: ' + sc.title);
    return sc;
  }

  function openLongPressCreateSheet(wx, wy, linkFromScene) {
    S.openSheet(linkFromScene ? ('Создать ветку от «' + linkFromScene.title + '»') : 'Создать сцену здесь',
      '<button class="act-btn" data-cs="story">Обычная сцена</button>' +
      '<button class="act-btn" data-cs="choice">Сцена с выбором (развилка)</button>' +
      '<button class="act-btn" data-cs="cond">Проверка условия (Если / Иначе)</button>' +
      '<button class="act-btn" data-cs="ending">Концовка (финал)</button>', []);
    document.querySelectorAll('#sheet-body [data-cs]').forEach((b) => {
      b.onclick = () => { S.closeSheet(); createSceneAt(wx, wy, b.dataset.cs, linkFromScene); };
    });
  }

  function openNodeMenu(sc) {
    S.openSheet(sc.title,
      '<button class="act-btn" id="nm-open">Открыть в редакторе</button>' +
      '<button class="act-btn" id="nm-newlink">+ Создать связанную сцену справа</button>' +
      '<button class="act-btn" id="nm-link">Связать стрелкой с…</button>' +
      '<button class="act-btn" id="nm-clear">Убрать выходную стрелку</button>' +
      '<button class="act-btn" id="nm-dup">Дублировать сцену</button>' +
      '<button class="act-btn" id="nm-set">Свойства / концовка / заметка</button>' +
      '<button class="btn-danger" id="nm-del">Удалить сцену</button>', []);
    document.getElementById('nm-open').onclick = () => { S.closeSheet(); openScene(sc.id); };
    document.getElementById('nm-newlink').onclick = () => { S.closeSheet(); createSceneAt((sc.x || 280) + 230, sc.y || 200, 'story', sc); };
    document.getElementById('nm-link').onclick = () => {
      const opts = (S.proj.scenes || []).filter((x) => x.id !== sc.id).map((x) => '<button class="act-btn" data-lnk="' + x.id + '">→ ' + E.escapeHtml(x.title) + '</button>').join('');
      S.openSheet('Связать «' + sc.title + '» с…', opts, []);
      document.querySelectorAll('#sheet-body [data-lnk]').forEach((b) => { b.onclick = () => { sc.nextSceneId = b.dataset.lnk; S.persistProject(true); S.closeSheet(); renderMapCanvas(); S.toast('Стрелка добавлена'); }; });
    };
    document.getElementById('nm-clear').onclick = () => { sc.nextSceneId = ''; S.persistProject(true); S.closeSheet(); renderMapCanvas(); };
    document.getElementById('nm-dup').onclick = () => {
      const c = JSON.parse(JSON.stringify(sc)); c.id = S.uid('sc'); c.title += ' (копия)'; c.x = (sc.x || 200) + 40; c.y = (sc.y || 200) + 90;
      S.proj.scenes.push(c); S.persistProject(true); S.closeSheet(); renderMapCanvas();
    };
    document.getElementById('nm-set').onclick = () => {
      S.openSheet('Свойства «' + sc.title + '»',
        '<div class="form-stack"><label>Название<input id="ns-t" type="text" value="' + E.escapeHtml(sc.title) + '"></label>' +
        '<label>Заметка-стикер<input id="ns-n" type="text" value="' + E.escapeHtml(sc.note || '') + '"></label>' +
        '<label class="toggle-line"><span>Концовка</span><input id="ns-e" type="checkbox" ' + (sc.isEnding ? 'checked' : '') + '></label></div>',
        [{ label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
          sc.title = document.getElementById('ns-t').value.trim() || sc.title;
          sc.note = document.getElementById('ns-n').value; sc.isEnding = document.getElementById('ns-e').checked;
          if (sc.isEnding) sc.tag = 'Финал';
          S.persistProject(true); S.closeSheet(); renderMapCanvas();
        }}]);
    };
    document.getElementById('nm-del').onclick = () => {
      S.proj.scenes = S.proj.scenes.filter((x) => x.id !== sc.id);
      S.proj.scenes.forEach((other) => { if (other.nextSceneId === sc.id) other.nextSceneId = ''; });
      S.persistProject(true); S.closeSheet(); renderMapCanvas(); S.toast('Сцена удалена');
    };
  }

  function bindMapGestures() {
    if (mapSt.bound) return;
    mapSt.bound = true;
    const vp = document.getElementById('map-viewport');
    const holdRing = document.getElementById('map-hold-ring');
    const activePtrs = new Map();
    let panning = false, startPanX = 0, startPanY = 0, panPtrX = 0, panPtrY = 0;
    let pinchDist = 0, holdTimer = null, holdStartX = 0, holdStartY = 0;

    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.map-controls') || e.target.closest('.map-minimap') || e.target.closest('.map-node') || e.target.closest('.map-port')) return;
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      vp.setPointerCapture(e.pointerId);

      if (activePtrs.size === 2) {
        clearTimeout(holdTimer); holdRing.classList.add('hidden');
        panning = false;
        const pts = Array.from(activePtrs.values());
        pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        return;
      }

      if (activePtrs.size === 1) {
        panning = true; startPanX = mapSt.panX; startPanY = mapSt.panY;
        panPtrX = e.clientX; panPtrY = e.clientY;
        holdStartX = e.clientX; holdStartY = e.clientY;
        const rect = vp.getBoundingClientRect();
        holdRing.style.left = (e.clientX - rect.left) + 'px';
        holdRing.style.top = (e.clientY - rect.top) + 'px';
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
          panning = false;
          holdRing.classList.remove('hidden');
          setTimeout(() => holdRing.classList.add('hidden'), 420);
          const wx = (holdStartX - rect.left - mapSt.panX) / mapSt.zoom - 81;
          const wy = (holdStartY - rect.top - mapSt.panY) / mapSt.zoom - 35;
          openLongPressCreateSheet(wx, wy, null);
        }, 460);
      }
    });

    vp.addEventListener('pointermove', (e) => {
      if (!activePtrs.has(e.pointerId)) return;
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePtrs.size === 2) {
        const pts = Array.from(activePtrs.values());
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
        if (pinchDist > 10 && d > 10) zoomAt(d / pinchDist, mx, my);
        pinchDist = d;
        return;
      }
      if (panning) {
        const dx = e.clientX - panPtrX, dy = e.clientY - panPtrY;
        if (Math.hypot(dx, dy) > 8) { clearTimeout(holdTimer); holdRing.classList.add('hidden'); }
        mapSt.panX = startPanX + dx; mapSt.panY = startPanY + dy;
        applyMapTransform();
      }
    });

    const endPtr = (e) => {
      clearTimeout(holdTimer); holdRing.classList.add('hidden');
      activePtrs.delete(e.pointerId);
      if (activePtrs.size < 2) pinchDist = 0;
      if (activePtrs.size === 0) panning = false;
    };
    const hardReset = () => { clearTimeout(holdTimer); holdRing.classList.add('hidden'); activePtrs.clear(); panning = false; pinchDist = 0; };
    mapSt.resetPtrs = hardReset;
    vp.addEventListener('pointerup', endPtr);
    vp.addEventListener('pointercancel', endPtr);
    vp.addEventListener('lostpointercapture', endPtr);
    window.addEventListener('blur', hardReset);
    vp.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX, e.clientY); }, { passive: false });

    // Minimap tap to jump camera
    document.getElementById('map-minimap').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const wx = ((e.clientX - rect.left) / 128) * 2800;
      const wy = ((e.clientY - rect.top) / 80) * 1800;
      mapSt.panX = vp.clientWidth / 2 - wx * mapSt.zoom;
      mapSt.panY = vp.clientHeight / 2 - wy * mapSt.zoom;
      applyMapTransform();
    });
  }

  function renderMapCanvas() {
    bindMapGestures();
    const nodesEl = document.getElementById('map-nodes');
    const miniNodes = document.getElementById('map-mini-nodes');
    nodesEl.innerHTML = ''; miniNodes.innerHTML = '';
    const issues = E.auditProject(S.proj);
    const issueSet = new Set(issues.map((i) => i.sceneId));

    const first = getScene('sc_title') || S.proj.scenes[0];
    if (first) {
      const st = document.createElement('div'); st.className = 'map-start-circle';
      st.style.left = Math.max(20, (first.x || 280) - 96) + 'px';
      st.style.top = ((first.y || 290) + 10) + 'px';
      st.textContent = 'Старт';
      nodesEl.appendChild(st);
    }

    drawMapEdges(null);

    (S.proj.scenes || []).forEach((sc) => {
      const node = document.createElement('div');
      node.className = 'map-node' + (sc.id === S.activeSceneId ? ' selected' : '') + (sc.isEnding ? ' is-ending' : '') + (issueSet.has(sc.id) ? ' has-issue' : '');
      node.dataset.nid = sc.id;
      node.style.left = (sc.x || 280) + 'px';
      node.style.top = (sc.y || 200) + 'px';
      node.innerHTML = (sc.note ? '<span class="map-note-dot" title="' + E.escapeHtml(sc.note) + '"></span>' : '') +
        '<strong>' + E.escapeHtml(sc.title) + '</strong>' +
        '<span>' + (sc.isEnding ? 'Концовка' : (sc.tag || ((sc.sections || []).reduce((n, s) => n + s.lines.length, 0) + ' стр.'))) + '</span>' +
        '<div class="map-port" title="Тяни, чтобы связать или создать сцену">+</div>';

      // Node drag + tap + long-press menu
      let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, longTimer = null, longFired = false;
      node.addEventListener('pointerdown', (e) => {
        if (e.target.classList.contains('map-port')) return;
        e.stopPropagation();
        sx = e.clientX; sy = e.clientY; ox = sc.x || 0; oy = sc.y || 0; moved = false; longFired = false;
        node.setPointerCapture(e.pointerId);
        longTimer = setTimeout(() => { longFired = true; openNodeMenu(sc); }, 480);
      });
      node.addEventListener('pointermove', (e) => {
        if (e.target.classList.contains('map-port') || !node.hasPointerCapture(e.pointerId) || longFired) return;
        const dx = (e.clientX - sx) / mapSt.zoom, dy = (e.clientY - sy) / mapSt.zoom;
        if (Math.hypot(e.clientX - sx, e.clientY - sy) > 6) { moved = true; clearTimeout(longTimer); }
        if (moved) {
          sc.x = Math.max(12, Math.round(ox + dx)); sc.y = Math.max(12, Math.round(oy + dy));
          node.style.left = sc.x + 'px'; node.style.top = sc.y + 'px';
          drawMapEdges(null); // LIVE edge redraw while dragging!
          const firstRef = getScene('sc_title') || S.proj.scenes[0];
          const scEl = nodesEl.querySelector('.map-start-circle');
          if (scEl && firstRef === sc) { scEl.style.left = Math.max(20, sc.x - 96) + 'px'; scEl.style.top = (sc.y + 10) + 'px'; }
        }
      });
      node.addEventListener('pointerup', (e) => {
        if (e.target.classList.contains('map-port')) return;
        clearTimeout(longTimer);
        if (longFired) return;
        if (moved) { S.persistProject(true); renderMapCanvas(); }
        else openScene(sc.id);
      });

      // Drag connector port (+) to connect OR create linked scene at drop point!
      const port = node.querySelector('.map-port');
      let linking = false, hoveredNode = null;
      port.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); linking = true; port.setPointerCapture(e.pointerId);
      });
      port.addEventListener('pointermove', (e) => {
        if (!linking) return;
        const vpRect = document.getElementById('map-viewport').getBoundingClientRect();
        const wx = (e.clientX - vpRect.left - mapSt.panX) / mapSt.zoom;
        const wy = (e.clientY - vpRect.top - mapSt.panY) / mapSt.zoom;
        drawMapEdges({ x1: (sc.x || 0) + 162, y1: (sc.y || 0) + 35, x2: wx, y2: wy });
        nodesEl.querySelectorAll('.map-node').forEach((el) => el.classList.remove('drop-target'));
        hoveredNode = null;
        nodesEl.querySelectorAll('.map-node').forEach((el) => {
          if (el.dataset.nid === sc.id) return;
          const r = el.getBoundingClientRect();
          if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
            el.classList.add('drop-target'); hoveredNode = el.dataset.nid;
          }
        });
      });
      port.addEventListener('pointerup', (e) => {
        if (!linking) return; linking = false;
        nodesEl.querySelectorAll('.map-node').forEach((el) => el.classList.remove('drop-target'));
        if (hoveredNode) {
          sc.nextSceneId = hoveredNode; S.persistProject(true); renderMapCanvas(); S.toast('Связь создана');
        } else {
          const vpRect = document.getElementById('map-viewport').getBoundingClientRect();
          const wx = (e.clientX - vpRect.left - mapSt.panX) / mapSt.zoom - 20;
          const wy = (e.clientY - vpRect.top - mapSt.panY) / mapSt.zoom - 35;
          if (Math.hypot(wx - ((sc.x || 0) + 162), wy - (sc.y || 0)) > 40) {
            openLongPressCreateSheet(wx, wy, sc);
          } else drawMapEdges(null);
        }
      });

      nodesEl.appendChild(node);

      const md = document.createElement('div'); md.className = 'map-mini-dot';
      md.style.left = ((sc.x || 0) / 2800 * 128) + 'px';
      md.style.top = ((sc.y || 0) / 1800 * 80) + 'px';
      md.style.width = '10px'; md.style.height = '5px';
      miniNodes.appendChild(md);
    });

    applyMapTransform();
  }

  document.getElementById('btn-map-add').onclick = () => {
    const vp = document.getElementById('map-viewport');
    const wx = ((vp.clientWidth / 2) - mapSt.panX) / mapSt.zoom - 81;
    const wy = ((vp.clientHeight / 2) - mapSt.panY) / mapSt.zoom - 35;
    openLongPressCreateSheet(wx, wy, null);
  };
  document.getElementById('btn-map-zin').onclick = () => zoomAt(1.22);
  document.getElementById('btn-map-zout').onclick = () => zoomAt(0.82);
  document.getElementById('btn-map-fit').onclick = fitMapToScenes;
  document.getElementById('btn-map-auto').onclick = autoArrangeMap;
  document.getElementById('btn-map-menu').onclick = () => {
    const html = (S.proj.scenes || []).map((sc) => '<button class="act-btn" data-go="' + sc.id + '">' + E.escapeHtml(sc.title) + '</button>').join('');
    S.openSheet('Сцены (' + S.proj.scenes.length + ')', html, [{ label: 'Закрыть', onClick: S.closeSheet }]);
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
    S.stopAllResPreviews();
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

  document.getElementById('btn-toggle-se-prev').onclick = () => document.getElementById('se-preview-box').classList.toggle('collapsed');
  document.getElementById('btn-se-debug').onclick = () => {
    const rows = (S.proj.variables || []).map((v) => '<div class="row-gap" style="justify-content:space-between"><span>' + E.escapeHtml(v.name) + '</span><span class="badge">' + E.escapeHtml(String(v.defaultValue)) + '</span></div>').join('');
    S.openSheet('Переменные проекта', rows, [{ label: 'Закрыть', onClick: S.closeSheet }]);
  };

  function updateSplitPreview() {
    const iframe = document.getElementById('se-iframe');
    if (!S.proj || !iframe) return;
    const payload = { project: S.proj, assetBase: S.hasBridge ? ('https://project.renpocket.local/' + S.activeId + '/') : '', assetMap: S.hasBridge ? {} : S.mediaUrls, mode: 'frame', sceneId: S.activeSceneId, sectionId: S.activeSectionId, lineIdx: S.activeLineIdx };
    const send = () => iframe.contentWindow.postMessage({ type: 'RP_BOOT', payload }, '*');
    try { send(); } catch (_) {}
    iframe.onload = send;
  }

  function refreshSceneEditor() {
    const sc = getScene(S.activeSceneId) || S.proj.scenes[0]; if (!sc) return;
    const sec = getSection(sc, S.activeSectionId); if (!sec) return;
    document.getElementById('se-section-title').textContent = sc.title + ' · ' + sec.name;
    const listEl = document.getElementById('se-lines-list'); listEl.innerHTML = '';
    (sec.lines || []).forEach((ln, idx) => {
      const row = document.createElement('div'); row.className = 'se-line' + (idx === S.activeLineIdx ? ' active' : '');
      const icons = (ln.actions || []).map((a) => {
        if ((a.type === 'bg' || a.type === 'char') && a.file) return '<img class="mini-act-thumb" src="' + S.resUrl(a.file) + '">';
        if (a.type === 'sfx' || a.type === 'bgm' || a.type === 'voice') return '<span class="muted-xs">♪</span>';
        if (a.type === 'condition') return '<span class="muted-xs">⚡</span>';
        if (a.type === 'choice' || a.type === 'jump' || a.type === 'random') return '<span class="muted-xs">⑂</span>';
        if (a.type === 'varSet') return '<span class="muted-xs">#</span>';
        if (a.type === 'video') return '<span class="muted-xs">▶</span>';
        if (a.type === 'particles' || a.type === 'spriteSheet') return '<span class="muted-xs">✦</span>';
        return '';
      }).join('');
      const spkObj = ln.speakerId ? (S.proj.characters || []).find((c) => c.id === ln.speakerId) : null;
      const spkTag = ln.useCustomName && ln.customName ? ('<span class="se-spk-tag">' + E.escapeHtml(ln.customName) + ':</span>') : (spkObj ? ('<span class="se-spk-tag">' + E.escapeHtml(spkObj.name) + ':</span>') : '');
      row.innerHTML = '<div class="se-ln">' + (idx + 1) + '</div><div class="se-ltxt ' + (ln.text ? '' : 'empty') + '">' + spkTag + (ln.text ? E.formatInlineChips(ln.text, S.proj) : '(нажми, чтобы написать)') + '</div><div class="se-licons">' + icons + '</div>';
      row.onclick = () => { if (S.activeLineIdx === idx) openInspector('text'); else { S.activeLineIdx = idx; refreshSceneEditor(); } };
      const iconWrap = row.querySelector('.se-licons');
      if (iconWrap && (ln.actions || []).length) { iconWrap.style.cursor = 'pointer'; iconWrap.onclick = (ev) => { ev.stopPropagation(); S.activeLineIdx = idx; refreshSceneEditor(); openActionPicker(); }; }
      listEl.appendChild(row);
    });
    updateSplitPreview();
  }

  function getActiveLine() {
    const sc = getScene(S.activeSceneId); const sec = getSection(sc, S.activeSectionId);
    if (!sc || !sec) return null;
    if (!sec.lines.length) sec.lines.push({ id: S.uid('ln'), text: '', speakerId: '', actions: [] });
    S.activeLineIdx = Math.max(0, Math.min(sec.lines.length - 1, S.activeLineIdx));
    return { sc, sec, line: sec.lines[S.activeLineIdx] };
  }

  document.getElementById('btn-se-addline').onclick = () => {
    const ctx = getActiveLine(); if (!ctx) return; S.pushUndo();
    ctx.sec.lines.splice(S.activeLineIdx + 1, 0, { id: S.uid('ln'), text: '', speakerId: '', useCustomName: false, customName: '', appendPrev: false, layoutId: ctx.sc.layoutId || 'lay_adv', actions: [] });
    S.activeLineIdx++; S.persistProject(true); refreshSceneEditor(); openInspector('text');
  };
  document.getElementById('btn-se-batch').onclick = () => {
    S.openSheet('Вставить черновик текстом', '<p class="muted-xs">Каждая непустая строка станет отдельной строкой в разделе:</p><textarea id="bt-area" style="min-height:140px" placeholder="Привет!\nПойдём на крышу..."></textarea>', [
      { label: 'Отмена', onClick: S.closeSheet },
      { label: 'Добавить строки', cls: 'btn-solid btn-sm', onClick: () => {
        const ctx = getActiveLine(); if (!ctx) return;
        const rows = document.getElementById('bt-area').value.split('\n').map((s) => s.trim()).filter(Boolean);
        S.pushUndo();
        rows.forEach((t) => ctx.sec.lines.push({ id: S.uid('ln'), text: t, speakerId: '', useCustomName: false, customName: '', appendPrev: false, layoutId: ctx.sc.layoutId || 'lay_adv', actions: [] }));
        S.persistProject(true); S.closeSheet(); refreshSceneEditor(); S.toast('Добавлено: ' + rows.length);
      }}
    ]);
  };

  document.getElementById('tb-up').onclick = () => { if (S.activeLineIdx > 0) { S.activeLineIdx--; refreshSceneEditor(); } };
  document.getElementById('tb-down').onclick = () => { const ctx = getActiveLine(); if (ctx && S.activeLineIdx < ctx.sec.lines.length - 1) { S.activeLineIdx++; refreshSceneEditor(); } };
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
      '<button class="act-btn" id="tm-addline">+ Добавить строку</button>' +
      '<button class="act-btn" id="tm-dupline">⧉ Дублировать строку</button>' +
      '<button class="act-btn" id="tm-secs">≡ Разделы сцены</button>' +
      '<button class="act-btn" id="tm-scset">⚙ Свойства сцены / концовка</button>' +
      '<button class="act-btn" id="tm-map">⊞ Карта сцен</button>' +
      '<button class="btn-danger" id="tm-delline">Удалить строку</button>', []);
    document.getElementById('tm-prev').onclick = () => { S.closeSheet(); S.openPlayerOverlay(S.activeSceneId, S.activeSectionId, S.activeLineIdx); };
    document.getElementById('tm-addline').onclick = () => {
      const ctx = getActiveLine(); if (!ctx) return; S.pushUndo();
      ctx.sec.lines.splice(S.activeLineIdx + 1, 0, { id: S.uid('ln'), text: '', speakerId: '', useCustomName: false, customName: '', appendPrev: false, layoutId: ctx.sc.layoutId || 'lay_adv', actions: [] });
      S.activeLineIdx++; S.persistProject(true); S.closeSheet(); refreshSceneEditor();
    };
    document.getElementById('tm-dupline').onclick = () => {
      const ctx = getActiveLine(); if (!ctx) return; S.pushUndo();
      const copy = JSON.parse(JSON.stringify(ctx.line)); copy.id = S.uid('ln');
      ctx.sec.lines.splice(S.activeLineIdx + 1, 0, copy); S.activeLineIdx++; S.persistProject(true); S.closeSheet(); refreshSceneEditor();
    };
    document.getElementById('tm-secs').onclick = () => {
      const ctx = getActiveLine(); if (!ctx) return;
      const html = ctx.sc.sections.map((s) => '<button class="act-btn" data-sec="' + s.id + '">' + E.escapeHtml(s.name) + ' (' + s.lines.length + ' стр.)</button>').join('') + '<button class="btn-solid btn-sm" id="add-new-sec">+ Новый раздел</button>';
      S.openSheet('Разделы «' + ctx.sc.title + '»', html, []);
      document.querySelectorAll('#sheet-body [data-sec]').forEach((b) => { b.onclick = () => { S.activeSectionId = b.dataset.sec; S.activeLineIdx = 0; S.closeSheet(); refreshSceneEditor(); }; });
      document.getElementById('add-new-sec').onclick = () => {
        const ns = { id: S.uid('sec'), name: 'Раздел ' + (ctx.sc.sections.length + 1), lines: [{ id: S.uid('ln'), text: '', speakerId: '', actions: [] }] };
        ctx.sc.sections.push(ns); S.activeSectionId = ns.id; S.activeLineIdx = 0; S.persistProject(true); S.closeSheet(); refreshSceneEditor();
      };
    };
    document.getElementById('tm-scset').onclick = () => {
      const sc = getScene(S.activeSceneId); if (!sc) return;
      S.openSheet('Свойства сцены',
        '<div class="form-stack"><label>Название<input id="ss-title" type="text" value="' + E.escapeHtml(sc.title) + '"></label>' +
        '<label>Заметка<input id="ss-note" type="text" value="' + E.escapeHtml(sc.note || '') + '"></label>' +
        '<label>Следующая сцена<select id="ss-next"><option value="">Нет</option>' + sceneOpts(sc.nextSceneId) + '</select></label>' +
        '<label class="toggle-line"><span>Это концовка</span><input id="ss-end" type="checkbox" ' + (sc.isEnding ? 'checked' : '') + '></label>' +
        '<label>Тип концовки<select id="ss-etype"><option value="good">Хорошая</option><option value="neutral">Нейтральная</option><option value="bad">Плохая</option><option value="secret">Секретная</option></select></label></div>',
        [{ label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
          sc.title = document.getElementById('ss-title').value.trim() || sc.title;
          sc.note = document.getElementById('ss-note').value; sc.nextSceneId = document.getElementById('ss-next').value;
          sc.isEnding = document.getElementById('ss-end').checked; sc.endingType = document.getElementById('ss-etype').value;
          S.persistProject(true); S.closeSheet(); refreshSceneEditor();
        }}]);
      document.getElementById('ss-etype').value = sc.endingType || 'good';
    };
    document.getElementById('tm-map').onclick = () => { S.closeSheet(); S.showTab('map-canvas'); };
    document.getElementById('tm-delline').onclick = () => {
      const ctx = getActiveLine(); if (!ctx || ctx.sec.lines.length <= 1) { S.toast('Нужна хотя бы 1 строка'); return; }
      S.pushUndo(); ctx.sec.lines.splice(S.activeLineIdx, 1); S.activeLineIdx = Math.max(0, S.activeLineIdx - 1);
      S.persistProject(true); S.closeSheet(); refreshSceneEditor();
    };
  };
  document.getElementById('btn-se-sec-more').onclick = () => document.getElementById('tb-more').click();

  const ACT_LABELS = {
    text: 'Текст', screen: 'Экран', bg: 'Фон', char: 'Персонаж', visuals: 'Элементы',
    video: 'Видео', spriteSheet: 'Спрайт-лист', particles: 'Частицы', hotspots: 'Hotspots',
    bgm: 'Музыка', voice: 'Голос', sfx: 'SFX', choice: 'Выбор', textInput: 'Ввод',
    transition: 'Переход стр.', jump: 'Переход', control: 'Команда',
    varSet: 'Перем.', random: 'Случайный', condition: 'Условие'
  };

  function getActionByIndexOrCreate(line, type, actionIdx, defaults) {
    line.actions = line.actions || [];
    if (typeof actionIdx === 'number' && actionIdx >= 0 && line.actions[actionIdx] && line.actions[actionIdx].type === type) {
      return { act: line.actions[actionIdx], idx: actionIdx };
    }
    if (actionIdx === 'new') {
      const a = Object.assign({ id: S.uid('act'), type }, defaults || {});
      line.actions.push(a);
      return { act: a, idx: line.actions.length - 1 };
    }
    const existingIdx = line.actions.findIndex((x) => x.type === type);
    if (existingIdx >= 0) return { act: line.actions[existingIdx], idx: existingIdx };
    const a = Object.assign({ id: S.uid('act'), type }, defaults || {});
    line.actions.push(a);
    return { act: a, idx: line.actions.length - 1 };
  }

  function renderChipsInto(body, line, activeIdx, showAddBtnForType) {
    const acts = line.actions || [];
    const bar = document.createElement('div'); bar.className = 'act-chips-bar';
    const counts = {};
    acts.forEach((a, i) => {
      counts[a.type] = (counts[a.type] || 0) + 1;
      const chip = document.createElement('button');
      chip.className = 'act-chip' + (i === activeIdx ? ' active' : '');
      const totalOfType = acts.filter((x) => x.type === a.type).length;
      chip.textContent = (ACT_LABELS[a.type] || a.type) + (totalOfType > 1 ? ' #' + counts[a.type] : '');
      chip.onclick = () => openInspector(a.type, i);
      bar.appendChild(chip);
    });
    if (showAddBtnForType && ['varSet', 'condition', 'char', 'sfx'].includes(showAddBtnForType)) {
      const add = document.createElement('button');
      add.className = 'act-chip add-more';
      add.textContent = '+ ещё ' + (ACT_LABELS[showAddBtnForType] || showAddBtnForType);
      add.onclick = () => openInspector(showAddBtnForType, 'new');
      bar.appendChild(add);
    }
    if (bar.children.length) body.prepend(bar);
  }

  function openActionPicker() {
    showSeAction('');
    const ctx = getActiveLine();
    const body = document.getElementById('se-action-body');
    const groups = [
      ['Диалог', [['text', 'Текстовое окно']]],
      ['Графика и анимации', [['screen', 'Экран'], ['bg', 'Фон'], ['char', 'Спрайты персонажей'], ['visuals', 'Визуальные элементы'], ['video', 'Видео'], ['spriteSheet', 'Спрайт-лист'], ['particles', 'Частицы'], ['hotspots', 'Кликабельные зоны (Hotspots)']]],
      ['Аудио', [['bgm', 'Фоновая музыка'], ['voice', 'Голос'], ['sfx', 'Звуковые эффекты']]],
      ['Навигация', [['choice', 'Варианты выбора'], ['textInput', 'Ввод текста'], ['transition', 'Переход между строками'], ['jump', 'Переход к разделу'], ['control', 'Управление']]],
      ['Логика и события', [['condition', 'Условие / Событие (Если → Действия)'], ['varSet', 'Изменение переменной'], ['random', 'Случайный выбор']]]
    ];
    body.innerHTML = groups.map(([g, items]) => '<div class="act-group-title">' + g + '</div>' + items.map(([k, lbl]) => '<button class="act-btn" data-ak="' + k + '">' + lbl + '</button>').join('')).join('') +
      '<button class="act-btn" id="ap-go-triggers" style="margin-top:6px;border-style:dashed">⚡ Открыть глобальные триггеры проекта →</button>';
    body.querySelectorAll('[data-ak]').forEach((b) => {
      const k = b.dataset.ak;
      b.onclick = () => openInspector(k, ['varSet', 'condition', 'char', 'sfx'].includes(k) ? 'new' : undefined);
    });
    document.getElementById('ap-go-triggers').onclick = () => S.openResView('triggers');
    if (ctx && (ctx.line.actions || []).length) renderChipsInto(body, ctx.line, -1, null);
  }

  function openInspector(kind, actionIdx) {
    const ctx = getActiveLine(); if (!ctx) return;
    const { line } = ctx;
    const body = document.getElementById('se-action-body');
    const curBar = document.getElementById('se-cursor-bar');
    curBar.classList.add('hidden');
    let boundRemoveIdx = null;
    const delBtnHtml = (t) => '<button class="btn-danger btn-sm" id="act-rm-btn" data-rmt="' + t + '">Удалить</button>';
    const bindDel = () => {
      const db = document.getElementById('act-rm-btn');
      if (db) db.onclick = () => {
        if (typeof boundRemoveIdx === 'number') line.actions.splice(boundRemoveIdx, 1);
        else removeAct(line, db.dataset.rmt);
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    };

    if (kind === 'text') {
      showSeAction('Текстовое окно'); curBar.classList.remove('hidden');
      const lays = (S.proj.resources.layouts || []).map((l) => '<option value="' + l.id + '" ' + (l.id === line.layoutId ? 'selected' : '') + '>' + E.escapeHtml(l.name) + '</option>').join('');
      const chars = '<option value="">Нет (нарратор)</option>' + (S.proj.characters || []).map((c) => '<option value="' + c.id + '" ' + (c.id === line.speakerId ? 'selected' : '') + '>' + E.escapeHtml(c.name) + '</option>').join('');
      body.innerHTML =
        '<label class="lbl">Макет<select id="in-lay">' + lays + '</select></label>' +
        '<label class="lbl">Текст реплики<textarea id="in-txt" style="min-height:84px">' + E.escapeHtml(line.text || '') + '</textarea></label>' +
        '<div class="row-gap"><button id="in-insvar" class="btn-outline btn-sm">+ Переменная</button></div>' +
        '<label class="lbl">Говорящий<select id="in-spk">' + chars + '</select></label>' +
        '<div class="lbl">Своё имя</div><div class="seg-group" id="in-cname-seg"><button data-v="0" class="' + (!line.useCustomName ? 'active' : '') + '">Нет</button><button data-v="1" class="' + (line.useCustomName ? 'active' : '') + '">Да</button></div>' +
        '<input id="in-cname" type="text" placeholder="Имя в плашке (напр. ???)" value="' + E.escapeHtml(line.customName || '') + '" class="' + (line.useCustomName ? '' : 'hidden') + '">' +
        '<div class="lbl">Дописать к предыдущей строке</div><div class="seg-group" id="in-app-seg"><button data-v="0" class="' + (!line.appendPrev ? 'active' : '') + '">Нет</button><button data-v="1" class="' + (line.appendPrev ? 'active' : '') + '">Да</button></div>' +
        '<button id="in-apply" class="btn-solid" style="align-self:flex-end">Применить</button>';
      let useCustom = Boolean(line.useCustomName), appendPrev = Boolean(line.appendPrev);
      body.querySelectorAll('#in-cname-seg button').forEach((b) => { b.onclick = () => { useCustom = b.dataset.v === '1'; body.querySelectorAll('#in-cname-seg button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); document.getElementById('in-cname').classList.toggle('hidden', !useCustom); }; });
      body.querySelectorAll('#in-app-seg button').forEach((b) => { b.onclick = () => { appendPrev = b.dataset.v === '1'; body.querySelectorAll('#in-app-seg button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
      const ta = document.getElementById('in-txt');
      ta.oninput = () => { line.text = ta.value; S.persistProject(false); };
      document.getElementById('in-insvar').onclick = () => {
        const html = (S.proj.variables || []).map((v) => '<button class="act-btn" data-vi="' + v.id + '">' + E.escapeHtml(v.name) + '</button>').join('');
        S.openSheet('Вставить переменную', html, []);
        document.querySelectorAll('#sheet-body [data-vi]').forEach((b) => { b.onclick = () => { const p = ta.selectionStart || ta.value.length; ta.value = ta.value.slice(0, p) + '{{var:' + b.dataset.vi + '}}' + ta.value.slice(p); S.closeSheet(); ta.focus(); }; });
      };
      curBar.querySelectorAll('[data-cur]').forEach((b) => {
        b.onclick = () => {
          const a = b.dataset.cur;
          if (a === 'home') ta.setSelectionRange(0, 0);
          else if (a === 'end') ta.setSelectionRange(ta.value.length, ta.value.length);
          else if (a === 'left') ta.setSelectionRange(Math.max(0, ta.selectionStart - 1), Math.max(0, ta.selectionStart - 1));
          else if (a === 'right') ta.setSelectionRange(Math.min(ta.value.length, ta.selectionStart + 1), Math.min(ta.value.length, ta.selectionStart + 1));
          else if (a === 'var') document.getElementById('in-insvar').click();
          else if (a === 'copy') { navigator.clipboard && navigator.clipboard.writeText(ta.value).catch(() => {}); S.toast('Скопировано'); }
          else if (a === 'paste') { navigator.clipboard && navigator.clipboard.readText().then((t) => { ta.value += t; }).catch(() => {}); }
          ta.focus();
        };
      });
      document.getElementById('in-apply').onclick = () => {
        S.pushUndo(); line.layoutId = document.getElementById('in-lay').value; line.text = ta.value;
        line.speakerId = document.getElementById('in-spk').value; line.useCustomName = useCustom;
        line.customName = document.getElementById('in-cname').value; line.appendPrev = appendPrev;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'bg') {
      showSeAction('Фон');
      const act = findOrCreateAct(line, 'bg', { file: 'demo_bg_room.png', transformMode: 'list', transformId: 'tr_cc', animId: 'an_crossfade', filter: 'none', galleryCg: false });
      const imgs = allImageFiles().map((i) => '<option value="' + E.escapeHtml(i.file) + '" ' + (i.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(i.name) + '</option>').join('');
      const trList = S.proj.resources.transforms || [];
      const tVal = act.transform || trList.find((t) => t.id === act.transformId) || { x: 960, y: 540, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 0.5, rotation: 0 };
      body.innerHTML =
        '<div class="media-card"><div class="media-thumb" style="height:100px"><img id="bg-prev" src="' + S.resUrl(act.file) + '"></div><div class="media-cap row-gap"><select id="bg-file" style="flex:1">' + imgs + '</select><button id="bg-up" class="btn-ghost-xs">↑</button></div></div>' +
        '<div class="lbl">Трансформация</div><div class="seg-group" id="bg-tmode"><button data-m="list" class="' + (act.transformMode !== 'manual' ? 'active' : '') + '">Из списка</button><button data-m="manual" class="' + (act.transformMode === 'manual' ? 'active' : '') + '">Вручную</button></div>' +
        '<select id="bg-tr" class="' + (act.transformMode === 'manual' ? 'hidden' : '') + '">' + trList.map((t) => '<option value="' + t.id + '" ' + (t.id === act.transformId ? 'selected' : '') + '>' + E.escapeHtml(t.name) + '</option>').join('') + '</select>' +
        '<div id="bg-man" class="two-col ' + (act.transformMode === 'manual' ? '' : 'hidden') + '">' +
        '<label class="lbl">X<input id="bg-x" type="number" value="' + tVal.x + '"></label><label class="lbl">Y<input id="bg-y" type="number" value="' + tVal.y + '"></label>' +
        '<label class="lbl">Масш. X<input id="bg-sx" type="number" step="0.05" value="' + tVal.scaleX + '"></label><label class="lbl">Поворот°<input id="bg-rt" type="number" value="' + tVal.rotation + '"></label></div>' +
        '<label class="lbl">Анимация<select id="bg-anim">' + animOpts(act.animId) + '</select></label>' +
        '<label class="lbl">Фильтр атмосферы<select id="bg-flt"><option value="none">Без фильтра</option><option value="night">Ночь</option><option value="sunset">Закат</option><option value="cold">Холод</option><option value="sepia">Сепия</option><option value="blur">Размытие</option><option value="vhs">VHS</option></select></label>' +
        '<label class="toggle-line"><span>Открыть в Галерее CG</span><input id="bg-cg" type="checkbox" ' + (act.galleryCg ? 'checked' : '') + '></label>' +
        '<div class="btn-row">' + delBtnHtml('bg') + '<button id="bg-apply" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('bg-flt').value = act.filter || 'none';
      document.getElementById('bg-file').onchange = (e) => { document.getElementById('bg-prev').src = S.resUrl(e.target.value); };
      document.getElementById('bg-up').onclick = () => S.pickUpload('image/*', 'image:Background', (fname, info) => { S.proj.resources.images.Background.push({ id: S.uid('img'), name: (info && info.prettyName) || fname.replace(/\.\w+$/, ''), file: fname }); act.file = fname; S.persistProject(true); openInspector('bg'); S.toast('Фон загружен'); });
      body.querySelectorAll('#bg-tmode button').forEach((b) => { b.onclick = () => {
        act.transformMode = b.dataset.m; body.querySelectorAll('#bg-tmode button').forEach((x) => x.classList.remove('active')); b.classList.add('active');
        document.getElementById('bg-tr').classList.toggle('hidden', act.transformMode === 'manual');
        document.getElementById('bg-man').classList.toggle('hidden', act.transformMode !== 'manual');
      }; });
      bindDel();
      document.getElementById('bg-apply').onclick = () => {
        S.pushUndo(); act.file = document.getElementById('bg-file').value; act.animId = document.getElementById('bg-anim').value;
        act.filter = document.getElementById('bg-flt').value; act.galleryCg = document.getElementById('bg-cg').checked;
        if (act.transformMode === 'manual') act.transform = { x: +document.getElementById('bg-x').value, y: +document.getElementById('bg-y').value, scaleX: +document.getElementById('bg-sx').value || 1, scaleY: +document.getElementById('bg-sx').value || 1, rotation: +document.getElementById('bg-rt').value || 0 };
        else act.transformId = document.getElementById('bg-tr').value;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'char') {
      showSeAction('Спрайты персонажей');
      const _cr = getActionByIndexOrCreate(line, 'char', actionIdx, { charId: (S.proj.characters[0] && S.proj.characters[0].id) || '', file: 'demo_char_rin_happy.png', slot: S.uid('slot'), remove: false, transformMode: 'list', transformId: 'tr_bc', animId: 'an_posauto' }); const act = _cr.act; boundRemoveIdx = _cr.idx;
      const chOpts = (S.proj.characters || []).map((c) => '<option value="' + c.id + '" ' + (c.id === act.charId ? 'selected' : '') + '>' + E.escapeHtml(c.name) + '</option>').join('');
      const trList = S.proj.resources.transforms || [];
      const tVal = act.transform || trList.find((t) => t.id === act.transformId) || { x: 960, y: 1080, scaleX: 1, scaleY: 1, rotation: 0 };
      const buildSpOpts = (cid) => {
        const cc = (S.proj.characters || []).find((x) => x.id === cid);
        const list = (cc && cc.sprites && cc.sprites.length) ? cc.sprites : allImageFiles().map((i) => ({ name: i.name, file: i.file }));
        return list.map((sp) => '<option value="' + E.escapeHtml(sp.file) + '" ' + (sp.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(sp.name) + '</option>').join('');
      };
      body.innerHTML =
        '<label class="lbl">Персонаж<select id="ch-sel">' + chOpts + '</select></label>' +
        '<div class="media-card"><div class="media-thumb checker contain" style="height:122px"><img id="ch-prev" src="' + S.resUrl(act.file) + '"></div><div class="media-cap row-gap"><select id="ch-spr" style="flex:1">' + buildSpOpts(act.charId) + '</select><button id="ch-up" class="btn-ghost-xs">↑</button></div></div>' +
        '<div class="lbl">Позиция</div><div class="seg-group" id="ch-tmode"><button data-m="list" class="' + (act.transformMode !== 'manual' ? 'active' : '') + '">Из списка</button><button data-m="manual" class="' + (act.transformMode === 'manual' ? 'active' : '') + '">Вручную</button></div>' +
        '<select id="ch-tr" class="' + (act.transformMode === 'manual' ? 'hidden' : '') + '">' + trList.map((t) => '<option value="' + t.id + '" ' + (t.id === act.transformId ? 'selected' : '') + '>' + E.escapeHtml(t.name) + '</option>').join('') + '</select>' +
        '<div id="ch-man" class="two-col ' + (act.transformMode === 'manual' ? '' : 'hidden') + '">' +
        '<label class="lbl">X<input id="ch-x" type="number" value="' + tVal.x + '"></label><label class="lbl">Масштаб<input id="ch-sc" type="number" step="0.05" value="' + tVal.scaleX + '"></label>' +
        '<label class="lbl">Поворот°<input id="ch-rt" type="number" value="' + (tVal.rotation || 0) + '"></label><div class="row-gap"><button class="btn-ghost-xs" data-qx="420">Лев</button><button class="btn-ghost-xs" data-qx="960">Цен</button><button class="btn-ghost-xs" data-qx="1500">Пр</button></div></div>' +
        '<label class="lbl">Анимация<select id="ch-anim">' + animOpts(act.animId) + '</select></label>' +
        '<label class="toggle-line"><span>Скрыть персонажа со сцены</span><input id="ch-rem" type="checkbox" ' + (act.remove ? 'checked' : '') + '></label>' +
        '<div class="btn-row">' + delBtnHtml('char') + '<button id="ch-apply" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('ch-sel').onchange = (e) => {
        const spSel = document.getElementById('ch-spr');
        spSel.innerHTML = buildSpOpts(e.target.value);
        if (spSel.value) document.getElementById('ch-prev').src = S.resUrl(spSel.value);
      };
      document.getElementById('ch-spr').onchange = (e) => { document.getElementById('ch-prev').src = S.resUrl(e.target.value); };
      document.getElementById('ch-up').onclick = () => S.pickUpload('image/png,image/webp', 'sprite', (fname, info) => { const cc = (S.proj.characters || []).find((x) => x.id === document.getElementById('ch-sel').value); if (cc) { cc.sprites.push({ id: S.uid('spr'), name: (info && info.prettyName) || fname.replace(/\.\w+$/, ''), folder: 'По умолчанию', file: fname }); if (!cc.avatar) cc.avatar = fname; } act.file = fname; S.persistProject(true); openInspector('char', _cr.idx); S.toast('Спрайт загружен'); });
      body.querySelectorAll('#ch-tmode button').forEach((b) => { b.onclick = () => {
        act.transformMode = b.dataset.m; body.querySelectorAll('#ch-tmode button').forEach((x) => x.classList.remove('active')); b.classList.add('active');
        document.getElementById('ch-tr').classList.toggle('hidden', act.transformMode === 'manual');
        document.getElementById('ch-man').classList.toggle('hidden', act.transformMode !== 'manual');
      }; });
      body.querySelectorAll('[data-qx]').forEach((b) => { b.onclick = () => { document.getElementById('ch-x').value = b.dataset.qx; }; });
      bindDel();
      renderChipsInto(body, line, _cr.idx, 'char');
      document.getElementById('ch-apply').onclick = () => {
        S.pushUndo(); act.charId = document.getElementById('ch-sel').value; act.slot = act.charId;
        act.file = document.getElementById('ch-spr').value || act.file; act.animId = document.getElementById('ch-anim').value;
        act.remove = document.getElementById('ch-rem').checked;
        if (act.transformMode === 'manual') act.transform = { x: +document.getElementById('ch-x').value, y: 1080, scaleX: +document.getElementById('ch-sc').value || 1, scaleY: +document.getElementById('ch-sc').value || 1, rotation: +document.getElementById('ch-rt').value || 0 };
        else act.transformId = document.getElementById('ch-tr').value;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'visuals') {
      showSeAction('Визуальные элементы');
      const act = findOrCreateAct(line, 'visuals', { items: [] });
      const imgs = allImageFiles();
      body.innerHTML = '<div class="lbl">Передний план</div>' +
        (act.items || []).map((it, idx) => '<div class="var-card"><div class="var-top"><strong>' + E.escapeHtml(it.name || it.file) + '</strong><button class="btn-danger" style="min-height:26px;padding:0 8px" data-rm="' + idx + '">✕</button></div>' +
          '<select data-vf="' + idx + '">' + imgs.map((im) => '<option value="' + im.file + '" ' + (im.file === it.file ? 'selected' : '') + '>' + E.escapeHtml(im.name) + '</option>').join('') + '</select>' +
          '<div class="two-col"><label class="lbl">Прозр.<input type="number" step="0.1" min="0" max="1" data-vo="' + idx + '" value="' + (it.opacity == null ? 1 : it.opacity) + '"></label><label class="lbl">Масш.<input type="number" step="0.1" data-vs="' + idx + '" value="' + (it.scale || 1) + '"></label></div></div>').join('') +
        '<button id="vs-add" class="btn-outline">+ Добавить визуальный элемент</button>' +
        '<div class="btn-row">' + delBtnHtml('visuals') + '<button id="vs-apply" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('vs-add').onclick = () => { act.items.push({ id: S.uid('vi'), name: 'Элемент ' + (act.items.length + 1), file: (imgs[0] && imgs[0].file) || 'ui_dialogue_box.png', transformId: 'tr_cc', opacity: 0.9, scale: 0.6, rotation: 0 }); openInspector('visuals'); };
      body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { act.items.splice(+b.dataset.rm, 1); openInspector('visuals'); }; });
      bindDel();
      document.getElementById('vs-apply').onclick = () => {
        act.items.forEach((it, i) => { it.file = body.querySelector('[data-vf="' + i + '"]').value; it.opacity = +body.querySelector('[data-vo="' + i + '"]').value; it.scale = +body.querySelector('[data-vs="' + i + '"]').value || 1; });
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'video') {
      showSeAction('Видео');
      const act = findOrCreateAct(line, 'video', { file: '', loop: false });
      const opts = '<option value="">Остановить видео</option>' + (S.proj.resources.videos || []).map((v) => '<option value="' + v.file + '" ' + (v.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(v.name) + '</option>').join('');
      body.innerHTML = '<label class="lbl">Видеофайл<select id="vd-file">' + opts + '</select></label>' +
        '<label class="toggle-line"><span>Зациклить</span><input id="vd-loop" type="checkbox" ' + (act.loop ? 'checked' : '') + '></label>' +
        '<div class="btn-row">' + delBtnHtml('video') + '<button id="vd-app" class="btn-solid flex-1">Применить</button></div>';
      bindDel();
      document.getElementById('vd-app').onclick = () => { act.file = document.getElementById('vd-file').value; act.loop = document.getElementById('vd-loop').checked; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'spriteSheet') {
      showSeAction('Спрайт-лист');
      const act = findOrCreateAct(line, 'spriteSheet', { sheetId: '', xPct: 50, yPct: 50, sizePx: 120 });
      const opts = '<option value="">Не выбрано</option>' + (S.proj.resources.spriteSheets || []).map((s) => '<option value="' + s.id + '" ' + (s.id === act.sheetId ? 'selected' : '') + '>' + E.escapeHtml(s.name) + '</option>').join('');
      body.innerHTML = '<label class="lbl">Атлас<select id="sp-id">' + opts + '</select></label>' +
        '<div class="three-col"><label class="lbl">X%<input id="sp-x" type="number" value="' + act.xPct + '"></label><label class="lbl">Y%<input id="sp-y" type="number" value="' + act.yPct + '"></label><label class="lbl">Размер<input id="sp-sz" type="number" value="' + act.sizePx + '"></label></div>' +
        '<div class="btn-row">' + delBtnHtml('spriteSheet') + '<button id="sp-app" class="btn-solid flex-1">Применить</button></div>';
      bindDel();
      document.getElementById('sp-app').onclick = () => { act.sheetId = document.getElementById('sp-id').value; act.xPct = +document.getElementById('sp-x').value; act.yPct = +document.getElementById('sp-y').value; act.sizePx = +document.getElementById('sp-sz').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'hotspots') {
      showSeAction('Кликабельные зоны');
      const act = findOrCreateAct(line, 'hotspots', { items: [] });
      body.innerHTML = (act.items || []).map((h, i) => {
        const muts = (h.mutations || []).map((m, mi) => {
          const mv = E.getVarById(S.proj, m.varId);
          return '<div class="row-gap" style="justify-content:space-between;font-size:11.5px;background:#1A1A1A;padding:4px 7px;border-radius:6px"><span>' + E.escapeHtml((mv && mv.name) || m.varId) + ' ' + m.op + ' ' + E.escapeHtml(String(m.value)) + '</span><button class="btn-danger" style="min-height:22px;padding:0 6px;font-size:10px" data-hmd="' + i + ':' + mi + '">✕</button></div>';
        }).join('');
        return '<div class="var-card">' +
          '<div class="var-top"><input type="text" data-hn="' + i + '" value="' + E.escapeHtml(h.name) + '" style="padding:5px 8px"><button class="btn-danger" style="min-height:26px;padding:0 8px" data-hd="' + i + '">✕</button></div>' +
          '<div class="two-col"><label class="lbl">X%<input type="number" data-hx="' + i + '" value="' + h.x + '"></label><label class="lbl">Y%<input type="number" data-hy="' + i + '" value="' + h.y + '"></label><label class="lbl">W%<input type="number" data-hw="' + i + '" value="' + h.w + '"></label><label class="lbl">H%<input type="number" data-hh="' + i + '" value="' + h.h + '"></label></div>' +
          '<input type="text" data-htip="' + i + '" value="' + E.escapeHtml(h.tooltip || '') + '" placeholder="Подсказка / тост при нажатии">' +
          '<label class="toggle-line"><span>Срабатывает 1 раз</span><input type="checkbox" data-honce="' + i + '" ' + (h.once ? 'checked' : '') + '></label>' +
          S.sceneSectionPairHtml('hs-sc-' + i, 'hs-sec-' + i, h.targetSceneId, h.targetSectionId, 'Без перехода') +
          '<div class="lbl">Изменение переменных при клике</div>' + muts +
          '<button class="btn-outline btn-sm" data-hma="' + i + '">+ Переменная</button>' +
          '</div>';
      }).join('') +
        '<button id="hs-add" class="btn-outline">+ Добавить зону на кадр</button>' +
        '<div class="btn-row">' + delBtnHtml('hotspots') + '<button id="hs-apply" class="btn-solid flex-1">Применить</button></div>';
      (act.items || []).forEach((h, i) => S.bindSceneSectionPair(body, 'hs-sc-' + i, 'hs-sec-' + i));
      document.getElementById('hs-add').onclick = () => { act.items.push({ id: S.uid('hs'), name: 'Зона ' + (act.items.length + 1), x: 35, y: 35, w: 22, h: 20, tooltip: '', once: false, targetSceneId: '', targetSectionId: '', mutations: [] }); openInspector('hotspots'); };
      body.querySelectorAll('[data-hd]').forEach((b) => { b.onclick = () => { act.items.splice(+b.dataset.hd, 1); openInspector('hotspots'); }; });
      body.querySelectorAll('[data-hmd]').forEach((b) => { b.onclick = () => { const [hi, mi] = b.dataset.hmd.split(':').map(Number); act.items[hi].mutations.splice(mi, 1); openInspector('hotspots'); }; });
      body.querySelectorAll('[data-hma]').forEach((b) => { b.onclick = () => {
        const h = act.items[+b.dataset.hma]; h.mutations = h.mutations || [];
        const v0 = (S.proj.variables[0] && S.proj.variables[0].id) || '';
        S.openSheet('Переменная при клике', '<div class="form-stack"><select id="hm-v">' + varOpts(v0) + '</select><select id="hm-op"><option value="=">=</option><option value="+=">+=</option><option value="-=">-=</option><option value="toggle">toggle</option></select><input id="hm-val" type="text" value="1"></div>', [
          { label: 'Добавить', cls: 'btn-solid btn-sm', onClick: () => { h.mutations.push({ varId: document.getElementById('hm-v').value, op: document.getElementById('hm-op').value, value: document.getElementById('hm-val').value }); S.closeSheet(); openInspector('hotspots'); } }
        ]);
      }; });
      bindDel();
      document.getElementById('hs-apply').onclick = () => {
        act.items.forEach((h, i) => {
          h.name = body.querySelector('[data-hn="' + i + '"]').value;
          h.x = +body.querySelector('[data-hx="' + i + '"]').value; h.y = +body.querySelector('[data-hy="' + i + '"]').value;
          h.w = +body.querySelector('[data-hw="' + i + '"]').value; h.h = +body.querySelector('[data-hh="' + i + '"]').value;
          h.tooltip = body.querySelector('[data-htip="' + i + '"]').value;
          h.once = body.querySelector('[data-honce="' + i + '"]').checked;
          h.targetSceneId = body.querySelector('#hs-sc-' + i).value;
          h.targetSectionId = body.querySelector('#hs-sec-' + i).value;
        });
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'bgm') {
      showSeAction('Фоновая музыка');
      const act = findOrCreateAct(line, 'bgm', { file: '', stop: false, loop: true, volume: 80, effectId: '' });
      const bgms = '<option value="">Не выбрано</option>' + (S.proj.resources.audio.BGM || []).map((a) => '<option value="' + a.file + '" ' + (a.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('');
      body.innerHTML = '<select id="bgm-file">' + bgms + '</select>' +
        '<div class="btn-row"><button class="btn-outline btn-sm flex-1" id="bgm-play">▶ Тест</button><button class="btn-outline btn-sm flex-1" id="bgm-st">■ Стоп</button></div>' +
        '<label class="lbl">Аудиоэффект<select id="bgm-ef">' + aeOpts(act.effectId) + '</select></label>' +
        '<label class="lbl">Громкость<input id="bgm-vol" type="range" min="0" max="100" value="' + act.volume + '"></label>' +
        '<label class="toggle-line"><span>Остановить музыку</span><input id="bgm-stop" type="checkbox" ' + (act.stop ? 'checked' : '') + '></label>' +
        '<div class="btn-row">' + delBtnHtml('bgm') + '<button id="bgm-apply" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('bgm-play').onclick = () => { const f = document.getElementById('bgm-file').value; if (f) { S.stopAllResPreviews(); S.activeAudio = new Audio(S.resUrl(f)); S.activeAudio.play().catch(() => {}); } };
      document.getElementById('bgm-st').onclick = () => S.stopAllResPreviews();
      bindDel();
      document.getElementById('bgm-apply').onclick = () => { act.file = document.getElementById('bgm-file').value; act.effectId = document.getElementById('bgm-ef').value; act.volume = +document.getElementById('bgm-vol').value; act.stop = document.getElementById('bgm-stop').checked; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'sfx' || kind === 'voice') {
      showSeAction(kind === 'sfx' ? 'Звуковые эффекты' : 'Голос');
      const _sx = getActionByIndexOrCreate(line, kind, actionIdx, { file: '', loop: false, applyMode: 'line', stopMode: 'instant', volume: 100 }); const act = _sx.act; boundRemoveIdx = _sx.idx;
      const pool = kind === 'sfx' ? (S.proj.resources.audio.SFX || []) : (S.proj.resources.audio.Voice || []);
      const opts = '<option value="">Не выбрано</option>' + pool.map((a) => '<option value="' + a.file + '" ' + (a.file === act.file ? 'selected' : '') + '>' + E.escapeHtml(a.name) + '</option>').join('');
      body.innerHTML = '<select id="sx-file">' + opts + '</select>' +
        '<div class="btn-row"><button class="btn-outline btn-sm flex-1" id="sx-play">▶ Тест</button><button class="btn-outline btn-sm flex-1" id="sx-st">■ Стоп</button></div>' +
        '<div class="lbl">Зациклить</div><div class="seg-group" id="sx-loop"><button data-v="0" class="' + (!act.loop ? 'active' : '') + '">Нет</button><button data-v="1" class="' + (act.loop ? 'active' : '') + '">Зациклить</button></div>' +
        '<div class="lbl">Режим</div><div class="seg-group" id="sx-mode"><button data-v="line" class="' + (act.applyMode === 'line' ? 'active' : '') + '">На 1 строку</button><button data-v="persist" class="' + (act.applyMode === 'persist' ? 'active' : '') + '">Постоянно</button></div>' +
        '<label class="lbl">Громкость<input id="sx-vol" type="range" min="0" max="100" value="' + act.volume + '"></label>' +
        '<div class="btn-row">' + delBtnHtml(kind) + '<button id="sx-apply" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('sx-play').onclick = () => { const f = document.getElementById('sx-file').value; if (f) { S.stopAllResPreviews(); S.activeAudio = new Audio(S.resUrl(f)); S.activeAudio.play().catch(() => {}); } };
      document.getElementById('sx-st').onclick = () => S.stopAllResPreviews();
      ['sx-loop', 'sx-mode'].forEach((gid) => body.querySelectorAll('#' + gid + ' button').forEach((b) => { b.onclick = () => { body.querySelectorAll('#' + gid + ' button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; }));
      bindDel();
      if (kind === 'sfx') renderChipsInto(body, line, _sx.idx, 'sfx');
      document.getElementById('sx-apply').onclick = () => { act.file = document.getElementById('sx-file').value; act.loop = body.querySelector('#sx-loop .active').dataset.v === '1'; act.applyMode = body.querySelector('#sx-mode .active').dataset.v; act.volume = +document.getElementById('sx-vol').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'choice') openChoiceListInspector(line);
    else if (kind === 'condition') {
      showSeAction('Условие / Событие');
      const _cd = getActionByIndexOrCreate(line, 'condition', actionIdx, {
        execWhen: 'enter', logic: 'AND',
        rules: [{ varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '>=', value: '1' }],
        thenActions: [], elseActions: [], thenSceneId: '', thenSectionId: '', elseSceneId: '', elseSectionId: ''
      });
      const act = _cd.act; boundRemoveIdx = _cd.idx;
      if (!Array.isArray(act.rules)) act.rules = act.varId ? [{ varId: act.varId, op: act.op || '>=', value: act.value }] : [];
      act.thenActions = act.thenActions || []; act.elseActions = act.elseActions || [];
      body.innerHTML =
        '<div class="lbl">Когда проверять</div>' +
        '<div class="seg-group" id="cd-when"><button data-w="enter" class="' + (act.execWhen !== 'advance' ? 'active' : '') + '">Сразу на строке</button><button data-w="advance" class="' + (act.execWhen === 'advance' ? 'active' : '') + '">При «Далее»</button></div>' +
        '<div id="cd-rules-host"></div>' +
        '<div id="cd-then-host"></div>' +
        '<div class="lbl">Или переход (Если ДА)</div>' + S.sceneSectionPairHtml('cd-tsc', 'cd-tsec', act.thenSceneId, act.thenSectionId, 'Не переходить') +
        '<div id="cd-else-host"></div>' +
        '<div class="lbl">Или переход (Если НЕТ)</div>' + S.sceneSectionPairHtml('cd-esc', 'cd-esec', act.elseSceneId, act.elseSectionId, 'Не переходить') +
        '<div class="btn-row">' + delBtnHtml('condition') + '<button id="cd-apply" class="btn-solid flex-1">Применить</button></div>';
      renderChipsInto(body, line, _cd.idx, 'condition');
      body.querySelectorAll('#cd-when button').forEach((b) => { b.onclick = () => { act.execWhen = b.dataset.w; body.querySelectorAll('#cd-when button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
      S.renderRulesEditor(document.getElementById('cd-rules-host'), act.rules, act.logic, (r, l) => { act.rules = r; act.logic = l; });
      S.renderSubActionsEditor(document.getElementById('cd-then-host'), 'Если ДА → выполнить действия', act.thenActions, (l) => { act.thenActions = l; });
      S.renderSubActionsEditor(document.getElementById('cd-else-host'), 'Если НЕТ → выполнить действия', act.elseActions, (l) => { act.elseActions = l; });
      S.bindSceneSectionPair(body, 'cd-tsc', 'cd-tsec');
      S.bindSceneSectionPair(body, 'cd-esc', 'cd-esec');
      bindDel();
      document.getElementById('cd-apply').onclick = () => {
        S.pushUndo();
        act.thenSceneId = document.getElementById('cd-tsc').value; act.thenSectionId = document.getElementById('cd-tsec').value;
        act.elseSceneId = document.getElementById('cd-esc').value; act.elseSectionId = document.getElementById('cd-esec').value;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'varSet') {
      showSeAction('Изменение переменной');
      const _vs = getActionByIndexOrCreate(line, 'varSet', actionIdx, { varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '+=', value: '1' });
      const act = _vs.act; boundRemoveIdx = _vs.idx;
      body.innerHTML = '<label class="lbl">Переменная<select id="vs-var">' + varOpts(act.varId) + '</select></label>' +
        '<div class="two-col"><label class="lbl">Операция<select id="vs-op"><option value="=">=</option><option value="+=">+=</option><option value="-=">-=</option><option value="*=">*=</option><option value="/=">/=</option><option value="toggle">Переключить флаг</option></select></label><label class="lbl">Значение<input id="vs-val" type="text" value="' + E.escapeHtml(act.value) + '"></label></div>' +
        '<div class="btn-row">' + delBtnHtml('varSet') + '<button id="vs-app" class="btn-solid flex-1">Применить</button></div>';
      renderChipsInto(body, line, _vs.idx, 'varSet');
      document.getElementById('vs-op').value = act.op || '+='; bindDel();
      document.getElementById('vs-app').onclick = () => {
        S.pushUndo(); act.varId = document.getElementById('vs-var').value; act.op = document.getElementById('vs-op').value; act.value = document.getElementById('vs-val').value;
        S.persistProject(true); showSeLines(); refreshSceneEditor();
      };
    } else if (kind === 'random') {
      showSeAction('Случайный выбор');
      const act = findOrCreateAct(line, 'random', { branches: [{ id: S.uid('rb'), weight: 50, sceneId: '' }, { id: S.uid('rb'), weight: 50, sceneId: '' }] });
      body.innerHTML = act.branches.map((br, i) => '<div class="two-col"><input type="number" data-rw="' + i + '" value="' + br.weight + '" placeholder="Вес"><select data-rs="' + i + '"><option value="">Продолжить</option>' + sceneOpts(br.sceneId) + '</select></div>').join('') +
        '<button id="rn-add" class="btn-outline">+ Добавить исход</button><div class="btn-row">' + delBtnHtml('random') + '<button id="rn-app" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('rn-add').onclick = () => { act.branches.push({ id: S.uid('rb'), weight: 25, sceneId: '' }); openInspector('random'); }; bindDel();
      document.getElementById('rn-app').onclick = () => { act.branches.forEach((br, i) => { br.weight = +body.querySelector('[data-rw="' + i + '"]').value || 1; br.sceneId = body.querySelector('[data-rs="' + i + '"]').value; }); S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'jump') {
      showSeAction('Переход к разделу');
      const act = findOrCreateAct(line, 'jump', { sceneId: '', sectionId: '' });
      body.innerHTML = S.sceneSectionPairHtml('jm-sc', 'jm-sec', act.sceneId, act.sectionId, 'Не выбрано') +
        '<div class="btn-row">' + delBtnHtml('jump') + '<button id="jm-app" class="btn-solid flex-1">Применить</button></div>';
      S.bindSceneSectionPair(body, 'jm-sc', 'jm-sec'); bindDel();
      document.getElementById('jm-app').onclick = () => { act.sceneId = document.getElementById('jm-sc').value; act.sectionId = document.getElementById('jm-sec').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'textInput') {
      showSeAction('Ввод текста');
      const act = findOrCreateAct(line, 'textInput', { varId: 'var_player_name', prompt: 'Как тебя зовут?', defaultValue: 'Путник' });
      body.innerHTML = '<label class="lbl">Переменная<select id="ti-var">' + varOpts(act.varId) + '</select></label><label class="lbl">Подсказка<input id="ti-pr" type="text" value="' + E.escapeHtml(act.prompt) + '"></label><label class="lbl">По умолчанию<input id="ti-def" type="text" value="' + E.escapeHtml(act.defaultValue) + '"></label><div class="btn-row">' + delBtnHtml('textInput') + '<button id="ti-app" class="btn-solid flex-1">Применить</button></div>'; bindDel();
      document.getElementById('ti-app').onclick = () => { act.varId = document.getElementById('ti-var').value; act.prompt = document.getElementById('ti-pr').value; act.defaultValue = document.getElementById('ti-def').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'particles') {
      showSeAction('Частицы');
      const act = findOrCreateAct(line, 'particles', { presetId: 'pt_dust', enabled: true });
      const opts = (S.proj.resources.particles || []).map((p) => '<option value="' + p.id + '" ' + (p.id === act.presetId ? 'selected' : '') + '>' + E.escapeHtml(p.name) + '</option>').join('');
      body.innerHTML = '<label class="lbl">Эффект<select id="pt-sel">' + opts + '</select></label><label class="toggle-line"><span>Включить частицы</span><input id="pt-on" type="checkbox" ' + (act.enabled !== false ? 'checked' : '') + '></label><div class="btn-row">' + delBtnHtml('particles') + '<button id="pt-app" class="btn-solid flex-1">Применить</button></div>'; bindDel();
      document.getElementById('pt-app').onclick = () => { act.presetId = document.getElementById('pt-sel').value; act.enabled = document.getElementById('pt-on').checked; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'screen') {
      showSeAction('Экран');
      const act = findOrCreateAct(line, 'screen', { mode: 'flash' });
      body.innerHTML = '<label class="lbl">Эффект<select id="scr-m"><option value="none">Сбросить</option><option value="flash">Вспышка</option><option value="shake">Тряска экрана</option><option value="fadeBlack">Затемнение</option><option value="fadeWhite">Засветка</option><option value="tint">Тонировка</option></select></label><div class="btn-row">' + delBtnHtml('screen') + '<button id="scr-app" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('scr-m').value = act.mode || 'flash'; bindDel();
      document.getElementById('scr-app').onclick = () => { act.mode = document.getElementById('scr-m').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else if (kind === 'control') {
      showSeAction('Управление');
      const act = findOrCreateAct(line, 'control', { cmd: 'ending' });
      body.innerHTML = '<label class="lbl">Команда<select id="ct-cmd"><option value="ending">Показать концовку</option><option value="title">На титульный экран</option><option value="gallery">Открыть галерею</option><option value="lockSave">Запретить сохранение</option><option value="unlockSave">Разрешить сохранение</option><option value="lockSkip">Запретить пропуск</option><option value="unlockSkip">Разрешить пропуск</option></select></label><div class="btn-row">' + delBtnHtml('control') + '<button id="ct-app" class="btn-solid flex-1">Применить</button></div>';
      document.getElementById('ct-cmd').value = act.cmd || 'ending'; bindDel();
      document.getElementById('ct-app').onclick = () => { act.cmd = document.getElementById('ct-cmd').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    } else {
      showSeAction('Переход между строками');
      const act = findOrCreateAct(line, 'transition', { autoSec: 0, allowSkip: true });
      body.innerHTML = '<label class="lbl">Авто-переход (сек, 0 = по тапу)<input id="tr-auto" type="number" step="0.5" value="' + (act.autoSec || 0) + '"></label><label class="toggle-line"><span>Разрешить пропуск</span><input id="tr-sk" type="checkbox" ' + (act.allowSkip !== false ? 'checked' : '') + '></label><div class="btn-row">' + delBtnHtml('transition') + '<button id="tr-app" class="btn-solid flex-1">Применить</button></div>'; bindDel();
      document.getElementById('tr-app').onclick = () => { act.autoSec = +document.getElementById('tr-auto').value || 0; act.allowSkip = document.getElementById('tr-sk').checked; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    }
  }

  function openChoiceListInspector(line) {
    showSeAction('Варианты выбора');
    const body = document.getElementById('se-action-body');
    const act = findOrCreateAct(line, 'choice', { layoutId: 'lay_choice', timerSec: 0, timeoutSceneId: '', choices: [] });
    const lays = (S.proj.resources.layouts || []).map((l) => '<option value="' + l.id + '" ' + (l.id === act.layoutId ? 'selected' : '') + '>' + E.escapeHtml(l.name) + '</option>').join('');
    body.innerHTML =
      '<label class="lbl">Макет выбора<select id="cl-lay">' + lays + '</select></label>' +
      '<label class="lbl">Таймер (сек, 0 = без таймера)<input id="cl-timer" type="number" value="' + (act.timerSec || 0) + '"></label>' +
      '<div class="lbl">Если время вышло</div>' + S.sceneSectionPairHtml('cl-to', 'cl-tosec', act.timeoutSceneId, act.timeoutSectionId, 'Идти дальше') +
      (act.choices || []).map((c, idx) => '<button class="act-btn" data-ci="' + idx + '" style="justify-content:space-between"><span>' + E.escapeHtml(c.text.slice(0, 26)) + '</span><span class="muted-xs">' + (c.action === 'jump' ? 'Переход' : 'Дальше') + '</span></button>').join('') +
      '<button id="cl-add" class="btn-outline">+ Добавить вариант выбора</button>' +
      '<div class="btn-row"><button class="btn-danger btn-sm" id="cl-rm">Удалить</button><button id="cl-apply" class="btn-solid flex-1">Применить</button></div>';
    body.querySelectorAll('[data-ci]').forEach((b) => { b.onclick = () => openChoiceEditInspector(line, act, +b.dataset.ci); });
    document.getElementById('cl-add').onclick = () => { act.choices.push({ id: S.uid('ch'), text: 'Новый вариант', action: 'continue', sceneId: '', sectionId: '', animId: '', condVar: '', condOp: '==', condVal: '', mutations: [] }); openChoiceEditInspector(line, act, act.choices.length - 1); };
    document.getElementById('cl-rm').onclick = () => { removeAct(line, 'choice'); S.persistProject(true); showSeLines(); refreshSceneEditor(); };
    S.bindSceneSectionPair(body, 'cl-to', 'cl-tosec');
    document.getElementById('cl-apply').onclick = () => { act.layoutId = document.getElementById('cl-lay').value; act.timerSec = +document.getElementById('cl-timer').value || 0; act.timeoutSceneId = document.getElementById('cl-to').value; act.timeoutSectionId = document.getElementById('cl-tosec').value; S.persistProject(true); showSeLines(); refreshSceneEditor(); };
  }

  function openChoiceEditInspector(line, act, idx) {
    const ch = act.choices[idx];
    showSeAction('Варианты выбора › Изменить');
    const body = document.getElementById('se-action-body');
    body.innerHTML =
      '<label class="lbl">Текст варианта *<input id="ce-txt" type="text" value="' + E.escapeHtml(ch.text) + '"></label>' +
      '<div class="lbl">Действие *</div><div class="seg-group" id="ce-act"><button data-a="continue" class="' + (ch.action !== 'jump' ? 'active' : '') + '">Продолжить</button><button data-a="jump" class="' + (ch.action === 'jump' ? 'active' : '') + '">Перейти к разделу</button></div>' +
      S.sceneSectionPairHtml('ce-sc', 'ce-sec', ch.sceneId, ch.sectionId, 'Нет') +
      '<label class="lbl">Анимация при клике<select id="ce-anim">' + animOpts(ch.animId) + '</select></label>' +
      '<div class="rule-box"><div class="lbl" style="margin:0">Условие показа варианта</div>' +
      '<select id="ce-cv"><option value="">Всегда показывать</option>' + varOpts(ch.condVar) + '</select>' +
      '<div id="ce-cwrap" class="form-stack ' + (ch.condVar ? '' : 'hidden') + '">' +
      '<div class="two-col"><select id="ce-cop"><option value="==">==</option><option value="!=">!=</option><option value=">=">&gt;=</option><option value=">">&gt;</option><option value="<=">&lt;=</option><option value="<">&lt;</option><option value="contains">содержит</option></select>' +
      '<input id="ce-cval" type="text" value="' + E.escapeHtml(ch.condVal == null ? '' : String(ch.condVal)) + '" placeholder="значение"></div>' +
      '<div class="two-col"><select id="ce-cmode"><option value="hide">Скрыть кнопку</option><option value="disable">Заблокировать 🔒</option></select>' +
      '<input id="ce-chint" type="text" value="' + E.escapeHtml(ch.lockHint || '') + '" placeholder="Подсказка (замка)"></div></div></div>' +
      '<div class="lbl">Изменение переменных</div>' +
      (ch.mutations || []).map((m, mi) => { const v = E.getVarById(S.proj, m.varId); return '<div class="var-card"><div class="var-top"><span>' + E.escapeHtml((v && v.name) || m.varId) + ' ' + m.op + ' ' + m.value + '</span><button class="btn-danger" style="min-height:26px;padding:0 8px" data-mdel="' + mi + '">✕</button></div></div>'; }).join('') +
      '<button id="ce-addm" class="btn-outline">+ Добавить изменение переменной</button>' +
      '<div class="btn-row"><button id="ce-del" class="btn-danger">✕</button><button id="ce-cancel" class="btn-outline">Отмена</button><button id="ce-save" class="btn-solid flex-1">Сохранить</button></div>';
    body.querySelectorAll('#ce-act button').forEach((b) => { b.onclick = () => { ch.action = b.dataset.a; body.querySelectorAll('#ce-act button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }; });
    body.querySelectorAll('[data-mdel]').forEach((b) => { b.onclick = () => { ch.mutations.splice(+b.dataset.mdel, 1); openChoiceEditInspector(line, act, idx); }; });
    document.getElementById('ce-addm').onclick = () => {
      ch.mutations = ch.mutations || [];
      ch.mutations.push({ varId: (S.proj.variables[0] && S.proj.variables[0].id) || '', op: '+=', value: '1' });
      const m = ch.mutations[ch.mutations.length - 1];
      S.openSheet('Изменение переменной', '<div class="form-stack"><select id="mm-v">' + varOpts(m.varId) + '</select><select id="mm-op"><option value="=">=</option><option value="+=">+=</option><option value="-=">-=</option></select><input id="mm-val" type="text" value="1"></div>', [
        { label: 'ОК', cls: 'btn-solid btn-sm', onClick: () => { m.varId = document.getElementById('mm-v').value; m.op = document.getElementById('mm-op').value; m.value = document.getElementById('mm-val').value; S.closeSheet(); openChoiceEditInspector(line, act, idx); } }
      ]);
    };
    document.getElementById('ce-del').onclick = () => { act.choices.splice(idx, 1); openChoiceListInspector(line); };
    document.getElementById('ce-cancel').onclick = () => openChoiceListInspector(line);
    S.bindSceneSectionPair(body, 'ce-sc', 'ce-sec');
    const ceCv = document.getElementById('ce-cv');
    document.getElementById('ce-cop').value = ch.condOp || '==';
    document.getElementById('ce-cmode').value = ch.condMode || 'hide';
    ceCv.onchange = () => document.getElementById('ce-cwrap').classList.toggle('hidden', !ceCv.value);
    document.getElementById('ce-save').onclick = () => {
      ch.text = document.getElementById('ce-txt').value.trim() || ch.text;
      ch.sceneId = document.getElementById('ce-sc').value;
      ch.sectionId = document.getElementById('ce-sec').value;
      ch.animId = document.getElementById('ce-anim').value;
      ch.condVar = ceCv.value;
      ch.condOp = document.getElementById('ce-cop').value;
      ch.condVal = document.getElementById('ce-cval').value;
      ch.condMode = document.getElementById('ce-cmode').value;
      ch.lockHint = document.getElementById('ce-chint').value;
      S.persistProject(true); openChoiceListInspector(line);
    };
  }

  // ===== COMPLETE VISUAL LAYOUT EDITOR =====
  function flattenTree(elements, depth, parentArr) {
    let out = [];
    (elements || []).forEach((el, idx) => {
      out.push({ el, depth, arr: elements, idx });
      if (el.children && el.children.length) out = out.concat(flattenTree(el.children, depth + 1, el.children));
    });
    return out;
  }
  function findNodeRef(id) { return flattenTree(laySt.layout ? laySt.layout.elements : [], 0).find((r) => r.el.id === id) || null; }
  function pushLayUndo() {
    if (!laySt.layout) return;
    laySt.undo.push(JSON.stringify(laySt.layout));
    if (laySt.undo.length > 30) laySt.undo.shift();
    laySt.redo = [];
  }

  function markTitleCustomActive(lay) {
    if (lay && (lay.id === 'lay_title' || lay.type === 'title')) {
      lay.useCustomRuntime = true;
    }
  }

  function hasFullBgElement(lay) {
    const rw = (S.proj.meta && S.proj.meta.width) || 1920;
    const rh = (S.proj.meta && S.proj.meta.height) || 1080;
    return (lay.elements || []).some((el) => el.visible !== false && el.type === 'image' && el.src && (el.w || 0) >= rw * 0.8 && (el.h || 0) >= rh * 0.8);
  }

  function scheduleLaySave() {
    clearTimeout(laySt.saveTimer);
    laySt.saveTimer = setTimeout(() => S.persistProject(true), 220);
  }

  function setLayPane(pane) {
    laySt.pane = pane;
    document.querySelectorAll('#lay-lower-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.lpane === pane));
    document.getElementById('lay-tree-pane').classList.toggle('active', pane === 'tree');
    document.getElementById('lay-inspector').classList.toggle('active', pane !== 'tree');
    renderLayoutInspectorOnly();
  }

  function openLayoutEditor(layout) {
    laySt.layout = layout;
    laySt.selId = (layout.elements && layout.elements[0] && layout.elements[0].id) || null;
    laySt.mode = 'edit';
    laySt.pane = 'tree';
    laySt.undo = [JSON.stringify(layout)];
    laySt.redo = [];
    laySt.previewBg = layout.previewBg || (S.proj.meta && S.proj.meta.cover) || 'demo_bg_room.png';
    document.getElementById('lay-ed-title').textContent = layout.name;
    document.querySelectorAll('#lay-mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.lmode === 'edit'));
    document.getElementById('lay-canvas-wrap').classList.remove('collapsed');
    document.getElementById('lay-cv-toggle').textContent = '▴';
    S.showTab('layout-editor');
    renderLayoutEditor();
    setLayPane('tree');
  }

  document.getElementById('btn-lay-back').onclick = () => { S.persistProject(true); S.openResView('layouts'); };
  document.querySelectorAll('#lay-lower-tabs button').forEach((b) => { b.onclick = () => setLayPane(b.dataset.lpane); });
  document.getElementById('lay-cv-toggle').onclick = () => {
    const w = document.getElementById('lay-canvas-wrap');
    const c = w.classList.toggle('collapsed');
    document.getElementById('lay-cv-toggle').textContent = c ? '▾' : '▴';
  };
  document.querySelectorAll('#lay-mode-seg button').forEach((b) => {
    b.onclick = () => {
      laySt.mode = b.dataset.lmode;
      document.querySelectorAll('#lay-mode-seg button').forEach((x) => x.classList.toggle('active', x === b));
      renderLayoutCanvasOnly();
    };
  });
  document.getElementById('lay-undo').onclick = () => {
    if (laySt.undo.length <= 1) { S.toast('Нечего отменять'); return; }
    laySt.redo.push(laySt.undo.pop());
    Object.assign(laySt.layout, JSON.parse(laySt.undo[laySt.undo.length - 1]));
    S.persistProject(true); renderLayoutEditor(); S.toast('Отменено');
  };
  document.getElementById('lay-redo').onclick = () => {
    if (!laySt.redo.length) { S.toast('Нечего повторять'); return; }
    const n = laySt.redo.pop(); laySt.undo.push(n);
    Object.assign(laySt.layout, JSON.parse(n));
    S.persistProject(true); renderLayoutEditor(); S.toast('Возвращено');
  };
  document.getElementById('lay-bg-pick').onclick = () => {
    const imgs = [{ name: 'Без фона', file: '' }].concat(allImageFiles());
    const html = '<button class="btn-solid btn-sm" id="lb-upload-new">↑ Загрузить картинку с телефона</button>' +
      imgs.map((i) => '<button class="act-btn" data-lb="' + E.escapeHtml(i.file) + '">' + E.escapeHtml(i.name) + '</button>').join('');
    S.openSheet('Фон макета / предпросмотра', html, [{ label: 'Закрыть', onClick: S.closeSheet }]);
    const sheetBody = document.getElementById('sheet-body');
    const upBtn = document.getElementById('lb-upload-new');
    if (upBtn) upBtn.onclick = () => S.pickUpload('image/*', 'image:Background', (fname, info) => {
      S.proj.resources.images.Background.push({ id: S.uid('img'), name: (info && info.prettyName) || fname.replace(/\.\w+$/, ''), file: fname });
      applyBgToLayout(fname);
      S.closeSheet();
    });
    sheetBody.querySelectorAll('[data-lb]').forEach((b) => {
      b.onclick = () => { applyBgToLayout(b.dataset.lb); S.closeSheet(); };
    });
  };

  function applyBgToLayout(file) {
    const lay = laySt.layout; if (!lay) return;
    pushLayUndo();
    laySt.previewBg = file;
    lay.previewBg = file;
    const bgEl = (lay.elements || []).find((e) => e.id === 'et_bg' || (e.type === 'image' && String(e.name || '').toLowerCase().includes('background')));
    if (bgEl) { bgEl.src = file; bgEl.objectFit = 'cover'; }
    markTitleCustomActive(lay);
    if (lay.id === 'lay_title' && file) S.proj.meta.cover = file;
    S.persistProject(true);
    renderLayoutEditor();
    S.toast(file ? 'Фон макета обновлён' : 'Фон очищен');
  }

  document.getElementById('lay-meta-btn').onclick = () => {
    const l = laySt.layout; if (!l) return;
    const used = E.findUsage(S.proj, 'layout', l.id);
    S.openSheet('Свойства макета',
      '<div class="form-stack"><label>Название<input id="lm-nm" type="text" value="' + E.escapeHtml(l.name) + '"></label>' +
      '<label>Тип<select id="lm-tp"><option value="adv">Диалог ADV</option><option value="nvl">Диалог NVL</option><option value="choice">Выбор</option><option value="title">Титульный</option><option value="universal">Универсальный</option><option value="confirm">Подтверждение</option></select></label>' +
      '<label class="toggle-line"><span>Это фрагмент</span><input id="lm-fr" type="checkbox" ' + (l.isFragment ? 'checked' : '') + '></label>' +
      '<label class="toggle-line"><span>Показывать этот макет в игре</span><input id="lm-cr" type="checkbox" ' + (l.useCustomRuntime ? 'checked' : '') + '></label>' +
      '<span class="muted-xs">Где используется: ' + used.length + ' сцен</span></div>', [
      { label: 'Копия', onClick: () => { const c = JSON.parse(JSON.stringify(l)); c.id = S.uid('lay'); c.name += ' (копия)'; S.proj.resources.layouts.push(c); S.persistProject(true); S.closeSheet(); openLayoutEditor(c); } },
      { label: 'Удалить', cls: 'btn-danger', onClick: () => { S.proj.resources.layouts = S.proj.resources.layouts.filter((x) => x.id !== l.id); S.persistProject(true); S.closeSheet(); S.openResView('layouts'); } },
      { label: 'Сохранить', cls: 'btn-solid btn-sm', onClick: () => {
        l.name = document.getElementById('lm-nm').value.trim() || l.name; l.type = document.getElementById('lm-tp').value;
        l.isFragment = document.getElementById('lm-fr').checked; l.useCustomRuntime = document.getElementById('lm-cr').checked;
        document.getElementById('lay-ed-title').textContent = l.name; S.persistProject(true); S.closeSheet();
      }}
    ]);
    document.getElementById('lm-tp').value = l.type || 'universal';
  };

  function openAddLayoutElSheet(targetArr) {
    const types = [
      ['container', 'Контейнер (группа)'], ['panel', 'Панель / прямоугольник'], ['image', 'Изображение'],
      ['button', 'Кнопка (действие)'], ['text', 'Текст'], ['slider', 'Ползунок'],
      ['spritesheet', 'Спрайт-лист'], ['particles', 'Частицы'], ['video', 'Видео'], ['fragment', 'Фрагмент']
    ];
    S.openSheet('Добавить элемент', types.map(([t, l]) => '<button class="act-btn" data-et="' + t + '">' + l + '</button>').join(''), []);
    document.querySelectorAll('#sheet-body [data-et]').forEach((b) => {
      b.onclick = () => {
        pushLayUndo();
        const t = b.dataset.et;
        const rw = (S.proj.meta && S.proj.meta.width) || 1920, rh = (S.proj.meta && S.proj.meta.height) || 1080;
        const ne = {
          id: S.uid('el'), type: t, name: b.textContent.split(' ')[0],
          x: Math.round(rw / 2), y: Math.round(rh / 2),
          wMode: t === 'panel' || t === 'image' ? 'fixed' : 'auto', w: t === 'panel' ? 600 : 320,
          hMode: t === 'panel' || t === 'image' ? 'fixed' : 'auto', h: t === 'panel' ? 180 : 64,
          anchor: 'mc', rotation: 0, opacity: 1,
          bgColor: (t === 'panel' || t === 'button') ? '#262626' : '',
          borderColor: (t === 'panel' || t === 'button') ? '#5E5E5E' : '',
          borderWidth: (t === 'panel' || t === 'button') ? 2 : 0,
          borderRadius: 8, padding: 10,
          text: (t === 'text' || t === 'button') ? b.textContent.split(' ')[0] : '',
          color: '#F0F0F0', fontSize: 32, align: 'center', bold: t === 'button', italic: false, shadow: true,
          action: t === 'button' ? 'start' : 'none', targetSceneId: '',
          src: '', objectFit: t === 'image' ? 'cover' : 'contain', direction: 'column', gap: 10, alignItems: 'center',
          bindSetting: 'textSpeed', visible: true, children: []
        };
        targetArr.push(ne); laySt.selId = ne.id;
        markTitleCustomActive(laySt.layout);
        S.persistProject(true); S.closeSheet(); renderLayoutEditor();
        setLayPane(t === 'text' || t === 'button' || t === 'image' ? 'content' : 'trans');
      };
    });
  }

  document.getElementById('lay-add').onclick = () => laySt.layout && openAddLayoutElSheet(laySt.layout.elements);
  document.getElementById('lay-add-child').onclick = () => {
    const ref = findNodeRef(laySt.selId);
    if (ref && ref.el.type === 'container') { ref.el.children = ref.el.children || []; openAddLayoutElSheet(ref.el.children); }
  };
  document.getElementById('lay-up').onclick = () => {
    const ref = findNodeRef(laySt.selId); if (!ref || ref.idx <= 0) return;
    pushLayUndo(); const t = ref.arr[ref.idx]; ref.arr[ref.idx] = ref.arr[ref.idx - 1]; ref.arr[ref.idx - 1] = t;
    S.persistProject(true); renderLayoutEditor();
  };
  document.getElementById('lay-down').onclick = () => {
    const ref = findNodeRef(laySt.selId); if (!ref || ref.idx >= ref.arr.length - 1) return;
    pushLayUndo(); const t = ref.arr[ref.idx]; ref.arr[ref.idx] = ref.arr[ref.idx + 1]; ref.arr[ref.idx + 1] = t;
    S.persistProject(true); renderLayoutEditor();
  };

  function renderLayoutCanvasOnly() {
    const lay = laySt.layout; if (!lay) return;
    const canvas = document.getElementById('lay-canvas');
    const rw = (S.proj.meta && S.proj.meta.width) || 1920, rh = (S.proj.meta && S.proj.meta.height) || 1080;
    canvas.classList.toggle('portrait', rh > rw);
    // Avoid peeking old previewBg rooftop behind a full-screen image element!
    const useBg = !hasFullBgElement(lay) && laySt.previewBg;
    canvas.style.backgroundImage = useBg ? ('url("' + S.resUrl(laySt.previewBg).replace(/"/g, '%22') + '")') : 'none';
    canvas.innerHTML = '';

    const renderCanvasEl = (el, parentDom) => {
      if (el.visible === false) return;
      const box = document.createElement('div');
      box.className = 'lay-el-box' + (el.id === laySt.selId && laySt.mode === 'edit' ? ' selected' : '') + (laySt.mode === 'preview' ? ' preview-mode' : '');
      const ex = el.x != null ? el.x : rw / 2;
      const ey = el.y != null ? el.y : rh / 2;
      if (parentDom === canvas) {
        box.style.left = (ex / rw * 100) + '%';
        box.style.top = (ey / rh * 100) + '%';
        box.style.transform = 'translate(-50%,-50%) rotate(' + (el.rotation || 0) + 'deg)';
      }
      box.style.width = (el.wMode === 'fixed' && el.w) ? (el.w / rw * 100) + '%' : 'auto';
      box.style.height = (el.hMode === 'fixed' && el.h) ? (el.h / rh * 100) + '%' : 'auto';
      box.style.opacity = String(el.opacity == null ? 1 : el.opacity);
      if (el.bgColor) box.style.backgroundColor = el.bgColor;
      if (el.borderWidth) box.style.border = el.borderWidth + 'px solid ' + (el.borderColor || '#5E5E5E');
      if (el.borderRadius) box.style.borderRadius = el.borderRadius + 'px';
      if (el.padding) box.style.padding = Math.max(2, Math.round(el.padding / 4)) + 'px';

      if (el.type === 'image' && el.src) {
        const fit = el.objectFit || (el.id === 'et_bg' ? 'cover' : 'contain');
        box.innerHTML = '<img src="' + S.resUrl(el.src) + '" style="width:100%;height:100%;object-fit:' + fit + ';pointer-events:none">';
      } else if (el.type === 'container') {
        box.style.display = 'flex';
        box.style.flexDirection = el.direction === 'row' ? 'row' : 'column';
        box.style.gap = Math.max(2, Math.round((el.gap || 8) / 4)) + 'px';
        box.style.alignItems = el.alignItems || 'center';
      } else if (el.type === 'slider') {
        box.innerHTML = '<div style="width:88%;height:4px;background:#666;border-radius:3px;position:relative"><div style="width:10px;height:10px;border-radius:99px;background:#EAEAEA;position:absolute;left:50%;top:-3px"></div></div>';
      } else {
        box.textContent = el.text || el.name;
        if (el.color) box.style.color = el.color;
        if (el.fontSize) box.style.fontSize = Math.max(8, Math.round(el.fontSize / 2.6)) + 'px';
        if (el.bold) box.style.fontWeight = '700';
        if (el.italic) box.style.fontStyle = 'italic';
        if (el.align) box.style.textAlign = el.align;
      }

      if (laySt.mode === 'edit' && parentDom === canvas) {
        let sx = 0, sy = 0, ox = ex, oy = ey, moved = false, beforeSnap = '';
        box.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); laySt.selId = el.id;
          sx = e.clientX; sy = e.clientY; ox = ex; oy = ey; moved = false;
          beforeSnap = JSON.stringify(laySt.layout);
          box.setPointerCapture(e.pointerId);
        });
        box.addEventListener('pointermove', (e) => {
          if (!box.hasPointerCapture(e.pointerId)) return;
          const cr = canvas.getBoundingClientRect();
          const dx = (e.clientX - sx) / cr.width * rw;
          const dy = (e.clientY - sy) / cr.height * rh;
          if (Math.hypot(e.clientX - sx, e.clientY - sy) > 4) moved = true;
          if (moved) {
            const snap = document.getElementById('lay-snap').checked;
            let nx = ox + dx, ny = oy + dy;
            if (snap) { nx = Math.round(nx / 10) * 10; ny = Math.round(ny / 10) * 10; }
            el.x = Math.max(0, Math.min(rw, Math.round(nx)));
            el.y = Math.max(0, Math.min(rh, Math.round(ny)));
            box.style.left = (el.x / rw * 100) + '%'; box.style.top = (el.y / rh * 100) + '%';
          }
        });
        box.addEventListener('pointerup', () => {
          if (moved) {
            if (beforeSnap) { laySt.undo.push(beforeSnap); if (laySt.undo.length > 30) laySt.undo.shift(); laySt.redo = []; }
            markTitleCustomActive(lay);
            S.persistProject(true);
          }
          renderLayoutEditor();
        });
      }
      parentDom.appendChild(box);
      (el.children || []).forEach((ch) => renderCanvasEl(ch, box));
    };
    lay.elements.forEach((el) => renderCanvasEl(el, canvas));
  }

  function renderLayoutTreeOnly() {
    const lay = laySt.layout; if (!lay) return;
    const tree = document.getElementById('lay-tree');
    tree.innerHTML = '';
    const flat = flattenTree(lay.elements, 0);
    document.getElementById('lay-el-count').textContent = '(' + flat.length + ')';

    const refSel = findNodeRef(laySt.selId);
    document.getElementById('lay-sel-hint').textContent = refSel ? ('Выбран: ' + refSel.el.name) : 'Выбери элемент';
    document.getElementById('lay-add-child').classList.toggle('hidden', !(refSel && refSel.el.type === 'container'));

    flat.forEach(({ el, depth, arr, idx }) => {
      const row = document.createElement('div');
      row.className = 'lay-node' + (el.id === laySt.selId ? ' active' : '');
      row.style.paddingLeft = (10 + depth * 16) + 'px';
      row.innerHTML = '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + E.escapeHtml(el.name) + ' <small class="muted-xs">(' + el.type + ')</small></span>' +
        '<div class="row-gap">' +
        '<button class="ic-btn-plain" data-edit="1" title="Редактировать">✎</button>' +
        '<button class="ic-btn-plain" data-eye="1" title="Видимость">' + (el.visible === false ? '◌' : '◉') + '</button>' +
        '<button class="ic-btn-plain" data-dup="1" title="Копия">⧉</button>' +
        '<button class="ic-btn-plain" data-del="1" title="Удалить">✕</button></div>';
      row.onclick = () => { laySt.selId = el.id; renderLayoutCanvasOnly(); renderLayoutTreeOnly(); };
      row.querySelector('[data-edit]').onclick = (e) => { e.stopPropagation(); laySt.selId = el.id; setLayPane(el.type === 'text' || el.type === 'button' || el.type === 'image' ? 'content' : 'trans'); renderLayoutCanvasOnly(); };
      row.querySelector('[data-eye]').onclick = (e) => { e.stopPropagation(); pushLayUndo(); el.visible = (el.visible === false); markTitleCustomActive(lay); S.persistProject(true); renderLayoutEditor(); };
      row.querySelector('[data-dup]').onclick = (e) => { e.stopPropagation(); pushLayUndo(); const cp = JSON.parse(JSON.stringify(el)); cp.id = S.uid('el'); cp.name += ' (коп.)'; cp.x = (el.x != null ? el.x : 960) + 30; arr.splice(idx + 1, 0, cp); laySt.selId = cp.id; markTitleCustomActive(lay); S.persistProject(true); renderLayoutEditor(); };
      row.querySelector('[data-del]').onclick = (e) => { e.stopPropagation(); pushLayUndo(); arr.splice(idx, 1); if (laySt.selId === el.id) laySt.selId = null; markTitleCustomActive(lay); S.persistProject(true); renderLayoutEditor(); };
      tree.appendChild(row);
    });
  }

  function renderLayoutInspectorOnly() {
    const lay = laySt.layout; if (!lay) return;
    const insp = document.getElementById('lay-inspector');
    if (laySt.pane === 'tree') return;
    const ref = findNodeRef(laySt.selId);
    if (!ref) { insp.innerHTML = '<div class="muted" style="padding:18px;text-align:center">Сначала выбери элемент на холсте или во вкладке «Слои».</div>'; return; }
    const cur = ref.el;
    const rw = (S.proj.meta && S.proj.meta.width) || 1920, rh = (S.proj.meta && S.proj.meta.height) || 1080;
    let html = '<div class="row-gap" style="justify-content:space-between"><strong>' + E.escapeHtml(cur.name) + ' <small class="muted-xs">(' + cur.type + ')</small></strong><span class="lay-live-note">● авто-превью</span></div>';

    if (laySt.pane === 'basic') {
      html += '<div class="form-stack">' +
        '<label>Имя элемента<input id="li-nm" type="text" value="' + E.escapeHtml(cur.name) + '"></label>' +
        '<label class="toggle-line"><span>Видим на экране</span><input id="li-vis" type="checkbox" ' + (cur.visible !== false ? 'checked' : '') + '></label>' +
        '<div class="btn-row"><button class="btn-outline btn-sm flex-1" id="li-dup-el">Дублировать</button><button class="btn-danger btn-sm flex-1" id="li-del-el">Удалить</button></div>' +
        '</div>';
    } else if (laySt.pane === 'trans') {
      const anchors = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
      html +=
        '<div class="two-col"><label>Позиция X<input id="li-x" type="number" value="' + (cur.x != null ? cur.x : 0) + '"></label><label>Позиция Y<input id="li-y" type="number" value="' + (cur.y != null ? cur.y : 0) + '"></label></div>' +
        '<div class="two-col"><label>Ширина<select id="li-wm"><option value="auto" ' + (cur.wMode !== 'fixed' ? 'selected' : '') + '>Авто</option><option value="fixed" ' + (cur.wMode === 'fixed' ? 'selected' : '') + '>Фикс.</option></select></label><label>Пикс. (W)<input id="li-w" type="number" value="' + (cur.w || 300) + '"></label></div>' +
        '<div class="two-col"><label>Высота<select id="li-hm"><option value="auto" ' + (cur.hMode !== 'fixed' ? 'selected' : '') + '>Авто</option><option value="fixed" ' + (cur.hMode === 'fixed' ? 'selected' : '') + '>Фикс.</option></select></label><label>Пикс. (H)<input id="li-h" type="number" value="' + (cur.h || 80) + '"></label></div>' +
        '<div class="row-gap" style="justify-content:space-between"><div><span class="lbl">Якорь</span><div class="anchor-grid">' + anchors.map((a) => '<button data-anc="' + a + '" class="' + (cur.anchor === a ? 'active' : '') + '">•</button>').join('') + '</div></div>' +
        '<div class="flex-1 form-stack"><label>Поворот °<input id="li-rot" type="number" value="' + (cur.rotation || 0) + '"></label><label>Прозрачность <b id="li-op-v">' + (cur.opacity == null ? 1 : cur.opacity) + '</b><input id="li-op" type="range" min="0" max="1" step="0.05" value="' + (cur.opacity == null ? 1 : cur.opacity) + '"></label></div></div>' +
        '<div class="btn-row"><button class="btn-outline btn-sm flex-1" id="li-cx">Центр X</button><button class="btn-outline btn-sm flex-1" id="li-cy">Центр Y</button><button class="btn-outline btn-sm flex-1" id="li-full">Весь экран</button></div>';
    } else if (laySt.pane === 'style') {
      const bgHex = /^#[0-9A-Fa-f]{6}$/.test(cur.bgColor || '') ? cur.bgColor : '#1E1E1E';
      const brHex = /^#[0-9A-Fa-f]{6}$/.test(cur.borderColor || '') ? cur.borderColor : '#5E5E5E';
      html +=
        '<div class="row-gap"><span class="muted flex-1">Цвет фона</span><input id="li-bgc" type="color" value="' + bgHex + '"><input id="li-bgt" type="text" placeholder="transparent" value="' + E.escapeHtml(cur.bgColor || '') + '" style="width:118px"><button class="btn-ghost-xs" id="li-bgclr">✕</button></div>' +
        '<div class="row-gap"><span class="muted flex-1">Рамка</span><input id="li-brc" type="color" value="' + brHex + '"><input id="li-brw" type="number" min="0" max="12" value="' + (cur.borderWidth || 0) + '" style="width:68px" placeholder="px"></div>' +
        '<div class="two-col"><label>Скругление (px)<input id="li-rad" type="number" value="' + (cur.borderRadius || 0) + '"></label><label>Отступ padding<input id="li-pad" type="number" value="' + (cur.padding || 0) + '"></label></div>' +
        (cur.type === 'container' ? '<div class="two-col"><label>Направление<select id="li-dir"><option value="column">Колонка</option><option value="row">Ряд</option></select></label><label>Зазор gap (px)<input id="li-gap" type="number" value="' + (cur.gap || 10) + '"></label></div>' : '');
    } else {
      if (cur.type === 'image') {
        const imgs = '<option value="">Нет</option>' + allImageFiles().map((i) => '<option value="' + E.escapeHtml(i.file) + '" ' + (i.file === cur.src ? 'selected' : '') + '>' + E.escapeHtml(i.name) + '</option>').join('');
        html += '<div class="form-stack"><button class="btn-solid btn-sm" id="li-img-up">↑ Загрузить картинку с телефона</button>' +
          '<label>Картинка<select id="li-src">' + imgs + '</select></label>' +
          '<label>Заполнение<select id="li-fit"><option value="cover">cover (на весь блок без полос)</option><option value="contain">contain (целиком)</option><option value="fill">fill (растянуть)</option></select></label></div>';
      } else if (cur.type === 'fragment') {
        const frs = (S.proj.resources.layouts || []).filter((l) => l.id !== lay.id).map((l) => '<option value="' + l.id + '" ' + (l.id === cur.fragmentId ? 'selected' : '') + '>' + E.escapeHtml(l.name) + '</option>').join('');
        html += '<label class="lbl">Фрагмент<select id="li-frag">' + frs + '</select></label>';
      } else if (cur.type === 'particles') {
        const ps = (S.proj.resources.particles || []).map((p) => '<option value="' + p.id + '" ' + (p.id === cur.presetId ? 'selected' : '') + '>' + E.escapeHtml(p.name) + '</option>').join('');
        html += '<label class="lbl">Пресет частиц<select id="li-prp">' + ps + '</select></label>';
      } else if (cur.type === 'spritesheet') {
        const ss = (S.proj.resources.spriteSheets || []).map((s) => '<option value="' + s.id + '" ' + (s.id === cur.sheetId ? 'selected' : '') + '>' + E.escapeHtml(s.name) + '</option>').join('');
        html += '<label class="lbl">Спрайт-лист<select id="li-ss">' + ss + '</select></label>';
      } else if (cur.type === 'video') {
        const vs = (S.proj.resources.videos || []).map((v) => '<option value="' + v.file + '" ' + (v.file === cur.src ? 'selected' : '') + '>' + E.escapeHtml(v.name) + '</option>').join('');
        html += '<label class="lbl">Видеофайл<select id="li-vid">' + vs + '</select></label>';
      } else if (cur.type === 'slider') {
        html += '<label class="lbl">Привязка настройки<select id="li-bind"><option value="textSpeed">Скорость текста</option><option value="musicVol">Громкость музыки</option><option value="sfxVol">Громкость SFX</option><option value="autoDelay">Задержка авто</option></select></label>';
      } else {
        const tss = '<option value="">По умолчанию</option>' + (S.proj.resources.textStyles || []).map((t) => '<option value="' + t.id + '" ' + (t.id === cur.textStyleId ? 'selected' : '') + '>' + E.escapeHtml(t.name) + '</option>').join('');
        const cHex = /^#[0-9A-Fa-f]{6}$/.test(cur.color || '') ? cur.color : '#F0F0F0';
        html += '<div class="form-stack"><label>Текст<input id="li-txt" type="text" value="' + E.escapeHtml(cur.text || '') + '"></label>' +
          '<label>Стиль текста<select id="li-ts">' + tss + '</select></label>' +
          '<div class="three-col"><label>Размер<input id="li-fs" type="number" value="' + (cur.fontSize || 28) + '"></label><label>Цвет<input id="li-cl" type="color" value="' + cHex + '"></label><label>Выравн.<select id="li-al"><option value="left">Лев</option><option value="center">Цен</option><option value="right">Пр</option></select></label></div>' +
          '<div class="two-col"><label class="toggle-line"><span>Жирный</span><input id="li-bd" type="checkbox" ' + (cur.bold ? 'checked' : '') + '></label><label class="toggle-line"><span>Курсив</span><input id="li-itc" type="checkbox" ' + (cur.italic ? 'checked' : '') + '></label></div>' +
          '<label>Действие при нажатии<select id="li-act"><option value="none">Нет</option><option value="start">Начать игру</option><option value="continue">Продолжить</option><option value="load">Загрузить</option><option value="save">Сохранить</option><option value="gallery">Галерея</option><option value="options">Настройки</option><option value="title">Титульный</option><option value="jump">Переход в сцену</option></select></label>' +
          '<label id="li-tgt-wrap" class="' + (cur.action === 'jump' ? '' : 'hidden') + '">Целевая сцена<select id="li-tgt">' + sceneOpts(cur.targetSceneId) + '</select></label></div>';
      }
    }
    html += '<button id="li-apply" class="btn-solid btn-sm">Сохранить макет</button>';
    insp.innerHTML = html;

    const liveCommit = (skipCanvas) => {
      markTitleCustomActive(lay);
      if (!skipCanvas) renderLayoutCanvasOnly();
      scheduleLaySave();
    };

    if (laySt.pane === 'basic') {
      document.getElementById('li-nm').oninput = (e) => { cur.name = e.target.value; renderLayoutTreeOnly(); liveCommit(true); };
      document.getElementById('li-vis').onchange = (e) => { cur.visible = e.target.checked; liveCommit(); };
      document.getElementById('li-dup-el').onclick = () => { pushLayUndo(); const cp = JSON.parse(JSON.stringify(cur)); cp.id = S.uid('el'); cp.name += ' (коп.)'; cp.x = (cur.x != null ? cur.x : 960) + 30; ref.arr.splice(ref.idx + 1, 0, cp); laySt.selId = cp.id; S.persistProject(true); renderLayoutEditor(); };
      document.getElementById('li-del-el').onclick = () => { pushLayUndo(); ref.arr.splice(ref.idx, 1); laySt.selId = null; S.persistProject(true); renderLayoutEditor(); setLayPane('tree'); };
    } else if (laySt.pane === 'trans') {
      insp.querySelectorAll('[data-anc]').forEach((b) => { b.onclick = () => { cur.anchor = b.dataset.anc; insp.querySelectorAll('[data-anc]').forEach((x) => x.classList.toggle('active', x === b)); liveCommit(); }; });
      document.getElementById('li-x').oninput = (e) => { cur.x = +e.target.value || 0; liveCommit(); };
      document.getElementById('li-y').oninput = (e) => { cur.y = +e.target.value || 0; liveCommit(); };
      document.getElementById('li-wm').onchange = (e) => { cur.wMode = e.target.value; liveCommit(); };
      document.getElementById('li-w').oninput = (e) => { cur.w = +e.target.value || 200; liveCommit(); };
      document.getElementById('li-hm').onchange = (e) => { cur.hMode = e.target.value; liveCommit(); };
      document.getElementById('li-h').oninput = (e) => { cur.h = +e.target.value || 60; liveCommit(); };
      document.getElementById('li-rot').oninput = (e) => { cur.rotation = +e.target.value || 0; liveCommit(); };
      document.getElementById('li-op').oninput = (e) => { cur.opacity = +e.target.value; document.getElementById('li-op-v').textContent = cur.opacity; liveCommit(); };
      document.getElementById('li-cx').onclick = () => { cur.x = Math.round(rw / 2); document.getElementById('li-x').value = cur.x; liveCommit(); };
      document.getElementById('li-cy').onclick = () => { cur.y = Math.round(rh / 2); document.getElementById('li-y').value = cur.y; liveCommit(); };
      document.getElementById('li-full').onclick = () => {
        cur.x = Math.round(rw / 2); cur.y = Math.round(rh / 2); cur.wMode = 'fixed'; cur.w = rw; cur.hMode = 'fixed'; cur.h = rh;
        document.getElementById('li-x').value = cur.x; document.getElementById('li-y').value = cur.y;
        document.getElementById('li-wm').value = 'fixed'; document.getElementById('li-w').value = rw;
        document.getElementById('li-hm').value = 'fixed'; document.getElementById('li-h').value = rh;
        liveCommit();
      };
    } else if (laySt.pane === 'style') {
      const bgc = document.getElementById('li-bgc'), bgt = document.getElementById('li-bgt');
      bgc.oninput = () => { bgt.value = bgc.value; cur.bgColor = bgc.value; liveCommit(); };
      bgt.oninput = () => { cur.bgColor = bgt.value.trim(); liveCommit(); };
      document.getElementById('li-bgclr').onclick = () => { bgt.value = ''; cur.bgColor = ''; liveCommit(); };
      document.getElementById('li-brc').oninput = (e) => { cur.borderColor = e.target.value; liveCommit(); };
      document.getElementById('li-brw').oninput = (e) => { cur.borderWidth = +e.target.value || 0; liveCommit(); };
      document.getElementById('li-rad').oninput = (e) => { cur.borderRadius = +e.target.value || 0; liveCommit(); };
      document.getElementById('li-pad').oninput = (e) => { cur.padding = +e.target.value || 0; liveCommit(); };
      if (cur.type === 'container') {
        const ldir = document.getElementById('li-dir'); ldir.value = cur.direction || 'column';
        ldir.onchange = (e) => { cur.direction = e.target.value; liveCommit(); };
        document.getElementById('li-gap').oninput = (e) => { cur.gap = +e.target.value || 8; liveCommit(); };
      }
    } else {
      if (cur.type === 'image') {
        const lfit = document.getElementById('li-fit'); lfit.value = cur.objectFit || (cur.id === 'et_bg' ? 'cover' : 'contain');
        document.getElementById('li-src').onchange = (e) => {
          cur.src = e.target.value;
          if (cur.id === 'et_bg' && lay.id === 'lay_title' && cur.src) S.proj.meta.cover = cur.src;
          liveCommit();
        };
        lfit.onchange = (e) => { cur.objectFit = e.target.value; liveCommit(); };
        document.getElementById('li-img-up').onclick = () => S.pickUpload('image/*', 'image:Background', (fname, info) => {
          S.proj.resources.images.Background.push({ id: S.uid('img'), name: (info && info.prettyName) || fname.replace(/\.\w+$/, ''), file: fname });
          cur.src = fname;
          if (cur.id === 'et_bg') { cur.objectFit = 'cover'; if (lay.id === 'lay_title') S.proj.meta.cover = fname; }
          S.persistProject(true); renderLayoutEditor(); S.toast('Картинка загружена и применена');
        });
      } else if (cur.type === 'fragment') document.getElementById('li-frag').onchange = (e) => { cur.fragmentId = e.target.value; liveCommit(); };
      else if (cur.type === 'particles') document.getElementById('li-prp').onchange = (e) => { cur.presetId = e.target.value; liveCommit(); };
      else if (cur.type === 'spritesheet') document.getElementById('li-ss').onchange = (e) => { cur.sheetId = e.target.value; liveCommit(); };
      else if (cur.type === 'video') document.getElementById('li-vid').onchange = (e) => { cur.src = e.target.value; liveCommit(); };
      else if (cur.type === 'slider') { const b = document.getElementById('li-bind'); b.value = cur.bindSetting || 'textSpeed'; b.onchange = (e) => { cur.bindSetting = e.target.value; liveCommit(); }; }
      else {
        const lal = document.getElementById('li-al'); lal.value = cur.align || 'center';
        const lact = document.getElementById('li-act'); lact.value = cur.action || 'none';
        document.getElementById('li-txt').oninput = (e) => { cur.text = e.target.value; liveCommit(); };
        document.getElementById('li-ts').onchange = (e) => { cur.textStyleId = e.target.value; liveCommit(); };
        document.getElementById('li-fs').oninput = (e) => { cur.fontSize = +e.target.value || 24; liveCommit(); };
        document.getElementById('li-cl').oninput = (e) => { cur.color = e.target.value; liveCommit(); };
        lal.onchange = (e) => { cur.align = e.target.value; liveCommit(); };
        document.getElementById('li-bd').onchange = (e) => { cur.bold = e.target.checked; liveCommit(); };
        document.getElementById('li-itc').onchange = (e) => { cur.italic = e.target.checked; liveCommit(); };
        lact.onchange = (e) => { cur.action = e.target.value; document.getElementById('li-tgt-wrap').classList.toggle('hidden', e.target.value !== 'jump'); liveCommit(true); };
        document.getElementById('li-tgt').onchange = (e) => { cur.targetSceneId = e.target.value; liveCommit(true); };
      }
    }

    document.getElementById('li-apply').onclick = () => {
      pushLayUndo(); markTitleCustomActive(lay); S.persistProject(true); renderLayoutEditor(); S.toast('Макет сохранён');
    };
  }

  function renderLayoutEditor() {
    renderLayoutCanvasOnly();
    renderLayoutTreeOnly();
    renderLayoutInspectorOnly();
  }

  // ===== PUBLICATION =====
  function renderPublishHome() { document.getElementById('pub-panel').innerHTML = ''; openVersionsPanel(); }
  document.getElementById('btn-open-versions').onclick = openVersionsPanel;
  document.getElementById('btn-open-platforms').onclick = openPlatformsPanel;
  document.getElementById('btn-open-l10n').onclick = openL10nPanel;
  document.getElementById('btn-open-runtimes').onclick = openRuntimesPanel;

  function gatherCfg() {
    S.persistProject(true);
    const ap = (S.proj.platforms && S.proj.platforms.android) || {};
    return JSON.stringify({ projectId: S.activeId, title: ap.title || S.proj.meta.title, packageId: ap.packageId || S.proj.meta.packageId || 'com.renpocket.game', version: ap.version || S.proj.meta.version || '1.0.0', orientation: S.proj.meta.orientation || 'landscape', iconPath: S.customIconPath || '', keystorePath: S.customKeystorePath || '' });
  }

  function openVersionsPanel() {
    const p = document.getElementById('pub-panel'); const vs = S.proj.versions || [];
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
    const html = '<div class="export-grid">' +
      '<button class="export-tile" data-exp="android"><svg viewBox="0 0 24 24"><rect x="6" y="7" width="12" height="12" rx="2"/><path d="M8 7a4 4 0 0 1 8 0"/></svg><span>Android APK</span></button>' +
      '<button class="export-tile" data-exp="web"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg><span>Веб / PWA</span></button>' +
      '<button class="export-tile" data-exp="windows"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/></svg><span>Windows</span></button>' +
      '<button class="export-tile" data-exp="macos"><svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/></svg><span>macOS .app</span></button></div>' +
      '<span class="muted-xs" style="text-align:center">iOS (.ipa) и подписанный macOS (.dmg) запускаются в облаке из «Настройки платформ».</span>';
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
      '<label>Package ID<input id="pl-pkg" type="text" value="' + E.escapeHtml(ap.packageId || S.proj.meta.packageId) + '"></label>' +
      '<div class="two-col"><label>Версия<input id="pl-ver" type="text" value="' + E.escapeHtml(ap.version || '1.0.0') + '"></label><label>Ориентация<select id="pl-ori"><option value="landscape">16:9 (гор.)</option><option value="portrait">9:16 (верт.)</option><option value="auto">Авто</option></select></label></div>' +
      '<div class="btn-row"><button id="pl-icon" class="btn-outline flex-1">Иконка</button><button id="pl-ks" class="btn-outline flex-1">Ключ .p12</button></div>' +
      '<div class="lbl" style="margin-top:6px">Облачная сборка GitHub Actions (iOS / macOS / EXE)</div>' +
      '<input id="pl-repo" type="text" placeholder="username/my-repo" value="' + E.escapeHtml(localStorage.getItem('rpv2_gh_repo') || '') + '">' +
      '<input id="pl-tok" type="password" placeholder="GitHub Token (scope: workflow)">' +
      '<div class="btn-row"><button data-cl="ios" class="btn-outline flex-1">iOS</button><button data-cl="macos" class="btn-outline flex-1">macOS</button><button data-cl="windows" class="btn-outline flex-1">EXE</button></div>' +
      '<button id="pl-save" class="btn-solid">Сохранить профиль</button></div>';
    document.getElementById('pl-ori').value = S.proj.meta.orientation || ap.orientation || 'landscape';
    document.getElementById('pl-icon').onclick = () => S.hasBridge ? window.RenPocketBridge.pickExportIcon() : S.toast('Доступно в APK');
    document.getElementById('pl-ks').onclick = () => S.hasBridge ? window.RenPocketBridge.pickKeystore() : S.toast('Доступно в APK');
    document.getElementById('pl-save').onclick = () => {
      const ori = document.getElementById('pl-ori').value;
      S.proj.meta.orientation = ori;
      S.proj.platforms.android = { title: document.getElementById('pl-title').value, packageId: document.getElementById('pl-pkg').value, version: document.getElementById('pl-ver').value, orientation: ori };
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
    p.innerHTML = '<div class="sheet-card form-stack"><h3>Локализация (' + rows.length + ' строк)</h3><span class="muted-xs">Выгружает все реплики и варианты выбора в CSV без потери сцен, фонов и звуков.</span><button id="l10n-exp" class="btn-solid btn-sm">Экспортировать CSV</button></div>';
    document.getElementById('l10n-exp').onclick = () => {
      const csv = 'key,scene,kind,ru,en\n' + rows.map((r) => [r.key, r.scene, r.kind, r.ru, r.en].map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
      if (S.hasBridge) window.RenPocketBridge.shareTextFile('localization.csv', csv, 'text/csv');
      else S.toast('Сформирован CSV (' + rows.length + ' строк)');
    };
  }

  function openRuntimesPanel() {
    if (S.hasBridge) {
      try { JSON.parse(window.RenPocketBridge.getRuntimesStatus()).forEach((it) => { const rt = S.runtimes.find((x) => x.id === it.id); if (rt) { rt.downloaded = it.downloaded; rt.bundled = it.bundled; rt.sizeText = it.sizeText; } }); } catch (_) {}
    }
    const p = document.getElementById('pub-panel');
    p.innerHTML = '<div class="sheet-card form-stack"><h3>Модули экспорта</h3>' + S.runtimes.map((rt) => '<div class="var-card"><div class="var-top"><strong>' + rt.name + '</strong><span class="badge">' + rt.sizeText + '</span></div><span class="muted-xs">' + rt.desc + '</span><div class="btn-row" style="margin-top:6px"><button class="btn-outline btn-sm flex-1" data-rdl="' + rt.id + '">' + (rt.downloaded ? 'Обновить' : 'Скачать') + '</button></div></div>').join('') + '</div>';
    p.querySelectorAll('[data-rdl]').forEach((b) => { b.onclick = () => S.hasBridge ? window.RenPocketBridge.downloadRuntime(b.dataset.rdl) : S.toast('Доступно в Android APK'); });
  }

  window.RPEditor = { renderMapHome, renderMapCanvas, refreshSceneEditor, openLayoutEditor, renderPublishHome, openScene, resetMapPointers: () => mapSt.resetPtrs && mapSt.resetPtrs() };
})();
