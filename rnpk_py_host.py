# -*- coding: utf-8 -*-
"""
RenPocket CPython Host v2 (rnpk_py_host.py)
Works identically in:
  1) Chaquopy (native CPython 3.11 inside Android Studio & exported APKs)
  2) Persistent subprocess over stdin/stdout JSON-RPC (--stdio) for Linux & Windows runners
Features:
  - Full genuine CPython 3 + Russian keywords/aliases via stdlib `tokenize`
  - True async pause/resume for renpy.input() / ренпай.ввод() via _NeedInput & answer queue
  - AST syntax linter (`lint_py`) for .py modules with Russian transpilation
  - Live REPL (`repl`) returning stdout + expression value / traceback
  - CG Gallery, Achievements, Ambient audio channel, Video cutscene effects
"""

import ast
import io
import json
import os
import random
import sys
import threading
import tokenize
import traceback

_LOCK = threading.RLock()

RU_TO_PY_KEYWORDS = {
    "если": "if",
    "иначеесли": "elif",
    "иначе": "else",
    "для": "for",
    "в": "in",
    "в_списке": "in",
    "пока": "while",
    "прервать": "break",
    "пропустить_шаг": "continue",
    "пропустить": "pass",
    "функция": "def",
    "вернуть": "return",
    "класс": "class",
    "лямбда": "lambda",
    "импорт": "import",
    "из": "from",
    "как": "as",
    "попытка": "try",
    "кроме": "except",
    "наконец": "finally",
    "поднять": "raise",
    "проверить": "assert",
    "с": "with",
    "глобальный": "global",
    "нелокальный": "nonlocal",
    "удалить": "del",
    "генератор": "yield",
    "и": "and",
    "или": "or",
    "не": "not",
    "это": "is",
    "Истина": "True",
    "Ложь": "False",
    "Пусто": "None",
    "Нет": "None",
}


class _NeedInput(BaseException):
    """Control-flow signal pausing exec/eval until player submits modal input."""
    def __init__(self, prompt, default="", max_len=120):
        super().__init__(prompt)
        self.prompt = str(prompt)
        self.default = str(default)
        self.max_len = int(max_len or 120)


def translate_ru_python(code):
    """
    Translates Russian Python keywords and ф"..." f-strings into valid CPython
    using Python's tokenizer, preserving line numbers, comments, string contents,
    and indentation for accurate tracebacks and AST linting.
    """
    if not code:
        return ""
    lines = code.splitlines(keepends=True)
    if not lines:
        return code
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(code).readline))
    except tokenize.TokenError:
        return code

    replacements = []
    for i, tok in enumerate(tokens):
        if tok.type == tokenize.NAME:
            if tok.string in ("ф", "Ф") and i + 1 < len(tokens):
                nxt = tokens[i + 1]
                if nxt.type == tokenize.STRING and nxt.start == tok.end:
                    replacements.append((tok.start[0], tok.start[1], tok.end[1], "f"))
                    continue
            prev = tokens[i - 1] if i > 0 else None
            if prev is not None and prev.type == tokenize.OP and prev.string == ".":
                continue
            mapped = RU_TO_PY_KEYWORDS.get(tok.string)
            if mapped is not None:
                replacements.append((tok.start[0], tok.start[1], tok.end[1], mapped))

    if not replacements:
        return code

    by_line = {}
    for lno, cs, ce, new_txt in replacements:
        by_line.setdefault(lno, []).append((cs, ce, new_txt))

    for lno, edits in by_line.items():
        if 1 <= lno <= len(lines):
            s = lines[lno - 1]
            for cs, ce, new_txt in sorted(edits, key=lambda x: x[0], reverse=True):
                s = s[:cs] + new_txt + s[ce:]
            lines[lno - 1] = s
    return "".join(lines)


def _to_json_safe(obj, depth=0):
    if depth > 6:
        return repr(obj)
    if obj is None or isinstance(obj, (bool, int, float, str)):
        return obj
    if isinstance(obj, (list, tuple, set)):
        return [_to_json_safe(x, depth + 1) for x in obj]
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if isinstance(k, (str, int, float, bool)) or k is None:
                out[str(k)] = _to_json_safe(v, depth + 1)
        return out
    return {"__repr__": repr(obj)}


