#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Explicit allowlist. No router config, firewall, services, radios or files belonging to other themes are removed.
set -eu
ACTION=${1:-check}
[ "$#" -le 1 ] || { echo 'Usage: sh install.sh [check|install|register-theme|restore-overview|remove]'; exit 2; }
case "$ACTION" in check|install|register-theme|restore-overview|remove) ;; *) echo 'Unknown action' >&2; exit 2;; esac
BASE=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
ROOT=${RELAY_TEST_ROOT:-}
fail(){ printf 'Остановка: %s\n' "$*" >&2; exit 1; }
[ -f "$ROOT/etc/openwrt_release" ] || fail 'OpenWrt не найден.'
[ -d "$ROOT/www/luci-static/resources" ] && [ -f "$ROOT/usr/share/ucode/luci/dispatcher.uc" ] || fail 'Требуется установленный LuCI с ucode.'
if [ -z "$ROOT" ]; then
  [ "$(id -u)" -eq 0 ] || fail 'Требуется root.'
fi
FILES='usr/libexec/rpcd/nightfall.relay
usr/share/nightfall-relay/LICENSE
usr/share/nightfall-relay/NOTICE
usr/share/nightfall-relay/NOTICE.upstream
usr/share/nightfall-relay/VERSION
usr/share/nightfall-relay/snapshot.awk
usr/share/luci/menu.d/luci-app-nightfall-relay.json
usr/share/ucode/luci/template/nightfall-relay/overview.ut
usr/share/rpcd/acl.d/luci-app-nightfall-relay.json
usr/share/ucode/luci/template/themes/nightfall-relay/header.ut
usr/share/ucode/luci/template/themes/nightfall-relay/footer.ut
usr/share/ucode/luci/template/themes/nightfall-relay/sysauth.ut
www/luci-static/nightfall-relay/cascade.css
www/luci-static/nightfall-relay/dashboard.css
www/luci-static/nightfall-relay/mobile.css
www/luci-static/nightfall-relay/logo.svg
www/luci-static/nightfall-relay/logo_48.png
www/luci-static/resources/view/nightfall-relay/overview.js
usr/share/luci/menu.d/zz-nightfall-relay-overview.json'
( cd "$BASE/payload" && sha256sum -c "$BASE/SHA256SUMS" >/dev/null ) || fail 'Внутренняя контрольная сумма не совпала.'
hash(){ sha256sum "$1" | awk '{print $1}'; }
MANAGED="$ROOT/usr/share/nightfall-relay/.tar-managed"
if [ -L "$MANAGED" ] || { [ -e "$MANAGED" ] && [ "$(cat "$MANAGED")" != "nightfall-relay-tar-v1" ]; }; then fail "Неизвестный владелец файлов"; fi
REG='/luci-static/nightfall-relay'
MENU=usr/share/luci/menu.d/zz-nightfall-relay-overview.json
if [ "$ACTION" = restore-overview ]; then
 [ -f "$MANAGED" ] || fail 'Панель не установлена.'
 [ ! -L "$ROOT/$MENU" ] || fail "Символическая ссылка: /$MENU"
 if [ -e "$ROOT/$MENU" ]; then
  [ -f "$ROOT/$MENU" ] && [ "$(hash "$ROOT/$MENU")" = "$(hash "$BASE/payload/$MENU")" ] || fail "Маршрут изменён вручную."
  rm "$ROOT/$MENU"
 fi
 echo 'Штатный маршрут Статус → Обзор восстановлен. Отдельная панель Nightfall Relay сохранена. Для возврата нового обзора: install.'
 exit 0
fi
# Do not operate through a file symlink or change peer packages. OpenWrt standard shared directories
# may themselves be links (e.g. /var), but all destinations below are static /usr or /www paths.
for f in $FILES; do
 [ ! -L "$ROOT/$f" ] || fail "Символическая ссылка: /$f"
 if [ -e "$ROOT/$f" ]; then
   [ -f "$MANAGED" ] && [ -f "$ROOT/$f" ] && [ "$(hash "$ROOT/$f")" = "$(hash "$BASE/payload/$f")" ] || fail "Файл уже занят или изменён: /$f"
 fi
