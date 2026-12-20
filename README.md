# Userscripts

Скрипты Tampermonkey с обновлениями из стабильной ветки `main`.

## Установка

Устанавливай только один вариант: общую сборку либо отдельные модули. Не удаляй старую установку перед обновлением: имя и namespace сохранены, чтобы не потерять данные.

- [ChatGPT Tools](https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_tools.user.js) — сборка 0.9.30 после слияния этого PR.
- [Go / Next](https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_go.user.js) — 1.7.4.
- [Auto-next](https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_auto_next.user.js) — 1.3.22.
- [Статус вкладки](https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_tab_status.user.js) — 1.2.13.
- [Место чтения и закладки](https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_reading_bookmarks.user.js) — отдельный скрипт 1.0.2, устанавливается также вместе с ChatGPT Tools (в сборку не входит).

В Tampermonkey должна быть включена проверка обновлений. После установки обновления перезагрузи вкладки. Если установщик предлагает создать дубликат вместо обновления существующего скрипта, не подтверждай дубликат: проверь имя и namespace в настройках.

## Правила обновлений

1. Изменения готовятся в отдельной ветке, не напрямую в `main`.
2. Перед PR сверяются версия, исходный код, зависимости, публичные данные и работоспособность. Минимальная статическая проверка: `node --check` для каждого изменённого `.user.js`.
3. Версия повышается при каждом релизе. Стабильные пути файлов, `@name`, `@namespace`, `@updateURL`, `@downloadURL` и существующие ключи хранения сохраняются.
4. Если меняется самостоятельный модуль, который входит в сборку, синхронизируются его код, версия, размер и контрольная сумма в манифесте сборки. Версия сборки также повышается.
5. В `main` изменения попадают только после пользовательского решения о слиянии PR. После merge Tampermonkey проверяет `@version` и загружает новый файл из `main`.
6. Откат — новый PR со старым проверенным поведением и новым, более высоким номером версии, а не уменьшение номера версии.
7. Персональные данные, внутренние URL, токены и содержимое локального хранилища не публикуются.

## Первичный перенос

Сборка 0.9.8 → 0.9.9; Go 1.7.2 → 1.7.3; Auto-next 1.3.19 → 1.3.20; Status 1.2.2 → 1.2.3. Изменены метаданные автообновления и согласованные номера версий; удалены девять внутренних ссылок из манифеста сборки. Остальные части исходников сохранены. Синтаксис проверен Node.js; сравнение исходников проведено программно. Проверка реальной установки и автообновления ещё не выполнена.

## Исправление отправки Go / Next

Go 1.7.4 / Tools 0.9.10: поиск однозначно распознанной штатной кнопки в соседней области композера, устойчивость к нормализации абзацев, отдельные структурные причины отказа. Нет повторного клика без подтверждения. Остальные модули не изменены. Проверка реального интерфейса остаётся необходимой.

## Ручная проверка обновления

ChatGPT Tools 0.9.11: пункт «Обновить скрипт» в меню Tampermonkey и кнопка в разделе «Диагностика» открывают стабильный адрес установки сборки из main. Подтверждение обновления выполняет Tampermonkey; после установки обнови вкладку. Модули и разрешения не изменены.

## Первое включение модуля с GM-хранилищем

ChatGPT Tools 0.9.12: при первом включении можно перенести настройки из совместимой резервной копии либо начать без переноса. Пустой файл не требуется. Выбор запоминается; существующие записи и старое хранилище не удаляются. Перед включением отключи отдельный старый скрипт; после выбора обнови вкладки. Импорт через раздел «Данные» и проверка версии/конфликтов сохранены. Для позднего импорта сначала выключи модуль и обнови вкладки.

## Ручная отметка «Надо подумать»

Статус вкладки 1.2.4 / ChatGPT Tools 0.9.13: ручная отметка доступна также из состояния «Ждёт действия». Она сохраняется при повторных проверках ответа и обновлении вкладки; при снятии возвращается ожидание, если обнаружен завершённый ответ с маркером действия. Новая генерация снимает отметку, во время генерации она недоступна. Сигнал остановки авто-next при ручном переключении не меняется. Кнопка, настройки и значок вкладки используют 🤓 с приоритетом Apple Color Emoji и системным fallback; вид зависит от ОС и установленных шрифтов. Ключи хранения и остальные модули сохранены.

## Визуальный инбокс чатов

