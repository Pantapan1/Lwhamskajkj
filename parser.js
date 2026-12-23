/* RenPocket mini-Ren'Py Parser & Safe Expression Evaluator (no eval!) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RenPocketParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function tokenizeExpr(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      // Strings
      if (ch === '"' || ch === "'") {
        const q = ch;
        let s = '';
        i++;
        while (i < src.length && src[i] !== q) {
          if (src[i] === '\\' && i + 1 < src.length) {
            const n = src[i + 1];
            if (n === 'n') s += '\n';
            else if (n === 't') s += '\t';
            else s += n;
            i += 2;
          } else {
            s += src[i++];
          }
        }
        if (i >= src.length) throw new Error('Незакрытая строка в выражении');
        i++;
        tokens.push({ type: 'STR', value: s });
        continue;
      }
      // Numbers
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        let num = '';
        while (i < src.length && /[0-9.]/.test(src[i])) num += src[i++];
        const val = num.includes('.') ? parseFloat(num) : parseInt(num, 10);
        if (Number.isNaN(val)) throw new Error('Неверное число: ' + num);
        tokens.push({ type: 'NUM', value: val });
        continue;
      }
      // Multi-char operators
      const two = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
        tokens.push({ type: 'OP', value: two });
        i += 2;
        continue;
      }
      if ('+-*/%()<>!,'.includes(ch)) {
        tokens.push({ type: ch === '(' || ch === ')' || ch === ',' ? ch : 'OP', value: ch });
        i++;
        continue;
      }
      // Identifiers / keywords (supports Cyrillic & underscore)
      if (/[A-Za-z_\u0400-\u04FF]/.test(ch)) {
        let id = '';
        while (i < src.length && /[A-Za-z0-9_\u0400-\u04FF.]/.test(src[i])) id += src[i++];
        if (id === 'True' || id === 'true') tokens.push({ type: 'BOOL', value: true });
        else if (id === 'False' || id === 'false') tokens.push({ type: 'BOOL', value: false });
        else if (id === 'None' || id === 'null') tokens.push({ type: 'NULL', value: null });
        else if (['and', 'or', 'not', 'in'].includes(id)) tokens.push({ type: 'OP', value: id });
        else tokens.push({ type: 'ID', value: id });
        continue;
      }
      throw new Error('Неожиданный символ в выражении: ' + ch);
    }
    return tokens;
  }

  function evalExpression(expr, vars) {
    const scope = vars || {};
    const trimmed = String(expr || '').trim();
    if (!trimmed) return null;
    const tokens = tokenizeExpr(trimmed);
    let pos = 0;

    function peek() { return tokens[pos]; }
    function next() { return tokens[pos++]; }

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().type === 'OP' && (peek().value === 'or' || peek().value === '||')) {
        next();
        const right = parseAnd();
        left = Boolean(left) || Boolean(right);
      }
      return left;
    }

    function parseAnd() {
      let left = parseNot();
      while (peek() && peek().type === 'OP' && (peek().value === 'and' || peek().value === '&&')) {
        next();
        const right = parseNot();
        left = Boolean(left) && Boolean(right);
      }
      return left;
    }

    function parseNot() {
      if (peek() && peek().type === 'OP' && (peek().value === 'not' || peek().value === '!')) {
        next();
        return !Boolean(parseNot());
      }
      return parseCompare();
    }

    function parseCompare() {
      let left = parseAdd();
      while (peek() && peek().type === 'OP') {
        const op = peek().value;
        if (op === 'not' && tokens[pos + 1] && tokens[pos + 1].value === 'in') {
          next(); next();
          const right = parseAdd();
          left = typeof right === 'string' ? !right.includes(String(left)) : false;
          continue;
        }
        if (['==', '!=', '<', '<=', '>', '>=', 'in'].includes(op)) {
          next();
          const right = parseAdd();
          if (op === '==') left = left === right;
          else if (op === '!=') left = left !== right;
          else if (op === '<') left = left < right;
          else if (op === '<=') left = left <= right;
          else if (op === '>') left = left > right;
          else if (op === '>=') left = left >= right;
          else if (op === 'in') left = typeof right === 'string' ? right.includes(String(left)) : false;
        } else {
          break;
        }
      }
      return left;
    }

    function parseAdd() {
      let left = parseMul();
      while (peek() && peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
        const op = next().value;
        const right = parseMul();
        left = op === '+' ? (left + right) : (left - right);
      }
      return left;
    }

    function parseMul() {
      let left = parseUnary();
      while (peek() && peek().type === 'OP' && ['*', '/', '%'].includes(peek().value)) {
        const op = next().value;
        const right = parseUnary();
        if (op === '*') left = left * right;
        else if (op === '/') left = right === 0 ? 0 : left / right;
        else left = right === 0 ? 0 : left % right;
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === 'OP' && (peek().value === '-' || peek().value === '+')) {
        const op = next().value;
        const val = parseUnary();
        return op === '-' ? -Number(val) : +Number(val);
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Неожиданный конец выражения');
      if (tok.type === 'NUM' || tok.type === 'STR' || tok.type === 'BOOL' || tok.type === 'NULL') {
        next();
        return tok.value;
      }
      if (tok.type === '(') {
        next();
        const val = parseOr();
        if (!peek() || peek().type !== ')') throw new Error('Ожидалась закрывающая скобка )');
        next();
        return val;
      }
      if (tok.type === 'ID') {
        next();
        if (peek() && peek().type === '(') {
          next();
          const args = [];
          if (peek() && peek().type !== ')') {
            args.push(parseOr());
            while (peek() && peek().type === ',') {
              next();
              args.push(parseOr());
            }
          }
          if (!peek() || peek().type !== ')') throw new Error('Ожидалась ) после аргументов функции');
          next();
          const fn = tok.value;
          if (fn === 'len') return String(args[0] ?? '').length;
          if (fn === 'int') return parseInt(args[0], 10) || 0;
          if (fn === 'str') return String(args[0] ?? '');
          if (fn === 'abs') return Math.abs(Number(args[0]) || 0);
          if (fn === 'min') return Math.min.apply(null, args.map(Number));
          if (fn === 'max') return Math.max.apply(null, args.map(Number));
          throw new Error('Неподдерживаемая функция: ' + fn);
        }
        return Object.prototype.hasOwnProperty.call(scope, tok.value) ? scope[tok.value] : undefined;
      }
      throw new Error('Неожиданный токен: ' + tok.value);
    }

    const res = parseOr();
    if (pos < tokens.length) throw new Error('Лишний фрагмент в выражении: ' + tokens[pos].value);
    return res;
  }

  function unescapeStr(s) {
    return s
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }

  function parseQuotedPrefix(str) {
    const t = str.trim();
    if (!t || (t[0] !== '"' && t[0] !== "'")) return null;
    const q = t[0];
    let i = 1;
    let out = '';
    while (i < t.length) {
      if (t[i] === '\\' && i + 1 < t.length) {
        out += t[i] + t[i + 1];
        i += 2;
      } else if (t[i] === q) {
        return { value: unescapeStr(out), rest: t.slice(i + 1).trim() };
      } else {
        out += t[i++];
      }
    }
    return { error: 'Незакрытая кавычка в строке' };
  }

  function stripInlineComment(line) {
    let q = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '\\' && q) { i++; continue; }
      if (ch === '"' || ch === "'") {
        q = q === ch ? null : (q ? q : ch);
      } else if (ch === '#' && !q) {
        return line.slice(0, i);
      }
    }
    return line;
  }

  function countIndent(line) {
    let n = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === ' ') n += 1;
      else if (line[i] === '\t') n += 4;
      else break;
    }
    return n;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRichText(text, vars) {
    const interpolated = String(text || '').replace(/\[([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF.]*)\]/g, function (_, name) {
      if (vars && Object.prototype.hasOwnProperty.call(vars, name)) {
        return String(vars[name]);
      }
      return '[' + name + ']';
    });
    let safe = escapeHtml(interpolated);
    safe = safe.replace(/\{b\}/g, '<strong>').replace(/\{\/b\}/g, '</strong>');
    safe = safe.replace(/\{i\}/g, '<em>').replace(/\{\/i\}/g, '</em>');
    safe = safe.replace(/\{u\}/g, '<u>').replace(/\{\/u\}/g, '</u>');
    safe = safe.replace(/\{color=(#[0-9A-Fa-f]{3,8})\}/g, '<span style="color:$1">').replace(/\{\/color\}/g, '</span>');
    safe = safe.replace(/\{size=([0-9]{1,3})\}/g, function (_, sz) {
      const clamped = Math.max(10, Math.min(48, parseInt(sz, 10) || 18));
      return '<span style="font-size:' + clamped + 'px">';
    }).replace(/\{\/size\}/g, '</span>');
    safe = safe.replace(/\n/g, '<br>');
    return safe;
  }

  function parseWithTransition(rest) {
    const m = rest.match(/^(.*?)\s+with\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/);
    if (m) return { body: m[1].trim(), transition: m[2].toLowerCase() };
    return { body: rest.trim(), transition: 'none' };
  }

  function parseScript(source, filename) {
    const file = filename || 'script.rpy';
    const rawLines = String(source || '').replace(/\r\n/g, '\n').split('\n');
    const lines = [];
    for (let i = 0; i < rawLines.length; i++) {
      const clean = stripInlineComment(rawLines[i]);
      if (!clean.trim()) continue;
      lines.push({ lineNo: i + 1, indent: countIndent(clean), text: clean.trim() });
    }

    const errors = [];
    const warnings = [];
    const characters = {};
    const defaults = {};
    const labels = {};
    const rootNodes = [];
    const jumpRefs = [];
    const assetRefs = [];

    function err(lineNo, msg) { errors.push({ file, line: lineNo, message: msg }); }
    function warn(lineNo, msg) { warnings.push({ file, line: lineNo, message: msg }); }

    let idx = 0;

    function parseBlock(minIndent) {
      const body = [];
      while (idx < lines.length) {
        const cur = lines[idx];
        if (cur.indent < minIndent) break;
        const stmt = parseStatement(cur);
        if (stmt) {
          if (Array.isArray(stmt)) stmt.forEach((s) => body.push(s));
          else body.push(stmt);
        }
      }
      return body;
    }

    function parseStatement(cur) {
      const t = cur.text;
      const ln = cur.lineNo;

      // define char
      if (t.startsWith('define ')) {
        idx++;
        const m = t.match(/^define\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*=\s*(.+)$/);
        if (!m) { err(ln, 'Неверный синтаксис define. Пример: define rin = Character("Рин", color="#7CE8FF")'); return null; }
        const id = m[1];
        const rhs = m[2].trim();
        const cm = rhs.match(/^Character\s*\((.*)\)\s*$/);
        if (cm) {
          const argsStr = cm[1].trim();
          let name = null;
          let color = '#E2E8F0';
          if (argsStr.startsWith('None')) {
            name = null;
          } else {
            const qp = parseQuotedPrefix(argsStr);
            if (!qp || qp.error) { err(ln, 'Ошибка имени персонажа в Character(...)'); return null; }
            name = qp.value;
          }
          const colMatch = argsStr.match(/color\s*=\s*["'](#[0-9A-Fa-f]{3,8})["']/);
          if (colMatch) color = colMatch[1];
          characters[id] = { id, name, color };
          return null;
        }
        const qp = parseQuotedPrefix(rhs);
        if (qp && !qp.error && !qp.rest) {
          characters[id] = { id, name: qp.value, color: '#E2E8F0' };
          return null;
        }
        try {
          defaults[id] = evalExpression(rhs, defaults);
        } catch (e) {
          err(ln, 'Ошибка значения в define: ' + e.message);
        }
        return null;
      }

      // default var
      if (t.startsWith('default ')) {
        idx++;
        const m = t.match(/^default\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*=\s*(.+)$/);
        if (!m) { err(ln, 'Неверный синтаксис default. Пример: default trust = 0'); return null; }
        try {
          defaults[m[1]] = evalExpression(m[2], defaults);
        } catch (e) {
          err(ln, 'Ошибка выражения в default: ' + e.message);
        }
        return null;
      }

      // label
      if (t.startsWith('label ')) {
        const m = t.match(/^label\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:$/);
        if (!m) { err(ln, 'У label должно быть имя и двоеточие. Пример: label start:'); idx++; return null; }
        const name = m[1];
        if (labels[name]) warn(ln, 'Повторное объявление label "' + name + '"');
        idx++;
        const block = parseBlock(cur.indent + 1);
        labels[name] = { name, line: ln, body: block };
        return { type: 'label', name, line: ln, body: block };
      }

      // scene
      if (t === 'scene' || t.startsWith('scene ')) {
        idx++;
        const raw = t.slice(5).trim();
        if (!raw) { err(ln, 'Укажите фон после команды scene'); return null; }
        const wt = parseWithTransition(raw);
        if (wt.body !== 'black' && wt.body !== 'white') assetRefs.push({ line: ln, kind: 'bg', name: wt.body });
        return { type: 'scene', line: ln, image: wt.body, transition: wt.transition };
      }

      // show
      if (t.startsWith('show ')) {
        idx++;
        const wt = parseWithTransition(t.slice(5));
        let body = wt.body;
        let position = 'center';
        let alias = null;
        const atM = body.match(/\s+at\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
        if (atM) { position = atM[1].toLowerCase(); body = body.replace(atM[0], '').trim(); }
        const asM = body.match(/\s+as\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\b/);
        if (asM) { alias = asM[1]; body = body.replace(asM[0], '').trim(); }
        const parts = body.split(/\s+/);
        const image = parts.join('_');
        const slot = alias || parts[0].replace(/\.(png|jpg|jpeg|webp)$/i, '');
        assetRefs.push({ line: ln, kind: 'sprite', name: image });
        return { type: 'show', line: ln, image, rawName: body, slot, position, transition: wt.transition };
      }

      // hide
      if (t.startsWith('hide ')) {
        idx++;
        const wt = parseWithTransition(t.slice(5));
        const slot = wt.body.split(/\s+/)[0].replace(/\.(png|jpg|jpeg|webp)$/i, '');
        return { type: 'hide', line: ln, slot, transition: wt.transition };
      }

      // audio
      if (t.startsWith('play ')) {
        idx++;
        const m = t.match(/^play\s+(music|sound|voice)\s+(.+)$/);
        if (!m) { err(ln, 'Используйте: play music "file.mp3" или play sound "sfx.wav"'); return null; }
        const channel = m[1];
        const qp = parseQuotedPrefix(m[2]);
        if (!qp || qp.error) { err(ln, 'Имя аудиофайла должно быть в кавычках'); return null; }
        let fade = 0;
        const fm = qp.rest.match(/fadein\s+([0-9.]+)/);
        if (fm) fade = parseFloat(fm[1]) || 0;
        assetRefs.push({ line: ln, kind: 'audio', name: qp.value });
        return { type: 'play', line: ln, channel, file: qp.value, fade, loop: channel === 'music' && !/\bnoloop\b/.test(qp.rest) };
      }

      if (t.startsWith('stop ')) {
        idx++;
        const m = t.match(/^stop\s+(music|sound|voice)(?:\s+fadeout\s+([0-9.]+))?/);
        if (!m) { err(ln, 'Используйте: stop music [fadeout 1.0]'); return null; }
        return { type: 'stop', line: ln, channel: m[1], fade: parseFloat(m[2] || '0') || 0 };
      }

      if (t.startsWith('voice ')) {
        idx++;
        const qp = parseQuotedPrefix(t.slice(6));
        if (!qp || qp.error) { err(ln, 'Укажите файл voice в кавычках'); return null; }
        assetRefs.push({ line: ln, kind: 'audio', name: qp.value });
        return { type: 'play', line: ln, channel: 'voice', file: qp.value, fade: 0, loop: false };
      }

      // pause
      if (t === 'pause' || t.startsWith('pause ')) {
        idx++;
        const val = t.slice(5).trim();
        return { type: 'pause', line: ln, duration: val ? (parseFloat(val) || 0) : 0 };
      }

      // jump / call / return
      if (t.startsWith('jump ')) {
        idx++;
        const target = t.slice(5).trim();
        if (!target) { err(ln, 'Укажите цель после jump'); return null; }
        jumpRefs.push({ line: ln, target });
        return { type: 'jump', line: ln, target };
      }
      if (t.startsWith('call ')) {
        idx++;
        const target = t.slice(5).trim();
        if (!target) { err(ln, 'Укажите цель после call'); return null; }
        jumpRefs.push({ line: ln, target });
        return { type: 'call', line: ln, target };
      }
      if (t === 'return' || t.startsWith('return ')) {
        idx++;
        return { type: 'return', line: ln };
      }

      // python-like single-line assignment ($ var += 1)
      if (t.startsWith('$')) {
        idx++;
        const expr = t.slice(1).trim();
        const am = expr.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*(\+=|-=|\*=|\/=|=)\s*(.+)$/);
        if (!am) { err(ln, 'Ожидалось присваивание после $. Пример: $ trust += 1'); return null; }
        return { type: 'set', line: ln, varName: am[1], op: am[2], expr: am[3].trim() };
      }

      // centered text
      if (t.startsWith('centered ')) {
        idx++;
        const qp = parseQuotedPrefix(t.slice(9));
        if (!qp || qp.error) { err(ln, 'Ожидался текст в кавычках после centered'); return null; }
        return { type: 'centered', line: ln, text: qp.value };
      }

      // menu
      if (t === 'menu:' || t.startsWith('menu ')) {
        if (!t.endsWith(':')) { err(ln, 'После menu должно стоять двоеточие :'); idx++; return null; }
        idx++;
        const menuIndent = cur.indent;
        let prompt = null;
        const choices = [];
        while (idx < lines.length && lines[idx].indent > menuIndent) {
          const mc = lines[idx];
          const qp = parseQuotedPrefix(mc.text);
          if (!qp || qp.error) {
            err(mc.lineNo, 'Ожидался текст варианта выбора в кавычках внутри menu:');
            idx++;
            continue;
          }
          if (qp.rest === '') {
            // Prompt line inside menu (no colon)
            prompt = qp.value;
            idx++;
            continue;
          }
          if (!qp.rest.endsWith(':')) {
            err(mc.lineNo, 'Вариант выбора должен заканчиваться двоеточием :');
            idx++;
            continue;
          }
          const header = qp.rest.slice(0, -1).trim();
          let condition = null;
          if (header.startsWith('if ')) condition = header.slice(3).trim();
          else if (header !== '') { err(mc.lineNo, 'Непонятное условие у выбора: ' + header); }
          idx++;
          const body = parseBlock(mc.indent + 1);
          choices.push({ line: mc.lineNo, text: qp.value, condition, body });
        }
        if (choices.length === 0) warn(ln, 'Пустой блок menu: без вариантов выбора');
        return { type: 'menu', line: ln, prompt, choices };
      }

      // if / elif / else chain
      if (t.startsWith('if ') && t.endsWith(':')) {
        const branches = [];
        const cond = t.slice(3, -1).trim();
        const baseIndent = cur.indent;
        idx++;
        branches.push({ condition: cond, line: ln, body: parseBlock(baseIndent + 1) });
        while (idx < lines.length && lines[idx].indent === baseIndent) {
          const nxt = lines[idx];
          if (nxt.text.startsWith('elif ') && nxt.text.endsWith(':')) {
            idx++;
            branches.push({ condition: nxt.text.slice(5, -1).trim(), line: nxt.lineNo, body: parseBlock(baseIndent + 1) });
          } else if (nxt.text === 'else:') {
            idx++;
            branches.push({ condition: null, line: nxt.lineNo, body: parseBlock(baseIndent + 1) });
            break;
          } else {
            break;
          }
        }
        return { type: 'if', line: ln, branches };
      }

      if (t.startsWith('elif ') || t === 'else:') {
        err(ln, 'Ветка ' + t.split(' ')[0] + ' без соответствующего if');
        idx++;
        return null;
      }

      // Narrator dialogue: "Text"
      if (t[0] === '"' || t[0] === "'") {
        idx++;
        const qp = parseQuotedPrefix(t);
        if (!qp || qp.error) { err(ln, (qp && qp.error) || 'Ошибка кавычек в реплике'); return null; }
        return { type: 'say', line: ln, speaker: null, text: qp.value };
      }

      // Character dialogue: rin "Text"
      const sm = t.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s+(['"].*)$/);
      if (sm) {
        idx++;
        const qp = parseQuotedPrefix(sm[2]);
        if (!qp || qp.error) { err(ln, (qp && qp.error) || 'Ошибка кавычек в реплике персонажа'); return null; }
        if (!characters[sm[1]]) warn(ln, 'Персонаж "' + sm[1] + '" не объявлен через define — имя будет показано как есть');
        return { type: 'say', line: ln, speaker: sm[1], text: qp.value };
      }

      // Fallback ignore with warning
      idx++;
      warn(ln, 'Неизвестная строка (пропущена): ' + t.slice(0, 60));
      return null;
    }

    while (idx < lines.length) {
      const node = parseStatement(lines[idx]);
      if (node) rootNodes.push(node);
    }

    // Validate jumps/calls
    jumpRefs.forEach((j) => {
      if (!labels[j.target]) {
        errors.push({ file, line: j.line, message: 'Переход на несуществующий label "' + j.target + '"' });
      }
    });

    const labelList = Object.keys(labels);
    const linesCount = rawLines.length;
    return {
      ok: errors.length === 0,
      file,
      characters,
      defaults,
      labels,
      labelList,
      rootNodes,
      assetRefs,
      errors,
      warnings,
      stats: {
        lines: linesCount,
        labels: labelList.length,
        characters: Object.keys(characters).length,
        variables: Object.keys(defaults).length
      }
    };
  }

  return { parseScript, evalExpression, formatRichText, escapeHtml };
});