def _is_persistable(val, depth=0):
    if depth > 5:
        return False
    if val is None or isinstance(val, (bool, int, float, str)):
        return True
    if isinstance(val, (list, tuple)):
        return all(_is_persistable(x, depth + 1) for x in val)
    if isinstance(val, dict):
        return all(
            isinstance(k, (str, int, float, bool)) and _is_persistable(v, depth + 1)
            for k, v in val.items()
        )
    return False


class _PersistentStore:
    def __init__(self, on_change):
        object.__setattr__(self, "_data", {})
        object.__setattr__(self, "_on_change", on_change)

    def load_dict(self, d):
        data = object.__getattribute__(self, "_data")
        data.clear()
        if isinstance(d, dict):
            data.update(d)

    def dump_dict(self):
        return dict(object.__getattribute__(self, "_data"))

    def __getattr__(self, name):
        return object.__getattribute__(self, "_data").get(name, None)

    def __setattr__(self, name, value):
        object.__getattribute__(self, "_data")[name] = value
        object.__getattribute__(self, "_on_change")()

    def __delattr__(self, name):
        data = object.__getattribute__(self, "_data")
        if name in data:
            del data[name]
            object.__getattribute__(self, "_on_change")()

    def __getitem__(self, key):
        return object.__getattribute__(self, "_data").get(key, None)

    def __setitem__(self, key, value):
        object.__getattribute__(self, "_data")[key] = value
        object.__getattribute__(self, "_on_change")()

    def __contains__(self, key):
        return key in object.__getattribute__(self, "_data")

    def clear(self):
        object.__getattribute__(self, "_data").clear()
        object.__getattribute__(self, "_on_change")()

    def get(self, key, default=None):
        return object.__getattribute__(self, "_data").get(key, default)


class _MusicAPI:
    def __init__(self, push_effect, default_channel="music"):
        self._push = push_effect
        self._ch = default_channel

    def play(self, src, fadein=0.0, loop=True, volume=1.0, нарастание=None, громкость=None, повтор=None):
        self._push({
            "type": "play_audio",
            "channel": self._ch,
            "action": "play",
            "src": str(src),
            "fade": float(нарастание if нарастание is not None else fadein),
            "volume": float(громкость if громкость is not None else volume),
            "loop": bool(повтор if повтор is not None else loop),
        })

    def queue(self, src, loop=True, volume=1.0):
        self._push({
            "type": "play_audio",
            "channel": self._ch,
            "action": "queue",
            "src": str(src),
            "fade": 0.0,
            "volume": float(volume),
            "loop": bool(loop),
        })

    def stop(self, fadeout=0.0, затухание=None):
        self._push({
            "type": "stop_audio",
            "channel": self._ch,
            "fade": float(затухание if затухание is not None else fadeout),
        })

    играть = play
    очередь = queue
    остановить = stop


_CH_MAP = {
    "музыка": "music",
    "эмбиент": "ambient",
    "звук": "sound",
    "голос": "voice",
    "аудио": "audio",
}