Status 1.2.5 / Tools 0.9.14: в штатной боковой панели доступны «Входящие», «Обработанные» и «Все», отметка/возврат по ID чата. Отметки хранятся отдельно в GM и синхронизируются периодическим опросом вкладок. Новая наблюдаемая генерация или завершение реально отслеживаемого изменившегося ответа возвращает обработанный чат во входящие. История, названия, архив и серверные данные не изменяются; счётчики относятся к загруженным строкам, не ко всей истории. Если закрытый чат изменён в другом браузере или событие не наблюдалось, автоматический возврат не гарантируется. «Инбокс в боковой панели» можно отключить в настройках уведомлений без потери отметок. Ручная отметка использует контурную иконку мозга вместо emoji. Старая панель задач, состояния и логика авто-next сохранены. Живая приёмка необходима.

Проверка кандидата инбокса: модель Chromium (точный изменённый блок, mock GM) — 29/29 сценариев после исправления скрытия строки с контекстным меню; JS-модель жизненного цикла — 10/10 утверждений, включая воспроизведение прежнего дефекта исторического маркера и неизменность сигнала авто-next. При ошибке рендера восстанавливается нативный список; отметки сохраняются. Полная живая проверка в ChatGPT/Tampermonkey необходима; счётчики и автоматический возврат имеют ограничения, описанные выше.

## Устойчивость Auto-next к регрессии состояния rail

Auto-next 1.3.21 / Tools 0.9.15: ранее наблюдавшийся завершённый ответ не теряет подтверждение при переходе DOM complete → in_progress, если сигнал done свежий, идентификаторы запроса и ответа, финальное тело и текст совпадают, а генерация не активна. Десятисекундная стабильность, маркеры остановки, защита от дубля и проверки редактора сохранены. Реальная проверка браузера необходима. Сборка 0.9.15 включает уже опубликованный инбокс из 0.9.14 (Status 1.2.5).

## Интеграция инбокса и исправления Auto-next

PR №6 слит, PR №7 актуализирован относительно main 0.9.14. Сохранены точные фабрики Status 1.2.5 и Auto-next 1.3.21, независимые модули и ключи данных. Node --check двух полных скриптов, 15/15 проверок Chromium полной сборки и standalone Status, 9/9 сценариев Chromium rail (включая воспроизведение исходного дефекта, защиту черновика и стоп-маркеры, совместный цикл Status → Auto-next → Go → имитация штатной отправки и подтверждение нового запроса). Использованы модель DOM, mock GM/location и виртуальные часы; реальный ChatGPT/Tampermonkey не проверен. SHA-256 Tools 857105dcb445d86b03ffca763d8f791a24d246d81d3262ead78d08c61e1cc92f. Merge только пользователем.

## Сквозное управление статусами и отработанными чатами

Tools 0.9.16 / Status 1.2.6 (CHAT-UX-01/02/03). Клик по новой иконке текущего статуса открывает выбор: Автоматически, Прочитано, Прочитать, Ждёт действия, Надо подумать, Без отметки. Чтобы снять красный статус после внешнего выполненного действия, выбери Прочитано; отправлять сообщение не требуется. Ручная отметка хранится по ID чата, действует до новой наблюдаемой генерации или выбора Автоматически, не подменяет реальную генерацию и не изменяет сигналы Auto-next. В Задачи по чатам добавлены иконка выбора статуса и отдельная отметка закрытия/возврата чата; чекбокс завершения записанной задачи и её история сохранены. Закрытие означает Отработано + Прочитано, не закрывает вкладку, не архивирует и не удаляет чат на сервере.

В боковой панели две независимые сворачиваемые области Активные чаты и Отработано, обе открыты по умолчанию. Чекбокс переносит представление строки между ними; исходные строки не переподключаются к чужому DOM, а отработанные показаны отдельными ссылками с возвратом и статусом ниже. Нативное контекстное меню доступно после возврата в активные. Активные считаются по загруженным строкам; Отработано — по известным локальным отметкам. Кэшированные ссылки могут отсутствовать в штатном загруженном списке; скрипт не проверяет серверное удаление/архивирование и не обнаруживает гарантированно события в закрытом чате. Новая наблюдаемая генерация возвращает чат и очищает ручную отметку. При отключении инбокса штатный список восстанавливается. Старые GM-ключи и задачи не удаляются, существующие отметки совместимы.

