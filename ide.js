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
    lintInfo: { labels: [], characters: {}, images: [], layers: [], transforms: [], screens: [], variables: [], persistentVars: [] },
    toastTimer: null,
    activeTab: "projects",
    editorMode: "blocks",
    wrapOn: true,
    autoPair: true,
    edFontSize: 13,
    _prevEditorVal: "",
    _prevEditorSel: 0,
    langHintMode: "ru", // "ru" or "both"
    theme: "light",
    hlRaf: null,
    // Autocomplete state
    acOpen: false,
    acItems: [],
    acIndex: 0,
    acReplaceStart: 0,
    acReplaceEnd: 0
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
    }, 2400);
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

  // -------------------- Theme --------------------
  function applyTheme(mode) {
    state.theme = mode === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    try { localStorage.setItem("rnpk_ui_theme", state.theme); } catch (_) {}
    if (el.btnTheme) el.btnTheme.textContent = state.theme === "dark" ? "Светлая" : "Тёмная";
    if (Native && typeof Native.setThemeMode === "function") {
      try { Native.setThemeMode(state.theme === "dark"); } catch (_) {}
    }
  }

  // -------------------- Bilingual Ren'Py Syntax Dictionaries --------------------
  const RU_KEYWORDS = [
    ["метка", "метка имя:\n    ", -6, "Сюжетная метка (label)"],
    ["определить", "определить ", 0, "Объявление персонажа или настройки (define)"],
    ["Персонаж", 'Персонаж("Имя", цвет="#7cc4e8")', 0, "Создать персонажа для диалогов (Character)"],
    ["по_умолчанию", "по_умолчанию флаг = Ложь", 0, "Переменная со значением по умолчанию (default)"],
    ["картинка", 'картинка фон имя = "images/file.png"', 0, "Объявить фон или спрайт (image)"],
    ["слой_картинка", 'слой_картинка имя:\n    всегда "images/base.png"\n    атрибут эмоция "images/expr.png"', 0, "Составной спрайт из слоёв (layeredimage)"],
    ["сцена", "сцена фон  с затемнение", -13, "Сменить фон и очистить спрайты (scene)"],
    ["показать", "показать  в центр", -8, "Показать спрайт или экран (show)"],
    ["показать текст", 'показать текст "" с растворение', -16, "Показать текст поверх сцены (show text)"],
    ["показать экран", "показать экран ", 0, "Показать оверлей-экран (show screen)"],
    ["скрыть", "скрыть ", 0, "Убрать спрайт (hide)"],
    ["скрыть экран", "скрыть экран ", 0, "Закрыть оверлей-экран (hide screen)"],
    ["камера", "камера в ", 0, "Трансформация камеры (camera)"],
    ["с", "с затемнение", 0, "Добавить переход (with)"],
    ["в", "в центр", 0, "Задать позицию или трансформацию (at)"],
    ["как", "как ", 0, "Псевдоним спрайта (as)"],
    ["порядок", "порядок 2", 0, "Слой отображения z-order"],
    ["за", "за ", 0, "Поместить позади спрайта (behind)"],
    ["меню", 'меню:\n    "Вариант 1":\n        \n    "Вариант 2":\n        ', 0, "Ветвление выбора (menu)"],
    ["установить", "установить ", 0, "Скрывать уже выбранные варианты в меню (set)"],
    ["если", "если условие:\n    ", 0, "Условие ветвления (if)"],
    ["иначеесли", "иначеесли условие:\n    ", 0, "Доп. условие (elif)"],
    ["иначе", "иначе:\n    ", 0, "Ветка по умолчанию (else)"],
    ["пока", "пока условие:\n    ", 0, "Цикл в сценарии (while)"],
    ["для", "для х в диапазон(5):\n    ", 0, "Цикл for (в питон:)"],
    ["перейти", "перейти ", 0, "Перейти к метке (jump)"],
    ["перейти выражение", 'перейти выражение ""', -1, "Перейти к метке по строке (jump expression)"],
    ["вызвать", "вызвать ", 0, "Вызвать метку с возвратом (call)"],
    ["вызвать экран", "вызвать экран ", 0, "Показать экран и ждать действия (call screen)"],
    ["вернуть", "вернуть", 0, "Завершить вызов или сцену (return)"],
    ["пропустить", "пропустить", 0, "Пустая команда (pass)"],
    ["играть музыка", 'играть музыка "audio/theme.mp3" нарастание 1.0', 0, "Включить фоновую музыку (play music)"],
    ["играть звук", 'играть звук "audio/sfx.ogg"', 0, "Включить звуковой эффект (play sound)"],
    ["играть голос", 'играть голос "audio/voice.ogg"', 0, "Озвучка реплики (play voice)"],
    ["играть эмбиент", 'играть эмбиент "audio/rain.ogg" нарастание 1.0', 0, "Фоновый шум/эмбиент параллельно музыке"],
    ["остановить эмбиент", "остановить эмбиент затухание 1.0", 0, "Остановить эмбиент"],
    ["видео", 'видео "video/intro.mp4"', 0, "Проиграть видеоролик (movie_cutscene)"],
    ["погода", "погода дождь", 0, "Частицы: дождь, снег, пыль, сакура, нет"],
    ["размытие", "размытие 6", 0, "Размытие фона blur(px)"],
    ["режим пузырь", "режим пузырь", 0, "Включить реплики в пузырях"],
    ["галерея_арт", 'галерея_арт "images/cg.png" "Название" "Подсказка"', 0, "Зарегистрировать арт в галерее (виден замок)"],
    ["ачивка_описание", 'ачивка_описание "id" "Заголовок" "Как открыть"', 0, "Зарегистрировать достижение (видно закрытым)"],
    ["перевод", 'перевод en "Привет" = "Hello"', 0, "Перевод строки интерфейса/диалога"],
    ["прокрутка", "прокрутка:\n    макс_высота 300\n    ", 0, "Прокручиваемый контейнер (viewport)"],
    ["ввод", 'ввод имя "Введите имя:" по_умолчанию "Гость"', 0, "Модальный ввод строки игроком"],
    ["режим нвл", "режим нвл", 0, "Включить полноэкранный режим NVL"],
    ["режим адв", "режим адв", 0, "Вернуть диалоговое окно ADV"],
    ["нвл очистить", "нвл очистить", 0, "Очистить историю NVL-страницы"],
    ["достижение", 'достижение "id" "Заголовок" "Описание"', 0, "Разблокировать достижение"],
    ["открыть_cg", 'открыть_cg "images/cg.png" "Название"', 0, "Открыть иллюстрацию в галерее CG"],
    ["параллельно", "параллельно:\n    ", 0, "Параллельные шаги анимации ATL"],
    ["играть аудио", 'играть аудио "audio/clip.mp3"', 0, "Свободный канал аудио (play audio)"],
    ["очередь музыка", 'очередь музыка "audio/next.mp3"', 0, "Поставить следующий трек в очередь (queue music)"],
    ["остановить музыка", "остановить музыка затухание 1.0", 0, "Остановить музыку (stop music)"],
    ["остановить звук", "остановить звук", 0, "Остановить звук (stop sound)"],
    ["остановить голос", "остановить голос", 0, "Остановить голос (stop voice)"],
    ["пауза", "пауза 1.0", 0, "Ждать указанное число секунд (pause)"],
    ["по_центру", 'по_центру ""', -1, "Текст по центру экрана (centered)"],
    ["продолжить", 'продолжить ""', -1, "Дописать к текущей реплике (extend)"],
    ["уведомить", 'уведомить ""', -1, "Показать уведомление (notify)"],
    ["окно показать", "окно показать", 0, "Принудительно показать окно диалога (window show)"],
    ["окно скрыть", "окно скрыть", 0, "Скрыть окно диалога (window hide)"],
    ["окно авто", "окно авто", 0, "Автоматическое окно диалога (window auto)"],
    ["трансформация", "трансформация имя:\n    прозрачность 0.0\n    плавно 0.5 прозрачность 1.0", 0, "Анимация ATL (transform)"],
    ["экран", 'экран имя():\n    рамка:\n        выравнивание_x 0.5\n        текст "Текст"\n        кнопка_текст "Закрыть" действие СкрытьЭкран("имя")', 0, "Пользовательский экран UI (screen)"],
    ["вертикаль", "вертикаль:\n    отступ 8\n    ", 0, "Вертикальный контейнер (vbox)"],
    ["горизонталь", "горизонталь:\n    отступ 8\n    ", 0, "Горизонтальный контейнер (hbox)"],
    ["рамка", "рамка:\n    ", 0, "Рамка с фоном (frame)"],
    ["текст", 'текст ""', -1, "Надпись на экране (text)"],
    ["кнопка_текст", 'кнопка_текст "Текст" действие Перейти("старт")', 0, "Кнопка на экране (textbutton)"],
    ["кнопка_картинка", 'кнопка_картинка обычная "images/btn.png" действие Вернуть()', 0, "Кнопка-картинка (imagebutton)"],
    ["шкала", "шкала значение очки максимум 100", 0, "Полоса прогресса (bar)"],
    ["таймер", 'таймер 2.0 действие СкрытьЭкран("имя")', 0, "Таймер экрана (timer)"],
    ["инит", "инит:\n    ", 0, "Блок инициализации (init)"],
    ["питон", "питон:\n    ", 0, "Многострочный блок логики (python:)"],
    ["функция", "функция имя(а):\n    вернуть а", 0, "Функция CPython (def)"],
    ["класс", "класс Имя:\n    функция __init__(self):\n        пропустить", 0, "Класс CPython (class)"],
    ["импорт", "импорт math", 0, "Импорт модуля CPython (import)"],
    ["из", "из math импорт sqrt", 0, "Импорт из модуля (from ... import)"],
    ["попытка", "попытка:\n    \nкроме Exception:\n    пропустить", 0, "Обработка ошибок (try)"],
    ["кроме", "кроме Exception:\n    ", 0, "Перехват исключения (except)"],
    ["наконец", "наконец:\n    ", 0, "Финальный блок (finally)"],
    ["поднять", 'поднять ValueError("")', -2, "Вызвать исключение (raise)"],
    ["проверить", "проверить условие", 0, "Утверждение (assert)"],
    ["генератор", "генератор ", 0, "Генератор (yield)"],
    ["лямбда", "лямбда x: x", 0, "Лямбда-функция (lambda)"],
    ["глобальный", "глобальный ", 0, "Глобальная переменная (global)"],
    ["удалить", "удалить ", 0, "Удалить элемент (del)"],
    ["постоянное", "постоянное.", 0, "Общие сохранения между прохождениями (persistent)"],
    ["ренпай", "ренпай.", 0, "Системные функции движка (renpy.*)"],
    ["настройки", "настройки.", 0, "Параметры игры (config.*)"],
    ["интерфейс", "интерфейс.", 0, "Цвета и фоны интерфейса (gui.*)"],
    ["Истина", "Истина", 0, "Логическое «да» (True)"],
    ["Ложь", "Ложь", 0, "Логическое «нет» (False)"],
    ["Пусто", "Пусто", 0, "Отсутствие значения (None)"],
    ["плавно", "плавно 0.5 прозрачность 1.0", 0, "Линейный шаг ATL (linear)"],
    ["мягко", "мягко 0.5 масштаб 1.1", 0, "Плавный шаг ATL (ease)"],
    ["задержка", "задержка 0.5", 0, "Пауза внутри ATL (pause)"],
    ["повтор", "повтор", 0, "Бесконечный повтор ATL (repeat)"],
    ["прервать", "прервать", 0, "Выйти из цикла (break)"],
    ["пропустить_шаг", "пропустить_шаг", 0, "Следующая итерация цикла (continue)"],
    ["длина", "длина()", -1, "Длина списка/строки (len)"],
    ["целое", "целое()", -1, "Преобразовать в число (int)"],
    ["строка", "строка()", -1, "Преобразовать в строку (str)"],
    ["случайное", "случайное(1, 6)", 0, "Случайное целое (randint)"],
    ["диапазон", "диапазон(5)", 0, "Последовательность чисел (range)"],
    ["Перейти", 'Перейти("")', -2, "Действие кнопки: переход (Jump)"],
    ["Вызвать", 'Вызвать("")', -2, "Действие кнопки: вызов (Call)"],
    ["Установить", 'Установить("флаг", Истина)', 0, "Действие кнопки: задать переменную (SetVariable)"],
    ["Прибавить", 'Прибавить("очки", 1)', 0, "Действие кнопки: увеличить число"],
    ["Переключить", 'Переключить("флаг")', 0, "Действие кнопки: инвертировать флаг (ToggleVariable)"],
    ["ПоказатьЭкран", 'ПоказатьЭкран("")', -2, "Действие кнопки: открыть экран (Show)"],
    ["СкрытьЭкран", 'СкрытьЭкран("")', -2, "Действие кнопки: закрыть экран (Hide)"],
    ["Вернуть", "Вернуть()", -1, "Действие кнопки: закрыть call screen (Return)"]
  ];

  const EN_KEYWORDS = [
    ["label", "label scene_name:\n    ", -6, "Сюжетная метка"],
    ["define", "define ", 0, "Объявление персонажа/конфига"],
    ["Character", 'Character("Name", color="#7cc4e8")', 0, "Создать персонажа"],
    ["default", "default flag = False", 0, "Переменная по умолчанию"],
    ["image", 'image bg name = "images/file.png"', 0, "Объявить изображение"],
    ["layeredimage", 'layeredimage char:\n    always "images/base.png"', 0, "Составной спрайт"],
    ["scene", "scene bg  with fade", -10, "Сменить фон"],
    ["show", "show  at center", -10, "Показать спрайт"],
    ["hide", "hide ", 0, "Скрыть спрайт"],
    ["menu", 'menu:\n    "Option 1":\n        \n    "Option 2":\n        ', 0, "Меню выбора"],
    ["if", "if cond:\n    ", 0, "Условие"],
    ["elif", "elif cond:\n    ", 0, "Доп. условие"],
    ["else", "else:\n    ", 0, "Иначе"],
    ["while", "while cond:\n    ", 0, "Цикл"],
    ["for", "for x in range(5):\n    ", 0, "Цикл for"],
    ["jump", "jump ", 0, "Перейти к метке"],
    ["call", "call ", 0, "Вызвать метку"],
    ["return", "return", 0, "Вернуться"],
    ["pass", "pass", 0, "Пустая строка"],
    ["play music", 'play music "audio/theme.mp3" fadein 1.0', 0, "Музыка"],
    ["play sound", 'play sound "audio/sfx.ogg"', 0, "Звук"],
    ["queue music", 'queue music "audio/next.mp3"', 0, "Следующий трек"],
    ["stop music", "stop music fadeout 1.0", 0, "Остановить музыку"],
    ["pause", "pause 1.0", 0, "Пауза"],
    ["centered", 'centered ""', -1, "По центру"],
    ["extend", 'extend ""', -1, "Дописать к реплике"],
    ["window show", "window show", 0, "Показать окно"],
    ["window hide", "window hide", 0, "Скрыть окно"],
    ["transform", "transform fx:\n    alpha 0.0\n    linear 0.5 alpha 1.0", 0, "Анимация ATL"],
    ["screen", 'screen hud():\n    frame:\n        text "Text"', 0, "Пользовательский экран"],
    ["python", "python:\n    ", 0, "Блок Python"],
    ["init", "init:\n    ", 0, "Блок инициализации"],
    ["persistent", "persistent.", 0, "Общие сохранения"],
    ["renpy", "renpy.", 0, "API движка"],
    ["True", "True", 0, "Истина"],
    ["False", "False", 0, "Ложь"],
    ["None", "None", 0, "Пусто"]
  ];

  const TRANSITIONS = [
    ["затемнение", "затемнение", "Плавное появление/смена (fade)"],
    ["растворение", "растворение", "Растворение (dissolve)"],
    ["вспышка", "вспышка", "Белая вспышка (flash)"],
    ["удар_вверх", "удар_вверх", "Вертикальная тряска (vpunch)"],
    ["удар_вбок", "удар_вбок", "Горизонтальная тряска (hpunch)"],
    ["тряска", "тряска", "Тряска экрана"],
    ["мгновенно", "мгновенно", "Без перехода (None)"],
    ["fade", "fade", "Затемнение"],
    ["dissolve", "dissolve", "Растворение"],
    ["flash", "flash", "Вспышка"],
    ["vpunch", "vpunch", "Удар вверх"],
    ["hpunch", "hpunch", "Удар вбок"]
  ];

  const POSITIONS = [
    ["слева", "слева", "Позиция слева (22%)"],
    ["центр", "центр", "По центру (50%)"],
    ["по_центру", "по_центру", "По центру (50%)"],
    ["справа", "справа", "Позиция справа (78%)"],
    ["далеко_слева", "далеко_слева", "У левого края (10%)"],
    ["далеко_справа", "далеко_справа", "У правого края (90%)"],
    ["за_экраном_слева", "за_экраном_слева", "За левой границей"],
    ["за_экраном_справа", "за_экраном_справа", "За правой границей"],
    ["left", "left", "Слева"],
    ["center", "center", "По центру"],
    ["right", "right", "Справа"]
  ];

  const CHANNELS = [
    ["музыка", "музыка ", "Фоновая музыка (с повтором)"],
    ["звук", "звук ", "Звуковой эффект SFX"],
    ["голос", "голос ", "Озвучка персонажа"],
    ["эмбиент", "эмбиент ", "Фоновый шум параллельно музыке"],
    ["аудио", "аудио ", "Свободный аудиоканал"],
    ["ambient", "ambient ", "Фоновый шум"],
    ["music", "music ", "Фоновая музыка"],
    ["sound", "sound ", "Звук"],
    ["voice", "voice ", "Голос"]
  ];

  const RENPY_API_ITEMS = [
    ["уведомить", 'уведомить("")', -2, "Показать уведомление"],
    ["ввод", 'ввод("Введите имя:", "")', -2, "Запросить строку у игрока"],
    ["есть_метка", 'есть_метка("")', -2, "Есть ли такая метка?"],
    ["видел_метку", 'видел_метку("")', -2, "Был ли игрок на этой метке?"],
    ["случайное_число", "случайное_число(1, 10)", 0, "Случайное целое от a до b"],
    ["случайный_выбор", "случайный_выбор([])", -2, "Случайный элемент списка"],
    ["перейти", 'перейти("")', -2, "Переход на метку"],
    ["вызвать", 'вызвать("")', -2, "Вызов метки"],
    ["показать_экран", 'показать_экран("")', -2, "Показать экран"],
    ["скрыть_экран", 'скрыть_экран("")', -2, "Скрыть экран"],
    ["музыка.играть", 'музыка.играть("audio/theme.mp3")', 0, "Включить музыку"],
    ["музыка.остановить", "музыка.остановить(1.0)", 0, "Остановить музыку"],
    ["играть", 'играть("audio/sfx.ogg", "звук")', 0, "Проиграть файл"],
    ["остановить", 'остановить("музыка", 1.0)', 0, "Остановить канал"],
    ["сохранить_постоянное", "сохранить_постоянное()", 0, "Записать постоянное.*"],
    ["полный_перезапуск", "полный_перезапуск()", 0, "Вернуться в главное меню"],
    ["выход", "выход()", 0, "Выйти из игры"],
    ["notify", 'notify("")', -2, "Уведомление (EN)"],
    ["input", 'input("Prompt:", "")', -2, "Ввод строки (EN)"],
    ["has_label", 'has_label("")', -2, "Проверка метки (EN)"],
    ["seen_label", 'seen_label("")', -2, "Посещённая метка (EN)"]
  ];

  const TEXT_TAGS = [
    ["{ж}{/ж}", "{ж}{/ж}", -4, "Жирный текст ({b})"],
    ["{к}{/к}", "{к}{/к}", -4, "Курсив ({i})"],
    ["{п}{/п}", "{п}{/п}", -4, "Подчёркнутый ({u})"],
    ["{з}{/з}", "{з}{/з}", -4, "Зачёркнутый ({s})"],
    ["{цвет=#0099cc}{/цвет}", "{цвет=#0099cc}{/цвет}", -7, "Цвет текста ({color})"],
    ["{размер=+4}{/размер}", "{размер=+4}{/размер}", -9, "Размер шрифта ({size})"],
    ["{пауза}", "{пауза}", 0, "Ждать клик внутри реплики ({w})"],
    ["{пауза=0.5}", "{пауза=0.5}", 0, "Ждать 0.5 сек ({w=0.5})"],
    ["{абзац}", "{абзац}", 0, "Ждать клик и перенос строки ({p})"],
    ["{пк}", "{пк}", 0, "Не ждать клик ({nw})"],
    ["{b}{/b}", "{b}{/b}", -4, "Bold"],
    ["{i}{/i}", "{i}{/i}", -4, "Italic"],
    ["{color=#0099cc}{/color}", "{color=#0099cc}{/color}", -8, "Color"]
  ];

  const KW_HIGHLIGHT = {};
  RU_KEYWORDS.forEach(function (item) { KW_HIGHLIGHT[item[0].split(" ")[0]] = 1; });
  EN_KEYWORDS.forEach(function (item) { KW_HIGHLIGHT[item[0].split(" ")[0]] = 1; });
  ["и", "или", "не", "в", "в_списке", "это", "and", "or", "not", "in", "is",
   "всегда", "always", "атрибут", "attribute", "нарастание", "затухание", "fadein", "fadeout",
   "громкость", "volume", "повтор", "без_повтора", "loop", "noloop", "действие", "action",
   "отступ", "spacing", "выравнивание_x", "выравнивание_y", "xalign", "yalign", "позиция_x", "позиция_y",
   "фон", "background", "цвет", "color", "размер", "size", "значение", "value", "максимум", "range",
   "модальный", "modal", "обычная", "idle", "наведение", "hover", "выражение", "expression", "текст", "text",
   "прозрачность", "alpha", "масштаб", "zoom", "поворот", "rotate", "музыка", "звук", "голос", "аудио",
   "music", "sound", "voice", "audio"].forEach(function (k) { KW_HIGHLIGHT[k] = 1; });

  // -------------------- Syntax Highlighter --------------------
  function highlightStringBody(str) {
    let out = "";
    let i = 0;
    while (i < str.length) {
      const ch = str[i];
      if (ch === "{") {
        const end = str.indexOf("}", i);
        if (end !== -1 && end - i <= 28) {
          out += '<span class="tk-kw">' + escapeHtml(str.slice(i, end + 1)) + "</span>";
          i = end + 1; continue;
        }
      }
      if (ch === "[") {
        const end = str.indexOf("]", i);
        if (end !== -1 && end - i <= 36) {
          out += '<span class="tk-var">' + escapeHtml(str.slice(i, end + 1)) + "</span>";
          i = end + 1; continue;
        }
      }
      out += escapeHtml(ch);
      i++;
    }
    return out;
  }

  const PY_KW = {def:1,class:1,return:1,import:1,from:1,as:1,if:1,elif:1,else:1,for:1,while:1,in:1,is:1,not:1,and:1,or:1,try:1,except:1,finally:1,raise:1,assert:1,with:1,yield:1,lambda:1,pass:1,break:1,continue:1,global:1,nonlocal:1,del:1,True:1,False:1,None:1,self:1,"функция":1,"класс":1,"вернуть":1,"импорт":1,"из":1,"как":1,"если":1,"иначеесли":1,"иначе":1,"для":1,"пока":1,"в":1,"это":1,"не":1,"и":1,"или":1,"попытка":1,"кроме":1,"наконец":1,"поднять":1,"проверить":1,"с":1,"генератор":1,"лямбда":1,"пропустить":1,"прервать":1,"пропустить_шаг":1,"глобальный":1,"удалить":1,"Истина":1,"Ложь":1,"Пусто":1};

  function highlightLine(raw) {
    if (!raw) return " ";
    let i = 0;
    const n = raw.length;
    let out = "";
    let expectLabel = false;
    let lineIsDollar = false;

    const isPyFile = state.activeFile && state.activeFile.endsWith(".py");
    while (i < n && (raw[i] === " " || raw[i] === "\t")) { out += raw[i]; i++; }
    if (isPyFile && i < n && raw[i] === "@") { return out + '<span class="tk-dec">' + escapeHtml(raw.slice(i)) + "</span>"; }
    if (i < n && raw[i] === "$") { lineIsDollar = true; out += '<span class="tk-py">$</span>'; i++; }

    while (i < n) {
      const ch = raw[i];
      if (ch === "#") { out += '<span class="tk-cmt">' + escapeHtml(raw.slice(i)) + "</span>"; break; }
      if (ch === '"' || ch === "'") {
        const q = ch;
        let j = i + 1;
        while (j < n) {
          if (raw[j] === "\\" && j + 1 < n) { j += 2; continue; }
          if (raw[j] === q) { j++; break; }
          j++;
        }
        out += '<span class="tk-str">' + highlightStringBody(raw.slice(i, j)) + "</span>";
        i = j; continue;
      }
      if (ch >= "0" && ch <= "9") {
        let j = i;
        while (j < n && ((raw[j] >= "0" && raw[j] <= "9") || raw[j] === ".")) j++;
        out += '<span class="tk-num">' + escapeHtml(raw.slice(i, j)) + "</span>";
        i = j; continue;
      }
      if (/[A-Za-z_\u0400-\u04FF]/.test(ch)) {
        let j = i;
        while (j < n && /[A-Za-z0-9_\u0400-\u04FF]/.test(raw[j])) j++;
        const word = raw.slice(i, j);
        if (expectLabel) {
          out += '<span class="tk-lbl">' + escapeHtml(word) + "</span>";
          expectLabel = false;
        } else if (isPyFile ? PY_KW[word] : KW_HIGHLIGHT[word]) {
          out += '<span class="tk-kw">' + escapeHtml(word) + "</span>";
          if (word === "label" || word === "метка" || word === "jump" || word === "перейти" || word === "call" || word === "вызвать") {
            expectLabel = true;
          }
        } else if (lineIsDollar) {
          out += '<span class="tk-py">' + escapeHtml(word) + "</span>";
        } else {
          out += escapeHtml(word);
        }
        i = j; continue;
      }
      out += escapeHtml(ch);
      i++;
    }
    return out;
  }

  function renderHighlightAndLines() {
    if (!el.editor || !el.highlight || !el.lineNumbers) return;
    const val = el.editor.value;
    const caret = el.editor.selectionStart || 0;
    const activeLineIdx = val.slice(0, caret).split("\n").length - 1;
    const lines = val.split("\n");
    const isPyFile = state.activeFile && state.activeFile.endsWith(".py");
    let inTriple = null;
    const hlHtml = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      let rowHtml = "";
      if (isPyFile && inTriple) {
        const closePos = lines[i].indexOf(inTriple);
        if (closePos === -1) {
          rowHtml = '<span class="tk-str">' + escapeHtml(lines[i] || " ") + "</span>";
        } else {
          rowHtml = '<span class="tk-str">' + escapeHtml(lines[i].slice(0, closePos + 3)) + "</span>" + highlightLine(lines[i].slice(closePos + 3));
          inTriple = null;
        }
      } else {
        if (isPyFile) {
          const mTri = lines[i].match(/("""|''')/);
          if (mTri) {
            const q = mTri[1];
            const first = lines[i].indexOf(q);
            const second = lines[i].indexOf(q, first + 3);
            if (second === -1) {
              rowHtml = highlightLine(lines[i].slice(0, first)) + '<span class="tk-str">' + escapeHtml(lines[i].slice(first)) + "</span>";
              inTriple = q;
            } else {
              rowHtml = highlightLine(lines[i]);
            }
          } else {
            rowHtml = highlightLine(lines[i]);
          }
        } else {
          rowHtml = highlightLine(lines[i]);
        }
      }
      hlHtml[i] = '<span class="hl-row' + (i === activeLineIdx ? " active-line" : "") + '">' + rowHtml + "</span>";
    }
    el.highlight.innerHTML = hlHtml.join("");

    if (state.hlRaf) cancelAnimationFrame(state.hlRaf);
    state.hlRaf = requestAnimationFrame(function () {
      const rows = el.highlight.children;
      const lnHtml = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) {
        const h = rows[i].offsetHeight;
        lnHtml[i] = '<span class="ln-row" style="height:' + (h > 0 ? h + "px" : "1.55em") + '">' + (i + 1) + "</span>";
      }
      el.lineNumbers.innerHTML = lnHtml.join("");
      syncEditorScroll();
    });
  }

  function syncEditorScroll() {
    if (!el.editor || !el.highlight || !el.lineNumbers) return;
    el.highlight.scrollTop = el.editor.scrollTop;
    el.highlight.scrollLeft = el.editor.scrollLeft;
    el.lineNumbers.scrollTop = el.editor.scrollTop;
  }

  // -------------------- Smart Context-Aware Autocomplete --------------------
  function computeAutocomplete(forceOpen) {
    if (!el.editor || state.activeTab !== "code") { closeAc(); return; }
    const val = el.editor.value;
    const caret = el.editor.selectionStart || 0;
    const lineStart = val.lastIndexOf("\n", caret - 1) + 1;
    const before = val.slice(lineStart, caret);
    const trimmedBefore = before.trimStart();

    // Do not popup on comments
    if (trimmedBefore.startsWith("#")) { closeAc(); return; }

    let contextLabel = "Подсказки Ren'Py";
    let candidates = [];
    let replaceStart = caret;
    let query = "";

    const info = state.lintInfo || {};
    const media = (state.currentProject && state.currentProject.media) || [];
    const imgFiles = media.filter(function (m) { return m.startsWith("images/"); });
    const audioFiles = media.filter(function (m) { return m.startsWith("audio/"); });

    function pushItem(label, insert, cursorOff, kind, kindCls, doc) {
      candidates.push({ label: label, insert: insert, cursorOff: cursorOff || 0, kind: kind, kindCls: kindCls || "", doc: doc || "" });
    }

    // 1. Inside text tag `{...`
    const mTag = before.match(/(\{[A-Za-zА-Яа-яЁё_=#+\d/]*)$/);
    if (mTag) {
      query = mTag[1];
      replaceStart = caret - query.length;
      contextLabel = "Теги оформления текста";
      TEXT_TAGS.forEach(function (t) {
        if (state.langHintMode === "ru" && /^\{[a-z]/i.test(t[0])) return;
        pushItem(t[0], t[1], t[2], "тег", "k-tag", t[3]);
      });
    }
    // 2. After `ренпай.` / `renpy.`
    else if (/(?:ренпай|renpy)\.([A-Za-zА-Яа-яЁё0-9_.]*)$/.test(before)) {
      const m = before.match(/(?:ренпай|renpy)\.([A-Za-zА-Яа-яЁё0-9_.]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "API движка (ренпай.*)";
      RENPY_API_ITEMS.forEach(function (a) {
        if (state.langHintMode === "ru" && /^[a-z]/i.test(a[0])) return;
        pushItem(a[0], a[1], a[2], "api", "k-api", a[3]);
      });
    }
    // 3. After `постоянное.` / `persistent.`
    else if (/(?:постоянное|persistent)\.([A-Za-zА-Яа-яЁё0-9_]*)$/.test(before)) {
      const m = before.match(/(?:постоянное|persistent)\.([A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Постоянные флаги (persistent)";
      (info.persistentVars || []).forEach(function (pv) { pushItem(pv, pv, 0, "пост.", "k-api", "Общее сохранение"); });
      pushItem("прохождений", "прохождений", 0, "пример", "k-api", "Пример счётчика концовок");
    }
    // 4. After `интерфейс.` / `gui.`
    else if (/(?:интерфейс|gui)\.([A-Za-zА-Яа-яЁё0-9_]*)$/.test(before)) {
      const m = before.match(/(?:интерфейс|gui)\.([A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Параметры интерфейса (gui.*)";
      [
        ["цвет_акцента", 'цвет_акцента = "#0099cc"', "Основной цвет акцента"],
        ["фон_меню", 'фон_меню = "images/bg_menu.png"', "Фон главного меню"],
        ["фон_меню_игры", 'фон_меню_игры = "images/bg_menu.png"', "Фон меню сохранений/настроек"],
        ["размер_текста", "размер_текста = 20", "Размер шрифта диалогов"],
        ["шрифт_текста", 'шрифт_текста = "fonts/font.ttf"', "Шрифт реплик"],
        ["шрифт_имён", 'шрифт_имён = "fonts/font.ttf"', "Шрифт имён персонажей"],
        ["шрифт_интерфейса", 'шрифт_интерфейса = "fonts/font.ttf"', "Шрифт меню и кнопок"],
        ["фон_диалога", 'фон_диалога = "images/textbox.png"', "Картинка фона диалогового окна"],
        ["звук_печати", 'звук_печати = "audio/blip.ogg"', "Звук печати букв (typewriter)"]
      ].forEach(function (g) { pushItem(g[0], g[1], 0, "gui", "k-api", g[2]); });
    }
    // 5. After `настройки.` / `config.`
    else if (/(?:настройки|config)\.([A-Za-zА-Яа-яЁё0-9_]*)$/.test(before)) {
      const m = before.match(/(?:настройки|config)\.([A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Настройки игры (config.*)";
      [
        ["имя", 'имя = "Моя новелла"', "Название в главном меню"],
        ["версия", 'версия = "1.0.0"', "Версия проекта"],
        ["иконка", 'иконка = "images/icon.png"', "Иконка окна"]
      ].forEach(function (g) { pushItem(g[0], g[1], 0, "config", "k-api", g[2]); });
    }
    // 6. After `перейти ` / `вызвать ` / `jump ` / `call `
    else if (/^(?:перейти|вызвать|jump|call)\s+([A-Za-zА-Яа-яЁё0-9_.]*)$/.test(trimmedBefore)) {
      const m = trimmedBefore.match(/^(?:перейти|вызвать|jump|call)\s+([A-Za-zА-Яа-яЁё0-9_.]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Метки проекта";
      (info.labels || []).forEach(function (lbl) { pushItem(lbl, lbl, 0, "метка", "k-label", "Перейти к метке"); });
      pushItem("экран ", "экран ", 0, "экран", "k-label", "Вызвать экран");
      pushItem("выражение ", 'выражение ""', -1, "выраж.", "k-label", "Метка по переменной");
    }
    // 7. After `с ` / `with `
    else if (/\s+(?:с|with)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/.test(trimmedBefore) || /^(?:с|with)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/.test(trimmedBefore)) {
      const m = trimmedBefore.match(/(?:^|\s)(?:с|with)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Переходы (with)";
      TRANSITIONS.forEach(function (tr) {
        if (state.langHintMode === "ru" && /^[a-z]/i.test(tr[0])) return;
        pushItem(tr[0], tr[1], 0, "переход", "k-img", tr[2]);
      });
    }
    // 8. After `в ` / `at ` (positions + custom transforms)
    else if (/\s+(?:в|at|позиция)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/.test(trimmedBefore) && !/^(?:для|for)\s/.test(trimmedBefore)) {
      const m = trimmedBefore.match(/\s+(?:в|at|позиция)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Позиции и трансформации";
      POSITIONS.forEach(function (p) {
        if (state.langHintMode === "ru" && /^[a-z]/i.test(p[0])) return;
        pushItem(p[0], p[1], 0, "позиция", "k-img", p[2]);
      });
      (info.transforms || []).forEach(function (tr) { pushItem(tr, tr, 0, "ATL", "k-img", "Пользовательская трансформация"); });
    }
    // 9. After `играть ` / `очередь ` / `остановить `
    else if (/^(?:играть|очередь|остановить|play|queue|stop)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/.test(trimmedBefore)) {
      const m = trimmedBefore.match(/^(?:играть|очередь|остановить|play|queue|stop)\s+([A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = m[1];
      replaceStart = caret - query.length;
      contextLabel = "Аудиоканалы";
      CHANNELS.forEach(function (c) {
        if (state.langHintMode === "ru" && /^[a-z]/i.test(c[0])) return;
        pushItem(c[0], c[1], 0, "канал", "k-audio", c[2]);
      });
    }
    // 10. After audio channel -> suggest project audio files
    else if (/^(?:играть|очередь|play|queue)\s+(?:музыка|звук|голос|аудио|music|sound|voice|audio)\s+("?[A-Za-zА-Яа-яЁё0-9_/.-]*)$/.test(trimmedBefore)) {
      const m = trimmedBefore.match(/\s+("?[A-Za-zА-Яа-яЁё0-9_/.-]*)$/);
      query = m[1].replace(/^"/, "");
      replaceStart = caret - m[1].length;
      contextLabel = "Аудиофайлы проекта";
      audioFiles.forEach(function (af) { pushItem(af, '"' + af + '"', 0, "аудио", "k-audio", "Вставить путь к файлу"); });
    }
    // 11. After `сцена ` / `показать ` / `скрыть ` -> images, layered, screens, files
    else if (/^(?:сцена|показать|скрыть|scene|show|hide)\s+([A-Za-zА-Яа-яЁё0-9_ /."'-]*)$/.test(trimmedBefore)) {
      const m = trimmedBefore.match(/^(?:сцена|показать|скрыть|scene|show|hide)\s+([A-Za-zА-Яа-яЁё0-9_ /."'-]*)$/);
      query = m[1].trimStart();
      replaceStart = caret - query.length;
      contextLabel = "Фоны, спрайты и экраны";
      (info.images || []).forEach(function (im) { pushItem(im, im, 0, "образ", "k-img", "Объявлено через картинка/image"); });
      (info.layers || []).forEach(function (ly) { pushItem(ly, ly, 0, "слои", "k-img", "Составной спрайт"); });
      (info.screens || []).forEach(function (sc) { pushItem("экран " + sc, "экран " + sc, 0, "экран", "k-label", "Оверлей-экран"); });
      imgFiles.forEach(function (f) { pushItem(f, '"' + f + '"', 0, "файл", "k-img", "Изображение проекта"); });
      pushItem("текст", 'текст ""', -1, "текст", "k-tag", "Текст поверх сцены");
    }
    // 12. General typing — Russian/English keywords + characters + variables
    else {
      const mWord = before.match(/([A-Za-zА-Яа-яЁё_][A-Za-zА-Яа-яЁё0-9_]*)$/);
      query = mWord ? mWord[1] : "";
      if (!forceOpen && query.length < 1) { closeAc(); return; }
      replaceStart = caret - query.length;
      contextLabel = state.langHintMode === "ru" ? "Команды (RU) и символы проекта" : "Команды (RU + EN) и символы";

      // Characters first
      Object.keys(info.characters || {}).forEach(function (ck) {
        const ch = info.characters[ck];
        pushItem(ck, ck + ' ""', -1, "герой", "k-char", ch && ch.name ? ("Реплика: " + ch.name) : "Персонаж");
      });
      // Variables
      (info.variables || []).forEach(function (v) { pushItem(v, v, 0, "перем.", "k-api", "Переменная проекта"); });
      // Keywords
      RU_KEYWORDS.forEach(function (k) { pushItem(k[0], k[1], k[2], "код", "", k[3]); });
      if (state.langHintMode === "both" || /^[A-Za-z]/.test(query)) {
        EN_KEYWORDS.forEach(function (k) { pushItem(k[0], k[1], k[2], "en", "", k[3]); });
      }
    }

    const qLower = query.toLowerCase();
    const filtered = candidates.filter(function (item) {
      if (!qLower) return true;
      return item.label.toLowerCase().indexOf(qLower) !== -1 || item.doc.toLowerCase().indexOf(qLower) !== -1;
    });

    // Sort: exact prefix matches first
    filtered.sort(function (a, b) {
      const ap = qLower && a.label.toLowerCase().startsWith(qLower) ? 0 : 1;
      const bp = qLower && b.label.toLowerCase().startsWith(qLower) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return 0;
    });

    const top = filtered.slice(0, 14);
    if (!top.length) { closeAc(); return; }

    state.acOpen = true;
    state.acItems = top;
    state.acIndex = 0;
    state.acReplaceStart = replaceStart;
    state.acReplaceEnd = caret;
    renderAcPopup(contextLabel);
  }

  function renderAcPopup(label) {
    if (!el.acPopup || !el.acList) return;
    el.acContextLabel.textContent = label || "Подсказки";
    el.acList.innerHTML = "";
    state.acItems.forEach(function (item, idx) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ac-item" + (idx === state.acIndex ? " active" : "");
      btn.innerHTML =
        '<span class="ac-kind ' + item.kindCls + '">' + escapeHtml(item.kind) + "</span>" +
        '<span class="ac-main">' +
          '<span class="ac-label">' + escapeHtml(item.label) + "</span>" +
          (item.doc ? '<span class="ac-doc">' + escapeHtml(item.doc) + "</span>" : "") +
        "</span>";
      btn.addEventListener("mousedown", function (e) { e.preventDefault(); });
      btn.addEventListener("click", function () { acceptAcItem(idx); });
      el.acList.appendChild(btn);
    });
    el.acPopup.classList.remove("hidden");
  }

  function acceptAcItem(idx) {
    const item = state.acItems[idx];
    if (!item || !el.editor) return;
    const ta = el.editor;
    pushUndo(ta.value);
    const before = ta.value.slice(0, state.acReplaceStart);
    const after = ta.value.slice(state.acReplaceEnd);
    ta.value = before + item.insert + after;
    const newPos = Math.max(0, state.acReplaceStart + item.insert.length + (item.cursorOff || 0));
    ta.focus();
    ta.setSelectionRange(newPos, newPos);
    pushUndo(ta.value);
    closeAc();
    renderHighlightAndLines();
    scheduleSave();
    runLint();
  }

  function closeAc() {
    state.acOpen = false;
    state.acItems = [];
    if (el.acPopup) el.acPopup.classList.add("hidden");
  }

  // -------------------- Cache DOM --------------------
  function cacheDom() {
    el.tbName = $("tb-project-name");
    el.tbSave = $("tb-save-state");
    el.btnTheme = $("btn-theme");
    el.btnTopRun = $("btn-top-run");

    el.projectsList = $("projects-list");
    el.actionsTitle = $("actions-project-title");
    el.actionsPanel = $("launcher-actions-panel");
    el.btnNewProject = $("btn-new-project");

    el.fileTabs = $("file-tabs");
    el.viewCode = $("view-code");
    el.btnModeBlocks = $("btn-mode-blocks");
    el.btnModeCode = $("btn-mode-code");
    el.editorShell = $("editor-shell");
    el.editor = $("code-editor");
    el.highlight = $("code-highlight");
    el.lineNumbers = $("line-numbers");
    el.btnWrap = $("btn-wrap");
    el.btnLangHint = $("btn-lang-hint");
    el.acPopup = $("ac-popup");
    el.acList = $("ac-list");
    el.acContextLabel = $("ac-context-label");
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

  // -------------------- Tabs & Modals --------------------

  function syncBlocksFromEditor() {
    if (!window.RenPocketBlocks || !window.RenPocketBlocks.UI || !state.currentProject) return;
    const isPy = Boolean(state.activeFile && state.activeFile.endsWith(".py"));
    window.RenPocketBlocks.UI.loadFromCode(el.editor.value || "", isPy);
  }

  function setEditorMode(mode, skipSync) {
    state.editorMode = mode === "code" ? "code" : "blocks";
    try { localStorage.setItem("rnpk_editor_mode", state.editorMode); } catch (_) {}
    if (el.viewCode) {
      el.viewCode.classList.toggle("mode-blocks", state.editorMode === "blocks");
      el.viewCode.classList.toggle("mode-code", state.editorMode === "code");
    }
    if (el.btnModeBlocks) el.btnModeBlocks.classList.toggle("active", state.editorMode === "blocks");
    if (el.btnModeCode) el.btnModeCode.classList.toggle("active", state.editorMode === "code");
    if (state.editorMode === "blocks") {
      closeAc();
      if (!skipSync) syncBlocksFromEditor();
    } else {
      renderHighlightAndLines();
    }
  }

  function doUndo() {
    if (state.undoStack.length <= 1) return;
    state.redoStack.push(state.undoStack.pop());
    const next = state.undoStack[state.undoStack.length - 1];
    el.editor.value = next;
    state._prevEditorVal = next;
    renderHighlightAndLines(); scheduleSave(); runLint(); closeAc();
    if (state.editorMode === "blocks") syncBlocksFromEditor();
  }

  function doRedo() {
    if (!state.redoStack.length) return;
    const next = state.redoStack.pop();
    state.undoStack.push(next);
    el.editor.value = next;
    state._prevEditorVal = next;
    renderHighlightAndLines(); scheduleSave(); runLint(); closeAc();
    if (state.editorMode === "blocks") syncBlocksFromEditor();
  }

  function switchTab(tab) {
    if (tab !== "projects" && !state.currentId) {
      showToast("Сначала выберите или создайте проект");
      tab = "projects";
    }
    flushPendingSave();
    closeAc();
    state.activeTab = tab;
    document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
    document.querySelectorAll(".nav-btn").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === tab);
    });
    const target = $("view-" + tab);
    if (target) target.classList.add("active");

    if (tab === "projects") loadProjects();
    else if (tab === "code") { renderHighlightAndLines(); runLint(); if (state.editorMode === "blocks") syncBlocksFromEditor(); }
    else if (tab === "assets") renderAssets();
    else if (tab === "player") { refreshPreviewLabels(); loadPreview(false); }
    else if (tab === "export") { fillMetaForm(); refreshRuntimeStatus(); refreshSigningKeyInfo(); refreshExportsHistory(); }
  }

  function openModal(title, contentNode) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = "";
    el.modalBody.appendChild(contentNode);
    el.modal.classList.remove("hidden");
  }

  function closeModal() { el.modal.classList.add("hidden"); }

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
    p.style.cssText = "font-size:13.5px;line-height:1.45;";
    p.textContent = msg;
    const row = document.createElement("div");
    row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
    const cancelBtn = document.createElement("button");
    cancelBtn.className = "btn-flat";
    cancelBtn.textContent = "Отмена";
    cancelBtn.onclick = closeModal;
    const okBtn = document.createElement("button");
    okBtn.className = "btn-danger-flat";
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
      el.projectsList.innerHTML = '<div class="empty-state">Нет проектов. Нажмите «+ Новый проект».</div>';
      el.actionsPanel.classList.add("hidden");
      return;
    }
    el.actionsPanel.classList.remove("hidden");
    state.projects.forEach(function (p) {
      const row = document.createElement("div");
      const isCur = p.id === state.currentId;
      row.className = "proj-row" + (isCur ? " current" : "");
      const letter = (p.title || p.id || "R").slice(0, 1).toUpperCase();
      const av = p.hasIcon
        ? ('<img class="proj-avatar" src="/__preview/' + encodeURIComponent(p.id) + '/icon.png" alt="" />')
        : ('<div class="proj-avatar">' + escapeHtml(letter) + "</div>");
      row.innerHTML =
        av +
        '<div class="proj-row-main">' +
          '<div class="proj-row-title">' + escapeHtml(p.title || p.id) + "</div>" +
          '<div class="proj-row-sub">' + escapeHtml(p.id) + " • v" + escapeHtml(p.version || "1.0.0") + " • " + (p.scriptCount || 0) + " файл. • " + (p.mediaCount || 0) + " медиа</div>" +
        "</div>" +
        '<div class="proj-row-badge">' + (isCur ? "активен" : "") + "</div>";
      row.onclick = function () { openProject(p.id, false); };
      el.projectsList.appendChild(row);
    });
  }

  function openProject(id, shouldSwitch, targetTab) {
    const res = callNativeJson("getProject", [id], { ok: false });
    if (!res.ok) { showToast(res.error || "Не удалось открыть проект"); return; }
    state.currentId = id;
    state.currentProject = res.project;
    const title = res.project.meta.title || id;
    el.tbName.textContent = title;
    if (el.actionsTitle) el.actionsTitle.textContent = title + " — Действия";

    const files = Object.keys(res.project.files || {});
    if (!files.includes(state.activeFile)) {
      state.activeFile = files.includes("script.rpy") ? "script.rpy" : (files[0] || "script.rpy");
    }
    state.undoStack = [];
    state.redoStack = [];
    loadActiveFileIntoEditor();
    renderFileTabs();
    renderProjectsList();
    if (shouldSwitch) switchTab(targetTab || "code");
  }

  function openFileAndEdit(name) {
    if (!state.currentProject) return;
    const files = state.currentProject.files || {};
    if (!Object.prototype.hasOwnProperty.call(files, name)) {
      const starter = name === "gui.rpy"
        ? 'определить интерфейс.цвет_акцента = "#0099cc"\nопределить интерфейс.фон_меню = "images/bg_menu.png"\n'
        : 'определить настройки.имя = "' + (state.currentProject.meta.title || "Новый проект") + '"\n';
      callNativeJson("saveScriptFile", [state.currentId, name, starter], { ok: false });
      openProject(state.currentId, false);
    }
    state.activeFile = name;
    loadActiveFileIntoEditor();
    renderFileTabs();
    switchTab("code");
  }

  function openNewProjectModal() {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:10px;";
    box.innerHTML =
      '<label class="field"><span>Название проекта</span><input id="np-title" type="text" placeholder="Новый проект" /></label>' +
      '<label class="field"><span>Package ID (Android)</span><input id="np-pkg" type="text" placeholder="com.renpocket.novel" /></label>' +
      '<label class="field"><span>Шаблон проекта</span><select id="np-tpl"><option value="blank">Пустой каркас</option><option value="detective">Детектив (улики + detective.py)</option><option value="quest">Квест (дни, шкала энергии + .py)</option><option value="nvl">NVL-новелла (полноэкранный текст)</option></select></label>' +
      '<label class="field"><span>Ориентация экрана</span><select id="np-orient"><option value="landscape">Альбомная (16:9)</option><option value="portrait">Портретная</option><option value="auto">Автоматически</option></select></label>' +
      '<button id="np-create" class="btn-blue btn-full">Создать проект</button>';
    openModal("Новый проект", box);
    box.querySelector("#np-create").onclick = function () {
      const title = box.querySelector("#np-title").value.trim() || "Новый проект";
      const pkg = box.querySelector("#np-pkg").value.trim();
      const orient = box.querySelector("#np-orient").value;
      const tpl = (box.querySelector("#np-tpl") && box.querySelector("#np-tpl").value) || "blank";
      const res = callNativeJson("createProject", [title, pkg, orient, tpl], { ok: false });
      if (res.ok && res.project) {
        closeModal();
        loadProjects();
        openProject(res.project.id, true, "code");
        showToast("Проект создан");
      } else showToast(res.error || "Ошибка создания");
    };
  }

  // -------------------- Code Editor --------------------
  function renderFileTabs() {
    el.fileTabs.innerHTML = "";
    if (!state.currentProject) return;
    const files = Object.keys(state.currentProject.files || {}).sort(function (a, b) {
      const order = { "script.rpy": 0, "options.rpy": 1, "gui.rpy": 2 };
      const oa = Object.prototype.hasOwnProperty.call(order, a) ? order[a] : 10;
      const ob = Object.prototype.hasOwnProperty.call(order, b) ? order[b] : 10;
      if (oa !== ob) return oa - ob;
      return a.localeCompare(b);
    });
    files.forEach(function (fname) {
      const btn = document.createElement("button");
      btn.className = "file-tab" + (fname.endsWith(".py") ? " is-py" : "") + (fname === state.activeFile ? " active" : "");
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
    state._prevEditorVal = txt;
    state.undoStack = [txt];
    state.redoStack = [];
    el.tbSave.textContent = state.activeFile + " • сохранено";
    renderHighlightAndLines();
    runLint();
    if (state.editorMode === "blocks") syncBlocksFromEditor();
  }

  function scheduleSave() {
    if (!state.currentId || !state.currentProject) return;
    state.currentProject.files[state.activeFile] = el.editor.value;
    el.tbSave.textContent = state.activeFile + " • правка…";
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(flushPendingSave, 350);
  }

  function flushPendingSave() {
    if (!state.saveTimer) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
    if (!state.currentId || !state.currentProject) return;
    const content = state.currentProject.files[state.activeFile] || "";
    const res = callNativeJson("saveScriptFile", [state.currentId, state.activeFile, content], { ok: false });
    el.tbSave.textContent = res.ok ? (state.activeFile + " • сохранено") : "Ошибка сохранения";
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
    pushUndo(ta.value);
    ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
    const newPos = Math.max(0, start + snippet.length + (cursorOffset || 0));
    ta.focus();
    ta.setSelectionRange(newPos, newPos);
    pushUndo(ta.value);
    renderHighlightAndLines();
    scheduleSave();
    runLint();
    computeAutocomplete(false);
  }

  function runLint() {
    if (!state.currentProject || !window.RenPocketLinter) return null;
    const rpyOnly = {};
    const allFiles = state.currentProject.files || {};
    Object.keys(allFiles).forEach(function (fn) { if (fn.endsWith(".rpy")) rpyOnly[fn] = allFiles[fn]; });
    const res = window.RenPocketLinter.lint(rpyOnly);
    const pyErrs = [];
    if (Native && typeof Native.lintPython === "function") {
      Object.keys(allFiles).forEach(function (fn) {
        if (!fn.endsWith(".py")) return;
        const lr = callNativeJson("lintPython", [state.currentId, fn, allFiles[fn] || ""], { ok: false });
        if (lr && lr.ok && Array.isArray(lr.errors)) {
          lr.errors.forEach(function (e) { pyErrs.push({ file: e.file || fn, line: e.line || 1, msg: "Python: " + e.msg }); });
        }
      });
    }
    res.errors = (res.errors || []).concat(pyErrs);
    state.lintErrors = res.errors || [];
    state.lintInfo = res;
    if (state.lintErrors.length === 0) {
      el.lintBar.className = "lint-bar ok";
      el.lintText.textContent = "Ошибок нет • Меток: " + (res.labels || []).length + " • Экранов: " + (res.screens || []).length;
      el.btnLintDetails.classList.add("hidden");
    } else {
      el.lintBar.className = "lint-bar err";
      const first = state.lintErrors[0];
      el.lintText.textContent = "Ошибок: " + state.lintErrors.length + " (" + first.file + ":" + first.line + ")";
      el.btnLintDetails.classList.remove("hidden");
    }
    refreshPreviewLabels();
    return res;
  }

  function showLintModal() {
    const res = runLint();
    if (!res) return;
    if (!res.errors.length) {
      const div = document.createElement("div");
      div.style.cssText = "font-size:13.5px;line-height:1.5;";
      div.textContent = "Ошибок не найдено. Меток: " + res.labels.length + " (" + res.labels.join(", ") + ").";
      openModal("Проверка сценария (Lint)", div);
      return;
    }
    openErrorModal("Ошибки сценария (Lint)", res.errors.map(function (e) { return e.file + ":" + e.line + " — " + e.msg; }).join("\n"));
  }

  function getLabelNearCursor() {
    const textUpToCursor = el.editor.value.slice(0, el.editor.selectionStart || 0);
    const matches = Array.from(textUpToCursor.matchAll(/^(?:метка|label)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF]*)\s*:/gm));
    return matches.length ? matches[matches.length - 1][1] : "";
  }

  // -------------------- Assets --------------------
  function renderAssets() {
    if (!state.currentProject) return;
    const id = state.currentId;
    el.assetIconPreview.src = state.currentProject.hasIcon
      ? ("/__preview/" + encodeURIComponent(id) + "/icon.png?t=" + Date.now())
      : ("/__preview/" + encodeURIComponent(id) + "/images/bg_menu.png");
    el.assetIconPreview.onerror = function () { el.assetIconPreview.style.visibility = "hidden"; };
    el.assetIconPreview.onload = function () { el.assetIconPreview.style.visibility = "visible"; };

    const media = (state.currentProject.media || []).filter(function (m) {
      if (state.assetFilter === "images") return m.startsWith("images/");
      if (state.assetFilter === "audio") return m.startsWith("audio/");
      if (state.assetFilter === "fonts") return m.startsWith("fonts/");
      if (state.assetFilter === "video") return m.startsWith("video/");
      return true;
    });

    el.assetsGrid.innerHTML = "";
    if (!media.length) {
      el.assetsGrid.innerHTML = '<div class="empty-state">Каталог пуст. Добавьте изображения или аудиофайлы.</div>';
      return;
    }

    media.forEach(function (rel) {
      const isAudio = rel.startsWith("audio/");
      const isFont = rel.startsWith("fonts/");
      const isVideo = rel.startsWith("video/");
      const fileName = rel.split("/").pop();
      const url = "/__preview/" + encodeURIComponent(id) + "/" + rel;
      const item = document.createElement("div");
      item.className = "asset-item";
      if (isAudio) {
        item.innerHTML =
          '<div class="asset-audio-tag">AUDIO</div>' +
          '<div class="asset-info">' +
            '<div class="asset-name">' + escapeHtml(rel) + "</div>" +
            '<audio class="asset-audio-el" controls preload="none" src="' + url + '"></audio>' +
            '<div class="asset-btns">' +
              '<button data-ins="music">+ музыка</button>' +
              '<button data-ins="ambient">+ эмбиент</button>' +
              '<button data-ins="sound">+ звук</button>' +
              '<button class="del" data-del="1">×</button>' +
            "</div>" +
          "</div>";
      } else if (isFont) {
        item.innerHTML =
          '<div class="asset-audio-tag">FONT</div>' +
          '<div class="asset-info">' +
            '<div class="asset-name">' + escapeHtml(rel) + "</div>" +
            '<div class="asset-btns">' +
              '<button data-ins="font_text">+ шрифт текста</button>' +
              '<button data-ins="font_name">+ шрифт имён</button>' +
              '<button class="del" data-del="1">×</button>' +
            "</div>" +
          "</div>";
      } else if (isVideo) {
        item.innerHTML =
          '<div class="asset-audio-tag">VIDEO</div>' +
          '<div class="asset-info">' +
            '<div class="asset-name">' + escapeHtml(rel) + "</div>" +
            '<video style="width:100%;max-height:70px;background:#000;margin-bottom:4px;" controls preload="metadata" src="' + url + '"></video>' +
            '<div class="asset-btns">' +
              '<button data-ins="video">+ видео</button>' +
              '<button class="del" data-del="1">×</button>' +
            "</div>" +
          "</div>";
      } else {
        item.innerHTML =
          '<img class="asset-thumb" src="' + url + '" alt="' + escapeHtml(fileName) + '" />' +
          '<div class="asset-info">' +
            '<div class="asset-name">' + escapeHtml(rel) + "</div>" +
            '<div class="asset-btns">' +
              '<button data-ins="scene">+ сцена</button>' +
              '<button data-ins="show">+ показать</button>' +
              '<button data-tool="webp">WebP</button>' +
              '<button data-tool="slice">Сетка</button>' +
              '<button class="del" data-del="1">×</button>' +
            "</div>" +
          "</div>";
      }

      item.querySelectorAll("[data-ins]").forEach(function (b) {
        b.onclick = function () {
          const kind = b.getAttribute("data-ins");
          let line = "";
          if (kind === "scene") line = 'сцена "' + rel + '" с затемнение\n';
          else if (kind === "show") line = 'показать "' + rel + '" в центр\n';
          else if (kind === "music") line = 'играть музыка "' + rel + '" нарастание 1.0\n';
          else if (kind === "ambient") line = 'играть эмбиент "' + rel + '" нарастание 1.0\n';
          else if (kind === "sound") line = 'играть звук "' + rel + '"\n';
          else if (kind === "video") line = 'видео "' + rel + '"\n';
          else if (kind === "font_text") line = 'определить интерфейс.шрифт_текста = "' + rel + '"\n';
          else if (kind === "font_name") line = 'определить интерфейс.шрифт_имён = "' + rel + '"\n';
          switchTab("code");
          insertSnippet(line, 0);
          showToast("Вставлено: " + fileName);
        };
      });

      item.querySelectorAll("[data-tool]").forEach(function (tb) {
        tb.onclick = function () {
          const tool = tb.getAttribute("data-tool");
          if (tool === "webp") openWebpCompressModal(rel, url);
          else if (tool === "slice") openSpriteSliceModal(rel, url);
        };
      });

      item.querySelector("[data-del]").onclick = function () {
        confirmAction("Удалить файл?", "Удалить «" + rel + "» из проекта?", function () {
          callNativeJson("deleteMedia", [id, rel], { ok: false });
          openProject(id, false);
          renderAssets();
          showToast("Файл удалён");
        });
      };
      el.assetsGrid.appendChild(item);
    });
  }

  // -------------------- Live Preview --------------------
  function refreshPreviewLabels() {
    if (!el.previewLabelSelect) return;
    const labels = (state.lintInfo && state.lintInfo.labels) || [];
    const prev = el.previewLabelSelect.value;
    el.previewLabelSelect.innerHTML = '<option value="">С главного меню</option>';
    labels.forEach(function (lbl) {
      const opt = document.createElement("option");
      opt.value = lbl;
      opt.textContent = "метка " + lbl;
      el.previewLabelSelect.appendChild(opt);
    });
    if (labels.includes(prev)) el.previewLabelSelect.value = prev;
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

  // -------------------- Export --------------------
  function fillMetaForm() {
    if (!state.currentProject) return;
    const m = state.currentProject.meta || {};
    el.metaTitle.value = m.title || "";
    el.metaPkg.value = m.packageName || "";
    el.metaVer.value = m.version || "1.0.0";
    el.metaVerCode.value = m.versionCode || 1;
    el.metaOrient.value = m.orientation || "landscape";
    if ($("meta-pypkgs")) $("meta-pypkgs").value = m.pyPackages || "";
  }

  function saveMeta() {
    if (!state.currentId) return;
    const patch = {
      title: el.metaTitle.value.trim(),
      packageName: el.metaPkg.value.trim(),
      version: el.metaVer.value.trim() || "1.0.0",
      versionCode: parseInt(el.metaVerCode.value, 10) || 1,
      orientation: el.metaOrient.value,
      pyPackages: ($("meta-pypkgs") && $("meta-pypkgs").value.trim()) || ""
    };
    const res = callNativeJson("saveProjectMeta", [state.currentId, JSON.stringify(patch)], { ok: false });
    if (res.ok) {
      state.currentProject.meta = res.meta;
      el.tbName.textContent = res.meta.title;
      fillMetaForm();
      showToast("Параметры сохранены");
    } else showToast(res.error || "Ошибка сохранения");
  }

  function refreshRuntimeStatus() {
    const res = callNativeJson("getRuntimeStatus", [], { ok: false, runtimes: {} });
    const rts = res.runtimes || {};
    function setInline(id, key) {
      const node = $(id);
      if (!node) return;
      const info = rts[key] || {};
      node.className = "rt-inline " + (info.available ? "ok" : "no");
      node.textContent = info.available ? "готов" : "нет шаблона";
    }
    setInline("rt-badge-apk", "player_template.apk");
    setInline("rt-badge-exe", "runner_win.exe");
    setInline("rt-badge-linux", "runner_linux");

    el.rtStatusList.innerHTML = "";
    ["player_template.apk", "runner_win.exe", "runner_linux", "python_win_embed.zip"].forEach(function (k) {
      const info = rts[k] || {};
      const row = document.createElement("div");
      row.className = "rt-row";
      const src = info.source === "downloaded" ? "обновлён" : (info.source === "embedded" ? "встроен" : "нет");
      row.innerHTML = "<span>" + k + '</span><span class="' + (info.available ? "rt-ok" : "rt-no") + '">' +
        (info.available ? (src + " • " + fmtBytes(info.sizeBytes)) : "отсутствует") + "</span>";
      el.rtStatusList.appendChild(row);
    });
  }

  function refreshExportsHistory() {
    const list = callNativeJson("listExports", [], []);
    el.exportsHistory.innerHTML = "";
    if (!list.length) {
      el.exportsHistory.innerHTML = '<div class="empty-state">Готовых сборок пока нет.</div>';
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
          (isApk ? '<button class="btn-blue btn-sm" data-a="install">Установить</button>' : "") +
          '<button class="btn-flat btn-sm" data-a="save">Сохранить</button>' +
          '<button class="btn-flat btn-sm" data-a="share">Отправить</button>' +
          '<button class="icon-btn danger" data-a="del" title="Удалить">×</button>' +
        "</div>";
      if (isApk) div.querySelector('[data-a="install"]').onclick = function () { Native && Native.installApk(item.name); };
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
    el.exportProgMsg.textContent = "Подготовка (" + kind + ")…";
    if (!Native) { showToast("Нативный мост недоступен"); return; }
    if (kind === "apk") {
      const prof = ($("apk-profile") && $("apk-profile").value) || "cpython";
      Native.exportApk(state.currentId, prof);
    } else if (kind === "backup") Native.exportProjectBackup(state.currentId);
    else if (kind === "exe") Native.exportWindowsExe(state.currentId);
    else if (kind === "linux") Native.exportLinux(state.currentId);
    else if (kind === "web") Native.exportWebZip(state.currentId);
    else if (kind === "html") Native.exportSingleHtml(state.currentId);
    else if (kind === "renpy") Native.exportRenPyZip(state.currentId);
  }

  function onNativeEvent(evt) {
    const type = evt && evt.event;
    const data = (evt && evt.data) || {};
    if (type === "progress") {
      el.exportProgress.classList.remove("hidden");
      const pct = Math.max(0, Math.min(100, data.percent || 0));
      el.exportProgFill.style.width = pct + "%";
      el.exportProgPct.textContent = pct + "%";
      el.exportProgMsg.textContent = data.message || "Сборка…";
    } else if (type === "exportDone") {
      el.exportProgFill.style.width = "100%";
      el.exportProgPct.textContent = "100%";
      el.exportProgMsg.textContent = "Готово: " + data.name + " (" + fmtBytes(data.sizeBytes) + ")";
      showToast("Готово: " + data.name);
      refreshExportsHistory();
    } else if (type === "exportError") {
      el.exportProgress.classList.add("hidden");
      openErrorModal("Ошибка сборки (" + (data.kind || "") + ")", data.error || "Неизвестная ошибка");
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
    } else if (type === "signingKeyImported") {
      refreshSigningKeyInfo();
    } else if (type === "projectPulled") {
      showToast(data.message || "Получено из GitHub");
      if (data.projectId === state.currentId) openProject(state.currentId, true, "code");
    } else if (type === "projectImported") {
      loadProjects();
      if (data.project && data.project.id) openProject(data.project.id, true, "code");
    } else if (type === "cloudError") {
      openErrorModal("Ошибка GitHub Actions", data.error || "");
    }
  }

  function handleBack() {
    if (window.RenPocketBlocks && window.RenPocketBlocks.UI && window.RenPocketBlocks.UI.handleBack()) return true;
    if (state.acOpen) { closeAc(); return true; }
    if (!el.modal.classList.contains("hidden")) { closeModal(); return true; }
    if (el.previewWrap.classList.contains("fullscreen")) { el.previewWrap.classList.remove("fullscreen"); return true; }
    if (state.activeTab !== "projects") { switchTab("projects"); return true; }
    return false;
  }


  function refreshSigningKeyInfo() {
    const node = $("signing-fp");
    if (!node) return;
    const res = callNativeJson("getSigningKeyInfo", [], { ok: false });
    if (res && res.ok && res.fingerprint) {
      node.textContent = "SHA-256: " + res.fingerprint.slice(0, 47) + "…";
    } else {
      node.textContent = "SHA-256: будет создан при первой сборке APK";
    }
  }

  function jumpToFileLine(fileName, lineNo) {
    if (!state.currentProject || !state.currentProject.files[fileName]) return;
    setEditorMode("code", true);
    flushPendingSave();
    state.activeFile = fileName;
    loadActiveFileIntoEditor();
    renderFileTabs();
    const lines = (el.editor.value || "").split("\n");
    let pos = 0;
    for (let i = 0; i < Math.min(lineNo - 1, lines.length); i++) pos += lines[i].length + 1;
    el.editor.focus();
    el.editor.setSelectionRange(pos, pos);
    el.editor.scrollTop = Math.max(0, (lineNo - 5) * 19);
    syncEditorScroll();
  }

  function openSearchReplaceModal() {
    if (!state.currentProject) return;
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    box.innerHTML =
      '<input id="sr-find" class="field-input" placeholder="Найти текст..." />' +
      '<input id="sr-rep" class="field-input" placeholder="Заменить на..." />' +
      '<div class="form-row-2"><button id="sr-go" class="btn-blue btn-sm">Найти</button><button id="sr-all" class="btn-flat btn-sm">Заменить всё</button></div>' +
      '<div id="sr-res" style="display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto;"></div>';
    openModal("Поиск и замена по проекту", box);
    const runFind = () => {
      const q = box.querySelector("#sr-find").value;
      const resBox = box.querySelector("#sr-res");
      resBox.innerHTML = "";
      if (!q) return;
      const files = state.currentProject.files || {};
      let total = 0;
      Object.keys(files).sort().forEach(function (fn) {
        const lines = String(files[fn] || "").split("\n");
        lines.forEach(function (ln, idx) {
          if (ln.toLowerCase().indexOf(q.toLowerCase()) !== -1) {
            total++;
            const hit = document.createElement("div");
            hit.className = "search-hit";
            hit.textContent = fn + ":" + (idx + 1) + " — " + ln.trim().slice(0, 70);
            hit.onclick = function () { closeModal(); jumpToFileLine(fn, idx + 1); };
            resBox.appendChild(hit);
          }
        });
      });
      if (!total) resBox.innerHTML = '<div class="row-sub">Совпадений не найдено.</div>';
    };
    box.querySelector("#sr-go").onclick = runFind;
    box.querySelector("#sr-all").onclick = function () {
      const q = box.querySelector("#sr-find").value;
      const rep = box.querySelector("#sr-rep").value;
      if (!q) return;
      const files = state.currentProject.files || {};
      let count = 0;
      Object.keys(files).forEach(function (fn) {
        const orig = String(files[fn] || "");
        const parts = orig.split(q);
        if (parts.length > 1) {
          count += parts.length - 1;
          const updated = parts.join(rep);
          files[fn] = updated;
          callNativeJson("saveScriptFile", [state.currentId, fn, updated], { ok: false });
        }
      });
      loadActiveFileIntoEditor();
      runFind();
      showToast("Заменено вхождений: " + count);
    };
  }

  function openLabelJumpModal() {
    if (!state.currentProject) return;
    const files = state.currentProject.files || {};
    const list = [];
    Object.keys(files).sort().forEach(function (fn) {
      if (!fn.endsWith(".rpy")) return;
      String(files[fn] || "").split("\n").forEach(function (ln, idx) {
        const m = ln.trim().match(/^(?:метка|label)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF.]*)\s*:/);
        if (m) list.push({ name: m[1], file: fn, line: idx + 1 });
      });
    });
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    if (!list.length) {
      box.innerHTML = '<div class="row-sub">Меток в проекте пока нет.</div>';
    } else {
      list.forEach(function (item) {
        const b = document.createElement("button");
        b.className = "search-hit";
        b.style.textAlign = "left";
        b.textContent = item.name + "   (" + item.file + ":" + item.line + ")";
        b.onclick = function () { closeModal(); jumpToFileLine(item.file, item.line); };
        box.appendChild(b);
      });
    }
    openModal("Перейти к метке", box);
  }

  function openFlowMapModal() {
    if (!state.currentProject) return;
    const files = state.currentProject.files || {};
    const nodes = [];
    const nodeMap = {};
    const edges = [];
    Object.keys(files).sort().forEach(function (fn) {
      if (!fn.endsWith(".rpy")) return;
      let cur = null;
      String(files[fn] || "").split("\n").forEach(function (raw, idx) {
        const t = raw.trim();
        const ml = t.match(/^(?:метка|label)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF.]*)\s*:/);
        if (ml) {
          cur = { name: ml[1], file: fn, line: idx + 1, out: [], hasReturn: false, isStart: (ml[1] === "старт" || ml[1] === "start") };
          nodes.push(cur);
          nodeMap[ml[1]] = cur;
        } else if (cur) {
          const mj = t.match(/^(?:перейти|jump|вызвать|call)\s+([A-Za-z_\u0400-\u04FF][A-Za-z0-9_\u0400-\u04FF.]*)/);
          if (mj && mj[1] !== "выражение" && mj[1] !== "expression" && mj[1] !== "экран" && mj[1] !== "screen") {
            cur.out.push(mj[1]);
            edges.push({ from: cur.name, to: mj[1] });
          } else if (/^(?:вернуть|return)\b/.test(t)) {
            cur.hasReturn = true;
          }
          const msj = t.match(/(?:Jump|Перейти|Call|Вызвать)\s*\(\s*["']([^"']+)["']/);
          if (msj) {
            cur.out.push(msj[1]);
            edges.push({ from: cur.name, to: msj[1] });
          }
        }
      });
    });

    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    if (!nodes.length) {
      box.innerHTML = '<div class="row-sub">Нет меток для построения карты.</div>';
      openModal("Карта веток (SVG)", box);
      return;
    }

    const incoming = {};
    edges.forEach(function (e) { incoming[e.to] = (incoming[e.to] || 0) + 1; });

    const cols = nodes.length > 10 ? 3 : 2;
    const nw = 148, nh = 42, gx = 28, gy = 28;
    const rows = Math.ceil(nodes.length / cols);
    const svgW = cols * nw + (cols + 1) * gx;
    const svgH = Math.max(160, rows * nh + (rows + 1) * gy);
    nodes.forEach(function (nd, i) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      nd.x = gx + col * (nw + gx);
      nd.y = gy + row * (nh + gy);
    });

    let svgParts = ['<svg width="' + svgW + '" height="' + svgH + '" viewBox="0 0 ' + svgW + " " + svgH + '" xmlns="http://www.w3.org/2000/svg">'];
    svgParts.push('<defs><marker id="arr" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="#006699"/></marker></defs>');
    edges.forEach(function (e) {
      const a = nodeMap[e.from], b = nodeMap[e.to];
      if (!a || !b) return;
      const x1 = a.x + nw / 2, y1 = a.y + nh;
      const x2 = b.x + nw / 2, y2 = b.y;
      svgParts.push('<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#006699" stroke-width="1.5" marker-end="url(#arr)" />');
    });
    nodes.forEach(function (nd) {
      const deadEnd = !nd.hasReturn && nd.out.length === 0;
      const brokenOut = nd.out.some(function (t) { return !nodeMap[t]; });
      const unreach = !nd.isStart && !incoming[nd.name];
      const stroke = brokenOut ? "#a82424" : (nd.isStart ? "#26602e" : (deadEnd ? "#c85a17" : "#006699"));
      const fill = unreach ? "#f3f3f3" : "#ffffff";
      svgParts.push(
        '<g class="flow-node" data-file="' + escapeHtml(nd.file) + '" data-line="' + nd.line + '">' +
        '<rect x="' + nd.x + '" y="' + nd.y + '" width="' + nw + '" height="' + nh + '" rx="3" fill="' + fill + '" stroke="' + stroke + '" stroke-width="2" />' +
        '<text x="' + (nd.x + nw / 2) + '" y="' + (nd.y + 18) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#222">' + escapeHtml(nd.name.slice(0, 18)) + "</text>" +
        '<text x="' + (nd.x + nw / 2) + '" y="' + (nd.y + 33) + '" text-anchor="middle" font-size="9.5" fill="#666">' + (brokenOut ? "битая ссылка" : (deadEnd ? "тупик" : (unreach ? "нет входа" : nd.file))) + "</text>" +
        "</g>"
      );
    });
    svgParts.push("</svg>");

    const wrap = document.createElement("div");
    wrap.className = "flow-svg-wrap";
    wrap.innerHTML = svgParts.join("");
    wrap.querySelectorAll(".flow-node").forEach(function (g) {
      g.addEventListener("click", function () {
        const fn = g.getAttribute("data-file");
        const ln = parseInt(g.getAttribute("data-line"), 10) || 1;
        closeModal();
        switchTab("code");
        jumpToFileLine(fn, ln);
      });
    });
    const legend = document.createElement("div");
    legend.className = "row-sub";
    legend.textContent = "Зелёная рамка: старт • Синяя: норма • Оранжевая: тупик • Красная: битый переход. Нажмите узел для перехода.";
    box.appendChild(legend);
    box.appendChild(wrap);
    openModal("Карта веток (SVG)", box);
  }

  function openStagingModal(targetCtx) {
    if (!state.currentProject) return;
    const imgs = (state.currentProject.media || []).filter(function (m) { return m.startsWith("images/"); });
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    const opts = imgs.map(function (m) { return '<option value="' + escapeHtml(m) + '">' + escapeHtml(m) + "</option>"; }).join("");
    box.innerHTML =
      '<div class="form-row-2"><select id="stg-bg" class="field-input">' + opts + '</select><select id="stg-spr" class="field-input"><option value="">(выберите спрайт)</option>' + opts + '</select></div>' +
      '<div class="stage-box" id="stg-box"><img class="bg" id="stg-bg-img" alt="" /><img class="spr" id="stg-spr-img" alt="" style="left:50%;transform:translateX(-50%) scale(1);" /></div>' +
      '<div class="form-row-2"><label class="field"><span>Масштаб</span><input id="stg-zoom" type="range" min="0.3" max="2.5" step="0.05" value="1" /></label><label class="field"><span>Прозрачность</span><input id="stg-alpha" type="range" min="0.05" max="1" step="0.05" value="1" /></label></div>' +
      '<div class="form-row-2"><label class="field"><span>Поворот (°)</span><input id="stg-rot" type="range" min="-180" max="180" step="1" value="0" /></label><label class="field"><span>Размытие (px)</span><input id="stg-blur" type="range" min="0" max="20" step="1" value="0" /></label></div>' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:12px;"><input id="stg-flip" type="checkbox" /> Отразить спрайт по горизонтали (xflip)</label>' +
      '<div class="form-row-2"><button id="stg-ins-show" class="btn-blue btn-sm">' + (targetCtx ? "Применить к блоку" : "Вставить «показать»") + '</button><button id="stg-ins-tr" class="btn-flat btn-sm">Вставить ATL</button></div>';
    openModal("Расстановка спрайтов (16:9)", box);

    const bgSel = box.querySelector("#stg-bg");
    const sprSel = box.querySelector("#stg-spr");
    const bgImg = box.querySelector("#stg-bg-img");
    const sprImg = box.querySelector("#stg-spr-img");
    const zoomIn = box.querySelector("#stg-zoom");
    const alphaIn = box.querySelector("#stg-alpha");
    const rotIn = box.querySelector("#stg-rot");
    const blurIn = box.querySelector("#stg-blur");
    const flipIn = box.querySelector("#stg-flip");
    const stgBox = box.querySelector("#stg-box");
    if (targetCtx && targetCtx.block) {
      const bp = targetCtx.block.props || {};
      if (targetCtx.block.type === "scene" && bp.image) bgSel.value = bp.image;
      if (targetCtx.block.type === "show" && bp.image) sprSel.value = bp.image;
      if (bp.zoom) zoomIn.value = bp.zoom;
      if (bp.alpha) alphaIn.value = bp.alpha;
      if (bp.rotate) rotIn.value = bp.rotate;
      if (bp.blur) blurIn.value = bp.blur;
      if (bp.xflip) flipIn.checked = true;
    }
    let xPct = 50;
    let yPct = 0;

    const refresh = () => {
      const base = "/__preview/" + encodeURIComponent(state.currentId) + "/";
      bgImg.src = bgSel.value ? (base + bgSel.value) : "";
      sprImg.src = sprSel.value ? (base + sprSel.value) : "";
      sprImg.style.display = sprSel.value ? "block" : "none";
      sprImg.style.left = xPct + "%";
      sprImg.style.bottom = yPct + "%";
      const sx = flipIn.checked ? -parseFloat(zoomIn.value) : parseFloat(zoomIn.value);
      const sy = parseFloat(zoomIn.value);
      sprImg.style.opacity = alphaIn.value;
      sprImg.style.filter = parseFloat(blurIn.value) > 0 ? ("blur(" + blurIn.value + "px)") : "none";
      sprImg.style.transform = "translateX(-50%) scale(" + sx + ", " + sy + ") rotate(" + rotIn.value + "deg)";
      if (targetCtx && targetCtx.block && targetCtx.block.type === "scene") {
        bgImg.style.filter = parseFloat(blurIn.value) > 0 ? ("blur(" + blurIn.value + "px)") : "none";
        bgImg.style.opacity = alphaIn.value;
        bgImg.style.transform = "scale(" + sx + ", " + sy + ") rotate(" + rotIn.value + "deg)";
      }
    };
    bgSel.onchange = refresh; sprSel.onchange = refresh; zoomIn.oninput = refresh; alphaIn.oninput = refresh;
    rotIn.oninput = refresh; blurIn.oninput = refresh; flipIn.onchange = refresh;
    refresh();

    let dragging = false;
    let pinchStart = 0;
    let zoomStart = 1;
    stgBox.addEventListener("touchstart", function (e) {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStart = Math.hypot(dx, dy);
        zoomStart = parseFloat(zoomIn.value) || 1;
      }
    }, { passive: true });
    stgBox.addEventListener("touchmove", function (e) {
      if (e.touches.length === 2 && pinchStart > 10) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        zoomIn.value = Math.max(0.4, Math.min(1.8, zoomStart * (dist / pinchStart))).toFixed(2);
        refresh();
      }
    }, { passive: true });
    stgBox.addEventListener("pointerdown", function (e) { if (sprSel.value) { dragging = true; e.preventDefault(); } });
    stgBox.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      const rect = stgBox.getBoundingClientRect();
      xPct = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
      yPct = Math.max(-30, Math.min(60, Math.round(((rect.bottom - e.clientY) / rect.height) * 60) - 10));
      refresh();
    });
    window.addEventListener("pointerup", function () { dragging = false; });

    box.querySelector("#stg-ins-show").onclick = function () {
      const posWord = xPct < 33 ? "слева" : (xPct > 66 ? "справа" : "центр");
      const zVal = zoomIn.value === "1" ? "" : zoomIn.value;
      const aVal = alphaIn.value === "1" ? "" : alphaIn.value;
      const rVal = rotIn.value === "0" ? "" : rotIn.value;
      const bVal = blurIn.value === "0" ? "" : blurIn.value;
      if (targetCtx && typeof targetCtx.onApply === "function") {
        const patch = { zoom: zVal, alpha: aVal, rotate: rVal, blur: bVal, xflip: flipIn.checked };
        if (targetCtx.block.type === "scene") {
          patch.image = bgSel.value;
        } else {
          patch.image = sprSel.value || targetCtx.block.props.image;
          patch.pos = posWord;
          patch.yoffset = yPct !== 0 ? (Math.round(-yPct * 3) + "px") : "";
        }
        closeModal();
        targetCtx.onApply(patch);
        return;
      }
      if (!sprSel.value) { showToast("Выберите спрайт"); return; }
      let line = 'показать "' + sprSel.value + '" в ' + posWord;
      if (zVal) line += " масштаб " + zVal;
      if (aVal) line += " прозрачность " + aVal;
      if (rVal) line += " поворот " + rVal;
      if (bVal) line += " размытие " + bVal;
      if (flipIn.checked) line += " отразить_x";
      line += " с растворение\n";
      switchTab("code");
      insertSnippet(line, 0);
      closeModal();
    };
    box.querySelector("#stg-ins-tr").onclick = function () {
      const xal = (xPct / 100).toFixed(2);
      const yoff = Math.round(-yPct * 3);
      const code = "трансформация поз_" + Math.round(xPct) + "_" + Math.round(yPct) + ":\n    xвыравнивание " + xal + "\n    смещение_y " + yoff + "\n    масштаб " + zoomIn.value + "\n    прозрачность " + alphaIn.value + "\n";
      switchTab("code");
      insertSnippet(code, 0);
      closeModal();
    };
  }

  function openDialogueComposerModal() {
    if (!state.currentProject) return;
    const chars = (state.lintInfo && state.lintInfo.characters) || {};
    const charOpts = ['<option value="">Рассказчик (без имени)</option>'].concat(
      Object.keys(chars).map(function (k) {
        return '<option value="' + escapeHtml(k) + '">' + escapeHtml(k + " — " + (chars[k].name || k)) + "</option>";
      })
    ).join("");
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    box.innerHTML =
      '<label class="field"><span>Персонаж</span><select id="qd-who" class="field-input">' + charOpts + '</select></label>' +
      '<label class="field"><span>Текст реплики</span><textarea id="qd-text" class="field-input" style="min-height:80px;padding:8px;" placeholder="Текст без кавычек..."></textarea></label>' +
      '<button id="qd-add" class="btn-blue btn-sm">+ Добавить строку в скрипт</button>';
    openModal("Быстрый ввод диалогов", box);
    box.querySelector("#qd-add").onclick = function () {
      const who = box.querySelector("#qd-who").value;
      const txt = box.querySelector("#qd-text").value.trim().replace(/"/g, '\\"');
      if (!txt) return;
      const line = (who ? (who + " ") : "") + '"' + txt + '"\n';
      closeModal();
      switchTab("code");
      insertSnippet(line, 0);
    };
  }

  function openReplModal() {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    box.innerHTML =
      '<div id="repl-out" class="repl-out">Мини-REPL CPython (доступны ваши .py модули).\nНапример: импорт helpers; helpers.bonus_score(16)</div>' +
      '<div style="display:flex;gap:6px;"><input id="repl-in" class="field-input" placeholder="Введите Python-выражение или код..." /><button id="repl-run" class="btn-blue btn-sm">Пуск</button></div>';
    openModal("Песочница CPython REPL", box);
    const out = box.querySelector("#repl-out");
    const inp = box.querySelector("#repl-in");
    const run = () => {
      const code = inp.value.trim();
      if (!code) return;
      out.textContent += "\n>>> " + code + "\n";
      inp.value = "";
      if (Native && typeof Native.pyRepl === "function") {
        const res = callNativeJson("pyRepl", [state.currentId || "repl", code], { ok: false });
        if (res && res.ok) {
          if (res.stdout) out.textContent += res.stdout;
          if (res.hasValue) out.textContent += res.valueRepr + "\n";
        } else {
          out.textContent += "ОШИБКА: " + ((res && res.error) || "CPython недоступен") + "\n";
        }
      } else {
        out.textContent += "CPython недоступен в веб-режиме.\n";
      }
      out.scrollTop = out.scrollHeight;
    };
    box.querySelector("#repl-run").onclick = run;
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); run(); } });
  }


  function applyEditorFontSize(sz) {
    state.edFontSize = Math.max(10, Math.min(20, Number(sz) || 13));
    document.documentElement.style.setProperty("--ed-font-size", state.edFontSize + "px");
    try { localStorage.setItem("rnpk_ed_font_size", String(state.edFontSize)); } catch (_) {}
    renderHighlightAndLines();
  }

  function nudgeCursor(delta) {
    const ta = el.editor;
    if (!ta) return;
    const p = Math.max(0, Math.min(ta.value.length, (ta.selectionStart || 0) + delta));
    ta.focus();
    ta.setSelectionRange(p, p);
    renderHighlightAndLines();
  }

  function shiftSelectedIndent(delta) {
    const ta = el.editor;
    if (!ta) return;
    const val = ta.value;
    const s = ta.selectionStart || 0;
    const e = ta.selectionEnd || 0;
    const lStart = val.lastIndexOf("\n", s - 1) + 1;
    let lEnd = val.indexOf("\n", e);
    if (lEnd === -1) lEnd = val.length;
    const chunk = val.slice(lStart, lEnd).split("\n");
    pushUndo(val);
    const updated = chunk.map(function (ln) {
      if (delta > 0) return "    " + ln;
      return ln.replace(/^ {1,4}/, "");
    }).join("\n");
    ta.value = val.slice(0, lStart) + updated + val.slice(lEnd);
    ta.focus();
    ta.setSelectionRange(lStart, lStart + updated.length);
    state._prevEditorVal = ta.value;
    pushUndo(ta.value);
    renderHighlightAndLines();
    scheduleSave();
    runLint();
  }

  function autoFormatCodeText(raw, isPy) {
    const lines = String(raw || "").replace(/\r\n/g, "\n").replace(/\t/g, "    ").split("\n");
    const out = [];
    let indent = 0;
    const dedentRe = /^(?:else|elif|except|finally|иначе|иначеесли|кроме|наконец)\b.*:/;
    const topResetRe = isPy ? /^(?:$)/ : /^(?:метка|label|определить|define|по_умолчанию|default|картинка|image|экран|screen|трансформация|transform|слой_картинка|layeredimage|инит|init|перевод|translate)\b/;
    const closeLineRe = /^(?:вернуть|return|прервать|break|пропустить_шаг|continue)\b/;

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) { out.push(""); continue; }
      if (trimmed.startsWith("#")) { out.push("    ".repeat(indent) + trimmed); continue; }
      if (!isPy && topResetRe.test(trimmed) && !trimmed.startsWith("иначе")) indent = 0;
      else if (dedentRe.test(trimmed)) indent = Math.max(0, indent - 1);
      out.push("    ".repeat(indent) + trimmed);
      if (trimmed.endsWith(":") && !trimmed.startsWith("#")) indent++;
      else if (isPy && closeLineRe.test(trimmed) && indent > 0) indent = Math.max(0, indent - 1);
    }
    return out.join("\n");
  }

  function formatActiveFile() {
    if (!el.editor) return;
    const isPy = state.activeFile && state.activeFile.endsWith(".py");
    pushUndo(el.editor.value);
    const formatted = autoFormatCodeText(el.editor.value, isPy);
    el.editor.value = formatted;
    state._prevEditorVal = formatted;
    pushUndo(formatted);
    renderHighlightAndLines();
    scheduleSave();
    runLint();
    showToast("Отступы выровнены");
  }

  function openGotoLineModal() {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    box.innerHTML = '<input id="gtl-num" type="number" min="1" class="field-input" placeholder="Номер строки..." /><button id="gtl-ok" class="btn-blue btn-sm">Перейти</button>';
    openModal("Перейти к строке", box);
    const go = () => {
      const ln = parseInt(box.querySelector("#gtl-num").value, 10) || 1;
      closeModal();
      jumpToFileLine(state.activeFile, ln);
    };
    box.querySelector("#gtl-ok").onclick = go;
    box.querySelector("#gtl-num").addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
  }

  function openSnapshotsModal() {
    if (!state.currentId) return;
    const list = callNativeJson("listSnapshots", [state.currentId], []);
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    if (!list.length) {
      box.innerHTML = '<div class="row-sub">Автоматических снимков пока нет. Они создаются при каждом сохранении изменённого файла.</div>';
    } else {
      list.forEach(function (s) {
        const dt = new Date(s.timestamp || 0).toLocaleString("ru-RU");
        const row = document.createElement("div");
        row.className = "search-hit";
        row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;";
        row.innerHTML = '<span>' + escapeHtml(s.file) + ' • ' + escapeHtml(dt) + ' (' + fmtBytes(s.sizeBytes) + ')</span><button class="btn-flat btn-sm">Откат</button>';
        row.querySelector("button").onclick = function () {
          const res = callNativeJson("restoreSnapshot", [state.currentId, s.snapId], { ok: false });
          if (res.ok && res.restored) {
            closeModal();
            openProject(state.currentId, true, "code");
            showToast("Восстановлен снимок " + s.file);
          } else showToast("Не удалось восстановить снимок");
        };
        box.appendChild(row);
      });
    }
    openModal("Снимки кода (последние 15)", box);
  }

  function openWebpCompressModal(rel, url) {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:9px;";
    box.innerHTML =
      '<div class="row-sub">Файл: <strong>' + escapeHtml(rel) + '</strong></div>' +
      '<label class="field"><span>Макс. ширина (px)</span><input id="wc-maxw" type="number" value="1280" min="128" max="2560" /></label>' +
      '<label class="field"><span>Качество WebP (0.3 – 0.95)</span><input id="wc-q" type="range" min="0.3" max="0.95" step="0.05" value="0.82" /></label>' +
      '<button id="wc-go" class="btn-blue btn-sm">Сжать и сохранить .webp</button>';
    openModal("Сжатие изображения в WebP", box);
    box.querySelector("#wc-go").onclick = function () {
      const maxW = parseInt(box.querySelector("#wc-maxw").value, 10) || 1280;
      const q = parseFloat(box.querySelector("#wc-q").value) || 0.82;
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () {
        const scale = Math.min(1, maxW / im.naturalWidth);
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(im.naturalWidth * scale));
        cv.height = Math.max(1, Math.round(im.naturalHeight * scale));
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        const dataUrl = cv.toDataURL("image/webp", q);
        const newName = rel.split("/").pop().replace(/\.[^.]+$/, "") + ".webp";
        const res = callNativeJson("saveMediaBase64", [state.currentId, "images", newName, dataUrl], { ok: false });
        if (res.ok) {
          closeModal(); openProject(state.currentId, false); renderAssets(); showToast("Сохранено: " + res.path);
        } else showToast(res.error || "Ошибка сохранения");
      };
      im.onerror = function () { showToast("Не удалось загрузить изображение"); };
      im.src = url;
    };
  }

  function openSpriteSliceModal(rel, url) {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:9px;";
    const defBase = rel.split("/").pop().replace(/\.[^.]+$/, "");
    box.innerHTML =
      '<div class="row-sub">Нарезка <strong>' + escapeHtml(rel) + '</strong> по сетке</div>' +
      '<div class="form-row-2"><label class="field"><span>Столбцов</span><input id="sl-cols" type="number" min="1" max="12" value="2" /></label><label class="field"><span>Строк</span><input id="sl-rows" type="number" min="1" max="12" value="2" /></label></div>' +
      '<label class="field"><span>Префикс имён</span><input id="sl-pref" class="field-input" value="' + escapeHtml(defBase) + '_f" /></label>' +
      '<button id="sl-go" class="btn-blue btn-sm">Нарезать в images/</button>';
    openModal("Нарезка спрайт-листа", box);
    box.querySelector("#sl-go").onclick = function () {
      const cols = Math.max(1, parseInt(box.querySelector("#sl-cols").value, 10) || 1);
      const rows = Math.max(1, parseInt(box.querySelector("#sl-rows").value, 10) || 1);
      const pref = box.querySelector("#sl-pref").value.trim() || "frame_";
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () {
        const cw = Math.floor(im.naturalWidth / cols);
        const ch = Math.floor(im.naturalHeight / rows);
        let saved = 0;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cv = document.createElement("canvas");
            cv.width = cw; cv.height = ch;
            cv.getContext("2d").drawImage(im, c * cw, r * ch, cw, ch, 0, 0, cw, ch);
            const pngUrl = cv.toDataURL("image/png");
            const outName = pref + "_" + r + "_" + c + ".png";
            const res = callNativeJson("saveMediaBase64", [state.currentId, "images", outName, pngUrl], { ok: false });
            if (res.ok) saved++;
          }
        }
        closeModal(); openProject(state.currentId, false); renderAssets(); showToast("Сохранено кадров: " + saved);
      };
      im.onerror = function () { showToast("Ошибка чтения спрайт-листа"); };
      im.src = url;
    };
  }

  // -------------------- Bind Events --------------------
  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      btn.onclick = function () { switchTab(btn.getAttribute("data-tab")); };
    });

    el.btnTheme.onclick = function () { applyTheme(state.theme === "dark" ? "light" : "dark"); };
    if (el.btnModeBlocks) el.btnModeBlocks.onclick = function () { setEditorMode("blocks"); };
    if (el.btnModeCode) el.btnModeCode.onclick = function () { setEditorMode("code"); };
    el.btnNewProject.onclick = openNewProjectModal;
    el.btnTopRun.onclick = function () {
      if (!state.currentId) return;
      switchTab("player");
      loadPreview(true, "");
    };

    document.querySelectorAll(".action-row[data-act]").forEach(function (btn) {
      btn.onclick = function () {
        if (!state.currentId) return;
        const a = btn.getAttribute("data-act");
        if (a === "open-blocks") { setEditorMode("blocks", true); openFileAndEdit("script.rpy"); }
        else if (a === "open-script") { setEditorMode("code", true); openFileAndEdit("script.rpy"); }
        else if (a === "open-options") openFileAndEdit("options.rpy");
        else if (a === "open-gui") openFileAndEdit("gui.rpy");
        else if (a === "open-assets") switchTab("assets");
        else if (a === "flow-map") openFlowMapModal();
        else if (a === "snapshots") openSnapshotsModal();
        else if (a === "duplicate") {
          const dup = callNativeJson("duplicateProject", [state.currentId], { ok: false });
          if (dup.ok && dup.project) { loadProjects(); openProject(dup.project.id, false); showToast("Копия создана"); }
          else showToast(dup.error || "Ошибка копирования");
        }
        else if (a === "lint") showLintModal();
        else if (a === "build") switchTab("export");
        else if (a === "launch") { switchTab("player"); loadPreview(true, ""); }
      };
    });

    $("btn-delete-current").onclick = function () {
      if (!state.currentId || !state.currentProject) return;
      const pid = state.currentId;
      const title = state.currentProject.meta.title || pid;
      confirmAction("Удалить проект?", "Проект «" + title + "» будет удалён безвозвратно.", function () {
        callNativeJson("deleteProject", [pid], { ok: false });
        state.currentId = null;
        state.currentProject = null;
        el.tbName.textContent = "RenPocket";
        el.tbSave.textContent = "Ren'Py на русском";
        loadProjects();
        showToast("Проект удалён");
      });
    };

    $("modal-close").onclick = closeModal;
    el.modal.onclick = function (e) { if (e.target === el.modal) closeModal(); };

    // Editor + Autocomplete events
    el.editor.addEventListener("input", function (ev) {
      const ta = el.editor;
      const cur = ta.value;
      const prev = state._prevEditorVal || "";
      const pos = ta.selectionStart || 0;

      if (ev && (ev.inputType === "insertLineBreak" || (cur.length === prev.length + 1 && cur[pos - 1] === "\n"))) {
        const lineEnd = pos - 1;
        const lineStart = cur.lastIndexOf("\n", lineEnd - 1) + 1;
        const prevLine = cur.slice(lineStart, lineEnd);
        const im = prevLine.match(/^ */);
        let indent = im ? im[0] : "";
        if (prevLine.trimEnd().endsWith(":")) indent += "    ";
        if (indent) {
          ta.value = cur.slice(0, pos) + indent + cur.slice(pos);
          ta.setSelectionRange(pos + indent.length, pos + indent.length);
        }
      } else if (ev && ev.data === ":" && pos >= 2) {
        const lStart = cur.lastIndexOf("\n", pos - 1) + 1;
        const lineNow = cur.slice(lStart, pos);
        const mDed = lineNow.match(/^( {4,})((?:else|elif\s+.*|except.*|finally|иначе|иначеесли\s+.*|кроме.*|наконец):)$/);
        if (mDed) {
          const replaced = mDed[1].slice(4) + mDed[2];
          ta.value = cur.slice(0, lStart) + replaced + cur.slice(pos);
          ta.setSelectionRange(lStart + replaced.length, lStart + replaced.length);
        }
      } else if (state.autoPair && ev && ev.data && ev.data.length === 1 && pos === ta.selectionEnd) {
        const pairs = { '"': '"', "'": "'", "(": ")", "[": "]", "{": "}" };
        const closeCh = pairs[ev.data];
        if (closeCh && cur[pos] !== closeCh) {
          ta.value = cur.slice(0, pos) + closeCh + cur.slice(pos);
          ta.setSelectionRange(pos, pos);
        }
      }

      state._prevEditorVal = ta.value;
      pushUndo(ta.value);
      renderHighlightAndLines();
      scheduleSave();
      runLint();
      computeAutocomplete(false);
    });
    el.editor.addEventListener("scroll", syncEditorScroll);
    el.editor.addEventListener("click", function () { if (state.acOpen) computeAutocomplete(false); });
    el.editor.addEventListener("keydown", function (e) {
      if (state.acOpen && state.acItems.length) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          state.acIndex = (state.acIndex + 1) % state.acItems.length;
          renderAcPopup(el.acContextLabel.textContent);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          state.acIndex = (state.acIndex - 1 + state.acItems.length) % state.acItems.length;
          renderAcPopup(el.acContextLabel.textContent);
          return;
        }
        if (e.key === "Tab" || e.key === "Enter") {
          e.preventDefault();
          acceptAcItem(state.acIndex);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          closeAc();
          return;
        }
      }
      if (e.key === "Backspace" && el.editor.selectionStart === el.editor.selectionEnd) {
        const ta = el.editor;
        const p = ta.selectionStart || 0;
        const lStart = ta.value.lastIndexOf("\n", p - 1) + 1;
        const beforeC = ta.value.slice(lStart, p);
        if (beforeC.length >= 4 && /^ +$/.test(beforeC) && beforeC.length % 4 === 0) {
          e.preventDefault();
          ta.value = ta.value.slice(0, p - 4) + ta.value.slice(p);
          ta.setSelectionRange(p - 4, p - 4);
          state._prevEditorVal = ta.value;
          pushUndo(ta.value); renderHighlightAndLines(); scheduleSave();
          return;
        }
      }
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) {
        const ta = el.editor;
        const pos = ta.selectionStart || 0;
        const lStart = ta.value.lastIndexOf("\n", pos - 1) + 1;
        const curLine = ta.value.slice(lStart, pos);
        const indentMatch = curLine.match(/^ */);
        const curIndent = indentMatch ? indentMatch[0] : "";
        const extra = curLine.trimEnd().endsWith(":") ? "    " : "";
        if (curIndent || extra) {
          e.preventDefault();
          insertSnippet("\n" + curIndent + extra, 0);
          return;
        }
      }
      if (e.key === " " && e.ctrlKey) {
        e.preventDefault();
        computeAutocomplete(true);
      }
    });
    window.addEventListener("resize", renderHighlightAndLines);

    $("ac-close").onclick = closeAc;
    $("btn-ac-toggle").onclick = function () {
      if (state.acOpen) closeAc();
      else { el.editor.focus(); computeAutocomplete(true); }
    };

    el.btnLangHint.onclick = function () {
      state.langHintMode = state.langHintMode === "ru" ? "both" : "ru";
      el.btnLangHint.textContent = state.langHintMode === "ru" ? "RU" : "RU+EN";
      if (state.acOpen) computeAutocomplete(true);
      showToast(state.langHintMode === "ru" ? "Подсказки: только русские команды" : "Подсказки: русские и английские");
    };

    el.btnWrap.onclick = function () {
      state.wrapOn = !state.wrapOn;
      el.editorShell.classList.toggle("wrap-on", state.wrapOn);
      el.editorShell.classList.toggle("wrap-off", !state.wrapOn);
      el.editor.setAttribute("wrap", state.wrapOn ? "soft" : "off");
      el.btnWrap.classList.toggle("active", state.wrapOn);
      renderHighlightAndLines();
    };

    $("btn-undo").onclick = doUndo;
    $("btn-redo").onclick = doRedo;

    $("btn-add-file").onclick = function () {
      const box = document.createElement("div");
      box.style.cssText = "display:flex;flex-direction:column;gap:10px;";
      box.innerHTML = '<input id="nf-name" class="field-input" placeholder="глава2.rpy или helpers.py" /><button id="nf-ok" class="btn-blue">Создать</button>';
      openModal("Новый файл (.rpy / .py)", box);
      box.querySelector("#nf-ok").onclick = function () {
        let name = box.querySelector("#nf-name").value.trim();
        if (!name) return;
        if (!name.endsWith(".rpy") && !name.endsWith(".py")) name += ".rpy";
        const stem = name.replace(/\.(rpy|py)$/, "").replace(/[^A-Za-z0-9_\u0400-\u04FF]/g, "_");
        const starter = name.endsWith(".py")
          ? ("# Модуль Python: импорт " + stem + "\n\ndef hello(name):\n    return f\"Привет, {name}!\"\n")
          : ("метка " + stem + ":\n    \"Новая сцена.\"\n    вернуть\n");
        callNativeJson("saveScriptFile", [state.currentId, name, starter], { ok: false });
        closeModal();
        openProject(state.currentId, false);
        state.activeFile = name;
        loadActiveFileIntoEditor();
        renderFileTabs();
      };
    };

    $("btn-rename-file").onclick = function () {
      if (state.activeFile === "script.rpy") { showToast("Главный script.rpy переименовывать нельзя"); return; }
      const box = document.createElement("div");
      box.style.cssText = "display:flex;flex-direction:column;gap:10px;";
      box.innerHTML = '<input id="rf-name" class="field-input" value="' + escapeHtml(state.activeFile) + '" /><button id="rf-ok" class="btn-blue">Переименовать</button>';
      openModal("Переименовать файл", box);
      box.querySelector("#rf-ok").onclick = function () {
        let nn = box.querySelector("#rf-name").value.trim();
        if (!nn) return;
        if (!nn.endsWith(".rpy") && !nn.endsWith(".py")) nn += ".rpy";
        const res = callNativeJson("renameScriptFile", [state.currentId, state.activeFile, nn], { ok: false });
        if (res.ok && res.renamed) {
          closeModal();
          openProject(state.currentId, false);
          state.activeFile = nn;
          loadActiveFileIntoEditor();
          renderFileTabs();
        } else showToast("Не удалось переименовать");
      };
    };

    $("btn-delete-file").onclick = function () {
      if (state.activeFile === "script.rpy") { showToast("Главный script.rpy удалить нельзя"); return; }
      confirmAction("Удалить файл?", "Удалить «" + state.activeFile + "»?", function () {
        callNativeJson("deleteScriptFile", [state.currentId, state.activeFile], { ok: false });
        openProject(state.currentId, false);
        state.activeFile = "script.rpy";
        loadActiveFileIntoEditor();
        renderFileTabs();
      });
    };

    el.btnLintDetails.onclick = showLintModal;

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
      if (lbl) showToast("Запуск: метка " + lbl);
    };

    $("btn-pick-icon").onclick = function () { Native && Native.pickIcon(state.currentId); };
    $("btn-import-img").onclick = function () { Native && Native.pickMedia(state.currentId, false); };
    $("btn-import-audio").onclick = function () { Native && Native.pickMedia(state.currentId, true); };
    document.querySelectorAll(".ftab[data-filter]").forEach(function (ch) {
      ch.onclick = function () {
        state.assetFilter = ch.getAttribute("data-filter");
        document.querySelectorAll(".ftab[data-filter]").forEach(function (c) { c.classList.remove("active"); });
        ch.classList.add("active");
        renderAssets();
      };
    });

    $("btn-preview-start").onclick = function () { loadPreview(true); };
    $("btn-preview-reload").onclick = function () { loadPreview(false); };
    $("btn-preview-full").onclick = function () { el.previewWrap.classList.toggle("fullscreen"); };

    $("btn-save-meta").onclick = saveMeta;
    $("btn-refresh-exports").onclick = refreshExportsHistory;
    document.querySelectorAll("[data-export]").forEach(function (btn) {
      btn.onclick = function () { startExport(btn.getAttribute("data-export")); };
    });

    $("btn-dl-runtime").onclick = function () {
      const name = $("rt-dl-name").value;
      const url = $("rt-dl-url").value.trim();
      if (!url) { showToast("Вставьте HTTPS-ссылку"); return; }
      Native && Native.downloadRuntime(name, url);
    };


    $("btn-import-project-zip").onclick = function () { Native && Native.importProjectZip(); };
    $("btn-import-project-zip-2").onclick = function () { Native && Native.importProjectZip(); };
    $("btn-search-all").onclick = openSearchReplaceModal;
    $("btn-label-jump").onclick = openLabelJumpModal;
    $("btn-flow-map").onclick = openFlowMapModal;
    $("btn-staging").onclick = openStagingModal;
    $("btn-dialogue-quick").onclick = openDialogueComposerModal;
    $("btn-open-repl").onclick = openReplModal;
    $("btn-import-font").onclick = function () { Native && Native.pickAsset(state.currentId, "font"); };
    $("btn-import-video").onclick = function () { Native && Native.pickAsset(state.currentId, "video"); };
    $("btn-export-key").onclick = function () { Native && Native.exportSigningKey(); };
    $("btn-import-key").onclick = function () { Native && Native.importSigningKey(); };

    $("btn-autopair").onclick = function () {
      state.autoPair = !state.autoPair;
      $("btn-autopair").classList.toggle("active", state.autoPair);
      showToast(state.autoPair ? "Автозакрытие скобок/кавычек: ВКЛ" : "Автозакрытие скобок/кавычек: ВЫКЛ");
    };
    $("btn-format-code").onclick = formatActiveFile;
    $("btn-smart-fmt").onclick = formatActiveFile;
    $("btn-goto-line").onclick = openGotoLineModal;
    $("btn-font-dec").onclick = function () { applyEditorFontSize(state.edFontSize - 1); };
    $("btn-font-inc").onclick = function () { applyEditorFontSize(state.edFontSize + 1); };
    $("btn-cur-left").onclick = function () { nudgeCursor(-1); };
    $("btn-cur-right").onclick = function () { nudgeCursor(1); };
    $("btn-indent-plus").onclick = function () { shiftSelectedIndent(4); };
    $("btn-indent-minus").onclick = function () { shiftSelectedIndent(-4); };
    $("btn-preview-aspect").onclick = function () {
      const on = el.previewWrap.classList.toggle("aspect-16x9");
      $("btn-preview-aspect").textContent = on ? "Заполн." : "16:9";
    };
    $("btn-import-p12").onclick = function () {
      const pw = ($("p12-pass") && $("p12-pass").value) || "";
      Native && Native.importPkcs12Keystore(pw);
    };
    $("btn-gh-pull").onclick = function () {
      if (!state.currentId) return;
      Native && Native.pullProjectFromGithub(
        state.currentId, $("gh-repo").value, $("gh-branch").value, $("gh-push-dir").value, $("gh-token").value
      );
    };

    $("btn-gh-push").onclick = function () {
      if (!state.currentId) return;
      flushPendingSave();
      const incM = Boolean($("gh-inc-media") && $("gh-inc-media").checked);
      Native && Native.pushProjectToGithub(
        state.currentId, $("gh-repo").value, $("gh-branch").value, $("gh-push-dir").value, $("gh-token").value, incM
      );
    };

    $("btn-cloud-dispatch").onclick = function () {
      Native && Native.triggerCloudBuild(
        $("gh-repo").value, $("gh-wf").value, $("gh-branch").value, $("gh-token").value
      );
    };
  }

  function init() {
    cacheDom();
    let savedTheme = "light";
    try { savedTheme = localStorage.getItem("rnpk_ui_theme") || "light"; } catch (_) {}
    applyTheme(savedTheme);
    try { const fsz = parseInt(localStorage.getItem("rnpk_ed_font_size"), 10); if (fsz >= 10 && fsz <= 20) applyEditorFontSize(fsz); } catch (_) {}
    bindEvents();
    const pyInfo = callNativeJson("getPythonInfo", [], { ok: false });
    const dot = $("tb-py-dot");
    if (pyInfo && pyInfo.ok && pyInfo.engine === "CPython") {
      el.tbSave.textContent = "CPython " + pyInfo.version + " активен";
      if (dot) dot.classList.add("ok");
    } else {
      el.tbSave.textContent = "JS-режим (веб)";
      if (dot) dot.classList.remove("ok");
    }
    if (window.RenPocketBlocks && window.RenPocketBlocks.UI) {
      window.RenPocketBlocks.UI.init({
        onCodeChange: function (newCode) {
          el.editor.value = newCode;
          state._prevEditorVal = newCode;
          pushUndo(newCode);
          scheduleSave();
          runLint();
        },
        getProjectContext: function () {
          const info = state.lintInfo || {};
          return {
            projectId: state.currentId || "",
            media: (state.currentProject && state.currentProject.media) || [],
            characters: info.characters || {},
            labels: info.labels || [],
            screens: info.screens || [],
            transforms: info.transforms || [],
            variables: info.variables || []
          };
        },
        runPreview: function (lbl) {
          flushPendingSave();
          switchTab("player");
          loadPreview(true, lbl || "");
          if (lbl) showToast("Запуск: метка " + lbl);
        },
        openStaging: openStagingModal,
        undo: doUndo,
        redo: doRedo,
        toast: showToast
      });
    }
    let savedMode = "blocks";
    try { savedMode = localStorage.getItem("rnpk_editor_mode") || "blocks"; } catch (_) {}
    setEditorMode(savedMode, true);
    loadProjects();
  }

  window.RenPocketIDE = { onNativeEvent: onNativeEvent, handleBack: handleBack };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
