(function () {
  "use strict";

  const Native = window.RenPocketNative || null;

  const state = {
    projects: [],
    currentId: null,
    currentProject: null,
    activeFile: "script.rpy",
    assetFilter: "all",
    undoStack: [],
    redoStack: [],
    saveTimer: null,
    lintErrors: [],
    labels: [],
    toastTimer: null,
    activeTab: "projects",
    lastRuntimeStatus: {}
  };

  const el = {};

  function $(id) { return document.getElementById(id); }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return n + " Б";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " КБ";
    return (n / (1024 * 1024)).toFixed(2) + " МБ";
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      el.toast.classList.add("hidden");
    }, 2600);
  }

  function callNativeJson(fnName, args, fallback) {
    if (!Native || typeof Native[fnName] !== "function") return fallback;
    try {
      const res = Native[fnName].apply(Native, args || []);
      return res ? JSON.parse(res) : fallback;
    } catch (e) {
      showToast("Ошибка: " + e.message);
      return fallback;
    }
  }

  function cacheDom() {
    el.tbName = $("tb-project-name");
    el.tbSave = $("tb-save-state");
    el.btnTopRun = $("btn-top-run");
    el.projectsList = $("projects-list");
    el.btnNewProject = $("btn-new-project");

    el.fileTabs = $("file-tabs");
    el.editor = $("code-editor");
    el.lineNumbers = $("line-numbers");
    el.lintBar = $("lint-bar");
    el.lintText = $("lint-text");
    el.btnLintDetails = $("btn-lint-details");

    el.assetIconPreview = $("asset-icon-preview");
    el.assetsGrid = $("assets-grid");

    el.previewLabelSelect = $("preview-label-select");
    el.previewWrap = $("preview-wrap");
    el.previewFrame = $("preview-frame");

    el.metaTitle = $("meta-title");
    el.metaPkg = $("meta-pkg");
    el.metaVer = $("meta-ver");
    el.metaVerCode = $("meta-vercode");
    el.metaOrient = $("meta-orient");
    el.exportProgress = $("export-progress");
    el.exportProgMsg = $("export-prog-msg");
    el.exportProgPct = $("export-prog-pct");
    el.exportProgFill = $("export-prog-fill");
    el.exportsHistory = $("exports-history");
    el.rtStatusList = $("runtime-status-list");

    el.modal = $("modal");
    el.modalTitle = $("modal-title");
    el.modalBody = $("modal-body");
    el.toast = $("toast");
  }

  // -------------------- Tabs & Modal --------------------
  function switchTab(tab) {
    if (tab !== "projects" && !state.currentId) {
      showToast("Сначала выберите или создайте проект");
      tab = "projects";
    }
    flushPendingSave();
    state.activeTab = tab;
    document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
    document.querySelectorAll(".nav-btn").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === tab);
    });
    const target = $("view-" + tab);
    if (target) target.classList.add("active");

    if (tab === "projects") loadProjects();
    else if (tab === "code") { updateLineNumbers(); runLint(); }
    else if (tab === "assets") renderAssets();
    else if (tab === "player") { refreshPreviewLabels(); loadPreview(false); }
    else if (tab === "export") { fillMetaForm(); refreshRuntimeStatus(); refreshExportsHistory(); }
  }

  function openModal(title, contentNode) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = "";
    el.modalBody.appendChild(contentNode);
    el.modal.classList.remove("hidden");
  }

  function closeModal() {
    el.modal.classList.add("hidden");
  }

  function openErrorModal(title, text) {
    const pre = document.createElement("div");
    pre.className = "err-pre";
    pre.textContent = text;
    openModal(title, pre);
  }

  function confirmAction(title, msg, onConfirm) {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:12px;";
    const p = document.createElement("div");
    p.style.cssText = "font-size:13.5px;color:#cbd5e1;line-height:1.45;";
    p.textContent = msg;
    const row = document.createElement("div");
    row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
    const cancelBtn = document.createElement("button");
    cancelBtn.className = "btn-secondary";
    cancelBtn.textContent = "Отмена";
    cancelBtn.onclick = closeModal;
    const okBtn = document.createElement("button");
    okBtn.className = "btn-primary btn-danger";
    okBtn.textContent = "Удалить";
    okBtn.onclick = function () { closeModal(); onConfirm(); };
    row.appendChild(cancelBtn);
    row.appendChild(okBtn);
    box.appendChild(p);
    box.appendChild(row);
    openModal(title, box);
  }

  // -------------------- Projects --------------------
  function loadProjects() {
    state.projects = callNativeJson("listProjects", [], []);
    if (!state.currentId && state.projects.length > 0) {
      openProject(state.projects[0].id, false);
      return;
    }
    renderProjectsList();
  }

  function renderProjectsList() {
    el.projectsList.innerHTML = "";
    if (!state.projects.length) {
      el.projectsList.innerHTML = '<div class="empty-state">Проектов пока нет. Нажмите «Новый», чтобы создать первую визуальную новеллу.</div>';
      return;
    }
    state.projects.forEach(function (p) {
      const card = document.createElement("div");
      card.className = "project-card" + (p.id === state.currentId ? " current" : "");
      const letter = (p.title || "V").slice(0, 1).toUpperCase();
      const iconHtml = p.hasIcon
        ? '<img src="/__preview/' + encodeURIComponent(p.id) + '/icon.png?t=' + (p.updatedAt || 0) + '" alt="" />'
        : escapeHtml(letter);
      card.innerHTML =
        '<div class="pc-top">' +
          '<div class="pc-badge-icon">' + iconHtml + "</div>" +
          '<div class="pc-info">' +
            '<div class="pc-title">' + escapeHtml(p.title || p.id) + "</div>" +
            '<div class="pc-meta">' + escapeHtml(p.packageName || "") + " • v" + escapeHtml(p.version || "1.0.0") + " • " + (p.scriptCount || 0) + " .rpy • " + (p.mediaCount || 0) + " медиа</div>" +
          "</div>" +
        "</div>" +
        '<div class="pc-actions">' +
          '<button class="btn-primary" data-act="edit">Открыть код</button>' +
          '<button class="btn-secondary" data-act="play">Играть</button>' +
          '<button class="icon-btn danger" data-act="del" title="Удалить">×</button>' +
        "</div>";
      card.querySelector('[data-act="edit"]').onclick = function () { openProject(p.id, true, "code"); };
      card.querySelector('[data-act="play"]').onclick = function () { openProject(p.id, true, "player"); };
      card.querySelector('[data-act="del"]').onclick = function () {
        confirmAction("Удалить проект?", "Проект «" + (p.title || p.id) + "» и все его ресурсы будут удалены безвозвратно.", function () {
          callNativeJson("deleteProject", [p.id], { ok: false });
          if (state.currentId === p.id) {
            state.currentId = null;
            state.currentProject = null;
            el.tbName.textContent = "RenPocket Studio";
          }
          loadProjects();
          showToast("Проект удалён");
        });
      };
      el.projectsList.appendChild(card);
    });
  }

  function openProject(id, shouldSwitch, targetTab) {
    const res = callNativeJson("getProject", [id], { ok: false });
    if (!res.ok) {
      showToast(res.error || "Не удалось открыть проект");
      return;
    }
    state.currentId = id;
    state.currentProject = res.project;
    el.tbName.textContent = res.project.meta.title || id;

    const files = Object.keys(res.project.files || {});
    state.activeFile = files.includes("script.rpy") ? "script.rpy" : (files[0] || "script.rpy");
    state.undoStack = [];
    state.redoStack = [];
    loadActiveFileIntoEditor();
    renderFileTabs();
    renderProjectsList();
    if (shouldSwitch) switchTab(targetTab || "code");
  }

  function openNewProjectModal() {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:10px;";
    box.innerHTML =
      '<label class="field"><span>Название новеллы</span><input id="np-title" type="text" placeholder="Лунная станция" /></label>' +
      '<label class="field"><span>Package ID (необязательно)</span><input id="np-pkg" type="text" placeholder="com.renpocket.moon" /></label>' +
      '<label class="field"><span>Ориентация экрана</span><select id="np-orient"><option value="landscape">Альбомная (16:9)</option><option value="portrait">Портретная</option><option value="auto">Авто</option></select></label>' +
      '<button id="np-create" class="btn-primary btn-full">Создать проект</button>';
    openModal("Новый проект", box);
    box.querySelector("#np-create").onclick = function () {
      const title = box.querySelector("#np-title").value.trim() || "Новая новелла";
      const pkg = box.querySelector("#np-pkg").value.trim();
      const orient = box.querySelector("#np-orient").value;
      const res = callNativeJson("createProject", [title, pkg, orient], { ok: false });
      if (res.ok && res.project) {
        closeModal();
        loadProjects();
        openProject(res.project.id, true, "code");
        showToast("Проект создан");
      } else {
        showToast(res.error || "Ошибка создания");
      }
    };
  }

  // -------------------- Code Editor --------------------
  function renderFileTabs() {
    el.fileTabs.innerHTML = "";
    if (!state.currentProject) return;
    const files = Object.keys(state.currentProject.files || {}).sort(function (a, b) {
      if (a === "script.rpy") return -1;
      if (b === "script.rpy") return 1;
      if (a === "options.rpy") return -1;
      if (b === "options.rpy") return 1;
      return a.localeCompare(b);
    });
    files.forEach(function (fname) {
      const btn = document.createElement("button");
      btn.className = "file-tab" + (fname === state.activeFile ? " active" : "");
      btn.textContent = fname;
      btn.onclick = function () {
        if (fname === state.activeFile) return;
        flushPendingSave();
        state.activeFile = fname;
        state.undoStack = [];
        state.redoStack = [];
        loadActiveFileIntoEditor();
        renderFileTabs();
      };
      el.fileTabs.appendChild(btn);
    });
  }

  function loadActiveFileIntoEditor() {
    if (!state.currentProject) return;
    const txt = (state.currentProject.files || {})[state.activeFile] || "";
    el.editor.value = txt;
    state.undoStack = [txt];
    state.redoStack = [];
    el.tbSave.textContent = "Сохранено ✓";
    updateLineNumbers();
    runLint();
  }

  function updateLineNumbers() {
    const count = el.editor.value.split("\n").length;
    const arr = [];
    for (let i = 1; i <= count; i++) arr.push(i);
    el.lineNumbers.textContent = arr.join("\n");
    el.lineNumbers.scrollTop = el.editor.scrollTop;
  }

  function scheduleSave() {
    if (!state.currentId || !state.currentProject) return;
    const val = el.editor.value;
    state.currentProject.files[state.activeFile] = val;
    el.tbSave.textContent = "Сохраняю...";
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      flushPendingSave();
    }, 350);
  }

  function flushPendingSave() {
    if (!state.saveTimer) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
    if (!state.currentId || !state.currentProject) return;
    const content = state.currentProject.files[state.activeFile] || "";
    const res = callNativeJson("saveScriptFile", [state.currentId, state.activeFile, content], { ok: false });
    el.tbSave.textContent = res.ok ? "Сохранено ✓" : "Ошибка сохранения";
  }

  function pushUndo(val) {
    if (state.undoStack[state.undoStack.length - 1] === val) return;
    state.undoStack.push(val);
    if (state.undoStack.length > 80) state.undoStack.shift();
    state.redoStack = [];
  }

  function insertSnippet(snippet, cursorOffset) {
    const ta = el.editor;
    const start = ta.selectionStart || 0;
    const end = ta.selectionEnd || 0;
    const before = ta.value.slice(0, start);
    const after = ta.value.slice(end);
    pushUndo(ta.value);
    ta.value = before + snippet + after;
    const newPos = start + snippet.length + (cursorOffset || 0);
    ta.focus();
    ta.setSelectionRange(newPos, newPos);
    pushUndo(ta.value);
    updateLineNumbers();
    scheduleSave();
    runLint();
  }

  function runLint() {
    if (!state.currentProject || !window.RenPocketLinter) return;
    const res = window.RenPocketLinter.lint(state.currentProject.files || {});
    state.lintErrors = res.errors || [];
    state.labels = res.labels || [];
    if (state.lintErrors.length === 0) {
      el.lintBar.className = "lint-bar ok";
      el.lintText.textContent = "Ошибок нет • Меток: " + state.labels.length;
      el.btnLintDetails.classList.add("hidden");
    } else {
      el.lintBar.className = "lint-bar err";
      const first = state.lintErrors[0];
      el.lintText.textContent = "Ошибок: " + state.lintErrors.length + " (" + first.file + ":" + first.line + ")";
      el.btnLintDetails.classList.remove("hidden");
    }
    refreshPreviewLabels();
  }

  function getLabelNearCursor() {
    const textUpToCursor = el.editor.value.slice(0, el.editor.selectionStart || 0);
    const matches = Array.from(textUpToCursor.matchAll(/^label\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/gm));
    return matches.length ? matches[matches.length - 1][1] : "";
  }

  // -------------------- Assets --------------------
  function renderAssets() {
    if (!state.currentProject) return;
    const id = state.currentId;
    el.assetIconPreview.src = state.currentProject.hasIcon
      ? ("/__preview/" + encodeURIComponent(id) + "/icon.png?t=" + Date.now())
      : ("/__preview/" + encodeURIComponent(id) + "/images/bg_rooftop.png");
    el.assetIconPreview.onerror = function () { el.assetIconPreview.style.visibility = "hidden"; };
    el.assetIconPreview.onload = function () { el.assetIconPreview.style.visibility = "visible"; };

    const media = (state.currentProject.media || []).filter(function (m) {
      if (state.assetFilter === "images") return m.startsWith("images/");
      if (state.assetFilter === "audio") return m.startsWith("audio/");
      return true;
    });

    el.assetsGrid.innerHTML = "";
    if (!media.length) {
      el.assetsGrid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">Пока нет медиафайлов. Нажмите «+ Картинка» или «+ Аудио».</div>';
      return;
    }

    media.forEach(function (rel) {
      const isAudio = rel.startsWith("audio/");
      const fileName = rel.split("/").pop();
      const stem = fileName.replace(/\.[^.]+$/, "");
      const url = "/__preview/" + encodeURIComponent(id) + "/" + rel;
      const card = document.createElement("div");
      card.className = "asset-card";
      if (isAudio) {
        card.innerHTML =
          '<div class="asset-audio-box"><div style="font-size:11px;color:#a5f3fc;font-weight:700;">Аудио</div><audio controls preload="none" src="' + url + '"></audio></div>' +
          '<div class="asset-body">' +
            '<div class="asset-name" title="' + escapeHtml(rel) + '">' + escapeHtml(fileName) + "</div>" +
            '<div class="asset-btns">' +
              '<button data-ins="music">+ music</button>' +
              '<button data-ins="sound">+ sfx</button>' +
              '<button class="del" data-del="1">×</button>' +
            "</div>" +
          "</div>";
      } else {
        card.innerHTML =
          '<img class="asset-thumb" src="' + url + '" alt="' + escapeHtml(fileName) + '" />' +
          '<div class="asset-body">' +
            '<div class="asset-name" title="' + escapeHtml(rel) + '">' + escapeHtml(fileName) + "</div>" +
            '<div class="asset-btns">' +
              '<button data-ins="scene">+ scene</button>' +
              '<button data-ins="show">+ show</button>' +
              '<button class="del" data-del="1">×</button>' +
            "</div>" +
          "</div>";
      }

      card.querySelectorAll("[data-ins]").forEach(function (b) {
        b.onclick = function () {
          const kind = b.getAttribute("data-ins");
          let line = "";
          if (kind === "scene") line = 'scene "' + rel + '" with fade\n';
          else if (kind === "show") line = 'show "' + rel + '" at center\n';
          else if (kind === "music") line = 'play music "' + rel + '" fadein 1.0\n';
          else if (kind === "sound") line = 'play sound "' + rel + '"\n';
          switchTab("code");
          insertSnippet(line, 0);
          showToast("Вставлено: " + stem);
        };
      });

      card.querySelector("[data-del]").onclick = function () {
        confirmAction("Удалить файл?", "Удалить «" + rel + "» из проекта?", function () {
          callNativeJson("deleteMedia", [id, rel], { ok: false });
          openProject(id, false);
          renderAssets();
          showToast("Файл удалён");
        });
      };
      el.assetsGrid.appendChild(card);
    });
  }

  // -------------------- Live Preview --------------------
  function refreshPreviewLabels() {
    if (!el.previewLabelSelect) return;
    const prev = el.previewLabelSelect.value;
    el.previewLabelSelect.innerHTML = '<option value="">С главного меню</option>';
    state.labels.forEach(function (lbl) {
      const opt = document.createElement("option");
      opt.value = lbl;
      opt.textContent = "label " + lbl;
      el.previewLabelSelect.appendChild(opt);
    });
    if (state.labels.includes(prev)) el.previewLabelSelect.value = prev;
  }

  function loadPreview(autoplay, overrideLabel) {
    if (!state.currentId) return;
    flushPendingSave();
    const lbl = overrideLabel !== undefined ? overrideLabel : el.previewLabelSelect.value;
    const params = new URLSearchParams();
    if (lbl) params.set("label", lbl);
    if (autoplay) params.set("autoplay", "1");
    params.set("_t", String(Date.now()));
    el.previewFrame.src = "/__preview/" + encodeURIComponent(state.currentId) + "/player.html?" + params.toString();
  }

  // -------------------- Export Tab --------------------
  function fillMetaForm() {
    if (!state.currentProject) return;
    const m = state.currentProject.meta || {};
    el.metaTitle.value = m.title || "";
    el.metaPkg.value = m.packageName || "";
    el.metaVer.value = m.version || "1.0.0";
    el.metaVerCode.value = m.versionCode || 1;
    el.metaOrient.value = m.orientation || "landscape";
  }

  function saveMeta() {
    if (!state.currentId) return;
    const patch = {
      title: el.metaTitle.value.trim(),
      packageName: el.metaPkg.value.trim(),
      version: el.metaVer.value.trim() || "1.0.0",
      versionCode: parseInt(el.metaVerCode.value, 10) || 1,
      orientation: el.metaOrient.value
    };
    const res = callNativeJson("saveProjectMeta", [state.currentId, JSON.stringify(patch)], { ok: false });
    if (res.ok) {
      state.currentProject.meta = res.meta;
      el.tbName.textContent = res.meta.title;
      fillMetaForm();
      showToast("Параметры сохранены");
    } else {
      showToast(res.error || "Ошибка сохранения");
    }
  }

  function refreshRuntimeStatus() {
    const res = callNativeJson("getRuntimeStatus", [], { ok: false, runtimes: {} });
    const rts = res.runtimes || {};
    state.lastRuntimeStatus = rts;

    function updateBadge(id, key) {
      const b = $(id);
      if (!b) return;
      const info = rts[key] || {};
      if (info.available) {
        b.className = "badge badge-offline";
        b.textContent = "Офлайн ✓";
      } else {
        b.className = "badge badge-missing";
        b.textContent = "Нужен шаблон";
      }
    }
    updateBadge("rt-badge-apk", "player_template.apk");
    updateBadge("rt-badge-exe", "runner_win.exe");
    updateBadge("rt-badge-linux", "runner_linux");

    el.rtStatusList.innerHTML = "";
    ["player_template.apk", "runner_win.exe", "runner_linux"].forEach(function (k) {
      const info = rts[k] || {};
      const row = document.createElement("div");
      row.className = "rt-row";
      const srcLabel = info.source === "downloaded" ? "обновлённый" : (info.source === "embedded" ? "встроен" : "нет");
      row.innerHTML = '<span>' + k + '</span><span class="' + (info.available ? "rt-ok" : "rt-no") + '">' +
        (info.available ? (srcLabel + " • " + fmtBytes(info.sizeBytes)) : "отсутствует") + "</span>";
      el.rtStatusList.appendChild(row);
    });
  }

  function refreshExportsHistory() {
    const list = callNativeJson("listExports", [], []);
    el.exportsHistory.innerHTML = "";
    if (!list.length) {
      el.exportsHistory.innerHTML = '<div class="empty-state">Сборок пока нет.</div>';
      return;
    }
    list.forEach(function (item) {
      const div = document.createElement("div");
      div.className = "exp-item";
      const isApk = item.kind === "apk";
      div.innerHTML =
        '<div class="exp-top">' +
          '<div class="exp-name">' + escapeHtml(item.name) + "</div>" +
          '<div class="exp-size">' + fmtBytes(item.sizeBytes) + "</div>" +
        "</div>" +
        '<div class="exp-btns">' +
          (isApk ? '<button class="btn-primary btn-sm" data-a="install">Установить</button>' : "") +
          '<button class="btn-secondary btn-sm" data-a="save">Сохранить</button>' +
          '<button class="btn-secondary btn-sm" data-a="share">Поделиться</button>' +
          '<button class="icon-btn danger" data-a="del" title="Удалить">×</button>' +
        "</div>";
      if (isApk) {
        div.querySelector('[data-a="install"]').onclick = function () { Native && Native.installApk(item.name); };
      }
      div.querySelector('[data-a="save"]').onclick = function () { Native && Native.saveExportToDevice(item.name); };
      div.querySelector('[data-a="share"]').onclick = function () { Native && Native.shareExport(item.name); };
      div.querySelector('[data-a="del"]').onclick = function () {
        callNativeJson("deleteExport", [item.name], { ok: false });
        refreshExportsHistory();
      };
      el.exportsHistory.appendChild(div);
    });
  }

  function startExport(kind) {
    if (!state.currentId) return;
    flushPendingSave();
    saveMeta();
    el.exportProgress.classList.remove("hidden");
    el.exportProgFill.style.width = "5%";
    el.exportProgPct.textContent = "5%";
    el.exportProgMsg.textContent = "Запуск сборки (" + kind + ")...";

    if (!Native) {
      showToast("Нативный мост недоступен");
      return;
    }
    if (kind === "apk") Native.exportApk(state.currentId);
    else if (kind === "exe") Native.exportWindowsExe(state.currentId);
    else if (kind === "linux") Native.exportLinux(state.currentId);
    else if (kind === "web") Native.exportWebZip(state.currentId);
    else if (kind === "html") Native.exportSingleHtml(state.currentId);
    else if (kind === "renpy") Native.exportRenPyZip(state.currentId);
  }

  // -------------------- Native Events --------------------
  function onNativeEvent(evt) {
    const type = evt && evt.event;
    const data = (evt && evt.data) || {};
    if (type === "progress") {
      el.exportProgress.classList.remove("hidden");
      const pct = Math.max(0, Math.min(100, data.percent || 0));
      el.exportProgFill.style.width = pct + "%";
      el.exportProgPct.textContent = pct + "%";
      el.exportProgMsg.textContent = data.message || "Обработка...";
    } else if (type === "exportDone") {
      el.exportProgFill.style.width = "100%";
      el.exportProgPct.textContent = "100%";
      el.exportProgMsg.textContent = "Готово: " + data.name + " (" + fmtBytes(data.sizeBytes) + ")";
      showToast("Сборка готова: " + data.name);
      refreshExportsHistory();
    } else if (type === "exportError") {
      el.exportProgress.classList.add("hidden");
      openErrorModal("Ошибка экспорта (" + (data.kind || "") + ")", data.error || "Неизвестная ошибка");
    } else if (type === "mediaImported") {
      if (data.projectId === state.currentId) {
        openProject(state.currentId, false);
        renderAssets();
        showToast("Добавлено: " + data.path);
      }
    } else if (type === "iconUpdated") {
      if (data.projectId === state.currentId) {
        openProject(state.currentId, false);
        renderAssets();
      }
    } else if (type === "runtimeUpdated") {
      refreshRuntimeStatus();
      showToast("Шаблон обновлён: " + data.name);
    } else if (type === "runtimeError") {
      el.exportProgress.classList.add("hidden");
      openErrorModal("Ошибка загрузки шаблона", data.error || "");
    } else if (type === "cloudDone") {
      showToast(data.message || "Отправлено в GitHub Actions");
    } else if (type === "cloudError") {
      openErrorModal("Ошибка GitHub Actions", data.error || "");
    }
  }

  function handleBack() {
    if (!el.modal.classList.contains("hidden")) {
      closeModal();
      return true;
    }
    if (el.previewWrap.classList.contains("fullscreen")) {
      el.previewWrap.classList.remove("fullscreen");
      return true;
    }
    if (state.activeTab !== "projects") {
      switchTab("projects");
      return true;
    }
    return false;
  }

  // -------------------- Bind Events --------------------
  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      btn.onclick = function () { switchTab(btn.getAttribute("data-tab")); };
    });

    el.btnNewProject.onclick = openNewProjectModal;
    el.btnTopRun.onclick = function () {
      if (!state.currentId) return;
      switchTab("player");
      loadPreview(true, "");
    };

    $("modal-close").onclick = closeModal;
    el.modal.onclick = function (e) { if (e.target === el.modal) closeModal(); };

    // Editor events
    el.editor.addEventListener("input", function () {
      pushUndo(el.editor.value);
      updateLineNumbers();
      scheduleSave();
      runLint();
    });
    el.editor.addEventListener("scroll", function () {
      el.lineNumbers.scrollTop = el.editor.scrollTop;
    });

    $("btn-undo").onclick = function () {
      if (state.undoStack.length <= 1) return;
      const cur = state.undoStack.pop();
      state.redoStack.push(cur);
      el.editor.value = state.undoStack[state.undoStack.length - 1];
      updateLineNumbers();
      scheduleSave();
      runLint();
    };
    $("btn-redo").onclick = function () {
      if (!state.redoStack.length) return;
      const next = state.redoStack.pop();
      state.undoStack.push(next);
      el.editor.value = next;
      updateLineNumbers();
      scheduleSave();
      runLint();
    };

    $("btn-add-file").onclick = function () {
      const box = document.createElement("div");
      box.style.cssText = "display:flex;flex-direction:column;gap:10px;";
      box.innerHTML = '<input id="nf-name" class="field-input" placeholder="chapter2.rpy" /><button id="nf-ok" class="btn-primary">Создать</button>';
      openModal("Новый .rpy файл", box);
      box.querySelector("#nf-ok").onclick = function () {
        let name = box.querySelector("#nf-name").value.trim();
        if (!name) return;
        if (!name.endsWith(".rpy")) name += ".rpy";
        const stem = name.replace(/\.rpy$/, "").replace(/[^A-Za-z0-9_]/g, "_");
        const starter = "label " + stem + ":\n    \"Новая сцена\"\n    return\n";
        callNativeJson("saveScriptFile", [state.currentId, name, starter], { ok: false });
        closeModal();
        openProject(state.currentId, false);
        state.activeFile = name;
        loadActiveFileIntoEditor();
        renderFileTabs();
      };
    };

    $("btn-rename-file").onclick = function () {
      if (state.activeFile === "script.rpy") {
        showToast("Главный script.rpy переименовывать нельзя");
        return;
      }
      const box = document.createElement("div");
      box.style.cssText = "display:flex;flex-direction:column;gap:10px;";
      box.innerHTML = '<input id="rf-name" class="field-input" value="' + escapeHtml(state.activeFile) + '" /><button id="rf-ok" class="btn-primary">Переименовать</button>';
      openModal("Переименовать файл", box);
      box.querySelector("#rf-ok").onclick = function () {
        let nn = box.querySelector("#rf-name").value.trim();
        if (!nn) return;
        if (!nn.endsWith(".rpy")) nn += ".rpy";
        const res = callNativeJson("renameScriptFile", [state.currentId, state.activeFile, nn], { ok: false });
        if (res.ok && res.renamed) {
          closeModal();
          openProject(state.currentId, false);
          state.activeFile = nn;
          loadActiveFileIntoEditor();
          renderFileTabs();
        } else {
          showToast("Не удалось переименовать");
        }
      };
    };

    $("btn-delete-file").onclick = function () {
      if (state.activeFile === "script.rpy") {
        showToast("Главный script.rpy удалить нельзя");
        return;
      }
      confirmAction("Удалить файл?", "Удалить «" + state.activeFile + "»?", function () {
        callNativeJson("deleteScriptFile", [state.currentId, state.activeFile], { ok: false });
        openProject(state.currentId, false);
        state.activeFile = "script.rpy";
        loadActiveFileIntoEditor();
        renderFileTabs();
      });
    };

    el.btnLintDetails.onclick = function () {
      const txt = state.lintErrors.map(function (e) {
        return e.file + ":" + e.line + " — " + e.msg;
      }).join("\n");
      openErrorModal("Проверка сценария", txt);
    };

    document.querySelectorAll(".snip[data-snip]").forEach(function (btn) {
      btn.onclick = function () {
        const raw = btn.getAttribute("data-snip").replace(/\\n/g, "\n");
        const off = parseInt(btn.getAttribute("data-cursor") || "0", 10);
        insertSnippet(raw, off);
      };
    });

    $("btn-run-label").onclick = function () {
      const lbl = getLabelNearCursor();
      switchTab("player");
      loadPreview(true, lbl);
      if (lbl) showToast("Запуск с метки: " + lbl);
    };

    // Assets
    $("btn-pick-icon").onclick = function () { Native && Native.pickIcon(state.currentId); };
    $("btn-import-img").onclick = function () { Native && Native.pickMedia(state.currentId, false); };
    $("btn-import-audio").onclick = function () { Native && Native.pickMedia(state.currentId, true); };
    document.querySelectorAll(".chip[data-filter]").forEach(function (ch) {
      ch.onclick = function () {
        state.assetFilter = ch.getAttribute("data-filter");
        document.querySelectorAll(".chip[data-filter]").forEach(function (c) { c.classList.remove("active"); });
        ch.classList.add("active");
        renderAssets();
      };
    });

    // Player
    $("btn-preview-start").onclick = function () { loadPreview(true); };
    $("btn-preview-reload").onclick = function () { loadPreview(false); };
    $("btn-preview-full").onclick = function () { el.previewWrap.classList.toggle("fullscreen"); };

    // Export
    $("btn-save-meta").onclick = saveMeta;
    $("btn-refresh-exports").onclick = refreshExportsHistory;
    document.querySelectorAll("[data-export]").forEach(function (btn) {
      btn.onclick = function () { startExport(btn.getAttribute("data-export")); };
    });

    $("btn-dl-runtime").onclick = function () {
      const name = $("rt-dl-name").value;
      const url = $("rt-dl-url").value.trim();
      if (!url) { showToast("Вставьте HTTPS-ссылку на шаблон"); return; }
      Native && Native.downloadRuntime(name, url);
    };

    $("btn-cloud-dispatch").onclick = function () {
      Native && Native.triggerCloudBuild(
        $("gh-repo").value,
        $("gh-wf").value,
        $("gh-branch").value,
        $("gh-token").value
      );
    };
  }

  function init() {
    cacheDom();
    bindEvents();
    loadProjects();
  }

  window.RenPocketIDE = {
    onNativeEvent: onNativeEvent,
    handleBack: handleBack
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