Проверено: Node --check двух полных скриптов, 16/16 standalone + 17/17 bundle сценариев Chromium, 9/9 сценариев rail на DOM/GM-модели (включая интеграцию Status → Auto-next → Go); реальные селекторы и расширение Tampermonkey требуют живой проверки. Изменены только Status и его встроенная фабрика, README и release_manifest. Auto-next 1.3.21 и остальные модули сохранены. Merge только пользователем.

## Компактный инбокс и вертикальная панель

Status 1.2.7 / Tools 0.9.17 (ТЗ v0.3): две сворачиваемые области с перетаскиваемым разделителем при распознанном безопасном контейнере чатов, постоянная высота строк, удаление пустых слотов, выравнивание чекбоксов, нативная типографика. Панель по умолчанию справа от границы сайдбара, кнопка «Отработано» синхронизируется с инбоксом и задачами; обработка во время генерации запрещена, ручной возврат нейтрален до нового автоматического события. Книжка вызывает существующий список «На будущее», auto-next оставлен в прежнем модуле. Подсказки в общей колонке шириной по тексту; задержка 300 мс — приближение браузерного title, у которого прежняя задержка не задана кодом. Сохранены существующие ключи, кроме добавления ключей размера разделителя и позиции нового dock. Нативный архив и история не изменяются.

Проверки: обе полные сборки разобраны V8 без синтаксических ошибок; 21/21 сценариев инбокса и 10/10 сценариев dock на Chromium-модели, извлечённые блоки сверены с Git-объектами. Проверка полного файла через node --check и реальный интерфейс ChatGPT не выполнены из-за недоступности приватного GitHub и живого сайта из локального браузерного окружения. Если контейнер чатов не распознан безопасно, разделитель не активируется, чтобы не скрывать постороннюю навигацию. Требуется проверка на реальной разметке; PR не сливается автоматически.

## Панель закладок и шестерёнка настроек

Закладки 1.0.2: точный исходник 1.0.1 восстановлен из пользовательского текстового файла, окончания строк нормализованы в LF. Добавлены перетаскивание за верхнюю ручку, локальное сохранение положения, привязка справа по умолчанию, возврат двойным кликом по ручке или через меню Tampermonkey. Список и редактор закладок следуют за панелью. Прежние имя, namespace, права, хранилище, операции и режимы чтения сохранены. Стабильный URL автообновления. Node --check пройден; 17/17 проверок полного скрипта в Chromium на модели DOM, GM, location и UUID; сохранение/повторное открытие закладки подтверждено. Реальный ChatGPT/Tampermonkey не проверен.

Status 1.2.8 / Tools 0.9.18: вместо солнечного значка кнопки настроек уведомлений — контурная шестерёнка. Существующее действие и стили не изменены. В общей сборке закладки обозначены как отдельный скрипт, без встраивания и миграции. Синтаксис полных файлов проверен V8 2/2, обратное сравнение с main пройдено, геометрия SVG проверена в Chromium. Отдельный node --check этих двух полных файлов не выполнен: локальное окружение не разрешает DNS GitHub; живая приёмка необходима.

## Исправление пустых строк и разделителя инбокса

Status 1.2.9 / Tools 0.9.19, ТЗ v0.4 (INBOX-01/02). Распознаются вложенные оболочки строки и дополнительные варианты кнопок контекстного меню; выделенный безопасный контейнер учитывает пагинацию, нормализует фиксированные grid/виртуальные слоты и не оставляет места скрытых чатов. Высота строки и межстрочный шаг измеряются отдельно. Разделитель остаётся видимым при свёрнутых областях; регулировка активна при раскрытии обеих. При неизвестной смешанной разметке не менять чужую навигацию: регулировка только высоты архива, причина в подсказке и диагностике. В существующей диагностике статусов добавлен inbox.layout — структурные размеры и типы контейнеров без названий, URL и ID чатов. Хранилище, состояния, bridge и остальные модули не изменены.

Проверки 13.12.2026: 2/2 воспроизведения дефектов baseline и 35/35 проверок кандидата на структурной модели Chromium, в т.ч. 4 активных/6 обработанных, одинаковая высота/шаг, выбранная строка, explicit grid/flex/virtual, drag, сворачивание, пагинация и восстановление. 26/26 дополнительных проверок точных полных файлов в Chromium (standalone и bundle, модель DOM/GM/location/sessionStorage, работа статусов, Go/Next, одна отправка auto-next после нового завершения, «На будущее»). Node --check 2/2, V8 parse 2/2, SHA-256 исходных и новых файлов, обратное сравнение, совпадение локальных Git blob с опубликованными объектами. Доступ к живому DOM ChatGPT отсутствует; модель воспроизводит класс дефекта, но не доказывает его точную причину в рабочем браузере. Живая приёмка необходима. При остаточном дефекте использовать поле inbox.layout существующей диагностики. Нативный архив/история не затрагиваются.