done
# The native overview itself is never overwritten. The late menu extension is supported only
# against the stock entry and stock template we verified; refuse competing overview replacements.
if [ "$ACTION" = check ] || [ "$ACTION" = install ]; then
 command -v jsonfilter >/dev/null 2>&1 || fail 'Требуется штатный jsonfilter.'
 STOCK="$ROOT/usr/share/luci/menu.d/luci-mod-status.json"
 [ -f "$ROOT/usr/share/ucode/luci/template/admin_status/index.ut" ] && [ -f "$STOCK" ] || fail 'Штатный обзор не найден.'
 [ "$(jsonfilter -i "$STOCK" -e '@["admin/status/overview"].action.path')" = admin_status/index ] &&
 [ "$(jsonfilter -i "$STOCK" -e '@["admin/status/overview"].action.type')" = template ] &&
 [ "$(jsonfilter -i "$STOCK" -e '@["admin/status/overview"].depends.acl[*]')" = luci-mod-status-index ] || fail 'Штатный маршрут обзора изменился; сначала проверьте совместимость.'
 for f in "$ROOT"/usr/share/luci/menu.d/*.json; do
  [ "$f" != "$STOCK" ] && [ "$f" != "$ROOT/$MENU" ] || continue
  [ -f "$f" ] || continue
  [ -z "$(jsonfilter -i "$f" -e '@["admin/status/overview"]' -e '@["admin/status/overview-stock"]' 2>/dev/null || :)" ] || fail "Есть другое расширение обзора: $f"
 done
fi
if [ "$ACTION" = register-theme ]; then
 [ -z "$ROOT" ] || fail 'Регистрация темы недоступна на тестовом корне.'
 [ -f "$MANAGED" ] || fail 'Сначала установите панель.'
 [ -f /usr/share/ucode/luci/template/themes/bootstrap/header.ut ] && [ -f /usr/share/ucode/luci/template/themes/bootstrap/sysauth.ut ] && [ -f /www/luci-static/bootstrap/cascade.css ] || fail 'Для глобального оформления нужен установленный Bootstrap; сама панель работает без него.'
 [ -z "$(uci -q changes luci)" ] || fail 'Сначала примените или отмените другие изменения LuCI.'
 old=$(uci -q get luci.themes.NightfallRelay || :)
 if [ "$old" != "$REG" ]; then
  [ -z "$old" ] || fail 'Такое имя темы уже используется.'
  [ "$(uci -q get luci.themes)" = internal ] || fail 'Раздел luci.themes не найден.'
  uci set "luci.themes.NightfallRelay=$REG"; uci commit luci
 fi
 echo 'NightfallRelay добавлена в список оформления. Активная тема не изменена.'; exit 0
fi
if [ "$ACTION" = remove ]; then
 if [ -z "$ROOT" ]; then
  [ "$(uci -q get luci.main.mediaurlbase || :)" != "$REG" ] || fail 'Сначала выберите другую активную тему LuCI (например Bootstrap).'
  old=$(uci -q get luci.themes.NightfallRelay || :)
  if [ "$old" = "$REG" ]; then
   [ -z "$(uci -q changes luci)" ] || fail 'Сначала завершите изменения LuCI.'
   uci delete luci.themes.NightfallRelay; uci commit luci
  fi
 fi
 [ ! -f "$ROOT/$MENU" ] || rm "$ROOT/$MENU"
 for f in $FILES; do [ ! -f "$ROOT/$f" ] || rm "$ROOT/$f"; done
 [ ! -f "$MANAGED" ] || rm "$MANAGED"
 for d in usr/share/nightfall-relay usr/share/ucode/luci/template/nightfall-relay usr/share/ucode/luci/template/themes/nightfall-relay www/luci-static/nightfall-relay www/luci-static/resources/view/nightfall-relay; do rmdir "$ROOT/$d" 2>/dev/null || :; done
else
 if [ -z "$ROOT" ]; then
  command -v iw >/dev/null 2>&1 || echo 'Примечание: iw не найден. Данные Wi‑Fi будут недоступны.'
  if ! avail=$(df -k /overlay | awk '$NF=="/overlay" {print $(NF-2);found=1} END{if(!found) exit 1}'); then fail 'Не удалось определить свободное место /overlay.'; fi
  [ "$avail" -ge 512 ] || fail 'Оставьте не менее 512 КиБ свободного /overlay.'
 fi
 if [ "$ACTION" = check ]; then echo 'OK: LuCI и контрольные суммы проверены. Изменений нет.'; exit 0; fi
 log=$(mktemp); current=''; ok=0
 cleanup(){
  if [ "$ok" != 1 ]; then
   while IFS= read -r made; do [ -z "$made" ] || rm -f "$ROOT/$made"; done < "$log"
  fi
  [ -z "$current" ] || rm -f "$current"
  rm -f "$log"
 }
 trap cleanup EXIT;trap 'exit 1' HUP INT TERM
 for f in $FILES; do
   [ ! -f "$ROOT/$f" ] || continue
   dest="$ROOT/$f"; dir=${dest%/*}
   mkdir -p "$dir"
   current=$(mktemp "$dir/.nr-file.XXXXXX")
   cp "$BASE/payload/$f" "$current"
   case "$f" in usr/libexec/rpcd/nightfall.relay) chmod 0755 "$current";; *) chmod 0644 "$current";; esac
   [ "$(hash "$BASE/payload/$f")" = "$(hash "$current")" ] || fail "Повреждён /$f"
   printf '%s\n' "$f" >> "$log"
   mv "$current" "$dest";current=''
 done
 if [ ! -f "$MANAGED" ]; then
  current=$(mktemp "$ROOT/usr/share/nightfall-relay/.nr-file.XXXXXX"); printf "%s\n" nightfall-relay-tar-v1 > "$current"; chmod 0644 "$current"; mv "$current" "$MANAGED"; current='';
 fi
 ok=1
fi
if [ -z "$ROOT" ]; then
 if ! /etc/init.d/rpcd restart; then
   echo 'Файловая операция завершена. LuCI не перечитал RPC; проверьте /etc/init.d/rpcd restart.' >&2;exit 1
 fi
fi
case "$ACTION" in install) echo 'Установлено. Войдите в LuCI заново: Статус → Обзор (полная новая страница). Штатный обзор доступен по ссылке. Активная тема и сеть не изменены.';; remove) echo 'Nightfall Relay удалён. Сетевые настройки не менялись.';; esac
