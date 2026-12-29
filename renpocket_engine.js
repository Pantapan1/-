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

  function isPyTruthy(v) {
    if (v == null || v === false || v === 0 || v === "") return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "object") return Object.keys(v).length > 0;
    return true;
  }

  function stripComment(line) {
    let inQuote = null;
    let esc = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\" && inQuote) { esc = true; continue; }
      if ((ch === '"' || ch === "'") && !inQuote) inQuote = ch;
      else if (ch === inQuote) inQuote = null;
      else if (ch === "#" && !inQuote) return line.slice(0, i);
    }
    return line;
  }

  function readQuoted(src, startIdx) {
    let prefix = "";
    let idx = startIdx;
    if ((src[idx] === "f" || src[idx] === "F" || src[idx] === "ф" || src[idx] === "Ф") &&
        (src[idx + 1] === '"' || src[idx + 1] === "'")) {
      prefix = "f";
      idx++;
    }
    const q = src[idx];
    if (q !== '"' && q !== "'") return null;
    const isTriple = src.slice(idx, idx + 3) === q + q + q;
    let i = idx + (isTriple ? 3 : 1);
    let out = "";
    while (i < src.length) {
      const ch = src[i];
      if (isTriple) {
        if (src.slice(i, i + 3) === q + q + q) {
          return { value: out, end: i + 3, fstring: prefix === "f" };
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
          return { value: unescapePyString(out), end: i + 1, fstring: prefix === "f" };
        }
        out += ch;
        i++;
      }
    }
    return null;
  }

  function splitTopLevelCommas(str) {
    const out = [];
    let buf = "";
    let depth = 0;
    let inQ = null;
    let esc = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (esc) { buf += ch; esc = false; continue; }
      if (ch === "\\" && inQ) { buf += ch; esc = true; continue; }
      if (inQ) {
        buf += ch;
        if (ch === inQ) inQ = null;
        continue;
      }
      if (ch === '"' || ch === "'") { inQ = ch; buf += ch; continue; }
      if (ch === "(" || ch === "[" || ch === "{") { depth++; buf += ch; continue; }
      if (ch === ")" || ch === "]" || ch === "}") { depth--; buf += ch; continue; }
      if (ch === "," && depth === 0) {
        if (buf.trim()) out.push(buf.trim());
        buf = "";
        continue;
      }
      buf += ch;
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function splitTopLevelAssign(str) {
    let depth = 0;
    let inQ = null;
    let esc = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\" && inQ) { esc = true; continue; }
      if (inQ) { if (ch === inQ) inQ = null; continue; }
      if (ch === '"' || ch === "'") { inQ = ch; continue; }
      if (ch === "(" || ch === "[" || ch === "{") { depth++; continue; }
      if (ch === ")" || ch === "]" || ch === "}") { depth--; continue; }
      if (ch === "=" && depth === 0) {
        const prev = str[i - 1] || "";
        const next = str[i + 1] || "";
        if (prev === "!" || prev === "<" || prev === ">" || prev === "=" || next === "=") continue;
        if (prev === "+" || prev === "-" || prev === "*" || prev === "/") {
          return { op: prev + "=", lhs: str.slice(0, i - 1).trim(), rhs: str.slice(i + 1).trim() };
        }
        return { op: "=", lhs: str.slice(0, i).trim(), rhs: str.slice(i + 1).trim() };
      }
    }
    return null;
  }

  // -------------------- Bilingual Lookup Tables --------------------
  const POS_MAP = {
    "left": "left", "слева": "left",
    "center": "center", "центр": "center", "по_центру": "center",
    "truecenter": "truecenter", "точно_по_центру": "truecenter",
    "right": "right", "справа": "right",
    "farleft": "farleft", "далеко_слева": "farleft",
    "farright": "farright", "далеко_справа": "farright",
    "offscreenleft": "offscreenleft", "за_экраном_слева": "offscreenleft",
    "offscreenright": "offscreenright", "за_экраном_справа": "offscreenright"
  };

  const TRANS_MAP = {
    "none": "none", "мгновенно": "none", "нет": "none",
    "fade": "fade", "затемнение": "fade",
    "dissolve": "dissolve", "растворение": "dissolve",
    "flash": "flash", "вспышка": "flash",
    "vpunch": "vpunch", "удар_вверх": "vpunch", "тряска": "vpunch",
    "hpunch": "hpunch", "удар_вбок": "hpunch",
    "moveinleft": "moveinleft", "сдвиг_влево": "moveinleft",
    "moveinright": "moveinright", "сдвиг_вправо": "moveinright",
    "zoomin": "zoomin", "масштаб": "zoomin"
  };

  const CHANNEL_MAP = {
    "music": "music", "музыка": "music",
    "sound": "sound", "звук": "sound",
    "voice": "voice", "голос": "voice",
    "ambient": "ambient", "эмбиент": "ambient",
    "audio": "audio", "аудио": "audio"
  };

  const KW_BOOL_NONE = {
    "True": true, "Истина": true,
    "False": false, "Ложь": false,
    "None": null, "Пусто": null, "Нет": null
  };

  const ATTR_KEY_MAP = {
    "config.name": "name", "настройки.имя": "name", "настройки.название": "name",
    "config.version": "version", "настройки.версия": "version",
    "config.window_icon": "window_icon", "настройки.иконка": "window_icon",
    "gui.main_menu_background": "menu_bg", "интерфейс.фон_меню": "menu_bg",
    "gui.game_menu_background": "game_menu_bg", "интерфейс.фон_меню_игры": "game_menu_bg",
    "gui.accent_color": "accent_color", "интерфейс.цвет_акцента": "accent_color",
    "gui.text_size": "text_size", "интерфейс.размер_текста": "text_size",
    "gui.text_font": "text_font", "интерфейс.шрифт_текста": "text_font",
    "gui.name_text_font": "name_font", "интерфейс.шрифт_имён": "name_font",
    "gui.interface_text_font": "ui_font", "интерфейс.шрифт_интерфейса": "ui_font",
    "gui.textbox_background": "textbox_bg", "интерфейс.фон_диалога": "textbox_bg",
    "gui.say_sfx": "say_sfx", "интерфейс.звук_печати": "say_sfx",
    "gui.blip": "say_sfx", "интерфейс.блип": "say_sfx",
    "gui.textbox_opacity": "textbox_opacity", "интерфейс.прозрачность_окна": "textbox_opacity",
    "gui.hover_color": "hover_color", "интерфейс.цвет_наведения": "hover_color",
    "gui.idle_color": "idle_color", "интерфейс.цвет_неактивного": "idle_color",
    "gui.selected_color": "selected_color", "интерфейс.цвет_выбранного": "selected_color",
    "gui.muted_color": "muted_color", "интерфейс.цвет_трека": "muted_color",
    "gui.name_text_color": "name_color", "интерфейс.цвет_имён": "name_color",
    "gui.about": "about", "настройки.об_игре": "about", "интерфейс.об_игре": "about",
    "gui.text_color": "text_color", "интерфейс.цвет_текста": "text_color",
    "gui.choice_button_text_color": "choice_color", "интерфейс.цвет_выбора": "choice_color",
    "gui.textbox_height": "textbox_height", "интерфейс.высота_окна": "textbox_height",
    "gui.dialogue_width": "dialogue_width", "интерфейс.ширина_текста": "dialogue_width"
  };

  const SCREEN_NODE_MAP = {
    "vbox": "vbox", "вертикаль": "vbox", "колонка": "vbox",
    "hbox": "hbox", "горизонталь": "hbox", "ряд": "hbox",
    "frame": "frame", "рамка": "frame",
    "text": "text", "текст": "text",
    "textbutton": "textbutton", "кнопка_текст": "textbutton", "кнопка": "textbutton",
    "imagebutton": "imagebutton", "кнопка_картинка": "imagebutton",
    "add": "add", "добавить": "add",
    "bar": "bar", "шкала": "bar",
    "timer": "timer", "таймер": "timer",
    "input": "input", "ввод": "input",
    "key": "key", "клавиша": "key",
    "viewport": "viewport", "прокрутка": "viewport",
    "if": "if", "если": "if",
    "elif": "elif", "иначеесли": "elif",
    "else": "else", "иначе": "else",
    "for": "for", "для": "for",
    "null": "null", "пусто": "null", "отступ_блок": "null"
  };

  const SCREEN_PROP_MAP = {
    "spacing": "spacing", "отступ": "spacing",
    "xalign": "xalign", "выравнивание_x": "xalign",
    "yalign": "yalign", "выравнивание_y": "yalign",
    "align": "align", "выравнивание": "align",
    "xpos": "xpos", "позиция_x": "xpos",
    "ypos": "ypos", "позиция_y": "ypos",
    "padding": "padding", "поля": "padding",
    "background": "background", "фон": "background",
    "color": "color", "цвет": "color",
    "size": "size", "размер": "size",
    "action": "action", "действие": "action",
    "value": "value", "значение": "value",
    "range": "range", "максимум": "range",
    "width": "width", "ширина": "width",
    "height": "height", "высота": "height",
    "idle": "idle", "обычная": "idle",
    "hover": "hover", "наведение": "hover",
    "repeat": "repeat", "повтор": "repeat",
    "default": "default", "по_умолчанию": "default",
    "modal": "modal", "модальный": "modal",
    "scrollbars": "scrollbars", "полоса": "scrollbars",
    "max_height": "max_height", "макс_высота": "max_height",
    "zoom": "zoom", "масштаб": "zoom",
    "xzoom": "xzoom", "масштаб_x": "xzoom",
    "yzoom": "yzoom", "масштаб_y": "yzoom",
    "alpha": "alpha", "прозрачность": "alpha",
    "rotate": "rotate", "поворот": "rotate",
    "fit": "fit", "подгонка": "fit",
    "blur": "blur", "размытие": "blur",
    "xflip": "xflip", "отразить_x": "xflip",
    "yflip": "yflip", "отразить_y": "yflip"
  };

  const ATL_PROP_MAP = {
    "alpha": "alpha", "прозрачность": "alpha",
    "zoom": "zoom", "масштаб": "zoom",
    "rotate": "rotate", "поворот": "rotate",
    "xpos": "xpos", "xпозиция": "xpos",
    "ypos": "ypos", "yпозиция": "ypos",
    "xalign": "xalign", "xвыравнивание": "xalign",
    "yalign": "yalign", "yвыравнивание": "yalign",
    "xanchor": "xanchor", "xякорь": "xanchor",
    "yanchor": "yanchor", "yякорь": "yanchor",
    "xoffset": "xoffset", "смещение_x": "xoffset",
    "yoffset": "yoffset", "смещение_y": "yoffset",
    "xzoom": "xzoom", "масштаб_x": "xzoom",
    "yzoom": "yzoom", "масштаб_y": "yzoom",
    "xsize": "xsize", "ширина": "xsize",
    "ysize": "ysize", "высота": "ysize",
    "blur": "blur", "размытие": "blur",
    "fit": "fit", "подгонка": "fit",
    "xflip": "xflip", "отразить_x": "xflip",
    "yflip": "yflip", "отразить_y": "yflip"
  };


  const FIT_MAP = {
    "cover": "cover", "покрытие": "cover",
    "contain": "contain", "вписать": "contain",
    "stretch": "100% 100%", "растянуть": "100% 100%", "fill": "100% 100%",
    "auto": "auto", "исходный": "auto"
  };

  function normFit(v) {
    const k = String(v || "").trim().toLowerCase();
    return FIT_MAP[k] || "";
  }

  function normDim(raw, axisBase) {
    if (raw == null || raw === "") return "";
    const s = String(raw).trim().toLowerCase();
    if (!s || s === "auto" || s === "авто") return "";
    if (s.endsWith("%") || s.endsWith("px") || s.endsWith("vw") || s.endsWith("vh") || s.endsWith("cqw") || s.endsWith("cqh")) return s;
    const n = parseFloat(s);
    if (isNaN(n)) return "";
    if (axisBase && n > 0) return (n / axisBase * 100).toFixed(3) + "%";
    return n + "px";
  }

  function normOffset(raw) {
    if (raw == null || raw === "") return "";
    const s = String(raw).trim().toLowerCase();
    if (s.endsWith("%") || s.endsWith("px")) return s;
    const n = parseFloat(s);
    return isNaN(n) ? "" : (n + "px");
  }

  function hasVisualProps(vp) {
    if (!vp) return false;
    return Object.keys(vp).some(function (k) { return vp[k] !== null && vp[k] !== undefined && vp[k] !== ""; });
  }

  function buildVisualTransform(vp, baseTranslateX) {
    vp = vp || {};
    const parts = [];
    const ox = normOffset(vp.xoffset);
    const oy = normOffset(vp.yoffset);
    if (baseTranslateX) {
      const tx = ox ? ("calc(-50% + " + ox + ")") : "-50%";
      const ty = oy ? oy : "0px";
      parts.push("translate(" + tx + ", " + ty + ")");
    } else if (ox || oy) {
      parts.push("translate(" + (ox || "0px") + ", " + (oy || "0px") + ")");
    }
    const z = vp.zoom != null && vp.zoom !== "" ? parseFloat(vp.zoom) : 1;
    let sx = vp.xzoom != null && vp.xzoom !== "" ? parseFloat(vp.xzoom) : z;
    let sy = vp.yzoom != null && vp.yzoom !== "" ? parseFloat(vp.yzoom) : z;
    if (vp.xflip) sx = -Math.abs(sx || 1);
    if (vp.yflip) sy = -Math.abs(sy || 1);
    if (!isNaN(sx) && !isNaN(sy) && (sx !== 1 || sy !== 1)) {
      parts.push(sx === sy ? ("scale(" + sx + ")") : ("scale(" + sx + ", " + sy + ")"));
    }
    const rot = vp.rotate != null && vp.rotate !== "" ? parseFloat(vp.rotate) : 0;
    if (!isNaN(rot) && rot !== 0) parts.push("rotate(" + rot + "deg)");
    return parts.join(" ");
  }

  function mergeVisualProps(a, b) {
    const out = Object.assign({}, a || {});
    Object.keys(b || {}).forEach(function (k) {
      if (b[k] !== null && b[k] !== undefined && b[k] !== "") out[k] = b[k];
    });
    return out;
  }

  function normPos(p) {
    const k = String(p || "").trim().toLowerCase();
    return POS_MAP[k] || k;
  }

  function normTrans(t) {
    const k = String(t || "").trim().toLowerCase();
    return TRANS_MAP[k] || "none";
  }

  function normChannel(c) {
    const k = String(c || "").trim().toLowerCase();
    return CHANNEL_MAP[k] || k;
  }

  // -------------------- Safe Bilingual Python-like Evaluator --------------------
  function tokenizeExpr(expr) {
    const tokens = [];
    let i = 0;
    const s = String(expr || "");
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if ((ch === "f" || ch === "F" || ch === "ф" || ch === "Ф") && (s[i + 1] === '"' || s[i + 1] === "'")) {
        const q = readQuoted(s, i);
        if (!q) throw new Error("Незакрытая f-строка в выражении: " + expr);
        tokens.push({ t: "fstr", v: q.value });
        i = q.end;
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
        tokens.push({ t: "id", v: s.slice(i, j) });
        i = j;
        continue;
      }
      throw new Error("Неизвестный символ '" + ch + "' в выражении: " + expr);
    }
    return tokens;
  }

  function resolveEnv(env) {
    // env can be plain vars object OR { vars, persistent, renpyApi, functions }
    if (env && env.__isEnv) return env;
    return { __isEnv: true, vars: env || {}, persistent: {}, renpyApi: {}, functions: {} };
  }

  function evalExpr(expr, rawEnv) {
    const env = resolveEnv(rawEnv);
    const trimmed = String(expr || "").trim();
    if (!trimmed) return undefined;
    const tokens = tokenizeExpr(trimmed);
    let pos = 0;

    function peek() { return tokens[pos]; }
    function consume() { return tokens[pos++]; }

    function parseTernary() {
      const first = parseOr();
      if (peek() && peek().t === "id" && (peek().v === "if" || peek().v === "если")) {
        consume();
        const cond = parseOr();
        if (!peek() || peek().t !== "id" || (peek().v !== "else" && peek().v !== "иначе")) {
          throw new Error("Ожидалось 'else' / 'иначе' в тернарном выражении");
        }
        consume();
        const other = parseTernary();
        return isPyTruthy(cond) ? first : other;
      }
      return first;
    }

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().t === "id" && (peek().v === "or" || peek().v === "или")) {
        consume();
        const right = parseAnd();
        left = isPyTruthy(left) ? left : right;
      }
      return left;
    }

    function parseAnd() {
      let left = parseNot();
      while (peek() && peek().t === "id" && (peek().v === "and" || peek().v === "и")) {
        consume();
        const right = parseNot();
        left = isPyTruthy(left) ? right : left;
      }
      return left;
    }

    function parseNot() {
      if (peek() && peek().t === "id" && (peek().v === "not" || peek().v === "не")) {
        consume();
        return !isPyTruthy(parseNot());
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
        } else if (tk.t === "id" && (tk.v === "in" || tk.v === "в_списке" || tk.v === "в")) {
          consume();
          const right = parseAdd();
          left = isIn(left, right);
        } else if (tk.t === "id" && (tk.v === "not" || tk.v === "не") && tokens[pos + 1] &&
                   tokens[pos + 1].t === "id" && (tokens[pos + 1].v === "in" || tokens[pos + 1].v === "в_списке" || tokens[pos + 1].v === "в")) {
          consume(); consume();
          const right = parseAdd();
          left = !isIn(left, right);
        } else if (tk.t === "id" && (tk.v === "is" || tk.v === "это")) {
          consume();
          let neg = false;
          if (peek() && peek().t === "id" && (peek().v === "not" || peek().v === "не")) {
            consume(); neg = true;
          }
          const right = parseAdd();
          left = neg ? (left !== right) : (left === right);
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
        if (op === "+") {
          if (Array.isArray(left) && Array.isArray(right)) left = left.concat(right);
          else left = left + right;
        } else {
          left = left - right;
        }
      }
      return left;
    }

    function parseMul() {
      let left = parseUnary();
      while (peek() && peek().t === "op" && ["*", "/", "//", "%"].indexOf(peek().v) !== -1) {
        const op = consume().v;
        const right = parseUnary();
        if (op === "*") {
          if (typeof left === "string" && typeof right === "number") left = left.repeat(Math.max(0, Math.floor(right)));
          else left = left * right;
        } else if (op === "/") left = left / right;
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
      return parsePower();
    }

    // Right-associative exponentiation **
    function parsePower() {
      let base = parsePostfix();
      if (peek() && peek().t === "op" && peek().v === "**") {
        consume();
        const exp = parseUnary();
        return Math.pow(base, exp);
      }
      return base;
    }

    function applySlice(target, start, end, step) {
      if (target == null) return undefined;
      const len = target.length;
      if (typeof len !== "number") return undefined;
      const st = step == null ? 1 : step;
      if (st === 0) throw new Error("Шаг среза не может быть 0");
      function norm(idx, def) {
        if (idx == null) return def;
        if (idx < 0) idx = len + idx;
        return Math.max(st > 0 ? 0 : -1, Math.min(st > 0 ? len : len - 1, idx));
      }
      const s = norm(start, st > 0 ? 0 : len - 1);
      const e = norm(end, st > 0 ? len : -1);
      const out = [];
      if (st > 0) {
        for (let k = s; k < e; k += st) out.push(target[k]);
      } else {
        for (let k = s; k > e; k += st) out.push(target[k]);
      }
      return typeof target === "string" ? out.join("") : out;
    }

    function parseCallArgs() {
      const args = [];
      const kwargs = {};
      while (peek() && peek().v !== ")") {
        if (peek().t === "id" && tokens[pos + 1] && tokens[pos + 1].t === "op" && tokens[pos + 1].v === "=") {
          const kName = consume().v;
          consume(); // '='
          kwargs[kName] = parseTernary();
        } else {
          args.push(parseTernary());
        }
        if (peek() && peek().v === ",") consume();
      }
      if (!peek() || peek().v !== ")") throw new Error("Ожидалась ')'");
      consume();
      return { args: args, kwargs: kwargs };
    }

    function parsePostfix() {
      let val = parsePrimary();
      while (peek()) {
        if (peek().t === "op" && peek().v === "[") {
          consume();
          let start = null, end = null, step = null, isSlice = false;
          if (!(peek() && peek().v === ":")) {
            start = parseTernary();
          }
          if (peek() && peek().v === ":") {
            isSlice = true;
            consume();
            if (!(peek() && (peek().v === ":" || peek().v === "]"))) {
              end = parseTernary();
            }
            if (peek() && peek().v === ":") {
              consume();
              if (!(peek() && peek().v === "]")) {
                step = parseTernary();
              }
            }
          }
          if (!peek() || peek().v !== "]") throw new Error("Ожидалась ']'");
          consume();
          if (isSlice) {
            val = applySlice(val, start, end, step);
          } else if (val != null) {
            let idx = start;
            if ((Array.isArray(val) || typeof val === "string") && typeof idx === "number" && idx < 0) {
              idx = val.length + idx;
            }
            val = val[idx];
          } else {
            val = undefined;
          }
        } else if (peek().t === "op" && peek().v === ".") {
          consume();
          const propTok = consume();
          if (!propTok || propTok.t !== "id") throw new Error("Ожидалось имя свойства");
          const prop = propTok.v;
          if (peek() && peek().t === "op" && peek().v === "(") {
            consume();
            const callInfo = parseCallArgs();
            const args = callInfo.args;
            if (val && typeof val[prop] === "function") {
              val = val[prop].apply(val, args.concat([callInfo.kwargs]));
            } else if (typeof val === "string") {
              if (prop === "lower" || prop === "в_нижний") val = val.toLowerCase();
              else if (prop === "upper" || prop === "в_верхний") val = val.toUpperCase();
              else if (prop === "strip" || prop === "обрезать") val = val.trim();
              else if (prop === "title" || prop === "заголовок") val = val.replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); });
              else if (prop === "replace" || prop === "заменить") val = val.split(String(args[0])).join(String(args[1]));
              else if (prop === "split" || prop === "разделить") val = val.split(args[0] == null ? /\s+/ : String(args[0]));
              else if (prop === "startswith" || prop === "начинается_с") val = val.startsWith(String(args[0]));
              else if (prop === "endswith" || prop === "заканчивается_на") val = val.endsWith(String(args[0]));
              else if (prop === "join" || prop === "объединить") val = (args[0] || []).join(val);
              else throw new Error("Метод строки не поддерживается: " + prop);
            } else if (Array.isArray(val)) {
              if (prop === "count" || prop === "количество") val = val.filter(function (x) { return x === args[0]; }).length;
              else if (prop === "index" || prop === "индекс") val = val.indexOf(args[0]);
              else if (prop === "append" || prop === "добавить") { val.push(args[0]); val = null; }
              else if (prop === "remove" || prop === "удалить") {
                const ii = val.indexOf(args[0]);
                if (ii !== -1) val.splice(ii, 1);
                val = null;
              } else if (prop === "pop" || prop === "убрать") val = val.pop();
              else if (prop === "clear" || prop === "очистить") { val.length = 0; val = null; }
              else if (prop === "copy" || prop === "копия") val = val.slice();
              else throw new Error("Метод списка не поддерживается: " + prop);
            } else if (val && typeof val === "object") {
              if (prop === "get" || prop === "получить") val = Object.prototype.hasOwnProperty.call(val, args[0]) ? val[args[0]] : (args[1] !== undefined ? args[1] : null);
              else if (prop === "keys" || prop === "ключи") val = Object.keys(val);
              else if (prop === "values" || prop === "значения") val = Object.values(val);
              else if (prop === "clear" || prop === "очистить") { Object.keys(val).forEach(function (k) { delete val[k]; }); val = null; }
              else throw new Error("Метод объекта не поддерживается: " + prop);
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
      if (tk.t === "num" || tk.t === "str") { consume(); return tk.v; }
      if (tk.t === "fstr") {
        consume();
        return tk.v.replace(/\{([^{}]+)\}/g, function (_, inner) {
          try {
            const v = evalExpr(inner, env);
            return v == null ? "" : String(v);
          } catch (_) {
            return "{" + inner + "}";
          }
        });
      }
      if (tk.t === "op" && tk.v === "(") {
        consume();
        if (peek() && peek().v === ")") { consume(); return []; }
        const first = parseTernary();
        if (peek() && peek().v === ",") {
          const tuple = [first];
          while (peek() && peek().v === ",") {
            consume();
            if (peek() && peek().v === ")") break;
            tuple.push(parseTernary());
          }
          if (!peek() || peek().v !== ")") throw new Error("Ожидалась ')'");
          consume();
          return tuple;
        }
        if (!peek() || peek().v !== ")") throw new Error("Ожидалась ')'");
        consume();
        return first;
      }
      if (tk.t === "op" && tk.v === "[") {
        consume();
        const arr = [];
        while (peek() && peek().v !== "]") {
          arr.push(parseTernary());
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
          const k = parseTernary();
          if (!peek() || peek().v !== ":") throw new Error("Ожидалось ':' в словаре");
          consume();
          obj[k] = parseTernary();
          if (peek() && peek().v === ",") consume();
        }
        if (!peek() || peek().v !== "}") throw new Error("Ожидалась '}'");
        consume();
        return obj;
      }
      if (tk.t === "id") {
        const word = consume().v;
        if (Object.prototype.hasOwnProperty.call(KW_BOOL_NONE, word)) return KW_BOOL_NONE[word];
        if (word === "persistent" || word === "постоянное") return env.persistent;
        if (word === "renpy" || word === "ренпай") return env.renpyApi;

        if (peek() && peek().t === "op" && peek().v === "(") {
          consume();
          const callInfo = parseCallArgs();
          const args = callInfo.args;
          // User-defined python function
          if (env.functions && typeof env.functions[word] === "function") {
            return env.functions[word].apply(null, args);
          }
          if (word === "len" || word === "длина") return args[0] ? (Array.isArray(args[0]) || typeof args[0] === "string" ? args[0].length : Object.keys(args[0]).length) : 0;
          if (word === "int" || word === "целое") return parseInt(args[0], 10) || 0;
          if (word === "float" || word === "дробное") return parseFloat(args[0]) || 0;
          if (word === "str" || word === "строка") return String(args[0] == null ? "" : args[0]);
          if (word === "bool" || word === "булево") return isPyTruthy(args[0]);
          if (word === "abs" || word === "модуль") return Math.abs(Number(args[0]));
          if (word === "min" || word === "мин") return Math.min.apply(null, args.length === 1 && Array.isArray(args[0]) ? args[0] : args);
          if (word === "max" || word === "макс") return Math.max.apply(null, args.length === 1 && Array.isArray(args[0]) ? args[0] : args);
          if (word === "sum" || word === "сумма") return (args[0] || []).reduce(function (a, b) { return a + Number(b || 0); }, 0);
          if (word === "round" || word === "округлить") {
            const p = Number(args[1] || 0);
            const m = Math.pow(10, p);
            return Math.round(Number(args[0]) * m) / m;
          }
          if (word === "randint" || word === "случайное") {
            const a = Number(args[0] || 0);
            const b = Number(args[1] || 1);
            return Math.floor(Math.random() * (b - a + 1)) + a;
          }
          if (word === "range" || word === "диапазон") {
            let s = 0, e = 0, st = 1;
            if (args.length === 1) e = Number(args[0]);
            else if (args.length >= 2) { s = Number(args[0]); e = Number(args[1]); st = args[2] != null ? Number(args[2]) : 1; }
            const r = [];
            if (st > 0) for (let k = s; k < e; k += st) r.push(k);
            else if (st < 0) for (let k = s; k > e; k += st) r.push(k);
            return r;
          }
          if (word === "list" || word === "список") return Array.isArray(args[0]) ? args[0].slice() : (typeof args[0] === "string" ? Array.from(args[0]) : []);
          if (word === "dict" || word === "словарь") return Object.assign({}, callInfo.kwargs, args[0] && typeof args[0] === "object" ? args[0] : {});
          if (word === "sorted" || word === "сортировать") return Array.isArray(args[0]) ? args[0].slice().sort() : [];
          throw new Error("Неизвестная функция: " + word);
        }
        return Object.prototype.hasOwnProperty.call(env.vars, word) ? env.vars[word] : undefined;
      }
      throw new Error("Неожиданный токен в выражении: " + expr);
    }

    return parseTernary();
  }

  function assignTarget(lhs, value, env) {
    // Support tuple unpacking: a, b = (1, 2)
    const parts = splitTopLevelCommas(lhs);
    if (parts.length > 1) {
      const seq = Array.isArray(value) ? value : [value];
      parts.forEach(function (p, idx) { assignTarget(p, seq[idx], env); });
      return;
    }

    // persistent.flag / постоянное.флаг
    const mPers = lhs.match(/^(?:persistent|постоянное)\.([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)$/);
    if (mPers) {
      env.persistent[mPers[1]] = value;
      if (typeof env.onPersistentChange === "function") env.onPersistentChange();
      return;
    }

    // obj[key] = value
    const mIdx = lhs.match(/^(.+)\[([^\]]+)\]$/);
    if (mIdx) {
      const obj = evalExpr(mIdx[1], env);
      const key = evalExpr(mIdx[2], env);
      if (obj && typeof obj === "object") obj[key] = value;
      if (mIdx[1].startsWith("persistent") || mIdx[1].startsWith("постоянное")) {
        if (typeof env.onPersistentChange === "function") env.onPersistentChange();
      }
      return;
    }

    // obj.attr = value
    const mAttr = lhs.match(/^(.+)\.([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)$/);
    if (mAttr) {
      const obj = evalExpr(mAttr[1], env);
      if (obj && typeof obj === "object") obj[mAttr[2]] = value;
      return;
    }

    // simple var
    if (/^[A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*$/.test(lhs)) {
      env.vars[lhs] = value;
      return;
    }
    throw new Error("Некорректная цель присваивания: " + lhs);
  }

  function execStatement(stmt, rawEnv) {
    const env = resolveEnv(rawEnv);
    const s = String(stmt || "").trim();
    if (!s || s === "pass" || s === "пропустить") return;

    // Chained assignment support: a = b = 0
    const asgn = splitTopLevelAssign(s);
    if (asgn) {
      if (asgn.op === "=") {
        const subAsgn = splitTopLevelAssign(asgn.rhs);
        let val;
        if (subAsgn && subAsgn.op === "=") {
          execStatement(asgn.rhs, env);
          val = evalExpr(subAsgn.lhs, env);
        } else {
          val = evalExpr(asgn.rhs, env);
        }
        assignTarget(asgn.lhs, val, env);
        return;
      } else {
        const cur = evalExpr(asgn.lhs, env);
        const rhs = evalExpr(asgn.rhs, env);
        let res = rhs;
        if (asgn.op === "+=") res = (Array.isArray(cur) && Array.isArray(rhs)) ? cur.concat(rhs) : ((cur == null ? 0 : cur) + rhs);
        else if (asgn.op === "-=") res = (cur == null ? 0 : cur) - rhs;
        else if (asgn.op === "*=") res = (cur == null ? 0 : cur) * rhs;
        else if (asgn.op === "/=") res = (cur == null ? 0 : cur) / rhs;
        assignTarget(asgn.lhs, res, env);
        return;
      }
    }

    evalExpr(s, env);
  }

  // Run multi-line mini-Python block (supports if/elif/else, for, while, def, return, break, continue)
  function execPythonBlock(lines, env, baseIndent) {
    let i = 0;
    const ctrl = { broke: false, cont: false, returned: false, retVal: undefined };

    function runSlice(startIdx, minIndent) {
      let idx = startIdx;
      while (idx < lines.length) {
        if (ctrl.broke || ctrl.cont || ctrl.returned) break;
        const ln = lines[idx];
        if (!ln.text) { idx++; continue; }
        if (ln.indent < minIndent) break;
        const t = ln.text;

        if (t === "break" || t === "прервать") { ctrl.broke = true; return idx + 1; }
        if (t === "continue" || t === "пропустить_шаг") { ctrl.cont = true; return idx + 1; }
        if (/^(?:return|вернуть)(?:\s+([\s\S]+))?$/.test(t)) {
          const mr = t.match(/^(?:return|вернуть)(?:\s+([\s\S]+))?$/);
          ctrl.retVal = mr[1] ? evalExpr(mr[1], env) : undefined;
          ctrl.returned = true;
          return idx + 1;
        }
        if (/^(?:def|функция)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*\(([^)]*)\)\s*:$/.test(t)) {
          const md = t.match(/^(?:def|функция)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*\(([^)]*)\)\s*:$/);
          const fnName = md[1];
          const paramNames = splitTopLevelCommas(md[2]).map(function (p) { return p.split("=")[0].trim(); });
          const bodyStart = idx + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length && (!lines[bodyEnd].text || lines[bodyEnd].indent > ln.indent)) bodyEnd++;
          const bodySlice = lines.slice(bodyStart, bodyEnd);
          env.functions[fnName] = function () {
            const saved = {};
            paramNames.forEach(function (pn, k) {
              if (Object.prototype.hasOwnProperty.call(env.vars, pn)) saved[pn] = env.vars[pn];
              env.vars[pn] = arguments[k];
            });
            const res = execPythonBlock(bodySlice, env, ln.indent + 1);
            paramNames.forEach(function (pn) {
              if (Object.prototype.hasOwnProperty.call(saved, pn)) env.vars[pn] = saved[pn];
              else delete env.vars[pn];
            });
            return res;
          };
          idx = bodyEnd;
          continue;
        }
        if (/^(?:if|если)\s+(.+):$/.test(t)) {
          const branches = [];
          let cur = idx;
          while (cur < lines.length) {
            const bl = lines[cur];
            if (!bl.text) { cur++; continue; }
            if (bl.indent !== ln.indent) break;
            const bt = bl.text;
            let cond = null;
            if (cur === idx) {
              cond = bt.match(/^(?:if|если)\s+(.+):$/)[1].trim();
            } else if (/^(?:elif|иначеесли)\s+(.+):$/.test(bt)) {
              cond = bt.match(/^(?:elif|иначеесли)\s+(.+):$/)[1].trim();
            } else if (/^(?:else|иначе)\s*:$/.test(bt)) {
              cond = null;
            } else {
              break;
            }
            const bs = cur + 1;
            let be = bs;
            while (be < lines.length && (!lines[be].text || lines[be].indent > ln.indent)) be++;
            branches.push({ cond: cond, start: bs, end: be });
            cur = be;
            if (cond === null) break;
          }
          for (let b = 0; b < branches.length; b++) {
            const br = branches[b];
            if (br.cond === null || isPyTruthy(evalExpr(br.cond, env))) {
              execPythonBlock(lines.slice(br.start, br.end), env, ln.indent + 1);
              break;
            }
          }
          idx = cur;
          continue;
        }
        if (/^(?:for|для)\s+(.+?)\s+(?:in|в|в_списке)\s+(.+):$/.test(t)) {
          const mf = t.match(/^(?:for|для)\s+(.+?)\s+(?:in|в|в_списке)\s+(.+):$/);
          const bs = idx + 1;
          let be = bs;
          while (be < lines.length && (!lines[be].text || lines[be].indent > ln.indent)) be++;
          const iterable = evalExpr(mf[2].trim(), env) || [];
          const items = Array.isArray(iterable) ? iterable : (typeof iterable === "string" ? Array.from(iterable) : Object.keys(iterable));
          const subLines = lines.slice(bs, be);
          for (let k = 0; k < items.length && k < 5000; k++) {
            assignTarget(mf[1].trim(), items[k], env);
            const r = execPythonBlock(subLines, env, ln.indent + 1);
            if (r && r.__pyCtrl === "break") break;
            if (r && r.__pyCtrl === "return") return r;
          }
          idx = be;
          continue;
        }
        if (/^(?:while|пока)\s+(.+):$/.test(t)) {
          const mw = t.match(/^(?:while|пока)\s+(.+):$/);
          const bs = idx + 1;
          let be = bs;
          while (be < lines.length && (!lines[be].text || lines[be].indent > ln.indent)) be++;
          const subLines = lines.slice(bs, be);
          let guard = 0;
          while (guard++ < 5000 && isPyTruthy(evalExpr(mw[1].trim(), env))) {
            const r = execPythonBlock(subLines, env, ln.indent + 1);
            if (r && r.__pyCtrl === "break") break;
            if (r && r.__pyCtrl === "return") return r;
          }
          idx = be;
          continue;
        }

        execStatement(t, env);
        idx++;
      }
      return idx;
    }

    runSlice(i, baseIndent);
    if (ctrl.returned) return ctrl.retVal;
    if (ctrl.broke) return { __pyCtrl: "break" };
    if (ctrl.cont) return { __pyCtrl: "continue" };
    return undefined;
  }

  // -------------------- Ren'Py Bilingual Script Parser --------------------
  function parseCharDef(rhs) {
    const m = rhs.match(/^(?:Character|Персонаж)\s*\(([\s\S]*)\)$/);
    if (!m) return null;
    const inside = m[1].trim();
    const res = { name: "", color: "#7cc4e8", image: "", sideImage: "", blip: "", bubble: false, nvl: false };
    if (inside[0] === '"' || inside[0] === "'") {
      const q = readQuoted(inside, 0);
      if (q) res.name = q.value;
    }
    const mColor = inside.match(/(?:who_color|color|цвет)\s*=\s*["']([^"']+)["']/);
    if (mColor) res.color = mColor[1];
    const mImg = inside.match(/(?:image|картинка|спрайт)\s*=\s*["']([^"']+)["']/);
    if (mImg) res.image = mImg[1];
    const mBlip = inside.match(/(?:blip|звук_печати|блип)\s*=\s*["']([^"']+)["']/);
    if (mBlip) res.blip = mBlip[1];
    const mSide = inside.match(/(?:side_image|портрет)\s*=\s*["']([^"']+)["']/);
    if (mSide) res.sideImage = mSide[1];
    if (/(?:bubble|пузырь)\s*=\s*(?:True|Истина)/.test(inside)) res.bubble = true;
    if (/(?:kind\s*=\s*nvl|nvl\s*=\s*True|режим\s*=\s*["']?(?:nvl|нвл)["']?)/.test(inside)) {
      res.nvl = true;
    }
    return res;
  }

  function splitSceneTail(str) {
    let head = String(str || "").trim();
    let transition = "none";
    let pos = "";
    let asTag = "";
    let zorder = null;
    let behind = "";
    const transforms = [];
    const vp = {};

    // Strip trailing clauses repeatedly regardless of order
    let changed = true;
    while (changed) {
      changed = false;
      let m;
      if ((m = head.match(/\s+(?:with|с)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*$/))) {
        transition = normTrans(m[1]);
        head = head.slice(0, m.index).trim();
        changed = true;
      } else if ((m = head.match(/\s+(?:zoom|масштаб)\s+(-?[\d.]+)\s*$/))) {
        vp.zoom = parseFloat(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xzoom|масштаб_x)\s+(-?[\d.]+)\s*$/))) {
        vp.xzoom = parseFloat(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:yzoom|масштаб_y)\s+(-?[\d.]+)\s*$/))) {
        vp.yzoom = parseFloat(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xsize|ширина)\s+([\d.]+(?:%|px|vw|vh)?)\s*$/))) {
        vp.xsize = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:ysize|высота)\s+([\d.]+(?:%|px|vw|vh)?)\s*$/))) {
        vp.ysize = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xoffset|смещение_x)\s+(-?[\d.]+(?:%|px)?)\s*$/))) {
        vp.xoffset = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:yoffset|смещение_y)\s+(-?[\d.]+(?:%|px)?)\s*$/))) {
        vp.yoffset = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:alpha|прозрачность)\s+([\d.]+)\s*$/))) {
        vp.alpha = parseFloat(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:rotate|поворот)\s+(-?[\d.]+)\s*$/))) {
        vp.rotate = parseFloat(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:blur|размытие)\s+([\d.]+)\s*$/))) {
        vp.blur = parseFloat(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:fit|подгонка)\s+([A-Za-z_\u0400-\u04FF]+)\s*$/))) {
        vp.fit = normFit(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xflip|отразить_x)\s*$/))) {
        vp.xflip = true; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:yflip|отразить_y)\s*$/))) {
        vp.yflip = true; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:zorder|порядок)\s+(-?\d+)\s*$/))) {
        zorder = parseInt(m[1], 10);
        head = head.slice(0, m.index).trim();
        changed = true;
      } else if ((m = head.match(/\s+(?:behind|за)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*$/))) {
        behind = m[1];
        head = head.slice(0, m.index).trim();
        changed = true;
      } else if ((m = head.match(/\s+(?:as|как)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*$/))) {
        asTag = m[1];
        head = head.slice(0, m.index).trim();
        changed = true;
      } else if ((m = head.match(/\s+(?:at|в|позиция)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF,\s]+?)\s*$/))) {
        const list = m[1].split(",").map(function (x) { return x.trim(); }).filter(Boolean);
        list.forEach(function (item) {
          if (POS_MAP[item.toLowerCase()]) pos = normPos(item);
          else transforms.push(item);
        });
        head = head.slice(0, m.index).trim();
        changed = true;
      }
    }
    return { head: head, transition: transition, pos: pos, asTag: asTag, zorder: zorder, behind: behind, transforms: transforms, vp: vp };
  }

  function parseTransformBlock(lines, startIdx, baseIndent) {
    const steps = [];
    let i = startIdx;
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.text) { i++; continue; }
      if (ln.indent <= baseIndent) break;
      const t = ln.text;

      if (t === "parallel:" || t === "параллельно:") {
        const bi = ln.indent;
        const pSub = parseTransformBlock(lines, i + 1, bi);
        steps.push({ type: "parallel", steps: pSub.steps });
        i = pSub.nextIdx;
        continue;
      }
      if (t === "repeat" || t === "повтор") {
        steps.push({ type: "repeat" });
        i++;
        continue;
      }
      const mPause = t.match(/^(?:pause|задержка)\s+([\d.]+)/);
      if (mPause) {
        steps.push({ type: "pause", dur: parseFloat(mPause[1]) });
        i++;
        continue;
      }
      const mAnim = t.match(/^(linear|ease|плавно|мягко)\s+([\d.]+)\s+(.+)$/);
      if (mAnim) {
        const props = {};
        const parts = mAnim[3].split(/\s+/);
        for (let k = 0; k + 1 < parts.length; k += 2) {
          const pk = ATL_PROP_MAP[parts[k].toLowerCase()];
          if (!pk) continue;
          if (pk === "fit") props[pk] = normFit(parts[k + 1]);
          else if (pk === "xsize" || pk === "ysize" || pk === "xoffset" || pk === "yoffset") props[pk] = parts[k + 1];
          else if (pk === "xflip" || pk === "yflip") props[pk] = /^(true|истина|1)$/i.test(parts[k + 1]);
          else {
            const pv = parseFloat(parts[k + 1]);
            if (!isNaN(pv)) props[pk] = pv;
          }
        }
        steps.push({ type: "anim", easing: (mAnim[1] === "linear" || mAnim[1] === "плавно") ? "linear" : "ease", dur: parseFloat(mAnim[2]), props: props });
        i++;
        continue;
      }
      // Static property assignment: alpha 0.5 / zoom 1.2 / xsize 50% / fit contain / xflip True
      const mProp = t.match(/^([A-Za-z_\u0400-\u04FF]+)(?:\s+(.+))?$/);
      if (mProp && ATL_PROP_MAP[mProp[1].toLowerCase()]) {
        const pk = ATL_PROP_MAP[mProp[1].toLowerCase()];
        const rawV = (mProp[2] || "").trim();
        const p = {};
        if (pk === "fit") p[pk] = normFit(rawV);
        else if (pk === "xsize" || pk === "ysize" || pk === "xoffset" || pk === "yoffset") p[pk] = rawV;
        else if (pk === "xflip" || pk === "yflip") p[pk] = !rawV || /^(true|истина|1)$/i.test(rawV);
        else { const nv = parseFloat(rawV); if (!isNaN(nv)) p[pk] = nv; }
        steps.push({ type: "set", props: p });
      }
      i++;
    }
    return { steps: steps, nextIdx: i };
  }

  function parseScreenNode(lines, idx, baseIndent) {
    const ln = lines[idx];
    const t = ln.text;
    const isBlock = t.endsWith(":");
    const head = isBlock ? t.slice(0, -1).trim() : t;

    const mHead = head.match(/^([A-Za-z_\u0400-\u04FF]+)(?:\s+([\s\S]*))?$/);
    if (!mHead) return { node: null, nextIdx: idx + 1 };

    const rawKind = mHead[1].toLowerCase();
    const kind = SCREEN_NODE_MAP[rawKind];
    if (!kind) return { node: null, nextIdx: idx + 1 };

    let rest = (mHead[2] || "").trim();
    if (kind === "if" || kind === "elif" || kind === "for") {
      const children = [];
      let next = idx + 1;
      if (isBlock) {
        while (next < lines.length) {
          const cl = lines[next];
          if (!cl.text) { next++; continue; }
          if (cl.indent <= baseIndent) break;
          const sub = parseScreenNode(lines, next, cl.indent);
          if (sub.node) children.push(sub.node);
          next = sub.nextIdx <= next ? next + 1 : sub.nextIdx;
        }
      }
      return { node: { kind: kind, expr: rest, labelExpr: null, props: {}, children: children }, nextIdx: next };
    }
    let labelExpr = null;
    if (rest && (rest[0] === '"' || rest[0] === "'" || ((rest[0] === "f" || rest[0] === "ф") && (rest[1] === '"' || rest[1] === "'")))) {
      const q = readQuoted(rest, 0);
      if (q) {
        labelExpr = q.fstring ? ("f" + JSON.stringify(q.value)) : JSON.stringify(q.value);
        rest = rest.slice(q.end).trim();
      }
    }

    const props = {};
    // Parse inline properties: key val ...
    if (rest) {
      let ri = 0;
      while (ri < rest.length) {
        while (ri < rest.length && /\s/.test(rest[ri])) ri++;
        if (ri >= rest.length) break;
        const km = rest.slice(ri).match(/^([A-Za-z_\u0400-\u04FF]+)\s+/);
        if (!km) break;
        const pk = SCREEN_PROP_MAP[km[1].toLowerCase()] || km[1];
        ri += km[0].length;
        // Read value (quoted, parenthesized, or word/number)
        if (rest[ri] === '"' || rest[ri] === "'") {
          const q = readQuoted(rest, ri);
          if (q) { props[pk] = JSON.stringify(q.value); ri = q.end; continue; }
        }
        let valStart = ri;
        let d = 0;
        let inQ = null;
        while (ri < rest.length) {
          const ch = rest[ri];
          if (inQ) { if (ch === "\\" && ri + 1 < rest.length) { ri += 2; continue; } if (ch === inQ) inQ = null; ri++; continue; }
          if (ch === '"' || ch === "'") { inQ = ch; ri++; continue; }
          if (ch === "(" || ch === "[" || ch === "{") { d++; ri++; continue; }
          if (ch === ")" || ch === "]" || ch === "}") { d--; ri++; continue; }
          if (/\s/.test(ch) && d === 0) break;
          ri++;
        }
        props[pk] = rest.slice(valStart, ri).trim();
      }
    }

    const children = [];
    let next = idx + 1;
    if (isBlock) {
      while (next < lines.length) {
        const cl = lines[next];
        if (!cl.text) { next++; continue; }
        if (cl.indent <= baseIndent) break;
        const ct = cl.text;
        // Property line inside block: spacing 10 / action Jump("end") / xalign 0.5
        const mProp = ct.match(/^([A-Za-z_\u0400-\u04FF]+)\s+(.+)$/);
        if (mProp && SCREEN_PROP_MAP[mProp[1].toLowerCase()] && !SCREEN_NODE_MAP[mProp[1].toLowerCase()]) {
          props[SCREEN_PROP_MAP[mProp[1].toLowerCase()]] = mProp[2].trim();
          next++;
          continue;
        }
        const sub = parseScreenNode(lines, next, cl.indent);
        if (sub.node) children.push(sub.node);
        next = sub.nextIdx <= next ? next + 1 : sub.nextIdx;
      }
    }

    return { node: { kind: kind, labelExpr: labelExpr, props: props, children: children }, nextIdx: next };
  }

  function parseScriptFiles(fileMap) {
    const characters = {};
    const images = {};
    const imageProps = {};
    const layeredImages = {};
    const defaults = {};
    const transforms = {};
    const screens = {};
    const config = {
      name: "", version: "", window_icon: "", menu_bg: "",
      game_menu_bg: "", accent_color: "", text_size: null
    };
    const labels = {};
    const blockRegistry = {}; // blockId -> stmts (for exact nested save/load!)
    const persistentNames = {};
    const translations = {};
    const cgRegistry = [];
    const achRegistry = [];
    const initBlocks = [];
    const errors = [];
    const warnings = [];
    let blockCounter = 0;

    function registerBlock(stmts, labelTag) {
      const id = (labelTag || "blk") + "_" + (blockCounter++);
      blockRegistry[id] = stmts;
      stmts.__blockId = id;
      return id;
    }

    function trackPersistent(str) {
      const re = /(?:persistent|постоянное)\.([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)/g;
      let m;
      while ((m = re.exec(String(str || ""))) !== null) persistentNames[m[1]] = 1;
    }

    const fileNames = Object.keys(fileMap).sort(function (a, b) {
      const order = { "options.rpy": 0, "настройки.rpy": 0, "gui.rpy": 1, "интерфейс.rpy": 1, "script.rpy": 2, "сценарий.rpy": 2 };
      const oa = Object.prototype.hasOwnProperty.call(order, a) ? order[a] : 10;
      const ob = Object.prototype.hasOwnProperty.call(order, b) ? order[b] : 10;
      if (oa !== ob) return oa - ob;
      return a.localeCompare(b);
    });

    fileNames.forEach(function (fname) {
      const text = String(fileMap[fname] || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      trackPersistent(text);
      const rawLines = text.split("\n");
      const lines = rawLines.map(function (raw, idx) {
        const cleaned = stripComment(raw);
        const expanded = cleaned.indexOf("\t") !== -1 ? cleaned.replace(/\t/g, "    ") : cleaned;
        return {
          raw: raw,
          text: expanded.trim(),
          indent: expanded.match(/^ */)[0].length,
          lineNo: idx + 1,
          file: fname
        };
      });

      let currentGlobalLabel = "";
      let currentInitOffset = 0;

      function parseBlock(startIdx, minIndent, blockLabel) {
        const stmts = [];
        let i = startIdx;
        while (i < lines.length) {
          const ln = lines[i];
          if (!ln.text) { i++; continue; }
          if (ln.indent < minIndent) break;

          const t = ln.text;

          // Stop at next top-level label
          if (ln.indent === 0 && /^(?:label|метка)\s+/.test(t)) break;

          // init [offset] [priority]:
          if (ln.indent === 0 && /^(?:init|инит)\s+(?:offset|сдвиг)\s*=?\s*(-?\d+)/.test(t)) {
            const mo = t.match(/(-?\d+)/);
            currentInitOffset = mo ? parseInt(mo[1], 10) : 0;
            i++; continue;
          }
          if (ln.indent === 0 && /^(?:init|инит)(?:\s+(-?\d+))?(?:\s+(?:python|питон))?\s*:/.test(t)) {
            const mi = t.match(/^(?:init|инит)(?:\s+(-?\d+))?(\s+(?:python|питон))?\s*:/);
            const prio = (mi[1] ? parseInt(mi[1], 10) : 0) + currentInitOffset;
            const isPy = Boolean(mi[2]);
            const bi = ln.indent;
            i++;
            const subLines = [];
            while (i < lines.length) {
              if (!lines[i].text) { i++; continue; }
              if (lines[i].indent <= bi) break;
              subLines.push(lines[i]);
              i++;
            }
            initBlocks.push({ prio: prio, isPy: isPy, lines: subLines, baseIndent: bi + 1, file: fname });
            continue;
          }

          // Top-level define / определить
          if (ln.indent === 0 && /^(?:define|определить)\s+/.test(t)) {
            const mDef = t.match(/^(?:define|определить)\s+([A-Za-z0-9_.\u0400-\u04FF]+)\s*=\s*(.+)$/);
            if (mDef) {
              const key = mDef[1];
              const rhs = mDef[2].trim();
              const ch = parseCharDef(rhs);
              if (ch) {
                characters[key] = ch;
              } else if (ATTR_KEY_MAP[key]) {
                try { config[ATTR_KEY_MAP[key]] = evalExpr(rhs, defaults); } catch (_) { config[ATTR_KEY_MAP[key]] = rhs; }
              } else {
                try { defaults[key] = evalExpr(rhs, defaults); } catch (_) { defaults[key] = rhs; }
              }
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Некорректное объявление define/определить: " + t });
            }
            i++; continue;
          }

          // Top-level default / по_умолчанию
          if (ln.indent === 0 && /^(?:default|по_умолчанию|переменная)\s+/.test(t)) {
            const mDef = t.match(/^(?:default|по_умолчанию|переменная)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF.]*)\s*=\s*(.+)$/);
            if (mDef) {
              try {
                const v = evalExpr(mDef[2], defaults);
                if (mDef[1].startsWith("persistent.") || mDef[1].startsWith("постоянное.")) {
                  // recorded for persistent init later
                  defaults["__pers_init__" + mDef[1].split(".")[1]] = v;
                } else {
                  defaults[mDef[1]] = v;
                }
              } catch (e) {
                errors.push({ file: fname, line: ln.lineNo, msg: "Ошибка в default/по_умолчанию: " + e.message });
              }
            }
            i++; continue;
          }

          // image / картинка
          if (ln.indent === 0 && /^(?:image|картинка)\s+/.test(t)) {
            const mImg = t.match(/^(?:image|картинка)\s+(.+?)\s*=\s*(.+)$/);
            if (mImg) {
              const key = mImg[1].trim().replace(/\s+/g, " ");
              const rhs = mImg[2].trim();
              if (rhs[0] === '"' || rhs[0] === "'") {
                const q = readQuoted(rhs, 0);
                if (q) {
                  images[key] = q.value;
                  const tail = rhs.slice(q.end).trim();
                  if (tail) {
                    const sp = splitSceneTail("x " + tail);
                    if (hasVisualProps(sp.vp)) imageProps[key] = sp.vp;
                  }
                }
              } else {
                const sp = splitSceneTail(rhs);
                images[key] = sp.head || rhs;
                if (hasVisualProps(sp.vp)) imageProps[key] = sp.vp;
              }
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Некорректное объявление image/картинка: " + t });
            }
            i++; continue;
          }

          // layeredimage / слой_картинка
          if (ln.indent === 0 && /^(?:layeredimage|слой_картинка)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/.test(t)) {
            const mL = t.match(/^(?:layeredimage|слой_картинка)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/);
            const bi = ln.indent;
            const layers = [];
            i++;
            while (i < lines.length) {
              const cl = lines[i];
              if (!cl.text) { i++; continue; }
              if (cl.indent <= bi) break;
              const cm = cl.text.match(/^(?:always|всегда|attribute|атрибут)\s+(?:([A-Za-z_\u0400-\u04FF0-9]+)\s+)?["']([^"']+)["']/);
              if (cm) layers.push({ attr: cm[1] || "", src: cm[2] });
              i++;
            }
            layeredImages[mL[1]] = layers;
            continue;
          }

          // transform / трансформация
          if (ln.indent === 0 && /^(?:transform|трансформация)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/.test(t)) {
            const mTr = t.match(/^(?:transform|трансформация)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/);
            const parsed = parseTransformBlock(lines, i + 1, ln.indent);
            transforms[mTr[1]] = parsed.steps;
            i = parsed.nextIdx;
            continue;
          }

          // screen / экран
          if (ln.indent === 0 && /^(?:screen|экран)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([^)]*)\))?\s*:/.test(t)) {
            const mSc = t.match(/^(?:screen|экран)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([^)]*)\))?\s*:/);
            const bi = ln.indent;
            const scrName = mSc[1];
            const scrParams = mSc[2] ? splitTopLevelCommas(mSc[2]).map(function (p) { return p.trim(); }) : [];
            const rootNodes = [];
            let modal = false;
            i++;
            while (i < lines.length) {
              const cl = lines[i];
              if (!cl.text) { i++; continue; }
              if (cl.indent <= bi) break;
              if (/^(?:modal|модальный)\s+(True|Истина)$/.test(cl.text)) { modal = true; i++; continue; }
              const sn = parseScreenNode(lines, i, cl.indent);
              if (sn.node) rootNodes.push(sn.node);
              i = sn.nextIdx <= i ? i + 1 : sn.nextIdx;
            }
            screens[scrName] = { name: scrName, params: scrParams, modal: modal, nodes: rootNodes };
            continue;
          }

          // style / стиль (gracefully skipped)
          if (ln.indent === 0 && /^(?:style|стиль)\s+/.test(t)) {
            if (t.endsWith(":")) {
              const bi = ln.indent; i++;
              while (i < lines.length && (!lines[i].text || lines[i].indent > bi)) i++;
            } else i++;
            continue;
          }

          // python: / питон: block
          if (/^(?:python|питон)\s*:/.test(t)) {
            const bi = ln.indent;
            i++;
            const pyLines = [];
            while (i < lines.length) {
              if (!lines[i].text) { i++; continue; }
              if (lines[i].indent <= bi) break;
              pyLines.push(lines[i]);
              i++;
            }
            stmts.push({ type: "python", lines: pyLines, baseIndent: bi + 1, file: fname, line: ln.lineNo });
            continue;
          }

          if (t === "return" || t === "вернуть" || /^(?:return|вернуть)\s+(.+)$/.test(t)) {
            const mRet = t.match(/^(?:return|вернуть)(?:\s+(.+))?$/);
            stmts.push({ type: "return", expr: mRet[1] || null, file: fname, line: ln.lineNo });
            i++; continue;
          }

          if (t === "pass" || t === "пропустить") { i++; continue; }

          if (/^\$\s*/.test(t)) {
            stmts.push({ type: "eval", code: t.slice(1).trim(), file: fname, line: ln.lineNo });
            i++; continue;
          }

          // jump / перейти
          if (/^(?:jump|перейти)\s+/.test(t)) {
            const rest = t.replace(/^(?:jump|перейти)\s+/, "").trim();
            const mExpr = rest.match(/^(?:expression|выражение)\s+(.+)$/);
            if (mExpr) {
              stmts.push({ type: "jump", expr: mExpr[1].trim(), file: fname, line: ln.lineNo });
            } else {
              const resolved = rest.startsWith(".") && currentGlobalLabel ? (currentGlobalLabel + rest) : rest;
              stmts.push({ type: "jump", target: resolved, file: fname, line: ln.lineNo });
            }
            i++; continue;
          }

          // call screen / вызвать экран
          if (/^(?:call|вызвать)\s+(?:screen|экран)\s+/.test(t)) {
            const rest = t.replace(/^(?:call|вызвать)\s+(?:screen|экран)\s+/, "").trim();
            const ms = rest.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([\s\S]*)\))?$/);
            stmts.push({ type: "call_screen", name: ms ? ms[1] : rest, argsRaw: ms && ms[2] ? ms[2] : "", file: fname, line: ln.lineNo });
            i++; continue;
          }

          // call / вызвать
          if (/^(?:call|вызвать)\s+/.test(t)) {
            const rest = t.replace(/^(?:call|вызвать)\s+/, "").trim();
            const mExpr = rest.match(/^(?:expression|выражение)\s+(.+)$/);
            if (mExpr) {
              stmts.push({ type: "call", expr: mExpr[1].trim(), file: fname, line: ln.lineNo });
            } else {
              const resolved = rest.startsWith(".") && currentGlobalLabel ? (currentGlobalLabel + rest) : rest;
              stmts.push({ type: "call", target: resolved, file: fname, line: ln.lineNo });
            }
            i++; continue;
          }

          // show screen / hide screen
          if (/^(?:show|показать)\s+(?:screen|экран)\s+/.test(t)) {
            const rest = t.replace(/^(?:show|показать)\s+(?:screen|экран)\s+/, "").trim();
            const ms = rest.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([\s\S]*)\))?$/);
            stmts.push({ type: "show_screen", name: ms ? ms[1] : rest, argsRaw: ms && ms[2] ? ms[2] : "", file: fname, line: ln.lineNo });
            i++; continue;
          }
          if (/^(?:hide|скрыть)\s+(?:screen|экран)\s+/.test(t)) {
            const nm = t.replace(/^(?:hide|скрыть)\s+(?:screen|экран)\s+/, "").trim();
            stmts.push({ type: "hide_screen", name: nm, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // window show / hide / auto
          if (/^(?:window|окно)\s+(show|hide|auto|показать|скрыть|авто)$/.test(t)) {
            const mw = t.match(/^(?:window|окно)\s+(\S+)$/);
            const act = mw[1];
            const mode = (act === "show" || act === "показать") ? "show" : ((act === "hide" || act === "скрыть") ? "hide" : "auto");
            stmts.push({ type: "window", mode: mode, file: fname, line: ln.lineNo });
            i++; continue;
          }
          if (t === "показать_окно") { stmts.push({ type: "window", mode: "show", file: fname, line: ln.lineNo }); i++; continue; }
          if (t === "скрыть_окно") { stmts.push({ type: "window", mode: "hide", file: fname, line: ln.lineNo }); i++; continue; }
          if (t === "авто_окно") { stmts.push({ type: "window", mode: "auto", file: fname, line: ln.lineNo }); i++; continue; }

          // camera / камера
          if (/^(?:camera|камера)(?:\s+(.+))?$/.test(t)) {
            const mc = t.match(/^(?:camera|камера)(?:\s+(.+))?$/);
            const sp = splitSceneTail(mc[1] || "");
            stmts.push({ type: "camera", transforms: sp.transforms, pos: sp.pos, vp: sp.vp || {}, reset: !mc[1], file: fname, line: ln.lineNo });
            i++; continue;
          }

          // show text / показать текст
          if (/^(?:show|показать)\s+(?:text|текст)\s+/.test(t)) {
            const rest = t.replace(/^(?:show|показать)\s+(?:text|текст)\s+/, "").trim();
            const q = readQuoted(rest, 0);
            const tail = q ? rest.slice(q.end).trim() : "";
            const sp = splitSceneTail(tail);
            stmts.push({ type: "show_text", text: q ? q.value : rest, pos: sp.pos || "center", vp: sp.vp || {}, transition: sp.transition, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // scene / сцена
          if (/^(?:scene|сцена)\s+/.test(t)) {
            const sp = splitSceneTail(t.replace(/^(?:scene|сцена)\s+/, ""));
            stmts.push({ type: "scene", image: sp.head, transforms: sp.transforms, vp: sp.vp || {}, transition: sp.transition, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // show / показать
          if (/^(?:show|показать)\s+/.test(t)) {
            const sp = splitSceneTail(t.replace(/^(?:show|показать)\s+/, ""));
            stmts.push({
              type: "show", image: sp.head, pos: sp.pos, asTag: sp.asTag,
              zorder: sp.zorder, behind: sp.behind, transforms: sp.transforms,
              vp: sp.vp || {}, transition: sp.transition, file: fname, line: ln.lineNo
            });
            i++; continue;
          }

          // hide text / скрыть текст
          if (/^(?:hide|скрыть)\s+(?:text|текст)(?:\s|$)/.test(t)) {
            const sp = splitSceneTail(t.replace(/^(?:hide|скрыть)\s+(?:text|текст)/, ""));
            stmts.push({ type: "hide_text", transition: sp.transition, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // hide / скрыть
          if (/^(?:hide|скрыть)\s+/.test(t)) {
            const sp = splitSceneTail(t.replace(/^(?:hide|скрыть)\s+/, ""));
            stmts.push({ type: "hide", image: sp.head, transition: sp.transition, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // with / с
          if (/^(?:with|с)\s+/.test(t)) {
            const trans = t.replace(/^(?:with|с)\s+/, "").trim();
            stmts.push({ type: "with", transition: normTrans(trans), file: fname, line: ln.lineNo });
            i++; continue;
          }

          // play / queue audio
          if (/^(?:play|queue|играть|очередь)\s+(?:music|ambient|sound|voice|audio|музыка|эмбиент|звук|голос|аудио)\s+/.test(t)) {
            const ma = t.match(/^(play|queue|играть|очередь)\s+(music|ambient|sound|voice|audio|музыка|эмбиент|звук|голос|аудио)\s+(["'])([^"']+)\3(.*)$/);
            if (ma) {
              const tail = ma[5] || "";
              const mFade = tail.match(/(?:fadein|нарастание)\s+([\d.]+)/);
              const mVol = tail.match(/(?:volume|громкость)\s+([\d.]+)/);
              const noloop = /\b(?:noloop|без_повтора)\b/.test(tail);
              const ch = normChannel(ma[2]);
              const loop = ch === "music" ? !noloop : /\b(?:loop|повтор)\b/.test(tail);
              stmts.push({
                type: "audio",
                action: (ma[1] === "queue" || ma[1] === "очередь") ? "queue" : "play",
                channel: ch,
                src: ma[4],
                fade: mFade ? parseFloat(mFade[1]) : 0,
                volume: mVol ? parseFloat(mVol[1]) : 1,
                loop: loop,
                file: fname,
                line: ln.lineNo
              });
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Некорректная команда аудио: " + t });
            }
            i++; continue;
          }

          // stop audio
          if (/^(?:stop|остановить)\s+(?:music|ambient|sound|voice|audio|музыка|эмбиент|звук|голос|аудио)/.test(t)) {
            const ms = t.match(/^(?:stop|остановить)\s+(music|ambient|sound|voice|audio|музыка|эмбиент|звук|голос|аудио)(?:\s+(?:fadeout|затухание)\s+([\d.]+))?/);
            stmts.push({
              type: "stop_audio",
              channel: normChannel(ms[1]),
              fade: ms[2] ? parseFloat(ms[2]) : 0,
              file: fname,
              line: ln.lineNo
            });
            i++; continue;
          }

          // weather / погода дождь|снег|пыль|сакура|нет
          if (/^(?:weather|погода)\s+/.test(t)) {
            const mw = t.match(/^(?:weather|погода)\s+(\S+)/);
            stmts.push({ type: "weather_cmd", kind: mw ? mw[1].toLowerCase() : "none", file: fname, line: ln.lineNo });
            i++; continue;
          }
          // blur / размытие 6
          if (/^(?:blur|размытие)(?:\s+(-?[\d.]+))?$/.test(t)) {
            const mb = t.match(/^(?:blur|размытие)(?:\s+(-?[\d.]+))?$/);
            stmts.push({ type: "blur_cmd", amount: mb && mb[1] ? parseFloat(mb[1]) : 0, file: fname, line: ln.lineNo });
            i++; continue;
          }
          // bubble mode / режим пузырь
          if (/^(?:режим\s+(?:пузырь|bubble)|bubble\s+mode)$/i.test(t)) {
            stmts.push({ type: "bubble_cmd", on: true, file: fname, line: ln.lineNo });
            i++; continue;
          }
          // register CG / галерея_арт "images/..." "Название" ["Подсказка"]
          if (/^(?:галерея_арт|register_cg)\s+["']/.test(t)) {
            const mg = t.match(/^(?:галерея_арт|register_cg)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?(?:\s+(["'])([^"']*)\5)?/);
            if (mg) {
              cgRegistry.push({ src: mg[2], title: mg[4] || mg[2], hint: mg[6] || "" });
              stmts.push({ type: "reg_cg_cmd", src: mg[2], title: mg[4] || mg[2], hint: mg[6] || "", file: fname, line: ln.lineNo });
            }
            i++; continue;
          }
          // register achievement / ачивка_описание "id" "Заголовок" "Описание"
          if (/^(?:ачивка_описание|register_achievement)\s+["']/.test(t)) {
            const ma = t.match(/^(?:ачивка_описание|register_achievement)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?(?:\s+(["'])([^"']*)\5)?/);
            if (ma) {
              achRegistry.push({ id: ma[2], title: ma[4] || ma[2], desc: ma[6] || "" });
              stmts.push({ type: "reg_ach_cmd", id: ma[2], title: ma[4] || ma[2], desc: ma[6] || "", file: fname, line: ln.lineNo });
            }
            i++; continue;
          }
          // inline translation: перевод en "Привет" = "Hello"
          if (ln.indent === 0 && /^(?:перевод|translate)\s+([A-Za-z_-]+)\s+(["'])([^"']+)\2\s*=\s*(["'])([^"']*)\4/.test(t)) {
            const mt = t.match(/^(?:перевод|translate)\s+([A-Za-z_-]+)\s+(["'])([^"']+)\2\s*=\s*(["'])([^"']*)\4/);
            const lg = mt[1].toLowerCase();
            if (!translations[lg]) translations[lg] = {};
            translations[lg][mt[3]] = mt[5];
            if (mt[5].length > 180) warnings.push({ file: fname, line: ln.lineNo, msg: "Длинный перевод (>180 симв.): " + mt[5].slice(0, 32) + "…" });
            i++; continue;
          }
          // video cutscene: видео "video/intro.mp4" [без_пропуска]
          if (/^(?:movie|video|видео)\s+/.test(t)) {
            const mv = t.match(/^(?:movie|video|видео)\s+(["'])([^"']+)\1(.*)$/);
            if (mv) {
              const noSkip = /(?:noskip|без_пропуска)/i.test(mv[3] || "");
              stmts.push({ type: "video", src: mv[2], skippable: !noSkip, file: fname, line: ln.lineNo });
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Ожидался путь к видео: видео \"video/intro.mp4\"" });
            }
            i++; continue;
          }

          // input statement: ввод имя "Как зовут?" по_умолчанию "Гость"
          if (/^(?:ввод|input)\s+[A-Za-z_\u0400-\u04FF]/.test(t)) {
            const mi = t.match(/^(?:ввод|input)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s+(["'])([^"']*)\2(.*)$/);
            if (mi) {
              const md = (mi[4] || "").match(/(?:по_умолчанию|default)\s+(["'])([^"']*)\1/);
              stmts.push({ type: "input_stmt", target: mi[1], prompt: mi[3], defVal: md ? md[2] : "", file: fname, line: ln.lineNo });
            } else {
              errors.push({ file: fname, line: ln.lineNo, msg: "Формат: ввод переменная \"Подсказка\" [по_умолчанию \"Текст\"]" });
            }
            i++; continue;
          }

          // NVL/ADV mode switching on the fly
          if (/^(?:режим\s+(?:нвл|nvl)|nvl\s+mode)$/i.test(t)) { stmts.push({ type: "nvl_cmd", act: "on", file: fname, line: ln.lineNo }); i++; continue; }
          if (/^(?:режим\s+(?:адв|adv)|adv\s+mode)$/i.test(t)) { stmts.push({ type: "nvl_cmd", act: "off", file: fname, line: ln.lineNo }); i++; continue; }
          if (/^(?:нвл|nvl)\s+(?:показать|show)$/i.test(t)) { stmts.push({ type: "nvl_cmd", act: "show", file: fname, line: ln.lineNo }); i++; continue; }
          if (/^(?:нвл|nvl)\s+(?:скрыть|hide)$/i.test(t)) { stmts.push({ type: "nvl_cmd", act: "hide", file: fname, line: ln.lineNo }); i++; continue; }
          if (/^(?:нвл|nvl)\s+(?:очистить|clear)$/i.test(t)) { stmts.push({ type: "nvl_cmd", act: "clear", file: fname, line: ln.lineNo }); i++; continue; }

          // achievement / достижение
          if (/^(?:достижение|achievement)\s+["']/.test(t)) {
            const ma = t.match(/^(?:достижение|achievement)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?(?:\s+(["'])([^"']*)\5)?/);
            if (ma) {
              stmts.push({ type: "achievement_cmd", id: ma[2], title: ma[4] || ma[2], desc: ma[6] || "", file: fname, line: ln.lineNo });
            }
            i++; continue;
          }

          // unlock CG / открыть_cg
          if (/^(?:открыть_cg|unlock_cg)\s+["']/.test(t)) {
            const mcg = t.match(/^(?:открыть_cg|unlock_cg)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?/);
            if (mcg) {
              stmts.push({ type: "cg_cmd", src: mcg[2], title: mcg[4] || mcg[2], file: fname, line: ln.lineNo });
            }
            i++; continue;
          }

          // pause / пауза
          if (/^(?:pause|пауза)(?:\s+([\d.]+))?$/.test(t)) {
            const mp = t.match(/^(?:pause|пауза)(?:\s+([\d.]+))?$/);
            stmts.push({ type: "pause", duration: mp[1] ? parseFloat(mp[1]) : null, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // notify / уведомить
          if (/^(?:notify|уведомить)\s+/.test(t)) {
            const rest = t.replace(/^(?:notify|уведомить)\s+/, "").trim();
            const q = readQuoted(rest, 0);
            stmts.push({ type: "notify", text: q ? q.value : rest, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // centered / по_центру
          if (/^(?:centered|по_центру)\s+/.test(t)) {
            const rest = t.replace(/^(?:centered|по_центру)\s+/, "").trim();
            const q = readQuoted(rest, 0);
            if (q) stmts.push({ type: "centered", text: q.value, file: fname, line: ln.lineNo });
            else errors.push({ file: fname, line: ln.lineNo, msg: "Ожидалась строка после centered/по_центру" });
            i++; continue;
          }

          // extend / продолжить
          if (/^(?:extend|продолжить)\s+/.test(t)) {
            const rest = t.replace(/^(?:extend|продолжить)\s+/, "").trim();
            const q = readQuoted(rest, 0);
            if (q) stmts.push({ type: "extend", what: q.value, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // menu / меню
          if (/^(?:menu|меню)(?:\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*))?\s*:/.test(t)) {
            const bi = ln.indent;
            i++;
            const choices = [];
            let prompt = null;
            let setVar = null;
            while (i < lines.length) {
              const ml = lines[i];
              if (!ml.text) { i++; continue; }
              if (ml.indent <= bi) break;
              const mSet = ml.text.match(/^(?:set|установить)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)$/);
              if (mSet) { setVar = mSet[1]; i++; continue; }

              if (ml.text[0] === '"' || ml.text[0] === "'" || ((ml.text[0] === "f" || ml.text[0] === "ф") && (ml.text[1] === '"' || ml.text[1] === "'"))) {
                const q = readQuoted(ml.text, 0);
                if (!q) {
                  errors.push({ file: fname, line: ml.lineNo, msg: "Незакрытая кавычка в варианте меню" });
                  i++; continue;
                }
                const rest = ml.text.slice(q.end).trim();
                if (!rest) { prompt = q.value; i++; continue; }
                let cond = null;
                if (rest.endsWith(":")) {
                  const insideRest = rest.slice(0, -1).trim();
                  if (/^(?:if|если)\s+/.test(insideRest)) {
                    cond = insideRest.replace(/^(?:if|если)\s+/, "").trim();
                  }
                  const sub = parseBlock(i + 1, ml.indent + 1, (blockLabel || "m") + "_c" + choices.length);
                  choices.push({ text: q.value, cond: cond, body: sub.stmts, bodyId: sub.stmts.__blockId, line: ml.lineNo });
                  i = sub.nextIdx;
                  continue;
                }
              }
              errors.push({ file: fname, line: ml.lineNo, msg: "Ожидался вариант выбора с ':' в меню: " + ml.text });
              i++;
            }
            stmts.push({ type: "menu", prompt: prompt, setVar: setVar, choices: choices, file: fname, line: ln.lineNo });
            continue;
          }

          // if / elif / else (если / иначеесли / иначе)
          if (/^(?:if|если)\s+/.test(t)) {
            if (!t.endsWith(":")) {
              errors.push({ file: fname, line: ln.lineNo, msg: "Пропущено двоеточие ':' в условии if/если" });
              i++; continue;
            }
            const bi = ln.indent;
            const branches = [];
            const cond0 = t.replace(/^(?:if|если)\s+/, "").slice(0, -1).trim();
            const sub0 = parseBlock(i + 1, bi + 1, (blockLabel || "if") + "_b0");
            branches.push({ cond: cond0, body: sub0.stmts, bodyId: sub0.stmts.__blockId });
            i = sub0.nextIdx;

            while (i < lines.length) {
              while (i < lines.length && !lines[i].text) i++;
              if (i >= lines.length || lines[i].indent !== bi) break;
              const nt = lines[i].text;
              if (/^(?:elif|иначеесли)\s+/.test(nt) && nt.endsWith(":")) {
                const sub = parseBlock(i + 1, bi + 1, (blockLabel || "if") + "_b" + branches.length);
                branches.push({ cond: nt.replace(/^(?:elif|иначеесли)\s+/, "").slice(0, -1).trim(), body: sub.stmts, bodyId: sub.stmts.__blockId });
                i = sub.nextIdx;
              } else if (/^(?:else|иначе)\s*:$/.test(nt)) {
                const sub = parseBlock(i + 1, bi + 1, (blockLabel || "if") + "_el");
                branches.push({ cond: null, body: sub.stmts, bodyId: sub.stmts.__blockId });
                i = sub.nextIdx;
                break;
              } else {
                break;
              }
            }
            stmts.push({ type: "if", branches: branches, file: fname, line: ln.lineNo });
            continue;
          }

          // while / пока in script block
          if (/^(?:while|пока)\s+.+:$/.test(t)) {
            const cond = t.replace(/^(?:while|пока)\s+/, "").slice(0, -1).trim();
            const sub = parseBlock(i + 1, ln.indent + 1, (blockLabel || "w") + "_lp");
            stmts.push({ type: "while", cond: cond, body: sub.stmts, bodyId: sub.stmts.__blockId, file: fname, line: ln.lineNo });
            i = sub.nextIdx;
            continue;
          }

          // Dialogue: narration or "Name" "Text"
          if (t[0] === '"' || t[0] === "'" || ((t[0] === "f" || t[0] === "ф") && (t[1] === '"' || t[1] === "'"))) {
            const q1 = readQuoted(t, 0);
            if (!q1) {
              errors.push({ file: fname, line: ln.lineNo, msg: "Незакрытая строка: " + t });
              i++; continue;
            }
            const rest = t.slice(q1.end).trim();
            if (rest && (rest[0] === '"' || rest[0] === "'")) {
              const q2 = readQuoted(rest, 0);
              if (q2) {
                stmts.push({ type: "say", who: q1.value, whoColor: "#7cc4e8", whoImage: "", what: q2.value, file: fname, line: ln.lineNo });
                i++; continue;
              }
            }
            stmts.push({ type: "say", who: "", whoColor: "", whoImage: "", what: q1.value, file: fname, line: ln.lineNo });
            i++; continue;
          }

          // Dialogue: charVar [expr] "text"
          const mSay = t.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*))?\s+(["'])/);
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
                whoColor: ch ? ch.color : "#7cc4e8",
                whoImage: ch ? ch.image : "",
                whoBlip: ch ? (ch.blip || "") : "",
                whoSideImage: ch ? (ch.sideImage || "") : "",
                whoBubble: ch ? Boolean(ch.bubble) : false,
                whoExpr: exprAttr,
                nvl: ch ? Boolean(ch.nvl) : false,
                what: q.value,
                file: fname,
                line: ln.lineNo
              });
              i++; continue;
            }
          }

          errors.push({ file: fname, line: ln.lineNo, msg: "Неизвестная команда: " + t });
          i++;
        }
        registerBlock(stmts, blockLabel);
        return { stmts: stmts, nextIdx: i };
      }

      let i = 0;
      while (i < lines.length) {
        const ln = lines[i];
        if (!ln.text) { i++; continue; }
        if (ln.indent === 0 && /^(?:label|метка)\s+/.test(ln.text)) {
          const mLbl = ln.text.match(/^(?:label|метка)\s+(\.?[A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/);
          if (!mLbl) {
            errors.push({ file: fname, line: ln.lineNo, msg: "Ожидалось 'метка имя:' или 'label name:'" });
            i++; continue;
          }
          let lblName = mLbl[1];
          if (lblName.startsWith(".") && currentGlobalLabel) {
            lblName = currentGlobalLabel + lblName;
          } else if (!lblName.startsWith(".")) {
            currentGlobalLabel = lblName;
          }
          const sub = parseBlock(i + 1, 1, "lbl_" + lblName);
          labels[lblName] = sub.stmts;
          i = sub.nextIdx;
        } else {
          const sub = parseBlock(i, 0, "top");
          i = sub.nextIdx <= i ? i + 1 : sub.nextIdx;
        }
      }
    });

    // Execute init blocks in priority order
    initBlocks.sort(function (a, b) { return a.prio - b.prio; });
    const initEnv = { __isEnv: true, vars: defaults, persistent: {}, renpyApi: {}, functions: {} };
    initBlocks.forEach(function (ib) {
      if (ib.isPy) {
        try { execPythonBlock(ib.lines, initEnv, ib.baseIndent); } catch (_) {}
      }
    });

    // Validate jump/call static labels
    function walkStmts(stmts) {
      stmts.forEach(function (st) {
        if ((st.type === "jump" || st.type === "call") && st.target) {
          if (!Object.prototype.hasOwnProperty.call(labels, st.target)) {
            errors.push({ file: st.file, line: st.line, msg: "Метка не найдена: '" + st.target + "'" });
          }
        } else if (st.type === "menu") {
          st.choices.forEach(function (c) { walkStmts(c.body); });
        } else if (st.type === "if") {
          st.branches.forEach(function (b) { walkStmts(b.body); });
        } else if (st.type === "while") {
          walkStmts(st.body);
        }
      });
    }
    Object.keys(labels).forEach(function (k) { walkStmts(labels[k]); });

    const startKey = labels.start ? "start" : (labels["старт"] ? "старт" : (labels["начало"] ? "начало" : ""));
    if (!startKey && Object.keys(labels).length === 0) {
      warnings.push({ file: "script.rpy", line: 1, msg: "Не найдена стартовая метка 'метка старт:' / 'label start:'" });
    }

    return {
      characters: characters,
      images: images,
      imageProps: imageProps,
      layeredImages: layeredImages,
      defaults: defaults,
      transforms: transforms,
      screens: screens,
      config: config,
      labels: labels,
      startKey: startKey || Object.keys(labels)[0] || "start",
      blockRegistry: blockRegistry,
      persistentNames: Object.keys(persistentNames),
      initFunctions: initEnv.functions,
      initBlocks: initBlocks,
      translations: translations,
      cgRegistry: cgRegistry,
      achRegistry: achRegistry,
      errors: errors,
      warnings: warnings
    };
  }

  // -------------------- Text Interpolation & Bilingual Ren'Py Tags --------------------
  function interpolateText(str, env) {
    return String(str || "").replace(/\[([A-Za-z_\u0400-\u04FF][A-Za-z0-9_.\u0400-\u04FF\[\]'"()+,*/ -]*)\]/g, function (_, expr) {
      try {
        const v = (env && typeof env.evalFn === "function") ? env.evalFn(expr) : evalExpr(expr, env);
        if (v === true) return "Истина";
        if (v === false) return "Ложь";
        if (v == null) return "";
        return String(v);
      } catch (_) {
        return "[" + expr + "]";
      }
    });
  }

  // Parses text into sequence of segments supporting inline {w}/{пауза} and {p}/{абзац} waits
  function parseRichSegments(raw) {
    let noWait = false;
    // Normalize Russian formatting tags to HTML-safe internal markers
    let s = escapeHtml(raw);
    s = s.replace(/\{(?:nw|пк)\}/gi, function () { noWait = true; return ""; });
    s = s.replace(/\{(?:b|ж)\}/gi, "<strong>").replace(/\{\/(?:b|ж)\}/gi, "</strong>");
    s = s.replace(/\{(?:i|к)\}/gi, "<em>").replace(/\{\/(?:i|к)\}/gi, "</em>");
    s = s.replace(/\{(?:u|п)\}/gi, "<u>").replace(/\{\/(?:u|п)\}/gi, "</u>");
    s = s.replace(/\{(?:s|з)\}/gi, "<s>").replace(/\{\/(?:s|з)\}/gi, "</s>");
    s = s.replace(/\{(?:color|цвет)=(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)\}/gi, '<span style="color:$1">');
    s = s.replace(/\{\/(?:color|цвет)\}/gi, "</span>");
    s = s.replace(/\{(?:size|размер)=([+-]?\d+)\}/gi, function (_, n) {
      const num = parseInt(n, 10);
      if (n[0] === "+" || n[0] === "-") return '<span style="font-size:' + Math.max(60, 100 + num * 6) + '%">';
      return '<span style="font-size:' + Math.max(10, Math.min(64, num)) + 'px">';
    });
    s = s.replace(/\{\/(?:size|размер)\}/gi, "</span>");

    s = s.replace(/\{(?:alpha|прозрачность)=([\d.]+)\}/gi, '<span style="opacity:$1">').replace(/\{\/(?:alpha|прозрачность)\}/gi, "</span>");
    s = s.replace(/\{(?:outlinecolor|контур)=(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)\}/gi, '<span style="text-shadow:-1px -1px 0 $1,1px -1px 0 $1,-1px 1px 0 $1,1px 1px 0 $1">').replace(/\{\/(?:outlinecolor|контур)\}/gi, "</span>");
    // Safe hyperlinks {a=https://...}...{/a}
    s = s.replace(/\{(?:a|ссылка)=(https?:\/\/[^}\s&"']+)\}/gi, function (_, url) {
      return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">';
    }).replace(/\{\/(?:a|ссылка)\}/gi, "</a>");
    // Inline custom font {font=name.ttf}...{/font}
    s = s.replace(/\{(?:font|шрифт)=([^}]+)\}/gi, function (_, fn) {
      const fam = "rp_font_" + String(fn).split("/").pop().replace(/[^A-Za-z0-9_]/g, "_");
      return '<span style="font-family:\'' + fam + '\', var(--rp-font-text)">';
    }).replace(/\{\/(?:font|шрифт)\}/gi, "</span>");

    // Split by wait tags {w}, {w=1.5}, {пауза}, {пауза=1.5}, {p}, {абзац}
    const segRe = /\{(w|пауза|p|абзац)(?:=([\d.]+))?\}/gi;
    const segments = [];
    let last = 0;
    let m;
    while ((m = segRe.exec(s)) !== null) {
      segments.push({
        html: s.slice(last, m.index),
        waitType: (m[1].toLowerCase() === "p" || m[1].toLowerCase() === "абзац") ? "p" : "w",
        waitDur: m[2] ? parseFloat(m[2]) : null
      });
      last = segRe.lastIndex;
    }
    segments.push({ html: s.slice(last), waitType: null, waitDur: null });
    return { segments: segments, noWait: noWait, fullHtml: s.replace(segRe, function (_, k) { return (k.toLowerCase() === "p" || k.toLowerCase() === "абзац") ? "\n" : ""; }) };
  }

  function stripHtmlTags(html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || "";
  }

  // -------------------- Runtime Engine --------------------

  function buildPyBlockSource(lines, baseIndent) {
    if (!lines || !lines.length) return "";
    return lines.map(function (ln) {
      const rel = Math.max(0, (ln.indent || 0) - (baseIndent || 0));
      return " ".repeat(rel) + ln.text;
    }).join("\n");
  }

  const CPython = {
    available: false,
    version: "",
    mode: "js",
    projectId: "default",

    detect: function (projectId) {
      this.projectId = projectId || "default";
      this.available = false;
      this.version = "";
      this.mode = "js";

      if (global.RenPocketPlayerBridge && typeof global.RenPocketPlayerBridge.pyCall === "function") {
        const r = this._rawCall("chaquopy-player", { op: "ping" });
        if (r && r.ok && r.engine === "CPython") {
          this.available = true; this.version = r.version || ""; this.mode = "chaquopy-player";
          return true;
        }
      }
      try {
        if (global.parent && global.parent !== global && global.parent.RenPocketNative &&
            typeof global.parent.RenPocketNative.pyCall === "function") {
          const r = this._rawCall("chaquopy-studio", { op: "ping" });
          if (r && r.ok && r.engine === "CPython") {
            this.available = true; this.version = r.version || ""; this.mode = "chaquopy-studio";
            return true;
          }
        }
      } catch (_) {}
      if (/^https?:\/\/127\.0\.0\.1:\d+$/.test(location.origin)) {
        const r = this._rawCall("desktop-http", { op: "ping" });
        if (r && r.ok && r.engine === "CPython") {
          this.available = true; this.version = r.version || ""; this.mode = "desktop-http";
          return true;
        }
      }
      return false;
    },

    _rawCall: function (mode, payload) {
      const json = JSON.stringify(payload);
      try {
        if (mode === "chaquopy-player") {
          return JSON.parse(global.RenPocketPlayerBridge.pyCall(json));
        }
        if (mode === "chaquopy-studio") {
          return JSON.parse(global.parent.RenPocketNative.pyCall(this.projectId, json));
        }
        if (mode === "desktop-http") {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", "/__py", false);
          xhr.setRequestHeader("Content-Type", "application/json");
          xhr.send(json);
          if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
            return JSON.parse(xhr.responseText);
          }
        }
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
      return { ok: false, error: "CPython недоступен" };
    },

    call: function (payload) {
      if (!this.available) return { ok: false, error: "CPython недоступен" };
      return this._rawCall(this.mode, payload);
    }
  };

  const Engine = {
    project: null,
    parsed: null,
    mediaBase: "",
    state: null,
    persistent: {},
    seenLabels: {},
    history: [],
    rollback: [],
    prefs: { textSpeed: 34, autoDelay: 2200, musicVol: 0.7, ambientVol: 0.65, sfxVol: 0.85, voiceVol: 0.9, boxOpacity: 0.80, muteAll: false, skipUnseen: false, skipAfterChoices: false, skipTransitions: false, language: "default" },
    typingTimer: null,
    autoTimer: null,
    skipTimer: null,
    pauseTimer: null,
    activeScreenTimers: [],
    isTyping: false,
    currentPlainText: "",
    currentSegments: [],
    currentSegIdx: 0,
    currentBuiltHtml: "",
    currentNoWait: false,
    currentSayIsNvl: false,
    autoMode: false,
    skipMode: false,
    waitingChoice: false,
    waitingClick: false,
    waitingCentered: false,
    waitingScreenCall: false,
    waitingInput: false,
    waitingInlineWait: false,
    savesCache: {},
    isDesktopRunner: false,
    channels: { music: null, ambient: null, sound: null, voice: null, audio: null },
    consoleLog: [],
    activeDbgTab: "console",
    _lastBlipAt: 0,
    _screenKeyListeners: [],
    _pendingInputCb: null,
    _videoSkipCb: null,
    nvlForceMode: false,
    bubbleForceMode: false,
    uiHidden: false,
    savePage: "1",
    helpTab: "kb",
    _confirmYesCb: null,
    bgBlur: 0,
    weatherKind: "none",
    _fxRaf: null,
    _fxParticles: [],
    _imageCache: {},
    _cgRegistry: [],
    _achRegistry: [],
    _duckActive: false,
    _lastTouchStart: null,
    musicQueue: [],
    fadeIntervals: {},
    windowMode: "auto",
    el: {},

    makeEnv: function () {
      const self = this;
      const musicObj = {
        play: function (src, kw) {
          self.playAudio({ action: "play", channel: "music", src: src, fade: (kw && (kw.fadein || kw.нарастание)) || 0, volume: (kw && (kw.volume || kw.громкость)) || 1, loop: true });
        },
        stop: function (fade) { self.stopAudio("music", fade || 0); },
        queue: function (src) {
          self.playAudio({ action: "queue", channel: "music", src: src, fade: 0, volume: 1, loop: true });
        },
        играть: function (src, kw) { this.play(src, kw); },
        остановить: function (fade) { this.stop(fade); },
        очередь: function (src) { this.queue(src); }
      };
      const randomObj = {
        randint: function (a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; },
        choice: function (arr) { return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; },
        random: function () { return Math.random(); }
      };
      const renpyApi = {
        notify: function (msg) { self.showNotify(String(msg == null ? "" : msg)); },
        уведомить: function (msg) { self.showNotify(String(msg == null ? "" : msg)); },
        input: function (prompt, defVal) { return self.openInputPromptSync(String(prompt || "Введите текст:"), String(defVal || "")); },
        ввод: function (prompt, defVal) { return self.openInputPromptSync(String(prompt || "Введите текст:"), String(defVal || "")); },
        has_label: function (lbl) { return Boolean(self.parsed && self.parsed.labels[lbl]); },
        есть_метка: function (lbl) { return Boolean(self.parsed && self.parsed.labels[lbl]); },
        seen_label: function (lbl) { return Boolean(self.seenLabels[lbl]); },
        видел_метку: function (lbl) { return Boolean(self.seenLabels[lbl]); },
        jump: function (lbl) { self.jumpToLabel(lbl); },
        перейти: function (lbl) { self.jumpToLabel(lbl); },
        call: function (lbl) { self.callLabel(lbl); },
        вызвать: function (lbl) { self.callLabel(lbl); },
        show_screen: function (name) { self.showScreen(name, {}, false); },
        показать_экран: function (name) { self.showScreen(name, {}, false); },
        hide_screen: function (name) { self.hideScreen(name); },
        скрыть_экран: function (name) { self.hideScreen(name); },
        play: function (src, ch) { self.playAudio({ action: "play", channel: normChannel(ch || "sound"), src: src, fade: 0, volume: 1, loop: false }); },
        играть: function (src, ch) { this.play(src, ch); },
        stop: function (ch, fade) { self.stopAudio(normChannel(ch || "music"), fade || 0); },
        остановить: function (ch, fade) { this.stop(ch, fade); },
        full_restart: function () { self.openMainMenu(); },
        полный_перезапуск: function () { self.openMainMenu(); },
        quit: function () { self.isDesktopRunner ? self.quitDesktop() : self.openMainMenu(); },
        выход: function () { this.quit(); },
        save_persistent: function () { self.persistSavesStore(); },
        сохранить_постоянное: function () { self.persistSavesStore(); },
        ambient: {
          play: function (src, kw) { self.playAudio({ action: "play", channel: "ambient", src: src, fade: (kw && (kw.fadein || kw.нарастание)) || 0, volume: (kw && (kw.volume || kw.громкость)) || 1, loop: true }); },
          stop: function (fade) { self.stopAudio("ambient", fade || 0); },
          играть: function (src, kw) { this.play(src, kw); },
          остановить: function (fade) { this.stop(fade); }
        },
        эмбиент: {
          play: function (src, kw) { self.playAudio({ action: "play", channel: "ambient", src: src, fade: (kw && (kw.fadein || kw.нарастание)) || 0, volume: (kw && (kw.volume || kw.громкость)) || 1, loop: true }); },
          stop: function (fade) { self.stopAudio("ambient", fade || 0); },
          играть: function (src, kw) { this.play(src, kw); },
          остановить: function (fade) { this.stop(fade); }
        },
        movie_cutscene: function (src, sk) { self.playVideo(src, sk !== false); },
        видео: function (src, sk) { self.playVideo(src, sk !== false); },
        unlock_cg: function (src, title) { self.unlockCG(src, title || src); },
        открыть_cg: function (src, title) { self.unlockCG(src, title || src); },
        has_cg: function (src) { return self.hasCG(src); },
        есть_cg: function (src) { return self.hasCG(src); },
        unlock_achievement: function (id, title, desc) { self.unlockAchievement(id, title || id, desc || ""); },
        достижение: function (id, title, desc) { self.unlockAchievement(id, title || id, desc || ""); },
        has_achievement: function (id) { return self.hasAchievement(id); },
        есть_достижение: function (id) { return self.hasAchievement(id); },
        show_gallery: function () { self.openGalleryModal(); },
        показать_галерею: function () { self.openGalleryModal(); },
        register_cg: function (s, t, h) { self.registerCG(s, t, h); },
        галерея_арт: function (s, t, h) { self.registerCG(s, t, h); },
        register_achievement: function (i, t, d) { self.registerAchievement(i, t, d); },
        ачивка_описание: function (i, t, d) { self.registerAchievement(i, t, d); },
        weather: function (k) { self.setWeather(k); },
        погода: function (k) { self.setWeather(k); },
        blur: function (a) { self.setBgBlur(a); },
        размытие: function (a) { self.setBgBlur(a); },
        change_language: function (l) { self.prefs.language = l || "default"; self.savePrefs(); },
        язык: function (l) { self.prefs.language = l || "default"; self.savePrefs(); },
        show_achievements: function () { self.openAchievementsModal(); },
        показать_достижения: function () { self.openAchievementsModal(); },
        music: musicObj, музыка: musicObj,
        random: randomObj, случайно: randomObj,
        случайное_число: randomObj.randint,
        случайный_выбор: randomObj.choice
      };
      return {
        __isEnv: true,
        vars: this.state ? this.state.vars : this.parsed.defaults,
        persistent: this.persistent,
        renpyApi: renpyApi,
        functions: (this.parsed && this.parsed.initFunctions) || {},
        onPersistentChange: function () { self.persistSavesStore(); },
        evalFn: function (expr) { return self.evalSmart(expr, '<text>', true); }
      };
    },

    logConsole: function (kind, text) {
      if (!text && text !== 0) return;
      const str = String(text).replace(/\n$/, "");
      if (!str) return;
      this.consoleLog.push({ kind: kind || "sys", text: str, time: new Date().toLocaleTimeString("ru-RU") });
      if (this.consoleLog.length > 200) this.consoleLog.shift();
      if (this.el.dbgPanel && this.el.dbgPanel.classList.contains("visible") && this.activeDbgTab === "console") {
        this.renderDebugPanel();
      }
    },

    applyPyResponse: function (resp) {
      if (!resp) return false;
      if (resp.stdout) this.logConsole("out", resp.stdout);
      if (resp.persistentDirty && resp.persistent && typeof resp.persistent === "object") {
        this.persistent = resp.persistent;
        this.persistSavesStore();
      }
      let flowChanged = false;
      if (Array.isArray(resp.effects)) {
        resp.effects.forEach((eff) => {
          if (!eff || !eff.type) return;
          if (eff.type === "notify") this.showNotify(eff.text || "");
          else if (eff.type === "jump") { this.jumpToLabel(eff.target); flowChanged = true; }
          else if (eff.type === "call") { this.callLabel(eff.target); flowChanged = true; }
          else if (eff.type === "show_screen") this.showScreen(eff.name, eff.kwargs || {}, false);
          else if (eff.type === "hide_screen") this.hideScreen(eff.name);
          else if (eff.type === "play_audio") this.playAudio(eff);
          else if (eff.type === "stop_audio") this.stopAudio(eff.channel, eff.fade || 0);
          else if (eff.type === "full_restart") { this.openMainMenu(); flowChanged = true; }
          else if (eff.type === "quit") { this.isDesktopRunner ? this.quitDesktop() : this.openMainMenu(); flowChanged = true; }
          else if (eff.type === "play_video") { this.playVideo(eff.src, eff.skippable !== false); flowChanged = true; }
          else if (eff.type === "achievement") { this.showNotify("Достижение: " + (eff.title || eff.id)); }
          else if (eff.type === "open_gallery") { this.openGalleryModal(); flowChanged = true; }
          else if (eff.type === "register_cg") { this.registerCG(eff.src, eff.title, eff.hint); }
          else if (eff.type === "register_achievement") { this.registerAchievement(eff.id, eff.title, eff.desc); }
          else if (eff.type === "weather") { this.setWeather(eff.kind); }
          else if (eff.type === "blur") { this.setBgBlur(eff.amount); }
          else if (eff.type === "change_language") { this.prefs.language = eff.lang || "default"; this.savePrefs(); }
          else if (eff.type === "export_saves") { this.exportSavesJson(); }
          else if (eff.type === "open_achievements") { this.openAchievementsModal(); flowChanged = true; }
          else if (eff.type === "input_request") {
            this.openInputModal(eff.prompt || "Введите текст:", eff.default || "", () => {});
          }
        });
      }
      return flowChanged;
    },

    makeEnvRaw: function () {
      const self = this;
      return {
        __isEnv: true,
        vars: this.state ? this.state.vars : this.parsed.defaults,
        persistent: this.persistent,
        renpyApi: this.makeEnv().renpyApi,
        functions: (this.parsed && this.parsed.initFunctions) || {},
        onPersistentChange: function () { self.persistSavesStore(); }
      };
    },

    evalSmart: function (expr, fileName, silentOnError, inputsArr) {
      if (CPython.available) {
        const payload = { op: "eval", expr: String(expr || ""), file: fileName || "<expr>" };
        if (Array.isArray(inputsArr)) payload.inputs = inputsArr;
        const resp = CPython.call(payload);
        if (resp && resp.ok) {
          if (resp.needInput) {
            this.waitingInput = true;
            this.openInputModal(resp.needInput.prompt, resp.needInput.default, (val) => {
              this.waitingInput = false;
              const nextIn = Array.isArray(inputsArr) ? inputsArr.concat([val]) : [val];
              CPython.call({ op: "set_var", name: "_last_input", value: val });
              try { this.evalSmart(expr, fileName, silentOnError, nextIn); } catch (_) {}
              this.stepLoop();
            });
            const errPause = new Error("__NEED_INPUT__");
            errPause.__needInput = true;
            throw errPause;
          }
          this.applyPyResponse(resp);
          return resp.value;
        }
        if (silentOnError) throw new Error((resp && resp.error) || "Ошибка выражения");
        throw new Error((resp && resp.error) || "Ошибка выражения CPython");
      }
      return evalExpr(expr, this.makeEnvRaw());
    },

    execSmart: function (code, fileName, inputsArr) {
      if (CPython.available) {
        const payload = { op: "exec", code: String(code || ""), file: fileName || "<script>" };
        if (Array.isArray(inputsArr)) payload.inputs = inputsArr;
        const resp = CPython.call(payload);
        if (!resp || !resp.ok) {
          this.logConsole("err", (resp && resp.error) || "Ошибка выполнения CPython");
          throw new Error((resp && resp.error) || "Ошибка выполнения CPython");
        }
        if (resp.needInput) {
          this.applyPyResponse(resp);
          this.waitingInput = true;
          this.openInputModal(resp.needInput.prompt, resp.needInput.default, (val) => {
            this.waitingInput = false;
            try {
              const nextInputs = Array.isArray(inputsArr) ? inputsArr.concat([val]) : [val];
              this.execSmart(code, fileName, nextInputs);
              this.stepLoop();
            } catch (err) {
              this.showError(err.message);
            }
          });
          return "NEED_INPUT";
        }
        return this.applyPyResponse(resp);
      }
      execStatement(code, this.makeEnvRaw());
      return false;
    },

    syncPyMeta: function () {
      if (!CPython.available) return;
      CPython.call({
        op: "sync_meta",
        labels: Object.keys((this.parsed && this.parsed.labels) || {}),
        seenLabels: Object.keys(this.seenLabels || {})
      });
    },

    registerCustomFonts: function () {
      const oldStyle = document.getElementById("rp-dynamic-fonts");
      if (oldStyle) oldStyle.remove();
      const media = (this.project && this.project.media) || [];
      const fontFiles = media.filter(function (m) { return /\.(ttf|otf|woff2?)$/i.test(m); });
      if (!fontFiles.length) return;
      const cssRules = [];
      const mapByName = {};
      fontFiles.forEach((rel) => {
        const fname = rel.split("/").pop();
        const fam = "rp_font_" + fname.replace(/[^A-Za-z0-9_]/g, "_");
        const url = this.resolveAssetUrl(rel);
        cssRules.push('@font-face { font-family: "' + fam + '"; src: url("' + url + '"); font-display: swap; }');
        mapByName[rel] = fam;
        mapByName[fname] = fam;
        mapByName[fname.replace(/\.[^.]+$/, "")] = fam;
      });
      const stEl = document.createElement("style");
      stEl.id = "rp-dynamic-fonts";
      stEl.textContent = cssRules.join("\n");
      document.head.appendChild(stEl);
      const applyVar = (cfgVal, cssVar) => {
        if (!cfgVal) return;
        const fam = mapByName[cfgVal] || mapByName[String(cfgVal).split("/").pop()] || null;
        if (fam) document.documentElement.style.setProperty(cssVar, '"' + fam + '", var(--rp-font)');
      };
      applyVar(this.parsed.config.text_font, "--rp-font-text");
      applyVar(this.parsed.config.name_font, "--rp-font-name");
      applyVar(this.parsed.config.ui_font, "--rp-font-ui");
    },

    playVideo: function (src, skippable) {
      if (!this.el.videoLayer || !this.el.videoEl) return;
      const url = this.resolveAssetUrl(src);
      this.waitingInput = true;
      this.el.videoSkip.style.display = skippable ? "block" : "none";
      this.el.videoLayer.classList.add("visible");
      this.el.videoEl.src = url;
      this.el.videoEl.onended = () => { this.finishVideo(); };
      this.el.videoEl.onerror = () => { this.logConsole("err", "Ошибка видео: " + src); this.finishVideo(); };
      this.el.videoEl.play().catch(() => { this.finishVideo(); });
    },

    finishVideo: function () {
      if (!this.el.videoLayer || !this.el.videoLayer.classList.contains("visible")) return;
      this.el.videoEl.pause();
      this.el.videoEl.removeAttribute("src");
      this.el.videoEl.load();
      this.el.videoLayer.classList.remove("visible");
      this.waitingInput = false;
      this.stepLoop();
    },

    openInputModal: function (promptText, defVal, onDone) {
      if (!this.el.inpModal) { if (onDone) onDone(defVal || ""); return; }
      this._inputDefault = String(defVal || "");
      this._pendingInputCb = onDone || null;
      this.el.inpPrompt.textContent = String(promptText || "Введите текст:");
      this.el.inpField.value = this._inputDefault;
      this.el.inpModal.classList.add("visible");
      this.waitingInput = true;
      setTimeout(() => { try { this.el.inpField.focus(); this.el.inpField.select(); } catch (_) {} }, 60);
    },

    submitInputModal: function (cancelled) {
      const cb = this._pendingInputCb;
      const val = cancelled ? (this._inputDefault || "") : (this.el.inpField.value || "");
      this._pendingInputCb = null;
      this.el.inpModal.classList.remove("visible");
      this.waitingInput = false;
      if (cb) cb(val);
    },

    unlockCG: function (src, title) {
      if (!Array.isArray(this.persistent._gallery)) this.persistent._gallery = [];
      if (!this.hasCG(src)) {
        this.persistent._gallery.push({ src: String(src), title: String(title || src) });
        if (CPython.available) CPython.call({ op: "load_persistent", persistent: this.persistent });
        this.persistSavesStore();
        this.showNotify("Открыт CG: " + (title || src));
      }
    },

    hasCG: function (src) {
      return Array.isArray(this.persistent._gallery) &&
        this.persistent._gallery.some(function (x) { return (x && x.src ? x.src : x) === src; });
    },

    unlockAchievement: function (id, title, desc) {
      if (!this.persistent._achievements || typeof this.persistent._achievements !== "object") this.persistent._achievements = {};
      if (!this.persistent._achievements[id]) {
        this.persistent._achievements[id] = { title: String(title || id), desc: String(desc || ""), time: new Date().toLocaleDateString("ru-RU") };
        if (CPython.available) CPython.call({ op: "load_persistent", persistent: this.persistent });
        this.persistSavesStore();
        this.showAchievementToast(title || id);
      }
    },

    hasAchievement: function (id) {
      return Boolean(this.persistent._achievements && this.persistent._achievements[id]);
    },

    openGalleryModal: function () {
      const wrap = document.createElement("div");
      const unlocked = Array.isArray(this.persistent._gallery) ? this.persistent._gallery : [];
      const unlockedMap = {};
      unlocked.forEach(function (x) { const s = (x && x.src ? x.src : x); unlockedMap[s] = (x && x.title) || s; });
      const merged = [];
      const seen = {};
      this._cgRegistry.forEach(function (r) { seen[r.src] = 1; merged.push({ src: r.src, title: r.title, hint: r.hint, open: Boolean(unlockedMap[r.src]) }); });
      unlocked.forEach(function (x) { const s = (x && x.src ? x.src : x); if (!seen[s]) merged.push({ src: s, title: (x && x.title) || s, hint: "", open: true }); });
      const openCnt = merged.filter(function (x) { return x.open; }).length;
      const head = document.createElement("div");
      head.style.cssText = "font-size:12.5px;color:#b8c2cf;margin-bottom:4px;";
      head.textContent = "Открыто: " + openCnt + " / " + merged.length;
      wrap.appendChild(head);
      if (!merged.length) {
        const em = document.createElement("div");
        em.style.cssText = "color:#9e9e9e;font-size:13.5px;";
        em.textContent = 'Галерея пуста. Добавьте галерея_арт "images/..." "Название" или открыть_cg.';
        wrap.appendChild(em);
      } else {
        const grid = document.createElement("div");
        grid.className = "rp-gal-grid";
        merged.forEach((item) => {
          const card = document.createElement("button");
          card.className = "rp-gal-card" + (item.open ? "" : " locked");
          if (item.open) {
            const url = this.resolveImageKey(item.src);
            card.innerHTML = '<img src="' + url + '" alt="' + escapeHtml(item.title) + '" /><span>' + escapeHtml(item.title) + "</span>";
            card.addEventListener("click", () => {
              this.el.lightboxImg.src = url;
              this.el.lightboxCap.textContent = item.title;
              this.el.lightbox.classList.add("visible");
            });
          } else {
            card.innerHTML = '<div class="rp-gal-ph">?</div><span>' + escapeHtml(item.hint || "Закрыто") + "</span>";
          }
          grid.appendChild(card);
        });
        wrap.appendChild(grid);
      }
      this.openModal("Галерея CG", wrap, "gallery");
    },

    openAchievementsModal: function () {
      const wrap = document.createElement("div");
      const map = (this.persistent._achievements && typeof this.persistent._achievements === "object") ? this.persistent._achievements : {};
      const merged = [];
      const seen = {};
      this._achRegistry.forEach(function (r) { seen[r.id] = 1; merged.push({ id: r.id, title: r.title, desc: r.desc, open: Boolean(map[r.id]) }); });
      Object.keys(map).forEach(function (k) { if (!seen[k]) merged.push({ id: k, title: (map[k] && map[k].title) || k, desc: (map[k] && map[k].desc) || "", open: true }); });
      const openCnt = merged.filter(function (x) { return x.open; }).length;
      const head = document.createElement("div");
      head.style.cssText = "font-size:12.5px;color:#b8c2cf;margin-bottom:4px;";
      head.textContent = "Получено: " + openCnt + " / " + merged.length;
      wrap.appendChild(head);
      if (!merged.length) {
        const em = document.createElement("div");
        em.style.cssText = "color:#9e9e9e;font-size:13.5px;";
        em.textContent = 'Достижений пока нет. Добавьте ачивка_описание или достижение.';
        wrap.appendChild(em);
      } else {
        merged.forEach((a) => {
          const div = document.createElement("div");
          div.className = "rp-ach-item " + (a.open ? "unlocked" : "locked");
          div.innerHTML = '<div class="rp-ach-title">' + escapeHtml(a.open ? a.title : "???") + '</div><div class="rp-ach-desc">' + escapeHtml(a.desc || (a.open ? "Получено" : "Скрытое достижение")) + "</div>";
          wrap.appendChild(div);
        });
      }
      this.openModal("Достижения", wrap, "achievements");
    },

    captureThumbnail: function () {
      try {
        const cv = document.createElement("canvas");
        cv.width = 160; cv.height = 90;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#191c22";
        ctx.fillRect(0, 0, 160, 90);
        if (this.state && this.state.bg && /^#/.test(this.state.bg)) {
          ctx.fillStyle = this.state.bg;
          ctx.fillRect(0, 0, 160, 90);
        } else if (this.state && this.state.bg) {
          const bgImg = this._imageCache[this.state.bg] || this.preloadImage(this.state.bg);
          if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) ctx.drawImage(bgImg, 0, 0, 160, 90);
        }
        const chars = this.el.chars ? Array.from(this.el.chars.querySelectorAll("img")) : [];
        chars.forEach((im) => {
          if (im.complete && im.naturalWidth > 0) {
            const h = 76;
            const w = Math.min(70, (im.naturalWidth / im.naturalHeight) * h);
            const leftPct = parseFloat(im.style.left || "50") || 50;
            const x = (leftPct / 100) * 160 - w / 2;
            ctx.drawImage(im, x, 90 - h, w, h);
          }
        });
        return cv.toDataURL("image/jpeg", 0.58);
      } catch (_) {
        return "";
      }
    },

    copyText: function (txt) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).catch(function () {});
          return;
        }
      } catch (_) {}
      try {
        const ta = document.createElement("textarea");
        ta.value = txt;
        ta.style.position = "fixed"; ta.style.left = "-9999px";
        document.body.appendChild(ta); ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (_) {}
    },

    toggleDebugPanel: function () {
      if (!this.el.dbgPanel) return;
      this.el.dbgPanel.classList.toggle("visible");
      if (this.el.dbgPanel.classList.contains("visible")) this.renderDebugPanel();
    },

    renderDebugPanel: function () {
      if (!this.el.dbgBody) return;
      if (this.activeDbgTab === "console") {
        if (!this.consoleLog.length) {
          this.el.dbgBody.innerHTML = '<div class="rp-dbg-line sys">Среда: ' + (CPython.available ? ("CPython " + escapeHtml(CPython.version) + " (" + escapeHtml(CPython.mode) + ")") : "JS-режим (веб)") + " — лог пуст.</div>";
        } else {
          this.el.dbgBody.innerHTML = this.consoleLog.map(function (l) {
            return '<div class="rp-dbg-line ' + l.kind + '">[' + escapeHtml(l.time) + "] " + escapeHtml(l.text) + "</div>";
          }).join("");
          this.el.dbgBody.scrollTop = this.el.dbgBody.scrollHeight;
        }
      } else if (this.activeDbgTab === "vars") {
        let lines = [];
        if (CPython.available) {
          const dbg = CPython.call({ op: "dump_debug" });
          if (dbg && dbg.ok) {
            lines.push("=== CPython " + dbg.version + " ===");
            Object.keys(dbg.vars || {}).forEach(function (k) { lines.push(k + " = " + dbg.vars[k]); });
            lines.push("\n=== постоянное.* ===");
            Object.keys(dbg.persistent || {}).forEach(function (k) { lines.push("постоянное." + k + " = " + JSON.stringify(dbg.persistent[k])); });
          }
        } else {
          lines.push("=== JS-переменные ===");
          const v = (this.state && this.state.vars) || {};
          Object.keys(v).forEach(function (k) { lines.push(k + " = " + JSON.stringify(v[k])); });
          lines.push("\n=== постоянное.* ===");
          Object.keys(this.persistent || {}).forEach(function (k) { lines.push("постоянное." + k + " = " + JSON.stringify(this.persistent[k])); }, this);
        }
        this.el.dbgBody.textContent = lines.join("\n") || "(пусто)";
      } else {
        const frames = (this.state && this.state.frames) || [];
        const txt = frames.map(function (f, i) {
          return "#" + i + " label=" + (f.label || "?") + " idx=" + f.idx + "/" + (f.stmts ? f.stmts.length : 0);
        }).join("\n");
        this.el.dbgBody.textContent = txt || "(стек пуст)";
      }
    },

    runDebugRepl: function () {
      const code = (this.el.dbgReplIn && this.el.dbgReplIn.value || "").trim();
      if (!code) return;
      this.logConsole("sys", ">>> " + code);
      this.el.dbgReplIn.value = "";
      this.activeDbgTab = "console";
      document.querySelectorAll(".rp-dbg-tab").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-dbg") === "console"); });
      if (CPython.available) {
        const r = CPython.call({ op: "repl", code: code });
        if (r && r.ok) {
          if (r.stdout) this.logConsole("out", r.stdout);
          if (r.hasValue) this.logConsole("out", r.valueRepr);
          this.applyPyResponse(r);
        } else {
          this.logConsole("err", (r && r.error) || "Ошибка REPL");
        }
      } else {
        try {
          const val = evalExpr(code, this.makeEnvRaw());
          this.logConsole("out", JSON.stringify(val));
        } catch (e) {
          this.logConsole("err", e.message);
        }
      }
      this.renderDebugPanel();
    },

    playBlip: function (blipSrc) {
      const src = blipSrc || this.parsed.config.say_sfx || "";
      if (!src || this.skipMode) return;
      const now = Date.now();
      if (now - this._lastBlipAt < 58) return;
      this._lastBlipAt = now;
      try {
        const a = new Audio(this.resolveAssetUrl(src));
        a.volume = Math.max(0, Math.min(1, this.prefs.sfxVol * 0.55));
        a.play().catch(function () {});
      } catch (_) {}
    },

    handleBack: function () {
      if (this.el.lightbox && this.el.lightbox.classList.contains("visible")) {
        this.el.lightbox.classList.remove("visible"); return "handled";
      }
      if (this.el.confirm && this.el.confirm.classList.contains("visible")) {
        this._confirmYesCb = null;
        this.el.confirm.classList.remove("visible");
        return "handled";
      }
      if (this.el.inpModal && this.el.inpModal.classList.contains("visible")) {
        this.submitInputModal(true); return "handled";
      }
      if (this.el.dbgPanel && this.el.dbgPanel.classList.contains("visible")) {
        this.el.dbgPanel.classList.remove("visible"); return "handled";
      }
      if (this.el.videoLayer && this.el.videoLayer.classList.contains("visible")) {
        if (this.el.videoSkip && this.el.videoSkip.style.display !== "none") this.finishVideo();
        return "handled";
      }
      if (this.uiHidden) { this.setUiHidden(false); return "handled"; }
      if (this.el.modal && this.el.modal.classList.contains("visible")) {
        this.closeModal(); return "handled";
      }
      if (this.el.mainMenu && !this.el.mainMenu.classList.contains("visible")) {
        this.openMainMenu(); return "handled";
      }
      return "exit";
    },

    onAppPause: function () {
      Object.keys(this.channels || {}).forEach((k) => {
        const a = this.channels[k];
        if (a && !a.paused) { a._pausedByBg = true; a.pause(); }
      });
    },

    onAppResume: function () {
      Object.keys(this.channels || {}).forEach((k) => {
        const a = this.channels[k];
        if (a && a._pausedByBg) { a._pausedByBg = false; a.play().catch(function () {}); }
      });
    },

    hashLine: function (who, text) {
      const s = String(who || "") + "|" + String(text || "");
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36);
    },

    translateText: function (txt) {
      const lang = (this.prefs && this.prefs.language) || "default";
      if (!lang || lang === "default" || !this.parsed || !this.parsed.translations) return txt;
      const dict = this.parsed.translations[lang];
      if (dict && Object.prototype.hasOwnProperty.call(dict, txt)) return dict[txt];
      return txt;
    },

    preloadImage: function (url) {
      if (!url || /^#/.test(url)) return null;
      if (this._imageCache[url]) return this._imageCache[url];
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.src = url;
      this._imageCache[url] = im;
      return im;
    },

    setBgBlur: function (px) {
      const val = Math.max(0, Math.min(24, Number(px) || 0));
      this.bgBlur = val;
      if (this.state) {
        if (!this.state.bgProps) this.state.bgProps = {};
        this.state.bgProps.blur = val > 0 ? val : null;
      }
      if (this.el.bg) this.el.bg.style.filter = val > 0 ? ("blur(" + val + "px)") : "none";
    },

    setUiHidden: function (hide) {
      this.uiHidden = Boolean(hide);
      if (this.el.dialogueWrap) this.el.dialogueWrap.style.visibility = hide ? "hidden" : "visible";
      if (this.el.bubble) this.el.bubble.style.visibility = hide ? "hidden" : "visible";
      if (this.el.uiRestore) this.el.uiRestore.classList.toggle("visible", hide);
    },

    setWeather: function (kind) {
      const map = { "дождь": "rain", "rain": "rain", "снег": "snow", "snow": "snow", "пыль": "dust", "dust": "dust", "сакура": "sakura", "sakura": "sakura" };
      const k = map[String(kind || "").toLowerCase()] || "none";
      this.weatherKind = k;
      if (this._fxRaf) { cancelAnimationFrame(this._fxRaf); this._fxRaf = null; }
      const cv = this.el.fxCanvas;
      if (!cv) return;
      const ctx = cv.getContext("2d");
      if (k === "none") {
        ctx.clearRect(0, 0, cv.width, cv.height);
        this._fxParticles = [];
        return;
      }
      const w = cv.width = cv.offsetWidth || 640;
      const h = cv.height = cv.offsetHeight || 360;
      const count = k === "rain" ? 75 : (k === "snow" ? 55 : (k === "sakura" ? 30 : 35));
      this._fxParticles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: k === "snow" ? (1.5 + Math.random() * 2.5) : (k === "sakura" ? (3 + Math.random() * 3) : (1 + Math.random() * 1.5)),
        vx: k === "rain" ? -1.8 : (k === "sakura" ? (0.8 + Math.random() * 1.2) : ((Math.random() - 0.5) * 0.6)),
        vy: k === "rain" ? (9 + Math.random() * 6) : (k === "snow" ? (1.0 + Math.random() * 1.4) : (k === "sakura" ? (1.0 + Math.random() * 1.2) : (0.15 + Math.random() * 0.35))),
        a: 0.35 + Math.random() * 0.55
      }));
      const tick = () => {
        if (this.weatherKind === "none") return;
        const cw = cv.width = cv.offsetWidth || 640;
        const ch = cv.height = cv.offsetHeight || 360;
        ctx.clearRect(0, 0, cw, ch);
        this._fxParticles.forEach((p) => {
          p.x += p.vx; p.y += p.vy;
          if (p.y > ch + 12) { p.y = -10; p.x = Math.random() * cw; }
          if (p.x < -12) p.x = cw + 10;
          if (p.x > cw + 12) p.x = -10;
          if (k === "rain") {
            ctx.strokeStyle = "rgba(180,210,240," + p.a + ")";
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 3, p.y + 11); ctx.stroke();
          } else if (k === "snow") {
            ctx.fillStyle = "rgba(255,255,255," + p.a + ")";
            ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
          } else if (k === "sakura") {
            ctx.fillStyle = "rgba(244,176,196," + p.a + ")";
            ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 1.4, p.r * 0.8, p.y * 0.04, 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.fillStyle = "rgba(235,230,210," + (p.a * 0.55) + ")";
            ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
          }
        });
        this._fxRaf = requestAnimationFrame(tick);
      };
      this._fxRaf = requestAnimationFrame(tick);
    },

    registerCG: function (src, title, hint) {
      if (!this._cgRegistry.some(function (x) { return x.src === src; })) {
        this._cgRegistry.push({ src: String(src), title: String(title || src), hint: String(hint || "") });
      }
    },

    registerAchievement: function (id, title, desc) {
      if (!this._achRegistry.some(function (x) { return x.id === id; })) {
        this._achRegistry.push({ id: String(id), title: String(title || id), desc: String(desc || "") });
      }
    },

    showAchievementToast: function (title) {
      if (!this.el.achToast || !this.el.achToastTitle) return;
      this.el.achToastTitle.textContent = String(title || "Достижение");
      this.el.achToast.classList.add("visible");
      clearTimeout(this._achTimer);
      this._achTimer = setTimeout(() => { this.el.achToast.classList.remove("visible"); }, 2800);
    },

    exportSavesJson: function () {
      const json = JSON.stringify(this.savesCache, null, 2);
      try {
        const blob = new Blob([json], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = ((this.project && this.project.id) || "renpocket") + "_saves.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        this.showNotify("Файл сохранений экспортирован");
      } catch (_) {
        this.copyText(json);
        this.showNotify("Сохранения скопированы в буфер");
      }
    },

    importSavesJsonText: function (txt) {
      try {
        const obj = JSON.parse(txt);
        if (!obj || typeof obj !== "object") throw new Error("Неверный JSON");
        this.savesCache = obj;
        this.persistent = obj.__persistent && typeof obj.__persistent === "object" ? obj.__persistent : this.persistent;
        this.persistSavesStore();
        this.showNotify("Сохранения импортированы");
        return true;
      } catch (e) {
        this.showNotify("Ошибка импорта: " + e.message);
        return false;
      }
    },

    applyDucking: function (duckOn) {
      if (this._duckActive === duckOn) return;
      this._duckActive = duckOn;
      const mult = duckOn ? 0.45 : 1.0;
      if (this.channels.music) this.channels.music.volume = Math.max(0, Math.min(1, this.prefs.musicVol * mult));
      if (this.channels.ambient) this.channels.ambient.volume = Math.max(0, Math.min(1, this.prefs.ambientVol * mult));
    },

    cacheDom: function () {
      this.el = {
        stage: document.getElementById("rp-stage"),
        bg: document.getElementById("rp-bg-layer"),
        bgPrev: document.getElementById("rp-bg-prev"),
        chars: document.getElementById("rp-chars-layer"),
        textFloat: document.getElementById("rp-text-overlay"),
        screens: document.getElementById("rp-screens-layer"),
        nvlBox: document.getElementById("rp-nvl-box"),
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
        modalClose: document.getElementById("rp-modal-close"),
        videoLayer: document.getElementById("rp-video-layer"),
        videoEl: document.getElementById("rp-video-el"),
        videoSkip: document.getElementById("rp-video-skip"),
        inpModal: document.getElementById("rp-input-modal"),
        inpPrompt: document.getElementById("rp-input-prompt"),
        inpField: document.getElementById("rp-input-field"),
        inpOk: document.getElementById("rp-input-ok"),
        inpCancel: document.getElementById("rp-input-cancel"),
        lightbox: document.getElementById("rp-lightbox"),
        lightboxImg: document.getElementById("rp-lightbox-img"),
        lightboxCap: document.getElementById("rp-lightbox-cap"),
        dbgPanel: document.getElementById("rp-debug-panel"),
        dbgBody: document.getElementById("rp-dbg-body"),
        dbgReplIn: document.getElementById("rp-dbg-repl-in"),
        dbgReplBtn: document.getElementById("rp-dbg-repl-btn"),
        dbgCopy: document.getElementById("rp-dbg-copy"),
        dbgClear: document.getElementById("rp-dbg-clear"),
        dbgClose: document.getElementById("rp-dbg-close"),
        fxCanvas: document.getElementById("rp-fx-canvas"),
        sidePortrait: document.getElementById("rp-side-portrait"),
        bubble: document.getElementById("rp-bubble"),
        bubbleWho: document.getElementById("rp-bubble-who"),
        bubbleText: document.getElementById("rp-bubble-text"),
        uiRestore: document.getElementById("rp-ui-restore"),
        achToast: document.getElementById("rp-ach-toast"),
        achToastTitle: document.getElementById("rp-ach-toast-title"),
        splash: document.getElementById("rp-splash"),
        splashTitle: document.getElementById("rp-splash-title"),
        saveFileIn: document.getElementById("rp-save-file-in"),
        skipInd: document.getElementById("rp-skip-indicator"),
        gmQuit: document.getElementById("rp-gm-quit"),
        confirm: document.getElementById("rp-confirm"),
        confirmMsg: document.getElementById("rp-confirm-msg"),
        confirmYes: document.getElementById("rp-confirm-yes"),
        confirmNo: document.getElementById("rp-confirm-no")
      };
    },

    bindEvents: function () {
      const self = this;
      if (this._bound) return;
      this._bound = true;

      this.el.clickCatch.addEventListener("click", function () { if (self.uiHidden) self.setUiHidden(false); else self.advance(); });
      if (this.el.uiRestore) this.el.uiRestore.addEventListener("click", function (e) { e.stopPropagation(); self.setUiHidden(false); });
      if (this.el.bubble) this.el.bubble.addEventListener("click", function (e) { e.stopPropagation(); self.advance(); });
      this.el.stage.addEventListener("touchstart", function (e) {
        if (e.touches && e.touches.length === 1) {
          self._lastTouchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
        }
      }, { passive: true });
      this.el.stage.addEventListener("touchend", function (e) {
        if (!self._lastTouchStart || self.waitingInput || self.el.modal.classList.contains("visible") || self.el.mainMenu.classList.contains("visible")) return;
        const tch = e.changedTouches && e.changedTouches[0];
        if (!tch) return;
        const dx = tch.clientX - self._lastTouchStart.x;
        const dy = tch.clientY - self._lastTouchStart.y;
        const dt = Date.now() - self._lastTouchStart.t;
        self._lastTouchStart = null;
        if (dt > 550) return;
        if (Math.abs(dy) > 65 && Math.abs(dy) > Math.abs(dx) * 1.4) {
          if (dy > 0) self.setUiHidden(true);
          else self.openHistoryModal();
        } else if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          if (dx > 0) self.doRollback();
          else self.advance();
        }
      }, { passive: true });
      this.el.textbox.addEventListener("click", function (e) {
        if (e.target.closest(".rp-qbtn")) return;
        self.advance();
      });
      if (this.el.nvlBox) {
        this.el.nvlBox.addEventListener("click", function () { self.advance(); });
      }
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
          self.handleQuickAction(btn.getAttribute("data-act"));
        });
      });

      document.querySelectorAll(".rp-mm-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const act = btn.getAttribute("data-mm");
          if (act === "start") self.startGame("");
          else if (act === "load") self.openSaveModal("load");
          else if (act === "gallery") self.openGalleryModal();
          else if (act === "achievements") self.openAchievementsModal();
          else if (act === "prefs") self.openPrefsModal();
          else if (act === "about") self.openAboutModal();
          else if (act === "help") self.openHelpModal();
          else if (act === "quit") self.quitDesktop();
        });
      });

      document.querySelectorAll(".rp-gm-navbtn[data-gm]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const gm = btn.getAttribute("data-gm");
          if (gm === "history") self.openHistoryModal();
          else if (gm === "save") self.openSaveModal("save");
          else if (gm === "load") self.openSaveModal("load");
          else if (gm === "gallery") self.openGalleryModal();
          else if (gm === "achievements") self.openAchievementsModal();
          else if (gm === "prefs") self.openPrefsModal();
          else if (gm === "about") self.openAboutModal();
          else if (gm === "help") self.openHelpModal();
          else if (gm === "main") {
            self.confirmAction("Вы уверены, что хотите вернуться в главное меню?\nНесохранённый прогресс будет потерян.", function () {
              self.closeModal(); self.openMainMenu();
            });
          } else if (gm === "quit") {
            self.confirmAction("Вы уверены, что хотите выйти?", function () { self.quitDesktop(); });
          }
        });
      });

      document.addEventListener("keydown", function (e) {
        if (self.waitingInput) return;
        if (self.el.modal.classList.contains("visible")) {
          if (e.key === "Escape") self.closeModal();
          return;
        }
        if (self.el.mainMenu.classList.contains("visible")) return;
        if (e.key === "F12") { e.preventDefault(); self.toggleDebugPanel(); return; }
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          self.advance();
        } else if (e.key === "Escape") {
          self.openMainMenu();
        }
      });
      if (this.el.videoSkip) {
        this.el.videoSkip.addEventListener("click", function (e) { e.stopPropagation(); self.finishVideo(); });
      }
      if (this.el.lightbox) {
        this.el.lightbox.addEventListener("click", function () { self.el.lightbox.classList.remove("visible"); });
      }
      if (this.el.confirmYes) {
        this.el.confirmYes.addEventListener("click", function () {
          const cb = self._confirmYesCb;
          self._confirmYesCb = null;
          self.el.confirm.classList.remove("visible");
          if (cb) cb();
        });
      }
      if (this.el.confirmNo) {
        this.el.confirmNo.addEventListener("click", function () {
          self._confirmYesCb = null;
          self.el.confirm.classList.remove("visible");
        });
      }
      if (this.el.inpOk) {
        this.el.inpOk.addEventListener("click", function () { self.submitInputModal(false); });
      }
      if (this.el.inpCancel) {
        this.el.inpCancel.addEventListener("click", function () { self.submitInputModal(true); });
      }
      if (this.el.inpField) {
        this.el.inpField.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); self.submitInputModal(false); }
        });
      }
      if (this.el.dbgClose) {
        this.el.dbgClose.addEventListener("click", function () { self.el.dbgPanel.classList.remove("visible"); });
      }
      if (this.el.dbgClear) {
        this.el.dbgClear.addEventListener("click", function () { self.consoleLog = []; self.renderDebugPanel(); });
      }
      if (this.el.dbgCopy) {
        this.el.dbgCopy.addEventListener("click", function () {
          self.copyText(self.el.dbgBody.innerText || "");
          self.showNotify("Лог скопирован");
        });
      }
      if (this.el.dbgReplBtn) {
        this.el.dbgReplBtn.addEventListener("click", function () { self.runDebugRepl(); });
      }
      if (this.el.dbgReplIn) {
        this.el.dbgReplIn.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); self.runDebugRepl(); }
        });
      }
      document.querySelectorAll(".rp-dbg-tab").forEach(function (t) {
        t.addEventListener("click", function () {
          self.activeDbgTab = t.getAttribute("data-dbg");
          document.querySelectorAll(".rp-dbg-tab").forEach(function (b) { b.classList.toggle("active", b === t); });
          self.renderDebugPanel();
        });
      });
    },

    boot: function (project, opts) {
      opts = opts || {};
      this.cacheDom();
      this.bindEvents();
      this.project = project;
      this.mediaBase = project.mediaBase || "";
      CPython.detect(project.id || "default");

      const files = project.files || { "script.rpy": 'метка старт:\n    "Добавьте текст в script.rpy"\n    вернуть\n' };
      this.parsed = parseScriptFiles(files);

      const title = (project.title || this.parsed.config.name || "RenPocket").trim();
      const version = (project.version || this.parsed.config.version || "1.0.0").trim();
      document.title = title;
      this.el.mmTitle.textContent = title;
      this.el.mmVersion.textContent = "v" + version;

      const setCssColor = (val, varName) => {
        if (val && /^#[0-9a-fA-F]{3,8}$/.test(val)) document.documentElement.style.setProperty(varName, val);
      };
      setCssColor(this.parsed.config.accent_color, "--rp-accent");
      setCssColor(this.parsed.config.hover_color || this.parsed.config.accent_color, "--rp-hover");
      setCssColor(this.parsed.config.idle_color, "--rp-idle-nav");
      setCssColor(this.parsed.config.selected_color, "--rp-selected");
      setCssColor(this.parsed.config.muted_color, "--rp-muted");
      setCssColor(this.parsed.config.name_color, "--rp-name-color");
      setCssColor(this.parsed.config.text_color, "--rp-text");
      setCssColor(this.parsed.config.choice_color, "--rp-choice-color");
      if (this.parsed.config.textbox_height && Number(this.parsed.config.textbox_height) > 40) {
        document.documentElement.style.setProperty("--rp-textbox-h", (Number(this.parsed.config.textbox_height) / 720 * 100).toFixed(2) + "cqh");
      }
      if (this.parsed.config.dialogue_width && Number(this.parsed.config.dialogue_width) > 200) {
        const padPct = Math.max(2, (1280 - Number(this.parsed.config.dialogue_width)) / 2 / 1280 * 100);
        document.documentElement.style.setProperty("--rp-dialogue-pad", padPct.toFixed(2) + "%");
      }
      this.registerCustomFonts();
      if (this.parsed.config.textbox_opacity != null) {
        const op = Math.max(0.1, Math.min(1, Number(this.parsed.config.textbox_opacity)));
        document.documentElement.style.setProperty("--rp-box-alpha", String(op));
      }
      this._cgRegistry = (this.parsed.cgRegistry || []).slice();
      this._achRegistry = (this.parsed.achRegistry || []).slice();
      if (this.el.splashTitle) this.el.splashTitle.textContent = title;
      if (this.parsed.config.textbox_bg) {
        this.el.textbox.classList.add("has-custom-bg");
        this.el.textbox.style.backgroundImage = 'url("' + this.resolveAssetUrl(this.parsed.config.textbox_bg) + '")';
      }
      if (this.parsed.config.text_size && Number(this.parsed.config.text_size) > 10) {
        this.el.text.style.fontSize = Number(this.parsed.config.text_size) + "px";
      }
      if (this.parsed.config.window_icon) {
        const iconUrl = this.resolveAssetUrl(this.parsed.config.window_icon);
        let link = document.querySelector('link[rel="icon"]');
        if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
        link.href = iconUrl;
      }

      this.isDesktopRunner = /^https?:\/\/127\.0\.0\.1:\d+$/.test(location.origin);
      if (this.isDesktopRunner) {
        this.el.mmQuit.style.display = "block";
        if (this.el.gmQuit) this.el.gmQuit.style.display = "block";
        setInterval(function () { fetch("/__ping", { method: "POST" }).catch(function () {}); }, 25000);
      }

      this.loadPrefs();
      if (this.prefs.boxOpacity != null) document.documentElement.style.setProperty("--rp-box-alpha", String(this.prefs.boxOpacity));
      this.loadSavesStore().then(() => {
        // Initialize persistent defaults if missing
        Object.keys(this.parsed.defaults || {}).forEach((k) => {
          if (k.startsWith("__pers_init__")) {
            const pk = k.slice("__pers_init__".length);
            if (!Object.prototype.hasOwnProperty.call(this.persistent, pk)) {
              this.persistent[pk] = deepClone(this.parsed.defaults[k]);
            }
          }
        });

        if (this.parsed.errors.length > 0 && opts.autoplay) {
          if (this.el.splash) this.el.splash.classList.add("gone");
          this.showError(this.formatErrors());
          return;
        }
        this.renderMenuBackground();
        if (opts.autoplay || opts.startLabel) this.startGame(opts.startLabel || "");
        else this.openMainMenu();
        if (this.el.splash) {
          setTimeout(() => { this.el.splash.classList.add("gone"); }, 120);
        }
      }).catch((err) => {
        if (this.el.splash) this.el.splash.classList.add("gone");
        this.showError("Ошибка инициализации:\n" + (err && err.message ? err.message : err));
      });
    },

    formatErrors: function () {
      return this.parsed.errors.map(function (e) { return e.file + ":" + e.line + " — " + e.msg; }).join("\n");
    },

    resolveAssetUrl: function (rawPath) {
      if (!rawPath) return "";
      if (this.project && this.project.dataUrls && this.project.dataUrls[rawPath]) return this.project.dataUrls[rawPath];
      if (/^(data:|https?:|blob:)/.test(rawPath)) return rawPath;
      const clean = rawPath.replace(/^\/+/, "");
      if (this.project && this.project.dataUrls && this.project.dataUrls[clean]) return this.project.dataUrls[clean];
      return this.mediaBase ? (this.mediaBase.replace(/\/+$/, "") + "/" + clean) : clean;
    },

    resolveImageKey: function (key) {
      const norm = String(key || "").trim().replace(/\s+/g, " ");
      if (!norm) return "";
      if (/^#[0-9a-fA-F]{3,8}$/.test(norm)) return norm;
      if (norm === "black" || norm === "чёрный" || norm === "черный") return "#000000";
      if (norm === "white" || norm === "белый") return "#ffffff";
      if (this.parsed.images[norm]) return this.resolveAssetUrl(this.parsed.images[norm]);
      if (norm[0] === '"' || norm[0] === "'") {
        const q = readQuoted(norm, 0);
        if (q) return this.resolveAssetUrl(q.value);
      }
      if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(norm)) return this.resolveAssetUrl(norm);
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
        this.el.bg.style.backgroundImage = 'url("' + this.resolveAssetUrl(bg) + '")';
        this.el.bg.style.backgroundColor = "#191c22";
      } else {
        this.el.bg.style.backgroundImage = "linear-gradient(180deg, #252a32 0%, #191c22 100%)";
      }
    },

    resetState: function (startLabel) {
      this.stopAllTimers();
      this.clearAllScreens();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();
      this.history = [];
      this.rollback = [];
      this.waitingChoice = false;
      this.waitingClick = false;
      this.waitingCentered = false;
      this.waitingScreenCall = false;
      this.waitingInlineWait = false;
      this.windowMode = "auto";
      this.nvlForceMode = false;
      this.bubbleForceMode = false;
      this.setUiHidden(false);
      this.setWeather("none");
      this.setBgBlur(0);
      this.stopAudio("ambient", 0);
      this.stopAudio("voice", 0);
      if (this.el.bubble) this.el.bubble.classList.remove("visible");
      if (this.el.sidePortrait) this.el.sidePortrait.classList.remove("visible");
      this.el.choices.classList.remove("visible");
      this.el.centered.classList.remove("visible");
      if (this.el.nvlBox) { this.el.nvlBox.innerHTML = ""; this.el.nvlBox.classList.remove("visible"); }
      if (this.el.textFloat) this.el.textFloat.innerHTML = "";
      this.el.stage.style.transform = "";

      const lbl = startLabel && this.parsed.labels[startLabel] ? startLabel : this.parsed.startKey;
      const startStmts = this.parsed.labels[lbl] || [];
      const vars = {};
      Object.keys(this.parsed.defaults || {}).forEach((k) => {
        if (!k.startsWith("__pers_init__")) vars[k] = deepClone(this.parsed.defaults[k]);
      });
      this.state = {
        vars: vars,
        frames: [{ label: lbl, blockId: startStmts.__blockId || "", stmts: startStmts, idx: 0 }],
        bg: "#191c22",
        bgProps: {},
        chars: {},
        music: null,
        lastSay: null,
        nvlLog: [],
        pickedChoices: {}
      };
      this.seenLabels[lbl] = true;
      if (CPython.available) {
        CPython.call({ op: "reset", keepPersistent: true, labels: Object.keys(this.parsed.labels || {}) });
        CPython.call({ op: "load_vars", vars: vars, persistent: this.persistent });
        (this.parsed.initBlocks || []).forEach((ib) => {
          if (ib.isPy) {
            const resp = CPython.call({
              op: "exec",
              code: buildPyBlockSource(ib.lines, ib.baseIndent),
              file: ib.file || "<init>"
            });
            if (resp && resp.ok) this.applyPyResponse(resp);
          }
        });
        this.syncPyMeta();
      }
      this.renderChars();
      this.applyBg("#191c22", "none");
    },

    startGame: function (startLabel) {
      const target = startLabel || this.parsed.startKey;
      if (this.parsed.errors.length > 0 && !this.parsed.labels[target]) {
        this.showError(this.formatErrors());
        return;
      }
      if (!Object.keys(this.parsed.labels).length) {
        this.showError("В проекте нет ни одной метки 'метка старт:' / 'label start:'.");
        return;
      }
      this.resetState(target);
      this.el.mainMenu.classList.remove("visible");
      this.el.dialogueWrap.classList.add("visible");
      this.stepLoop();
    },

    openMainMenu: function () {
      this.stopAllTimers();
      this.clearAllScreens();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();
      this.el.choices.classList.remove("visible");
      this.el.dialogueWrap.classList.remove("visible");
      this.el.centered.classList.remove("visible");
      if (this.el.nvlBox) this.el.nvlBox.classList.remove("visible");
      if (this.el.textFloat) this.el.textFloat.innerHTML = "";
      this.el.chars.innerHTML = "";
      this.renderMenuBackground();
      this.el.mainMenu.classList.add("visible");
    },

    stopAllTimers: function () {
      clearInterval(this.typingTimer);
      clearTimeout(this.autoTimer);
      clearTimeout(this.skipTimer);
      clearTimeout(this.pauseTimer);
      this.activeScreenTimers.forEach(function (id) { clearTimeout(id); });
      this.activeScreenTimers = [];
      this.typingTimer = null;
      this.autoTimer = null;
      this.skipTimer = null;
      this.pauseTimer = null;
    },

    jumpToLabel: function (lbl) {
      if (!this.parsed.labels[lbl]) {
        this.showError("Метка не найдена: " + lbl);
        return false;
      }
      const stmts = this.parsed.labels[lbl];
      this.state.frames = [{ label: lbl, blockId: stmts.__blockId || "", stmts: stmts, idx: 0 }];
      this.seenLabels[lbl] = true;
      this.syncPyMeta();
      return true;
    },

    callLabel: function (lbl) {
      if (!this.parsed.labels[lbl]) {
        this.showError("Метка не найдена: " + lbl);
        return false;
      }
      const stmts = this.parsed.labels[lbl];
      this.state.frames.push({ label: lbl, blockId: stmts.__blockId || "", stmts: stmts, idx: 0 });
      this.seenLabels[lbl] = true;
      this.syncPyMeta();
      return true;
    },

    snapshotForRollback: function () {
      const snap = {
        vars: deepClone(this.state.vars),
        frames: this.state.frames.map(function (f) { return { label: f.label || "", blockId: f.blockId || "", stmts: f.stmts, idx: f.idx }; }),
        bg: this.state.bg,
        bgProps: deepClone(this.state.bgProps || {}),
        chars: deepClone(this.state.chars),
        music: this.state.music,
        ambient: this.state.ambient || null,
        bgBlur: this.bgBlur || 0,
        weather: this.weatherKind || "none",
        nvlForceMode: Boolean(this.nvlForceMode),
        bubbleForceMode: Boolean(this.bubbleForceMode),
        openScreens: deepClone(this._openScreens || {}),
        nvlLog: deepClone(this.state.nvlLog || []),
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
      this.rollback.pop();
      const prev = this.rollback.pop();
      this.state.vars = deepClone(prev.vars);
      if (CPython.available) {
        CPython.call({ op: "reset", keepPersistent: true, labels: Object.keys(this.parsed.labels || {}) });
        CPython.call({ op: "load_vars", vars: this.state.vars, persistent: this.persistent });
      }
      this.state.frames = prev.frames.map(function (f) { return { label: f.label, blockId: f.blockId, stmts: f.stmts, idx: f.idx }; });
      this.state.bg = prev.bg;
      this.state.chars = deepClone(prev.chars);
      this.state.music = prev.music;
      this.state.nvlLog = deepClone(prev.nvlLog || []);
      this.applyBg(prev.bg, "none", prev.bgProps || {});
      this.renderChars();
      this.el.choices.classList.remove("visible");
      this.waitingChoice = false;
      this.waitingInlineWait = false;
      if (prev.lastSay) this.displaySay(prev.lastSay, true);
      else this.stepLoop();
    },

    stepLoop: function () {
      if (!this.state) return;
      const env = this.makeEnv();
      let guard = 0;
      while (guard++ < 400) {
        if (this.state.frames.length === 0) { this.openMainMenu(); return; }
        const top = this.state.frames[this.state.frames.length - 1];
        if (top.loopCond) {
          if (top.idx >= top.stmts.length) {
            if (isPyTruthy(this.evalSmart(top.loopCond, "<while>"))) {
              top.idx = 0;
              continue;
            } else {
              this.state.frames.pop();
              continue;
            }
          }
        } else if (top.idx >= top.stmts.length) {
          this.state.frames.pop();
          continue;
        }
        const st = top.stmts[top.idx++];

        try {
          if (st.type === "eval") {
            const rc = this.execSmart(st.code, st.file || "<$>");
            if (rc === "NEED_INPUT") return;
          } else if (st.type === "python") {
            if (CPython.available) {
              const rc = this.execSmart(buildPyBlockSource(st.lines, st.baseIndent), st.file || "<python>");
              if (rc === "NEED_INPUT") return;
            } else {
              execPythonBlock(st.lines, env, st.baseIndent);
            }
          } else if (st.type === "video") {
            this.playVideo(st.src, st.skippable !== false);
            return;
          } else if (st.type === "input_stmt") {
            this.openInputModal(st.prompt, st.defVal, (val) => {
              this.state.vars[st.target] = val;
              if (CPython.available) CPython.call({ op: "set_var", name: st.target, value: val });
              this.stepLoop();
            });
            return;
          } else if (st.type === "nvl_cmd") {
            if (st.act === "on" || st.act === "show") {
              this.nvlForceMode = true;
              this.el.dialogueWrap.classList.remove("visible");
              if (this.el.nvlBox) this.el.nvlBox.classList.add("visible");
            } else if (st.act === "off" || st.act === "hide") {
              this.nvlForceMode = false;
              if (this.el.nvlBox) this.el.nvlBox.classList.remove("visible");
              const useBubble = Boolean(st.whoBubble || this.bubbleForceMode);
        if (useBubble && this.el.bubble) {
          this.el.dialogueWrap.classList.remove("visible");
          this.el.bubble.classList.add("visible");
          this.el.bubble.classList.remove("pos-left", "pos-right");
          const charPos = st.whoImage && this.state.chars[st.whoImage] ? this.state.chars[st.whoImage].pos : "center";
          if (charPos === "left" || charPos === "farleft") this.el.bubble.classList.add("pos-left");
          else if (charPos === "right" || charPos === "farright") this.el.bubble.classList.add("pos-right");
          this.el.bubbleWho.textContent = who;
          this.el.bubbleText.innerHTML = rich.fullHtml;
        } else {
          if (this.el.bubble) this.el.bubble.classList.remove("visible");
          if (this.windowMode !== "hide") this.el.dialogueWrap.classList.add("visible");
          if (this.el.sidePortrait) {
            if (st.whoSideImage) {
              const sUrl = this.resolveImageKey(st.whoSideImage);
              this.el.sidePortrait.src = sUrl;
              this.el.sidePortrait.classList.add("visible");
            } else {
              this.el.sidePortrait.classList.remove("visible");
            }
          }
        }
            } else if (st.act === "clear") {
              this.state.nvlLog = [];
              if (this.el.nvlBox) this.el.nvlBox.innerHTML = "";
            }
          } else if (st.type === "achievement_cmd") {
            this.unlockAchievement(st.id, st.title, st.desc);
          } else if (st.type === "cg_cmd") {
            this.unlockCG(st.src, st.title);
          } else if (st.type === "reg_cg_cmd") {
            this.registerCG(st.src, st.title, st.hint);
          } else if (st.type === "reg_ach_cmd") {
            this.registerAchievement(st.id, st.title, st.desc);
          } else if (st.type === "weather_cmd") {
            this.setWeather(st.kind);
          } else if (st.type === "blur_cmd") {
            this.setBgBlur(st.amount);
          } else if (st.type === "bubble_cmd") {
            this.bubbleForceMode = Boolean(st.on);
          } else if (st.type === "jump") {
            const target = st.expr ? String(this.evalSmart(st.expr, st.file)) : st.target;
            if (!this.jumpToLabel(target)) return;
          } else if (st.type === "call") {
            const target = st.expr ? String(this.evalSmart(st.expr, st.file)) : st.target;
            if (!this.callLabel(target)) return;
          } else if (st.type === "return") {
            if (st.expr) {
              const rv = this.evalSmart(st.expr, st.file);
              this.state.vars["_return"] = rv;
              if (CPython.available) CPython.call({ op: "set_var", name: "_return", value: rv });
            }
            this.state.frames.pop();
            if (this.state.frames.length === 0) { this.openMainMenu(); return; }
          } else if (st.type === "window") {
            this.windowMode = st.mode;
            if (st.mode === "hide") this.el.dialogueWrap.classList.remove("visible");
            else if (st.mode === "show") this.el.dialogueWrap.classList.add("visible");
          } else if (st.type === "camera") {
            if (st.reset && !hasVisualProps(st.vp)) {
              this.el.stage.style.transform = "";
              this.el.stage.style.filter = "none";
            } else {
              if (hasVisualProps(st.vp)) {
                this.el.stage.style.transform = buildVisualTransform(st.vp, false);
                this.el.stage.style.filter = st.vp.blur > 0 ? ("blur(" + st.vp.blur + "px)") : "none";
              }
              if (st.transforms && st.transforms.length) {
                st.transforms.forEach((tr) => this.applyTransformToEl(this.el.stage, tr));
              }
            }
          } else if (st.type === "scene") {
            const bgKeyNorm = String(st.image || "").trim().replace(/\s+/g, " ");
            const baseImgVp = (this.parsed.imageProps && this.parsed.imageProps[bgKeyNorm]) || {};
            const bgVp = mergeVisualProps(baseImgVp, st.vp || {});
            const bgVal = this.resolveImageKey(st.image);
            this.state.bg = bgVal;
            this.state.bgProps = bgVp;
            this.state.chars = {};
            if (this.el.textFloat) this.el.textFloat.innerHTML = "";
            this.applyBg(bgVal, st.transition, bgVp);
            if (st.transforms && st.transforms.length) {
              st.transforms.forEach((tr) => this.applyTransformToEl(this.el.bg, tr));
            }
            this.renderChars();
          } else if (st.type === "show") {
            const parts = st.image.split(/\s+/);
            const charTag = st.asTag || parts[0];
            const imgKeyNorm = String(st.image || "").trim().replace(/\s+/g, " ");
            const baseImgVp = (this.parsed.imageProps && this.parsed.imageProps[imgKeyNorm]) || {};
            const prev = this.state.chars[charTag];
            const mergedVp = mergeVisualProps(prev ? prev.vp : baseImgVp, st.vp || {});
            const layered = this.parsed.layeredImages[parts[0]];
            let url = "";
            let layerUrls = null;
            if (layered && layered.length) {
              const attrs = parts.slice(1);
              layerUrls = layered.filter(function (l) {
                return !l.attr || attrs.indexOf(l.attr) !== -1;
              }).map((l) => this.resolveAssetUrl(l.src));
            } else {
              url = this.resolveImageKey(st.image);
            }
            this.state.chars[charTag] = {
              url: url,
              layerUrls: layerUrls,
              pos: st.pos || (prev ? prev.pos : "center"),
              zorder: st.zorder != null ? st.zorder : (prev ? prev.zorder : 1),
              transforms: st.transforms && st.transforms.length ? st.transforms : [],
              vp: mergedVp,
              _trSeq: ((prev && prev._trSeq) || 0) + (st.transforms && st.transforms.length ? 1 : 0),
              tag: charTag
            };
            this.renderChars("", st.transition);
            this.triggerTransition(st.transition);
          } else if (st.type === "hide_text") {
            if (this.el.textFloat) this.el.textFloat.innerHTML = "";
            this.triggerTransition(st.transition);
          } else if (st.type === "show_text") {
            if (this.el.textFloat) {
              const rendered = parseRichSegments(interpolateText(st.text, env)).fullHtml;
              const div = document.createElement("div");
              div.className = "rp-float-text pos-" + (st.pos || "center");
              div.innerHTML = rendered;
              const vp = st.vp || {};
              if (vp.alpha != null) div.style.opacity = String(vp.alpha);
              const tr = buildVisualTransform(vp, true);
              if (tr) div.style.transform = tr;
              if (vp.blur > 0) div.style.filter = "blur(" + vp.blur + "px)";
              this.el.textFloat.innerHTML = "";
              this.el.textFloat.appendChild(div);
            }
            this.triggerTransition(st.transition);
          } else if (st.type === "hide") {
            const charTag = st.image.split(/\s+/)[0];
            delete this.state.chars[charTag];
            this.renderChars("", st.transition);
            this.triggerTransition(st.transition);
          } else if (st.type === "with") {
            this.triggerTransition(st.transition);
          } else if (st.type === "show_screen") {
            this.showScreen(st.name, this.parseScreenCallArgs(st.name, st.argsRaw, env), false);
          } else if (st.type === "hide_screen") {
            this.hideScreen(st.name);
          } else if (st.type === "call_screen") {
            this.waitingScreenCall = true;
            this.showScreen(st.name, this.parseScreenCallArgs(st.name, st.argsRaw, env), true);
            return;
          } else if (st.type === "audio") {
            this.playAudio(st);
          } else if (st.type === "stop_audio") {
            this.stopAudio(st.channel, st.fade || 0);
          } else if (st.type === "notify") {
            this.showNotify(interpolateText(st.text, env));
          } else if (st.type === "pause") {
            const dur = st.duration == null ? 0.8 : st.duration;
            if (this.skipMode) continue;
            this.pauseTimer = setTimeout(() => { this.stepLoop(); }, Math.max(40, dur * 1000));
            return;
          } else if (st.type === "centered") {
            const txt = interpolateText(st.text, env);
            this.el.centeredText.innerHTML = parseRichSegments(txt).fullHtml;
            this.el.centered.classList.add("visible");
            this.waitingCentered = true;
            if (this.skipMode || this.autoMode) {
              this.autoTimer = setTimeout(() => {
                if (this.waitingCentered) {
                  this.waitingCentered = false;
                  this.el.centered.classList.remove("visible");
                  this.stepLoop();
                }
              }, this.skipMode ? 110 : this.prefs.autoDelay);
            }
            return;
          } else if (st.type === "extend") {
            const extra = interpolateText(st.what, env);
            const prevSay = this.state.lastSay || { who: "", whoColor: "#7cc4e8", whoImage: "", what: "" };
            const merged = Object.assign({}, prevSay, { what: prevSay.what + " " + extra });
            this.state.lastSay = merged;
            this.displaySay(merged, false);
            return;
          } else if (st.type === "if") {
            for (let b = 0; b < st.branches.length; b++) {
              const br = st.branches[b];
              if (br.cond === null || isPyTruthy(this.evalSmart(br.cond, st.file))) {
                this.state.frames.push({ label: top.label || "", blockId: br.bodyId || br.body.__blockId || "", stmts: br.body, idx: 0 });
                break;
              }
            }
          } else if (st.type === "while") {
            if (isPyTruthy(this.evalSmart(st.cond, st.file))) {
              this.state.frames.push({ label: top.label || "", blockId: st.bodyId || st.body.__blockId || "", stmts: st.body, idx: 0, loopCond: st.cond });
            }
          } else if (st.type === "menu") {
            this.skipMode = false;
            this.updateQuickButtons();
            this.showChoices(st, top.label || "");
            return;
          } else if (st.type === "say") {
            this.snapshotForRollback();
            this.state.lastSay = st;
            this.displaySay(st, false);
            return;
          }
        } catch (err) {
          if (err && err.__needInput) return;
          this.showError("Ошибка выполнения (" + (st.file || "") + ":" + (st.line || "?") + "):\n" + err.message);
          return;
        }
      }
      this.showError("Превышен лимит шагов (возможно бесконечный цикл перейти/jump без реплик).");
    },

    // -------------------- Screens & Transforms --------------------
    parseScreenCallArgs: function (scrName, rawArgs, env) {
      const def = this.parsed.screens[scrName];
      const out = {};
      if (!def || !rawArgs) return out;
      const parts = splitTopLevelCommas(rawArgs);
      parts.forEach((part, idx) => {
        const kv = splitTopLevelAssign(part);
        if (kv && kv.op === "=") out[kv.lhs] = this.evalSmart(kv.rhs, "<screen>");
        else if (def.params[idx]) out[def.params[idx].split("=")[0].trim()] = this.evalSmart(part, "<screen>");
      });
      return out;
    },

    runScreenAction: function (actionExpr, isCallScreen) {
      const self = this;
      const env = this.makeEnv();
      const s = String(actionExpr || "").trim();
      if (!s) return;

      // List of actions: [SetVariable(...), Jump(...)]
      if (s.startsWith("[") && s.endsWith("]")) {
        splitTopLevelCommas(s.slice(1, -1)).forEach(function (item) {
          self.runScreenAction(item, isCallScreen);
        });
        return;
      }

      const m = s.match(/^([A-Za-z_\u0400-\u04FF]+)\s*\(([\s\S]*)\)$/);
      if (!m) { this.execSmart(s, "<screen>"); return; }
      const fn = m[1];
      const argsRaw = splitTopLevelCommas(m[2]);
      const args = argsRaw.map((a) => { try { return this.evalSmart(a, "<screen>", true); } catch (_) { return a.replace(/^["']|["']$/g, ""); } });

      if (fn === "Jump" || fn === "Перейти") {
        this.clearAllScreens();
        this.waitingScreenCall = false;
        this.jumpToLabel(String(args[0]));
        this.stepLoop();
      } else if (fn === "Call" || fn === "Вызвать") {
        this.clearAllScreens();
        this.waitingScreenCall = false;
        this.callLabel(String(args[0]));
        this.stepLoop();
      } else if (fn === "Return" || fn === "Вернуть") {
        this.state.vars["_return"] = args[0];
        this.clearAllScreens();
        if (isCallScreen || this.waitingScreenCall) {
          this.waitingScreenCall = false;
          this.stepLoop();
        }
      } else if (fn === "SetVariable" || fn === "Установить") {
        assignTarget(String(args[0]), args[1], env);
        this.refreshOpenScreens();
      } else if (fn === "SetPersistent" || fn === "УстановитьПостоянное") {
        this.persistent[String(args[0])] = args[1];
        if (CPython.available) CPython.call({ op: "load_persistent", persistent: this.persistent });
        this.persistSavesStore();
        this.refreshOpenScreens();
      } else if (fn === "ToggleVariable" || fn === "Переключить") {
        const k = String(args[0]);
        const nv = !isPyTruthy(this.evalSmart(k, "<screen>"));
        assignTarget(k, nv, env);
        if (CPython.available) CPython.call({ op: "set_var", name: k, value: nv });
        this.refreshOpenScreens();
      } else if (fn === "Increment" || fn === "Прибавить") {
        const k = String(args[0]);
        const cur = Number(this.evalSmart(k, "<screen>") || 0);
        const nv = cur + Number(args[1] != null ? args[1] : 1);
        assignTarget(k, nv, env);
        if (CPython.available) CPython.call({ op: "set_var", name: k, value: nv });
        this.refreshOpenScreens();
      } else if (fn === "Show" || fn === "ПоказатьЭкран") {
        this.showScreen(String(args[0]), {}, false);
      } else if (fn === "Hide" || fn === "СкрытьЭкран") {
        this.hideScreen(String(args[0]));
      } else if (fn === "Notify" || fn === "Уведомить") {
        this.showNotify(String(args[0] || ""));
      } else if (fn === "Play" || fn === "Играть") {
        this.playAudio({ action: "play", channel: normChannel(String(args[0] || "sound")), src: String(args[1] || ""), fade: 0, volume: 1, loop: false });
      } else if (fn === "Stop" || fn === "Остановить") {
        this.stopAudio(normChannel(String(args[0] || "music")), 0);
      } else if (fn === "UnlockCG" || fn === "ОткрытьCG") {
        this.unlockCG(String(args[0] || ""), String(args[1] || args[0] || ""));
      } else if (fn === "ShowGallery" || fn === "ПоказатьГалерею") {
        this.openGalleryModal();
      } else if (fn === "UnlockAchievement" || fn === "Достижение") {
        this.unlockAchievement(String(args[0] || ""), String(args[1] || args[0] || ""), String(args[2] || ""));
      } else if (fn === "ShowAchievements" || fn === "ПоказатьДостижения") {
        this.openAchievementsModal();
      } else if (fn === "Quit" || fn === "Выход") {
        this.isDesktopRunner ? this.quitDesktop() : this.openMainMenu();
      } else {
        try { execStatement(s, env); } catch (_) {}
      }
    },

    _openScreens: {},

    clearAllScreens: function () {
      this._openScreens = {};
      this.activeScreenTimers.forEach(function (id) { clearTimeout(id); });
      this.activeScreenTimers = [];
      (this._screenKeyListeners || []).forEach(function (fn) { document.removeEventListener("keydown", fn); });
      this._screenKeyListeners = [];
      if (this.el.screens) this.el.screens.innerHTML = "";
    },

    hideScreen: function (name) {
      delete this._openScreens[name];
      if (!this.el.screens) return;
      const node = this.el.screens.querySelector('[data-screen="' + name + '"]');
      if (node) node.remove();
    },

    refreshOpenScreens: function () {
      Object.keys(this._openScreens).forEach((name) => {
        const info = this._openScreens[name];
        this.showScreen(name, info.args, info.isCall);
      });
    },

    showScreen: function (name, args, isCallScreen) {
      const def = this.parsed.screens[name];
      if (!def || !this.el.screens) {
        this.showNotify("Экран не найден: " + name);
        return;
      }
      this.hideScreen(name);
      this._openScreens[name] = { args: args || {}, isCall: Boolean(isCallScreen) };

      const root = document.createElement("div");
      root.className = "rp-screen-root" + (def.modal ? " modal" : "");
      root.setAttribute("data-screen", name);

      const env = this.makeEnv();
      Object.keys(args || {}).forEach(function (k) { env.vars[k] = args[k]; });

      const appendChildList = (parent, list) => {
        let idx = 0;
        while (idx < list.length) {
          const cur = list[idx];
          if (cur.kind === "if") {
            let matched = false;
            try { matched = isPyTruthy(this.evalSmart(cur.expr, "<screen>", true)); } catch (_) {}
            if (matched) (cur.children || []).forEach((ch) => appendChildList(parent, [ch]));
            idx++;
            while (idx < list.length && (list[idx].kind === "elif" || list[idx].kind === "else")) {
              if (!matched) {
                if (list[idx].kind === "else") {
                  matched = true;
                  (list[idx].children || []).forEach((ch) => appendChildList(parent, [ch]));
                } else {
                  let ok = false;
                  try { ok = isPyTruthy(this.evalSmart(list[idx].expr, "<screen>", true)); } catch (_) {}
                  if (ok) { matched = true; (list[idx].children || []).forEach((ch) => appendChildList(parent, [ch])); }
                }
              }
              idx++;
            }
            continue;
          }
          if (cur.kind === "for") {
            const mf = String(cur.expr || "").match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s+(?:in|в|в_списке)\s+(.+)$/);
            if (mf) {
              let arr = [];
              try { arr = this.evalSmart(mf[2], "<screen>", true) || []; } catch (_) {}
              const seq = Array.isArray(arr) ? arr : (typeof arr === "string" ? Array.from(arr) : Object.keys(arr));
              seq.slice(0, 60).forEach((item) => {
                env.vars[mf[1]] = item;
                if (CPython.available) CPython.call({ op: "set_var", name: mf[1], value: item });
                (cur.children || []).forEach((ch) => appendChildList(parent, [ch]));
              });
            }
            idx++; continue;
          }
          parent.appendChild(buildNode(cur));
          idx++;
        }
      };

      const buildNode = (n) => {
        if (!n) return document.createDocumentFragment();
        const p = n.props || {};
        if (n.kind === "timer") {
          const delay = Math.max(0.05, Number(n.labelExpr ? this.evalSmart(n.labelExpr, "<screen>", true) : 1)) * 1000;
          if (p.action) {
            const tid = setTimeout(() => { this.runScreenAction(p.action, isCallScreen); }, delay);
            this.activeScreenTimers.push(tid);
          }
          return document.createDocumentFragment();
        }
        if (n.kind === "key") {
          const kName = String(n.labelExpr ? this.evalSmart(n.labelExpr, "<screen>", true) : "").toLowerCase();
          if (kName && p.action) {
            const listener = (ev) => {
              if (this.waitingInput) return;
              if (ev.key.toLowerCase() === kName) this.runScreenAction(p.action, isCallScreen);
            };
            document.addEventListener("keydown", listener);
            this._screenKeyListeners.push(listener);
          }
          return document.createDocumentFragment();
        }

        let dom;
        if (n.kind === "viewport") {
          dom = document.createElement("div");
          dom.className = "rp-scr-viewport";
          if (p.max_height) dom.style.maxHeight = parseFloat(p.max_height) + "px";
          if (p.height) dom.style.height = parseFloat(p.height) + "px";
          if (p.width) dom.style.width = parseFloat(p.width) + "px";
        } else if (n.kind === "vbox" || n.kind === "hbox" || n.kind === "frame") {
          dom = document.createElement("div");
          dom.className = "rp-scr-" + n.kind;
          if (p.spacing) dom.style.gap = parseFloat(p.spacing) + "px";
          if (p.padding) dom.style.padding = parseFloat(p.padding) + "px";
          if (p.background) dom.style.background = String(this.evalSmart(p.background, "<screen>", true) || p.background);
        } else if (n.kind === "text") {
          dom = document.createElement("div");
          dom.className = "rp-scr-text";
          const txt = n.labelExpr ? interpolateText(String(this.evalSmart(n.labelExpr, "<screen>", true)), env) : "";
          dom.innerHTML = parseRichSegments(txt).fullHtml;
          if (p.color) dom.style.color = String(this.evalSmart(p.color, "<screen>", true) || p.color);
          if (p.size) dom.style.fontSize = parseFloat(p.size) + "px";
        } else if (n.kind === "textbutton") {
          dom = document.createElement("button");
          dom.className = "rp-scr-btn";
          const txt = n.labelExpr ? interpolateText(String(this.evalSmart(n.labelExpr, "<screen>", true)), env) : "Кнопка";
          dom.textContent = txt;
          dom.addEventListener("click", (e) => {
            e.stopPropagation();
            if (p.action) this.runScreenAction(p.action, isCallScreen);
          });
        } else if (n.kind === "add") {
          dom = document.createElement("img");
          dom.className = "rp-scr-img";
          const src = n.labelExpr ? String(this.evalSmart(n.labelExpr, "<screen>", true)) : "";
          dom.src = this.resolveImageKey(src);
        } else if (n.kind === "imagebutton") {
          dom = document.createElement("img");
          dom.className = "rp-scr-imgbtn";
          const idleSrc = this.resolveImageKey(p.idle ? String(this.evalSmart(p.idle, "<screen>", true)) : "");
          const hoverSrc = p.hover ? this.resolveImageKey(String(this.evalSmart(p.hover, "<screen>", true))) : "";
          dom.src = idleSrc;
          if (hoverSrc) {
            dom.addEventListener("pointerenter", () => { dom.src = hoverSrc; });
            dom.addEventListener("pointerleave", () => { dom.src = idleSrc; });
          }
          dom.addEventListener("click", (e) => {
            e.stopPropagation();
            if (p.action) this.runScreenAction(p.action, isCallScreen);
          });
        } else if (n.kind === "bar") {
          dom = document.createElement("div");
          dom.className = "rp-scr-bar";
          const fill = document.createElement("div");
          fill.className = "rp-scr-bar-fill";
          const val = p.value ? Number(this.evalSmart(p.value, "<screen>", true) || 0) : 0;
          const rng = p.range ? Number(this.evalSmart(p.range, "<screen>", true) || 100) : 100;
          fill.style.width = Math.max(0, Math.min(100, (val / Math.max(1, rng)) * 100)) + "%";
          dom.appendChild(fill);
        } else if (n.kind === "input") {
          dom = document.createElement("input");
          dom.type = "text";
          dom.className = "rp-scr-input";
          const varName = p.value ? String(p.value).replace(/^["']|["']$/g, "") : "";
          if (varName) {
            try { dom.value = String(this.evalSmart(varName, "<screen>", true) || ""); } catch (_) {}
            dom.addEventListener("input", () => {
              assignTarget(varName, dom.value, env);
              if (CPython.available) CPython.call({ op: "set_var", name: varName, value: dom.value });
            });
          }
          dom.addEventListener("focus", () => { this.waitingInput = true; });
          dom.addEventListener("blur", () => { this.waitingInput = false; });
        } else if (n.kind === "null") {
          dom = document.createElement("div");
          dom.style.width = (parseFloat(p.width || 8) || 8) + "px";
          dom.style.height = (parseFloat(p.height || 8) || 8) + "px";
        } else {
          dom = document.createElement("div");
        }

        if (p.width != null) dom.style.width = normDim(p.width, 1280);
        if (p.height != null) dom.style.height = normDim(p.height, 720);
        if (p.fit && (n.kind === "add" || n.kind === "imagebutton")) {
          const fv = normFit(p.fit);
          dom.style.objectFit = fv === "100% 100%" ? "fill" : (fv === "auto" ? "none" : (fv || "contain"));
        }
        if (p.alpha != null) dom.style.opacity = String(p.alpha);
        if (p.blur != null && Number(p.blur) > 0) dom.style.filter = "blur(" + p.blur + "px)";
        if (p.zoom != null || p.xzoom != null || p.yzoom != null || p.rotate != null || p.xflip || p.yflip) {
          const scrTr = buildVisualTransform({ zoom: p.zoom, xzoom: p.xzoom, yzoom: p.yzoom, rotate: p.rotate, xflip: p.xflip, yflip: p.yflip }, false);
          if (scrTr) dom.style.transform = scrTr;
        }
        if (p.xalign != null) {
          const xa = Number(p.xalign);
          dom.style.alignSelf = xa <= 0.1 ? "flex-start" : (xa >= 0.9 ? "flex-end" : "center");
        }
        if (p.align) {
          dom.style.position = "absolute";
          dom.style.left = "50%"; dom.style.top = "50%";
          dom.style.transform = "translate(-50%, -50%)";
        }
        if (p.xpos != null && p.ypos != null) {
          dom.style.position = "absolute";
          const xp = Number(p.xpos), yp = Number(p.ypos);
          dom.style.left = (xp <= 1.0 ? xp * 100 + "%" : xp + "px");
          dom.style.top = (yp <= 1.0 ? yp * 100 + "%" : yp + "px");
        }

        appendChildList(dom, n.children || []);
        return dom;
      };

      appendChildList(root, def.nodes || []);
      this.el.screens.appendChild(root);
    },

    applyTransformToEl: function (elNode, trName) {
      const steps = this.parsed.transforms[trName];
      if (!steps || !steps.length || !elNode) return;
      let i = 0;
      const runNext = () => {
        if (!elNode.isConnected) return;
        if (i >= steps.length) return;
        const st = steps[i++];
        if (st.type === "parallel") {
          (st.steps || []).forEach((sub) => {
            if (sub.type === "anim" || sub.type === "set") {
              const sp = sub.props || {};
              const sd = sub.type === "anim" ? (sub.dur || 0.3) : 0;
              elNode.style.transition = sd > 0 ? ("all " + sd + "s " + (sub.easing || "ease")) : "none";
              if (sp.alpha != null) elNode.style.opacity = String(sp.alpha);
              if (sp.zoom != null) elNode.style.transform = "translateX(-50%) scale(" + sp.zoom + ") rotate(" + (sp.rotate || 0) + "deg)";
            }
          });
          setTimeout(runNext, 50);
          return;
        }
        if (st.type === "repeat") { i = 0; runNext(); return; }
        if (st.type === "pause") {
          setTimeout(runNext, Math.max(20, (st.dur || 0.2) * 1000));
          return;
        }
        if (st.type === "set" || st.type === "anim") {
          const p = st.props || {};
          const dur = st.type === "anim" ? (st.dur || 0.3) : 0;
          elNode.style.transition = dur > 0 ? ("all " + dur + "s " + (st.easing || "ease")) : "none";
          if (p.alpha != null) elNode.style.opacity = String(p.alpha);
          const isCentered = (elNode !== this.el.stage && elNode !== this.el.bg);
          if (p.xsize != null) { elNode.style.width = normDim(p.xsize, 1280); elNode.classList.add("rp-custom-size"); }
          if (p.ysize != null) { elNode.style.height = normDim(p.ysize, 720); elNode.classList.add("rp-custom-size"); }
          if (p.blur != null) elNode.style.filter = p.blur > 0 ? ("blur(" + p.blur + "px)") : "none";
          if (p.fit != null) {
            if (elNode === this.el.bg) elNode.style.backgroundSize = p.fit;
            else elNode.style.objectFit = p.fit === "100% 100%" ? "fill" : (p.fit === "auto" ? "none" : p.fit);
          }
          elNode.style.transform = buildVisualTransform(p, isCentered) || "none";
          if (p.xpos != null) elNode.style.left = (p.xpos <= 1 ? p.xpos * 100 + "%" : p.xpos + "px");
          if (p.ypos != null) elNode.style.top = (p.ypos <= 1 ? p.ypos * 100 + "%" : p.ypos + "px");
          if (p.xalign != null) elNode.style.left = (p.xalign * 100) + "%";
          if (p.yalign != null) elNode.style.top = (p.yalign * 100) + "%";
          setTimeout(runNext, Math.max(16, dur * 1000));
        }
      };
      runNext();
    },

    applyBg: function (val, trans, vp) {
      vp = vp || {};
      if (trans === "fade" || trans === "dissolve") {
        this.el.bgPrev.style.backgroundImage = this.el.bg.style.backgroundImage;
        this.el.bgPrev.style.backgroundColor = this.el.bg.style.backgroundColor;
        this.el.bgPrev.style.backgroundSize = this.el.bg.style.backgroundSize || "cover";
        this.el.bgPrev.style.backgroundPosition = this.el.bg.style.backgroundPosition || "center";
        this.el.bgPrev.style.transform = this.el.bg.style.transform || "none";
        this.el.bgPrev.style.filter = this.el.bg.style.filter || "none";
        this.el.bgPrev.style.opacity = "1";
        setTimeout(() => {
          this.el.bgPrev.style.transition = "opacity 0.45s ease";
          this.el.bgPrev.style.opacity = "0";
        }, 20);
      }
      if (!val || /^#/.test(val)) {
        this.el.bg.style.backgroundImage = "none";
        this.el.bg.style.backgroundColor = val || "#191c22";
      } else {
        this.preloadImage(val);
        this.el.bg.style.backgroundImage = 'url("' + val + '")';
        this.el.bg.style.backgroundColor = "#000000";
      }
      this.el.bg.style.backgroundRepeat = "no-repeat";
      const bw = normDim(vp.xsize, 1280);
      const bh = normDim(vp.ysize, 720);
      if (bw || bh) {
        this.el.bg.style.backgroundSize = (bw || "auto") + " " + (bh || "auto");
      } else {
        this.el.bg.style.backgroundSize = vp.fit || "cover";
      }
      this.el.bg.style.backgroundPosition = "center";
      this.el.bg.style.transform = buildVisualTransform(vp, false) || "none";
      this.el.bg.style.opacity = vp.alpha != null ? String(vp.alpha) : "1";
      const blurVal = vp.blur != null ? Number(vp.blur) : 0;
      this.bgBlur = blurVal > 0 ? blurVal : 0;
      this.el.bg.style.filter = blurVal > 0 ? ("blur(" + blurVal + "px)") : "none";
      this.triggerTransition(trans);
    },

    triggerTransition: function (trans) {
      if (!trans || trans === "none" || (this.skipMode && this.prefs.skipTransitions)) return;
      if (trans === "flash") {
        this.el.flash.style.opacity = "0.9";
        setTimeout(() => { this.el.flash.style.opacity = "0"; }, 180);
      } else if (trans === "vpunch" || trans === "hpunch") {
        this.el.stage.classList.remove("anim-vpunch", "anim-hpunch");
        void this.el.stage.offsetWidth;
        this.el.stage.classList.add("anim-" + trans);
      }
    },

    renderChars: function (activeSpeaker, enterTrans) {
      const container = this.el.chars;
      const keys = Object.keys(this.state.chars).sort((a, b) => {
        return (this.state.chars[a].zorder || 1) - (this.state.chars[b].zorder || 1);
      });
      Array.from(container.children).forEach((el) => {
        const t = el.getAttribute("data-tag");
        if (t && !this.state.chars[t] && !el._exiting) {
          el._exiting = true;
          const cls = (enterTrans && /^(moveinleft|moveinright|zoomin|fade|dissolve)$/.test(enterTrans)) ? ("exit-" + enterTrans) : "exit-fade";
          el.classList.add(cls);
          setTimeout(() => { if (el.parentNode) el.remove(); }, 320);
        }
      });
      keys.forEach((tag) => {
        const info = this.state.chars[tag];
        let node = container.querySelector('[data-tag="' + tag + '"]');
        const isNew = !node;
        if (isNew) {
          if (info.layerUrls && info.layerUrls.length) {
            node = document.createElement("div");
            node.className = "rp-char rp-char-layered pos-" + (info.pos || "center");
            info.layerUrls.forEach(function (u) { const im = document.createElement("img"); im.src = u; node.appendChild(im); });
          } else {
            node = document.createElement("img");
            node.className = "rp-char pos-" + (info.pos || "center");
            this.preloadImage(info.url);
            node.src = info.url;
            node.alt = tag;
          }
          node.setAttribute("data-tag", tag);
          if (enterTrans && /^(moveinleft|moveinright|zoomin|fade|dissolve)$/.test(enterTrans)) {
            node.classList.add("enter-" + enterTrans);
          }
          container.appendChild(node);
        } else {
          node.className = "rp-char" + (info.layerUrls && info.layerUrls.length ? " rp-char-layered" : "") + " pos-" + (info.pos || "center");
          if (!info.layerUrls && node.src !== info.url) node.src = info.url;
        }
        node.style.zIndex = String(info.zorder || 1);
        node.classList.toggle("dimmed", Boolean(activeSpeaker && activeSpeaker !== tag && keys.length > 1));
        const vp = info.vp || {};
        const cw = normDim(vp.xsize, 1280);
        const ch = normDim(vp.ysize, 720);
        node.classList.toggle("rp-custom-size", Boolean(cw || ch || (vp.zoom != null && vp.zoom !== 1) || vp.xzoom != null || vp.yzoom != null));
        node.style.width = cw || "";
        node.style.height = ch || "";
        if (!info.layerUrls && vp.fit) {
          node.style.objectFit = vp.fit === "100% 100%" ? "fill" : (vp.fit === "auto" ? "none" : vp.fit);
        } else if (!info.layerUrls) {
          node.style.objectFit = "contain";
        }
        node.style.opacity = vp.alpha != null ? String(vp.alpha) : "";
        node.style.filter = vp.blur > 0 ? ("blur(" + vp.blur + "px)") : "";
        const trCss = buildVisualTransform(vp, true);
        if (trCss) node.style.transform = trCss;
        else node.style.transform = "";
        if (info.transforms && info.transforms.length && (isNew || node._appliedTrSeq !== info._trSeq)) {
          node._appliedTrSeq = info._trSeq;
          info.transforms.forEach((tr) => this.applyTransformToEl(node, tr));
        }
      });
    },

    // -------------------- Dialogue & Inline Waits --------------------
    displaySay: function (st, isFromRollback) {
      const env = this.makeEnv();
      const isNvl = Boolean(st.nvl || this.nvlForceMode);
      this.currentSayIsNvl = isNvl;
      this.waitingChoice = false;
      this.waitingClick = true;
      this.waitingInlineWait = false;
      this.el.choices.classList.remove("visible");
      this.el.ctc.classList.remove("visible");

      const who = interpolateText(this.translateText(st.who || ""), env);
      const rawText = interpolateText(this.translateText(st.what || ""), env);
      const lineHash = this.hashLine(who, rawText);
      if (!this.persistent._seen_lines || typeof this.persistent._seen_lines !== "object") this.persistent._seen_lines = {};
      const wasSeen = Boolean(this.persistent._seen_lines[lineHash]);
      if (!wasSeen) {
        this.persistent._seen_lines[lineHash] = 1;
        this.persistSavesStore();
      }
      if (this.skipMode && !this.prefs.skipUnseen && !wasSeen && !isFromRollback) {
        this.skipMode = false;
        this.updateQuickButtons();
        this.showNotify("Остановлено: непрочитанная реплика");
      }
      const rich = parseRichSegments(rawText);
      this.currentSegments = rich.segments;
      this.currentSegIdx = 0;
      this.currentBuiltHtml = "";
      this.currentPlainText = stripHtmlTags(rich.fullHtml);
      this.currentNoWait = rich.noWait;

      if (isNvl && this.el.nvlBox) {
        this.el.dialogueWrap.classList.remove("visible");
        this.el.nvlBox.classList.add("visible");
        if (!isFromRollback) {
          this.state.nvlLog.push({ who: who, color: st.whoColor || "#7cc4e8", html: rich.fullHtml });
          if (this.state.nvlLog.length > 20) this.state.nvlLog.shift();
        }
        this.el.nvlBox.innerHTML = this.state.nvlLog.map(function (entry) {
          return '<div class="rp-nvl-entry">' +
            (entry.who ? '<span class="rp-nvl-who" style="color:' + escapeHtml(entry.color) + '">' + escapeHtml(entry.who) + "</span> " : "") +
            '<span class="rp-nvl-text">' + entry.html + "</span></div>";
        }).join("");
        this.el.nvlBox.scrollTop = this.el.nvlBox.scrollHeight;
      } else {
        if (this.el.nvlBox) this.el.nvlBox.classList.remove("visible");
        const useBubble = Boolean(st.whoBubble || this.bubbleForceMode);
        if (useBubble && this.el.bubble) {
          this.el.dialogueWrap.classList.remove("visible");
          this.el.bubble.classList.add("visible");
          this.el.bubble.classList.remove("pos-left", "pos-right");
          const charPos = st.whoImage && this.state.chars[st.whoImage] ? this.state.chars[st.whoImage].pos : "center";
          if (charPos === "left" || charPos === "farleft") this.el.bubble.classList.add("pos-left");
          else if (charPos === "right" || charPos === "farright") this.el.bubble.classList.add("pos-right");
          this.el.bubbleWho.textContent = who;
          this.el.bubbleText.innerHTML = rich.fullHtml;
        } else {
          if (this.el.bubble) this.el.bubble.classList.remove("visible");
          if (this.windowMode !== "hide") this.el.dialogueWrap.classList.add("visible");
          if (this.el.sidePortrait) {
            if (st.whoSideImage) {
              const sUrl = this.resolveImageKey(st.whoSideImage);
              this.el.sidePortrait.src = sUrl;
              this.el.sidePortrait.classList.add("visible");
            } else {
              this.el.sidePortrait.classList.remove("visible");
            }
          }
        }
        if (who) {
          this.el.namebox.textContent = who;
          this.el.namebox.style.color = st.whoColor || "#7cc4e8";
          this.el.namebox.classList.add("visible");
        } else {
          this.el.namebox.classList.remove("visible");
        }
      }

      if (st.whoImage && st.whoExpr && this.state.chars[st.whoImage]) {
        this.state.chars[st.whoImage].url = this.resolveImageKey(st.whoImage + " " + st.whoExpr);
      }
      this.renderChars(st.whoImage || "");

      if (!isFromRollback) {
        this.history.push({ who: who, color: st.whoColor || "", what: this.currentPlainText });
        if (this.history.length > 150) this.history.shift();
      }

      clearInterval(this.typingTimer);
      clearTimeout(this.autoTimer);

      if (isNvl || this.skipMode || this.prefs.textSpeed >= 95) {
        this.finishAllSegments();
        if (this.skipMode) this.skipTimer = setTimeout(() => { this.advance(); }, 95);
        return;
      }

      this.playNextSegment();
    },

    playNextSegment: function () {
      const seg = this.currentSegments[this.currentSegIdx];
      if (!seg) { this.finishAllSegments(); return; }
      const segPlain = stripHtmlTags(seg.html);
      const chars = Array.from(segPlain);
      const baseHtml = this.currentBuiltHtml;
      this.isTyping = true;
      this.waitingInlineWait = false;

      if (!chars.length) {
        this.finishCurrentSegment();
        return;
      }
      let idx = 0;
      const delay = Math.max(8, Math.round(68 - this.prefs.textSpeed * 0.65));
      clearInterval(this.typingTimer);
      this.typingTimer = setInterval(() => {
        idx++;
        if (idx >= chars.length) {
          this.finishCurrentSegment();
        } else {
          const chCur = chars[idx - 1];
          if (chCur && !/\s/.test(chCur)) this.playBlip(this.state && this.state.lastSay && this.state.lastSay.whoBlip);
          this.el.text.innerHTML = baseHtml + escapeHtml(chars.slice(0, idx).join(""));
        }
      }, delay);
    },

    finishCurrentSegment: function () {
      clearInterval(this.typingTimer);
      this.typingTimer = null;
      this.isTyping = false;
      const seg = this.currentSegments[this.currentSegIdx];
      if (!seg) { this.finishAllSegments(); return; }
      this.currentBuiltHtml += seg.html;
      if (seg.waitType === "p") this.currentBuiltHtml += "<br/>";
      this.el.text.innerHTML = this.currentBuiltHtml;

      const hasMore = this.currentSegIdx < this.currentSegments.length - 1;
      if (hasMore && seg.waitType) {
        this.currentSegIdx++;
        if (seg.waitDur != null) {
          this.waitingInlineWait = true;
          this.pauseTimer = setTimeout(() => {
            this.waitingInlineWait = false;
            this.playNextSegment();
          }, Math.max(40, seg.waitDur * 1000));
          return;
        }
        this.waitingInlineWait = true;
        this.el.ctc.classList.add("visible");
        return;
      }
      this.finishAllSegments();
    },

    finishAllSegments: function () {
      clearInterval(this.typingTimer);
      this.typingTimer = null;
      this.isTyping = false;
      this.waitingInlineWait = false;
      this.currentBuiltHtml = this.currentSegments.map(function (s) {
        return s.html + (s.waitType === "p" ? "<br/>" : "");
      }).join("");
      if (!this.currentSayIsNvl) this.el.text.innerHTML = this.currentBuiltHtml;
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
      if (this.waitingInput || this.waitingScreenCall) return;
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
        this.finishCurrentSegment();
        return;
      }
      if (this.waitingInlineWait) {
        clearTimeout(this.pauseTimer);
        this.waitingInlineWait = false;
        this.el.ctc.classList.remove("visible");
        this.playNextSegment();
        return;
      }
      if (this.waitingClick) {
        this.waitingClick = false;
        this.el.ctc.classList.remove("visible");
        this.stepLoop();
      }
    },

    showChoices: function (st, currentLabel) {
      const env = this.makeEnv();
      this.waitingChoice = true;
      this.waitingClick = false;
      this.el.choices.innerHTML = "";
      if (st.prompt) {
        this.el.namebox.classList.remove("visible");
        this.el.text.innerHTML = parseRichSegments(interpolateText(st.prompt, env)).fullHtml;
        this.el.dialogueWrap.classList.add("visible");
      }
      const setList = st.setVar ? (Array.isArray(this.state.vars[st.setVar]) ? this.state.vars[st.setVar] : (this.state.vars[st.setVar] = [])) : null;
      const valid = st.choices.filter((c) => {
        if (setList && setList.indexOf(c.text) !== -1) return false;
        if (!c.cond) return true;
        try { return isPyTruthy(this.evalSmart(c.cond, st.file, true)); } catch (_) { return false; }
      });
      valid.forEach((choice) => {
        const btn = document.createElement("button");
        btn.className = "rp-choice-btn";
        btn.innerHTML = parseRichSegments(interpolateText(choice.text, env)).fullHtml;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (setList && setList.indexOf(choice.text) === -1) setList.push(choice.text);
          this.waitingChoice = false;
          this.el.choices.classList.remove("visible");
          if (!this.prefs.skipAfterChoices) { this.skipMode = false; this.updateQuickButtons(); }
          this.saveToSlot("auto");
          this.history.push({ who: "Выбор", what: interpolateText(choice.text, env) });
          this.state.frames.push({ label: currentLabel || "", blockId: choice.bodyId || choice.body.__blockId || "", stmts: choice.body, idx: 0 });
          this.stepLoop();
        });
        this.el.choices.appendChild(btn);
      });
      this.el.choices.classList.add("visible");
    },

    // -------------------- Audio with real fadein / fadeout / queue --------------------
    fadeAudioVolume: function (ch, audioEl, fromVol, toVol, durSec, onDone) {
      if (this.fadeIntervals[ch]) { clearInterval(this.fadeIntervals[ch]); delete this.fadeIntervals[ch]; }
      if (!audioEl || !durSec || durSec <= 0.05) {
        if (audioEl) audioEl.volume = Math.max(0, Math.min(1, toVol));
        if (onDone) onDone();
        return;
      }
      const steps = 16;
      const stepMs = Math.max(20, (durSec * 1000) / steps);
      let k = 0;
      audioEl.volume = Math.max(0, Math.min(1, fromVol));
      this.fadeIntervals[ch] = setInterval(() => {
        k++;
        const t = k / steps;
        if (k >= steps) {
          clearInterval(this.fadeIntervals[ch]);
          delete this.fadeIntervals[ch];
          audioEl.volume = Math.max(0, Math.min(1, toVol));
          if (onDone) onDone();
        } else {
          audioEl.volume = Math.max(0, Math.min(1, fromVol + (toVol - fromVol) * t));
        }
      }, stepMs);
    },

    playAudio: function (st) {
      const ch = st.channel || "sound";
      if (ch === "music" && st.action === "queue" && this.channels.music && !this.channels.music.paused) {
        this.musicQueue.push(st);
        return;
      }
      const url = this.resolveAssetUrl(st.src);
      const baseVol = ch === "music" ? this.prefs.musicVol : (ch === "ambient" ? this.prefs.ambientVol : (ch === "voice" ? this.prefs.voiceVol : this.prefs.sfxVol));
      const targetVol = this.prefs.muteAll ? 0 : Math.max(0, Math.min(1, (st.volume != null ? st.volume : 1) * baseVol));
      try {
        if (ch === "music") {
          this.stopAudio("music", 0);
          this.musicQueue = [];
        } else if (ch === "voice") {
          this.stopAudio("voice", 0);
        }
        const a = new Audio(url);
        a.loop = ch === "music" ? (Boolean(st.loop) && this.musicQueue.length === 0) : Boolean(st.loop);
        a.onended = () => {
          if (ch === "music" && this.musicQueue.length > 0) {
            const nxt = this.musicQueue.shift();
            this.playAudio(Object.assign({}, nxt, { action: "play" }));
          }
        };
        a.volume = st.fade > 0 ? 0 : targetVol;
        a.play().catch(function () {});
        this.channels[ch] = a;
        if (ch === "music" && this.state) this.state.music = st.src;
        if (ch === "ambient" && this.state) this.state.ambient = st.src;
        if (ch === "voice") {
          this.applyDucking(true);
          a.addEventListener("ended", () => { this.applyDucking(false); });
        }
        if (st.fade > 0) this.fadeAudioVolume(ch, a, 0, targetVol, st.fade);
      } catch (_) {}
    },

    stopAudio: function (ch, fadeSec) {
      const a = this.channels[ch];
      if (!a) return;
      if (ch === "music") this.musicQueue = [];
      if (fadeSec > 0.05) {
        this.fadeAudioVolume(ch, a, a.volume, 0, fadeSec, () => {
          a.pause();
          if (this.channels[ch] === a) this.channels[ch] = null;
        });
      } else {
        if (this.fadeIntervals[ch]) { clearInterval(this.fadeIntervals[ch]); delete this.fadeIntervals[ch]; }
        a.pause();
        this.channels[ch] = null;
      }
      if (ch === "music" && this.state) this.state.music = null;
      if (ch === "ambient" && this.state) this.state.ambient = null;
      if (ch === "voice") this.applyDucking(false);
    },

    openInputPromptSync: function (promptText, defVal) {
      // Fallback synchronous browser prompt for $ x = renpy.input(...)
      try {
        const res = window.prompt(promptText, defVal);
        return res == null ? defVal : res;
      } catch (_) {
        return defVal;
      }
    },

    showNotify: function (msg) {
      this.el.notify.textContent = msg;
      this.el.notify.classList.add("visible");
      clearTimeout(this._notifyTimer);
      this._notifyTimer = setTimeout(() => { this.el.notify.classList.remove("visible"); }, 2400);
    },

    updateQuickButtons: function () {
      document.querySelectorAll(".rp-qbtn").forEach((b) => {
        const a = b.getAttribute("data-act");
        b.classList.toggle("active", (a === "auto" && this.autoMode) || (a === "skip" && this.skipMode));
      });
      if (this.el.skipInd) this.el.skipInd.classList.toggle("visible", Boolean(this.skipMode));
    },

    confirmAction: function (msg, onYes) {
      if (!this.el.confirm || !this.el.confirmMsg) { if (onYes) onYes(); return; }
      this.el.confirmMsg.textContent = String(msg || "Вы уверены?");
      this._confirmYesCb = onYes || null;
      this.el.confirm.classList.add("visible");
    },

    applyAllVolumes: function () {
      const m = this.prefs.muteAll ? 0 : 1;
      const d = this._duckActive ? 0.45 : 1;
      if (this.channels.music) this.channels.music.volume = Math.max(0, Math.min(1, this.prefs.musicVol * m * d));
      if (this.channels.ambient) this.channels.ambient.volume = Math.max(0, Math.min(1, this.prefs.ambientVol * m * d));
      if (this.channels.voice) this.channels.voice.volume = Math.max(0, Math.min(1, this.prefs.voiceVol * m));
      if (this.channels.sound) this.channels.sound.volume = Math.max(0, Math.min(1, this.prefs.sfxVol * m));
    },

    playTestTone: function (vol) {
      if (this.prefs.muteAll) return;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 523.25;
        g.gain.value = Math.max(0.01, Math.min(0.35, (vol || 0.7) * 0.25));
        osc.connect(g); g.connect(ctx.destination);
        osc.start();
        setTimeout(() => { osc.stop(); ctx.close().catch(function () {}); }, 160);
      } catch (_) {}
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
      else if (act === "hideui") this.setUiHidden(true);
      else if (act === "debug") this.toggleDebugPanel();
      else if (act === "menu") this.openMainMenu();
    },

    // -------------------- Saves (FULL NESTED STACK) & Persistent --------------------
    storageKey: function () {
      return "rnpk_saves_" + ((this.project && this.project.id) || "default");
    },

    loadSavesStore: function () {
      const applyRaw = (parsed) => {
        this.savesCache = parsed && typeof parsed === "object" ? parsed : {};
        this.persistent = this.savesCache.__persistent && typeof this.savesCache.__persistent === "object"
          ? this.savesCache.__persistent : {};
      };
      if (global.RenPocketPlayerBridge && typeof global.RenPocketPlayerBridge.loadSaves === "function") {
        try {
          const raw = global.RenPocketPlayerBridge.loadSaves();
          applyRaw(raw ? JSON.parse(raw) : {});
        } catch (_) { applyRaw({}); }
        return Promise.resolve();
      }
      if (this.isDesktopRunner) {
        return fetch("/__save", { cache: "no-store" })
          .then((r) => r.json())
          .then((d) => applyRaw(d))
          .catch(() => applyRaw({}));
      }
      try {
        const raw = localStorage.getItem(this.storageKey());
        applyRaw(raw ? JSON.parse(raw) : {});
      } catch (_) { applyRaw({}); }
      return Promise.resolve();
    },

    persistSavesStore: function () {
      this.savesCache.__persistent = this.persistent;
      const json = JSON.stringify(this.savesCache);
      if (global.RenPocketPlayerBridge && typeof global.RenPocketPlayerBridge.saveSaves === "function") {
        try { global.RenPocketPlayerBridge.saveSaves(json); } catch (_) {}
        return;
      }
      if (this.isDesktopRunner) {
        fetch("/__save", { method: "POST", headers: { "Content-Type": "application/json" }, body: json }).catch(function () {});
        return;
      }
      try { localStorage.setItem(this.storageKey(), json); } catch (_) {}
    },

    serializeState: function () {
      const framesSer = this.state.frames.map(function (f) {
        return {
          label: f.label || "",
          blockId: f.blockId || (f.stmts && f.stmts.__blockId) || "",
          idx: f.idx || 0,
          loopCond: f.loopCond || null
        };
      });
      let savedVars = deepClone(this.state.vars);
      if (CPython.available) {
        const d = CPython.call({ op: "dump_vars" });
        if (d && d.ok && d.vars) savedVars = Object.assign(savedVars, d.vars);
      }
      const rootLabel = (framesSer[0] && framesSer[0].label) || this.parsed.startKey;
      return {
        label: rootLabel,
        frames: framesSer,
        vars: savedVars,
        bg: this.state.bg,
        bgProps: deepClone(this.state.bgProps || {}),
        chars: deepClone(this.state.chars),
        music: this.state.music,
        ambient: this.state.ambient || null,
        bgBlur: this.bgBlur || 0,
        weather: this.weatherKind || "none",
        nvlForceMode: Boolean(this.nvlForceMode),
        bubbleForceMode: Boolean(this.bubbleForceMode),
        openScreens: deepClone(this._openScreens || {}),
        nvlLog: deepClone(this.state.nvlLog || []),
        lastSay: this.state.lastSay ? deepClone(this.state.lastSay) : null,
        thumb: this.captureThumbnail(),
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
      if (!data || slotId === "__persistent") return false;
      this.stopAllTimers();
      this.clearAllScreens();
      this.autoMode = false;
      this.skipMode = false;
      this.updateQuickButtons();

      let restoredFrames = [];
      if (Array.isArray(data.frames) && data.frames.length) {
        restoredFrames = data.frames.map((f) => {
          const stmts = (f.blockId && this.parsed.blockRegistry[f.blockId]) ||
                        (f.label && this.parsed.labels[f.label]) || null;
          if (!stmts) return null;
          return { label: f.label || "", blockId: f.blockId || "", stmts: stmts, idx: Math.min(f.idx || 0, stmts.length), loopCond: f.loopCond || null };
        }).filter(Boolean);
      }
      if (!restoredFrames.length) {
        const lbl = this.parsed.labels[data.label] ? data.label : this.parsed.startKey;
        const stmts = this.parsed.labels[lbl] || [];
        restoredFrames = [{ label: lbl, blockId: stmts.__blockId || "", stmts: stmts, idx: 0 }];
      }

      this.state = {
        vars: deepClone(data.vars || {}),
        frames: restoredFrames,
        bg: data.bg || "#191c22",
        bgProps: deepClone(data.bgProps || {}),
        chars: deepClone(data.chars || {}),
        music: data.music || null,
        nvlLog: deepClone(data.nvlLog || []),
        lastSay: data.lastSay || null
      };
      this.el.mainMenu.classList.remove("visible");
      this.el.dialogueWrap.classList.add("visible");
      this.el.choices.classList.remove("visible");
      this.waitingChoice = false;
      if (CPython.available) {
        CPython.call({ op: "reset", keepPersistent: true, labels: Object.keys(this.parsed.labels || {}) });
        CPython.call({ op: "load_vars", vars: this.state.vars, persistent: this.persistent });
      }
      this.applyBg(this.state.bg, "none", this.state.bgProps);
      this.renderChars();
      this.nvlForceMode = Boolean(data.nvlForceMode);
      this.bubbleForceMode = Boolean(data.bubbleForceMode);
      this.setBgBlur(data.bgBlur || 0);
      this.setWeather(data.weather || "none");
      if (data.music) this.playAudio({ action: "play", channel: "music", src: data.music, loop: true, volume: 1, fade: 0 });
      if (data.ambient) this.playAudio({ action: "play", channel: "ambient", src: data.ambient, loop: true, volume: 1, fade: 0 });
      if (data.openScreens && typeof data.openScreens === "object") {
        Object.keys(data.openScreens).forEach((sn) => {
          const info = data.openScreens[sn] || {};
          if (this.parsed.screens[sn]) this.showScreen(sn, info.args || {}, Boolean(info.isCall));
        });
      }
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

    // -------------------- Modals (2-column Ren'Py Game Menu) --------------------
    openModal: function (title, bodyEl, gmKey) {
      this.el.modalTitle.textContent = title;
      this.el.modalBody.innerHTML = "";
      if (bodyEl) this.el.modalBody.appendChild(bodyEl);
      if (this.parsed && this.parsed.config.game_menu_bg && gmKey !== "error") {
        this.el.modal.style.backgroundImage = 'url("' + this.resolveAssetUrl(this.parsed.config.game_menu_bg) + '")';
        this.el.modal.style.backgroundSize = "cover";
      } else {
        this.el.modal.style.backgroundImage = "none";
      }
      const nav = document.getElementById("rp-gm-nav");
      if (nav) {
        nav.style.display = gmKey === "error" ? "none" : "flex";
        nav.querySelectorAll(".rp-gm-navbtn[data-gm]").forEach(function (b) {
          b.classList.toggle("active", b.getAttribute("data-gm") === gmKey);
        });
      }
      this.el.modal.classList.add("visible");
    },

    closeModal: function () {
      this.el.modal.classList.remove("visible");
    },

    openSaveModal: function (mode) {
      const root = document.createElement("div");
      const grid = document.createElement("div");
      grid.className = "rp-slot-grid";

      const pg = String(this.savePage || "1");
      let slots = [];
      let pageLabel = "Стр. " + pg;
      if (pg === "A") {
        slots = ["auto", "auto_2", "auto_3", "auto_4", "auto_5", "auto_6"];
        pageLabel = "Автосохранения";
      } else if (pg === "Q") {
        slots = ["quick", "quick_2", "quick_3", "quick_4", "quick_5", "quick_6"];
        pageLabel = "Быстрые сохранения";
      } else {
        const base = (parseInt(pg, 10) - 1) * 6;
        for (let k = 1; k <= 6; k++) slots.push(String(base + k));
      }

      const inGame = Boolean(this.state && this.el.mainMenu && !this.el.mainMenu.classList.contains("visible"));

      slots.forEach((s) => {
        const data = this.savesCache[s];
        const wrap = document.createElement("div");
        wrap.className = "rp-slot-wrap";
        const btn = document.createElement("button");
        btn.className = "rp-slot";
        const defName = s === "auto" ? "Автосохранение"
          : (s.startsWith("auto_") ? ("Авто " + s.slice(5))
          : (s === "quick" ? "Быстрое сохранение"
          : (s.startsWith("quick_") ? ("Быстрое " + s.slice(6)) : ("Слот " + s))));
        const label = (data && data.customName) ? data.customName : defName;

        btn.innerHTML =
          '<div class="rp-slot-thumb-box">' +
            (data && data.thumb ? '<img class="rp-slot-thumb" src="' + data.thumb + '" alt="" />' : (data ? escapeHtml(data.label || "") : "Пустой слот")) +
          "</div>" +
          '<div class="rp-slot-time">' + (data ? escapeHtml(data.time || "") : "пустой слот") + "</div>" +
          '<div class="rp-slot-title">' + escapeHtml(data ? (data.customName || data.snippet || label) : "") + "</div>";

        btn.addEventListener("click", () => {
          if (mode === "save") {
            if (!this.state) { this.showNotify("Сначала начните игру"); return; }
            const doSave = () => {
              this.saveToSlot(s);
              this.showNotify("Сохранено: " + defName);
              this.openSaveModal("save");
            };
            if (data) this.confirmAction("Вы уверены, что хотите перезаписать это сохранение?", doSave);
            else doSave();
          } else {
            if (!data) { this.showNotify("Слот пуст"); return; }
            const doLoad = () => { this.loadFromSlot(s); };
            if (inGame) this.confirmAction("Загрузить сохранение?\nНесохранённый прогресс будет потерян.", doLoad);
            else doLoad();
          }
        });
        wrap.appendChild(btn);

        if (data) {
          const ops = document.createElement("div");
          ops.className = "rp-slot-ops";
          const rn = document.createElement("button");
          rn.textContent = "✎";
          rn.title = "Переименовать";
          rn.onclick = (e) => {
            e.stopPropagation();
            this.openInputModal("Название слота:", label, (nv) => {
              if (this.savesCache[s]) { this.savesCache[s].customName = nv; this.persistSavesStore(); }
              this.openSaveModal(mode);
            });
          };
          const dl = document.createElement("button");
          dl.className = "del";
          dl.textContent = "×";
          dl.title = "Удалить";
          dl.onclick = (e) => {
            e.stopPropagation();
            this.confirmAction("Вы уверены, что хотите удалить это сохранение?", () => {
              delete this.savesCache[s];
              this.persistSavesStore();
              this.showNotify("Слот удалён");
              this.openSaveModal(mode);
            });
          };
          ops.appendChild(rn); ops.appendChild(dl);
          wrap.appendChild(ops);
        }
        grid.appendChild(wrap);
      });
      root.appendChild(grid);

      // Authentic Ren'Py bottom page strip: <  A  Q  1  2  3  4  5  6  >
      const pages = document.createElement("div");
      pages.className = "rp-save-pages";
      const pageOrder = ["A", "Q", "1", "2", "3", "4", "5", "6"];
      const curIdx = pageOrder.indexOf(pg);
      const mkPg = (label, targetPg, active, disabled) => {
        const b = document.createElement("button");
        b.className = "rp-page-btn" + (active ? " active" : "");
        b.textContent = label;
        b.disabled = Boolean(disabled);
        b.onclick = () => { this.savePage = targetPg; this.openSaveModal(mode); };
        return b;
      };
      pages.appendChild(mkPg("<", pageOrder[Math.max(0, curIdx - 1)], false, curIdx <= 0));
      pageOrder.forEach((p) => pages.appendChild(mkPg(p, p, p === pg, false)));
      pages.appendChild(mkPg(">", pageOrder[Math.min(pageOrder.length - 1, curIdx + 1)], false, curIdx >= pageOrder.length - 1));
      root.appendChild(pages);

      const io = document.createElement("div");
      io.className = "rp-save-io";
      const expBtn = document.createElement("button");
      expBtn.textContent = "Экспорт .json";
      expBtn.onclick = () => this.exportSavesJson();
      const impBtn = document.createElement("button");
      impBtn.textContent = "Импорт .json";
      impBtn.onclick = () => {
        if (!this.el.saveFileIn) return;
        this.el.saveFileIn.onchange = (ev) => {
          const f = ev.target.files && ev.target.files[0];
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => { this.importSavesJsonText(String(rd.result || "")); this.openSaveModal(mode); };
          rd.readAsText(f, "utf-8");
          ev.target.value = "";
        };
        this.el.saveFileIn.click();
      };
      io.appendChild(expBtn); io.appendChild(impBtn);
      root.appendChild(io);

      this.openModal(mode === "save" ? "Сохранить" : "Загрузить", root, mode);
    },

    openHistoryModal: function () {
      const wrap = document.createElement("div");
      if (!this.history.length) {
        wrap.innerHTML = '<div style="color:#888888;font-size:clamp(12px,2.7cqh,19px);">История диалогов пуста.</div>';
      } else {
        this.history.slice().reverse().forEach(function (h) {
          const item = document.createElement("div");
          item.className = "rp-hist-item";
          const colStyle = h.color ? (' style="color:' + escapeHtml(h.color) + '"') : "";
          item.innerHTML =
            '<div class="rp-hist-who"' + colStyle + ">" + escapeHtml(h.who || "") + "</div>" +
            '<div class="rp-hist-what">' + escapeHtml(h.what) + "</div>";
          wrap.appendChild(item);
        });
      }
      this.openModal("История", wrap, "history");
    },

    openPrefsModal: function () {
      const wrap = document.createElement("div");

      // Top 3-column radio/checkbox groups (exact Ren'Py screens.rpy preferences)
      const cols = document.createElement("div");
      cols.className = "rp-pref-cols";

      const isFs = Boolean(document.fullscreenElement);
      const dispCol = document.createElement("div");
      dispCol.innerHTML = '<div class="rp-pref-group-title">Экран</div>';
      [
        { label: "Оконный", active: !isFs, fn: () => { if (document.fullscreenElement) document.exitFullscreen().catch(function () {}); } },
        { label: "Полный экран", active: isFs, fn: () => { if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {}); } }
      ].forEach((o) => {
        const b = document.createElement("button");
        b.className = "rp-pref-opt" + (o.active ? " selected" : "");
        b.innerHTML = '<span class="rp-pref-mark radio"></span><span>' + o.label + "</span>";
        b.onclick = () => { o.fn(); setTimeout(() => this.openPrefsModal(), 120); };
        dispCol.appendChild(b);
      });
      cols.appendChild(dispCol);

      const skipCol = document.createElement("div");
      skipCol.innerHTML = '<div class="rp-pref-group-title">Пропуск</div>';
      [
        { key: "skipUnseen", label: "Непрочитанного" },
        { key: "skipAfterChoices", label: "После выборов" },
        { key: "skipTransitions", label: "Переходов" }
      ].forEach((c) => {
        const b = document.createElement("button");
        b.className = "rp-pref-opt" + (this.prefs[c.key] ? " selected" : "");
        b.innerHTML = '<span class="rp-pref-mark"></span><span>' + c.label + "</span>";
        b.onclick = () => { this.prefs[c.key] = !this.prefs[c.key]; this.savePrefs(); this.openPrefsModal(); };
        skipCol.appendChild(b);
      });
      cols.appendChild(skipCol);

      const langCol = document.createElement("div");
      langCol.innerHTML = '<div class="rp-pref-group-title">Аудио / Язык</div>';
      const muteBtn = document.createElement("button");
      muteBtn.className = "rp-pref-opt" + (this.prefs.muteAll ? " selected" : "");
      muteBtn.innerHTML = '<span class="rp-pref-mark"></span><span>Без звука</span>';
      muteBtn.onclick = () => { this.prefs.muteAll = !this.prefs.muteAll; this.savePrefs(); this.applyAllVolumes(); this.openPrefsModal(); };
      langCol.appendChild(muteBtn);

      const langs = ["default"].concat(Object.keys((this.parsed && this.parsed.translations) || {}));
      if (langs.length > 1) {
        const sel = document.createElement("select");
        sel.className = "rp-pref-select";
        sel.style.marginTop = "6px";
        sel.innerHTML = langs.map((l) => '<option value="' + escapeHtml(l) + '" ' + (this.prefs.language === l ? "selected" : "") + ">" + (l === "default" ? "Оригинал" : escapeHtml(l.toUpperCase())) + "</option>").join("");
        sel.onchange = (ev) => { this.prefs.language = ev.target.value; this.savePrefs(); this.showNotify("Язык: " + ev.target.value); };
        langCol.appendChild(sel);
      }
      cols.appendChild(langCol);
      wrap.appendChild(cols);

      // Exact Ren'Py flat cyan sliders grid
      const sliders = document.createElement("div");
      sliders.className = "rp-pref-sliders";
      [
        { key: "textSpeed", label: "Скорость текста", min: 10, max: 100, step: 5, val: this.prefs.textSpeed },
        { key: "autoDelay", label: "Скорость авточтения", min: 800, max: 5000, step: 200, val: this.prefs.autoDelay, invert: true },
        { key: "musicVol", label: "Громкость музыки", min: 0, max: 1, step: 0.05, val: this.prefs.musicVol },
        { key: "ambientVol", label: "Громкость эмбиента", min: 0, max: 1, step: 0.05, val: this.prefs.ambientVol },
        { key: "sfxVol", label: "Громкость звуков", min: 0, max: 1, step: 0.05, val: this.prefs.sfxVol, test: true },
        { key: "voiceVol", label: "Громкость голоса", min: 0, max: 1, step: 0.05, val: this.prefs.voiceVol, test: true },
        { key: "boxOpacity", label: "Прозрачность окна", min: 0.2, max: 1, step: 0.05, val: this.prefs.boxOpacity != null ? this.prefs.boxOpacity : 0.8 }
      ].forEach((r) => {
        const box = document.createElement("div");
        box.className = "rp-pref-slider-box";
        const pct = ((r.val - r.min) / (r.max - r.min)) * 100;
        box.innerHTML =
          '<div class="rp-pref-slider-head">' +
            '<span class="rp-pref-group-title" style="margin-bottom:0;">' + r.label + "</span>" +
            (r.test ? '<button type="button" class="rp-pref-test-btn">Тест</button>' : "") +
          "</div>" +
          '<input type="range" class="rp-slider" min="' + r.min + '" max="' + r.max + '" step="' + r.step + '" value="' + r.val + '" style="--pct:' + pct.toFixed(1) + '%" />';
        const inp = box.querySelector("input");
        inp.addEventListener("input", () => {
          const v = parseFloat(inp.value);
          this.prefs[r.key] = v;
          const npct = ((v - r.min) / (r.max - r.min)) * 100;
          inp.style.setProperty("--pct", npct.toFixed(1) + "%");
          if (r.key === "boxOpacity") document.documentElement.style.setProperty("--rp-box-alpha", String(v));
          this.applyAllVolumes();
          this.savePrefs();
        });
        const tbtn = box.querySelector(".rp-pref-test-btn");
        if (tbtn) tbtn.onclick = () => this.playTestTone(parseFloat(inp.value));
        sliders.appendChild(box);
      });
      wrap.appendChild(sliders);

      this.openModal("Настройки", wrap, "prefs");
    },

    openAboutModal: function () {
      const div = document.createElement("div");
      div.className = "rp-about-wrap";
      const customAbout = (this.parsed && this.parsed.config.about) ? ('<p style="margin-bottom:14px;">' + escapeHtml(this.parsed.config.about) + "</p>") : "";
      div.innerHTML =
        '<div class="rp-about-title">' + escapeHtml(this.el.mmTitle.textContent) + "</div>" +
        '<div class="rp-about-ver">Версия ' + escapeHtml(this.el.mmVersion.textContent) + "</div>" +
        customAbout +
        "<p>Создано с помощью <strong>RenPocket v3.12</strong> (совместимо с форматом Ren'Py).</p>" +
        '<p style="color:#aaaaaa;margin-top:8px;">Среда выполнения: ' +
        (CPython.available ? ("CPython " + escapeHtml(CPython.version) + " (" + escapeHtml(CPython.mode) + ")") : "JS-режим (веб)") + "</p>";
      this.openModal("Об игре", div, "about");
    },

    openHelpModal: function () {
      const root = document.createElement("div");
      const tabs = document.createElement("div");
      tabs.className = "rp-help-tabs";
      [
        { id: "kb", label: "Клавиатура" },
        { id: "mouse", label: "Мышь / Сенсор" },
        { id: "pad", label: "Геймпад" }
      ].forEach((tb) => {
        const b = document.createElement("button");
        b.className = "rp-help-tab" + (this.helpTab === tb.id ? " active" : "");
        b.textContent = tb.label;
        b.onclick = () => { this.helpTab = tb.id; this.openHelpModal(); };
        tabs.appendChild(b);
      });
      root.appendChild(tabs);

      const lists = {
        kb: [
          ["Enter / Пробел", "Продвижение по диалогу и активация выбранного пункта."],
          ["Esc", "Открыть игровое меню."],
          ["F12", "Открыть консоль отладки и REPL CPython."],
          ["Назад", "Откат к предыдущей реплике."]
        ],
        mouse: [
          ["Касание / ЛКМ", "Следующая реплика или показ строки полностью."],
          ["Свайп вниз", "Скрыть диалоговое окно."],
          ["Свайп вверх", "Открыть историю диалогов."],
          ["Свайп вправо", "Откат к предыдущей реплике."],
          ["Свайп влево", "Перейти к следующей реплике."]
        ],
        pad: [
          ["A / Подтверждение", "Следующая реплика и выбор варианта."],
          ["Start / Меню", "Открыть игровое меню."],
          ["B / Назад", "Закрыть окно или вернуться в меню."]
        ]
      };
      (lists[this.helpTab] || lists.kb).forEach(function (pair) {
        const row = document.createElement("div");
        row.className = "rp-help-row";
        row.innerHTML = '<div class="rp-help-key">' + pair[0] + '</div><div class="rp-help-desc">' + pair[1] + "</div>";
        root.appendChild(row);
      });
      this.openModal("Помощь", root, "help");
    },

    showError: function (msg) {
      this.cacheDom();
      if (this.el.splash) this.el.splash.classList.add("gone");
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;flex-direction:column;gap:8px;";
      const box = document.createElement("div");
      box.className = "rp-err-box";
      box.textContent = String(msg || "Неизвестная ошибка");
      const copyBtn = document.createElement("button");
      copyBtn.className = "rp-err-copy-btn";
      copyBtn.textContent = "Скопировать ошибку";
      copyBtn.onclick = () => { this.copyText(box.textContent); this.showNotify("Ошибка скопирована"); };
      wrap.appendChild(box);
      wrap.appendChild(copyBtn);
      this.logConsole("err", box.textContent);
      this.openModal("Ошибка скрипта", wrap, "error");
    },

    quitDesktop: function () {
      fetch("/__quit", { method: "POST" }).catch(function () {});
      setTimeout(function () { window.close(); }, 150);
    }
  };

  Engine.getPythonStatus = function () { return { available: CPython.available, version: CPython.version, mode: CPython.mode }; };
  global.RenPocketEngine = Engine;
  global.RenPocketParser = { parse: parseScriptFiles };
  global.RenPocketLinter = {
    lint: function (fileMap) {
      const res = parseScriptFiles(fileMap);
      const vars = Object.keys(res.defaults || {}).filter(function (k) { return !k.startsWith("__pers_init__"); });
      return {
        errors: res.errors,
        warnings: res.warnings,
        labels: Object.keys(res.labels),
        characters: res.characters,
        images: Object.keys(res.images || {}),
        layers: Object.keys(res.layeredImages || {}),
        transforms: Object.keys(res.transforms || {}),
        screens: Object.keys(res.screens || {}),
        variables: vars,
        persistentVars: res.persistentNames || []
      };
    }
  };
})(window);