## ChatGPT Tools 0.9.20 / Status 1.2.10

По реальной диагностике 1.2.9 (внешний слот 36–37 px не схлопывался; archive-only): распознавание повторяющихся внешних оболочек и выделенного контейнера, измерение внешнего шага строки, изменение высоты от фактической позиции разделителя без обратного заполнения свободного места архивом. Смешанная навигация не удаляется. Диагностика: поиск, сортировка по дате версии, подсветка менее часа, прямое копирование профильного отчёта, дополнительные команды в настройках модулей. Неизвестные даты не подменяются временем загрузки; при отсутствии метаданных фиксируется наблюдаемая смена версии. Проверки: SHA-256 исходных файлов, обратное сравнение патча, V8 parse обоих полных файлов, целевые проверки функций. Живой DOM/Tampermonkey и полный интеграционный регресс не проверены; merge только пользователем.

## ChatGPT Tools 0.9.21 / Status 1.2.11

Ручная отметка чата не требует успешно завершённого ответа: незавершённый rail после лимита/ошибки больше не блокирует статус, чекбокс инбокса, панель задач и док, если генерация не активна. Подтверждённая генерация (running/stop/stream и другая открытая вкладка) остаётся защищённой. Диагностика manualLock показывает причины блокировки. Автоматическое завершение, звук, авто-next и данные не изменены. Проверки: V8 parse двух полных файлов, тесты извлечённых функций и обратное сравнение. Живой ChatGPT/Tampermonkey не проверен; merge только пользователем.

## Auto-next 1.3.22 / Tools 0.9.22

ТЗ AN-STOP-01: на новом соответствующем завершённом ответе проверять оба точных маркера до ожидания стабильности; читать финальный DIL-текст без служебных карточек файлов и кнопок; не считать маркерами цитаты, код, списки, промежуточный текст и старые ответы. AN-STOP-02: повторить проверку непосредственно перед отправкой, при смене ответа/запуска сбрасывать окно стабильности, при отсутствии читаемого тела не отправлять. AN-STOP-03: прежние 4/10 секунд, лимиты, проверки редактора, подтверждение и защита от дублей, namespace и данные сохраняются. Диагностика фиксирует источник и читаемость маркера без текста сообщений. Сборка и standalone синхронизированы; статус вкладки и прочие фабрики не изменены.

Проверено: 20 сценариев извлечения маркеров и 8 сценариев точного тела scan в V8 с mock DOM/state, синтаксис двух полных файлов, сверка исходных SHA-256/FNV и равенство встроенной фабрики с единственным прежним адаптером. Не проверены реальный DOM, Tampermonkey и полный регресс. Merge только пользователем.

### Inbox: manual and bulk native archive (Tools 0.9.23 / Status 1.2.12)

- Existing processed checkboxes and strikethrough remain unchanged. The archive icon in each processed row opens a single-chat confirmation; the icon next to the processed heading opens the bulk dialog. Filters: processed / all / active, title search, selection across all loaded pages (80 rows rendered at a time).
- Only explicit actions load metadata. Offset pagination deduplicates IDs; select-all is disabled if the server count cannot be reconciled or the list is incomplete. Unknown protection metadata, pinned/project chats, and running/unknown execution states are skipped. The internal ChatGPT web API is undocumented; HTTP errors/rate limits or unverified writes stop the batch. No delete, no visit tracking, no auto-archive, no new background observer/polling. Requests are sequential and use same-origin session credentials held only for the action. The Web Locks API prevents concurrent archive jobs from this module in different tabs. A fresh metadata read precedes each write and a server read-back verifies success. Existing local done/status/task data are retained; a local archive flag suppresses stale sidebar rows, and opening the archive dialog/list reconciles restored chats. Native restoration remains in Settings > Data controls > Archived chats. The current native sidebar may require explicit reload. No automatic page reload.
- Verification: full source syntax 2/2, inverse edits restore both originals, base SHA-256 matches manifest, 24/ 24 V8 assertions of exact archive core with mock server (pagination, protection, deduplication, errors, cancellation, read-back, local marker). Live ChatGPT/Tampermonkey and actual protection fields, browser UI, real performance, and full regression remain unverified. Do not merge before reviewing and live acceptance on disposable chats. References: https://help.openai.com/en/articles/8809935-how-to-delete-and-archive-chats-in-chatgpt ; https://github.com/pionxzh/chatgpt-exporter/blob/master/src/api.ts ; https://github.com/NASIRCISSISTIC/chatgpt-triage .

