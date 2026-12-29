/*
 * RenPocket 4.0 — Full Visual Block Coding Engine (blocks.js)
 * Bidirectional lossless sync with Ren'Py (.rpy) and CPython (.py) files.
 * Covers ALL RenPocket commands, screens, ATL, layeredimages, configs, translations,
 * CG gallery, achievements, weather, blur, audio channels, video, input, and full Python.
 * Designed specifically for touch/one-handed smartphone workflows.
 */
(function (global) {
  "use strict";

  // -------------------- Constants & Maps --------------------
  const CATEGORIES = [
    { id: "rec",      label: "Рекомендуем", color: "#0b6ca8" },
    { id: "story",    label: "Сюжет",       color: "#0b6ca8" },
    { id: "dialogue", label: "Диалоги",     color: "#16a34a" },
    { id: "stage",    label: "Сцена",       color: "#d95d1e" },
    { id: "flow",     label: "Выборы/Логика", color: "#7c3aed" },
    { id: "vars",     label: "Переменные",  color: "#ca8a04" },
    { id: "audio",    label: "Аудио",       color: "#0891b2" },
    { id: "chars",    label: "Персонажи/CG", color: "#e11d48" },
    { id: "screen",   label: "Экраны UI",   color: "#4f46e5" },
    { id: "atl",      label: "Анимация ATL", color: "#db2777" },
    { id: "config",   label: "Настройки/GUI", color: "#475569" },
    { id: "python",   label: "Python",      color: "#0d9488" },
    { id: "macro",    label: "Шаблоны",     color: "#2563eb" }
  ];

  const TRANSITIONS = [
    ["", "без перехода"],
    ["затемнение", "затемнение (fade)"],
    ["растворение", "растворение (dissolve)"],
    ["вспышка", "вспышка (flash)"],
    ["удар_вверх", "удар вверх (vpunch)"],
    ["удар_вбок", "удар вбок (hpunch)"],
    ["тряска", "тряска (vpunch)"],
    ["сдвиг_влево", "сдвиг влево (moveinleft)"],
    ["сдвиг_вправо", "сдвиг вправо (moveinright)"],
    ["масштаб", "масштаб (zoomin)"],
    ["мгновенно", "мгновенно (none)"]
  ];

  const POSITIONS = [
    ["", "по умолчанию"],
    ["слева", "слева (left)"],
    ["центр", "центр (center)"],
    ["точно_по_центру", "точно по центру"],
    ["справа", "справа (right)"],
    ["далеко_слева", "далеко слева"],
    ["далеко_справа", "далеко справа"],
    ["за_экраном_слева", "за экраном слева"],
    ["за_экраном_справа", "за экраном справа"]
  ];

  const CHANNELS = [
    ["музыка", "музыка (music)"],
    ["эмбиент", "эмбиент (ambient)"],
    ["звук", "звук (sound)"],
    ["голос", "голос (voice)"],
    ["аудио", "аудио (audio)"]
  ];

  const FIT_OPTIONS = [
    ["", "авто"],
    ["покрытие", "покрытие (cover)"],
    ["вписать", "вписать (contain)"],
    ["растянуть", "растянуть (fill)"],
    ["исходный", "исходный (auto)"]
  ];

  const FIT_RU_MAP = {
    "cover": "покрытие", "покрытие": "покрытие",
    "contain": "вписать", "вписать": "вписать",
    "stretch": "растянуть", "fill": "растянуть", "растянуть": "растянуть",
    "auto": "исходный", "исходный": "исходный"
  };
  const FIT_EN_MAP = {
    "покрытие": "cover", "вписать": "contain", "растянуть": "stretch", "исходный": "auto"
  };

  const WEATHERS = [
    ["дождь", "дождь (rain)"],
    ["снег", "снег (snow)"],
    ["пыль", "пыль (dust)"],
    ["сакура", "сакура (sakura)"],
    ["нет", "выключить (none)"]
  ];

  const CONFIG_KEYS = [
    ["настройки.имя", "Имя игры (config.name)", "text"],
    ["настройки.версия", "Версия (config.version)", "text"],
    ["настройки.иконка", "Иконка окна (config.window_icon)", "image"],
    ["настройки.об_игре", "Текст «Об игре» (gui.about)", "text"],
    ["интерфейс.фон_меню", "Фон главного меню", "image"],
    ["интерфейс.фон_меню_игры", "Фон игрового меню", "image"],
    ["интерфейс.фон_диалога", "Фон окна диалога", "image"],
    ["интерфейс.цвет_акцента", "Цвет акцента", "color"],
    ["интерфейс.цвет_наведения", "Цвет наведения", "color"],
    ["интерфейс.цвет_неактивного", "Цвет неактивного", "color"],
    ["интерфейс.цвет_выбранного", "Цвет выбранного", "color"],
    ["интерфейс.цвет_трека", "Цвет трека полос", "color"],
    ["интерфейс.цвет_имён", "Цвет имён", "color"],
    ["интерфейс.размер_текста", "Размер текста", "number"],
    ["интерфейс.прозрачность_окна", "Прозрачность окна (0.1–1)", "number"],
    ["интерфейс.шрифт_текста", "Шрифт текста", "font"],
    ["интерфейс.шрифт_имён", "Шрифт имён", "font"],
    ["интерфейс.шрифт_интерфейса", "Шрифт интерфейса", "font"],
    ["интерфейс.звук_печати", "Звук печати букв (blip)", "audio"],
    ["интерфейс.цвет_текста", "Цвет текста диалогов", "color"],
    ["интерфейс.цвет_выбора", "Цвет кнопок выбора", "color"],
    ["интерфейс.высота_окна", "Высота окна диалога (px из 720)", "number"],
    ["интерфейс.ширина_текста", "Ширина текста диалога (px из 1280)", "number"]
  ];

  const SCREEN_PROPS = [
    "отступ", "выравнивание_x", "выравнивание_y", "выравнивание",
    "позиция_x", "позиция_y", "поля", "фон", "цвет", "размер",
    "действие", "значение", "максимум", "ширина", "высота",
    "макс_высота", "полоса", "обычная", "наведение", "повтор", "по_умолчанию",
    "масштаб", "масштаб_x", "масштаб_y", "прозрачность", "поворот", "подгонка", "размытие", "отразить_x", "отразить_y"
  ];

  const ATL_PROPS = [
    ["прозрачность", "прозрачность (alpha)"],
    ["масштаб", "масштаб (zoom)"],
    ["поворот", "поворот (rotate)"],
    ["xпозиция", "xпозиция (xpos)"],
    ["yпозиция", "yпозиция (ypos)"],
    ["xвыравнивание", "xвыравнивание (xalign)"],
    ["yвыравнивание", "yвыравнивание (yalign)"],
    ["xякорь", "xякорь (xanchor)"],
    ["yякорь", "yякорь (yanchor)"],
    ["смещение_x", "смещение_x (xoffset)"],
    ["смещение_y", "смещение_y (yoffset)"],
    ["масштаб_x", "масштаб_x (xzoom)"],
    ["масштаб_y", "масштаб_y (yzoom)"],
    ["ширина", "ширина (xsize)"],
    ["высота", "высота (ysize)"],
    ["размытие", "размытие (blur)"],
    ["подгонка", "подгонка (fit)"],
    ["отразить_x", "отразить_x (xflip)"],
    ["отразить_y", "отразить_y (yflip)"]
  ];

  const RENPY_API_FUNCS = [
    ["уведомить", '"Текст уведомления"'],
    ["ввод", '"Введите имя:", "Гость"'],
    ["есть_метка", '"старт"'],
    ["видел_метку", '"старт"'],
    ["случайное_число", "1, 6"],
    ["случайный_выбор", '["а", "б"]'],
    ["перейти", '"финал"'],
    ["вызвать", '"сцена"'],
    ["показать_экран", '"мой_экран"'],
    ["скрыть_экран", '"мой_экран"'],
    ["музыка.играть", '"audio/theme.mp3"'],
    ["музыка.остановить", "1.0"],
    ["эмбиент.играть", '"audio/rain.ogg"'],
    ["эмбиент.остановить", "1.0"],
    ["видео", '"video/intro.mp4"'],
    ["открыть_cg", '"images/bg_menu.png", "Название"'],
    ["галерея_арт", '"images/bg_menu.png", "Название", "Подсказка"'],
    ["показать_галерею", ""],
    ["достижение", '"id", "Заголовок", "Описание"'],
    ["ачивка_описание", '"id", "Заголовок", "Как открыть"'],
    ["показать_достижения", ""],
    ["погода", '"дождь"'],
    ["размытие", "6"],
    ["язык", '"en"'],
    ["сохранить_постоянное", ""],
    ["полный_перезапуск", ""],
    ["выход", ""]
  ];

  const SCREEN_ACTIONS = [
    ["Перейти", '"метка"', "Перейти к метке (Jump)"],
    ["Вызвать", '"метка"', "Вызвать метку (Call)"],
    ["Вернуть", "", "Вернуться из экрана (Return)"],
    ["Установить", '"флаг", Истина', "Задать переменную (SetVariable)"],
    ["Прибавить", '"очки", 1', "Прибавить число (Increment)"],
    ["Переключить", '"флаг"', "Переключить флаг (ToggleVariable)"],
    ["УстановитьПостоянное", '"флаг", Истина', "Задать постоянное.* (SetPersistent)"],
    ["ПоказатьЭкран", '"экран"', "Открыть экран (Show)"],
    ["СкрытьЭкран", '"экран"', "Закрыть экран (Hide)"],
    ["Уведомить", '"Готово!"', "Уведомление (Notify)"],
    ["Играть", '"звук", "audio/sfx.ogg"', "Проиграть аудио (Play)"],
    ["Остановить", '"музыка"', "Остановить канал (Stop)"],
    ["ОткрытьCG", '"images/bg_menu.png", "Финал"', "Открыть CG"],
    ["ПоказатьГалерею", "", "Открыть галерею CG"],
    ["Достижение", '"id", "Заголовок", "Описание"', "Выдать достижение"],
    ["ПоказатьДостижения", "", "Открыть достижения"],
    ["Выход", "", "Выход / Главное меню (Quit)"]
  ];

  const TRANS_EN = {
    "затемнение": "fade", "растворение": "dissolve", "вспышка": "flash",
    "удар_вверх": "vpunch", "тряска": "vpunch", "удар_вбок": "hpunch",
    "сдвиг_влево": "moveinleft", "сдвиг_вправо": "moveinright",
    "масштаб": "zoomin", "мгновенно": "None", "нет": "None"
  };
  const POS_EN = {
    "слева": "left", "центр": "center", "по_центру": "center", "точно_по_центру": "truecenter",
    "справа": "right", "далеко_слева": "farleft", "далеко_справа": "farright",
    "за_экраном_слева": "offscreenleft", "за_экраном_справа": "offscreenright"
  };
  const CH_EN = { "музыка": "music", "эмбиент": "ambient", "звук": "sound", "голос": "voice", "аудио": "audio" };
  const TRANS_RU = {
    "fade": "затемнение", "dissolve": "растворение", "flash": "вспышка",
    "vpunch": "удар_вверх", "hpunch": "удар_вбок",
    "moveinleft": "сдвиг_влево", "moveinright": "сдвиг_вправо",
    "zoomin": "масштаб", "none": "мгновенно"
  };
  const POS_RU = {
    "left": "слева", "center": "центр", "truecenter": "точно_по_центру", "right": "справа",
    "farleft": "далеко_слева", "farright": "далеко_справа",
    "offscreenleft": "за_экраном_слева", "offscreenright": "за_экраном_справа"
  };
  const CH_RU = { "music": "музыка", "ambient": "эмбиент", "sound": "звук", "voice": "голос", "audio": "аудио" };
  const SCR_PROP_NORM = {
    "spacing": "отступ", "xalign": "выравнивание_x", "yalign": "выравнивание_y",
    "align": "выравнивание", "xpos": "позиция_x", "ypos": "позиция_y",
    "padding": "поля", "background": "фон", "color": "цвет", "size": "размер",
    "action": "действие", "value": "значение", "range": "максимум",
    "width": "ширина", "height": "высота", "max_height": "макс_высота",
    "scrollbars": "полоса", "idle": "обычная", "hover": "наведение",
    "repeat": "повтор", "default": "по_умолчанию",
    "zoom": "масштаб", "xzoom": "масштаб_x", "yzoom": "масштаб_y",
    "alpha": "прозрачность", "rotate": "поворот", "fit": "подгонка",
    "blur": "размытие", "xflip": "отразить_x", "yflip": "отразить_y"
  };
  const SCR_PROP_EN = {};
  Object.keys(SCR_PROP_NORM).forEach(function (en) { SCR_PROP_EN[SCR_PROP_NORM[en]] = en; });

  const ATL_PROP_NORM = {
    "alpha": "прозрачность", "zoom": "масштаб", "rotate": "поворот",
    "xpos": "xпозиция", "ypos": "yпозиция", "xalign": "xвыравнивание", "yalign": "yвыравнивание",
    "xanchor": "xякорь", "yanchor": "yякорь", "xoffset": "смещение_x", "yoffset": "смещение_y",
    "xzoom": "масштаб_x", "yzoom": "масштаб_y",
    "xsize": "ширина", "ysize": "высота",
    "blur": "размытие", "fit": "подгонка",
    "xflip": "отразить_x", "yflip": "отразить_y"
  };
  const ATL_PROP_EN = {};
  Object.keys(ATL_PROP_NORM).forEach(function (en) { ATL_PROP_EN[ATL_PROP_NORM[en]] = en; });

  const CFG_RU_TO_EN = {
    "настройки.имя": "config.name", "настройки.название": "config.name",
    "настройки.версия": "config.version", "настройки.иконка": "config.window_icon",
    "настройки.об_игре": "gui.about", "интерфейс.об_игре": "gui.about",
    "интерфейс.фон_меню": "gui.main_menu_background", "интерфейс.фон_меню_игры": "gui.game_menu_background",
    "интерфейс.цвет_акцента": "gui.accent_color", "интерфейс.цвет_наведения": "gui.hover_color",
    "интерфейс.цвет_неактивного": "gui.idle_color", "интерфейс.цвет_выбранного": "gui.selected_color",
    "интерфейс.цвет_трека": "gui.muted_color", "интерфейс.цвет_имён": "gui.name_text_color",
    "интерфейс.размер_текста": "gui.text_size", "интерфейс.прозрачность_окна": "gui.textbox_opacity",
    "интерфейс.шрифт_текста": "gui.text_font", "интерфейс.шрифт_имён": "gui.name_text_font",
    "интерфейс.шрифт_интерфейса": "gui.interface_text_font", "интерфейс.фон_диалога": "gui.textbox_background",
    "интерфейс.звук_печати": "gui.say_sfx", "интерфейс.блип": "gui.say_sfx",
    "интерфейс.цвет_текста": "gui.text_color", "интерфейс.цвет_выбора": "gui.choice_button_text_color",
    "интерфейс.высота_окна": "gui.textbox_height", "интерфейс.ширина_текста": "gui.dialogue_width"
  };
  const CFG_EN_TO_RU = {};
  Object.keys(CFG_RU_TO_EN).forEach(function (ru) {
    if (!CFG_EN_TO_RU[CFG_RU_TO_EN[ru]]) CFG_EN_TO_RU[CFG_RU_TO_EN[ru]] = ru;
  });

  // -------------------- Block Schema Registry --------------------
  let _idSeq = 1;
  function newId() { return "blk_" + (_idSeq++); }

  function mk(type, props, children) {
    const def = SCHEMAS[type];
    const p = Object.assign({}, def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {}, props || {});
    const b = { id: newId(), type: type, props: p };
    if (def && def.hasChildren) b.children = Array.isArray(children) ? children : [];
    return b;
  }

  const SCHEMAS = {
    // --- Story ---
    label:        { cat: "story", pill: "МЕТКА",     name: "Метка (label)",         desc: "Начало сцены или ветки", hasChildren: true, childCtx: "story", defaults: { name: "новая_сцена" } },
    jump:         { cat: "story", pill: "ПЕРЕЙТИ",   name: "Перейти (jump)",        desc: "Переход на метку",       defaults: { target: "старт", isExpr: false } },
    call:         { cat: "story", pill: "ВЫЗВАТЬ",   name: "Вызвать метку (call)",  desc: "Вызов с возвратом",      defaults: { target: "сцена", isExpr: false } },
    return:       { cat: "story", pill: "ВЕРНУТЬ",   name: "Вернуть (return)",      desc: "Завершить сцену/вызов",  defaults: { expr: "" } },
    pass:         { cat: "story", pill: "ПУСТО",     name: "Пропустить (pass)",     desc: "Пустой шаг",             defaults: {} },
    comment:      { cat: "story", pill: "#",         name: "Комментарий",           desc: "Заметка в коде",         defaults: { text: "Заметка" } },
    init:         { cat: "story", pill: "ИНИТ",      name: "Блок инициализации",    desc: "init [приоритет] python:", hasChildren: true, childCtx: "story", defaults: { prio: "", isPy: true } },
    init_offset:  { cat: "story", pill: "СДВИГ",     name: "Сдвиг init (offset)",   desc: "init offset = N", defaults: { offset: "-1" } },
    raw:          { cat: "story", pill: "КОД",       name: "Своя строка .rpy",      desc: "Произвольная команда",   defaults: { code: "" } },

    // --- Dialogue ---
    say:          { cat: "dialogue", pill: "РЕПЛИКА", name: "Реплика / Диалог",     desc: "Сказать фразу или повествование", defaults: { who: "", expr: "", text: "Привет!" } },
    centered:     { cat: "dialogue", pill: "ЦЕНТР",   name: "Текст по центру",      desc: "Глава / титры",          defaults: { text: "Глава 1" } },
    extend:       { cat: "dialogue", pill: "ДОПИС.",  name: "Дописать к реплике",   desc: "extend к прошлой фразе", defaults: { text: " …и продолжение." } },
    show_text:    { cat: "dialogue", pill: "ТЕКСТ",   name: "Текст поверх сцены",   desc: "show text ...",          defaults: { text: "Заголовок", pos: "центр", trans: "растворение", zoom: "", xoffset: "", yoffset: "", alpha: "", rotate: "", blur: "" } },
    hide_text:    { cat: "dialogue", pill: "СКР.ТЕКСТ", name: "Скрыть текст со сцены", desc: "hide text ...",       defaults: { trans: "растворение" } },
    notify:       { cat: "dialogue", pill: "УВЕДОМ.", name: "Уведомление",          desc: "Полоса notify сверху",   defaults: { text: "Событие!" } },
    input_stmt:   { cat: "dialogue", pill: "ВВОД",    name: "Ввод текста игроком",  desc: "Модальное окно ввода",   defaults: { target: "имя", prompt: "Как вас зовут?", defVal: "Гость" } },
    window:       { cat: "dialogue", pill: "ОКНО",    name: "Окно диалога",         desc: "показать / скрыть / авто", defaults: { mode: "показать" } },
    nvl_cmd:      { cat: "dialogue", pill: "NVL",     name: "Режим NVL / ADV",      desc: "Полноэкранный текст",    defaults: { act: "on" } },
    bubble_cmd:   { cat: "dialogue", pill: "ПУЗЫРЬ",  name: "Режим пузырей",        desc: "Включить реплики-пузыри", defaults: { on: true } },

    // --- Stage ---
    scene:        { cat: "stage", pill: "СЦЕНА",     name: "Сменить фон (scene)",   desc: "Фон, размер, масштаб, размытие, цвет", defaults: { image: "images/bg_menu.png", trans: "затемнение", fit: "", zoom: "", xzoom: "", yzoom: "", xsize: "", ysize: "", xoffset: "", yoffset: "", alpha: "", rotate: "", blur: "", xflip: false, yflip: false, transforms: "" } },
    show:         { cat: "stage", pill: "ПОКАЗАТЬ",  name: "Показать спрайт",       desc: "Размер, масштаб, X/Y, отражение, z", defaults: { image: "images/bg_menu.png", asTag: "", pos: "центр", transforms: "", zorder: "", behind: "", trans: "растворение", fit: "", zoom: "", xzoom: "", yzoom: "", xsize: "", ysize: "", xoffset: "", yoffset: "", alpha: "", rotate: "", blur: "", xflip: false, yflip: false } },
    hide:         { cat: "stage", pill: "СКРЫТЬ",    name: "Скрыть спрайт",         desc: "Убрать героя с анимацией",     defaults: { image: "герой", trans: "растворение" } },
    with:         { cat: "stage", pill: "ПЕРЕХОД",   name: "Переход / эффект",      desc: "Вспышка, тряска, затухание",   defaults: { trans: "вспышка" } },
    camera:       { cat: "stage", pill: "КАМЕРА",    name: "Камера",                desc: "Масштаб, сдвиг, поворот, размытие", defaults: { transforms: "", reset: true, zoom: "", xoffset: "", yoffset: "", rotate: "", blur: "" } },
    weather_cmd:  { cat: "stage", pill: "ПОГОДА",    name: "Погода / частицы",      desc: "Дождь, снег, пыль, сакура",    defaults: { kind: "дождь" } },
    blur_cmd:     { cat: "stage", pill: "BLUR",      name: "Размытие фона",         desc: "blur(px) для флешбэков",       defaults: { amount: "6" } },
    video:        { cat: "stage", pill: "ВИДЕО",     name: "Видео-катсцена",        desc: "Проиграть .mp4 / .webm",       defaults: { src: "video/intro.mp4", skippable: true } },

    // --- Flow & Logic ---
    menu:         { cat: "flow", pill: "МЕНЮ",       name: "Меню выбора",           desc: "Развилка с вариантами",        hasChildren: true, childCtx: "menu", defaults: { setVar: "" } },
    choice:       { cat: "flow", pill: "ВАРИАНТ",    name: "Вариант ответа",        desc: "Ветка внутри меню",            hasChildren: true, childCtx: "story", defaults: { text: "Вариант", cond: "" } },
    menu_set:     { cat: "flow", pill: "СЕТ",        name: "Скрывать выбранные",    desc: "установить список в меню",     defaults: { varName: "выбрано" } },
    if:           { cat: "flow", pill: "ЕСЛИ",       name: "Если (if)",             desc: "Выполнить при условии",        hasChildren: true, childCtx: "story", defaults: { cond: "очки > 0" } },
    elif:         { cat: "flow", pill: "ИНАЧЕ ЕСЛИ", name: "Иначе если (elif)",     desc: "Доп. условие",                 hasChildren: true, childCtx: "story", defaults: { cond: "очки == 0" } },
    else:         { cat: "flow", pill: "ИНАЧЕ",      name: "Иначе (else)",          desc: "Если условия не сработали",    hasChildren: true, childCtx: "story", defaults: {} },
    while:        { cat: "flow", pill: "ПОКА",       name: "Цикл пока (while)",     desc: "Повторять пока верно",         hasChildren: true, childCtx: "story", defaults: { cond: "день < 5" } },
    pause:        { cat: "flow", pill: "ПАУЗА",      name: "Пауза (сек)",           desc: "Подождать N секунд",           defaults: { dur: "1.0" } },

    // --- Vars ---
    default:      { cat: "vars", pill: "ПЕРЕМ.",     name: "Переменная (default)",  desc: "Начальное значение",           defaults: { name: "флаг", value: "Ложь" } },
    default_pers: { cat: "vars", pill: "ПОСТ.DEF",   name: "Постоянная (по ум.)",  desc: "default persistent.флаг = ...", defaults: { key: "прохождений", value: "0" } },
    assign:       { cat: "vars", pill: "=",          name: "Изменить переменную",   desc: "=  +=  -=  *=  /=",            defaults: { target: "очки", op: "+=", expr: "1" } },
    persistent_set: { cat: "vars", pill: "ПОСТ.",    name: "Постоянный флаг",       desc: "Сохраняется между играми",     defaults: { key: "прохождений", op: "=", expr: "1" } },
    define:       { cat: "vars", pill: "КОНСТ.",     name: "Определить (define)",   desc: "Общая константа",              defaults: { name: "макс_хп", value: "100" } },
    eval:         { cat: "vars", pill: "$",          name: "Однострочник ($)",      desc: "Любое выражение Python",       defaults: { code: "очки += 1" } },

    // --- Audio ---
    audio:        { cat: "audio", pill: "АУДИО",     name: "Играть / очередь аудио", desc: "Музыка, эмбиент, SFX, голос", defaults: { action: "play", channel: "музыка", src: "audio/theme.mp3", fade: "1.0", volume: "", loopMode: "default" } },
    stop_audio:   { cat: "audio", pill: "СТОП",      name: "Остановить аудио",      desc: "С плавным затуханием",         defaults: { channel: "музыка", fade: "1.0" } },

    // --- Characters & Gallery ---
    char_def:     { cat: "chars", pill: "ГЕРОЙ",     name: "Создать персонажа",     desc: "Цвет, портрет, звук, пузырь",  defaults: { key: "гг", name: "Герой", color: "#7cc4e8", image: "", sideImage: "", blip: "", nvl: false, bubble: false } },
    image_def:    { cat: "chars", pill: "ОБРАЗ",     name: "Объявить картинку",     desc: "Псевдоним с размером/масштабом", defaults: { key: "фон лес", src: "images/bg_menu.png", fit: "", zoom: "", xsize: "", ysize: "", xflip: false, yflip: false } },
    layeredimage: { cat: "chars", pill: "СЛОИ",      name: "Составной спрайт",      desc: "layeredimage из слоёв",        hasChildren: true, childCtx: "layered", defaults: { name: "герой" } },
    layer_always: { cat: "chars", pill: "БАЗА",      name: "Всегда показывать слой", desc: "always \"images/...\"",       defaults: { src: "images/bg_menu.png" } },
    layer_attr:   { cat: "chars", pill: "АТРИБ.",    name: "Слой-атрибут",          desc: "attribute эмоция \"...\"",     defaults: { attr: "улыбка", src: "images/bg_menu.png" } },
    reg_cg_cmd:   { cat: "chars", pill: "CG+",       name: "Регистрация CG",        desc: "Отображается в галерее с замком", defaults: { src: "images/bg_menu.png", title: "Финал", hint: "Откройте концовку" } },
    cg_cmd:       { cat: "chars", pill: "CG✓",       name: "Открыть CG",            desc: "Разблокировать иллюстрацию",   defaults: { src: "images/bg_menu.png", title: "Финал" } },
    reg_ach_cmd:  { cat: "chars", pill: "АЧИВ+",     name: "Описание достижения",   desc: "Отображается закрытым",        defaults: { id: "first", title: "Первый шаг", desc: "Начать игру" } },
    achievement_cmd: { cat: "chars", pill: "АЧИВ✓",  name: "Выдать достижение",     desc: "Разблокировать ачивку",        defaults: { id: "first", title: "Первый шаг", desc: "Начать игру" } },

    // --- Screens UI ---
    screen_def:   { cat: "screen", pill: "ЭКРАН",    name: "Создать экран (screen)", desc: "HUD, инвентарь, меню",        hasChildren: true, childCtx: "screen", defaults: { name: "панель", params: "" } },
    show_screen:  { cat: "screen", pill: "ПОК.ЭКР",  name: "Показать экран",        desc: "Оверлей без паузы",            defaults: { name: "панель", args: "" } },
    hide_screen:  { cat: "screen", pill: "СКР.ЭКР",  name: "Скрыть экран",          desc: "Закрыть оверлей",              defaults: { name: "панель" } },
    call_screen:  { cat: "screen", pill: "ВЫЗ.ЭКР",  name: "Вызвать экран (ждать)", desc: "call screen ...",              defaults: { name: "панель", args: "" } },
    scr_modal:    { cat: "screen", pill: "МОДАЛ",    name: "Модальный экран",       desc: "Блокировать клики позади",     defaults: { value: true } },
    scr_default:  { cat: "screen", pill: "ЛОК.ПЕР",  name: "Переменная экрана",     desc: "default x = 0 в экране",       defaults: { name: "выбор", value: "0" } },
    scr_use:      { cat: "screen", pill: "USE",      name: "Встроить экран (use)",  desc: "use другой_экран()",           defaults: { name: "панель", args: "" } },
    scr_vbox:     { cat: "screen", pill: "КОЛОНКА",  name: "Колонка (vbox)",        desc: "Элементы друг под другом",     hasChildren: true, childCtx: "screen", defaults: { inlineProps: "" } },
    scr_hbox:     { cat: "screen", pill: "РЯД",      name: "Ряд (hbox)",            desc: "Элементы в строку",            hasChildren: true, childCtx: "screen", defaults: { inlineProps: "" } },
    scr_frame:    { cat: "screen", pill: "РАМКА",    name: "Рамка (frame)",         desc: "Блок с тёмным фоном",          hasChildren: true, childCtx: "screen", defaults: { inlineProps: "" } },
    scr_viewport: { cat: "screen", pill: "СКРОЛЛ",   name: "Прокрутка (viewport)",  desc: "Список с прокруткой",          hasChildren: true, childCtx: "screen", defaults: { inlineProps: "" } },
    scr_text:     { cat: "screen", pill: "ТЕКСТ",    name: "Текст экрана",          desc: "Надпись с [переменными]",      defaults: { text: "Очки: [очки]", props: "" } },
    scr_textbutton: { cat: "screen", pill: "КНОПКА", name: "Текстовая кнопка",      desc: "Кнопка с конструктором action", defaults: { text: "Нажми", action: 'Уведомить("Клик!")', extraProps: "" } },
    scr_imagebutton: { cat: "screen", pill: "КАРТ.КН", name: "Кнопка-картинка",     desc: "idle + hover + action",        defaults: { idle: "images/bg_menu.png", hover: "", action: "Вернуть()", extraProps: "" } },
    scr_add:      { cat: "screen", pill: "КАРТ.",    name: "Картинка на экране",    desc: "add \"images/...\"",           defaults: { src: "images/bg_menu.png", props: "" } },
    scr_bar:      { cat: "screen", pill: "ШКАЛА",    name: "Шкала / полоса (bar)",  desc: "HP, энергия, прогресс",        defaults: { value: "энергия", max: "100", extraProps: "" } },
    scr_input:    { cat: "screen", pill: "ПОЛЕ",     name: "Поле ввода (input)",    desc: "Редактирует переменную",       defaults: { varName: "имя", extraProps: "" } },
    scr_timer:    { cat: "screen", pill: "ТАЙМЕР",   name: "Таймер экрана",         desc: "Сработает через N сек",        defaults: { delay: "2.0", action: 'СкрытьЭкран("панель")', repeat: false } },
    scr_key:      { cat: "screen", pill: "КЛАВ.",    name: "Горячая клавиша",       desc: "key \"k\" action ...",         defaults: { key: "k", action: 'Уведомить("K")' } },
    scr_null:     { cat: "screen", pill: "ОТСТУП",   name: "Пустой отступ (null)",  desc: "Фиксированный интервал",       defaults: { width: "8", height: "12" } },
    scr_prop:     { cat: "screen", pill: "СВОЙСТВО", name: "Свойство контейнера",   desc: "отступ, выравнивание, фон",    defaults: { key: "отступ", value: "8" } },
    scr_if:       { cat: "screen", pill: "ЕСЛИ",     name: "Если (в экране)",       desc: "Условное отображение UI",      hasChildren: true, childCtx: "screen", defaults: { cond: "очки > 0" } },
    scr_elif:     { cat: "screen", pill: "ИНАЧЕ ЕСЛИ", name: "Иначе если (экран)",  desc: "Доп. условие UI",              hasChildren: true, childCtx: "screen", defaults: { cond: "очки == 0" } },
    scr_else:     { cat: "screen", pill: "ИНАЧЕ",    name: "Иначе (в экране)",      desc: "Запасная ветка UI",            hasChildren: true, childCtx: "screen", defaults: {} },
    scr_for:      { cat: "screen", pill: "ЦИКЛ",     name: "Для каждого (в экране)", desc: "Динамический список UI",      hasChildren: true, childCtx: "screen", defaults: { varName: "предмет", iterable: "список_улик" } },

    // --- ATL ---
    transform_def: { cat: "atl", pill: "ATL",        name: "Трансформация",         desc: "Именованная анимация",         hasChildren: true, childCtx: "atl", defaults: { name: "появление_мягко" } },
    atl_anim:      { cat: "atl", pill: "АНИМ.",      name: "Плавное изменение",     desc: "плавно / мягко N сек",         defaults: { easing: "плавно", dur: "0.5", props: "прозрачность 1.0" } },
    atl_set:       { cat: "atl", pill: "ЗАДАТЬ",     name: "Свойство ATL",          desc: "прозрачность, масштаб, сдвиг", defaults: { prop: "прозрачность", value: "0.0" } },
    atl_pause:     { cat: "atl", pill: "ПАУЗА",      name: "Задержка ATL",          desc: "pause N сек",                  defaults: { dur: "0.5" } },
    atl_parallel:  { cat: "atl", pill: "ПАРАЛЛ.",    name: "Параллельный блок",     desc: "Запуск шагов одновременно",    hasChildren: true, childCtx: "atl", defaults: {} },
    atl_repeat:    { cat: "atl", pill: "ПОВТОР",     name: "Повтор анимации",       desc: "Зациклить шаги",               defaults: {} },

    // --- Config / GUI / Translate ---
    config_set:    { cat: "config", pill: "GUI",     name: "Настройка игры / GUI",  desc: "Цвета, шрифты, фоны, имя",     defaults: { key: "интерфейс.цвет_акцента", value: '"#0099cc"' } },
    translate:     { cat: "config", pill: "ПЕРЕВОД", name: "Перевод строки",        desc: "translate lang \"A\" = \"B\"", defaults: { lang: "en", src: "Привет", dst: "Hello" } },
    style_raw:     { cat: "config", pill: "СТИЛЬ",   name: "Блок style",            desc: "Стиль Ren'Py",                 hasChildren: true, childCtx: "raw", defaults: { header: "стиль custom:" } },

    // --- Python / CPython ---
    python_block:  { cat: "python", pill: "PYTHON",  name: "Блок питон:",           desc: "Настоящий CPython 3.11",       hasChildren: true, childCtx: "py", defaults: {} },
    py_def:        { cat: "python", pill: "DEF",     name: "Функция (def)",         desc: "Объявить функцию Python",      hasChildren: true, childCtx: "py", defaults: { name: "расчёт", params: "x" } },
    py_decorator:  { cat: "python", pill: "@",       name: "Декоратор Python",      desc: "@staticmethod / @property",    defaults: { text: "staticmethod" } },
    py_class:      { cat: "python", pill: "CLASS",   name: "Класс (class)",         desc: "Объявить класс Python",        hasChildren: true, childCtx: "py", defaults: { name: "Герой", bases: "" } },
    py_for:        { cat: "python", pill: "FOR",     name: "Цикл для (for)",        desc: "Перебор списка или range",     hasChildren: true, childCtx: "py", defaults: { target: "i", iterable: "диапазон(5)" } },
    py_try:        { cat: "python", pill: "TRY",     name: "Попытка (try)",         desc: "Обработка исключений",         hasChildren: true, childCtx: "py", defaults: {} },
    py_except:     { cat: "python", pill: "EXCEPT",  name: "Кроме (except)",        desc: "Перехват ошибки",              hasChildren: true, childCtx: "py", defaults: { exc: "Exception as e" } },
    py_finally:    { cat: "python", pill: "FINALLY", name: "Наконец (finally)",     desc: "Выполнится всегда",            hasChildren: true, childCtx: "py", defaults: {} },
    py_with:       { cat: "python", pill: "WITH",    name: "Контекст (with)",       desc: "с open(...) как f:",           hasChildren: true, childCtx: "py", defaults: { expr: "open('data.txt')" } },
    py_import:     { cat: "python", pill: "IMPORT",  name: "Импорт модуля",         desc: "import / from ... import",     defaults: { fromMod: "", target: "helpers", alias: "" } },
    py_print:      { cat: "python", pill: "PRINT",   name: "Печать в консоль",      desc: "Вывод в отладчик плеера",      defaults: { args: '"Привет"' } },
    py_renpy_call: { cat: "python", pill: "РЕНПАЙ",  name: "Вызов ренпай.*",        desc: "API движка из Python",         defaults: { fn: "уведомить", args: '"Привет!"' } },
    py_break:      { cat: "python", pill: "BREAK",   name: "Прервать цикл",         desc: "break",                        defaults: {} },
    py_continue:   { cat: "python", pill: "CONT",    name: "Следующий шаг",         desc: "continue",                     defaults: {} },
    py_raise:      { cat: "python", pill: "RAISE",   name: "Вызвать ошибку",        desc: "raise",                        defaults: { expr: 'ValueError("ошибка")' } },
    py_assert:     { cat: "python", pill: "ASSERT",  name: "Проверка (assert)",     desc: "assert условие",               defaults: { expr: "очки >= 0" } },
    py_global:     { cat: "python", pill: "GLOBAL",  name: "Глобальная переменная", desc: "global x",                     defaults: { names: "очки" } },
    py_del:        { cat: "python", pill: "DEL",     name: "Удалить (del)",         desc: "del x",                        defaults: { target: "список[0]" } },
    py_yield:      { cat: "python", pill: "YIELD",   name: "Генератор (yield)",     desc: "yield значение",               defaults: { expr: "значение" } },
    py_code:       { cat: "python", pill: "PY",      name: "Строка Python",         desc: "Произвольный код CPython",     defaults: { code: "" } }
  };

  // -------------------- Macro Templates (1-tap multi-block inserts) --------------------
  const MACROS = [
    {
      id: "m_choice_scene", name: "Диалог + выбор 2 веток", desc: "Фон, фраза и меню с 2 ветками", cat: "macro",
      build: function () {
        return [
          mk("scene", { image: "images/bg_menu.png", trans: "затемнение" }),
          mk("say", { who: "", expr: "", text: "Перед вами две двери." }),
          mk("menu", {}, [
            mk("choice", { text: "Пойти налево", cond: "" }, [
              mk("assign", { target: "очки", op: "+=", expr: "1" }),
              mk("say", { who: "", expr: "", text: "Вы нашли подсказку!" })
            ]),
            mk("choice", { text: "Пойти направо", cond: "" }, [
              mk("say", { who: "", expr: "", text: "Здесь тихо." })
            ])
          ])
        ];
      }
    },
    {
      id: "m_full_stage", name: "Сцена с музыкой и спрайтом", desc: "Фон + музыка + эмбиент + герой", cat: "macro",
      build: function () {
        return [
          mk("scene", { image: "images/bg_menu.png", trans: "затемнение" }),
          mk("audio", { action: "play", channel: "музыка", src: "audio/theme.mp3", fade: "1.0" }),
          mk("weather_cmd", { kind: "дождь" }),
          mk("show", { image: "images/bg_menu.png", pos: "центр", trans: "сдвиг_влево" }),
          mk("say", { who: "", expr: "", text: "Вечер выдался дождливым." })
        ];
      }
    },
    {
      id: "m_if_else", name: "Проверка условия (если / иначе)", desc: "Ветвление по переменной", cat: "macro",
      build: function () {
        return [
          mk("if", { cond: "очки >= 1" }, [
            mk("say", { who: "", expr: "", text: "Условие выполнено!" })
          ]),
          mk("else", {}, [
            mk("say", { who: "", expr: "", text: "Очков пока недостаточно." })
          ])
        ];
      }
    },
    {
      id: "m_hud_screen", name: "Экран счётчика HUD", desc: "Рамка со шкалой и текстом", cat: "macro",
      build: function () {
        return [
          mk("screen_def", { name: "статы_игрока", params: "" }, [
            mk("scr_frame", {}, [
              mk("scr_prop", { key: "выравнивание_x", value: "0.97" }),
              mk("scr_prop", { key: "позиция_y", value: "0.04" }),
              mk("scr_vbox", {}, [
                mk("scr_prop", { key: "отступ", value: "4" }),
                mk("scr_text", { text: "Очки: [очки]", props: "" }),
                mk("scr_bar", { value: "очки", max: "100", extraProps: "" })
              ])
            ])
          ])
        ];
      }
    },
    {
      id: "m_atl_fade", name: "Плавное появление (ATL)", desc: "Анимация прозрачности + масштаба", cat: "macro",
      build: function () {
        return [
          mk("transform_def", { name: "появление_героя" }, [
            mk("atl_set", { prop: "прозрачность", value: "0.0" }),
            mk("atl_set", { prop: "масштаб", value: "0.95" }),
            mk("atl_parallel", {}, [
              mk("atl_anim", { easing: "плавно", dur: "0.5", props: "прозрачность 1.0" }),
              mk("atl_anim", { easing: "мягко", dur: "0.5", props: "масштаб 1.0" })
            ])
          ])
        ];
      }
    },
    {
      id: "m_quest_input", name: "Ввод имени + достижение", desc: "Спросить имя игрока и выдать ачивку", cat: "macro",
      build: function () {
        return [
          mk("input_stmt", { target: "имя", prompt: "Как зовут героя?", defVal: "Артём" }),
          mk("say", { who: "", expr: "", text: "Добро пожаловать, [имя]!" }),
          mk("achievement_cmd", { id: "start_ok", title: "Знакомство", desc: "Вы ввели имя героя" })
        ];
      }
    },
    {
      id: "m_py_helper", name: "Класс и функция Python", desc: "Готовый CPython-шаблон", cat: "macro",
      build: function () {
        return [
          mk("py_class", { name: "Counter", bases: "" }, [
            mk("py_def", { name: "__init__", params: "self, start=0" }, [
              mk("py_code", { code: "self.value = start" })
            ]),
            mk("py_def", { name: "add", params: "self, delta=1" }, [
              mk("py_code", { code: "self.value += delta" }),
              mk("return", { expr: "self.value" })
            ])
          ])
        ];
      }
    }
  ];

  // -------------------- String / Parse Helpers --------------------
  function escAttr(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function quotePy(s) {
    return '"' + String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "").replace(/\n/g, "\\n") + '"';
  }

  function readQuotedStr(src, start) {
    const q = src[start];
    if (q !== '"' && q !== "'") return null;
    let i = start + 1;
    let out = "";
    while (i < src.length) {
      const ch = src[i];
      if (ch === "\\" && i + 1 < src.length) {
        const nxt = src[i + 1];
        if (nxt === "n") out += "\n";
        else if (nxt === "t") out += "\t";
        else if (nxt === "r") out += "";
        else out += nxt;
        i += 2;
        continue;
      }
      if (ch === q) return { value: out, end: i + 1 };
      out += ch;
      i++;
    }
    return null;
  }

  function stripCommentSafe(raw) {
    let inQ = null;
    let esc = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\" && inQ) { esc = true; continue; }
      if ((ch === '"' || ch === "'") && !inQ) inQ = ch;
      else if (ch === inQ) inQ = null;
      else if (ch === "#" && !inQ) return raw.slice(0, i);
    }
    return raw;
  }

  function normTransRu(v) {
    const k = String(v || "").trim().toLowerCase();
    return TRANS_RU[k] || String(v || "").trim();
  }
  function normPosRu(v) {
    const k = String(v || "").trim().toLowerCase();
    return POS_RU[k] || String(v || "").trim();
  }
  function normChRu(v) {
    const k = String(v || "").trim().toLowerCase();
    return CH_RU[k] || String(v || "").trim();
  }

  function splitSceneTailForBlock(str) {
    let head = String(str || "").trim();
    let trans = "", pos = "", asTag = "", zorder = "", behind = "", transforms = [];
    let fit = "", zoom = "", xzoom = "", yzoom = "", xsize = "", ysize = "", xoffset = "", yoffset = "", alpha = "", rotate = "", blur = "", xflip = false, yflip = false;
    let changed = true;
    while (changed) {
      changed = false;
      let m;
      if ((m = head.match(/\s+(?:with|с)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*$/))) {
        trans = normTransRu(m[1]); head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:zoom|масштаб)\s+(-?[\d.]+)\s*$/))) {
        zoom = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xzoom|масштаб_x)\s+(-?[\d.]+)\s*$/))) {
        xzoom = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:yzoom|масштаб_y)\s+(-?[\d.]+)\s*$/))) {
        yzoom = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xsize|ширина)\s+([\d.]+(?:%|px|vw|vh)?)\s*$/))) {
        xsize = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:ysize|высота)\s+([\d.]+(?:%|px|vw|vh)?)\s*$/))) {
        ysize = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xoffset|смещение_x)\s+(-?[\d.]+(?:%|px)?)\s*$/))) {
        xoffset = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:yoffset|смещение_y)\s+(-?[\d.]+(?:%|px)?)\s*$/))) {
        yoffset = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:alpha|прозрачность)\s+([\d.]+)\s*$/))) {
        alpha = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:rotate|поворот)\s+(-?[\d.]+)\s*$/))) {
        rotate = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:blur|размытие)\s+([\d.]+)\s*$/))) {
        blur = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:fit|подгонка)\s+([A-Za-z_\u0400-\u04FF]+)\s*$/))) {
        fit = FIT_RU_MAP[m[1].toLowerCase()] || m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:xflip|отразить_x)\s*$/))) {
        xflip = true; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:yflip|отразить_y)\s*$/))) {
        yflip = true; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:zorder|порядок)\s+(-?\d+)\s*$/))) {
        zorder = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:behind|за)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*$/))) {
        behind = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:as|как)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*$/))) {
        asTag = m[1]; head = head.slice(0, m.index).trim(); changed = true;
      } else if ((m = head.match(/\s+(?:at|в|позиция)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF,\s]+?)\s*$/))) {
        const list = m[1].split(",").map(function (x) { return x.trim(); }).filter(Boolean);
        list.forEach(function (it) {
          const low = it.toLowerCase();
          if (POS_EN[low] || POS_RU[low]) pos = normPosRu(it);
          else transforms.push(it);
        });
        head = head.slice(0, m.index).trim(); changed = true;
      }
    }
    if (head && (head[0] === '"' || head[0] === "'")) {
      const q = readQuotedStr(head, 0);
      if (q && q.end === head.length) head = q.value;
    }
    return {
      head: head, trans: trans, pos: pos, asTag: asTag, zorder: zorder, behind: behind,
      transforms: transforms.join(", "),
      fit: fit, zoom: zoom, xzoom: xzoom, yzoom: yzoom, xsize: xsize, ysize: ysize,
      xoffset: xoffset, yoffset: yoffset, alpha: alpha, rotate: rotate, blur: blur,
      xflip: xflip, yflip: yflip
    };
  }

  function parseScreenPropLine(t) {
    const m = t.match(/^([A-Za-z_\u0400-\u04FF]+)\s+(.+)$/);
    if (!m) return null;
    const rawK = m[1].toLowerCase();
    const norm = SCR_PROP_NORM[rawK] || (SCREEN_PROPS.indexOf(rawK) !== -1 ? rawK : null);
    if (!norm) return null;
    return { key: norm, value: m[2].trim() };
  }

  // -------------------- Bidirectional Parser: Code -> Blocks --------------------
  function parseCodeToBlocks(codeText, isPyFile) {
    const norm = String(codeText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rawLines = norm.split("\n");
    const lines = rawLines.map(function (raw) {
      const exp = raw.indexOf("\t") !== -1 ? raw.replace(/\t/g, "    ") : raw;
      const trimmed = exp.trim();
      return { raw: raw, text: trimmed, indent: exp.match(/^ */)[0].length };
    });

    function parsePySingle(t) {
      let m;
      if (t.startsWith("#")) return mk("comment", { text: t.slice(1).trim() });
      if (t === "pass" || t === "пропустить") return mk("pass");
      if (t === "break" || t === "прервать") return mk("py_break");
      if (t === "continue" || t === "пропустить_шаг") return mk("py_continue");
      if ((m = t.match(/^(?:return|вернуть)(?:\s+([\s\S]+))?$/))) return mk("return", { expr: m[1] ? m[1].trim() : "" });
      if ((m = t.match(/^(?:raise|поднять)(?:\s+([\s\S]+))?$/))) return mk("py_raise", { expr: m[1] ? m[1].trim() : "" });
      if ((m = t.match(/^(?:assert|проверить)\s+([\s\S]+)$/))) return mk("py_assert", { expr: m[1].trim() });
      if ((m = t.match(/^(?:global|глобальный)\s+([\s\S]+)$/))) return mk("py_global", { names: m[1].trim() });
      if ((m = t.match(/^(?:del|удалить)\s+([\s\S]+)$/))) return mk("py_del", { target: m[1].trim() });
      if ((m = t.match(/^(?:yield|генератор)(?:\s+([\s\S]+))?$/))) return mk("py_yield", { expr: m[1] ? m[1].trim() : "" });
      if ((m = t.match(/^(?:from|из)\s+(\S+)\s+(?:import|импорт)\s+([^#]+?)(?:\s+(?:as|как)\s+(\S+))?$/))) {
        return mk("py_import", { fromMod: m[1], target: m[2].trim(), alias: m[3] || "" });
      }
      if ((m = t.match(/^(?:import|импорт)\s+(\S+)(?:\s+(?:as|как)\s+(\S+))?$/))) {
        return mk("py_import", { fromMod: "", target: m[1], alias: m[2] || "" });
      }
      if ((m = t.match(/^(?:print|печать)\s*\(([\s\S]*)\)$/))) {
        return mk("py_print", { args: m[1].trim() });
      }
      if ((m = t.match(/^(?:renpy|ренпай)\.([A-Za-z0-9_.\u0400-\u04FF]+)\s*\(([\s\S]*)\)$/))) {
        return mk("py_renpy_call", { fn: m[1], args: m[2].trim() });
      }
      if ((m = t.match(/^(?:persistent|постоянное)\.([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*(\+=|-=|\*=|\/=|=)\s*([\s\S]+)$/))) {
        return mk("persistent_set", { key: m[1], op: m[2], expr: m[3].trim() });
      }
      if ((m = t.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*(\+=|-=|\*=|\/=|=)\s*([\s\S]+)$/))) {
        return mk("assign", { target: m[1], op: m[2], expr: m[3].trim() });
      }
      return mk("py_code", { code: t });
    }

    function parseRange(startIdx, minIndent, ctx) {
      const out = [];
      let i = startIdx;
      while (i < lines.length) {
        const ln = lines[i];
        if (!ln.text) { i++; continue; }
        if (ln.indent < minIndent) break;
        const t = ln.text;
        const noCmt = stripCommentSafe(t).trim();
        let m;

        // Collect children helper
        const takeChildren = (childCtx) => {
          const sub = parseRange(i + 1, ln.indent + 1, childCtx);
          i = sub.nextIdx;
          return sub.blocks;
        };

        // --- Comments ---
        if (t.startsWith("#")) {
          out.push(mk("comment", { text: t.slice(1).trim() }));
          i++; continue;
        }

        // --- Python context (.py or inside питон:) ---
        if (ctx === "py") {
          if ((m = noCmt.match(/^(?:def|функция)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*\(([^)]*)\)\s*:$/))) {
            out.push(mk("py_def", { name: m[1], params: m[2].trim() }, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^(?:class|класс)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([^)]*)\))?\s*:$/))) {
            out.push(mk("py_class", { name: m[1], bases: m[2] ? m[2].trim() : "" }, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^(?:if|если)\s+(.+):$/))) {
            out.push(mk("if", { cond: m[1].trim() }, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^(?:elif|иначеесли)\s+(.+):$/))) {
            out.push(mk("elif", { cond: m[1].trim() }, takeChildren("py"))); continue;
          }
          if (/^(?:else|иначе)\s*:$/.test(noCmt)) {
            out.push(mk("else", {}, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^(?:for|для)\s+(.+?)\s+(?:in|в|в_списке)\s+(.+):$/))) {
            out.push(mk("py_for", { target: m[1].trim(), iterable: m[2].trim() }, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^(?:while|пока)\s+(.+):$/))) {
            out.push(mk("while", { cond: m[1].trim() }, takeChildren("py"))); continue;
          }
          if (/^(?:try|попытка)\s*:$/.test(noCmt)) {
            out.push(mk("py_try", {}, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^(?:except|кроме)(?:\s+(.+?))?\s*:$/))) {
            out.push(mk("py_except", { exc: m[1] ? m[1].trim() : "" }, takeChildren("py"))); continue;
          }
          if (/^(?:finally|наконец)\s*:$/.test(noCmt)) {
            out.push(mk("py_finally", {}, takeChildren("py"))); continue;
          }
          if ((m = noCmt.match(/^@(.+)$/))) { out.push(mk("py_decorator", { text: m[1].trim() })); i++; continue; }
          if ((m = noCmt.match(/^(?:with|с)\s+(.+):$/))) {
            out.push(mk("py_with", { expr: m[1].trim() }, takeChildren("py"))); continue;
          }
          out.push(parsePySingle(t));
          i++; continue;
        }

        // --- LayeredImage context ---
        if (ctx === "layered") {
          if ((m = noCmt.match(/^(?:always|всегда)\s+["']([^"']+)["']/))) {
            out.push(mk("layer_always", { src: m[1] })); i++; continue;
          }
          if ((m = noCmt.match(/^(?:attribute|атрибут)\s+(\S+)\s+["']([^"']+)["']/))) {
            out.push(mk("layer_attr", { attr: m[1], src: m[2] })); i++; continue;
          }
          out.push(mk("raw", { code: t })); i++; continue;
        }

        // --- ATL Transform context ---
        if (ctx === "atl") {
          if (/^(?:repeat|повтор)$/.test(noCmt)) { out.push(mk("atl_repeat")); i++; continue; }
          if (/^(?:parallel|параллельно)\s*:$/.test(noCmt)) { out.push(mk("atl_parallel", {}, takeChildren("atl"))); continue; }
          if ((m = noCmt.match(/^(?:pause|задержка)\s+([\d.]+)$/))) { out.push(mk("atl_pause", { dur: m[1] })); i++; continue; }
          if ((m = noCmt.match(/^(linear|ease|плавно|мягко)\s+([\d.]+)\s+(.+)$/))) {
            const eas = (m[1] === "ease" || m[1] === "мягко") ? "мягко" : "плавно";
            out.push(mk("atl_anim", { easing: eas, dur: m[2], props: m[3].trim() })); i++; continue;
          }
          if ((m = noCmt.match(/^([A-Za-z_\u0400-\u04FF]+)\s+(-?[\d.]+)$/))) {
            const pn = ATL_PROP_NORM[m[1].toLowerCase()] || m[1];
            out.push(mk("atl_set", { prop: pn, value: m[2] })); i++; continue;
          }
          out.push(mk("raw", { code: t })); i++; continue;
        }

        // --- Screen UI context ---
        if (ctx === "screen") {
          if ((m = noCmt.match(/^(?:default|по_умолчанию)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*=\s*([\s\S]+)$/))) {
            out.push(mk("scr_default", { name: m[1], value: m[2].trim() })); i++; continue;
          }
          if ((m = noCmt.match(/^(?:use|использовать)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([\s\S]*)\))?$/))) {
            out.push(mk("scr_use", { name: m[1], args: m[2] ? m[2].trim() : "" })); i++; continue;
          }
          if ((m = noCmt.match(/^(?:modal|модальный)\s+(True|False|Истина|Ложь)$/))) {
            out.push(mk("scr_modal", { value: m[1] === "True" || m[1] === "Истина" })); i++; continue;
          }
          if ((m = noCmt.match(/^(?:vbox|вертикаль|колонка)(?:\s+([^:]+))?\s*:$/))) {
            out.push(mk("scr_vbox", { inlineProps: m[1] ? m[1].trim() : "" }, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:hbox|горизонталь|ряд)(?:\s+([^:]+))?\s*:$/))) {
            out.push(mk("scr_hbox", { inlineProps: m[1] ? m[1].trim() : "" }, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:frame|рамка)(?:\s+([^:]+))?\s*:$/))) {
            out.push(mk("scr_frame", { inlineProps: m[1] ? m[1].trim() : "" }, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:viewport|прокрутка)(?:\s+([^:]+))?\s*:$/))) {
            out.push(mk("scr_viewport", { inlineProps: m[1] ? m[1].trim() : "" }, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:if|если)\s+(.+):$/))) {
            out.push(mk("scr_if", { cond: m[1].trim() }, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:elif|иначеесли)\s+(.+):$/))) {
            out.push(mk("scr_elif", { cond: m[1].trim() }, takeChildren("screen"))); continue;
          }
          if (/^(?:else|иначе)\s*:$/.test(noCmt)) {
            out.push(mk("scr_else", {}, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:for|для)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s+(?:in|в|в_списке)\s+(.+):$/))) {
            out.push(mk("scr_for", { varName: m[1], iterable: m[2].trim() }, takeChildren("screen"))); continue;
          }
          if ((m = noCmt.match(/^(?:textbutton|кнопка_текст|кнопка)\s+/))) {
            const rest = noCmt.slice(m[0].length);
            const q = readQuotedStr(rest, 0);
            if (q) {
              const tail = rest.slice(q.end).trim();
              const ma = tail.match(/(?:action|действие)\s+(.+)$/);
              const extra = ma ? tail.slice(0, ma.index).trim() : tail;
              out.push(mk("scr_textbutton", { text: q.value, action: ma ? ma[1].trim() : "", extraProps: extra }));
              i++; continue;
            }
          }
          if ((m = noCmt.match(/^(?:imagebutton|кнопка_картинка)\s+(.+)$/))) {
            const rest = m[1].trim();
            const mi = rest.match(/(?:idle|обычная)\s+["']([^"']+)["']/);
            const mh = rest.match(/(?:hover|наведение)\s+["']([^"']+)["']/);
            const ma = rest.match(/(?:action|действие)\s+(.+)$/);
            out.push(mk("scr_imagebutton", { idle: mi ? mi[1] : "", hover: mh ? mh[1] : "", action: ma ? ma[1].trim() : "", extraProps: "" }));
            i++; continue;
          }
          if ((m = noCmt.match(/^(?:text|текст)\s+/))) {
            const rest = noCmt.slice(m[0].length);
            const q = readQuotedStr(rest, 0);
            if (q) { out.push(mk("scr_text", { text: q.value, props: rest.slice(q.end).trim() })); i++; continue; }
          }
          if ((m = noCmt.match(/^(?:add|добавить)\s+/))) {
            const rest = noCmt.slice(m[0].length);
            const q = readQuotedStr(rest, 0);
            if (q) { out.push(mk("scr_add", { src: q.value, props: rest.slice(q.end).trim() })); i++; continue; }
          }
          if ((m = noCmt.match(/^(?:bar|шкала)\s+(.+)$/))) {
            const rest = m[1].trim();
            const mv = rest.match(/(?:value|значение)\s+(\S+)/);
            const mr = rest.match(/(?:range|максимум)\s+(\S+)/);
            out.push(mk("scr_bar", { value: mv ? mv[1] : "очки", max: mr ? mr[1] : "100", extraProps: "" }));
            i++; continue;
          }
          if ((m = noCmt.match(/^(?:input|ввод)\s+(?:value|значение)\s+["']?([^"'\s]+)["']?(.*)$/))) {
            out.push(mk("scr_input", { varName: m[1], extraProps: (m[2] || "").trim() })); i++; continue;
          }
          if ((m = noCmt.match(/^(?:timer|таймер)\s+([\d.]+)(?:\s+(?:action|действие)\s+(.+))?$/))) {
            const actRaw = m[2] || "";
            const isRep = /\b(?:repeat|повтор)\s+(?:True|Истина)\b/.test(actRaw);
            out.push(mk("scr_timer", { delay: m[1], action: actRaw.replace(/\b(?:repeat|повтор)\s+(?:True|Истина)\b/, "").trim(), repeat: isRep }));
            i++; continue;
          }
          if ((m = noCmt.match(/^(?:key|клавиша)\s+["']([^"']+)["']\s+(?:action|действие)\s+(.+)$/))) {
            out.push(mk("scr_key", { key: m[1], action: m[2].trim() })); i++; continue;
          }
          if ((m = noCmt.match(/^(?:null|пусто|отступ_блок)(?:\s+(.+))?$/))) {
            const rest = m[1] || "";
            const mw = rest.match(/(?:width|ширина)\s+(\d+)/);
            const mh = rest.match(/(?:height|высота)\s+(\d+)/);
            out.push(mk("scr_null", { width: mw ? mw[1] : "8", height: mh ? mh[1] : "8" })); i++; continue;
          }
          const pr = parseScreenPropLine(noCmt);
          if (pr) { out.push(mk("scr_prop", pr)); i++; continue; }
          out.push(mk("raw", { code: t })); i++; continue;
        }

        // --- Menu context ---
        if (ctx === "menu") {
          if ((m = noCmt.match(/^(?:set|установить)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)$/))) {
            out.push(mk("menu_set", { varName: m[1] })); i++; continue;
          }
          if (noCmt[0] === '"' || noCmt[0] === "'") {
            const q = readQuotedStr(noCmt, 0);
            if (q) {
              const rest = noCmt.slice(q.end).trim();
              if (rest.endsWith(":")) {
                const inside = rest.slice(0, -1).trim();
                const condM = inside.match(/^(?:if|если)\s+(.+)$/);
                out.push(mk("choice", { text: q.value, cond: condM ? condM[1].trim() : "" }, takeChildren("story")));
                continue;
              }
              out.push(mk("say", { who: "", expr: "", text: q.value })); i++; continue;
            }
          }
          out.push(mk("raw", { code: t })); i++; continue;
        }

        // --- Style raw container ---
        if (ctx === "raw") {
          out.push(mk("raw", { code: t })); i++; continue;
        }

        // --- Story / Top-level .rpy context ---
        if ((m = noCmt.match(/^(?:label|метка)\s+(\.?[A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:$/))) {
          out.push(mk("label", { name: m[1] }, takeChildren("story"))); continue;
        }
        if ((m = noCmt.match(/^(?:init|инит)\s+(?:offset|сдвиг)\s*=\s*(-?\d+)$/))) {
          out.push(mk("init_offset", { offset: m[1] })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:init|инит)(?:\s+(-?\d+))?(\s+(?:python|питон))?\s*:$/))) {
          const isPy = Boolean(m[2]);
          out.push(mk("init", { prio: m[1] || "", isPy: isPy }, takeChildren(isPy ? "py" : "story"))); continue;
        }
        if (/^(?:python|питон)\s*:$/.test(noCmt)) {
          out.push(mk("python_block", {}, takeChildren("py"))); continue;
        }
        if ((m = noCmt.match(/^(?:layeredimage|слой_картинка)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:$/))) {
          out.push(mk("layeredimage", { name: m[1] }, takeChildren("layered"))); continue;
        }
        if ((m = noCmt.match(/^(?:transform|трансформация)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:$/))) {
          out.push(mk("transform_def", { name: m[1] }, takeChildren("atl"))); continue;
        }
        if ((m = noCmt.match(/^(?:screen|экран)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([^)]*)\))?\s*:$/))) {
          out.push(mk("screen_def", { name: m[1], params: m[2] ? m[2].trim() : "" }, takeChildren("screen"))); continue;
        }
        if (/^(?:style|стиль)\s+/.test(noCmt)) {
          if (noCmt.endsWith(":")) { out.push(mk("style_raw", { header: noCmt }, takeChildren("raw"))); continue; }
          out.push(mk("raw", { code: t })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:define|определить)\s+([A-Za-z0-9_.\u0400-\u04FF]+)\s*=\s*([\s\S]+)$/))) {
          const lhs = m[1], rhs = m[2].trim();
          const mc = rhs.match(/^(?:Character|Персонаж)\s*\(([\s\S]*)\)$/);
          if (mc) {
            const ins = mc[1].trim();
            const q = (ins[0] === '"' || ins[0] === "'") ? readQuotedStr(ins, 0) : null;
            const col = ins.match(/(?:who_color|color|цвет)\s*=\s*["']([^"']+)["']/);
            const im = ins.match(/(?:image|картинка|спрайт)\s*=\s*["']([^"']+)["']/);
            const sd = ins.match(/(?:side_image|портрет)\s*=\s*["']([^"']+)["']/);
            const bl = ins.match(/(?:blip|звук_печати|блип)\s*=\s*["']([^"']+)["']/);
            const isNvl = /(?:kind\s*=\s*nvl|nvl\s*=\s*True|режим\s*=\s*["']?(?:nvl|нвл)["']?)/.test(ins);
            const isBub = /(?:bubble|пузырь)\s*=\s*(?:True|Истина)/.test(ins);
            out.push(mk("char_def", {
              key: lhs, name: q ? q.value : lhs, color: col ? col[1] : "#7cc4e8",
              image: im ? im[1] : "", sideImage: sd ? sd[1] : "", blip: bl ? bl[1] : "",
              nvl: isNvl, bubble: isBub
            }));
            i++; continue;
          }
          if (CFG_RU_TO_EN[lhs] || CFG_EN_TO_RU[lhs]) {
            out.push(mk("config_set", { key: CFG_EN_TO_RU[lhs] || lhs, value: rhs }));
            i++; continue;
          }
          out.push(mk("define", { name: lhs, value: rhs }));
          i++; continue;
        }
        if ((m = noCmt.match(/^(?:default|по_умолчанию|переменная)\s+(?:persistent|постоянное)\.([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*=\s*([\s\S]+)$/))) {
          out.push(mk("default_pers", { key: m[1], value: m[2].trim() })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:default|по_умолчанию|переменная)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF.]*)\s*=\s*([\s\S]+)$/))) {
          out.push(mk("default", { name: m[1], value: m[2].trim() })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:image|картинка)\s+(.+?)\s*=\s*(.+)$/))) {
          const rhs = m[2].trim();
          let src = rhs, sp = { fit: "", zoom: "", xsize: "", ysize: "", xflip: false, yflip: false };
          const q = (rhs[0] === '"' || rhs[0] === "'") ? readQuotedStr(rhs, 0) : null;
          if (q) {
            src = q.value;
            const tail = rhs.slice(q.end).trim();
            if (tail) sp = splitSceneTailForBlock("x " + tail);
          } else {
            sp = splitSceneTailForBlock(rhs);
            src = sp.head;
          }
          out.push(mk("image_def", { key: m[1].trim(), src: src, fit: sp.fit, zoom: sp.zoom, xsize: sp.xsize, ysize: sp.ysize, xflip: sp.xflip, yflip: sp.yflip }));
          i++; continue;
        }
        if ((m = noCmt.match(/^(?:перевод|translate)\s+([A-Za-z_-]+)\s+(["'])([^"']+)\2\s*=\s*(["'])([^"']*)\4$/))) {
          out.push(mk("translate", { lang: m[1], src: m[3], dst: m[5] })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:menu|меню)(?:\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*))?\s*:$/))) {
          out.push(mk("menu", { setVar: m[1] || "" }, takeChildren("menu"))); continue;
        }
        if ((m = noCmt.match(/^(?:if|если)\s+(.+):$/))) {
          out.push(mk("if", { cond: m[1].trim() }, takeChildren("story"))); continue;
        }
        if ((m = noCmt.match(/^(?:elif|иначеесли)\s+(.+):$/))) {
          out.push(mk("elif", { cond: m[1].trim() }, takeChildren("story"))); continue;
        }
        if (/^(?:else|иначе)\s*:$/.test(noCmt)) {
          out.push(mk("else", {}, takeChildren("story"))); continue;
        }
        if ((m = noCmt.match(/^(?:while|пока)\s+(.+):$/))) {
          out.push(mk("while", { cond: m[1].trim() }, takeChildren("story"))); continue;
        }
        if ((m = noCmt.match(/^(?:return|вернуть)(?:\s+(.+))?$/))) {
          out.push(mk("return", { expr: m[1] ? m[1].trim() : "" })); i++; continue;
        }
        if (noCmt === "pass" || noCmt === "пропустить") { out.push(mk("pass")); i++; continue; }
        if ((m = noCmt.match(/^(?:jump|перейти)\s+(.+)$/))) {
          const rest = m[1].trim();
          const me = rest.match(/^(?:expression|выражение)\s+(.+)$/);
          out.push(mk("jump", { target: me ? me[1].trim() : rest, isExpr: Boolean(me) })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:call|вызвать)\s+(?:screen|экран)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([\s\S]*)\))?$/))) {
          out.push(mk("call_screen", { name: m[1], args: m[2] ? m[2].trim() : "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:call|вызвать)\s+(.+)$/))) {
          const rest = m[1].trim();
          const me = rest.match(/^(?:expression|выражение)\s+(.+)$/);
          out.push(mk("call", { target: me ? me[1].trim() : rest, isExpr: Boolean(me) })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:show|показать)\s+(?:screen|экран)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\(([\s\S]*)\))?$/))) {
          out.push(mk("show_screen", { name: m[1], args: m[2] ? m[2].trim() : "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:hide|скрыть)\s+(?:screen|экран)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)$/))) {
          out.push(mk("hide_screen", { name: m[1] })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:window|окно)\s+(show|hide|auto|показать|скрыть|авто)$/))) {
          const act = m[1];
          const md = (act === "hide" || act === "скрыть") ? "скрыть" : ((act === "auto" || act === "авто") ? "авто" : "показать");
          out.push(mk("window", { mode: md })); i++; continue;
        }
        if (noCmt === "показать_окно") { out.push(mk("window", { mode: "показать" })); i++; continue; }
        if (noCmt === "скрыть_окно") { out.push(mk("window", { mode: "скрыть" })); i++; continue; }
        if (noCmt === "авто_окно") { out.push(mk("window", { mode: "авто" })); i++; continue; }
        if ((m = noCmt.match(/^(?:camera|камера)(?:\s+(.+))?$/))) {
          const sp = splitSceneTailForBlock(m[1] || "");
          out.push(mk("camera", { transforms: sp.transforms, reset: !m[1], zoom: sp.zoom, xoffset: sp.xoffset, yoffset: sp.yoffset, rotate: sp.rotate, blur: sp.blur }));
          i++; continue;
        }
        if ((m = noCmt.match(/^(?:show|показать)\s+(?:text|текст)\s+(.+)$/))) {
          const q = readQuotedStr(m[1], 0);
          if (q) {
            const sp = splitSceneTailForBlock(m[1].slice(q.end).trim());
            out.push(mk("show_text", { text: q.value, pos: sp.pos || "центр", trans: sp.trans, zoom: sp.zoom, xoffset: sp.xoffset, yoffset: sp.yoffset, alpha: sp.alpha, rotate: sp.rotate, blur: sp.blur }));
            i++; continue;
          }
        }
        if ((m = noCmt.match(/^(?:scene|сцена)\s+(.+)$/))) {
          const sp = splitSceneTailForBlock(m[1]);
          out.push(mk("scene", { image: sp.head, trans: sp.trans, transforms: sp.transforms, fit: sp.fit, zoom: sp.zoom, xzoom: sp.xzoom, yzoom: sp.yzoom, xsize: sp.xsize, ysize: sp.ysize, xoffset: sp.xoffset, yoffset: sp.yoffset, alpha: sp.alpha, rotate: sp.rotate, blur: sp.blur, xflip: sp.xflip, yflip: sp.yflip }));
          i++; continue;
        }
        if ((m = noCmt.match(/^(?:show|показать)\s+(.+)$/))) {
          const sp = splitSceneTailForBlock(m[1]);
          out.push(mk("show", { image: sp.head, asTag: sp.asTag, pos: sp.pos, transforms: sp.transforms, zorder: sp.zorder, behind: sp.behind, trans: sp.trans, fit: sp.fit, zoom: sp.zoom, xzoom: sp.xzoom, yzoom: sp.yzoom, xsize: sp.xsize, ysize: sp.ysize, xoffset: sp.xoffset, yoffset: sp.yoffset, alpha: sp.alpha, rotate: sp.rotate, blur: sp.blur, xflip: sp.xflip, yflip: sp.yflip }));
          i++; continue;
        }
        if ((m = noCmt.match(/^(?:hide|скрыть)\s+(?:text|текст)(?:\s+(.*))?$/))) {
          const sp = splitSceneTailForBlock("x " + (m[1] || ""));
          out.push(mk("hide_text", { trans: sp.trans })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:hide|скрыть)\s+(.+)$/))) {
          const sp = splitSceneTailForBlock(m[1]);
          out.push(mk("hide", { image: sp.head, trans: sp.trans })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:with|с)\s+([A-Za-z_\u0400-\u04FF]+)$/))) {
          out.push(mk("with", { trans: normTransRu(m[1]) })); i++; continue;
        }
        if ((m = noCmt.match(/^(play|queue|играть|очередь)\s+(music|ambient|sound|voice|audio|музыка|эмбиент|звук|голос|аудио)\s+(["'])([^"']+)\3(.*)$/))) {
          const tail = m[5] || "";
          const mf = tail.match(/(?:fadein|нарастание)\s+([\d.]+)/);
          const mv = tail.match(/(?:volume|громкость)\s+([\d.]+)/);
          const lm = /\b(?:noloop|без_повтора)\b/.test(tail) ? "noloop" : (/\b(?:loop|повтор)\b/.test(tail) ? "loop" : "default");
          out.push(mk("audio", {
            action: (m[1] === "queue" || m[1] === "очередь") ? "queue" : "play",
            channel: normChRu(m[2]), src: m[4], fade: mf ? mf[1] : "", volume: mv ? mv[1] : "", loopMode: lm
          }));
          i++; continue;
        }
        if ((m = noCmt.match(/^(?:stop|остановить)\s+(music|ambient|sound|voice|audio|музыка|эмбиент|звук|голос|аудио)(?:\s+(?:fadeout|затухание)\s+([\d.]+))?$/))) {
          out.push(mk("stop_audio", { channel: normChRu(m[1]), fade: m[2] || "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:movie|video|видео)\s+(["'])([^"']+)\1(.*)$/))) {
          out.push(mk("video", { src: m[2], skippable: !/(?:noskip|без_пропуска)/i.test(m[3] || "") })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:ввод|input)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s+(["'])([^"']*)\2(.*)$/))) {
          const md = (m[4] || "").match(/(?:по_умолчанию|default)\s+(["'])([^"']*)\1/);
          out.push(mk("input_stmt", { target: m[1], prompt: m[3], defVal: md ? md[2] : "" })); i++; continue;
        }
        if (/^(?:режим\s+(?:нвл|nvl)|nvl\s+mode)$/i.test(noCmt)) { out.push(mk("nvl_cmd", { act: "on" })); i++; continue; }
        if (/^(?:режим\s+(?:адв|adv)|adv\s+mode)$/i.test(noCmt)) { out.push(mk("nvl_cmd", { act: "off" })); i++; continue; }
        if (/^(?:нвл|nvl)\s+(?:показать|show)$/i.test(noCmt)) { out.push(mk("nvl_cmd", { act: "show" })); i++; continue; }
        if (/^(?:нвл|nvl)\s+(?:скрыть|hide)$/i.test(noCmt)) { out.push(mk("nvl_cmd", { act: "hide" })); i++; continue; }
        if (/^(?:нвл|nvl)\s+(?:очистить|clear)$/i.test(noCmt)) { out.push(mk("nvl_cmd", { act: "clear" })); i++; continue; }
        if (/^(?:режим\s+(?:пузырь|bubble)|bubble\s+mode)$/i.test(noCmt)) { out.push(mk("bubble_cmd", { on: true })); i++; continue; }
        if ((m = noCmt.match(/^(?:weather|погода)\s+(\S+)$/))) {
          out.push(mk("weather_cmd", { kind: m[1].toLowerCase() })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:blur|размытие)(?:\s+(-?[\d.]+))?$/))) {
          out.push(mk("blur_cmd", { amount: m[1] || "0" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:галерея_арт|register_cg)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?(?:\s+(["'])([^"']*)\5)?/))) {
          out.push(mk("reg_cg_cmd", { src: m[2], title: m[4] || m[2], hint: m[6] || "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:открыть_cg|unlock_cg)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?/))) {
          out.push(mk("cg_cmd", { src: m[2], title: m[4] || m[2] })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:ачивка_описание|register_achievement)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?(?:\s+(["'])([^"']*)\5)?/))) {
          out.push(mk("reg_ach_cmd", { id: m[2], title: m[4] || m[2], desc: m[6] || "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:достижение|achievement)\s+(["'])([^"']+)\1(?:\s+(["'])([^"']*)\3)?(?:\s+(["'])([^"']*)\5)?/))) {
          out.push(mk("achievement_cmd", { id: m[2], title: m[4] || m[2], desc: m[6] || "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:pause|пауза)(?:\s+([\d.]+))?$/))) {
          out.push(mk("pause", { dur: m[1] || "" })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:notify|уведомить)\s+(.+)$/))) {
          const q = readQuotedStr(m[1], 0);
          out.push(mk("notify", { text: q ? q.value : m[1] })); i++; continue;
        }
        if ((m = noCmt.match(/^(?:centered|по_центру)\s+(.+)$/))) {
          const q = readQuotedStr(m[1], 0);
          if (q) { out.push(mk("centered", { text: q.value })); i++; continue; }
        }
        if ((m = noCmt.match(/^(?:extend|продолжить)\s+(.+)$/))) {
          const q = readQuotedStr(m[1], 0);
          if (q) { out.push(mk("extend", { text: q.value })); i++; continue; }
        }
        if (noCmt.startsWith("$")) {
          const body = noCmt.slice(1).trim();
          const mp = body.match(/^(?:persistent|постоянное)\.([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*(\+=|-=|\*=|\/=|=)\s*([\s\S]+)$/);
          if (mp) { out.push(mk("persistent_set", { key: mp[1], op: mp[2], expr: mp[3].trim() })); i++; continue; }
          const ma = body.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*(\+=|-=|\*=|\/=|=)\s*([\s\S]+)$/);
          if (ma) { out.push(mk("assign", { target: ma[1], op: ma[2], expr: ma[3].trim() })); i++; continue; }
          out.push(mk("eval", { code: body })); i++; continue;
        }
        // Dialogue: narration or "Who" "Text"
        if (noCmt[0] === '"' || noCmt[0] === "'") {
          const q1 = readQuotedStr(noCmt, 0);
          if (q1) {
            const rest = noCmt.slice(q1.end).trim();
            if (!rest) { out.push(mk("say", { who: "", expr: "", text: q1.value })); i++; continue; }
            if (rest[0] === '"' || rest[0] === "'") {
              const q2 = readQuotedStr(rest, 0);
              if (q2 && q2.end === rest.length) {
                out.push(mk("say", { who: '"' + q1.value + '"', expr: "", text: q2.value }));
                i++; continue;
              }
            }
          }
        }
        // Dialogue: charVar [expr] "Text"
        const mSay = noCmt.match(/^([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)(?:\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*))?\s+(["'])/);
        if (mSay) {
          const qPos = noCmt.indexOf(mSay[3], mSay[1].length + (mSay[2] ? mSay[2].length + 1 : 0));
          const q = readQuotedStr(noCmt, qPos);
          if (q && q.end === noCmt.length) {
            out.push(mk("say", { who: mSay[1], expr: mSay[2] || "", text: q.value }));
            i++; continue;
          }
        }

        out.push(mk("raw", { code: t }));
        i++;
      }
      return { blocks: out, nextIdx: i };
    }

    return parseRange(0, 0, isPyFile ? "py" : "story").blocks;
  }

  // -------------------- Serializer: Blocks -> Clean .rpy / .py Code --------------------
  function formatVpTail(p, en) {
    const out = [];
    if (p.fit) out.push((en ? "fit " : "подгонка ") + (en ? (FIT_EN_MAP[p.fit] || p.fit) : p.fit));
    if (p.zoom !== "" && p.zoom != null && String(p.zoom) !== "1") out.push((en ? "zoom " : "масштаб ") + p.zoom);
    if (p.xzoom !== "" && p.xzoom != null) out.push((en ? "xzoom " : "масштаб_x ") + p.xzoom);
    if (p.yzoom !== "" && p.yzoom != null) out.push((en ? "yzoom " : "масштаб_y ") + p.yzoom);
    if (p.xsize) out.push((en ? "xsize " : "ширина ") + p.xsize);
    if (p.ysize) out.push((en ? "ysize " : "высота ") + p.ysize);
    if (p.xoffset !== "" && p.xoffset != null && String(p.xoffset) !== "0" && String(p.xoffset) !== "0%" && String(p.xoffset) !== "0px") out.push((en ? "xoffset " : "смещение_x ") + p.xoffset);
    if (p.yoffset !== "" && p.yoffset != null && String(p.yoffset) !== "0" && String(p.yoffset) !== "0%" && String(p.yoffset) !== "0px") out.push((en ? "yoffset " : "смещение_y ") + p.yoffset);
    if (p.alpha !== "" && p.alpha != null && String(p.alpha) !== "1") out.push((en ? "alpha " : "прозрачность ") + p.alpha);
    if (p.rotate !== "" && p.rotate != null && String(p.rotate) !== "0") out.push((en ? "rotate " : "поворот ") + p.rotate);
    if (p.blur !== "" && p.blur != null && String(p.blur) !== "0") out.push((en ? "blur " : "размытие ") + p.blur);
    if (p.xflip) out.push(en ? "xflip" : "отразить_x");
    if (p.yflip) out.push(en ? "yflip" : "отразить_y");
    return out.length ? (" " + out.join(" ")) : "";
  }

  function serializeBlock(b, indent, lang, inPyCtx) {
    const en = lang === "en";
    const pad = "    ".repeat(indent);
    const p = b.props || {};
    const isPyNow = Boolean(inPyCtx);
    const childIsPy = isPyNow || b.type === "python_block" || (b.type === "init" && Boolean(p.isPy)) || b.type === "py_def" || b.type === "py_class";
    const tTr = function (v) { return !v ? "" : (en ? (TRANS_EN[v] || v) : v); };
    const tPos = function (v) { return !v ? "" : (en ? (POS_EN[v] || v) : v); };
    const tCh = function (v) { return !v ? (en ? "music" : "музыка") : (en ? (CH_EN[v] || v) : v); };
    const kwWith = en ? "with" : "с";
    const kwAt = en ? "at" : "в";
    const padChildren = function (fallbackEmpty) {
      const ch = b.children || [];
      if (!ch.length) return fallbackEmpty ? (pad + "    " + (en ? "pass" : "пропустить") + "\n") : "";
      return ch.map(function (c) { return serializeBlock(c, indent + 1, lang, childIsPy); }).join("");
    };

    switch (b.type) {
      case "comment": return pad + "# " + (p.text || "") + "\n";
      case "raw": return pad + (p.code || "") + "\n";
      case "pass": return pad + (en ? "pass" : "пропустить") + "\n";

      case "label": return pad + (en ? "label " : "метка ") + (p.name || "сцена") + ":\n" + padChildren(false);
      case "jump": return pad + (en ? "jump " : "перейти ") + (p.isExpr ? (en ? "expression " : "выражение ") : "") + (p.target || "старт") + "\n";
      case "call": return pad + (en ? "call " : "вызвать ") + (p.isExpr ? (en ? "expression " : "выражение ") : "") + (p.target || "сцена") + "\n";
      case "return": return pad + (en ? "return" : "вернуть") + (p.expr ? " " + p.expr : "") + "\n";
      case "init_offset": return pad + (en ? "init offset = " : "инит сдвиг = ") + (p.offset != null && p.offset !== "" ? p.offset : "0") + "\n";
      case "init": {
        const pr = p.prio ? (" " + p.prio) : "";
        const py = p.isPy ? (en ? " python" : " питон") : "";
        return pad + (en ? "init" : "инит") + pr + py + ":\n" + padChildren(true);
      }

      case "say": {
        const prefix = p.who ? (p.who + (p.expr ? " " + p.expr : "") + " ") : "";
        return pad + prefix + quotePy(p.text || "") + "\n";
      }
      case "centered": return pad + (en ? "centered " : "по_центру ") + quotePy(p.text || "") + "\n";
      case "extend": return pad + (en ? "extend " : "продолжить ") + quotePy(p.text || "") + "\n";
      case "show_text": {
        let s = pad + (en ? "show text " : "показать текст ") + quotePy(p.text || "");
        if (p.pos) s += " " + kwAt + " " + tPos(p.pos);
        s += formatVpTail(p, en);
        if (p.trans) s += " " + kwWith + " " + tTr(p.trans);
        return s + "\n";
      }
      case "hide_text": return pad + (en ? "hide text" : "скрыть текст") + (p.trans ? " " + kwWith + " " + tTr(p.trans) : "") + "\n";
      case "notify": return pad + (en ? "notify " : "уведомить ") + quotePy(p.text || "") + "\n";
      case "input_stmt": {
        let s = pad + (en ? "input " : "ввод ") + (p.target || "имя") + " " + quotePy(p.prompt || "Введите текст:");
        if (p.defVal !== "" && p.defVal != null) s += (en ? " default " : " по_умолчанию ") + quotePy(p.defVal);
        return s + "\n";
      }
      case "window": {
        const wm = p.mode === "скрыть" ? (en ? "hide" : "скрыть") : (p.mode === "авто" ? (en ? "auto" : "авто") : (en ? "show" : "показать"));
        return pad + (en ? "window " : "окно ") + wm + "\n";
      }
      case "nvl_cmd": {
        if (p.act === "off") return pad + (en ? "adv mode" : "режим адв") + "\n";
        if (p.act === "show") return pad + (en ? "nvl show" : "нвл показать") + "\n";
        if (p.act === "hide") return pad + (en ? "nvl hide" : "нвл скрыть") + "\n";
        if (p.act === "clear") return pad + (en ? "nvl clear" : "нвл очистить") + "\n";
        return pad + (en ? "nvl mode" : "режим нвл") + "\n";
      }
      case "bubble_cmd": return pad + (en ? "bubble mode" : "режим пузырь") + "\n";

      case "scene": {
        const img = p.image || "";
        const ref = /[./\\]/.test(img) ? quotePy(img) : img;
        let s = pad + (en ? "scene " : "сцена ") + ref;
        if (p.transforms) s += " " + kwAt + " " + p.transforms;
        s += formatVpTail(p, en);
        if (p.trans) s += " " + kwWith + " " + tTr(p.trans);
        return s + "\n";
      }
      case "show": {
        const img = p.image || "";
        const ref = /[./\\]/.test(img) ? quotePy(img) : img;
        let s = pad + (en ? "show " : "показать ") + ref;
        if (p.asTag) s += (en ? " as " : " как ") + p.asTag;
        const atParts = [];
        if (p.pos) atParts.push(tPos(p.pos));
        if (p.transforms) atParts.push(p.transforms);
        if (atParts.length) s += " " + kwAt + " " + atParts.join(", ");
        if (p.zorder !== "" && p.zorder != null) s += (en ? " zorder " : " порядок ") + p.zorder;
        if (p.behind) s += (en ? " behind " : " за ") + p.behind;
        s += formatVpTail(p, en);
        if (p.trans) s += " " + kwWith + " " + tTr(p.trans);
        return s + "\n";
      }
      case "hide": return pad + (en ? "hide " : "скрыть ") + (p.image || "герой") + (p.trans ? " " + kwWith + " " + tTr(p.trans) : "") + "\n";
      case "with": return pad + kwWith + " " + tTr(p.trans || "растворение") + "\n";
      case "camera": {
        if (p.reset) return pad + (en ? "camera" : "камера") + "\n";
        let s = pad + (en ? "camera" : "камера");
        if (p.transforms) s += " " + kwAt + " " + p.transforms;
        return s + formatVpTail(p, en) + "\n";
      }
      case "weather_cmd": return pad + (en ? "weather " : "погода ") + (p.kind || "нет") + "\n";
      case "blur_cmd": return pad + (en ? "blur " : "размытие ") + (p.amount != null && p.amount !== "" ? p.amount : "0") + "\n";
      case "video": return pad + (en ? "movie " : "видео ") + quotePy(p.src || "video/intro.mp4") + (p.skippable === false ? (en ? " noskip" : " без_пропуска") : "") + "\n";

      case "menu": return pad + (en ? "menu" : "меню") + (p.setVar ? " " + p.setVar : "") + ":\n" + padChildren(false);
      case "choice": return pad + quotePy(p.text || "Вариант") + (p.cond ? (en ? " if " : " если ") + p.cond : "") + ":\n" + padChildren(true);
      case "menu_set": return pad + (en ? "set " : "установить ") + (p.varName || "выбрано") + "\n";
      case "if": return pad + (en ? "if " : "если ") + (p.cond || "Истина") + ":\n" + padChildren(true);
      case "elif": return pad + (en ? "elif " : "иначеесли ") + (p.cond || "Ложь") + ":\n" + padChildren(true);
      case "else": return pad + (en ? "else:" : "иначе:") + "\n" + padChildren(true);
      case "while": return pad + (en ? "while " : "пока ") + (p.cond || "Ложь") + ":\n" + padChildren(true);
      case "pause": return pad + (en ? "pause" : "пауза") + (p.dur ? " " + p.dur : "") + "\n";

      case "default": return pad + (en ? "default " : "по_умолчанию ") + (p.name || "флаг") + " = " + (p.value || (en ? "False" : "Ложь")) + "\n";
      case "default_pers": return pad + (en ? "default persistent." : "по_умолчанию постоянное.") + (p.key || "флаг") + " = " + (p.value || "0") + "\n";
      case "assign": return pad + (isPyNow ? "" : "$ ") + (p.target || "очки") + " " + (p.op || "=") + " " + (p.expr || "0") + "\n";
      case "persistent_set": return pad + (isPyNow ? "" : "$ ") + (en ? "persistent." : "постоянное.") + (p.key || "флаг") + " " + (p.op || "=") + " " + (p.expr || "1") + "\n";
      case "define": return pad + (en ? "define " : "определить ") + (p.name || "x") + " = " + (p.value || "0") + "\n";
      case "eval": return pad + (isPyNow ? "" : "$ ") + (p.code || "") + "\n";

      case "audio": {
        const act = p.action === "queue" ? (en ? "queue " : "очередь ") : (en ? "play " : "играть ");
        let s = pad + act + tCh(p.channel) + " " + quotePy(p.src || "audio/theme.mp3");
        if (p.fade) s += (en ? " fadein " : " нарастание ") + p.fade;
        if (p.volume) s += (en ? " volume " : " громкость ") + p.volume;
        if (p.loopMode === "loop") s += (en ? " loop" : " повтор");
        else if (p.loopMode === "noloop") s += (en ? " noloop" : " без_повтора");
        return s + "\n";
      }
      case "stop_audio": return pad + (en ? "stop " : "остановить ") + tCh(p.channel) + (p.fade ? (en ? " fadeout " : " затухание ") + p.fade : "") + "\n";

      case "char_def": {
        const args = [quotePy(p.name || "Имя")];
        if (p.color) args.push((en ? "color=" : "цвет=") + quotePy(p.color));
        if (p.image) args.push((en ? "image=" : "картинка=") + quotePy(p.image));
        if (p.sideImage) args.push((en ? "side_image=" : "портрет=") + quotePy(p.sideImage));
        if (p.blip) args.push((en ? "blip=" : "звук_печати=") + quotePy(p.blip));
        if (p.nvl) args.push(en ? 'mode="nvl"' : 'режим="нвл"');
        if (p.bubble) args.push(en ? "bubble=True" : "пузырь=Истина");
        return pad + (en ? "define " : "определить ") + (p.key || "гг") + " = " + (en ? "Character(" : "Персонаж(") + args.join(", ") + ")\n";
      }
      case "image_def": return pad + (en ? "image " : "картинка ") + (p.key || "фон") + " = " + quotePy(p.src || "images/bg_menu.png") + formatVpTail(p, en) + "\n";
      case "layeredimage": return pad + (en ? "layeredimage " : "слой_картинка ") + (p.name || "герой") + ":\n" + padChildren(false);
      case "layer_always": return pad + (en ? "always " : "всегда ") + quotePy(p.src || "images/bg_menu.png") + "\n";
      case "layer_attr": return pad + (en ? "attribute " : "атрибут ") + (p.attr || "эмоция") + " " + quotePy(p.src || "images/bg_menu.png") + "\n";
      case "reg_cg_cmd": {
        let s = pad + (en ? "register_cg " : "галерея_арт ") + quotePy(p.src || "images/bg_menu.png") + " " + quotePy(p.title || "");
        if (p.hint) s += " " + quotePy(p.hint);
        return s + "\n";
      }
      case "cg_cmd": return pad + (en ? "unlock_cg " : "открыть_cg ") + quotePy(p.src || "images/bg_menu.png") + (p.title ? " " + quotePy(p.title) : "") + "\n";
      case "reg_ach_cmd": return pad + (en ? "register_achievement " : "ачивка_описание ") + quotePy(p.id || "id") + " " + quotePy(p.title || "") + " " + quotePy(p.desc || "") + "\n";
      case "achievement_cmd": return pad + (en ? "achievement " : "достижение ") + quotePy(p.id || "id") + " " + quotePy(p.title || "") + " " + quotePy(p.desc || "") + "\n";

      case "screen_def": return pad + (en ? "screen " : "экран ") + (p.name || "панель") + "(" + (p.params || "") + "):\n" + padChildren(false);
      case "show_screen": return pad + (en ? "show screen " : "показать экран ") + (p.name || "панель") + (p.args ? "(" + p.args + ")" : "") + "\n";
      case "hide_screen": return pad + (en ? "hide screen " : "скрыть экран ") + (p.name || "панель") + "\n";
      case "call_screen": return pad + (en ? "call screen " : "вызвать экран ") + (p.name || "панель") + (p.args ? "(" + p.args + ")" : "") + "\n";
      case "scr_modal": return pad + (en ? "modal " : "модальный ") + (p.value ? (en ? "True" : "Истина") : (en ? "False" : "Ложь")) + "\n";
      case "scr_default": return pad + (en ? "default " : "по_умолчанию ") + (p.name || "x") + " = " + (p.value || "0") + "\n";
      case "scr_use": return pad + (en ? "use " : "использовать ") + (p.name || "панель") + (p.args ? "(" + p.args + ")" : "") + "\n";
      case "scr_vbox": return pad + (en ? "vbox" : "вертикаль") + (p.inlineProps ? " " + p.inlineProps : "") + ":\n" + padChildren(false);
      case "scr_hbox": return pad + (en ? "hbox" : "горизонталь") + (p.inlineProps ? " " + p.inlineProps : "") + ":\n" + padChildren(false);
      case "scr_frame": return pad + (en ? "frame" : "рамка") + (p.inlineProps ? " " + p.inlineProps : "") + ":\n" + padChildren(false);
      case "scr_viewport": return pad + (en ? "viewport" : "прокрутка") + (p.inlineProps ? " " + p.inlineProps : "") + ":\n" + padChildren(false);
      case "scr_text": return pad + (en ? "text " : "текст ") + quotePy(p.text || "") + (p.props ? " " + p.props : "") + "\n";
      case "scr_textbutton": return pad + (en ? "textbutton " : "кнопка_текст ") + quotePy(p.text || "Кнопка") + (p.extraProps ? " " + p.extraProps : "") + (p.action ? (en ? " action " : " действие ") + p.action : "") + "\n";
      case "scr_imagebutton": return pad + (en ? "imagebutton" : "кнопка_картинка") + (p.idle ? (en ? " idle " : " обычная ") + quotePy(p.idle) : "") + (p.hover ? (en ? " hover " : " наведение ") + quotePy(p.hover) : "") + (p.action ? (en ? " action " : " действие ") + p.action : "") + "\n";
      case "scr_add": return pad + (en ? "add " : "добавить ") + quotePy(p.src || "images/bg_menu.png") + (p.props ? " " + p.props : "") + "\n";
      case "scr_bar": return pad + (en ? "bar" : "шкала") + (en ? " value " : " значение ") + (p.value || "очки") + (en ? " range " : " максимум ") + (p.max || "100") + "\n";
      case "scr_input": return pad + (en ? "input value " : "ввод значение ") + quotePy(p.varName || "имя") + (p.extraProps ? " " + p.extraProps : "") + "\n";
      case "scr_timer": return pad + (en ? "timer " : "таймер ") + (p.delay || "1.0") + (p.action ? (en ? " action " : " действие ") + p.action : "") + (p.repeat ? (en ? " repeat True" : " повтор Истина") : "") + "\n";
      case "scr_key": return pad + (en ? "key " : "клавиша ") + quotePy(p.key || "k") + (en ? " action " : " действие ") + (p.action || "Вернуть()") + "\n";
      case "scr_null": return pad + (en ? "null width " : "пусто ширина ") + (p.width || "8") + (en ? " height " : " высота ") + (p.height || "8") + "\n";
      case "scr_prop": {
        const k = en ? (SCR_PROP_EN[p.key] || p.key) : p.key;
        return pad + k + " " + (p.value || "") + "\n";
      }
      case "scr_if": return pad + (en ? "if " : "если ") + (p.cond || "Истина") + ":\n" + padChildren(false);
      case "scr_elif": return pad + (en ? "elif " : "иначеесли ") + (p.cond || "Ложь") + ":\n" + padChildren(false);
      case "scr_else": return pad + (en ? "else:" : "иначе:") + "\n" + padChildren(false);
      case "scr_for": return pad + (en ? "for " : "для ") + (p.varName || "x") + (en ? " in " : " в ") + (p.iterable || "[]") + ":\n" + padChildren(false);

      case "transform_def": return pad + (en ? "transform " : "трансформация ") + (p.name || "эффект") + ":\n" + padChildren(false);
      case "atl_anim": return pad + (p.easing === "мягко" ? (en ? "ease " : "мягко ") : (en ? "linear " : "плавно ")) + (p.dur || "0.5") + " " + (p.props || "прозрачность 1.0") + "\n";
      case "atl_set": return pad + (en ? (ATL_PROP_EN[p.prop] || p.prop) : p.prop) + " " + (p.value != null ? p.value : "0") + "\n";
      case "atl_pause": return pad + (en ? "pause " : "задержка ") + (p.dur || "0.5") + "\n";
      case "atl_parallel": return pad + (en ? "parallel:" : "параллельно:") + "\n" + padChildren(false);
      case "atl_repeat": return pad + (en ? "repeat" : "повтор") + "\n";

      case "config_set": {
        const k = en ? (CFG_RU_TO_EN[p.key] || p.key) : (CFG_EN_TO_RU[p.key] || p.key);
        return pad + (en ? "define " : "определить ") + k + " = " + (p.value || '""') + "\n";
      }
      case "translate": return pad + (en ? "translate " : "перевод ") + (p.lang || "en") + " " + quotePy(p.src || "") + " = " + quotePy(p.dst || "") + "\n";
      case "style_raw": return pad + (p.header || "стиль custom:") + "\n" + padChildren(false);

      case "python_block": return pad + (en ? "python:" : "питон:") + "\n" + padChildren(true);
      case "py_decorator": return pad + "@" + (p.text || "staticmethod") + "\n";
      case "py_def": return pad + (en ? "def " : "функция ") + (p.name || "fn") + "(" + (p.params || "") + "):\n" + padChildren(true);
      case "py_class": return pad + (en ? "class " : "класс ") + (p.name || "MyClass") + (p.bases ? "(" + p.bases + ")" : "") + ":\n" + padChildren(true);
      case "py_for": return pad + (en ? "for " : "для ") + (p.target || "i") + (en ? " in " : " в ") + (p.iterable || "range(5)") + ":\n" + padChildren(true);
      case "py_try": return pad + (en ? "try:" : "попытка:") + "\n" + padChildren(true);
      case "py_except": return pad + (en ? "except" : "кроме") + (p.exc ? " " + p.exc : "") + ":\n" + padChildren(true);
      case "py_finally": return pad + (en ? "finally:" : "наконец:") + "\n" + padChildren(true);
      case "py_with": return pad + (en ? "with " : "с ") + (p.expr || "") + ":\n" + padChildren(true);
      case "py_import": {
        if (p.fromMod) return pad + (en ? "from " : "из ") + p.fromMod + (en ? " import " : " импорт ") + (p.target || "*") + (p.alias ? (en ? " as " : " как ") + p.alias : "") + "\n";
        return pad + (en ? "import " : "импорт ") + (p.target || "math") + (p.alias ? (en ? " as " : " как ") + p.alias : "") + "\n";
      }
      case "py_print": return pad + (en ? "print(" : "печать(") + (p.args || "") + ")\n";
      case "py_renpy_call": return pad + (en ? "renpy." : "ренпай.") + (p.fn || "уведомить") + "(" + (p.args || "") + ")\n";
      case "py_break": return pad + (en ? "break" : "прервать") + "\n";
      case "py_continue": return pad + (en ? "continue" : "пропустить_шаг") + "\n";
      case "py_raise": return pad + (en ? "raise" : "поднять") + (p.expr ? " " + p.expr : "") + "\n";
      case "py_assert": return pad + (en ? "assert " : "проверить ") + (p.expr || "True") + "\n";
      case "py_global": return pad + (en ? "global " : "глобальный ") + (p.names || "") + "\n";
      case "py_del": return pad + (en ? "del " : "удалить ") + (p.target || "") + "\n";
      case "py_yield": return pad + (en ? "yield" : "генератор") + (p.expr ? " " + p.expr : "") + "\n";
      case "py_code": return pad + (p.code || "") + "\n";

      default: return pad + (p.code || "") + "\n";
    }
  }

  function serializeBlocksToCode(blocks, isPyFile, lang) {
    const out = [];
    (blocks || []).forEach(function (b, idx) {
      if (idx > 0 && (b.type === "label" || b.type === "screen_def" || b.type === "transform_def" || b.type === "layeredimage" || b.type === "py_def" || b.type === "py_class")) {
        out.push("\n");
      }
      out.push(serializeBlock(b, 0, lang, Boolean(isPyFile)));
    });
    return out.join("");
  }

  // -------------------- Tree Manipulation Helpers --------------------
  function findLoc(list, targetId) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === targetId) return { list: list, index: i, block: list[i], parent: null };
      if (Array.isArray(list[i].children)) {
        const sub = findLoc(list[i].children, targetId);
        if (sub) { if (!sub.parent) sub.parent = list[i]; return sub; }
      }
    }
    return null;
  }

  function containsId(block, id) {
    if (!block) return false;
    if (block.id === id) return true;
    return (block.children || []).some(function (ch) { return containsId(ch, id); });
  }

  function cloneBlockDeep(b) {
    const c = { id: newId(), type: b.type, props: JSON.parse(JSON.stringify(b.props || {})) };
    if (Array.isArray(b.children)) c.children = b.children.map(cloneBlockDeep);
    return c;
  }

  function countBlocks(list) {
    let n = 0;
    (list || []).forEach(function (b) { n += 1 + countBlocks(b.children); });
    return n;
  }

  function getContextForParent(parentBlock, isPyFile, rootList) {
    if (isPyFile) return "py";
    if (!parentBlock) return "story";
    const def = SCHEMAS[parentBlock.type];
    if (parentBlock.type === "init") return parentBlock.props.isPy ? "py" : "story";
    if (parentBlock.type === "python_block" || parentBlock.type === "py_def" || parentBlock.type === "py_class" ||
        parentBlock.type === "py_for" || parentBlock.type === "py_try" || parentBlock.type === "py_except" ||
        parentBlock.type === "py_finally" || parentBlock.type === "py_with") return "py";
    if (rootList && (parentBlock.type === "if" || parentBlock.type === "elif" || parentBlock.type === "else" || parentBlock.type === "while")) {
      const pLoc = findLoc(rootList, parentBlock.id);
      if (pLoc && pLoc.parent) return getContextForParent(pLoc.parent, isPyFile, rootList);
    }
    return (def && def.childCtx) || "story";
  }

  function recommendedTypesForCtx(ctx) {
    if (ctx === "menu") return ["choice", "menu_set", "say", "comment"];
    if (ctx === "screen") return ["scr_frame", "scr_vbox", "scr_hbox", "scr_text", "scr_textbutton", "scr_imagebutton", "scr_bar", "scr_input", "scr_add", "scr_viewport", "scr_if", "scr_else", "scr_for", "scr_prop", "scr_timer", "scr_key", "scr_default", "scr_use", "scr_modal", "scr_null"];
    if (ctx === "atl") return ["atl_set", "atl_anim", "atl_pause", "atl_parallel", "atl_repeat"];
    if (ctx === "layered") return ["layer_always", "layer_attr"];
    if (ctx === "py") return ["py_def", "py_class", "py_import", "assign", "if", "elif", "else", "py_for", "while", "py_try", "py_except", "py_print", "py_renpy_call", "return", "py_decorator", "py_code", "comment"];
    return ["say", "scene", "show", "hide", "menu", "if", "else", "assign", "audio", "jump", "label", "pause", "input_stmt", "weather_cmd", "blur_cmd", "hide_text", "default_pers", "init_offset", "python_block", "char_def", "screen_def", "config_set"];
  }

  function summaryForBlock(b, ctx) {
    const p = b.props || {};
    const def = SCHEMAS[b.type] || { pill: "?", name: b.type, cat: "story" };
    let title = def.name;
    let sub = "";
    let swatch = "";
    let thumb = "";

    switch (b.type) {
      case "label": title = p.name || "метка"; sub = "сцена / ветка"; break;
      case "jump": title = (p.isExpr ? "выраж. " : "") + (p.target || ""); break;
      case "call": title = (p.isExpr ? "выраж. " : "") + (p.target || ""); break;
      case "return": title = p.expr ? ("Вернуть " + p.expr) : "Завершить / вернуть"; break;
      case "comment": title = p.text || ""; break;
      case "init_offset": title = "Сдвиг init = " + (p.offset || "0"); break;
      case "init": title = "init" + (p.prio ? " " + p.prio : "") + (p.isPy ? " python" : ""); break;
      case "raw": title = p.code || "(пусто)"; break;
      case "say": {
        title = p.text || "(пустая реплика)";
        sub = p.who ? (p.who + (p.expr ? " " + p.expr : "")) : "Рассказчик";
        const ch = ctx.characters && ctx.characters[p.who];
        if (ch && ch.color) swatch = ch.color;
        break;
      }
      case "centered": title = p.text || ""; break;
      case "extend": title = p.text || ""; break;
      case "hide_text": title = "Скрыть текст"; sub = p.trans || ""; break;
      case "show_text": title = p.text || ""; sub = [p.pos, p.zoom ? ("×" + p.zoom) : "", p.trans].filter(Boolean).join(" • "); break;
      case "notify": title = p.text || ""; break;
      case "input_stmt": title = p.prompt || "Ввод"; sub = "→ " + (p.target || "имя") + (p.defVal ? ' (по ум. "' + p.defVal + '")' : ""); break;
      case "window": title = "Окно: " + (p.mode || "показать"); break;
      case "nvl_cmd": title = ({ on: "Включить NVL", off: "Вернуть ADV", show: "Показать NVL", hide: "Скрыть NVL", clear: "Очистить NVL" })[p.act] || "NVL"; break;
      case "bubble_cmd": title = "Режим пузырей"; break;
      case "scene": title = p.image || "(фон)"; sub = [p.fit, p.zoom && p.zoom !== "1" ? ("×" + p.zoom) : "", p.xsize || p.ysize ? ((p.xsize || "авто") + "×" + (p.ysize || "авто")) : "", p.blur ? ("blur " + p.blur) : "", p.xflip ? "⇄" : "", p.trans].filter(Boolean).join(" • "); thumb = p.image || ""; break;
      case "show": title = p.image || "(спрайт)"; sub = [p.pos, p.zoom && p.zoom !== "1" ? ("×" + p.zoom) : "", p.xsize || p.ysize ? ((p.xsize || "авто") + "×" + (p.ysize || "авто")) : "", p.xflip ? "⇄" : "", p.alpha && p.alpha !== "1" ? ("α" + p.alpha) : "", p.transforms, p.asTag ? ("как " + p.asTag) : "", p.zorder ? ("z:" + p.zorder) : "", p.trans].filter(Boolean).join(" • "); thumb = p.image || ""; break;
      case "hide": title = p.image || ""; sub = p.trans || ""; break;
      case "with": title = p.trans || "растворение"; break;
      case "camera": title = p.reset ? "Сброс камеры" : ("в " + (p.transforms || "")); break;
      case "weather_cmd": title = "Погода: " + (p.kind || "нет"); break;
      case "blur_cmd": title = "Размытие: " + (p.amount || "0") + " px"; break;
      case "video": title = p.src || "video/intro.mp4"; sub = p.skippable === false ? "без пропуска" : "можно пропустить"; break;
      case "menu": title = p.setVar ? ("Меню (set " + p.setVar + ")") : "Меню выбора"; break;
      case "choice": title = p.text || "Вариант"; sub = p.cond ? ("если " + p.cond) : ""; break;
      case "menu_set": title = "Скрывать в: " + (p.varName || ""); break;
      case "if": case "elif": case "scr_if": case "scr_elif": title = p.cond || "условие"; break;
      case "else": case "scr_else": title = "Иначе"; break;
      case "while": title = p.cond || "условие"; break;
      case "pause": title = p.dur ? (p.dur + " сек") : "по клику"; break;
      case "default_pers": title = "постоянное." + (p.key || "флаг") + " = " + (p.value || "0"); break;
      case "default": title = (p.name || "флаг") + " = " + (p.value || ""); break;
      case "assign": title = (p.target || "x") + " " + (p.op || "=") + " " + (p.expr || ""); break;
      case "persistent_set": title = "постоянное." + (p.key || "флаг") + " " + (p.op || "=") + " " + (p.expr || ""); break;
      case "define": title = (p.name || "") + " = " + (p.value || ""); break;
      case "eval": title = p.code || ""; break;
      case "audio": title = (p.action === "queue" ? "Очередь " : "") + (p.channel || "музыка") + ": " + (p.src || ""); sub = [p.fade ? ("нараст. " + p.fade + "с") : "", p.volume ? ("громк. " + p.volume) : ""].filter(Boolean).join(" • "); break;
      case "stop_audio": title = "Стоп: " + (p.channel || "музыка"); sub = p.fade ? ("затух. " + p.fade + "с") : ""; break;
      case "char_def": title = (p.key || "") + " — " + (p.name || ""); swatch = p.color || "#7cc4e8"; sub = [p.nvl ? "NVL" : "", p.bubble ? "Пузырь" : "", p.sideImage ? "Портрет" : ""].filter(Boolean).join(" • "); break;
      case "image_def": title = p.key || ""; sub = p.src || ""; thumb = p.src || ""; break;
      case "layeredimage": title = p.name || "герой"; break;
      case "layer_always": title = p.src || ""; thumb = p.src || ""; break;
      case "layer_attr": title = p.attr || ""; sub = p.src || ""; thumb = p.src || ""; break;
      case "reg_cg_cmd": case "cg_cmd": title = p.title || p.src || ""; sub = p.src || ""; thumb = p.src || ""; break;
      case "reg_ach_cmd": case "achievement_cmd": title = p.title || p.id || ""; sub = p.desc || ""; break;
      case "screen_def": title = (p.name || "экран") + "(" + (p.params || "") + ")"; break;
      case "show_screen": case "call_screen": title = (p.name || "экран") + (p.args ? "(" + p.args + ")" : ""); break;
      case "hide_screen": title = p.name || "экран"; break;
      case "scr_default": title = "default " + (p.name || "x") + " = " + (p.value || "0"); break;
      case "scr_use": title = "use " + (p.name || "") + (p.args ? "(" + p.args + ")" : ""); break;
      case "scr_modal": title = "Модальный: " + (p.value ? "Да" : "Нет"); break;
      case "scr_vbox": title = "Колонка (vbox)"; sub = p.inlineProps || ""; break;
      case "scr_hbox": title = "Ряд (hbox)"; sub = p.inlineProps || ""; break;
      case "scr_frame": title = "Рамка (frame)"; sub = p.inlineProps || ""; break;
      case "scr_viewport": title = "Прокрутка (viewport)"; sub = p.inlineProps || ""; break;
      case "scr_text": title = p.text || ""; sub = p.props || ""; break;
      case "scr_textbutton": title = p.text || "Кнопка"; sub = p.action || ""; break;
      case "scr_imagebutton": title = p.idle || "кнопка-картинка"; sub = p.action || ""; thumb = p.idle || ""; break;
      case "scr_add": title = p.src || ""; thumb = p.src || ""; break;
      case "scr_bar": title = (p.value || "") + " / " + (p.max || "100"); break;
      case "scr_input": title = "Поле → " + (p.varName || "имя"); break;
      case "scr_timer": title = (p.delay || "1") + " сек"; sub = p.action || ""; break;
      case "scr_key": title = "Клавиша: " + (p.key || ""); sub = p.action || ""; break;
      case "scr_null": title = "Отступ " + (p.width || 8) + "×" + (p.height || 8); break;
      case "scr_prop": title = (p.key || "") + ": " + (p.value || ""); break;
      case "scr_for": title = (p.varName || "x") + " в " + (p.iterable || ""); break;
      case "transform_def": title = p.name || "эффект"; break;
      case "atl_anim": title = (p.easing || "плавно") + " " + (p.dur || "0.5") + "с"; sub = p.props || ""; break;
      case "atl_set": title = (p.prop || "") + " → " + (p.value || ""); break;
      case "atl_pause": title = "Пауза " + (p.dur || "0.5") + "с"; break;
      case "atl_parallel": title = "Параллельно"; break;
      case "atl_repeat": title = "Повтор цикла"; break;
      case "config_set": title = p.key || ""; sub = p.value || ""; if (p.value && /^["']?(#[0-9a-fA-F]{3,8})/.test(p.value)) swatch = p.value.replace(/["']/g, ""); break;
      case "translate": title = "[" + (p.lang || "en") + "] " + (p.src || ""); sub = "→ " + (p.dst || ""); break;
      case "style_raw": title = p.header || "style"; break;
      case "python_block": title = "Блок Python"; break;
      case "py_decorator": title = "@" + (p.text || ""); break;
      case "py_def": title = (p.name || "fn") + "(" + (p.params || "") + ")"; break;
      case "py_class": title = (p.name || "Class") + (p.bases ? "(" + p.bases + ")" : ""); break;
      case "py_for": title = (p.target || "i") + " в " + (p.iterable || ""); break;
      case "py_except": title = p.exc || "любая ошибка"; break;
      case "py_with": title = p.expr || ""; break;
      case "py_import": title = (p.fromMod ? ("из " + p.fromMod + " ") : "") + "импорт " + (p.target || "") + (p.alias ? " как " + p.alias : ""); break;
      case "py_print": title = p.args || ""; break;
      case "py_renpy_call": title = "ренпай." + (p.fn || "") + "(" + (p.args || "") + ")"; break;
      case "py_raise": title = p.expr || "поднять"; break;
      case "py_assert": title = p.expr || ""; break;
      case "py_global": title = p.names || ""; break;
      case "py_del": title = p.target || ""; break;
      case "py_yield": title = p.expr || ""; break;
      case "py_code": title = p.code || ""; break;
    }
    return { pill: def.pill, cat: def.cat, title: String(title || ""), sub: String(sub || ""), swatch: swatch, thumb: thumb };
  }

  // -------------------- UI Controller --------------------
  const BlocksUI = {
    blocks: [],
    isPy: false,
    lang: "ru",
    mounted: false,
    hooks: null,
    clipboard: null,
    selectedId: null,
    searchQuery: "",
    allCollapsed: false,
    dom: {},
    paletteTarget: null, // { listRef, index, parentCtx }
    paletteCat: "rec",
    paletteSearch: "",
    dragState: null,

    init: function (hooks) {
      this.hooks = hooks;
      if (this.mounted) return;
      this.mounted = true;
      this.dom = {
        ws: document.getElementById("blocks-workspace"),
        scroll: document.getElementById("blk-scroll"),
        rootList: document.getElementById("blk-root-list"),
        search: document.getElementById("blk-search"),
        count: document.getElementById("blk-count"),
        jumpStrip: document.getElementById("blk-jump-strip"),
        btnAdd: document.getElementById("blk-dock-add"),
        btnPaste: document.getElementById("blk-dock-paste"),
        btnCollapseAll: document.getElementById("blk-dock-collapse"),
        btnLang: document.getElementById("blk-dock-lang"),
        btnRun: document.getElementById("blk-dock-run"),
        btnUndo: document.getElementById("blk-dock-undo"),
        btnRedo: document.getElementById("blk-dock-redo"),
        sheetBackdrop: document.getElementById("blk-sheet-backdrop"),
        sheetTitle: document.getElementById("blk-sheet-title"),
        sheetBody: document.getElementById("blk-sheet-body"),
        sheetFoot: document.getElementById("blk-sheet-foot"),
        sheetClose: document.getElementById("blk-sheet-close")
      };

      const self = this;
      if (this.dom.search) {
        this.dom.search.addEventListener("input", function () {
          self.searchQuery = self.dom.search.value.trim().toLowerCase();
          self.applyFilter();
        });
      }
      if (this.dom.btnAdd) {
        this.dom.btnAdd.addEventListener("click", function () {
          self.openPalette(null, self.blocks.length, self.isPy ? "py" : "story");
        });
      }
      if (this.dom.btnPaste) {
        this.dom.btnPaste.addEventListener("click", function () {
          if (!self.clipboard) return;
          const copy = cloneBlockDeep(self.clipboard);
          const loc = self.selectedId ? findLoc(self.blocks, self.selectedId) : null;
          if (loc) loc.list.splice(loc.index + 1, 0, copy);
          else self.blocks.push(copy);
          self.selectedId = copy.id;
          self.commit();
          self.hooks.toast("Блок вставлен");
        });
      }
      if (this.dom.btnCollapseAll) {
        this.dom.btnCollapseAll.addEventListener("click", function () {
          self.allCollapsed = !self.allCollapsed;
          const setC = function (arr) {
            (arr || []).forEach(function (b) {
              if (b.children) { b.collapsed = self.allCollapsed; setC(b.children); }
            });
          };
          setC(self.blocks);
          self.dom.btnCollapseAll.textContent = self.allCollapsed ? "Развернуть" : "Свернуть";
          self.render();
        });
      }
      if (this.dom.btnLang) {
        this.dom.btnLang.addEventListener("click", function () {
          self.lang = self.lang === "ru" ? "en" : "ru";
          self.dom.btnLang.textContent = "Код: " + self.lang.toUpperCase();
          self.commit();
          self.hooks.toast(self.lang === "ru" ? "Генерация кода: русский" : "Генерация кода: английский");
        });
      }
      if (this.dom.btnRun) {
        this.dom.btnRun.addEventListener("click", function () {
          self.hooks.runPreview("");
        });
      }
      if (this.dom.btnUndo) this.dom.btnUndo.addEventListener("click", function () { self.hooks.undo(); });
      if (this.dom.btnRedo) this.dom.btnRedo.addEventListener("click", function () { self.hooks.redo(); });

      if (this.dom.sheetClose) {
        this.dom.sheetClose.addEventListener("click", function () { self.closeSheet(); });
      }
      if (this.dom.sheetBackdrop) {
        this.dom.sheetBackdrop.addEventListener("click", function (e) {
          if (e.target === self.dom.sheetBackdrop) self.closeSheet();
        });
      }

      // Global touch/pointer handlers for smooth drag & drop
      window.addEventListener("pointermove", function (e) { self.onDragMove(e); }, { passive: false });
      window.addEventListener("pointerup", function (e) { self.onDragEnd(e); });
      window.addEventListener("pointercancel", function (e) { self.onDragEnd(e); });
    },

    loadFromCode: function (codeText, isPyFile) {
      this.isPy = Boolean(isPyFile);
      this.blocks = parseCodeToBlocks(codeText, this.isPy);
      this.selectedId = null;
      this.render();
    },

    toCode: function () {
      return serializeBlocksToCode(this.blocks, this.isPy, this.lang);
    },

    _commitTimer: null,
    commit: function () {
      clearTimeout(this._commitTimer); this._commitTimer = null;
      const code = this.toCode();
      if (this.hooks && typeof this.hooks.onCodeChange === "function") {
        this.hooks.onCodeChange(code);
      }
      this.render();
    },
    commitSoft: function () {
      clearTimeout(this._commitTimer);
      this._commitTimer = setTimeout(() => {
        this._commitTimer = null;
        const code = this.toCode();
        if (this.hooks && typeof this.hooks.onCodeChange === "function") {
          this.hooks.onCodeChange(code);
        }
        this.render();
      }, 140);
    },

    handleBack: function () {
      if (this.dom.sheetBackdrop && !this.dom.sheetBackdrop.classList.contains("hidden")) {
        this.closeSheet();
        return true;
      }
      return false;
    },

    getCtx: function () {
      return (this.hooks && typeof this.hooks.getProjectContext === "function")
        ? this.hooks.getProjectContext()
        : { projectId: "", media: [], characters: {}, labels: [], screens: [], transforms: [], variables: [] };
    },

    render: function () {
      if (!this.dom.rootList) return;
      const ctx = this.getCtx();
      this.dom.rootList.innerHTML = "";
      if (this.dom.btnPaste) this.dom.btnPaste.classList.toggle("hidden", !this.clipboard);
      if (this.dom.count) this.dom.count.textContent = countBlocks(this.blocks) + " бл.";

      this.renderJumpStrip();

      if (!this.blocks.length) {
        const em = document.createElement("div");
        em.className = "blk-empty-hint";
        em.textContent = this.isPy
          ? "Модуль Python пуст. Нажмите «+ Блок», чтобы добавить функцию, класс или импорт."
          : "Файл пуст. Нажмите «+ Блок» внизу, чтобы добавить метку, диалог, фон или готовый шаблон сцены.";
        this.dom.rootList.appendChild(em);
        return;
      }

      const self = this;
      this.blocks.forEach(function (b) {
        self.dom.rootList.appendChild(self.buildCardEl(b, self.blocks, null, ctx));
      });
      this.applyFilter();
    },

    renderJumpStrip: function () {
      if (!this.dom.jumpStrip) return;
      this.dom.jumpStrip.innerHTML = "";
      const self = this;
      const targets = [];
      const scan = function (arr) {
        (arr || []).forEach(function (b) {
          if (b.type === "label") targets.push({ id: b.id, label: b.props.name || "метка", cls: "" });
          else if (b.type === "screen_def") targets.push({ id: b.id, label: "UI:" + (b.props.name || ""), cls: "is-scr" });
          else if (b.type === "transform_def") targets.push({ id: b.id, label: "ATL:" + (b.props.name || ""), cls: "is-tr" });
          else if (b.type === "py_def" || b.type === "py_class") targets.push({ id: b.id, label: (b.type === "py_class" ? "class " : "def ") + (b.props.name || ""), cls: "is-py" });
        });
      };
      scan(this.blocks);
      targets.forEach(function (t) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "blk-jump-chip " + t.cls;
        chip.textContent = t.label;
        chip.onclick = function () {
          const el = self.dom.scroll.querySelector('[data-bid="' + t.id + '"]');
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "start" });
            self.selectedId = t.id;
            self.dom.scroll.querySelectorAll(".blk-card.selected").forEach(function (x) { x.classList.remove("selected"); });
            el.classList.add("selected");
          }
        };
        self.dom.jumpStrip.appendChild(chip);
      });
    },

    applyFilter: function () {
      const q = this.searchQuery;
      const cards = this.dom.rootList.querySelectorAll(".blk-card");
      cards.forEach(function (c) {
        if (!q) { c.classList.remove("match-hidden"); return; }
        const txt = (c.textContent || "").toLowerCase();
        c.classList.toggle("match-hidden", txt.indexOf(q) === -1);
      });
    },

    buildCardEl: function (b, listRef, parentBlock, ctx) {
      const self = this;
      const info = summaryForBlock(b, ctx);
      const card = document.createElement("div");
      card.className = "blk-card blk-cat-" + info.cat +
        (b.id === this.selectedId ? " selected" : "") +
        (b.collapsed ? " collapsed" : "");
      card.setAttribute("data-bid", b.id);

      const head = document.createElement("div");
      head.className = "blk-head";

      // Drag handle
      const drag = document.createElement("div");
      drag.className = "blk-drag";
      drag.textContent = "⋮⋮";
      drag.addEventListener("pointerdown", function (e) { self.onDragStart(e, b, card); });
      head.appendChild(drag);

      // Collapse arrow for container blocks
      const afterBtn = document.createElement("button");
      afterBtn.type = "button";
      afterBtn.className = "btn-flat btn-sm";
      afterBtn.textContent = "+ После";
      afterBtn.onclick = function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) self.openPalette(loc.parent, loc.index + 1, getContextForParent(loc.parent, self.isPy, self.blocks));
      };
      foot.appendChild(afterBtn);
      if (Array.isArray(b.children)) {
        const colBtn = document.createElement("button");
        colBtn.type = "button";
        colBtn.className = "blk-collapse";
        colBtn.textContent = b.collapsed ? "▸" : "▾";
        colBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          b.collapsed = !b.collapsed;
          card.classList.toggle("collapsed", b.collapsed);
          colBtn.textContent = b.collapsed ? "▸" : "▾";
        });
        head.appendChild(colBtn);
      }

      // Pill badge
      const pill = document.createElement("span");
      pill.className = "blk-pill";
      pill.textContent = info.pill;
      head.appendChild(pill);

      // Swatch or mini image thumbnail
      if (info.swatch && /^#[0-9a-fA-F]{3,8}$/.test(info.swatch)) {
        const sw = document.createElement("span");
        sw.className = "blk-swatch";
        sw.style.background = info.swatch;
        head.appendChild(sw);
      } else if (info.thumb && ctx.projectId && /\.(png|jpg|jpeg|webp|gif)$/i.test(info.thumb)) {
        const im = document.createElement("img");
        im.className = "blk-thumb-mini";
        im.src = "/__preview/" + encodeURIComponent(ctx.projectId) + "/" + info.thumb.replace(/^\/+/, "");
        im.alt = "";
        im.onerror = function () { im.style.display = "none"; };
        head.appendChild(im);
      }

      // Title + subtitle
      const sum = document.createElement("div");
      sum.className = "blk-body-sum";
      const tEl = document.createElement("div");
      tEl.className = "blk-title";
      tEl.textContent = info.title;
      sum.appendChild(tEl);
      if (info.sub) {
        const sEl = document.createElement("div");
        sEl.className = "blk-sub";
        sEl.textContent = info.sub;
        sum.appendChild(sEl);
      }
      head.appendChild(sum);

      const afterBtn = document.createElement("button");
      afterBtn.type = "button";
      afterBtn.className = "btn-flat btn-sm";
      afterBtn.textContent = "+ После";
      afterBtn.onclick = function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) self.openPalette(loc.parent, loc.index + 1, getContextForParent(loc.parent, self.isPy, self.blocks));
      };
      foot.appendChild(afterBtn);
      if (Array.isArray(b.children)) {
        const cnt = document.createElement("span");
        cnt.className = "blk-child-count";
        cnt.textContent = String(b.children.length);
        head.appendChild(cnt);
      }

      // Quick head buttons
      const hbtns = document.createElement("div");
      hbtns.className = "blk-head-btns";
      if (b.type === "label") {
        const rBtn = document.createElement("button");
        rBtn.type = "button";
        rBtn.className = "blk-mini-btn run";
        rBtn.textContent = "▶";
        rBtn.title = "Запустить с этой метки";
        rBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          self.hooks.runPreview(b.props.name || "");
        });
        hbtns.appendChild(rBtn);
      }
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "blk-mini-btn";
      moreBtn.textContent = "✎";
      moreBtn.title = "Редактировать блок";
      moreBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        self.selectedId = b.id;
        self.openInspector(b);
      });
      hbtns.appendChild(moreBtn);
      head.appendChild(hbtns);

      head.addEventListener("click", function () {
        self.selectedId = b.id;
        self.openInspector(b);
      });

      card.appendChild(head);

      // Children container
      const afterBtn = document.createElement("button");
      afterBtn.type = "button";
      afterBtn.className = "btn-flat btn-sm";
      afterBtn.textContent = "+ После";
      afterBtn.onclick = function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) self.openPalette(loc.parent, loc.index + 1, getContextForParent(loc.parent, self.isPy, self.blocks));
      };
      foot.appendChild(afterBtn);
      if (Array.isArray(b.children)) {
        const chWrap = document.createElement("div");
        chWrap.className = "blk-children";
        const chList = document.createElement("div");
        chList.className = "blk-list";
        chList.setAttribute("data-parent-id", b.id);
        if (!b.children.length) {
          const hint = document.createElement("div");
          hint.className = "blk-empty-hint compact";
          hint.textContent = "Пусто — добавьте блок внутрь";
          chList.appendChild(hint);
        } else {
          b.children.forEach(function (child) {
            chList.appendChild(self.buildCardEl(child, b.children, b, ctx));
          });
        }
        chWrap.appendChild(chList);

        const addCh = document.createElement("button");
        addCh.type = "button";
        addCh.className = "blk-add-child";
        addCh.textContent = "+ Добавить блок внутрь";
        addCh.addEventListener("click", function (e) {
          e.stopPropagation();
          self.openPalette(b, b.children.length, getContextForParent(b, self.isPy, self.blocks));
        });
        chWrap.appendChild(addCh);
        card.appendChild(chWrap);
      }

      return card;
    },

    // -------------------- Touch Pointer Drag & Drop --------------------
    onDragStart: function (e, block, cardEl) {
      e.preventDefault();
      e.stopPropagation();
      const ghost = document.createElement("div");
      ghost.className = "blk-drag-ghost";
      const s = summaryForBlock(block, this.getCtx());
      ghost.textContent = "[" + s.pill + "] " + s.title;
      ghost.style.left = Math.max(8, e.clientX - 40) + "px";
      ghost.style.top = Math.max(8, e.clientY - 22) + "px";
      document.body.appendChild(ghost);
      cardEl.classList.add("dragging");
      this.dragState = { blockId: block.id, ghost: ghost, cardEl: cardEl, dropTarget: null, dropPos: "after", targetListParentId: null };
    },

    onDragMove: function (e) {
      if (!this.dragState) return;
      e.preventDefault();
      const ds = this.dragState;
      ds.ghost.style.left = Math.max(8, Math.min(window.innerWidth - 200, e.clientX - 40)) + "px";
      ds.ghost.style.top = Math.max(8, e.clientY - 22) + "px";

      // Auto-scroll when dragging near top/bottom edge of block workspace
      const scRect = this.dom.scroll.getBoundingClientRect();
      if (e.clientY < scRect.top + 48) this.dom.scroll.scrollTop -= 10;
      else if (e.clientY > scRect.bottom - 48) this.dom.scroll.scrollTop += 10;

      // Clear previous drop hints
      this.dom.scroll.querySelectorAll(".drop-before,.drop-after,.drop-inside").forEach(function (el) {
        el.classList.remove("drop-before", "drop-after", "drop-inside");
      });
      ds.dropTarget = null;
      ds.targetListParentId = null;

      ds.ghost.style.display = "none";
      const under = document.elementFromPoint(e.clientX, e.clientY);
      ds.ghost.style.display = "";
      if (!under) return;

      const overCard = under.closest(".blk-card");
      if (overCard && overCard.getAttribute("data-bid") !== ds.blockId) {
        const r = overCard.getBoundingClientRect();
        const relY = (e.clientY - r.top) / Math.max(1, r.height);
        const targetId = overCard.getAttribute("data-bid");
        const srcLoc = findLoc(this.blocks, ds.blockId);
        if (srcLoc && containsId(srcLoc.block, targetId)) return;
        const tgtLoc = findLoc(this.blocks, targetId);
        if (tgtLoc && Array.isArray(tgtLoc.block.children) && relY > 0.35 && relY < 0.72) {
          const inner = overCard.querySelector(":scope > .blk-children > .blk-list");
          if (inner) {
            inner.classList.add("drop-inside");
            ds.targetListParentId = targetId;
            ds.dropTarget = targetId;
            ds.dropPos = "inside";
            return;
          }
        }
        ds.dropTarget = targetId;
        ds.dropPos = relY < 0.5 ? "before" : "after";
        overCard.classList.add(ds.dropPos === "before" ? "drop-before" : "drop-after");
      }
    },

    onDragEnd: function () {
      if (!this.dragState) return;
      const ds = this.dragState;
      this.dragState = null;
      if (ds.ghost && ds.ghost.parentNode) ds.ghost.remove();
      if (ds.cardEl) ds.cardEl.classList.remove("dragging");
      this.dom.scroll.querySelectorAll(".drop-before,.drop-after,.drop-inside").forEach(function (el) {
        el.classList.remove("drop-before", "drop-after", "drop-inside");
      });

      if (!ds.dropTarget) return;
      const srcLoc = findLoc(this.blocks, ds.blockId);
      const tgtLoc = findLoc(this.blocks, ds.dropTarget);
      if (!srcLoc || !tgtLoc || containsId(srcLoc.block, ds.dropTarget)) return;

      const moved = srcLoc.list.splice(srcLoc.index, 1)[0];
      const freshTgt = findLoc(this.blocks, ds.dropTarget);
      if (!freshTgt) { this.blocks.push(moved); this.commit(); return; }

      if (ds.dropPos === "inside" && Array.isArray(freshTgt.block.children)) {
        freshTgt.block.collapsed = false;
        freshTgt.block.children.push(moved);
      } else {
        const insIdx = ds.dropPos === "before" ? freshTgt.index : freshTgt.index + 1;
        freshTgt.list.splice(insIdx, 0, moved);
      }
      this.selectedId = moved.id;
      this.commit();
    },

    // -------------------- Bottom Sheet Helper --------------------
    openSheet: function (titleHtml, bodyEl, footEl) {
      this.dom.sheetTitle.innerHTML = titleHtml;
      this.dom.sheetBody.innerHTML = "";
      this.dom.sheetBody.appendChild(bodyEl);
      this.dom.sheetFoot.innerHTML = "";
      if (footEl) {
        this.dom.sheetFoot.appendChild(footEl);
        this.dom.sheetFoot.style.display = "flex";
      } else {
        this.dom.sheetFoot.style.display = "none";
      }
      this.dom.sheetBackdrop.classList.remove("hidden");
    },

    closeSheet: function () {
      if (this._commitTimer) this.commit();
      this.dom.sheetBackdrop.classList.add("hidden");
    },

    // -------------------- Context-Aware Block Palette --------------------
    openPalette: function (parentBlock, insertIndex, ctxKind) {
      const self = this;
      this.paletteTarget = { parentBlock: parentBlock, insertIndex: insertIndex, ctxKind: ctxKind };
      if (!this.paletteCat || (ctxKind === "py" && this.paletteCat === "story")) this.paletteCat = "rec";
      this.paletteSearch = "";

      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;flex-direction:column;gap:8px;";

      const sInp = document.createElement("input");
      sInp.type = "text";
      sInp.className = "ins-input";
      sInp.style.minHeight = "40px";
      sInp.placeholder = "Поиск блока: диалог, меню, погода, кнопка, класс...";
      wrap.appendChild(sInp);

      const catBar = document.createElement("div");
      catBar.className = "pal-cats";
      wrap.appendChild(catBar);

      const grid = document.createElement("div");
      grid.className = "pal-grid";
      wrap.appendChild(grid);

      const renderCats = () => {
        catBar.innerHTML = "";
        CATEGORIES.forEach(function (c) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pal-cat-btn" + (self.paletteCat === c.id ? " active" : "");
          btn.style.setProperty("--bc", c.color);
          btn.textContent = c.label;
          btn.onclick = function () { self.paletteCat = c.id; renderCats(); renderItems(); };
          catBar.appendChild(btn);
        });
      };

      const insertCreated = function (createdArr) {
        const list = parentBlock ? parentBlock.children : self.blocks;
        const pos = Math.max(0, Math.min(list.length, insertIndex));
        createdArr.forEach(function (nb, k) { list.splice(pos + k, 0, nb); });
        if (parentBlock) parentBlock.collapsed = false;
        self.selectedId = createdArr[0].id;
        self.closeSheet();
        self.commit();
        if (createdArr.length === 1 && createdArr[0].type !== "pass" && createdArr[0].type !== "atl_repeat" && createdArr[0].type !== "else" && createdArr[0].type !== "py_break" && createdArr[0].type !== "py_continue") {
          self.openInspector(createdArr[0]);
        }
      };

      const renderItems = () => {
        grid.innerHTML = "";
        const q = self.paletteSearch.toLowerCase();
        if (self.paletteCat === "macro" && !q) {
          MACROS.forEach(function (m) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pal-item blk-cat-macro";
            btn.innerHTML = '<span class="blk-pill">НАБОР</span><span class="pal-item-info"><span class="pal-item-name">' + escAttr(m.name) + '</span><span class="pal-item-desc">' + escAttr(m.desc) + "</span></span>";
            btn.onclick = function () { insertCreated(m.build()); };
            grid.appendChild(btn);
          });
          return;
        }
        let keys = [];
        if (q) {
          keys = Object.keys(SCHEMAS).filter(function (k) {
            const d = SCHEMAS[k];
            return d.name.toLowerCase().indexOf(q) !== -1 || d.desc.toLowerCase().indexOf(q) !== -1 || d.pill.toLowerCase().indexOf(q) !== -1 || k.indexOf(q) !== -1;
          });
        } else if (self.paletteCat === "rec") {
          keys = recommendedTypesForCtx(ctxKind);
        } else {
          keys = Object.keys(SCHEMAS).filter(function (k) { return SCHEMAS[k].cat === self.paletteCat; });
        }

        keys.forEach(function (k) {
          const d = SCHEMAS[k];
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pal-item blk-cat-" + d.cat;
          btn.innerHTML = '<span class="blk-pill">' + escAttr(d.pill) + '</span><span class="pal-item-info"><span class="pal-item-name">' + escAttr(d.name) + '</span><span class="pal-item-desc">' + escAttr(d.desc) + "</span></span>";
          btn.onclick = function () { insertCreated([mk(k)]); };
          grid.appendChild(btn);
        });
        if (!keys.length) {
          grid.innerHTML = '<div class="blk-empty-hint compact" style="grid-column:1/-1;">Ничего не найдено</div>';
        }
      };

      sInp.addEventListener("input", function () { self.paletteSearch = sInp.value.trim(); renderItems(); });
      renderCats();
      renderItems();
      const where = parentBlock ? ("внутрь «" + summaryForBlock(parentBlock, this.getCtx()).pill + "»") : "в конец / после выбранного";
      this.openSheet("Добавить блок (" + where + ")", wrap, null);
    },

    // -------------------- Bottom-Sheet Block Inspector --------------------
    openInspector: function (b) {
      const self = this;
      const def = SCHEMAS[b.type] || { pill: "?", name: b.type, cat: "story" };
      const ctx = this.getCtx();
      const body = document.createElement("div");
      body.style.cssText = "display:flex;flex-direction:column;gap:10px;";

      // Block action bar: Up, Down, Into prev container, Out of parent, Dup, Cut, Add child, Delete
      const ops = document.createElement("div");
      ops.className = "ins-ops-bar";
      const mkOp = function (label, cls, fn) {
        const bt = document.createElement("button");
        bt.type = "button";
        bt.className = "ins-op-btn" + (cls ? " " + cls : "");
        bt.textContent = label;
        bt.onclick = fn;
        return bt;
      };
      ops.appendChild(mkOp("↑ Вверх", "", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc && loc.index > 0) {
          const t = loc.list[loc.index - 1]; loc.list[loc.index - 1] = b; loc.list[loc.index] = t;
          self.commit();
        }
      }));
      ops.appendChild(mkOp("↓ Вниз", "", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc && loc.index < loc.list.length - 1) {
          const t = loc.list[loc.index + 1]; loc.list[loc.index + 1] = b; loc.list[loc.index] = t;
          self.commit();
        }
      }));
      ops.appendChild(mkOp("→ Внутрь", "", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc && loc.index > 0) {
          const prev = loc.list[loc.index - 1];
          if (Array.isArray(prev.children)) {
            loc.list.splice(loc.index, 1);
            prev.collapsed = false;
            prev.children.push(b);
            self.commit();
          } else self.hooks.toast("Предыдущий блок не контейнер");
        }
      }));
      ops.appendChild(mkOp("← Наружу", "", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc && loc.parent) {
          const pLoc = findLoc(self.blocks, loc.parent.id);
          if (pLoc) {
            loc.list.splice(loc.index, 1);
            pLoc.list.splice(pLoc.index + 1, 0, b);
            self.commit();
          }
        }
      }));
      ops.appendChild(mkOp("Дубль", "", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) {
          const copy = cloneBlockDeep(b);
          loc.list.splice(loc.index + 1, 0, copy);
          self.selectedId = copy.id;
          self.commit();
          self.hooks.toast("Блок продублирован");
        }
      }));
      ops.appendChild(mkOp("Вырез.", "", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) {
          self.clipboard = cloneBlockDeep(b);
          loc.list.splice(loc.index, 1);
          self.closeSheet();
          self.commit();
          self.hooks.toast("Вырезано — нажмите «Вставить»");
        }
      }));
      ops.appendChild(mkOp("Копия", "", function () {
        self.clipboard = cloneBlockDeep(b);
        self.render();
        self.hooks.toast("Скопировано — нажмите «Вставить»");
      }));
      ops.appendChild(mkOp("Удалить", "danger", function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) {
          loc.list.splice(loc.index, 1);
          self.closeSheet();
          self.commit();
          self.hooks.toast("Блок удалён");
        }
      }));
      body.appendChild(ops);

      // Live generated code preview box
      const preview = document.createElement("div");
      preview.className = "ins-preview-box";
      let _refreshMiniStage = null;
      const updatePreview = (instant) => {
        const _l = findLoc(self.blocks, b.id);
        const _inPy = self.isPy || Boolean(_l && _l.parent && (getContextForParent(_l.parent, self.isPy, self.blocks) === "py"));
        preview.textContent = serializeBlock(b, 0, self.lang, _inPy).trim();
        if (typeof _refreshMiniStage === "function") _refreshMiniStage();
        if (instant) self.commit(); else self.commitSoft();
      };


      const addSlider = function (parentEl, label, key, min, max, step, defVal, unit) {
        const f = document.createElement("div");
        f.className = "ins-field";
        f.innerHTML = '<div class="ins-label"><span>' + escAttr(label) + "</span></div>";
        const row = document.createElement("div");
        row.className = "ins-slider-row";
        const rawCur = b.props[key];
        const numCur = rawCur !== "" && rawCur != null ? parseFloat(String(rawCur)) : defVal;
        const rng = document.createElement("input");
        rng.type = "range"; rng.min = String(min); rng.max = String(max); rng.step = String(step);
        rng.value = String(isNaN(numCur) ? defVal : numCur);
        const badge = document.createElement("span");
        badge.className = "ins-slider-val";
        const fmt = function (v) { return (unit === "%" ? (Math.round(v) + "%") : (unit === "°" ? (Math.round(v) + "°") : (unit === "px" ? (Math.round(v) + "px") : (Math.round(v * 100) / 100 + (unit || ""))))); };
        badge.textContent = rawCur !== "" && rawCur != null ? fmt(numCur) : fmt(defVal);
        rng.oninput = function () {
          const val = parseFloat(rng.value);
          badge.textContent = fmt(val);
          b.props[key] = (unit === "%" || unit === "px") ? (Math.round(val) + unit) : String(Math.round(val * 100) / 100);
          updatePreview(false);
        };
        row.appendChild(rng); row.appendChild(badge);
        f.appendChild(row);
        parentEl.appendChild(f);
        return { rng: rng, badge: badge, fmt: fmt };
      };

      const addMiniStagePreview = function (mode) {
        const box = document.createElement("div");
        box.className = "ins-stage-preview";
        const bgEl = document.createElement("div");
        bgEl.className = "ins-stage-bg";
        const sprEl = document.createElement("img");
        sprEl.className = "ins-stage-spr";
        sprEl.alt = "";
        const badge = document.createElement("div");
        badge.className = "ins-stage-badge";
        box.appendChild(bgEl);
        if (mode === "show") box.appendChild(sprEl);
        box.appendChild(badge);
        body.appendChild(box);

        const cssUrl = function (raw) {
          const s = String(raw || "").trim().replace(/^["']|["']$/g, "");
          if (!s || /^#/.test(s)) return s;
          if (/^(data:|https?:)/.test(s)) return s;
          if (!ctx.projectId) return "";
          if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(s)) return "/__preview/" + encodeURIComponent(ctx.projectId) + "/" + s.replace(/^\/+/, "");
          const hit = (ctx.media || []).find(function (m) { return m.indexOf(s.replace(/\s+/g, "_")) !== -1; });
          return hit ? ("/__preview/" + encodeURIComponent(ctx.projectId) + "/" + hit) : "";
        };

        const calcTr = function (isSpr) {
          const ox = b.props.xoffset || "";
          const oy = b.props.yoffset || "";
          const parts = [];
          if (isSpr) {
            parts.push("translate(" + (ox ? ("calc(-50% + " + ox + ")") : "-50%") + ", " + (oy || "0px") + ")");
          } else if (ox || oy) {
            parts.push("translate(" + (ox || "0px") + ", " + (oy || "0px") + ")");
          }
          const z = b.props.zoom !== "" && b.props.zoom != null ? parseFloat(b.props.zoom) : 1;
          let sx = b.props.xzoom !== "" && b.props.xzoom != null ? parseFloat(b.props.xzoom) : z;
          let sy = b.props.yzoom !== "" && b.props.yzoom != null ? parseFloat(b.props.yzoom) : z;
          if (b.props.xflip) sx = -Math.abs(sx || 1);
          if (b.props.yflip) sy = -Math.abs(sy || 1);
          if (!isNaN(sx) && !isNaN(sy) && (sx !== 1 || sy !== 1)) parts.push("scale(" + sx + ", " + sy + ")");
          const rt = b.props.rotate !== "" && b.props.rotate != null ? parseFloat(b.props.rotate) : 0;
          if (!isNaN(rt) && rt !== 0) parts.push("rotate(" + rt + "deg)");
          return parts.join(" ");
        };

        _refreshMiniStage = function () {
          if (mode === "scene") {
            const u = cssUrl(b.props.image);
            if (!u || /^#/.test(u)) { bgEl.style.backgroundImage = "none"; bgEl.style.backgroundColor = u || "#191c22"; }
            else { bgEl.style.backgroundImage = 'url("' + u + '")'; bgEl.style.backgroundColor = "#000"; }
            const bw = b.props.xsize || "", bh = b.props.ysize || "";
            const fitCss = b.props.fit === "вписать" ? "contain" : (b.props.fit === "растянуть" ? "100% 100%" : (b.props.fit === "исходный" ? "auto" : "cover"));
            bgEl.style.backgroundSize = (bw || bh) ? ((bw || "auto") + " " + (bh || "auto")) : fitCss;
            bgEl.style.transform = calcTr(false) || "none";
            bgEl.style.opacity = b.props.alpha !== "" && b.props.alpha != null ? String(b.props.alpha) : "1";
            bgEl.style.filter = b.props.blur && parseFloat(b.props.blur) > 0 ? ("blur(" + b.props.blur + "px)") : "none";
            badge.textContent = "ФОН • " + (b.props.zoom ? ("×" + b.props.zoom) : (bw || bh ? ((bw || "авто") + "×" + (bh || "авто")) : fitCss));
          } else {
            const bgList = (ctx.media || []).filter(function (m) { return /bg/i.test(m) && m.startsWith("images/"); });
            if (bgList.length) bgEl.style.backgroundImage = 'url("/__preview/' + encodeURIComponent(ctx.projectId) + "/" + bgList[0] + '")';
            bgEl.style.opacity = "0.55";
            const su = cssUrl(b.props.image);
            sprEl.style.display = su && !/^#/.test(su) ? "block" : "none";
            if (su && !/^#/.test(su)) sprEl.src = su;
            const posL = ({ "слева": "22%", "далеко_слева": "10%", "справа": "78%", "далеко_справа": "90%", "за_экраном_слева": "-15%", "за_экраном_справа": "115%" })[b.props.pos] || "50%";
            sprEl.style.left = posL;
            sprEl.classList.toggle("custom-size", Boolean(b.props.xsize || b.props.ysize || b.props.zoom || b.props.xzoom || b.props.yzoom));
            sprEl.style.width = b.props.xsize ? (/%|px$/.test(b.props.xsize) ? b.props.xsize : (parseFloat(b.props.xsize) / 1280 * 100) + "%") : "";
            sprEl.style.height = b.props.ysize ? (/%|px$/.test(b.props.ysize) ? b.props.ysize : (parseFloat(b.props.ysize) / 720 * 100) + "%") : "";
            sprEl.style.objectFit = b.props.fit === "покрытие" ? "cover" : (b.props.fit === "растянуть" ? "fill" : (b.props.fit === "исходный" ? "none" : "contain"));
            sprEl.style.opacity = b.props.alpha !== "" && b.props.alpha != null ? String(b.props.alpha) : "1";
            sprEl.style.filter = b.props.blur && parseFloat(b.props.blur) > 0 ? ("blur(" + b.props.blur + "px)") : "none";
            sprEl.style.transform = calcTr(true);
            badge.textContent = "СПРАЙТ • " + (b.props.zoom ? ("×" + b.props.zoom) : (b.props.xsize || b.props.ysize ? ((b.props.xsize || "авто") + "×" + (b.props.ysize || "авто")) : "×1"));
          }
        };
        _refreshMiniStage();
      };

      const addVisualSizePanel = function (title, isBg, isOpen) {
        const det = document.createElement("details");
        det.className = "ins-section";
        if (isOpen) det.open = true;
        const sm = document.createElement("summary");
        sm.textContent = title || "Размер, масштаб и положение";
        det.appendChild(sm);

        // Quick size presets
        const presetRow = document.createElement("div");
        presetRow.className = "ins-chips";
        const presets = isBg
          ? [
              { label: "Покрытие", patch: { fit: "покрытие", zoom: "", xsize: "", ysize: "", xoffset: "", yoffset: "" } },
              { label: "Вписать", patch: { fit: "вписать", zoom: "", xsize: "", ysize: "" } },
              { label: "Растянуть", patch: { fit: "растянуть", zoom: "", xsize: "", ysize: "" } },
              { label: "×1.25", patch: { zoom: "1.25" } },
              { label: "×1.5", patch: { zoom: "1.5" } },
              { label: "Сброс", patch: { fit: "", zoom: "", xzoom: "", yzoom: "", xsize: "", ysize: "", xoffset: "", yoffset: "", alpha: "", rotate: "", blur: "", xflip: false, yflip: false } }
            ]
          : [
              { label: "Мелкий ×0.6", patch: { zoom: "0.6", xsize: "", ysize: "" } },
              { label: "Обычн. ×1", patch: { zoom: "", xsize: "", ysize: "" } },
              { label: "Крупн. ×1.35", patch: { zoom: "1.35", xsize: "", ysize: "" } },
              { label: "Портрет ×1.7", patch: { zoom: "1.7", xsize: "", ysize: "" } },
              { label: "100% шир.", patch: { xsize: "100%", ysize: "", zoom: "" } },
              { label: "Сброс", patch: { fit: "", zoom: "", xzoom: "", yzoom: "", xsize: "", ysize: "", xoffset: "", yoffset: "", alpha: "", rotate: "", blur: "", xflip: false, yflip: false } }
            ];
        presets.forEach(function (pr) {
          const cb = document.createElement("button");
          cb.type = "button"; cb.className = "ins-chip"; cb.textContent = pr.label;
          cb.onclick = function () { Object.assign(b.props, pr.patch); self.commit(); self.openInspector(b); };
          presetRow.appendChild(cb);
        });
        det.appendChild(presetRow);

        // Fit dropdown
        const fitF = document.createElement("div"); fitF.className = "ins-field";
        fitF.innerHTML = '<div class="ins-label"><span>Подгонка (fit)</span></div>';
        const fitSel = document.createElement("select"); fitSel.className = "ins-select";
        FIT_OPTIONS.forEach(function (o) {
          const op = document.createElement("option"); op.value = o[0]; op.textContent = o[1];
          if (String(b.props.fit || "") === o[0]) op.selected = true;
          fitSel.appendChild(op);
        });
        fitSel.onchange = function () { b.props.fit = fitSel.value; updatePreview(true); };
        fitF.appendChild(fitSel); det.appendChild(fitF);

        // Zoom slider
        addSlider(det, "Масштаб (zoom)", "zoom", 0.2, 3.0, 0.05, 1.0, "×");

        // Width / Height (px or %)
        const wh = document.createElement("div"); wh.className = "ins-row-2";
        const mkDim = function (lbl, k, ph) {
          const df = document.createElement("div"); df.className = "ins-field";
          df.innerHTML = '<div class="ins-label"><span>' + lbl + "</span></div>";
          const di = document.createElement("input"); di.type = "text"; di.className = "ins-input mono";
          di.value = b.props[k] || ""; di.placeholder = ph;
          di.oninput = function () { b.props[k] = di.value.trim(); updatePreview(false); };
          df.appendChild(di); wh.appendChild(df);
        };
        mkDim("Ширина (xsize)", "xsize", "50% или 400");
        mkDim("Высота (ysize)", "ysize", "90% или 600");
        det.appendChild(wh);

        // X/Y offset sliders
        addSlider(det, "Смещение X (xoffset)", "xoffset", -60, 60, 1, 0, "%");
        addSlider(det, "Смещение Y (yoffset)", "yoffset", -60, 60, 1, 0, "%");

        // X/Y separate scale
        const xy = document.createElement("div"); xy.className = "ins-row-2";
        const mkSc = function (lbl, k) {
          const df = document.createElement("div"); df.className = "ins-field";
          df.innerHTML = '<div class="ins-label"><span>' + lbl + "</span></div>";
          const di = document.createElement("input"); di.type = "text"; di.className = "ins-input mono";
          di.value = b.props[k] || ""; di.placeholder = "1.0";
          di.oninput = function () { b.props[k] = di.value.trim(); updatePreview(false); };
          df.appendChild(di); xy.appendChild(df);
        };
        mkSc("Масштаб X (xzoom)", "xzoom");
        mkSc("Масштаб Y (yzoom)", "yzoom");
        det.appendChild(xy);

        // Alpha, Rotate, Blur sliders
        addSlider(det, "Прозрачность (alpha)", "alpha", 0.0, 1.0, 0.05, 1.0, "");
        addSlider(det, "Поворот (rotate)", "rotate", -180, 180, 1, 0, "°");
        addSlider(det, "Размытие (blur)", "blur", 0, 24, 1, 0, "px");

        // Flip toggles
        const flRow = document.createElement("div"); flRow.className = "ins-row-2";
        const mkFl = function (lbl, k) {
          const lb = document.createElement("label"); lb.className = "ins-toggle";
          lb.innerHTML = "<span>" + lbl + '</span><input type="checkbox" ' + (b.props[k] ? "checked" : "") + " />";
          lb.querySelector("input").onchange = function (ev) { b.props[k] = ev.target.checked; updatePreview(true); };
          flRow.appendChild(lb);
        };
        mkFl("Отразить X", "xflip");
        mkFl("Отразить Y", "yflip");
        det.appendChild(flRow);

        body.appendChild(det);
      };

      // Helpers to build rich mobile fields
      const addText = function (label, key, opts) {
        opts = opts || {};
        const f = document.createElement("div");
        f.className = "ins-field";
        f.innerHTML = '<div class="ins-label"><span>' + escAttr(label) + "</span></div>";
        const inp = document.createElement(opts.area ? "textarea" : "input");
        if (!opts.area) inp.type = opts.type || "text";
        inp.className = (opts.area ? "ins-textarea" : "ins-input") + (opts.mono ? " mono" : "");
        inp.value = b.props[key] != null ? String(b.props[key]) : "";
        inp.placeholder = opts.ph || "";
        inp.addEventListener("input", function () { b.props[key] = inp.value; updatePreview(); });
        f.appendChild(inp);
        if (opts.chips && opts.chips.length) {
          const chRow = document.createElement("div");
          chRow.className = "ins-chips";
          opts.chips.forEach(function (c) {
            const cb = document.createElement("button");
            cb.type = "button";
            cb.className = "ins-chip " + (opts.chipCls || "");
            cb.textContent = c.label;
            cb.onclick = function () {
              if (opts.replace) inp.value = c.val;
              else {
                const st = inp.selectionStart || inp.value.length;
                inp.value = inp.value.slice(0, st) + c.val + inp.value.slice(st);
              }
              b.props[key] = inp.value;
              updatePreview();
            };
            chRow.appendChild(cb);
          });
          f.appendChild(chRow);
        }
        body.appendChild(f);
        return inp;
      };

      const addSelect = function (label, key, options) {
        const f = document.createElement("div");
        f.className = "ins-field";
        f.innerHTML = '<div class="ins-label"><span>' + escAttr(label) + "</span></div>";
        const sel = document.createElement("select");
        sel.className = "ins-select";
        options.forEach(function (pair) {
          const o = document.createElement("option");
          o.value = pair[0]; o.textContent = pair[1];
          if (String(b.props[key] || "") === pair[0]) o.selected = true;
          sel.appendChild(o);
        });
        sel.onchange = function () { b.props[key] = sel.value; updatePreview(); };
        f.appendChild(sel);
        body.appendChild(f);
        return sel;
      };

      const addToggle = function (label, key) {
        const lb = document.createElement("label");
        lb.className = "ins-toggle";
        lb.innerHTML = "<span>" + escAttr(label) + '</span><input type="checkbox" ' + (b.props[key] ? "checked" : "") + " />";
        lb.querySelector("input").onchange = function (ev) { b.props[key] = ev.target.checked; updatePreview(); };
        body.appendChild(lb);
      };

      const addColor = function (label, key) {
        const f = document.createElement("div");
        f.className = "ins-field";
        f.innerHTML = '<div class="ins-label"><span>' + escAttr(label) + "</span></div>";
        const row = document.createElement("div");
        row.className = "ins-color-row";
        const cp = document.createElement("input");
        cp.type = "color";
        const curHex = String(b.props[key] || "#0099cc").replace(/["']/g, "");
        cp.value = /^#[0-9a-fA-F]{6}$/.test(curHex) ? curHex : "#0099cc";
        const tx = document.createElement("input");
        tx.type = "text"; tx.className = "ins-input mono";
        tx.value = b.props[key] || "#0099cc";
        cp.oninput = function () { tx.value = b.props[key] && b.props[key].startsWith('"') ? ('"' + cp.value + '"') : cp.value; b.props[key] = tx.value; updatePreview(); };
        tx.oninput = function () { b.props[key] = tx.value; updatePreview(); };
        row.appendChild(cp); row.appendChild(tx);
        f.appendChild(row);
        body.appendChild(f);
      };

      const addAssetPicker = function (label, key, kind, allowQuoted) {
        const inp = addText(label, key, { mono: true, ph: kind + "/..." });
        const list = (ctx.media || []).filter(function (m) {
          if (kind === "images") return m.startsWith("images/");
          if (kind === "audio") return m.startsWith("audio/");
          if (kind === "fonts") return m.startsWith("fonts/");
          if (kind === "video") return m.startsWith("video/");
          return true;
        });
        if (!list.length) return;
        if (kind === "images") {
          const grid = document.createElement("div");
          grid.className = "ins-asset-grid";
          list.slice(0, 12).forEach(function (rel) {
            const card = document.createElement("button");
            card.type = "button";
            const valCmp = allowQuoted ? ('"' + rel + '"') : rel;
            card.className = "ins-asset-card" + (b.props[key] === valCmp || b.props[key] === rel ? " selected" : "");
            card.innerHTML = '<img src="/__preview/' + encodeURIComponent(ctx.projectId) + "/" + rel + '" alt="" /><span>' + escAttr(rel.split("/").pop()) + "</span>";
            card.onclick = function () {
              b.props[key] = valCmp;
              inp.value = valCmp;
              grid.querySelectorAll(".ins-asset-card").forEach(function (x) { x.classList.remove("selected"); });
              card.classList.add("selected");
              updatePreview();
            };
            grid.appendChild(card);
          });
          body.appendChild(grid);
        } else {
          const chips = document.createElement("div");
          chips.className = "ins-chips";
          list.forEach(function (rel) {
            const bt = document.createElement("button");
            bt.type = "button";
            bt.className = "ins-chip";
            bt.textContent = rel.split("/").pop();
            bt.onclick = function () {
              const v = allowQuoted ? ('"' + rel + '"') : rel;
              b.props[key] = v; inp.value = v; updatePreview();
            };
            chips.appendChild(bt);
          });
          body.appendChild(chips);
          if (kind === "audio" && b.props[key] && ctx.projectId) {
            const au = document.createElement("audio");
            au.controls = true; au.preload = "none"; au.style.width = "100%"; au.style.height = "34px";
            au.src = "/__preview/" + encodeURIComponent(ctx.projectId) + "/" + String(b.props[key]).replace(/^["']|["']$/g, "");
            body.appendChild(au);
          }
        }
      };

      const addExprChips = function (label, key) {
        const varChips = (ctx.variables || []).map(function (v) { return { label: v, val: v }; });
        const std = [
          { label: "==", val: " == " }, { label: "!=", val: " != " },
          { label: "<", val: " < " }, { label: ">", val: " > " },
          { label: "и", val: " и " }, { label: "или", val: " или " },
          { label: "не", val: "не " }, { label: "Истина", val: "Истина" },
          { label: "Ложь", val: "Ложь" }, { label: "постоянное.", val: "постоянное." }
        ];
        return addText(label, key, { mono: true, chips: varChips.concat(std) });
      };

      const addActionBuilder = function (label, key) {
        const inp = addText(label, key, { mono: true, ph: 'Перейти("старт")' });
        const box = document.createElement("div");
        box.className = "act-builder-box";
        const row = document.createElement("div");
        row.className = "ins-chips";
        SCREEN_ACTIONS.forEach(function (a) {
          const bt = document.createElement("button");
          bt.type = "button";
          bt.className = "ins-chip";
          bt.textContent = a[0];
          bt.title = a[2];
          bt.onclick = function () {
            const expr = a[0] + "(" + a[1] + ")";
            if (!inp.value.trim()) inp.value = expr;
            else if (inp.value.trim().startsWith("[")) inp.value = inp.value.trim().slice(0, -1) + ", " + expr + "]";
            else inp.value = "[" + inp.value.trim() + ", " + expr + "]";
            b.props[key] = inp.value;
            updatePreview();
          };
          row.appendChild(bt);
        });
        box.innerHTML = '<div class="ins-label"><span>Конструктор действий (нажми чтобы добавить)</span></div>';
        box.appendChild(row);
        body.appendChild(box);
      };

      const labelChips = (ctx.labels || []).map(function (l) { return { label: l, val: l }; });
      const screenChips = (ctx.screens || []).map(function (s) { return { label: s, val: s }; });
      const trChips = (ctx.transforms || []).map(function (t) { return { label: t, val: t }; });
      const charChips = [{ label: "Рассказчик", val: "" }].concat(
        Object.keys(ctx.characters || {}).map(function (ck) {
          return { label: ck + " (" + ((ctx.characters[ck] && ctx.characters[ck].name) || ck) + ")", val: ck };
        })
      );

      // Build type-specific mobile editor controls
      switch (b.type) {
        case "label": addText("Имя метки", "name", { mono: true, ph: "глава_1" }); break;
        case "jump": case "call":
          addToggle("Выражение (переменная вместо имени метки)", "isExpr");
          addText("Метка / выражение", "target", { mono: true, chips: labelChips, replace: true });
          break;
        case "return": addText("Возвращаемое значение (необязательно)", "expr", { mono: true }); break;
        case "comment": addText("Текст комментария", "text", { area: true }); break;
        case "init": addText("Приоритет (например -10 или пусто)", "prio", { mono: true }); addToggle("Содержит Python (init python:)", "isPy"); break;
        case "init_offset": addText("Сдвиг приоритета для следующих init:", "offset", { type: "number", mono: true }); break;
        case "raw": addText("Строка кода .rpy", "code", { area: true, mono: true }); break;

        case "say":
          addText("Кто говорит (пусто — рассказчик)", "who", { mono: true, chips: charChips, replace: true, chipCls: "char" });
          addText("Эмоция / атрибут (необязательно)", "expr", { mono: true, ph: "улыбка" });
          addText("Текст реплики", "text", {
            area: true,
            chips: [
              { label: "{ж}..{/ж}", val: "{ж}{/ж}" },
              { label: "{к}..{/к}", val: "{к}{/к}" },
              { label: "{цвет}", val: "{цвет=#0099cc}{/цвет}" },
              { label: "{пауза}", val: "{пауза}" },
              { label: "{пауза=0.5}", val: "{пауза=0.5}" },
              { label: "{абзац}", val: "{абзац}" }
            ].concat((ctx.variables || []).map(function (v) { return { label: "[" + v + "]", val: "[" + v + "]" }; })),
            chipCls: "tag"
          });
          break;
        case "centered": case "extend": case "notify": addText("Текст", "text", { area: true }); break;
        case "show_text":
          addText("Текст поверх сцены", "text", { area: true });
          addSelect("Позиция", "pos", POSITIONS);
          addSelect("Переход", "trans", TRANSITIONS);
          addSlider(body, "Масштаб", "zoom", 0.5, 2.5, 0.05, 1.0, "×");
          addSlider(body, "Прозрачность", "alpha", 0.0, 1.0, 0.05, 1.0, "");
          addSlider(body, "Поворот", "rotate", -90, 90, 1, 0, "°");
          break;
        case "hide_text":
          addSelect("Переход при скрытии", "trans", TRANSITIONS);
          break;
        case "input_stmt":
          addText("Переменная для ответа", "target", { mono: true });
          addText("Подсказка игроку", "prompt");
          addText("Значение по умолчанию", "defVal");
          break;
        case "window": addSelect("Режим окна диалога", "mode", [["показать", "показать"], ["скрыть", "скрыть"], ["авто", "авто"]]); break;
        case "nvl_cmd": addSelect("Действие NVL/ADV", "act", [["on", "Включить NVL"], ["off", "Вернуть ADV"], ["show", "Показать NVL"], ["hide", "Скрыть NVL"], ["clear", "Очистить NVL"]]); break;
        case "bubble_cmd": addToggle("Включить режим пузырей", "on"); break;

        case "scene":
          addMiniStagePreview("scene");
          addAssetPicker("Фон (образ из options.rpy, файл или #цвет)", "image", "images", false);
          (function () {
            const cols = document.createElement("div"); cols.className = "ins-chips";
            [["#000000", "Чёрный"], ["#191c22", "Тёмный"], ["#1d2633", "Синий"], ["#ffffff", "Белый"]].forEach(function (pair) {
              const c = document.createElement("button"); c.type = "button"; c.className = "ins-chip";
              c.innerHTML = '<span class="blk-swatch" style="background:' + pair[0] + ';margin-right:4px;"></span>' + pair[1];
              c.onclick = function () { b.props.image = pair[0]; self.commit(); self.openInspector(b); };
              cols.appendChild(c);
            });
            body.appendChild(cols);
          })();
          addSelect("Переход", "trans", TRANSITIONS);
          addText("Трансформация (ATL, необяз.)", "transforms", { mono: true, chips: trChips });
          addVisualSizePanel("Размер, масштаб, позиция и размытие фона", true, true);
          break;
        case "show":
          addMiniStagePreview("show");
          addAssetPicker("Спрайт (образ или файл)", "image", "images", false);
          addSelect("Позиция", "pos", POSITIONS);
          addVisualSizePanel("Размер, масштаб, X/Y, отражение и размытие спрайта", false, true);
          addSelect("Переход", "trans", TRANSITIONS);
          addText("Трансформация (ATL)", "transforms", { mono: true, chips: trChips });
          addText("Псевдоним (как ...)", "asTag", { mono: true });
          addText("Порядок слоя (zorder)", "zorder", { type: "number", mono: true });
          addText("Позади (behind)", "behind", { mono: true });
          break;
        case "hide":
          addText("Имя спрайта", "image", { mono: true });
          addSelect("Анимация ухода", "trans", TRANSITIONS);
          break;
        case "with": addSelect("Переход / эффект", "trans", TRANSITIONS); break;
        case "camera":
          addToggle("Сбросить камеру", "reset");
          addText("Трансформация камеры (ATL)", "transforms", { mono: true, chips: trChips });
          addSlider(body, "Масштаб камеры", "zoom", 0.5, 3.0, 0.05, 1.0, "×");
          addSlider(body, "Сдвиг X", "xoffset", -40, 40, 1, 0, "%");
          addSlider(body, "Сдвиг Y", "yoffset", -40, 40, 1, 0, "%");
          addSlider(body, "Поворот", "rotate", -45, 45, 1, 0, "°");
          addSlider(body, "Размытие", "blur", 0, 20, 1, 0, "px");
          break;
        case "weather_cmd": addSelect("Эффект погоды / частиц", "kind", WEATHERS); break;
        case "blur_cmd": addText("Сила размытия (px, 0 = выкл)", "amount", { type: "number", mono: true }); break;
        case "video":
          addAssetPicker("Видеофайл (.mp4 / .webm)", "src", "video", false);
          addToggle("Можно пропустить", "skippable");
          break;

        case "menu": addText("Переменная запоминания (set, необяз.)", "setVar", { mono: true }); break;
        case "choice":
          addText("Текст варианта", "text", { area: true });
          addExprChips("Показывать только если (необяз.)", "cond");
          break;
        case "menu_set": addText("Имя списка выбранных", "varName", { mono: true }); break;
        case "if": case "elif": case "while": case "scr_if": case "scr_elif":
          addExprChips("Условие", "cond");
          break;
        case "pause": addText("Длительность в секундах (пусто = клик)", "dur", { mono: true }); break;

        case "default":
          addText("Имя переменной", "name", { mono: true });
          addExprChips("Начальное значение", "value");
          break;
        case "default_pers":
          addText("Имя постоянного флага (persistent.*)", "key", { mono: true });
          addExprChips("Начальное значение", "value");
          break;
        case "assign":
          addText("Переменная", "target", { mono: true, chips: (ctx.variables || []).map(function (v) { return { label: v, val: v }; }), replace: true });
          addSelect("Оператор", "op", [["=", "="], ["+=", "+="], ["-=", "-="], ["*=", "*="], ["/=", "/="]]);
          addExprChips("Выражение", "expr");
          break;
        case "persistent_set":
          addText("Флаг постоянное.*", "key", { mono: true });
          addSelect("Оператор", "op", [["=", "="], ["+=", "+="], ["-=", "-="]]);
          addExprChips("Выражение", "expr");
          break;
        case "define":
          addText("Имя константы", "name", { mono: true });
          addExprChips("Значение", "value");
          break;
        case "eval": addExprChips("Выражение ($ ...)", "code"); break;

        case "audio":
          addSelect("Действие", "action", [["play", "Играть"], ["queue", "Поставить в очередь"]]);
          addSelect("Канал", "channel", CHANNELS);
          addAssetPicker("Аудиофайл", "src", "audio", false);
          addText("Нарастание (сек)", "fade", { mono: true });
          addText("Громкость (0.0–1.0)", "volume", { mono: true });
          addSelect("Повтор", "loopMode", [["default", "по умолчанию канала"], ["loop", "повторять"], ["noloop", "один раз"]]);
          break;
        case "stop_audio":
          addSelect("Канал", "channel", CHANNELS);
          addText("Затухание (сек)", "fade", { mono: true });
          break;

        case "char_def":
          addText("Короткий ключ (например а)", "key", { mono: true });
          addText("Имя персонажа", "name");
          addColor("Цвет имени", "color");
          addAssetPicker("Спрайт по умолчанию", "image", "images", false);
          addAssetPicker("Боковой портрет (side image)", "sideImage", "images", false);
          addAssetPicker("Звук печати букв (blip)", "blip", "audio", false);
          addToggle("Режим NVL", "nvl");
          addToggle("Режим пузыря (bubble)", "bubble");
          break;
        case "image_def":
          addText("Имя образа (например фон комната)", "key", { mono: true });
          addAssetPicker("Файл изображения", "src", "images", false);
          addSelect("Подгонка по умолчанию", "fit", FIT_OPTIONS);
          addSlider(body, "Масштаб по умолчанию", "zoom", 0.2, 3.0, 0.05, 1.0, "×");
          addText("Ширина по умолчанию (xsize)", "xsize", { mono: true, ph: "50% или 400" });
          addText("Высота по умолчанию (ysize)", "ysize", { mono: true, ph: "90% или 600" });
          addToggle("Отразить X по умолчанию", "xflip");
          addToggle("Отразить Y по умолчанию", "yflip");
          break;
        case "layeredimage": addText("Имя составного спрайта", "name", { mono: true }); break;
        case "layer_always": addAssetPicker("Базовый слой", "src", "images", false); break;
        case "layer_attr": addText("Имя атрибута (эмоции)", "attr", { mono: true }); addAssetPicker("Файл слоя", "src", "images", false); break;
        case "reg_cg_cmd": addAssetPicker("Файл CG", "src", "images", false); addText("Название", "title"); addText("Подсказка до открытия", "hint"); break;
        case "cg_cmd": addAssetPicker("Файл CG", "src", "images", false); addText("Название", "title"); break;
        case "reg_ach_cmd": case "achievement_cmd":
          addText("ID достижения", "id", { mono: true }); addText("Заголовок", "title"); addText("Описание", "desc");
          break;

        case "screen_def": addText("Имя экрана", "name", { mono: true }); addText("Параметры (через запятую)", "params", { mono: true }); break;
        case "show_screen": case "call_screen":
          addText("Имя экрана", "name", { mono: true, chips: screenChips, replace: true });
          addText("Аргументы (если есть)", "args", { mono: true });
          break;
        case "hide_screen": addText("Имя экрана", "name", { mono: true, chips: screenChips, replace: true }); break;
        case "scr_modal": addToggle("Модальный экран (блокировать клики)", "value"); break;
        case "scr_default": addText("Имя локальной переменной экрана", "name", { mono: true }); addExprChips("Начальное значение", "value"); break;
        case "scr_use": addText("Какой экран встроить", "name", { mono: true, chips: screenChips, replace: true }); addText("Аргументы (если есть)", "args", { mono: true }); break;
        case "scr_vbox": case "scr_hbox": case "scr_frame": case "scr_viewport":
          addText("Свойства в одну строку (необяз.)", "inlineProps", { mono: true });
          break;
        case "scr_text": addText("Текст", "text", { area: true }); addText("Доп. свойства (цвет, размер...)", "props", { mono: true }); break;
        case "scr_textbutton": addText("Текст кнопки", "text"); addActionBuilder("Действие (action)", "action"); addText("Доп. свойства", "extraProps", { mono: true }); break;
        case "scr_imagebutton": addAssetPicker("Обычная картинка (idle)", "idle", "images", false); addAssetPicker("При наведении (hover)", "hover", "images", false); addActionBuilder("Действие (action)", "action"); break;
        case "scr_add": addAssetPicker("Картинка", "src", "images", false); addText("Доп. свойства", "props", { mono: true }); break;
        case "scr_bar": addExprChips("Значение (value)", "value"); addText("Максимум (range)", "max", { mono: true }); break;
        case "scr_input": addText("Переменная для ввода", "varName", { mono: true }); break;
        case "scr_timer": addText("Задержка (сек)", "delay", { mono: true }); addActionBuilder("Действие", "action"); addToggle("Повторять", "repeat"); break;
        case "scr_key": addText("Клавиша (например k, Escape, Enter)", "key", { mono: true }); addActionBuilder("Действие", "action"); break;
        case "scr_null": addText("Ширина (px)", "width", { type: "number" }); addText("Высота (px)", "height", { type: "number" }); break;
        case "scr_prop":
          addSelect("Свойство", "key", SCREEN_PROPS.map(function (k) { return [k, k]; }));
          addText("Значение", "value", { mono: true });
          break;
        case "scr_for": addText("Переменная", "varName", { mono: true }); addExprChips("Список / диапазон", "iterable"); break;

        case "transform_def": addText("Имя трансформации", "name", { mono: true }); break;
        case "atl_anim":
          addSelect("Тип сглаживания", "easing", [["плавно", "плавно (linear)"], ["мягко", "мягко (ease)"]]);
          addText("Длительность (сек)", "dur", { mono: true });
          addText("Свойства (например: прозрачность 1.0 масштаб 1.1)", "props", { mono: true });
          break;
        case "atl_set": addSelect("Свойство", "prop", ATL_PROPS); addText("Значение", "value", { mono: true }); break;
        case "atl_pause": addText("Задержка (сек)", "dur", { mono: true }); break;

        case "config_set": {
          const sel = addSelect("Параметр настройки / GUI", "key", CONFIG_KEYS.map(function (c) { return [c[0], c[1]]; }));
          const meta = CONFIG_KEYS.find(function (c) { return c[0] === b.props.key; });
          const kt = meta ? meta[2] : "text";
          if (kt === "color") addColor("Цвет (в кавычках)", "value");
          else if (kt === "image") addAssetPicker("Изображение", "value", "images", true);
          else if (kt === "font") addAssetPicker("Файл шрифта", "value", "fonts", true);
          else if (kt === "audio") addAssetPicker("Звуковой файл", "value", "audio", true);
          else addText("Значение (текст в \"...\" или число)", "value", { mono: true });
          sel.addEventListener("change", function () { self.openInspector(b); });
          break;
        }
        case "translate":
          addText("Код языка (en, jp, de...)", "lang", { mono: true });
          addText("Оригинал", "src", { area: true });
          addText("Перевод", "dst", { area: true });
          break;
        case "style_raw": addText("Заголовок style", "header", { mono: true }); break;

        case "py_decorator": addText("Декоратор без @ (staticmethod, property...)", "text", { mono: true }); break;
        case "py_def": addText("Имя функции", "name", { mono: true }); addText("Аргументы", "params", { mono: true }); break;
        case "py_class": addText("Имя класса", "name", { mono: true }); addText("Наследует (необяз.)", "bases", { mono: true }); break;
        case "py_for": addText("Переменная цикла", "target", { mono: true }); addExprChips("Коллекция / диапазон()", "iterable"); break;
        case "py_except": addText("Тип исключения (необяз.)", "exc", { mono: true }); break;
        case "py_with": addText("Выражение with", "expr", { mono: true }); break;
        case "py_import":
          addText("Из модуля (пусто = import ...)", "fromMod", { mono: true });
          addText("Что импортировать", "target", { mono: true });
          addText("Псевдоним (as / как, необяз.)", "alias", { mono: true });
          break;
        case "py_print": addExprChips("Аргументы print / печать", "args"); break;
        case "py_renpy_call": {
          const fnSel = addSelect("Функция ренпай.*", "fn", RENPY_API_FUNCS.map(function (f) { return [f[0], "ренпай." + f[0] + "()"]; }));
          const aInp = addExprChips("Аргументы", "args");
          fnSel.addEventListener("change", function () {
            const hit = RENPY_API_FUNCS.find(function (f) { return f[0] === fnSel.value; });
            if (hit) { b.props.args = hit[1]; aInp.value = hit[1]; updatePreview(); }
          });
          break;
        }
        case "py_raise": addText("Исключение", "expr", { mono: true }); break;
        case "py_assert": addExprChips("Условие assert", "expr"); break;
        case "py_global": addText("Имена переменных", "names", { mono: true }); break;
        case "py_del": addText("Цель del", "target", { mono: true }); break;
        case "py_yield": addExprChips("Значение yield", "expr"); break;
        case "py_code": addText("Строка кода Python", "code", { area: true, mono: true }); break;
        case "pass": case "else": case "scr_else": case "atl_parallel": case "atl_repeat":
        case "python_block": case "py_try": case "py_finally": case "py_break": case "py_continue": {
          const note = document.createElement("div"); note.className = "ins-info-note";
          note.textContent = "У этого блока нет отдельных параметров — используйте кнопки перемещения выше или кнопку «+ Внутрь» ниже.";
          body.appendChild(note); break;
        }
      }

      const prevLbl = document.createElement("div");
      prevLbl.className = "ins-label";
      prevLbl.textContent = "Итоговый код:";
      body.appendChild(prevLbl);
      const _l0 = findLoc(this.blocks, b.id);
      const _inPy0 = this.isPy || Boolean(_l0 && _l0.parent && (getContextForParent(_l0.parent, this.isPy, this.blocks) === "py"));
      preview.textContent = serializeBlock(b, 0, this.lang, _inPy0).trim();
      body.appendChild(preview);

      const foot = document.createElement("div");
      foot.style.cssText = "display:flex;gap:8px;width:100%;";
      const afterBtn = document.createElement("button");
      afterBtn.type = "button";
      afterBtn.className = "btn-flat btn-sm";
      afterBtn.textContent = "+ После";
      afterBtn.onclick = function () {
        const loc = findLoc(self.blocks, b.id);
        if (loc) self.openPalette(loc.parent, loc.index + 1, getContextForParent(loc.parent, self.isPy, self.blocks));
      };
      foot.appendChild(afterBtn);
      if (Array.isArray(b.children)) {
        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "btn-flat btn-sm";
        addBtn.style.flex = "1";
        addBtn.textContent = "+ Внутрь";
        addBtn.onclick = function () { self.openPalette(b, b.children.length, getContextForParent(b, self.isPy, self.blocks)); };
        foot.appendChild(addBtn);
      }
      if (b.type === "show" || b.type === "scene") {
        const stgBtn = document.createElement("button");
        stgBtn.type = "button";
        stgBtn.className = "btn-flat btn-sm";
        stgBtn.textContent = "Сцена 2D";
        stgBtn.onclick = function () { self.closeSheet(); if (self.hooks.openStaging) self.hooks.openStaging({ block: b, onApply: function (patch) { Object.assign(b.props, patch); self.commit(); self.openInspector(b); } }); };
        foot.appendChild(stgBtn);
      }
      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "btn-blue btn-sm";
      doneBtn.style.flex = "1";
      doneBtn.textContent = "Готово";
      doneBtn.onclick = function () { self.closeSheet(); };
      foot.appendChild(doneBtn);

      this.openSheet('<span class="blk-pill blk-cat-' + def.cat + '" style="--bc:var(--bc);">' + escAttr(def.pill) + "</span> " + escAttr(def.name), body, foot);
    }
  };

  // Expose parser/serializer too for debugging & automated testing
  global.RenPocketBlocks = {
    UI: BlocksUI,
    parse: parseCodeToBlocks,
    serialize: serializeBlocksToCode,
    schemas: SCHEMAS,
    categories: CATEGORIES
  };
})(window);