class _RenPyAPI:
    def __init__(self, session):
        self._session = session
        self.music = _MusicAPI(session._push_effect, "music")
        self.музыка = self.music
        self.ambient = _MusicAPI(session._push_effect, "ambient")
        self.эмбиент = self.ambient
        self.random = random
        self.случайно = random

    def notify(self, msg):
        self._session._push_effect({"type": "notify", "text": str(msg)})

    уведомить = notify

    def input(self, prompt="Введите текст:", default="", length=120):
        if self._session.input_queue:
            return str(self._session.input_queue.pop(0))
        raise _NeedInput(prompt, default, length)

    ввод = input

    def movie_cutscene(self, src, skippable=True):
        self._session._push_effect({
            "type": "play_video",
            "src": str(src),
            "skippable": bool(skippable),
        })

    видео = movie_cutscene

    def unlock_cg(self, img, title=""):
        gal = self._session.persistent.get("_gallery")
        if not isinstance(gal, list):
            gal = []
        img_s = str(img)
        if not any((x.get("src") if isinstance(x, dict) else x) == img_s for x in gal):
            gal.append({"src": img_s, "title": str(title or img_s)})
            self._session.persistent["_gallery"] = gal
            self._session.persistent_dirty = True
            self._session._push_effect({"type": "notify", "text": "Открыт CG: " + str(title or img_s)})

    открыть_cg = unlock_cg

    def has_cg(self, img):
        gal = self._session.persistent.get("_gallery") or []
        img_s = str(img)
        return any((x.get("src") if isinstance(x, dict) else x) == img_s for x in gal)

    есть_cg = has_cg

    def unlock_achievement(self, aid, title=None, desc=""):
        ach = self._session.persistent.get("_achievements")
        if not isinstance(ach, dict):
            ach = {}
        aid_s = str(aid)
        if aid_s not in ach:
            t = str(title or aid_s)
            ach[aid_s] = {"title": t, "desc": str(desc or "")}
            self._session.persistent["_achievements"] = ach
            self._session.persistent_dirty = True
            self._session._push_effect({"type": "achievement", "id": aid_s, "title": t, "desc": str(desc or "")})

    достижение = unlock_achievement

    def has_achievement(self, aid):
        ach = self._session.persistent.get("_achievements") or {}
        return str(aid) in ach

    есть_достижение = has_achievement

    def show_gallery(self):
        self._session._push_effect({"type": "open_gallery"})

    показать_галерею = show_gallery


    def register_cg(self, img, title="", hint=""):
        self._session._push_effect({
            "type": "register_cg",
            "src": str(img),
            "title": str(title or img),
            "hint": str(hint or ""),
        })

    галерея_арт = register_cg

    def register_achievement(self, aid, title=None, desc=""):
        self._session._push_effect({
            "type": "register_achievement",
            "id": str(aid),
            "title": str(title or aid),
            "desc": str(desc or ""),
        })

    ачивка_описание = register_achievement

    def weather(self, kind="none"):
        self._session._push_effect({"type": "weather", "kind": str(kind or "none")})

    погода = weather

    def blur(self, amount=0):
        self._session._push_effect({"type": "blur", "amount": float(amount or 0)})

    размытие = blur

    def change_language(self, lang="default"):
        self._session._push_effect({"type": "change_language", "lang": str(lang or "default")})

    язык = change_language

    def save_export_json(self):
        self._session._push_effect({"type": "export_saves"})

    def show_achievements(self):
        self._session._push_effect({"type": "open_achievements"})

    показать_достижения = show_achievements

    def has_label(self, name):
        return str(name) in self._session.labels

    есть_метка = has_label

    def seen_label(self, name):
        return str(name) in self._session.seen_labels

    видел_метку = seen_label

    def jump(self, target):
        self._session._push_effect({"type": "jump", "target": str(target)})

    перейти = jump

    def call(self, target):
        self._session._push_effect({"type": "call", "target": str(target)})

    вызвать = call

    def show_screen(self, name, *args, **kwargs):
        self._session._push_effect({"type": "show_screen", "name": str(name), "kwargs": _to_json_safe(kwargs)})

    показать_экран = show_screen

    def hide_screen(self, name):
        self._session._push_effect({"type": "hide_screen", "name": str(name)})

    скрыть_экран = hide_screen

    def play(self, src, channel="sound", fadein=0.0, loop=False, volume=1.0):
        ch = _CH_MAP.get(str(channel).lower(), str(channel).lower())
        self._session._push_effect({
            "type": "play_audio",
            "channel": ch,
            "action": "play",
            "src": str(src),
            "fade": float(fadein),
            "volume": float(volume),
            "loop": bool(loop),
        })

    играть = play

    def stop(self, channel="music", fadeout=0.0):
        ch = _CH_MAP.get(str(channel).lower(), str(channel).lower())
        self._session._push_effect({"type": "stop_audio", "channel": ch, "fade": float(fadeout)})

    остановить = stop

    def save_persistent(self):
        self._session.persistent_dirty = True

    сохранить_постоянное = save_persistent

    def full_restart(self):
        self._session._push_effect({"type": "full_restart"})

    полный_перезапуск = full_restart

    def quit(self):
        self._session._push_effect({"type": "quit"})

    выход = quit

    def случайное_число(self, a, b):
        return random.randint(int(a), int(b))

    def случайный_выбор(self, seq):
        return random.choice(list(seq)) if seq else None

    @property
    def version(self):
        return sys.version


