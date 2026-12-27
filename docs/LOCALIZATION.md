# Interface languages / Языки интерфейса / 界面语言

## English

The 0.1.1 LED dialog and countdown use the dashboard language. Native login labels and authentication errors use the LuCI translation catalog. The Chinese guide documents the English UI.

Relay's dashboard has Russian and English translations. Choose **English** or **Русский** in LuCI's language settings and reopen the dashboard. The locale is read from the native LuCI environment/document, not guessed from a client's MAC, network or device name. If no English locale is selected, Relay uses Russian. Units, decimal separators, dates, status/error messages, dialog labels, ARIA labels, and CSV headings/decimals follow the selected language. Device names, SSIDs, native LuCI pages, owner-supplied signed release notes, and other data from outside the dashboard are not automatically translated. The CSV keeps a semicolon delimiter and contains no client identities.

For developers: authored interface strings are `relayT('Russian label', 'English label')` and locale-specific numbers/dates use `relayLocale`. Do not translate RPC methods, object names, state identifiers, data keys, DOM selectors, names, MACs or other data. The translation helper is synchronous and only selects one of two trusted source literals. No gettext files, packages, remote API, extra browser polling or flash writes are required. Edit the ordered source files in `src/ui/`, not the distribution asset. Run the assembler and these checks:

```sh
F=payload/www/luci-static/resources/view/nightfall-relay/overview.js
python3 scripts/assemble-ui.py
python3 scripts/assemble-ui.py --check
node --expose-internals scripts/localize-ui.mjs "$F" --check
node tests/test_ui_locale_unit.mjs "$F"
python3 -B tests/test_stable_i18n.py
python3 -B tests/test_stable_i18n.py --browser webkit
```

The AST migration is a development tool using Acorn (system package or bundled Node parser); it refuses unknown authored Cyrillic literals and risky property-key/template contexts. Tests verify synthetic RU/EN rendering, unit formatting, accessibility labels, malformed/unknown cases and that data names are not translated. Node is not needed on OpenWrt. If the view is organized into source modules, run `--check` against the generated distribution view and make changes only in the source files.

## Русский

Язык панели выбирается в системных настройках LuCI: **Русский** или **English**. После изменения откройте панель заново. По умолчанию Relay оставляет русские подписи, если английский язык не выбран. Переводятся подписи, меню, подсказки, ошибки, заголовки таблиц, даты, числа и единицы измерения. Заголовки и числа CSV соответствуют выбранному языку; разделитель — точка с запятой. Имена ваших устройств, SSID, данные и подписанный текст примечаний к релизу не изменяются. Штатные страницы LuCI используют собственную локализацию.

Разработчикам: добавляйте обе строки в `relayT('Русский текст', 'English text')`; не переводите служебные ключи, значения RPC и данные устройств. Для оставшихся русских строк есть AST-инструмент и словарь выше. Проверки не требуют настоящего роутера и используют синтетические данные. На роутере Node или дополнительная зависимость не нужны.

## 简体中文

Relay 面板支持俄语和英语。在 LuCI 系统语言设置中选择 **English** 或 **Русский**，然后重新打开面板。未选择英语时，Relay 使用俄语。标题、帮助、状态、错误、可访问性标签、数字、日期、单位和 CSV 标题会按所选语言显示。设备名称、SSID、数据、签名的发布说明和 LuCI 原生页面不会被 Relay 自动翻译。CSV 使用分号分隔，不包含客户端身份信息。中文文档不意味着面板已提供中文本地化。

维护者应为新增界面字符串提供俄英双语文本，并运行上述测试；不得翻译 RPC 方法、状态标识、MAC、设备名称或其他外部数据。路由器上不需要 Node 或额外运行时依赖。
