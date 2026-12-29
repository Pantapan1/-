(function (global) {
  "use strict";

  // -------------------- Helpers --------------------
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function unescapePyString(s) {
    return s
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\r/g, "")
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, "\\");
  }

  function deepClone(obj) {
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (_) {
      return obj;
    }
  }

  function stripComment(line) {
    let inQuote = null;
    let esc = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === "\\" && inQuote) {
        esc = true;
        continue;
      }
      if ((ch === '"' || ch === "'") && !inQuote) {
        inQuote = ch;
      } else if (ch === inQuote) {
        inQuote = null;
      } else if (ch === "#" && !inQuote) {
        return line.slice(0, i);
      }
    }
    return line;
  }

  function readQuoted(src, startIdx) {
    const q = src[startIdx];
    if (q !== '"' && q !== "'") return null;
    const isTriple = src.slice(startIdx, startIdx + 3) === q + q + q;
    let i = startIdx + (isTriple ? 3 : 1);
    let out = "";
    while (i < src.length) {
      const ch = src[i];
      if (isTriple) {
        if (src.slice(i, i + 3) === q + q + q) {
          return { value: out, end: i + 3 };
        }
        if (ch === "\\" && i + 1 < src.length) {
          out += src[i] + src[i + 1];
          i += 2;
          continue;
        }
        out += ch;
        i++;
      } else {
        if (ch === "\\" && i + 1 < src.length) {
          out += src[i] + src[i + 1];
          i += 2;
          continue;
        }
        if (ch === q) {
          return { value: unescapePyString(out), end: i + 1 };
        }
        out += ch;
        i++;
      }
    }
    return null;
  }

  // -------------------- Safe Python-like Expression Evaluator --------------------
  function tokenizeExpr(expr) {
    const tokens = [];
    let i = 0;
    const s = String(expr || "");
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const q = readQuoted(s, i);
        if (!q) throw new Error("Незакрытая строка в выражении: " + expr);
        tokens.push({ t: "str", v: q.value });
        i = q.end;
        continue;
      }
      if (/\d/.test(ch) || (ch === "." && /\d/.test(s[i + 1] || ""))) {
        let j = i;
        while (j < s.length && /[\d.]/.test(s[j])) j++;
        tokens.push({ t: "num", v: parseFloat(s.slice(i, j)) });
        i = j;
        continue;
      }
      const two = s.slice(i, i + 2);
      if (["==", "!=", "<=", ">=", "//", "**"].indexOf(two) !== -1) {
        tokens.push({ t: "op", v: two });
        i += 2;
        continue;
      }
      if ("+-*/%()[]{},:<>.".indexOf(ch) !== -1) {
        tokens.push({ t: "op", v: ch });
        i++;
        continue;
      }
      if (/[A-Za-z_\u0400-\u04FF]/.test(ch)) {
        let j = i;
        while (j < s.length && /[A-Za-z0-9_\u0400-\u04FF]/.test(s[j])) j++;
        const word = s.slice(i, j);
        tokens.push({ t: "id", v: word });
        i = j;
        continue;
      }
      throw new Error("Неизвестный символ '" + ch + "' в выражении: " + expr);
    }
    return tokens;
  }

  function evalExpr(expr, vars) {
    const trimmed = String(expr || "").trim();
    if (!trimmed) return undefined;
    const tokens = tokenizeExpr(trimmed);
    let pos = 0;

    function peek() { return tokens[pos]; }
    function consume() { return tokens[pos++]; }

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().t === "id" && peek().v === "or") {
        consume();
        const right = parseAnd();
        left = left ? left : right;
      }
      return left;
    }

    function parseAnd() {
      let left = parseNot();
      while (peek() && peek().t === "id" && peek().v === "and") {
        consume();
        const right = parseNot();
        left = left ? right : left;
      }
      return left;
    }

    function parseNot() {
      if (peek() && peek().t === "id" && peek().v === "not") {
        consume();
        return !parseNot();
      }
      return parseCmp();
    }

    function isIn(item, container) {
      if (Array.isArray(container)) return container.indexOf(item) !== -1;
      if (typeof container === "string") return container.indexOf(String(item)) !== -1;
      if (container && typeof container === "object") return Object.prototype.hasOwnProperty.call(container, item);
      return false;
    }

    function parseCmp() {
      let left = parseAdd();
      while (peek()) {
        const tk = peek();
        if (tk.t === "op" && ["==", "!=", "<", "<=", ">", ">="].indexOf(tk.v) !== -1) {
          consume();
          const right = parseAdd();
          if (tk.v === "==") left = left === right;
          else if (tk.v === "!=") left = left !== right;
          else if (tk.v === "<") left = left < right;
          else if (tk.v === "<=") left = left <= right;
          else if (tk.v === ">") left = left > right;
          else if (tk.v === ">=") left = left >= right;
        } else if (tk.t === "id" && tk.v === "in") {
          consume();
          const right = parseAdd();
          left = isIn(left, right);
        } else if (tk.t === "id" && tk.v === "not" && tokens[pos + 1] && tokens[pos + 1].t === "id" && tokens[pos + 1].v === "in") {
          consume();
          consume();
          const right = parseAdd();
          left = !isIn(left, right);
        } else {
          break;
        }
      }
      return left;
    }

    function parseAdd() {
      let left = parseMul();
      while (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = consume().v;
        const right = parseMul();
        left = op === "+" ? (left + right) : (left - right);
      }
      return left;
    }

    function parseMul() {
      let left = parseUnary();
      while (peek() && peek().t === "op" && ["*", "/", "//", "%"].indexOf(peek().v) !== -1) {
        const op = consume().v;
        const right = parseUnary();
        if (op === "*") left = left * right;
        else if (op === "/") left = left / right;
        else if (op === "//") left = Math.floor(left / right);
        else if (op === "%") left = left % right;
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().t === "op" && (peek().v === "-" || peek().v === "+")) {
        const op = consume().v;
        const v = parseUnary();
        return op === "-" ? -v : +v;
      }
      return parsePostfix();
    }

    function parsePostfix() {
      let val = parsePrimary();
      while (peek()) {
        if (peek().t === "op" && peek().v === "[") {
          consume();
          const idx = parseOr();
          if (!peek() || peek().v !== "]") throw new Error("Ожидалась ']'");
          consume();
          val = val != null ? val[idx] : undefined;
        } else if (peek().t === "op" && peek().v === ".") {
          consume();
          const propTok = consume();
          if (!propTok || propTok.t !== "id") throw new Error("Ожидалось имя свойства");
          const prop = propTok.v;
          if (peek() && peek().t === "op" && peek().v === "(") {
            consume();
            const args = [];
            while (peek() && peek().v !== ")") {
              args.push(parseOr());
              if (peek() && peek().v === ",") consume();
            }
            if (!peek() || peek().v !== ")") throw new Error("Ожидалась ')'");
            consume();
            if (typeof val === "string") {
              if (prop === "lower") val = val.toLowerCase();
              else if (prop === "upper") val = val.toUpperCase();
              else if (prop === "strip") val = val.trim();
              else if (prop === "title") val = val.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
              else throw new Error("Метод строки не поддерживается: " + prop);
            } else if (Array.isArray(val)) {
              if (prop === "count") val = val.filter(function (x) { return x === args[0]; }).length;
              else if (prop === "index") val = val.indexOf(args[0]);
              else throw new Error("Метод списка не поддерживается: " + prop);
            } else {
              throw new Error("Нельзя вызвать ." + prop + "()");
            }
          } else {
            val = val != null ? val[prop] : undefined;
          }
        } else {
          break;
        }
      }
      return val;
    }

    function parsePrimary() {
      const tk = peek();
      if (!tk) throw new Error("Неожиданный конец выражения: " + expr);
      if (tk.t === "num" || tk.t === "str") {
        consume();
        return tk.v;
      }
      if (tk.t === "op" && tk.v === "(") {
        consume();
        const v = parseOr();
        if (!peek() || peek().v !== ")") throw new Error("Ожидалась ')'");
        consume();
        return v;
      }
      if (tk.t === "op" && tk.v === "[") {
        consume();
        const arr = [];
        while (peek() && peek().v !== "]") {
          arr.push(parseOr());
          if (peek() && peek().v === ",") consume();
        }
        if (!peek() || peek().v !== "]") throw new Error("Ожидалась ']'");
        consume();
        return arr;
      }
      if (tk.t === "op" && tk.v === "{") {
        consume();
        const obj = {};
        while (peek() && peek().v !== "}") {
          const k = parseOr();
          if (!peek() || peek().v !== ":") throw new Error("Ожидалось ':' в словаре");
          consume();
          obj[k] = parseOr();
          if (peek() && peek().v === ",") consume();
        }
        if (!peek() || peek().v !== "}") throw new Error("Ожидалась '}'");
        consume();
        return obj;
      }
      if (tk.t === "id") {
        consume();
        if (tk.v === "True") return true;
        if (tk.v === "False") return false;
        if (tk.v === "None") return null;
        if (peek() && peek().t === "op" && peek().v === "(") {
          consume();
          const args = [];
          while (peek() && peek().v !== ")") {
            args.push(parseOr());
            if (peek() && peek().v === ",") consume();
          }
          if (!peek() || peek().v !== ")") throw new Error("Ожидалась ')'");
          consume();
          if (tk.v === "len") return args[0] ? args[0].length : 0;
          if (tk.v === "int") return parseInt(args[0], 10) || 0;
          if (tk.v === "float") return parseFloat(args[0]) || 0;
          if (tk.v === "str") return String(args[0] == null ? "" : args[0]);
          if (tk.v === "bool") return Boolean(args[0]);
          if (tk.v === "abs") return Math.abs(Number(args[0]));
          if (tk.v === "min") return Math.min.apply(null, args);
          if (tk.v === "max") return Math.max.apply(null, args);
          if (tk.v === "round") return Math.round(Number(args[0]));
          if (tk.v === "randint") {
            const a = Number(args[0] || 0);
            const b = Number(args[1] || 1);
            return Math.floor(Math.random() * (b - a + 1)) + a;
          }
          throw new Error("Неизвестная функция: " + tk.v);
        }
        return Object.prototype.hasOwnProperty.call(vars, tk.v) ? vars[tk.v] : undefined;
      }
      throw new Error("Неожиданный токен в выражении: " + expr);
    }

    return parseOr();
  }

  function execStatement(stmt, vars) {
    const s = stmt.trim();
    if (!s || s === "pass") return;

    // list.append(x) / list.remove(x) / list.pop()
    const mAppend = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\.(append|remove|pop)\s*\((.*)\)$/);
    if (mAppend) {
      const name = mAppend[1];
      const method = mAppend[2];
      const argStr = mAppend[3].trim();
      if (!Array.isArray(vars[name])) {
        if (method === "append") vars[name] = [];
        else return;
      }
      if (method === "append") vars[name].push(evalExpr(argStr, vars));
      else if (method === "remove") {
        const val = evalExpr(argStr, vars);
        const idx = vars[name].indexOf(val);
        if (idx !== -1) vars[name].splice(idx, 1);
      } else if (method === "pop") {
        vars[name].pop();
      }
      return;
    }

    // Augmented assignment
    const mAug = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|\*=|\/=)\s*(.+)$/);
    if (mAug) {
      const name = mAug[1];
      const op = mAug[2];
      const rhs = evalExpr(mAug[3], vars);
      const cur = vars[name] == null ? 0 : vars[name];
      if (op === "+=") vars[name] = cur + rhs;
      else if (op === "-=") vars[name] = cur - rhs;
      else if (op === "*=") vars[name] = cur * rhs;
      else if (op === "/=") vars[name] = cur / rhs;
      return;
    }

    // Simple assignment
    const mAssign = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
    if (mAssign && !s.startsWith("==") && mAssign[2][0] !== "=") {
      vars[mAssign[1]] = evalExpr(mAssign[2], vars);
      return;
    }

    // Dict/list item assignment: obj["key"] = val
    const mIdx = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\[(.+?)\]\s*=\s*(.+)$/);
    if (mIdx) {
      const name = mIdx[1];
      const key = evalExpr(mIdx[2], vars);
      const val = evalExpr(mIdx[3], vars);
      if (vars[name] && typeof vars[name] === "object") vars[name][key] = val;
      return;
    }

    evalExpr(s, vars);
  }

  // -------------------- Ren'Py Script Parser --------------------
  function parseCharDef(rhs) {
    const m = rhs.match(/^Character\s*\(([\s\S]*)\)$/);
    if (!m) return null;
    const inside = m[1].trim();
    const res = { name: "", color: "#c4b5fd", image: "" };
    if (inside[0] === '"' || inside[0] === "'") {
      const q = readQuoted(inside, 0);
      if (q) res.name = q.value;
    }
    const mColor = inside.match(/(?:who_color|color)\s*=\s*["']([^"']+)["']/);
    if (mColor) res.color = mColor[1];
    const mImg = inside.match(/image\s*=\s*["']([^"']+)["']/);
    if (mImg) res.image = mImg[1];
    return res;
  }

  function splitWithClause(str) {
    const m = str.match(/\s+with\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/);
    if (m) return { head: str.slice(0, m.index).trim(), transition: m[1].toLowerCase() };
    return { head: str.trim(), transition: "none" };
  }

  function parseScriptFiles(fileMap) {
    const characters = {};
    const images = {};
    const defaults = {};
    const config = { name: "", version: "", window_icon: "", menu_bg: "" };
    const labels = {};
    const errors = [];
    const warnings = [];
    const fileNames = Object.keys(fileMap).sort(function (a, b) {
      if (a === "options.rpy") return -1;
      if (b === "options.rpy") return 1;
      if (a === "script.rpy") return -1;
      if (b === "script.rpy") return 1;
      return a.localeCompare(b);
    });

    fileNames.forEach(function (fname) {
      const text = String(fileMap[fname] || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      const rawLines = text.split("\n");
      const lines = rawLines.map(function (raw, idx) {
        const cleaned = stripComment(raw);
        const indent = cleaned.match(/^ */)[0].length;
        return {
          raw: raw,
          text: cleaned.trim(),
          indent: cleaned.indexOf("\t") !== -1 ? cleaned.replace(/\t/g, "    ").match(/^ */)[0].length : indent,
          lineNo: idx + 1,
          file: fname
        };
      });

      function parseBlock(startIdx, minIndent) {
        const stmts = [];
        let i = startIdx;
        while (i < lines.length) {
          const ln = lines[i];
          if (!ln.text) {
            i++;
            continue;
          }
          if (ln.indent < minIndent) break;

          const t = ln.text;

          // label inside file (ends current top-level block)
          if (ln.indent === 0 && /^label\s+/.test(t)) break;

          // Top-level declarations
          if (ln.indent === 0 && /^define\s+/.test(t)) {
            const mDef = t.match(/^define\s+([A-Za-z0-9_.]+)\s*=\s*(.+)$/);
            if (mDef) {
              const key = mDef[1];
              const rhs = mDef[2].trim();
              const ch = parseCharDef(rhs);
              if (ch) {
                characters[key] = ch;
              } else if (key === "config.name") {
                try { config.name = String(evalExpr(rhs, defaults)); } catch (_) {}
              } else if (key === "config.version") {
                try { config.version = String(evalExpr(rhs, defaults)); } catch (_) {}
              } else if (key === "config.window_icon") {
                try { config.window_icon = String(evalExpr(rhs, defaults)); } catch (_) {}
              } else if (key === "gui.main_menu_background") {
                try { config.menu_bg = String(evalExpr(rhs, defaults)); } catch (_) {}
              } else {
                try { defaults[key] = evalExpr(rhs, defaults); } catch (_) { defaults[key] = rhs; }
              }
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Некорректное объявление define: " + t });
            }
            i++;
            continue;
          }

          if (ln.indent === 0 && /^default\s+/.test(t)) {
            const mDef = t.match(/^default\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
            if (mDef) {
              try { defaults[mDef[1]] = evalExpr(mDef[2], defaults); }
              catch (e) { errors.push({ file: fname, line: ln.lineNo, msg: "Ошибка в default: " + e.message }); }
            }
            i++;
            continue;
          }

          if (ln.indent === 0 && /^image\s+/.test(t)) {
            const mImg = t.match(/^image\s+(.+?)\s*=\s*(.+)$/);
            if (mImg) {
              const key = mImg[1].trim().replace(/\s+/g, " ");
              const rhs = mImg[2].trim();
              if (rhs[0] === '"' || rhs[0] === "'") {
                const q = readQuoted(rhs, 0);
                if (q) images[key] = q.value;
              } else {
                images[key] = rhs;
              }
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Некорректное объявление image: " + t });
            }
            i++;
            continue;
          }

          if (/^init\s+python\s*:/.test(t) || /^python\s*:/.test(t)) {
            const baseIndent = ln.indent;
            i++;
            const pyLines = [];
            while (i < lines.length) {
              if (!lines[i].text) { i++; continue; }
              if (lines[i].indent <= baseIndent) break;
              pyLines.push(lines[i].text);
              i++;
            }
            if (/^init\s+python/.test(t)) {
              pyLines.forEach(function (pl) {
                try { execStatement(pl, defaults); } catch (_) {}
              });
            } else {
              stmts.push({ type: "python", lines: pyLines, file: fname, line: ln.lineNo });
            }
            continue;
          }

          if (t === "return") {
            stmts.push({ type: "return", file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (t === "pass") {
            i++;
            continue;
          }

          if (/^\$\s*/.test(t)) {
            stmts.push({ type: "eval", code: t.slice(1).trim(), file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^jump\s+/.test(t)) {
            const target = t.slice(4).trim();
            stmts.push({ type: "jump", target: target, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^call\s+/.test(t)) {
            const target = t.slice(4).trim();
            stmts.push({ type: "call", target: target, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^scene\s+/.test(t)) {
            const sp = splitWithClause(t.slice(5));
            stmts.push({ type: "scene", image: sp.head, transition: sp.transition, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^show\s+/.test(t)) {
            const sp = splitWithClause(t.slice(4));
            let head = sp.head;
            let pos = "";
            const mAt = head.match(/\s+at\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/);
            if (mAt) {
              pos = mAt[1].toLowerCase();
              head = head.slice(0, mAt.index).trim();
            }
            stmts.push({ type: "show", image: head, pos: pos, transition: sp.transition, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^hide\s+/.test(t)) {
            const sp = splitWithClause(t.slice(4));
            stmts.push({ type: "hide", image: sp.head, transition: sp.transition, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^with\s+/.test(t)) {
            stmts.push({ type: "with", transition: t.slice(4).trim().toLowerCase(), file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^(play|queue)\s+(music|sound|voice)\s+/.test(t)) {
            const mAudio = t.match(/^(play|queue)\s+(music|sound|voice)\s+(["'])([^"']+)\3(.*)$/);
            if (mAudio) {
              const tail = mAudio[5] || "";
              const mFade = tail.match(/fadein\s+([\d.]+)/);
              const mVol = tail.match(/volume\s+([\d.]+)/);
              const noloop = /\bnoloop\b/.test(tail);
              const loop = mAudio[2] === "music" ? !noloop : /\bloop\b/.test(tail);
              stmts.push({
                type: "audio",
                action: mAudio[1],
                channel: mAudio[2],
                src: mAudio[4],
                fade: mFade ? parseFloat(mFade[1]) : 0,
                volume: mVol ? parseFloat(mVol[1]) : 1,
                loop: loop,
                file: fname,
                line: ln.lineNo
              });
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Некорректная команда аудио: " + t });
            }
            i++;
            continue;
          }

          if (/^stop\s+(music|sound|voice)/.test(t)) {
            const mStop = t.match(/^stop\s+(music|sound|voice)(?:\s+fadeout\s+([\d.]+))?/);
            stmts.push({
              type: "stop_audio",
              channel: mStop[1],
              fade: mStop[2] ? parseFloat(mStop[2]) : 0,
              file: fname,
              line: ln.lineNo
            });
            i++;
            continue;
          }

          if (/^pause(?:\s+([\d.]+))?$/.test(t)) {
            const mP = t.match(/^pause(?:\s+([\d.]+))?$/);
            stmts.push({ type: "pause", duration: mP[1] ? parseFloat(mP[1]) : null, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^notify\s+/.test(t)) {
            const q = readQuoted(t.slice(6).trim(), 0);
            stmts.push({ type: "notify", text: q ? q.value : t.slice(6).trim(), file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          if (/^centered\s+/.test(t)) {
            const q = readQuoted(t.slice(8).trim(), 0);
            if (q) stmts.push({ type: "centered", text: q.value, file: fname, line: ln.lineNo });
            else errors.push({ file: fname, line: ln.lineNo, msg: "Ожидалась строка после centered" });
            i++;
            continue;
          }

          if (/^menu(?:\s+([A-Za-z_][A-Za-z0-9_]*))?\s*:/.test(t)) {
            const baseIndent = ln.indent;
            i++;
            const choices = [];
            let prompt = null;
            while (i < lines.length) {
              const ml = lines[i];
              if (!ml.text) { i++; continue; }
              if (ml.indent <= baseIndent) break;

              if (ml.text[0] === '"' || ml.text[0] === "'") {
                const q = readQuoted(ml.text, 0);
                if (!q) {
                  errors.push({ file: fname, line: ml.lineNo, msg: "Незакрытая кавычка в варианте menu" });
                  i++;
                  continue;
                }
                const rest = ml.text.slice(q.end).trim();
                if (!rest) {
                  prompt = q.value;
                  i++;
                  continue;
                }
                let cond = null;
                if (rest.endsWith(":")) {
                  const insideRest = rest.slice(0, -1).trim();
                  if (insideRest.startsWith("if ")) {
                    cond = insideRest.slice(3).trim();
                  }
                  const sub = parseBlock(i + 1, ml.indent + 1);
                  choices.push({ text: q.value, cond: cond, body: sub.stmts, line: ml.lineNo });
                  i = sub.nextIdx;
                  continue;
                }
              }
              errors.push({ file: fname, line: ml.lineNo, msg: "Ожидался вариант выбора с двоеточием в menu: " + ml.text });
              i++;
            }
            stmts.push({ type: "menu", prompt: prompt, choices: choices, file: fname, line: ln.lineNo });
            continue;
          }

          if (/^if\s+/.test(t)) {
            if (!t.endsWith(":")) {
              errors.push({ file: fname, line: ln.lineNo, msg: "Пропущено двоеточие ':' в условии if" });
              i++;
              continue;
            }
            const baseIndent = ln.indent;
            const branches = [];
            const cond0 = t.slice(2, -1).trim();
            const sub0 = parseBlock(i + 1, baseIndent + 1);
            branches.push({ cond: cond0, body: sub0.stmts });
            i = sub0.nextIdx;

            while (i < lines.length) {
              while (i < lines.length && !lines[i].text) i++;
              if (i >= lines.length || lines[i].indent !== baseIndent) break;
              const nt = lines[i].text;
              if (/^elif\s+/.test(nt) && nt.endsWith(":")) {
                const sub = parseBlock(i + 1, baseIndent + 1);
                branches.push({ cond: nt.slice(4, -1).trim(), body: sub.stmts });
                i = sub.nextIdx;
              } else if (/^else\s*:/.test(nt)) {
                const sub = parseBlock(i + 1, baseIndent + 1);
                branches.push({ cond: null, body: sub.stmts });
                i = sub.nextIdx;
                break;
              } else {
                break;
              }
            }
            stmts.push({ type: "if", branches: branches, file: fname, line: ln.lineNo });
            continue;
          }

          // Dialogue: narration "text"
          if (t[0] === '"' || t[0] === "'") {
            const q1 = readQuoted(t, 0);
            if (!q1) {
              errors.push({ file: fname, line: ln.lineNo, msg: "Незакрытая строка: " + t });
              i++;
              continue;
            }
            const rest = t.slice(q1.end).trim();
            if (rest && (rest[0] === '"' || rest[0] === "'")) {
              const q2 = readQuoted(rest, 0);
              if (q2) {
                stmts.push({ type: "say", who: q1.value, whoColor: "#c4b5fd", whoImage: "", what: q2.value, file: fname, line: ln.lineNo });
                i++;
                continue;
              }
            }
            stmts.push({ type: "say", who: "", whoColor: "", whoImage: "", what: q1.value, file: fname, line: ln.lineNo });
            i++;
            continue;
          }

          // Dialogue: charVar [expr] "text"
          const mSay = t.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s+([A-Za-z_][A-Za-z0-9_]*))?\s+(["'])/);
          if (mSay) {
            const charKey = mSay[1];
            const exprAttr = mSay[2] || "";
            const qStart = t.indexOf(mSay[3], charKey.length + (exprAttr ? exprAttr.length + 1 : 0));
            const q = readQuoted(t, qStart);
            if (q) {
              const ch = characters[charKey];
              stmts.push({
                type: "say",
                who: ch ? ch.name : charKey,
                whoColor: ch ? ch.color : "#c4b5fd",
                whoImage: ch ? ch.image : "",
                whoExpr: exprAttr,
                what: q.value,
                file: fname,
                line: ln.lineNo
              });
              i++;
              continue;
            }
          }

          // Ignore harmless Ren'Py layout declarations if pasted from desktop Ren'Py
          if (/^(style|screen|transform|window)\b/.test(t)) {
            if (t.endsWith(":")) {
              const bi = ln.indent;
              i++;
              while (i < lines.length && (!lines[i].text || lines[i].indent > bi)) i++;
            } else {
              i++;
            }
            continue;
          }

          errors.push({ file: fname, line: ln.lineNo, msg: "Неизвестная команда: " + t });
          i++;
        }
        return { stmts: stmts, nextIdx: i };
      }

      let i = 0;
      while (i < lines.length) {
        const ln = lines[i];
        if (!ln.text) { i++; continue; }
        if (ln.indent === 0 && /^label\s+/.test(ln.text)) {
          const mLbl = ln.text.match(/^label\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/);
          if (!mLbl) {
            errors.push({ file: fname, line: ln.lineNo, msg: "Ожидалось 'label имя:'" });
            i++;
            continue;
          }
          const sub = parseBlock(i + 1, 1);
          labels[mLbl[1]] = sub.stmts;
          i = sub.nextIdx;
        } else {
          const sub = parseBlock(i, 0);
          i = sub.nextIdx <= i ? i + 1 : sub.nextIdx;
        }
      }
    });

    // Cross-check jump / call labels
    function walkStmts(stmts) {
      stmts.forEach(function (st) {
        if (st.type === "jump" || st.type === "call") {
          if (!Object.prototype.hasOwnProperty.call(labels, st.target)) {
            errors.push({ file: st.file, line: st.line, msg: "Метка не найдена: '" + st.target + "'" });
          }
        } else if (st.type === "menu") {
          st.choices.forEach(function (c) { walkStmts(c.body); });
        } else if (st.type === "if") {
          st.branches.forEach(function (b) { walkStmts(b.body); });
        }
      });
    }
    Object.keys(labels).forEach(function (k) { walkStmts(labels[k]); });
    if (!labels.start) {
      warnings.push({ file: "script.rpy", line: 1, msg: "Не найдена стартовая метка 'label start:'" });
    }

    return {
      characters: characters,
      images: images,
      defaults: defaults,
      config: config,
      labels: labels,
      errors: errors,
      warnings: warnings
    };
  }

  // -------------------- Text Interpolation & Ren'Py Tags --------------------
  function interpolateText(str, vars) {
    return String(str || "").replace(/\[([A-Za-z_][A-Za-z0-9_.\[\]'"]*)\]/g, function (_, expr) {
      try {
        const v = evalExpr(expr, vars);
        return v === undefined ? "" : String(v);
      } catch (_) {
        return "[" + expr + "]";
      }
    });
  }

  function renderRenPyTags(raw) {
    let s = escapeHtml(raw);
    let noWait = false;
    s = s.replace(/\{nw\}/g, function () { noWait = true; return ""; });
    s = s.replace(/\{w(?:=[\d.]+)?\}/g, "");
    s = s.replace(/\{p(?:=[\d.]+)?\}/g, "\n");
    s = s.replace(/\{b\}/g, "<strong>").replace(/\{\/b\}/g, "</strong>");
    s = s.replace(/\{i\}/g, "<em>").replace(/\{\/i\}/g, "</em>");
    s = s.replace(/\{u\}/g, "<u>").replace(/\{\/u\}/g, "</u>");
    s = s.replace(/\{s\}/g, "<s>").replace(/\{\/s\}/g, "</s>");
    s = s.replace(/\{color=(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)\}/g, '<span style="color:$1">');
    s = s.replace(/\{\/color\}/g, "</span>");
    s = s.replace(/\{size=([+-]?\d+)\}/g, function (_, n) {
      const num = parseInt(n, 10);
      if (n[0] === "+" || n[0] === "-") return '<span style="font-size:' + Math.max(60, 100 + num * 6) + '%">';
      return '<span style="font-size:' + Math.max(10, Math.min(64, num)) + 'px">';
    });
    s = s.replace(/\{\/size\}/g, "</span>");
    return { html: s, noWait: noWait };
  }

  // -------------------- Runtime Engine --------------------
  const Engine = {
    project: null,
    parsed: null,
    mediaBase: "",
    state: null,
    history: [],
    rollback: [],
    prefs: { textSpeed: 34, autoDelay: 2200, musicVol: 0.7, sfxVol: 0.85 },
    typingTimer: null,
    autoTimer: null,
    skipTimer: null,
    pauseTimer: null,
    isTyping: false,
    currentPlainText: "",
    currentRenderedHtml: "",
    currentNoWait: false,
    autoMode: false,
    skipMode: false,
    waitingChoice: false,
    waitingClick: false,
    waitingCentered: false,
    savesCache: {},
    isDesktopRunner: false,
    audioMusic: null,
    audioSound: null,
    audioVoice: null,
    el: {},

    cacheDom: function () {
      this.el = {
        stage: document.getElementById("rp-stage"),
        bg: document.getElementById("rp-bg-layer"),
        bgPrev: document.getElementById("rp-bg-prev"),
        chars: document.getElementById("rp-chars-layer"),
        flash: document.getElementById("rp-flash-layer"),
        clickCatch: document.getElementById("rp-click-catch"),
        centered: document.getElementById("rp-centered"),
        centeredText: document.getElementById("rp-centered-text"),
        notify: document.getElementById("rp-notify"),
        choices: document.getElementById("rp-choices"),
        dialogueWrap: document.getElementById("rp-dialogue-wrap"),
        namebox: document.getElementById("rp-namebox"),
        textbox: document.getElementById("rp-textbox"),
        text: document.getElementById("rp-text"),
        ctc: document.getElementById("rp-ctc"),
        mainMenu: document.getElementById("rp-main-menu"),
        mmTitle: document.getElementById("rp-mm-title"),
        mmVersion: document.getElementById("rp-mm-version"),
        mmQuit: document.getElementById("rp-mm-quit"),
        modal: document.getElementById("rp-modal"),
        modalTitle: document.getElementById("rp-modal-title"),
        modalBody: document.getElementById("rp-modal-body"),
        modalClose: document.getElementById("rp-modal-close")
      };
    },

    bindEvents: function () {
      const self = this;
      if (this._bound) return;
      this._bound = true;

      this.el.clickCatch.addEventListener("click", function () { self.advance(); });
      this.el.textbox.addEventListener("click", function (e) {
        if (e.target.closest(".rp-qbtn")) return;
        self.advance();
      });
      this.el.centered.addEventListener("click", function () {
        if (self.waitingCentered) {
          self.waitingCentered = false;
          self.el.centered.classList.remove("visible");
          self.stepLoop();
        }
      });
      this.el.modalClose.addEventListener("click", function () { self.closeModal(); });
      this.el.modal.addEventListener("click", function (e) {
        if (e.target === self.el.modal) self.closeModal();
      });

      document.querySelectorAll(".rp-qbtn").forEach(function (btn) {
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          self.handleQuickAction(btn.getAttribute("data-act"), btn);
        });
      });

      document.querySelectorAll(".rp-mm-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const act = btn.getAttribute("data-mm");
          if (act === "start") self.startGame("");
          else if (act === "load") self.openSaveModal("load");
          else if (act === "prefs") self.openPrefsModal();
          else if (act === "about") self.openAboutModal();
          else if (act === "quit") self.quitDesktop();
        });
      });

      document.addEventListener("keydown", function (e) {
        if (self.el.modal.classList.contains("visible")) {
          if (e.key === "Escape") self.closeModal();
          return;
        }
        if (self.el.mainMenu.classList.contains("visible")) return;
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          self.advance();
        } else if (e.key === "Escape") {
          self.openMainMenu();
        }
      });
    },

    boot: function (project, opts) {
      opts = opts || {};
      this.cacheDom();
      this.bindEvents();
      this.project = project;
      this.mediaBase = project.mediaBase || "";

      const files = project.files || { "script.rpy": 'label start:\n    "Добавьте текст в script.rpy"\n    return\n' };
      this.parsed = parseScriptFiles(files);

      const title = (project.title || this.parsed.config.name || "RenPocket VN").trim();
      const version = (project.version || this.parsed.config.version || "1.0.0").trim();
      document.title = title;
      this.el.mmTitle.textContent = title;
      this.el.mmVersion.textContent = "v" + version;

      this.isDesktopRunner = /^https?:\/\/127\.0\.0\.1:\d+$/.test(location.origin);
      if (this.isDesktopRunner) {
        this.el.mmQuit.style.display = "block";
        setInterval(function () {
          fetch("/__ping", { method: "POST" }).catch(function () {});
        }, 25000);
      }

      this.loadPrefs();
      this.loadSavesStore().then(() => {
        if (this.parsed.errors.length > 0 && opts.autoplay) {
          this.showError(this.formatErrors());
          return;
        }
        this.renderMenuBackground();
        if (opts.autoplay || opts.startLabel) {
          this.startGame(opts.startLabel || "");
        } else {
          this.openMainMenu();
        }
      });
    },

    formatErrors: function () {
      return this.parsed.errors.map(function (e) {
        return e.file + ":" + e.line + " — " + e.msg;
      }).join("\n");
    },

    resolveAssetUrl: function (rawPath) {
      if (!rawPath) return "";
      if (this.project && this.project.dataUrls && this.project.dataUrls[rawPath]) {
        return this.project.dataUrls[rawPath];
      }
      if (/^(data:|https?:|blob:)/.test(rawPath)) return rawPath;
      const clean = rawPath.replace(/^\/+/, "");
      if (this.project && this.project.dataUrls && this.project.dataUrls[clean]) {
        return this.project.dataUrls[clean];
      }
      return this.mediaBase ? (this.mediaBase.replace(/\/+$/, "") + "/" + clean) : clean;
    },

    resolveImageKey: function (key) {
      const norm = String(key || "").trim().replace(/\s+/g, " ");
      if (!norm) return "";
      if (/^#[0-9a-fA-F]{3,8}$/.test(norm)) return norm;
      if (norm === "black") return "#05070d";
      if (norm === "white") return "#f8fafc";
      if (this.parsed.images[norm]) return this.resolveAssetUrl(this.parsed.images[norm]);
      if (norm[0] === '"' || norm[0] === "'") {
        const q = readQuoted(norm, 0);
        if (q) return this.resolveAssetUrl(q.value);
      }
      if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(norm)) {
        return this.resolveAssetUrl(norm);
      }
      // Fallback: try images/<underscore>.png
      const slug = norm.replace(/\s+/g, "_");
      if (this.project && this.project.media) {
        const found = this.project.media.find(function (m) {
          const base = m.split("/").pop().replace(/\.[^.]+$/, "");
          return m === norm || m === "images/" + slug + ".png" || base === slug || base === norm.replace(/\s+/g, "");
        });
        if (found) return this.resolveAssetUrl(found);
      }
      return this.resolveAssetUrl("images/" + slug + ".png");
    },

    renderMenuBackground: function () {
      let bg = this.parsed.config.menu_bg || "";
      if (!bg && this.project && this.project.media) {
        const firstBg = this.project.media.find(function (m) { return /bg/i.test(m) && /\.(png|jpg|jpeg|webp)$/i.test(m); });
        if (firstBg) bg = firstBg;
      }
      if (bg) {
        const url = this.resolveAssetUrl(bg);
        this.el.bg.style.backgroundImage = 'url("' + url + '")';
        this.el.bg.style.backgroundColor = "#090c16";
      } else {
        this.el.bg.style.backgroundImage = "linear-gradient(135deg, #161830 0%, #24194a 55%, #0c2334 100%)";
      }
    },

    resetState: function (startLabel) {
      this.stopAllTimers();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();
      this.history = [];
      this.rollback = [];
      this.waitingChoice = false;
      this.waitingClick = false;
      this.waitingCentered = false;
      this.el.choices.classList.remove("visible");
      this.el.centered.classList.remove("visible");
      const label = startLabel && this.parsed.labels[startLabel] ? startLabel : "start";
      this.state = {
        vars: deepClone(this.parsed.defaults || {}),
        frames: [{ label: label, stmts: this.parsed.labels[label] || [], idx: 0 }],
        bg: "#090c16",
        chars: {},
        music: null,
        lastSay: null
      };
      this.renderChars();
      this.applyBg("#090c16", "none");
    },

    startGame: function (startLabel) {
      if (this.parsed.errors.length > 0 && !this.parsed.labels[startLabel || "start"]) {
        this.showError(this.formatErrors());
        return;
      }
      if (!this.parsed.labels[startLabel || "start"]) {
        const first = Object.keys(this.parsed.labels)[0];
        if (!first) {
          this.showError("В проекте нет ни одной метки 'label start:'.");
          return;
        }
        startLabel = first;
      }
      this.resetState(startLabel);
      this.el.mainMenu.classList.remove("visible");
      this.el.dialogueWrap.classList.add("visible");
      this.stepLoop();
    },

    openMainMenu: function () {
      this.stopAllTimers();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();
      this.el.choices.classList.remove("visible");
      this.el.dialogueWrap.classList.remove("visible");
      this.el.centered.classList.remove("visible");
      this.el.chars.innerHTML = "";
      this.renderMenuBackground();
      this.el.mainMenu.classList.add("visible");
    },

    stopAllTimers: function () {
      clearInterval(this.typingTimer);
      clearTimeout(this.autoTimer);
      clearTimeout(this.skipTimer);
      clearTimeout(this.pauseTimer);
      this.typingTimer = null;
      this.autoTimer = null;
      this.skipTimer = null;
      this.pauseTimer = null;
    },

    snapshotForRollback: function () {
      const snap = {
        vars: deepClone(this.state.vars),
        frames: this.state.frames.map(function (f) { return { stmts: f.stmts, idx: f.idx }; }),
        bg: this.state.bg,
        chars: deepClone(this.state.chars),
        music: this.state.music,
        lastSay: this.state.lastSay ? deepClone(this.state.lastSay) : null
      };
      this.rollback.push(snap);
      if (this.rollback.length > 60) this.rollback.shift();
    },

    doRollback: function () {
      if (this.rollback.length < 2) {
        this.showNotify("Некуда откатываться");
        return;
      }
      this.stopAllTimers();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();
      this.rollback.pop(); // drop current
      const prev = this.rollback.pop();
      this.state.vars = deepClone(prev.vars);
      this.state.frames = prev.frames.map(function (f) { return { stmts: f.stmts, idx: f.idx }; });
      this.state.bg = prev.bg;
      this.state.chars = deepClone(prev.chars);
      this.state.music = prev.music;
      this.applyBg(prev.bg, "none");
      this.renderChars();
      this.el.choices.classList.remove("visible");
      this.waitingChoice = false;
      if (prev.lastSay) {
        this.displaySay(prev.lastSay, true);
      } else {
        this.stepLoop();
      }
    },

    stepLoop: function () {
      if (!this.state) return;
      let guard = 0;
      while (guard++ < 250) {
        if (this.state.frames.length === 0) {
          this.openMainMenu();
          return;
        }
        const top = this.state.frames[this.state.frames.length - 1];
        if (top.idx >= top.stmts.length) {
          this.state.frames.pop();
          continue;
        }
        const st = top.stmts[top.idx++];

        try {
          if (st.type === "eval") {
            execStatement(st.code, this.state.vars);
          } else if (st.type === "python") {
            st.lines.forEach((pl) => execStatement(pl, this.state.vars));
          } else if (st.type === "jump") {
            if (!this.parsed.labels[st.target]) {
              this.showError("Метка не найдена: " + st.target + " (" + st.file + ":" + st.line + ")");
              return;
            }
            this.state.frames = [{ label: st.target, stmts: this.parsed.labels[st.target], idx: 0 }];
          } else if (st.type === "call") {
            if (!this.parsed.labels[st.target]) {
              this.showError("Метка не найдена: " + st.target + " (" + st.file + ":" + st.line + ")");
              return;
            }
            this.state.frames.push({ label: st.target, stmts: this.parsed.labels[st.target], idx: 0 });
          } else if (st.type === "return") {
            this.state.frames.pop();
            if (this.state.frames.length === 0) {
              this.openMainMenu();
              return;
            }
          } else if (st.type === "scene") {
            const bgVal = this.resolveImageKey(st.image);
            this.state.bg = bgVal;
            this.state.chars = {};
            this.applyBg(bgVal, st.transition);
            this.renderChars();
          } else if (st.type === "show") {
            const parts = st.image.split(/\s+/);
            const charTag = parts[0];
            const url = this.resolveImageKey(st.image);
            const prev = this.state.chars[charTag];
            this.state.chars[charTag] = {
              url: url,
              pos: st.pos || (prev ? prev.pos : "center"),
              tag: charTag
            };
            this.renderChars();
            this.triggerTransition(st.transition);
          } else if (st.type === "hide") {
            const charTag = st.image.split(/\s+/)[0];
            delete this.state.chars[charTag];
            this.renderChars();
            this.triggerTransition(st.transition);
          } else if (st.type === "with") {
            this.triggerTransition(st.transition);
          } else if (st.type === "audio") {
            this.playAudio(st);
          } else if (st.type === "stop_audio") {
            this.stopAudio(st.channel);
          } else if (st.type === "notify") {
            this.showNotify(interpolateText(st.text, this.state.vars));
          } else if (st.type === "pause") {
            const dur = st.duration == null ? 0.8 : st.duration;
            if (this.skipMode) continue;
            this.pauseTimer = setTimeout(() => { this.stepLoop(); }, Math.max(50, dur * 1000));
            return;
          } else if (st.type === "centered") {
            const txt = interpolateText(st.text, this.state.vars);
            this.el.centeredText.innerHTML = renderRenPyTags(txt).html;
            this.el.centered.classList.add("visible");
            this.waitingCentered = true;
            if (this.skipMode || this.autoMode) {
              this.autoTimer = setTimeout(() => {
                if (this.waitingCentered) {
                  this.waitingCentered = false;
                  this.el.centered.classList.remove("visible");
                  this.stepLoop();
                }
              }, this.skipMode ? 120 : this.prefs.autoDelay);
            }
            return;
          } else if (st.type === "if") {
            let matched = false;
            for (let b = 0; b < st.branches.length; b++) {
              const br = st.branches[b];
              if (br.cond === null || evalExpr(br.cond, this.state.vars)) {
                this.state.frames.push({ stmts: br.body, idx: 0 });
                matched = true;
                break;
              }
            }
            if (!matched) continue;
          } else if (st.type === "menu") {
            this.skipMode = false;
            this.updateQuickButtons();
            this.showChoices(st);
            return;
          } else if (st.type === "say") {
            this.snapshotForRollback();
            this.state.lastSay = st;
            this.displaySay(st, false);
            return;
          }
        } catch (err) {
          this.showError("Ошибка выполнения (" + (st.file || "") + ":" + (st.line || "?") + "):\n" + err.message);
          return;
        }
      }
      this.showError("Превышен лимит шагов (возможно бесконечный цикл jump без реплик).");
    },

    applyBg: function (val, trans) {
      if (trans === "fade" || trans === "dissolve") {
        this.el.bgPrev.style.backgroundImage = this.el.bg.style.backgroundImage;
        this.el.bgPrev.style.backgroundColor = this.el.bg.style.backgroundColor;
        this.el.bgPrev.style.opacity = "1";
        setTimeout(() => {
          this.el.bgPrev.style.transition = "opacity 0.45s ease";
          this.el.bgPrev.style.opacity = "0";
        }, 20);
      }
      if (!val || /^#/.test(val)) {
        this.el.bg.style.backgroundImage = "none";
        this.el.bg.style.backgroundColor = val || "#090c16";
      } else {
        this.el.bg.style.backgroundImage = 'url("' + val + '")';
        this.el.bg.style.backgroundColor = "#090c16";
      }
      this.triggerTransition(trans);
    },

    triggerTransition: function (trans) {
      if (!trans || trans === "none") return;
      if (trans === "flash") {
        this.el.flash.style.opacity = "0.9";
        setTimeout(() => { this.el.flash.style.opacity = "0"; }, 180);
      } else if (trans === "vpunch" || trans === "hpunch") {
        this.el.stage.classList.remove("anim-vpunch", "anim-hpunch");
        void this.el.stage.offsetWidth;
        this.el.stage.classList.add("anim-" + trans);
      }
    },

    renderChars: function (activeSpeaker) {
      const container = this.el.chars;
      const keys = Object.keys(this.state.chars);
      const existing = {};
      Array.prototype.forEach.call(container.querySelectorAll(".rp-char"), function (el) {
        existing[el.getAttribute("data-tag")] = el;
      });
      Object.keys(existing).forEach(function (k) {
        if (!keys.includes(k)) existing[k].remove();
      });
      keys.forEach((tag) => {
        const info = this.state.chars[tag];
        let img = existing[tag];
        if (!img) {
          img = document.createElement("img");
          img.className = "rp-char";
          img.setAttribute("data-tag", tag);
          img.alt = tag;
          container.appendChild(img);
        }
        if (img.getAttribute("src") !== info.url) img.setAttribute("src", info.url);
        img.className = "rp-char pos-" + (info.pos || "center");
        if (activeSpeaker && activeSpeaker !== tag && keys.length > 1) {
          img.classList.add("dimmed");
        }
      });
    },

    displaySay: function (st, isFromRollback) {
      this.el.dialogueWrap.classList.add("visible");
      this.el.choices.classList.remove("visible");
      this.waitingChoice = false;
      this.waitingClick = true;
      this.el.ctc.classList.remove("visible");

      const who = interpolateText(st.who || "", this.state.vars);
      const rawText = interpolateText(st.what || "", this.state.vars);
      const rendered = renderRenPyTags(rawText);
      this.currentPlainText = rawText.replace(/\{[^}]*\}/g, "");
      this.currentRenderedHtml = rendered.html;
      this.currentNoWait = rendered.noWait;

      if (who) {
        this.el.namebox.textContent = who;
        this.el.namebox.style.color = st.whoColor || "#c4b5fd";
        this.el.namebox.classList.add("visible");
      } else {
        this.el.namebox.classList.remove("visible");
      }

      if (st.whoImage && st.whoExpr) {
        const existing = this.state.chars[st.whoImage];
        const url = this.resolveImageKey(st.whoImage + " " + st.whoExpr);
        if (existing) {
          existing.url = url;
        }
      }
      this.renderChars(st.whoImage || "");

      if (!isFromRollback) {
        this.history.push({ who: who, what: this.currentPlainText });
        if (this.history.length > 120) this.history.shift();
      }

      clearInterval(this.typingTimer);
      clearTimeout(this.autoTimer);

      if (this.skipMode || this.prefs.textSpeed >= 95) {
        this.finishTyping();
        if (this.skipMode) {
          this.skipTimer = setTimeout(() => { this.advance(); }, 95);
        }
        return;
      }

      this.isTyping = true;
      this.el.text.textContent = "";
      let idx = 0;
      const chars = Array.from(this.currentPlainText);
      const delay = Math.max(8, Math.round(68 - this.prefs.textSpeed * 0.65));
      this.typingTimer = setInterval(() => {
        idx++;
        if (idx >= chars.length) {
          this.finishTyping();
        } else {
          this.el.text.textContent = chars.slice(0, idx).join("");
        }
      }, delay);
    },

    finishTyping: function () {
      clearInterval(this.typingTimer);
      this.typingTimer = null;
      this.isTyping = false;
      this.el.text.innerHTML = this.currentRenderedHtml;
      this.el.ctc.classList.add("visible");
      if (this.currentNoWait) {
        this.waitingClick = false;
        this.stepLoop();
        return;
      }
      if (this.autoMode && !this.skipMode) {
        this.autoTimer = setTimeout(() => {
          if (this.waitingClick && !this.waitingChoice) this.advance();
        }, this.prefs.autoDelay);
      }
    },

    advance: function () {
      if (this.el.modal.classList.contains("visible")) return;
      if (this.el.mainMenu.classList.contains("visible")) return;
      if (this.waitingChoice) return;
      if (this.waitingCentered) {
        this.waitingCentered = false;
        this.el.centered.classList.remove("visible");
        this.stepLoop();
        return;
      }
      if (this.isTyping) {
        this.finishTyping();
        return;
      }
      if (this.waitingClick) {
        this.waitingClick = false;
        this.el.ctc.classList.remove("visible");
        this.stepLoop();
      }
    },

    showChoices: function (st) {
      this.waitingChoice = true;
      this.waitingClick = false;
      this.el.choices.innerHTML = "";
      if (st.prompt) {
        const pr = interpolateText(st.prompt, this.state.vars);
        this.el.namebox.classList.remove("visible");
        this.el.text.innerHTML = renderRenPyTags(pr).html;
        this.el.dialogueWrap.classList.add("visible");
      }
      const valid = st.choices.filter((c) => {
        if (!c.cond) return true;
        try { return Boolean(evalExpr(c.cond, this.state.vars)); } catch (_) { return false; }
      });
      valid.forEach((choice) => {
        const btn = document.createElement("button");
        btn.className = "rp-choice-btn";
        btn.innerHTML = renderRenPyTags(interpolateText(choice.text, this.state.vars)).html;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.waitingChoice = false;
          this.el.choices.classList.remove("visible");
          this.history.push({ who: "Выбор", what: interpolateText(choice.text, this.state.vars) });
          this.state.frames.push({ stmts: choice.body, idx: 0 });
          this.stepLoop();
        });
        this.el.choices.appendChild(btn);
      });
      this.el.choices.classList.add("visible");
    },

    playAudio: function (st) {
      const url = this.resolveAssetUrl(st.src);
      try {
        if (st.channel === "music") {
          this.stopAudio("music");
          const a = new Audio(url);
          a.loop = st.loop;
          a.volume = Math.max(0, Math.min(1, st.volume * this.prefs.musicVol));
          a.play().catch(function () {});
          this.audioMusic = a;
          this.state.music = st.src;
        } else if (st.channel === "sound") {
          const a = new Audio(url);
          a.loop = st.loop;
          a.volume = Math.max(0, Math.min(1, st.volume * this.prefs.sfxVol));
          a.play().catch(function () {});
          this.audioSound = a;
        } else if (st.channel === "voice") {
          this.stopAudio("voice");
          const a = new Audio(url);
          a.volume = Math.max(0, Math.min(1, st.volume * this.prefs.sfxVol));
          a.play().catch(function () {});
          this.audioVoice = a;
        }
      } catch (_) {}
    },

    stopAudio: function (ch) {
      if (ch === "music" && this.audioMusic) {
        this.audioMusic.pause();
        this.audioMusic = null;
        if (this.state) this.state.music = null;
      } else if (ch === "sound" && this.audioSound) {
        this.audioSound.pause();
        this.audioSound = null;
      } else if (ch === "voice" && this.audioVoice) {
        this.audioVoice.pause();
        this.audioVoice = null;
      }
    },

    showNotify: function (msg) {
      this.el.notify.textContent = msg;
      this.el.notify.classList.add("visible");
      clearTimeout(this._notifyTimer);
      this._notifyTimer = setTimeout(() => {
        this.el.notify.classList.remove("visible");
      }, 2400);
    },

    updateQuickButtons: function () {
      document.querySelectorAll(".rp-qbtn").forEach((b) => {
        const a = b.getAttribute("data-act");
        b.classList.toggle("active", (a === "auto" && this.autoMode) || (a === "skip" && this.skipMode));
      });
    },

    handleQuickAction: function (act) {
      if (act === "rollback") this.doRollback();
      else if (act === "history") this.openHistoryModal();
      else if (act === "skip") {
        this.skipMode = !this.skipMode;
        if (this.skipMode) this.autoMode = false;
        this.updateQuickButtons();
        if (this.skipMode && !this.waitingChoice) this.advance();
        else clearTimeout(this.skipTimer);
      } else if (act === "auto") {
        this.autoMode = !this.autoMode;
        if (this.autoMode) this.skipMode = false;
        this.updateQuickButtons();
        if (this.autoMode && !this.isTyping && this.waitingClick && !this.waitingChoice) {
          this.autoTimer = setTimeout(() => { this.advance(); }, this.prefs.autoDelay);
        } else {
          clearTimeout(this.autoTimer);
        }
      } else if (act === "qsave") {
        this.saveToSlot("quick");
        this.showNotify("Быстрое сохранение выполнено");
      } else if (act === "qload") {
        if (!this.loadFromSlot("quick")) this.showNotify("Нет быстрого сохранения");
      } else if (act === "save") this.openSaveModal("save");
      else if (act === "load") this.openSaveModal("load");
      else if (act === "prefs") this.openPrefsModal();
      else if (act === "menu") this.openMainMenu();
    },

    // -------------------- Saves & Preferences --------------------
    storageKey: function () {
      return "rnpk_saves_" + ((this.project && this.project.id) || "default");
    },

    loadSavesStore: function () {
      if (global.RenPocketPlayerBridge && typeof global.RenPocketPlayerBridge.loadSaves === "function") {
        try {
          const raw = global.RenPocketPlayerBridge.loadSaves();
          this.savesCache = raw ? JSON.parse(raw) : {};
        } catch (_) { this.savesCache = {}; }
        return Promise.resolve();
      }
      if (this.isDesktopRunner) {
        return fetch("/__save", { cache: "no-store" })
          .then((r) => r.json())
          .then((d) => { this.savesCache = d || {}; })
          .catch(() => { this.savesCache = {}; });
      }
      try {
        const raw = localStorage.getItem(this.storageKey());
        this.savesCache = raw ? JSON.parse(raw) : {};
      } catch (_) { this.savesCache = {}; }
      return Promise.resolve();
    },

    persistSavesStore: function () {
      const json = JSON.stringify(this.savesCache);
      if (global.RenPocketPlayerBridge && typeof global.RenPocketPlayerBridge.saveSaves === "function") {
        try { global.RenPocketPlayerBridge.saveSaves(json); } catch (_) {}
        return;
      }
      if (this.isDesktopRunner) {
        fetch("/__save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: json
        }).catch(function () {});
        return;
      }
      try { localStorage.setItem(this.storageKey(), json); } catch (_) {}
    },

    serializeState: function () {
      // Find nearest label + statement path using top-level frame label
      const top = this.state.frames[0] || { label: "start", idx: 0 };
      return {
        label: top.label || "start",
        idx: Math.max(0, (top.idx || 1) - 1),
        vars: deepClone(this.state.vars),
        bg: this.state.bg,
        chars: deepClone(this.state.chars),
        music: this.state.music,
        lastSay: this.state.lastSay ? deepClone(this.state.lastSay) : null,
        snippet: this.currentPlainText.slice(0, 90),
        time: new Date().toLocaleString("ru-RU")
      };
    },

    saveToSlot: function (slotId) {
      if (!this.state) return;
      this.savesCache[String(slotId)] = this.serializeState();
      this.persistSavesStore();
    },

    loadFromSlot: function (slotId) {
      const data = this.savesCache[String(slotId)];
      if (!data) return false;
      this.stopAllTimers();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();
      const label = this.parsed.labels[data.label] ? data.label : "start";
      const stmts = this.parsed.labels[label] || [];
      this.state = {
        vars: deepClone(data.vars || {}),
        frames: [{ label: label, stmts: stmts, idx: Math.min(data.idx || 0, Math.max(0, stmts.length - 1)) }],
        bg: data.bg || "#090c16",
        chars: deepClone(data.chars || {}),
        music: data.music || null,
        lastSay: data.lastSay || null
      };
      this.el.mainMenu.classList.remove("visible");
      this.el.dialogueWrap.classList.add("visible");
      this.el.choices.classList.remove("visible");
      this.waitingChoice = false;
      this.applyBg(this.state.bg, "none");
      this.renderChars();
      if (data.music) this.playAudio({ channel: "music", src: data.music, loop: true, volume: 1 });
      if (data.lastSay) this.displaySay(data.lastSay, true);
      else this.stepLoop();
      this.closeModal();
      return true;
    },

    loadPrefs: function () {
      try {
        const raw = localStorage.getItem("rnpk_prefs");
        if (raw) Object.assign(this.prefs, JSON.parse(raw));
      } catch (_) {}
    },

    savePrefs: function () {
      try { localStorage.setItem("rnpk_prefs", JSON.stringify(this.prefs)); } catch (_) {}
    },

    // -------------------- Modals --------------------
    openModal: function (title, bodyEl) {
      this.el.modalTitle.textContent = title;
      this.el.modalBody.innerHTML = "";
      if (bodyEl) this.el.modalBody.appendChild(bodyEl);
      this.el.modal.classList.add("visible");
    },

    closeModal: function () {
      this.el.modal.classList.remove("visible");
    },

    openSaveModal: function (mode) {
      const grid = document.createElement("div");
      grid.className = "rp-slot-grid";
      const slots = ["1", "2", "3", "4", "5", "6", "quick"];
      slots.forEach((s) => {
        const data = this.savesCache[s];
        const btn = document.createElement("button");
        btn.className = "rp-slot";
        const label = s === "quick" ? "Быстрый слот" : "Слот " + s;
        btn.innerHTML =
          '<div class="rp-slot-title">' + label + "</div>" +
          '<div class="rp-slot-snippet">' + (data ? escapeHtml(data.snippet || data.label) : "Пусто") + "</div>" +
          '<div class="rp-slot-time">' + (data ? escapeHtml(data.time || "") : "—") + "</div>";
        btn.addEventListener("click", () => {
          if (mode === "save") {
            this.saveToSlot(s);
            this.showNotify("Сохранено в «" + label + "»");
            this.openSaveModal("save");
          } else {
            if (!this.loadFromSlot(s)) this.showNotify("Слот пуст");
          }
        });
        grid.appendChild(btn);
      });
      this.openModal(mode === "save" ? "Сохранить игру" : "Загрузить игру", grid);
    },

    openHistoryModal: function () {
      const wrap = document.createElement("div");
      if (this.history.length === 0) {
        wrap.innerHTML = '<div style="color:#94a3b8;font-size:14px;">История пока пуста.</div>';
      } else {
        this.history.slice().reverse().forEach(function (h) {
          const item = document.createElement("div");
          item.className = "rp-hist-item";
          item.innerHTML = (h.who ? '<div class="rp-hist-who">' + escapeHtml(h.who) + "</div>" : "") +
            '<div class="rp-hist-what">' + escapeHtml(h.what) + "</div>";
          wrap.appendChild(item);
        });
      }
      this.openModal("История диалогов", wrap);
    },

    openPrefsModal: function () {
      const wrap = document.createElement("div");
      const rows = [
        { key: "textSpeed", label: "Скорость текста", min: 10, max: 100, step: 5, val: this.prefs.textSpeed },
        { key: "autoDelay", label: "Задержка авто (мс)", min: 800, max: 5000, step: 200, val: this.prefs.autoDelay },
        { key: "musicVol", label: "Громкость музыки", min: 0, max: 1, step: 0.05, val: this.prefs.musicVol },
        { key: "sfxVol", label: "Громкость звуков", min: 0, max: 1, step: 0.05, val: this.prefs.sfxVol }
      ];
      rows.forEach((r) => {
        const div = document.createElement("div");
        div.className = "rp-pref-row";
        div.innerHTML = "<span>" + r.label + '</span><input type="range" min="' + r.min + '" max="' + r.max + '" step="' + r.step + '" value="' + r.val + '" />';
        const inp = div.querySelector("input");
        inp.addEventListener("input", () => {
          this.prefs[r.key] = parseFloat(inp.value);
          this.savePrefs();
          if (r.key === "musicVol" && this.audioMusic) this.audioMusic.volume = this.prefs.musicVol;
        });
        wrap.appendChild(div);
      });
      this.openModal("Настройки", wrap);
    },

    openAboutModal: function () {
      const div = document.createElement("div");
      div.style.cssText = "font-size:14px;line-height:1.55;color:#cbd5e1;";
      div.innerHTML =
        "<strong style='color:#f8fafc;font-size:16px;'>" + escapeHtml(this.el.mmTitle.textContent) + "</strong><br/>" +
        "Версия: " + escapeHtml(this.el.mmVersion.textContent) + "<br/><br/>" +
        "Собрано в <strong>RenPocket Studio</strong> — мобильном движке визуальных новелл с синтаксисом Ren'Py.";
      this.openModal("Об игре", div);
    },

    showError: function (msg) {
      this.cacheDom();
      const box = document.createElement("div");
      box.className = "rp-err-box";
      box.textContent = String(msg || "Неизвестная ошибка");
      this.openModal("Ошибка скрипта", box);
    },

    quitDesktop: function () {
      fetch("/__quit", { method: "POST" }).catch(function () {});
      setTimeout(function () { window.close(); }, 150);
    }
  };

  global.RenPocketEngine = Engine;
  global.RenPocketParser = { parse: parseScriptFiles };
  global.RenPocketLinter = {
    lint: function (fileMap) {
      const res = parseScriptFiles(fileMap);
      return { errors: res.errors, warnings: res.warnings, labels: Object.keys(res.labels), characters: res.characters, images: res.images };
    }
  };
})(window);