def _make_character(name="", color="#7cc4e8", who_color=None, image="", kind=None, mode=None,
                    blip="", звук_печати="", side_image="", портрет="", bubble=False, пузырь=False,
                    цвет=None, картинка=None, спрайт=None, режим=None, **kwargs):
    return {
        "__rp_char__": True,
        "name": name,
        "color": цвет or who_color or color,
        "image": спрайт or картинка or image,
        "side_image": портрет or side_image,
        "blip": звук_печати or blip,
        "bubble": bool(пузырь or bubble),
        "nvl": bool(kind == "nvl" or mode == "nvl" or режим in ("nvl", "нвл")),
    }


class _RenPocketSession:
    def __init__(self):
        self.game_dir = None
        self.labels = set()
        self.seen_labels = set()
        self.effects = []
        self.input_queue = []
        self.persistent_dirty = False
        self.persistent = _PersistentStore(self._mark_persistent_dirty)
        self.renpy = _RenPyAPI(self)
        self.vars = {}
        self.protected_keys = set()
        self.reset()

    def _mark_persistent_dirty(self):
        self.persistent_dirty = True

    def _push_effect(self, eff):
        self.effects.append(eff)

    def _install_builtins(self):
        ns = self.vars
        helpers = {
            "__name__": "__renpocket__",
            "persistent": self.persistent,
            "постоянное": self.persistent,
            "renpy": self.renpy,
            "ренпай": self.renpy,
            "Character": _make_character,
            "Персонаж": _make_character,
            "nvl": "nvl",
            "нвл": "nvl",
            "random": random,
            "длина": len,
            "целое": int,
            "дробное": float,
            "строка": str,
            "булево": bool,
            "модуль": abs,
            "мин": min,
            "макс": max,
            "сумма": sum,
            "округлить": round,
            "диапазон": range,
            "список": list,
            "словарь": dict,
            "множество": set,
            "кортеж": tuple,
            "сортировать": sorted,
            "перечислить": enumerate,
            "сжать": zip,
            "все": all,
            "любой": any,
            "печать": print,
            "тип": type,
            "есть_атрибут": hasattr,
            "случайное": random.randint,
            "случайный_выбор": random.choice,
            "добавить": lambda seq, x: seq.append(x),
            "удалить_эл": lambda seq, x: seq.remove(x) if x in seq else None,
        }
        ns.update(helpers)
        self.protected_keys = set(helpers.keys()) | {"__builtins__"}

    def set_game_dir(self, game_dir):
        if game_dir and os.path.isdir(game_dir):
            self.game_dir = game_dir
            if game_dir not in sys.path:
                sys.path.insert(0, game_dir)
            try:
                for fn in os.listdir(game_dir):
                    if fn.endswith(".py"):
                        mod_name = fn[:-3]
                        if mod_name in sys.modules:
                            del sys.modules[mod_name]
            except OSError:
                pass

    def reset(self, game_dir=None, keep_persistent=True):
        if not keep_persistent:
            self.persistent.clear()
        self.vars = {}
        self._install_builtins()
        self.effects = []
        self.input_queue = []
        self.persistent_dirty = False
        self.seen_labels = set()
        if game_dir:
            self.set_game_dir(game_dir)

    def dump_vars(self):
        out = {}
        for k, v in self.vars.items():
            if k in self.protected_keys or k.startswith("__"):
                continue
            if _is_persistable(v):
                out[k] = v
        return out

    def dump_vars_preview(self):
        out = {}
        for k, v in sorted(self.vars.items()):
            if k in self.protected_keys or k.startswith("__"):
                continue
            if isinstance(v, type(os)):  # skip modules
                continue
            try:
                r = repr(v)
                if len(r) > 120:
                    r = r[:117] + "..."
                out[k] = r
            except Exception:
                out[k] = "<объект>"
        return out

    def load_vars(self, d):
        if isinstance(d, dict):
            for k, v in d.items():
                if k not in self.protected_keys:
                    self.vars[k] = v

    def handle(self, req):
        self.effects = []
        self.persistent_dirty = False
        op = req.get("op", "ping")

        try:
            if op == "ping":
                return {
                    "ok": True,
                    "engine": "CPython",
                    "version": sys.version.split()[0],
                    "fullVersion": sys.version,
                    "platform": sys.platform,
                    "gameDir": self.game_dir,
                }

            elif op == "reset":
                self.reset(
                    game_dir=req.get("gameDir"),
                    keep_persistent=bool(req.get("keepPersistent", True)),
                )
                if isinstance(req.get("labels"), list):
                    self.labels = set(str(x) for x in req["labels"])
                return {"ok": True, "version": sys.version.split()[0]}

            elif op == "sync_meta":
                if isinstance(req.get("labels"), list):
                    self.labels = set(str(x) for x in req["labels"])
                if isinstance(req.get("seenLabels"), list):
                    self.seen_labels = set(str(x) for x in req["seenLabels"])
                if req.get("gameDir"):
                    self.set_game_dir(req["gameDir"])
                return {"ok": True}

            elif op == "queue_input":
                self.input_queue.append(str(req.get("value", "")))
                return {"ok": True}

            elif op == "exec":
                raw_code = str(req.get("code", ""))
                py_code = translate_ru_python(raw_code)
                filename = str(req.get("file", "<script>"))
                if isinstance(req.get("inputs"), list):
                    self.input_queue = [str(x) for x in req["inputs"]]
                stdout_buf = io.StringIO()
                old_stdout = sys.stdout
                try:
                    sys.stdout = stdout_buf
                    compiled = compile(py_code, filename, "exec")
                    exec(compiled, self.vars, self.vars)
                except _NeedInput as ni:
                    return {
                        "ok": True,
                        "needInput": {
                            "prompt": ni.prompt,
                            "default": ni.default,
                            "maxLen": ni.max_len,
                        },
                        "stdout": stdout_buf.getvalue(),
                        "effects": self.effects,
                        "persistentDirty": self.persistent_dirty,
                    }
                finally:
                    sys.stdout = old_stdout
                res = {
                    "ok": True,
                    "stdout": stdout_buf.getvalue(),
                    "effects": self.effects,
                    "persistentDirty": self.persistent_dirty,
                }
                if self.persistent_dirty:
                    res["persistent"] = self.persistent.dump_dict()
                return res

            elif op == "eval":
                raw_expr = str(req.get("expr", ""))
                py_expr = translate_ru_python(raw_expr)
                filename = str(req.get("file", "<expr>"))
                if isinstance(req.get("inputs"), list):
                    self.input_queue = [str(x) for x in req["inputs"]]
                try:
                    compiled = compile(py_expr, filename, "eval")
                    val = eval(compiled, self.vars, self.vars)
                except _NeedInput as ni:
                    return {
                        "ok": True,
                        "needInput": {
                            "prompt": ni.prompt,
                            "default": ni.default,
                            "maxLen": ni.max_len,
                        },
                        "effects": self.effects,
                    }
                res = {
                    "ok": True,
                    "value": _to_json_safe(val),
                    "effects": self.effects,
                    "persistentDirty": self.persistent_dirty,
                }
                if self.persistent_dirty:
                    res["persistent"] = self.persistent.dump_dict()
                return res

            elif op == "repl":
                raw_code = str(req.get("code", "")).strip()
                if req.get("gameDir"):
                    self.set_game_dir(req["gameDir"])
                if not raw_code:
                    return {"ok": True, "stdout": "", "hasValue": False}
                py_code = translate_ru_python(raw_code)
                stdout_buf = io.StringIO()
                old_stdout = sys.stdout
                has_val = False
                val = None
                try:
                    sys.stdout = stdout_buf
                    try:
                        c = compile(py_code, "<repl>", "eval")
                        val = eval(c, self.vars, self.vars)
                        has_val = True
                    except SyntaxError:
                        c = compile(py_code, "<repl>", "exec")
                        exec(c, self.vars, self.vars)
                finally:
                    sys.stdout = old_stdout
                res = {
                    "ok": True,
                    "stdout": stdout_buf.getvalue(),
                    "hasValue": has_val,
                    "valueRepr": repr(val) if has_val else "",
                    "effects": self.effects,
                    "persistentDirty": self.persistent_dirty,
                }
                if self.persistent_dirty:
                    res["persistent"] = self.persistent.dump_dict()
                return res

            elif op == "lint_py":
                raw_code = str(req.get("code", ""))
                filename = str(req.get("file", "module.py"))
                py_code = translate_ru_python(raw_code)
                try:
                    ast.parse(py_code, filename=filename)
                    return {"ok": True, "errors": []}
                except SyntaxError as se:
                    return {
                        "ok": True,
                        "errors": [{
                            "file": filename,
                            "line": int(se.lineno or 1),
                            "col": int(se.offset or 0),
                            "msg": str(se.msg or "Синтаксическая ошибка Python"),
                        }],
                    }

            elif op == "set_var":
                name = str(req.get("name", ""))
                if name:
                    self.vars[name] = req.get("value")
                return {"ok": True}

            elif op == "dump_vars":
                return {
                    "ok": True,
                    "vars": self.dump_vars(),
                    "persistent": self.persistent.dump_dict(),
                }

            elif op == "dump_debug":
                return {
                    "ok": True,
                    "version": sys.version.split()[0],
                    "vars": self.dump_vars_preview(),
                    "persistent": self.persistent.dump_dict(),
                }

            elif op == "load_vars":
                self.load_vars(req.get("vars", {}))
                if isinstance(req.get("persistent"), dict):
                    self.persistent.load_dict(req["persistent"])
                return {"ok": True}

            elif op == "dump_persistent":
                return {"ok": True, "persistent": self.persistent.dump_dict()}

            elif op == "load_persistent":
                if isinstance(req.get("persistent"), dict):
                    self.persistent.load_dict(req["persistent"])
                return {"ok": True}

            elif op == "transpile":
                return {"ok": True, "code": translate_ru_python(str(req.get("code", "")))}

            else:
                return {"ok": False, "error": "Неизвестная операция CPython: " + str(op)}

        except Exception:
            return {
                "ok": False,
                "error": traceback.format_exc(),
                "effects": self.effects,
            }


