<!-- release: v0.6.0 -->
<!-- lang:en -->
### Features
- **Fast VPS migration & JSON backups**: export all sites, global settings, `custom.caddy`, and Telegram config into a single portable JSON file (excluding the old VPS IP and admin password).
- **Selective import**: choose exact sites to transfer (with `new` / `update` badges), pick Merge or Replace mode, and toggle global settings, `custom.caddy`, and Telegram independently. Caddy config is validated before modifying SQLite.
- **One-click restore on fresh servers**: upload a backup JSON directly in the initial Setup Wizard — the new VPS IP is detected automatically.
- **Telegram backups**: send a backup file to your bot on demand from Settings, or enable **Auto-backup on site changes** in Telegram settings.
- **CLI backup commands**: added `caddydaddy export [-o backup.json]` and `caddydaddy import <file> [--replace]`.
<!-- /lang:en -->

<details>
<summary>Русский</summary>

<!-- lang:ru -->
### Новое
- **Быстрый переезд и JSON-бэкапы**: экспорт всех сайтов, общих настроек, `custom.caddy` и конфигурации Telegram в один файл (без старого IP VPS и пароля панели).
- **Выборочный импорт**: можно перенести только 1–2 нужных сайта между серверами с галочками и метками `новый` / `обновится`, режимом «Дополнить» или «Заменить все» и отдельными галочками для настроек, `custom.caddy` и Telegram. Конфиг проверяется в Caddy до записи в базу.
- **Восстановление при первом запуске**: загрузка бэкапа прямо в мастере настройки на чистом VPS — новый IP определится сам.
- **Бэкапы в Telegram**: кнопка «В Telegram» в «Настройках» + галочка **«Автобэкап в Telegram при изменении сайтов»** в настройках бота.
- **CLI-команды**: добавлены `caddydaddy export [-o backup.json]` и `caddydaddy import <file> [--replace]`.
<!-- /lang:ru -->

</details>