Reconciled with merged PR #15: AutoNext 1.3.22 factory unchanged from main, archive factory unchanged from PR #16. Exact integrated core rechecked: 24/24 archive, 20/20 marker parser, 8/8 scan mock assertions, three full scripts parse, inverse comparison restores main. Live UI/API and full integration unverified. Draft only.

## Archive UI rework (Tools 0.9.24 / Status 1.2.13)

Supersedes the archive dialog in 0.9.23, which failed live user acceptance (invisible checkboxes, blocked selection on partial list, unclear filters/selection/progress and modal closure). The dialog now uses Shadow DOM and explicit light/dark styles, visible scope buttons, native checkboxes and row highlighting. Default processed list is read locally; all/active load account pages only on demand. Selection works across all fetched pages even if the account list is incomplete; the UI explicitly labels this boundary. Changing scope clears selection, search removes hidden selections. Inline confirmation, per-chat phase, count/progress, explicit results and close-and-stop remain available; a current write may finish and be verified, no new chat starts. No auto-archive, deletion, tracking or new polling. Archive entry controls added to both section headers; existing done checks, local data and strikethrough remain intact.

Safety: before every write, check the fresh record, explicitly known pin/project metadata and busy state. A false starred flag alone is insufficient proof; uncertain protection is skipped. Unknown metadata can be selected as a candidate, but cannot be archived without verification. HTTP 404 on detail is skipped; error/unconfirmed write stops the batch. Aggregate diagnostics omit titles, IDs, contents and session tokens. The full-account total and actual API shape remain account-dependent and undocumented. Third-party evidence: https://github.com/pionxzh/chatgpt-exporter/blob/master/src/api.ts . UI references: https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM ; https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/ .

Verification: 24/24 real local Chromium UI assertions on the exact core and dialog functions with mocked service/storage and hostile page CSS, 521/9 scenario, both themes, all/partial selection and pagination, manual click/checkbox/highlight, search, confirmation, protected skips, error stop, immediate close on load/check/write, safe diagnostic, single chat. Core SHA-256 a77a23e16b023f58dbefc588871eafe1314e7dc2224094dd5bc701f606f0cf6a; dialog SHA-256 3e8c95fb06599e7c4ba48b7730d4d38c0e4f6ce9bfa3e6c5fcb57f24b38559b3. Whole Status and Tools parse, inverse comparison restores prior candidate; AutoNext 1.3.22 unchanged. This is not a full live ChatGPT/Tampermonkey test or proof of actual API response fields. Do not merge before live acceptance. Prior release and data preserved.

## Conversation length ceiling — neutral status (Tools 0.9.25 / Status 1.2.14)

Candidate based on PR #16 head 02257b7329cf4db1b45dc89d964c24f7076a958b, separate branch. A visible explicit English/Russian terminal conversation-length warning, with no active Stop control or streaming, resets only the automatic running state to idle and clears pending completion trackers. No successful completion signal, chime, processed marker, archive action or manual-status overwrite. Existing manual status control remains available after the automatic lock is released. General rate limits, disabled composer alone, hidden warnings and ordinary transcript quotes are not terminal evidence. No new polling. Diagnostics include conversationLengthLimit and source=conversation-length-limit. Tested: 33 isolated V8 assertions on extracted exact functions (mock nodes/state), full parse of both scripts, original hashes matched and unrelated factories unchanged. Actual ChatGPT warning markup, Tampermonkey integration and cross-tab refresh remain untested; do not merge without live acceptance. Existing archive and AutoNext logic preserved.

## Conversation length ceiling — red attention (Tools 0.9.26 / Status 1.2.15)

