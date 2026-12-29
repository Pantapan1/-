RenPocket Studio — мобильный движок визуальных новелл (синтаксис Ren'Py)
========================================================================

Архив полностью плоский: все файлы лежат в одном корневом уровне без папок.
GitHub Actions сам раскладывает их по Android/Gradle-модулям (:app и :player),
компилирует нативные C-раннеры для Linux и Windows (MinGW), собирает шаблон
player_template.apk и вшивает все 3 шаблона прямо внутрь RenPocket Studio APK.

ЧТО УМЕЕТ ПРИЛОЖЕНИЕ
--------------------
1. Многофайловый редактор .rpy с номерами строк, Undo/Redo, автосохранением,
   проверкой ошибок (линтер) и панелью сниппетов прямо над клавиатурой.
2. Поддержка синтаксиса Ren'Py:
   define Character / config.name / default / image / label / scene / show / hide
   / with (fade, dissolve, flash, vpunch, hpunch) / menu (с условиями if) /
   if / elif / else / $ переменные и выражения / jump / call / return /
   play music, sound, voice / stop / pause / centered / notify / [интерполяция] /
   теги {b} {i} {u} {s} {color=#...} {size=...} {nw}.
3. Живой предпросмотр прямо в приложении (с выбором стартовой метки и
   полноэкранным режимом), работающий через https://studio.local/__preview/...
   без CORS-блокировок и file://.
4. Менеджер ассетов: импорт картинок, аудио и иконки игры с телефона (SAF),
   вставка команд scene/show/play в один тап.
5. Офлайн-экспорт прямо ВНУТРИ приложения (без интернета и сторонних серверов):
   - Android APK: патчинг бинарного AndroidManifest.xml (AXML), подмена иконки,
     сохранение resources.arsc без сжатия с выравниванием 4 байта, подпись
     постоянным ключом RSA-2048 по схемам v1 + v2 + v3.
   - Windows .exe (x64): приклеивание архива RNPKDATA + футера к встроенному
     Win32/WinSock2-раннеру runner_win.exe.
   - Linux x86_64 (.zip): нативный бинарник (Unix-права 0755) + скрипт run.sh.
   - Web HTML5 (ZIP), одиночный .html (все медиафайлы встроены в data: URL)
     и исходный проект Ren'Py 8 (папка game/).
6. Дополнительно: обновление шаблонов по HTTPS и отправка workflow_dispatch
   в ваш репозиторий GitHub Actions.

КАК СОБРАТЬ APK RENPOCKET STUDIO С ТЕЛЕФОНА (БЕЗ ПК)
----------------------------------------------------
1. Создайте новый пустой репозиторий на GitHub (ветка main).
2. Распакуйте RenPocket-flat.zip и загрузите все файлы в корень репозитория
   (Add file -> Upload files).
3. GitHub Actions запускает сборку только из папки .github/workflows/:
   нажмите Add file -> Create new file, в поле имени введите:
   .github/workflows/build.yml
   вставьте содержимое файла build.yml из архива и нажмите Commit changes.
   (Файл build.yml в корне после этого можно удалить.)
4. Откройте вкладку Actions -> дождитесь зелёной галочки у Build RenPocket Studio.
5. Скачайте артефакт RenPocket-Studio-APK, распакуйте и установите app-debug.apk.

ЧЕСТНЫЕ ТЕХНИЧЕСКИЕ ОГРАНИЧЕНИЯ
-------------------------------
- Движок реализует основное подмножество Ren'Py (не полный CPython / ATL / screen
  language настольного Ren'Py 8). Сложные screen/transform-блоки пропускаются,
  а для переноса на настольный Ren'Py предусмотрен экспорт «Ren'Py (game/)».
- Windows .exe и Linux-раннеры не встраивают в себя ~100 МБ Chromium — на ПК
  игрока используется установленный Edge/Chrome/Chromium/Firefox в режиме окна
  (--app=http://127.0.0.1:<port>/index.html) с сохранениями в %APPDATA% или
  ~/.local/share/renpocket/.
- В среде сборки Linux проверялись runner_linux.c (gcc -O2 -Wall -Wextra -Werror),
  XML, AXML-логика, APK v2/v3 криптоподпись и структура архива. Компиляция
  runner_win.c через MinGW и сборка Gradle выполняются в GitHub Actions.
