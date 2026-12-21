<div align="center">
  <img src="docs/icon.png" width="84" height="84" alt="Значок Zapret2-GUI">
  <h1>Zapret2-GUI</h1>
  <p>Графический интерфейс zapret2 для Windows. Выбирайте, редактируйте и проверяйте стратегии прямо из приложения.</p>
  <p>
    <a href="https://github.com/rangerxxyy/Zapret2-GUI/releases/latest/download/Zapret2-GUI.exe"><b>Скачать для Windows x64</b></a>
    · <a href="https://github.com/rangerxxyy/Zapret2-GUI/releases">Все релизы</a>
    · <a href="#быстрый-старт">Быстрый старт</a>
  </p>
  <a href="https://github.com/rangerxxyy/Zapret2-GUI/releases/latest"><img alt="Последний релиз" src="https://img.shields.io/github/v/release/rangerxxyy/Zapret2-GUI"></a>
  <a href="https://github.com/rangerxxyy/Zapret2-GUI/releases"><img alt="Загрузки" src="https://img.shields.io/github/downloads/rangerxxyy/Zapret2-GUI/total"></a>
</div>

<p align="center">
  <img src="docs/preview.png" width="1060" alt="Окно Zapret2-GUI со списком стратегий и редактором аргументов">
</p>

Zapret2-GUI объединяет запуск winws2, редактор аргументов и журнал в одном окне. Можно начать со встроенной стратегии Flowseal, сохранить свою копию и переключаться между вариантами из панели.

## Возможности

| Раздел | Что можно сделать |
| --- | --- |
| Стратегии | Выбрать одну из 24 встроенных стратегий Flowseal, создать свою или отредактировать копию |
| Редактор | Просмотреть и скопировать аргументы, проверить параметры и файлы перед запуском |
| Каталог | Переименовать стратегию, добавить заметку или закрепить в избранном. Поиск открывается по `Ctrl+K` |
| Трей | Свернуть окно и оставить стратегию активной. Цвет шеврона показывает состояние движка |
| Обновления | Обновить приложение через окно релиза, а комплект Flowseal — через настройки |

## Быстрый старт

1. Скачайте [Zapret2-GUI.exe](https://github.com/rangerxxyy/Zapret2-GUI/releases/latest/download/Zapret2-GUI.exe).
2. Откройте файл и подтвердите запрос прав администратора.
3. Выберите стратегию и нажмите **Запустить**. Сообщения winws2 доступны в журнале.

Требуются Windows x64 и WebView2 Runtime. Движок, WinDivert и стартовый каталог Flowseal входят в комплект. EXE не подписан.

## Обновления

- **Zapret2-GUI.** Нажмите номер версии рядом с шестерёнкой. Откроется описание последнего выпуска. Если доступна новая версия, остановите стратегию и нажмите **Обновить**. Панель проверит SHA-256 и запустит новый EXE из `%ProgramFiles%\Zapret-UI\releases`. Если уже настроен автозапуск, выключите и снова включите его в новой версии, чтобы обновить путь ярлыка.
- **Flowseal.** Откройте настройки. Автоматическую загрузку можно включить вручную. Новый комплект применяется при следующем запуске, а для отката доступна встроенная версия.

## Windows x86

В [GitHub Actions](https://github.com/rangerxxyy/Zapret2-GUI/actions/workflows/windows.yml) доступны сборки оболочки x64 и x86 (32 бита). Для работы обеих требуется 64-битная Windows, поскольку комплект Flowseal содержит движок и драйвер x64.

## Лицензия

Код Zapret2-GUI распространяется по [лицензии MIT](LICENSE). Встроенные компоненты сохраняют лицензии своих авторов.

## Благодарности

- [nfqws2-keenetic](https://github.com/nfqws/nfqws2-keenetic) — интеграция zapret2 для Keenetic и Netcraze.
- [zapret2](https://github.com/bol-van/zapret2) — движок winws2.
- [zapret-discord-youtube](https://github.com/Flowseal/zapret-discord-youtube) — встроенный комплект Flowseal и каталог стратегий.