Supersedes neutral candidate 0.9.25. On explicit conversation-length notice without active Stop/stream, persist per-chat awaiting (red) and release operational running state, publishing idle rather than done. Recognize exhausted existing chats. A previously processed chat or an existing manual choice on historical discovery is not overwritten. After automatic red, manual status/processed marks take priority and survive reload; no repeated remark on the same terminal event. Throttled probing uses existing scan; no extra timer. Existing archive/AutoNext factories unchanged. 23 isolated V8 assertions on exact settlement function with mocked records and notice, 2 full syntax parses, source hash checks and 4-file read-back. Real ChatGPT DOM/Tampermonkey and cross-tab behavior pending. Candidate remains on draft #17 above #16, no merge/deployment.

## Native sidebar simplification (Tools 0.9.29 / Status 1.2.16)

INBOX-SIMPLIFY/02 (16.12.2026). Actual DOM diagnostic: 22 rows, 9 hidden; 8/8 sampled hidden links and inner wrappers have zero height while their outer native row and wrapper still occupy 36 px. Remove local sidebar splitting, hidden-row layout, drag, and scroll constraints. Preserve native grouping, pagination and status icons. Exact native Recent heading is relabelled «Что делаем» if unambiguous; archive dialog also available via menu. Sidebar checkbox explicitly archives one chat immediately, without a confirmation dialog, through the unchanged protected archive core and server verification; no automatic archive on update, no forced refresh or fake row hiding. If native cache remains stale, show verified result and ask user to refresh manually. Old local done marks, storage keys, task panel and bulk confirmation remain. Only horizontal flex row containers receive the checkbox. PR #18 excluded; version 0.9.29 reserves distinct upgrade number. Do not merge before live acceptance. Verification: 18 static/isolated V8 assertions (including full parse of both scripts); real browser DOM, archive API and full regression not exercised. No CI result.

### 0.9.30 / Status 1.2.17 — INBOX-SIMPLIFY/05 (16.12.2026)

User live acceptance of 0.9.29: both duplicate sections and gaps gone, renamed heading and icons working, single archive and existing mass archive working. Single archive latency and stale native list make it unsuitable for marking multiple chats. Superseding change: checkbox is synchronous in-memory selection (no network); adjacent «В архив (N)» performs exactly the selected IDs through the unchanged protected archive core, no extra confirmation, with progress. On partial failure, only verified successful/already archived IDs leave selection; remaining IDs can be deselected or retried. Selection is local to the current page/workspace, no auto-archive on update. Existing «Архив» dialog remains intact. No automatic reload or synthetic hiding; after a batch the notice offers a single explicit refresh with draft warning if native list remains stale. Native server requests are still sequential and throttled by the existing core. 21 local static/isolated V8 assertions passed; real 0.9.30 browser acceptance pending. Previous candidate retained in commit history; PR #18 untouched.


### 2026-12-17: reused Stop after navigation (candidate)

Status 1.2.18 / Tools 0.9.31. Based on PR #19 head 6480a6cc64b4db4daadb934bd55e110ff77068d0. A current rail pair in progress, streaming marker or confirmed new user turn overrides the stale previous-route Stop node guard. Historical completed pairs still suppress the stale node. Added ignoredPreviousStop and explicit suppression source to diagnostics. Original reproduced with stop=true, pair.inProgress=true, idle; isolated scan tests in both variants confirm running, completion and one chime, plus stale-node suppression. Full JS parse and original SHA-256 verified; real ChatGPT DOM, audio and full regression not tested. No archive or other factory changes. Do not merge before live acceptance.


## Нативное упоминание 2-orchestrator

Слева от поля «орк» добавляет упоминание в начало черновика без отправки. «го» в пустом редакторе вставляет упоминание и команду го, проверяет appMention и путь в модели ProseMirror перед отправкой. AutoNext использует ту же кнопку и протокол mention-v3. При несовместимой разметке проверь поле вручную. Отправка не гарантирует активацию на сервере. Правила продолжения и next_action находятся в 2-orchestrator 0.3.0. Пользовательская инструкция не требуется.

Необязательно - Shift + клик по «го» в сохранённом чате задаёт привязку без отправки. Введи ID задачи и каноническую ссылку на журнал через пробел, например EXAMPLE https://app.notion.com/p/00000000000000000000000000000000. Пустой ввод снимает привязку. Данные видны сайту в localStorage и передаются в сообщении. Не вводи секреты. Без привязки используется назначение чата. Исторические описания предыдущих версий выше не являются текущими инструкциями.


## Combined 0.10.0

PR #18 integrates PR #19 (0.9.31 / Status 1.2.18) and native Go 1.8.0 / AutoNext 1.4.0. Live acceptance pending; user merges manually.