_SESSIONS = {}


def handle_request_json(session_id, req_json):
    """Entry point used by Chaquopy (Android Kotlin bridge)."""
    with _LOCK:
        sid = str(session_id or "default")
        sess = _SESSIONS.get(sid)
        if sess is None:
            sess = _RenPocketSession()
            _SESSIONS[sid] = sess
        try:
            req = json.loads(req_json)
        except Exception as exc:
            return json.dumps({"ok": False, "error": "Bad JSON: " + str(exc)}, ensure_ascii=False)
        resp = sess.handle(req)
        return json.dumps(resp, ensure_ascii=False)


def _run_stdio_server(game_dir=None):
    """Persistent JSON-line worker loop used by runner_linux.c and runner_win.c."""
    sess = _RenPocketSession()
    if game_dir:
        sess.set_game_dir(game_dir)
    try:
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as exc:
            out = json.dumps({"ok": False, "error": "Bad JSON: " + str(exc)}, ensure_ascii=False)
            sys.stdout.write(out + "\n")
            sys.stdout.flush()
            continue
        if req.get("op") == "shutdown":
            sys.stdout.write('{"ok":true}\n')
            sys.stdout.flush()
            break
        resp = sess.handle(req)
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    gdir = sys.argv[2] if len(sys.argv) >= 3 and sys.argv[1] == "--stdio" else None
    if len(sys.argv) >= 2 and sys.argv[1] == "--stdio":
        _run_stdio_server(gdir)
    else:
        print(handle_request_json("default", '{"op":"ping"}'))
