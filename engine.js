/* RenPocket Studio v2 — Safe Expression Engine, Graph Auditor & Helpers (zero eval!) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RenPocketEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"' || ch === "'") {
        const q = ch; let s = ''; i++;
        while (i < src.length && src[i] !== q) {
          if (src[i] === '\\' && i + 1 < src.length) { s += src[i + 1]; i += 2; }
          else s += src[i++];
        }
        i++;
        tokens.push({ t: 'S', v: s });
        continue;
      }
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        let num = '';
        while (i < src.length && /[0-9.]/.test(src[i])) num += src[i++];
        tokens.push({ t: 'N', v: num.includes('.') ? parseFloat(num) : parseInt(num, 10) });
        continue;
      }
      const two = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
        tokens.push({ t: 'O', v: two }); i += 2; continue;
      }
      if ('+-*/%()<>!'.includes(ch)) {
        tokens.push({ t: ch === '(' || ch === ')' ? ch : 'O', v: ch }); i++; continue;
      }
      if (/[A-Za-z_\u0400-\u04FF]/.test(ch)) {
        let id = '';
        while (i < src.length && /[A-Za-z0-9_\u0400-\u04FF]/.test(src[i])) id += src[i++];
        if (id === 'true' || id === 'True') tokens.push({ t: 'B', v: true });
        else if (id === 'false' || id === 'False') tokens.push({ t: 'B', v: false });
        else if (['and', 'or', 'not'].includes(id)) tokens.push({ t: 'O', v: id });
        else tokens.push({ t: 'ID', v: id });
        continue;
      }
      i++;
    }
    return tokens;
  }

  function safeEval(expr, scope) {
    const src = String(expr || '').trim();
    if (!src) return null;
    const toks = tokenize(src);
    if (!toks.length) return null;
    let p = 0;
    const pk = () => toks[p];
    const nx = () => toks[p++];

    function orExpr() {
      let l = andExpr();
      while (pk() && pk().t === 'O' && (pk().v === 'or' || pk().v === '||')) {
        nx(); const r = andExpr(); l = Boolean(l) || Boolean(r);
      }
      return l;
    }
    function andExpr() {
      let l = notExpr();
      while (pk() && pk().t === 'O' && (pk().v === 'and' || pk().v === '&&')) {
        nx(); const r = notExpr(); l = Boolean(l) && Boolean(r);
      }
      return l;
    }
    function notExpr() {
      if (pk() && pk().t === 'O' && (pk().v === 'not' || pk().v === '!')) { nx(); return !Boolean(notExpr()); }
      return cmpExpr();
    }
    function cmpExpr() {
      let l = addExpr();
      while (pk() && pk().t === 'O' && ['==', '!=', '<', '<=', '>', '>='].includes(pk().v)) {
        const op = nx().v; const r = addExpr();
        if (op === '==') l = String(l) === String(r) || l === r;
        else if (op === '!=') l = String(l) !== String(r) && l !== r;
        else if (op === '<') l = Number(l) < Number(r);
        else if (op === '<=') l = Number(l) <= Number(r);
        else if (op === '>') l = Number(l) > Number(r);
        else if (op === '>=') l = Number(l) >= Number(r);
      }
      return l;
    }
    function addExpr() {
      let l = mulExpr();
      while (pk() && pk().t === 'O' && (pk().v === '+' || pk().v === '-')) {
        const op = nx().v; const r = mulExpr();
        l = op === '+' ? (typeof l === 'string' || typeof r === 'string' ? String(l) + String(r) : Number(l) + Number(r)) : Number(l) - Number(r);
      }
      return l;
    }
    function mulExpr() {
      let l = unExpr();
      while (pk() && pk().t === 'O' && ['*', '/', '%'].includes(pk().v)) {
        const op = nx().v; const r = Number(unExpr());
        l = op === '*' ? Number(l) * r : (op === '/' ? (r === 0 ? 0 : Number(l) / r) : (r === 0 ? 0 : Number(l) % r));
      }
      return l;
    }
    function unExpr() {
      if (pk() && pk().t === 'O' && (pk().v === '-' || pk().v === '+')) {
        const op = nx().v; const v = Number(unExpr());
        return op === '-' ? -v : v;
      }
      return prim();
    }
    function prim() {
      const tok = nx();
      if (!tok) return null;
      if (tok.t === 'N' || tok.t === 'S' || tok.t === 'B') return tok.v;
      if (tok.t === '(') { const v = orExpr(); if (pk() && pk().t === ')') nx(); return v; }
      if (tok.t === 'ID') return scope && Object.prototype.hasOwnProperty.call(scope, tok.v) ? scope[tok.v] : 0;
      return null;
    }
    try { return orExpr(); } catch (_) { return null; }
  }

  function compareVal(left, op, right) {
    if (op === '==') return String(left) === String(right) || Boolean(left) === (right === true || right === 'true');
    if (op === '!=') return String(left) !== String(right);
    const nl = Number(left), nr = Number(right);
    if (!Number.isNaN(nl) && !Number.isNaN(nr)) {
      if (op === '>') return nl > nr;
      if (op === '>=') return nl >= nr;
      if (op === '<') return nl < nr;
      if (op === '<=') return nl <= nr;
    }
    return false;
  }

  function getVarById(proj, id) {
    return (proj.variables || []).find((v) => v.id === id) || null;
  }

  function formatInlineChips(text, proj) {
    const vars = (proj && proj.variables) || [];
    const safe = escapeHtml(text || '');
    return safe.replace(/\{\{var:([^}]+)\}\}/g, (_, id) => {
      const v = vars.find((x) => x.id === id || x.name === id);
      const label = v ? v.name : id;
      return '<span class="var-chip">' + escapeHtml(label) + '</span>';
    });
  }

  function interpolateText(text, proj, valuesById) {
    const vars = (proj && proj.variables) || [];
    return String(text || '').replace(/\{\{var:([^}]+)\}\}/g, (_, id) => {
      if (valuesById && Object.prototype.hasOwnProperty.call(valuesById, id)) return String(valuesById[id]);
      const v = vars.find((x) => x.id === id || x.name === id);
      if (v && valuesById && Object.prototype.hasOwnProperty.call(valuesById, v.id)) return String(valuesById[v.id]);
      return v ? String(v.defaultValue) : '[' + id + ']';
    });
  }

  function countTotalActions(proj) {
    let n = 0;
    (proj.scenes || []).forEach((sc) => {
      (sc.sections || []).forEach((sec) => {
        (sec.lines || []).forEach((ln) => {
          n += 1 + ((ln.actions || []).length);
        });
      });
    });
    return n;
  }

  function getSceneOutLinks(scene) {
    const links = [];
    if (!scene) return links;
    if (scene.nextSceneId) links.push({ to: scene.nextSceneId, kind: 'flow' });
    (scene.sections || []).forEach((sec) => {
      (sec.lines || []).forEach((ln) => {
        (ln.actions || []).forEach((a) => {
          if (a.type === 'choice') {
            (a.choices || []).forEach((c) => {
              if (c.action === 'jump' && c.sceneId) links.push({ to: c.sceneId, kind: 'choice' });
            });
            if (a.timeoutSceneId) links.push({ to: a.timeoutSceneId, kind: 'choice' });
          } else if (a.type === 'condition') {
            if (a.thenSceneId) links.push({ to: a.thenSceneId, kind: 'cond' });
            if (a.elseSceneId) links.push({ to: a.elseSceneId, kind: 'cond' });
          } else if (a.type === 'random') {
            (a.branches || []).forEach((b) => { if (b.sceneId) links.push({ to: b.sceneId, kind: 'cond' }); });
          } else if (a.type === 'jump' && a.sceneId) {
            links.push({ to: a.sceneId, kind: 'flow' });
          } else if (a.type === 'hotspots') {
            (a.items || []).forEach((h) => { if (h.targetSceneId) links.push({ to: h.targetSceneId, kind: 'choice' }); });
          }
        });
      });
    });
    return links;
  }

  function auditProject(proj) {
    const issues = [];
    const scenes = proj.scenes || [];
    const sceneMap = {};
    scenes.forEach((s) => { sceneMap[s.id] = s; });
    const startId = (sceneMap.sc_splash && 'sc_splash') || (sceneMap.sc_title && 'sc_title') || (scenes[0] && scenes[0].id);

    // Reachability BFS
    const visited = new Set();
    const queue = startId ? [startId] : [];
    while (queue.length) {
      const id = queue.shift();
      if (visited.has(id) || !sceneMap[id]) continue;
      visited.add(id);
      getSceneOutLinks(sceneMap[id]).forEach((lk) => {
        if (!sceneMap[lk.to]) {
          issues.push({ level: 'error', sceneId: id, message: 'Переход на удалённую сцену "' + lk.to + '"' });
        } else if (!visited.has(lk.to)) {
          queue.push(lk.to);
        }
      });
    }

    scenes.forEach((sc) => {
      if (sc.id !== startId && !visited.has(sc.id)) {
        issues.push({ level: 'warn', sceneId: sc.id, message: 'Недостижимая сцена «' + sc.title + '» (нет пути от Старта)' });
      }
      if (sc.type === 'story' && !sc.isEnding) {
        const outs = getSceneOutLinks(sc);
        const hasEndCtrl = (sc.sections || []).some((sec) => (sec.lines || []).some((ln) => (ln.actions || []).some((a) => a.type === 'control' && (a.cmd === 'ending' || a.cmd === 'title'))));
        if (!outs.length && !hasEndCtrl) {
          issues.push({ level: 'warn', sceneId: sc.id, message: 'Тупик в «' + sc.title + '»: нет выхода и не отмечена как концовка' });
        }
      }
      (sc.sections || []).forEach((sec) => {
        (sec.lines || []).forEach((ln) => {
          (ln.actions || []).forEach((a) => {
            if (a.type === 'choice' && (!a.choices || !a.choices.length)) {
              issues.push({ level: 'error', sceneId: sc.id, message: 'Пустой блок «Варианты выбора» в «' + sc.title + '»' });
            }
            if (a.type === 'jump' && a.sceneId === sc.id && !ln.text && sc.sections.length === 1) {
              issues.push({ level: 'error', sceneId: sc.id, message: 'Риск бесконечного цикла в «' + sc.title + '»' });
            }
          });
        });
      });
    });

    return issues;
  }

  function findUsage(proj, kind, id) {
    const out = [];
    (proj.scenes || []).forEach((sc) => {
      let count = 0;
      (sc.sections || []).forEach((sec) => {
        (sec.lines || []).forEach((ln) => {
          if (kind === 'character' && ln.speakerId === id) count++;
          if (kind === 'layout' && (ln.layoutId === id || sc.layoutId === id)) count++;
          if (kind === 'variable' && (ln.text || '').includes('{{var:' + id + '}}')) count++;
          (ln.actions || []).forEach((a) => {
            if (kind === 'character' && a.type === 'char' && a.charId === id) count++;
            if (kind === 'image' && ((a.type === 'bg' && a.file === id) || (a.type === 'char' && a.file === id))) count++;
            if (kind === 'audio' && ((a.type === 'bgm' || a.type === 'sfx' || a.type === 'voice') && a.file === id)) count++;
            if (kind === 'layout' && (a.type === 'choice' && a.layoutId === id)) count++;
            if (kind === 'variable') {
              if (a.varId === id) count++;
              if (a.type === 'choice') {
                (a.choices || []).forEach((c) => {
                  if (c.condVar === id) count++;
                  (c.mutations || []).forEach((m) => { if (m.varId === id) count++; });
                });
              }
            }
          });
        });
      });
      if (kind === 'layout' && sc.layoutId === id && count === 0) count = 1;
      if (count > 0) out.push({ sceneId: sc.id, sceneTitle: sc.title, count });
    });
    return out;
  }

  function extractLocalization(proj) {
    const rows = [];
    (proj.scenes || []).forEach((sc) => {
      (sc.sections || []).forEach((sec) => {
        (sec.lines || []).forEach((ln) => {
          if (ln.text) rows.push({ key: sc.id + ':' + ln.id, scene: sc.title, kind: 'text', ru: ln.text, en: (proj.localization && proj.localization.table && proj.localization.table[sc.id + ':' + ln.id]) || '' });
          (ln.actions || []).forEach((a) => {
            if (a.type === 'choice') {
              (a.choices || []).forEach((c) => {
                rows.push({ key: sc.id + ':' + c.id, scene: sc.title, kind: 'choice', ru: c.text, en: (proj.localization && proj.localization.table && proj.localization.table[sc.id + ':' + c.id]) || '' });
              });
            }
          });
        });
      });
    });
    return rows;
  }

  return {
    escapeHtml, safeEval, compareVal, getVarById, formatInlineChips,
    interpolateText, countTotalActions, getSceneOutLinks, auditProject,
    findUsage, extractLocalization
  };
});
