#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Explicit allowlist. No network settings, radios, peer services or files belonging to other themes are removed.
set -eu
ACTION=${1:-check}
[ "$#" -le 1 ] || { echo 'Usage: sh install.sh [check|check-upgrade|install|upgrade|register-theme|restore-overview|remove]'; exit 2; }
case "$ACTION" in check|check-upgrade|install|upgrade|register-theme|restore-overview|remove) ;; *) echo 'Unknown action' >&2; exit 2;; esac
BASE=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
ROOT=${RELAY_TEST_ROOT:-}
fail(){ printf 'Остановка: %s\n' "$*" >&2; exit 1; }
[ -f "$ROOT/etc/openwrt_release" ] || fail 'OpenWrt не найден.'
[ -d "$ROOT/www/luci-static/resources" ] && [ -f "$ROOT/usr/share/ucode/luci/dispatcher.uc" ] || fail 'Требуется установленный LuCI с ucode.'
if [ -z "$ROOT" ]; then
  [ "$(id -u)" -eq 0 ] || fail 'Требуется root.'
fi
# All mutating operations serialize with the one-shot signed updater. A lock inode
# is intentionally kept until reboot: unlinking it while held permits a second lock.
# OpenWrt without flock retains the existing manual installation path; the updater
# itself cannot run without flock. Never authorize a caller-supplied path.
UPDATE_DIR="$ROOT/tmp/nightfall-relay-update"
UPDATE_LOCK="$UPDATE_DIR/lock"
if [ "$ACTION" != check ] && [ "$ACTION" != check-upgrade ]; then
 if command -v flock >/dev/null 2>&1; then
  [ ! -L "$UPDATE_DIR" ] || fail 'Небезопасный путь блокировки обновления.'
  if [ ! -e "$UPDATE_DIR" ]; then
   (umask 077; mkdir -p "$ROOT/tmp"; mkdir "$UPDATE_DIR") 2>/dev/null || :
  fi
  [ -d "$UPDATE_DIR" ] && LC_ALL=C ls -ldn "$UPDATE_DIR" | awk -v uid="$(id -u)" '$1=="drwx------" && $3==uid {ok=1} END{exit !ok}' || fail 'Небезопасный каталог блокировки обновления.'
  [ ! -L "$UPDATE_LOCK" ] || fail 'Небезопасный файл блокировки обновления.'
  if [ ! -e "$UPDATE_LOCK" ]; then
   (umask 077; set -C; : > "$UPDATE_LOCK") 2>/dev/null || :
  fi
  [ -f "$UPDATE_LOCK" ] && LC_ALL=C ls -ldn "$UPDATE_LOCK" | awk -v uid="$(id -u)" '$1=="-rw-------" && $3==uid {ok=1} END{exit !ok}' || fail 'Небезопасный файл блокировки обновления.'
  if [ "${RELAY_UPDATE_LOCK_HELD:-}" = 1 ]; then
   [ "$ACTION" = upgrade ] && [ "$(readlink "/proc/$$/fd/9" 2>/dev/null || :)" = "$UPDATE_LOCK" ] || fail 'Нет унаследованной блокировки обновления.'
  else
   exec 9>>"$UPDATE_LOCK"
  fi
  flock -n 9 || fail 'Другая установка или обновление Relay ещё выполняется.'
 else
  [ -z "${RELAY_UPDATE_LOCK_HELD:-}" ] && [ ! -e "$UPDATE_DIR" ] && [ ! -L "$UPDATE_DIR" ] || fail 'Без flock нельзя проверить существующую блокировку обновления.'
 fi
fi
FILES='lib/upgrade/keep.d/nightfall-relay
usr/libexec/rpcd/nightfall.relay
usr/libexec/rpcd/nightfall.relay.names
usr/share/nightfall-relay/names.uc
usr/share/rpcd/acl.d/luci-app-nightfall-relay-names.json
usr/libexec/nightfall-relay-names-sync
usr/share/nightfall-relay/names-sync.uc
etc/init.d/nightfall-relay-names-sync
usr/libexec/nightfall-relay-sampler
usr/libexec/nightfall-relay-history
usr/libexec/nightfall-relay-leds
etc/init.d/nightfall-relay-leds
usr/libexec/nightfall-relay-update
usr/libexec/rpcd/nightfall.relay.update
usr/share/nightfall-relay/update.uc
etc/init.d/nightfall-relay-update-job
usr/share/rpcd/acl.d/luci-app-nightfall-relay-update.json
usr/share/nightfall-relay/history.awk
etc/init.d/nightfall-relay-history
usr/share/nightfall-relay/LICENSE
usr/share/nightfall-relay/NOTICE
usr/share/nightfall-relay/NOTICE.upstream
usr/share/nightfall-relay/snapshot.awk
usr/share/luci/menu.d/luci-app-nightfall-relay.json
usr/share/ucode/luci/template/nightfall-relay/overview.ut
usr/share/rpcd/acl.d/luci-app-nightfall-relay.json
usr/share/ucode/luci/template/themes/nightfall-relay/header.ut
usr/share/ucode/luci/template/themes/nightfall-relay/footer.ut
usr/share/ucode/luci/template/themes/nightfall-relay/sysauth.ut
www/luci-static/nightfall-relay/cascade.css
www/luci-static/nightfall-relay/dashboard.css
www/luci-static/nightfall-relay/glass.css
www/luci-static/nightfall-relay/mobile.css
www/luci-static/nightfall-relay/logo.svg
www/luci-static/nightfall-relay/logo_48.png
usr/share/rpcd/acl.d/luci-app-nightfall-relay-reboot.json
www/luci-static/nightfall-relay/app.html
www/luci-static/nightfall-relay/manifest.json
www/luci-static/nightfall-relay/pwa.css
www/luci-static/nightfall-relay/pwa.js
www/luci-static/nightfall-relay/relay_180.png
www/luci-static/nightfall-relay/relay_192.png
www/luci-static/nightfall-relay/relay_512.png
www/luci-static/resources/view/nightfall-relay/overview.js
usr/share/luci/menu.d/zz-nightfall-relay-overview.json
usr/share/nightfall-relay/VERSION'
( cd "$BASE/payload" && sha256sum -c "$BASE/SHA256SUMS" >/dev/null ) || fail 'Внутренняя контрольная сумма не совпала.'
hash(){ sha256sum "$1" | awk '{print $1}'; }
MANAGED="$ROOT/usr/share/nightfall-relay/.tar-managed"
if [ -L "$MANAGED" ] || { [ -e "$MANAGED" ] && [ "$(cat "$MANAGED")" != "nightfall-relay-tar-v1" ]; }; then fail "Неизвестный владелец файлов"; fi
REG='/luci-static/nightfall-relay'
MENU=usr/share/luci/menu.d/zz-nightfall-relay-overview.json
SERVICE="$ROOT/etc/init.d/nightfall-relay-history"
VOL="$ROOT/tmp/nightfall-relay-history"
TEST_HOOK="$ROOT/.relay-test-service"
# A fixture hook is available only under an explicitly isolated test root.
# No user-supplied command or caller arguments are passed to the live init scripts.
lifecycle=0
if [ -z "$ROOT" ] || [ -x "$TEST_HOOK" ]; then lifecycle=1; fi
history_ctl(){
 if [ -z "$ROOT" ]; then "$SERVICE" "$@"; else "$TEST_HOOK" history "$@"; fi
}
rpc_restart(){
 if [ -z "$ROOT" ]; then /etc/init.d/rpcd restart; else "$TEST_HOOK" rpcd restart; fi
}
volatile_validate(){
 [ ! -L "$VOL" ] || return 1
 [ -e "$VOL" ] || return 0
 [ -d "$VOL" ] || return 1
 LC_ALL=C ls -ldn "$VOL" | awk -v uid="$(id -u)" '$1=="drwx------" && $3==uid {ok=1} END{exit !ok}' || return 1
 for f in "$VOL"/samples.tsv "$VOL"/.sample.* "$VOL"/.raw.*; do
  [ ! -L "$f" ] || return 1
  [ ! -e "$f" ] || [ -f "$f" ] || return 1
 done
}
volatile_cleanup(){
 volatile_validate || return 1
 [ -d "$VOL" ] || return 0
 for f in "$VOL"/samples.tsv "$VOL"/.sample.* "$VOL"/.raw.*; do
  [ ! -e "$f" ] || rm -f "$f" || return 1
 done
 # Leave unrelated files untouched.
 rmdir "$VOL" 2>/dev/null || echo 'В /tmp оставлены неизвестные файлы; история Relay удалена.' >&2
}
history_registered(){
 # procd can hold a respawn-pending instance with running=false; check registration,
 # not just the running flag, before removing files.
 if [ -n "$ROOT" ]; then history_ctl registered;return $?;fi
 status=$(ubus call service list '{"name":"nightfall-relay-history"}' 2>/dev/null) || return 2
 jsonfilter -s "$status" -e '@' >/dev/null 2>&1 || return 2
 [ -n "$(jsonfilter -s "$status" -e '@["nightfall-relay-history"]' 2>/dev/null || :)" ]
}
update_registered(){
 if [ -n "$ROOT" ]; then "$TEST_HOOK" update registered; return $?; fi
 status=$(ubus call service list '{"name":"nightfall-relay-update-job"}' 2>/dev/null) || return 2
 jsonfilter -s "$status" -e '@' >/dev/null 2>&1 || return 2
 [ -n "$(jsonfilter -s "$status" -e '@["nightfall-relay-update-job"]' 2>/dev/null || :)" ]
}
update_stop(){
 [ "$lifecycle" = 1 ] || return 0
 if update_registered; then
  if [ -z "$ROOT" ]; then
   "$ROOT/etc/init.d/nightfall-relay-update-job" stop || return 1
  else "$TEST_HOOK" update stop || return 1; fi
 else reg=$?; [ "$reg" = 1 ] || return 1; fi
 if update_registered; then return 1; else reg=$?; [ "$reg" = 1 ]; fi
}
# Manual names and the sync credential/CA are owner data, never package files.
NAMES_SERVICE="$ROOT/etc/init.d/nightfall-relay-names-sync"
names_ctl(){ if [ -n "$ROOT" ];then "$TEST_HOOK" names "$@";else "$NAMES_SERVICE" "$@" 9>&-;fi; }
names_registered(){
 if [ -n "$ROOT" ];then names_ctl registered;return $?;fi
 status=$(ubus call service list '{"name":"nightfall-relay-names-sync"}' 2>/dev/null) || return 2
 jsonfilter -s "$status" -e '@' >/dev/null 2>&1 || return 2
 [ -n "$(jsonfilter -s "$status" -e '@["nightfall-relay-names-sync"]' 2>/dev/null || :)" ]
}
names_stop_quiet(){
 [ "$lifecycle" = 1 ] && [ -x "$NAMES_SERVICE" ] || return 0
 if names_registered;then
  # rc.common may return before procd's TERM deadline, or return nonzero
  # for an already-stopping instance. Verify actual stopped state instead.
  names_ctl stop || :
  n=0
  while names_registered;do n=$((n+1));[ "$n" -le 15 ] || return 1;[ -n "$ROOT" ] || sleep 1;done
 else s=$?;[ "$s" = 1 ] || return 1;fi
 if names_registered;then return 1;else s=$?;[ "$s" = 1 ] || return 1;fi
 ! names_ctl running >/dev/null 2>&1
}
names_clear_cache(){
 if [ -z "$ROOT" ];then
  # Discard only the known volatile feed after the service has quiesced.
  # The worker's non-blocking lock also refuses to race an active manual
  # once/configure. A never-configured relay has no directory to create.
  if [ -e /tmp/nightfall-relay-names ] || [ -L /tmp/nightfall-relay-names ];then
   /usr/libexec/nightfall-relay-names-sync clear 9>&- || return 1
  fi
 else names_ctl clear || return 1;fi
}
names_start(){
 names_ctl start || :
 n=0
 while [ "$n" -lt 6 ];do
  if names_registered && names_ctl running >/dev/null 2>&1;then return 0;fi
  n=$((n+1));[ -n "$ROOT" ] || sleep 1
 done
 return 1
}
names_stop_disable(){
 [ "$lifecycle" = 1 ] && [ -x "$NAMES_SERVICE" ] || return 0
 names_stop_quiet || return 1
 if names_ctl enabled >/dev/null 2>&1;then names_ctl disable || return 1;fi
 if names_ctl enabled >/dev/null 2>&1 || names_ctl running >/dev/null 2>&1;then return 1;fi
 if [ -z "$ROOT" ];then
  for link in /etc/rc.d/[SK]??nightfall-relay-names-sync;do [ ! -e "$link" ] && [ ! -L "$link" ] || return 1;done
 fi
 names_clear_cache
}
update_state_validate(){
 [ -d "$UPDATE_DIR" ] || return 0
 for f in state.json offer.json offer.sig last-check job install.log recovery; do
  [ ! -L "$UPDATE_DIR/$f" ] || return 1
  if [ -e "$UPDATE_DIR/$f" ]; then
   [ -f "$UPDATE_DIR/$f" ] && LC_ALL=C ls -ldn "$UPDATE_DIR/$f" | awk -v uid="$(id -u)" '$1=="-rw-------" && $3==uid {ok=1} END{exit !ok}' || return 1
  fi
 done
}
update_state_cleanup(){
 update_state_validate || return 1
 [ -d "$UPDATE_DIR" ] || return 0
 for f in state.json offer.json offer.sig last-check job install.log recovery; do
  [ ! -e "$UPDATE_DIR/$f" ] || rm -f "$UPDATE_DIR/$f" || return 1
 done
}
history_stop_disable(){
 [ "$lifecycle" = 1 ] || return 0
 [ -x "$SERVICE" ] || return 1
 failed=0
 if history_registered; then
  history_ctl stop || failed=1
 else
  reg=$?; [ "$reg" = 1 ] || failed=1
 fi
 # Always disable, including an enable operation that created only one boot link.
 history_ctl disable || failed=1
 if history_registered; then failed=1; else reg=$?; [ "$reg" = 1 ] || failed=1; fi
 if history_ctl running >/dev/null 2>&1 || history_ctl enabled >/dev/null 2>&1; then failed=1; fi
 if [ -z "$ROOT" ]; then
  for link in /etc/rc.d/[SK]??nightfall-relay-history; do
   [ ! -e "$link" ] && [ ! -L "$link" ] || failed=1
  done
 fi
 [ "$failed" = 0 ]
}
history_start_enable(){
 history_ctl enable && history_ctl enabled || return 1
 # The service belongs solely to this package. A reinstall never creates a second process.
 if ! history_ctl running >/dev/null 2>&1; then history_ctl start || return 1; fi
 n=0
 while [ "$n" -lt 5 ]; do
  history_ctl running >/dev/null 2>&1 && return 0
  [ -n "$ROOT" ] || sleep 1
  n=$((n+1))
 done
 return 1
}
LED="$ROOT/etc/init.d/nightfall-relay-leds"
LED_HELPER="$ROOT/usr/libexec/nightfall-relay-leds"
led_ctl(){ if [ -n "$ROOT" ];then "$TEST_HOOK" leds "$@";else "$LED" "$@" 9>&-;fi; }
led_registered(){
 if [ -n "$ROOT" ];then led_ctl registered;return $?;fi
 response=$(ubus call service list '{"name":"nightfall-relay-leds"}' 2>/dev/null)||return 2
 jsonfilter -s "$response" -e '@' >/dev/null 2>&1 || return 2
 [ -n "$(jsonfilter -s "$response" -e '@["nightfall-relay-leds"]' 2>/dev/null || :)" ]
}
# procd service delete requests termination, but the service instance may
# remain listed until SIGTERM cleanup finishes. rc.common's stop can also
# return nonzero for an already-inactive service. Verify quiescence rather
# than treating either the exit status or one immediate query as definitive.
led_process_active(){
 [ -z "$ROOT" ] || return 1
 for cf in /proc/[0-9]*/cmdline;do
  [ -r "$cf" ] || continue
  if tr '\000' '\n' 2>/dev/null <"$cf" | awk '
   NR<=2&&$0=="/usr/libexec/nightfall-relay-leds"{helper=NR;next}
   helper&&NR==helper+1&&($0=="status"||$0=="night"||$0=="restore"){readwrite=1}
   END{exit !(helper&&!readwrite)}';then return 0;fi
 done
 return 1
}
led_quiet(){
 if led_registered;then return 1;else x=$?;[ "$x" = 1 ] || return 2;fi
 if led_process_active;then return 1;fi
 return 0
}
led_stop(){
 stop_rc=0
 if led_registered;then led_ctl stop || stop_rc=$?
 else x=$?;[ "$x" = 1 ] || return 1;fi
 # A stopped/absent service and no helper process are the success criteria.
 # Bounded by 12 seconds; failure never authorizes forced kill or overwrite.
 n=0
 until led_quiet;do
  n=$((n+1));[ "$n" -lt 12 ] || { printf 'Не подтверждена остановка LED после ожидания (stop rc=%s).\n' "$stop_rc" >&2;return 1; }
  [ -n "$ROOT" ] || sleep 1
 done
 return 0
}
led_recover(){
 if [ -n "$ROOT" ];then led_ctl restore
 elif [ ! -e /tmp/nightfall-relay-leds ] && [ ! -L /tmp/nightfall-relay-leds ];then return 0
 else "$LED_HELPER" restore 9>&-;fi
}
led_start(){
 # As with stop, the observable service state is the confirmation.
 start_rc=0;led_ctl start || start_rc=$?
 n=0
 while [ "$n" -lt 6 ];do
  if led_ctl running >/dev/null 2>&1;then
   if [ -n "$ROOT" ];then return 0;fi
   # Only new helper implements a read-only status command. Do not execute it
   # on legacy build during rollback (legacy helper would start its loop).
   case "$(cat "$ROOT/usr/share/nightfall-relay/VERSION")" in 0.1.0-alpha14|0.1.0-alpha15|0.1.0-alpha16|0.1.0-alpha17|0.1.0-alpha18|0.1.0-alpha19|0.1.0-alpha20|0.1.0-alpha21|0.1.0-alpha22|0.1.0-alpha23|0.1.0-alpha24|0.1.0-alpha25|0.1.0|0.1.1|0.1.2|0.1.3) :;;*)return 0;;esac
   v=$("$LED_HELPER" status 9>&- 2>/dev/null || :);case "${v%%|*}" in good|fair|weak|none|night|unknown)return 0;;esac
  fi
  [ -n "$ROOT" ] || sleep 1
  n=$((n+1))
 done
 printf 'Не подтверждён запуск LED (start rc=%s).\n' "$start_rc" >&2
 return 1
}
INSTALLED=$(cat "$ROOT/usr/share/nightfall-relay/VERSION" 2>/dev/null || :)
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
OLD=''; OLDLIST=''; PRESERVE_STOCK=0
# Independently-developed alpha6 and alpha18 builds share versions. Match one complete
# manifest, not a combination of the individual checksums.
matches_manifest(){
 [ -f "$1" ] && [ ! -L "$1" ] || return 1
 # Only a manifest authenticated by the archive checksum table is eligible.
 [ "$(awk -v d="${1##*/}" '$2==d{print $1}' "$BASE/UPGRADE-SHA256SUMS")" = "$(hash "$1")" ] || return 1
 while read -r sum f;do
  [ -n "$f" ] && [ ! -L "$ROOT/$f" ] || return 1
  if [ "$f" = "$MENU" ] && [ ! -e "$ROOT/$f" ];then continue;fi
  [ -f "$ROOT/$f" ] && [ "$(hash "$ROOT/$f")" = "$sum" ] || return 1
 done < "$1"
 # Reject a partial or mixed installation of newer owned files, even if a
 # particular file happens to be identical to the new package.
 for f in $FILES;do
  if [ -e "$ROOT/$f" ] || [ -L "$ROOT/$f" ];then
   awk -v d="$f" '$2==d{found=1} END{exit !found}' "$1" || return 1
  fi
 done
}
if [ "$ACTION" = upgrade ] || [ "$ACTION" = check-upgrade ];then
 [ -f "$MANAGED" ] || fail 'Обновление возможно только для ранее установленного TAR Relay.'
 OLD=$(cat "$ROOT/usr/share/nightfall-relay/VERSION" 2>/dev/null || :)
 case "$OLD" in
  0.1.0-alpha[1-9]|0.1.0-alpha1[0-9]|0.1.0-alpha20|0.1.0-alpha21|0.1.0-alpha22|0.1.0-alpha23|0.1.0-alpha24|0.1.0-alpha25|0.1.0|0.1.1|0.1.2) ;;
  *) fail "Нет проверенного перехода с версии $OLD; используйте install для новой установки или той же версии.";;
 esac
 ( cd "$BASE/upgrade" && sha256sum -c "$BASE/UPGRADE-SHA256SUMS" >/dev/null ) || fail 'Таблица предыдущих версий повреждена.'
 case "$OLD" in
  0.1.0) set -- "$BASE/upgrade/$OLD.sha256" "$BASE/upgrade/$OLD-ba6527b.sha256" ;;
  0.1.0-alpha6) set -- "$BASE/upgrade/$OLD.sha256" "$BASE/upgrade/$OLD-signed.sha256" ;;
  0.1.0-alpha18) set -- "$BASE/upgrade/$OLD-owner.sha256" "$BASE/upgrade/$OLD-other.sha256" ;;
  0.1.0-alpha22) set -- "$BASE/upgrade/0.1.0-alpha22-test-a419.sha256" "$BASE/upgrade/0.1.0-alpha22-test-r2.sha256" ;;
  *) set -- "$BASE/upgrade/$OLD.sha256" ;;
 esac
 for candidate in "$@";do
  if matches_manifest "$candidate";then OLDLIST=$candidate;break;fi
 done
 [ -n "$OLDLIST" ] || fail "Файлы версии $OLD изменены, отсутствуют или смешаны из разных сборок."
 if [ ! -e "$ROOT/$MENU" ] && awk -v d="$MENU" '$2==d{f=1} END{exit !f}' "$OLDLIST";then PRESERVE_STOCK=1;fi
fi
# Do not operate through a file symlink or change peer packages. OpenWrt standard shared directories
# may themselves be links (e.g. /var), but all destinations below are static /usr or /www paths.
for f in $FILES; do
 [ ! -L "$ROOT/$f" ] || fail "Символическая ссылка: /$f"
 if [ -e "$ROOT/$f" ]; then
   [ -f "$MANAGED" ] && [ -f "$ROOT/$f" ] || fail "Файл уже занят: /$f"
   h=$(hash "$ROOT/$f")
   if [ "$h" != "$(hash "$BASE/payload/$f")" ]; then
    { [ "$ACTION" = upgrade ] || [ "$ACTION" = check-upgrade ]; } && [ "$h" = "$(awk -v d="$f" '$2==d {print $1;exit}' "$OLDLIST")" ] || fail "Файл уже занят или изменён: /$f"
   fi
 fi
done
# The native overview itself is never overwritten. The late menu extension is supported only
# against the stock entry and stock template we verified; refuse competing overview replacements.
if [ "$ACTION" = check ] || [ "$ACTION" = check-upgrade ] || [ "$ACTION" = install ] || [ "$ACTION" = upgrade ]; then
 command -v jsonfilter >/dev/null 2>&1 || fail 'Требуется штатный jsonfilter.'
 STOCK="$ROOT/usr/share/luci/menu.d/luci-mod-status.json"
 [ -f "$ROOT/usr/share/ucode/luci/template/admin_status/index.ut" ] && [ -f "$STOCK" ] || fail 'Штатный обзор не найден.'
 [ "$(jsonfilter -i "$STOCK" -e '@["admin/status/overview"].action.path')" = admin_status/index ] &&
 [ "$(jsonfilter -i "$STOCK" -e '@["admin/status/overview"].action.type')" = template ] &&
 [ "$(jsonfilter -i "$STOCK" -e '@["admin/status/overview"].depends.acl[*]')" = luci-mod-status-index ] || fail 'Штатный маршрут обзора изменился; сначала проверьте совместимость.'
 for f in "$ROOT"/usr/share/luci/menu.d/*.json; do
  [ "$f" != "$STOCK" ] && [ "$f" != "$ROOT/$MENU" ] || continue
  [ -f "$f" ] || continue
  [ -z "$(jsonfilter -i "$f" -e '@["admin/status/overview"]' 2>/dev/null || :)" ] || fail "Есть другое расширение обзора: $f"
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
 [ -f "$MANAGED" ] || fail 'Панель не установлена.'
 volatile_validate || fail 'Небезопасный путь временной истории Relay; ничего не удалено.'
 update_state_validate || fail 'Небезопасное временное состояние обновлений; ничего не удалено.'
 if [ -z "$ROOT" ]; then
  [ "$(uci -q get luci.main.mediaurlbase || :)" != "$REG" ] || fail 'Сначала выберите другую активную тему LuCI (например Bootstrap).'
  old=$(uci -q get luci.themes.NightfallRelay || :)
  if [ "$old" = "$REG" ]; then
   [ -z "$(uci -q changes luci)" ] || fail 'Сначала завершите изменения LuCI.'
  fi
 fi
 names_stop_disable || fail 'Не удалось остановить синхронизацию имён. Файлы сохранены.'
 update_stop || fail 'Не удалось остановить службу обновления Relay. Файлы сохранены.'
 if [ "$lifecycle" = 1 ] && [ -x "$LED" ];then
  led_stop && led_recover && led_ctl disable || fail 'Не удалось остановить/восстановить светодиоды. Файлы сохранены.'
 fi
 # Night schedule and trusted public key are owner-owned settings; do not delete.

 history_stop_disable || fail 'Не удалось остановить или отключить историю Relay. Файлы сохранены.'
 update_state_cleanup || fail 'Не удалось безопасно удалить временное состояние обновления Relay. Файлы пакета сохранены.'
 volatile_cleanup || fail 'Не удалось безопасно удалить временную историю Relay. Файлы пакета сохранены.'
 if [ -z "$ROOT" ] && [ "$old" = "$REG" ]; then
  uci delete luci.themes.NightfallRelay; uci commit luci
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
 # Validate theme prerequisites before stopping any service. Checks never modify LuCI.
 RELAY_THEME_CHECK=1 sh "$BASE/activate-theme.sh" || fail 'Проверьте настройки темы LuCI.'
 if [ "$ACTION" = check ] || [ "$ACTION" = check-upgrade ];then
  if [ "$ACTION" = check-upgrade ];then
   printf 'OK: переход %s → %s, точный манифест %s, LuCI и запас места проверены. Изменений нет.\n' "$OLD" "$(cat "$BASE/payload/usr/share/nightfall-relay/VERSION")" "${OLDLIST##*/}"
  else echo 'OK: LuCI и контрольные суммы проверены. Изменений нет.';fi
  exit 0
 fi
 NEW_SERVICE=0
 case "$INSTALLED" in 0.1.0-alpha[5-9]|0.1.0-alpha1[0-9]|0.1.0-alpha20|0.1.0-alpha21|0.1.0-alpha22|0.1.0-alpha23|0.1.0-alpha24|0.1.0-alpha25|0.1.0|0.1.1|0.1.2|0.1.3) :;; *)

  NEW_SERVICE=1
  volatile_validate || fail 'Небезопасный путь временной истории Relay; ничего не установлено.'
 ;;esac
 # Transaction log and backup exist only for this short installation. During upgrade,
 # every replaced file has its original bytes saved in /tmp before atomic replacement.
 stage=$(mktemp -d); led_was_running=0;led_stopped=0;led_started=0;names_was_active=0;names_stopped=0;names_started=0;log="$stage/log"; :>"$log"; current=''; ok=0; activation_attempted=0; rpc_attempted=0
 cleanup(){
  rc=$?; trap - EXIT; failure=0; can_restore=1
  if [ "$ok" != 1 ]; then
   if [ "$names_started" = 1 ];then names_stop_quiet && names_clear_cache || { failure=1;can_restore=0; };fi
   if [ "$led_started" = 1 ];then led_stop && led_recover || { failure=1;can_restore=0; };fi
   # Stop/disable the newly introduced service before swapping its executable files back.
   if [ "$activation_attempted" = 1 ]; then
    history_stop_disable || { failure=1; can_restore=0; echo 'Остановить новую службу не удалось; установленные файлы оставлены, резервные копии сохранены.' >&2; }
    if [ "$can_restore" = 1 ]; then volatile_cleanup || failure=1; fi
   fi
   if [ "$can_restore" = 1 ]; then
    while IFS= read -r made; do
     [ -n "$made" ] || continue
     dest="$ROOT/$made"
     if [ -f "$stage/old/$made" ]; then
       tmp=$(mktemp "${dest%/*}/.nr-rollback.XXXXXX") || { failure=1;continue; }
       if ! cp -p "$stage/old/$made" "$tmp" || ! mv "$tmp" "$dest"; then rm -f "$tmp";failure=1;fi
     else rm -f "$dest" || failure=1
     fi
    done < "$log"
    if [ "$led_stopped" = 1 ] && [ "$led_was_running" = 1 ];then led_start || failure=1;fi
    if [ "$rpc_attempted" = 1 ]; then rpc_restart || { failure=1; echo 'Восстановленные файлы RPC не удалось перечитать; проверьте /etc/init.d/rpcd restart.' >&2; }; fi
    if [ "$names_stopped" = 1 ] && [ "$names_was_active" = 1 ];then names_start || failure=1;fi
   fi
   [ "$failure" = 0 ] || echo "Откат потребует ручной проверки. Резервные файлы: $stage/old" >&2
  fi
  [ -z "$current" ] || rm -f "$current"
  [ "$failure" != 0 ] || rm -rf "$stage"
  [ "$failure" = 0 ] || rc=1
  exit "$rc"
 }
 trap cleanup EXIT;trap 'exit 1' HUP INT TERM
 if [ "$lifecycle" = 1 ] && [ "$ACTION" = upgrade ] && [ -x "$NAMES_SERVICE" ];then
  if names_registered;then names_was_active=1
  else reg=$?;[ "$reg" = 1 ] || fail 'Не удалось определить состояние синхронизации имён.';fi
  if ! names_stop_quiet;then
   if names_registered;then :;else reg=$?;[ "$reg" != 1 ] || names_stopped=1;fi
   fail 'Не удалось остановить прежнюю синхронизацию имён; файлы сохранены.'
  fi
  names_stopped=1
  names_clear_cache || fail 'Не удалось безопасно очистить временные имена; файлы сохранены.'
 fi
 if [ "$lifecycle" = 1 ] && [ "$ACTION" = upgrade ] && [ -x "$LED" ];then
  if [ -z "$ROOT" ];then
   # Only detect an explicitly invoked demo helper (never kill other processes).
   for f in /proc/[0-9]*/cmdline;do
    [ -r "$f" ] || continue
    if tr '\000' '\n' <"$f" 2>/dev/null | awk '$0=="/usr/libexec/nightfall-relay-leds"{helper=1;next} helper&&$0=="demo"{f=1;exit} END{exit !f}';then fail 'Дождитесь окончания демонстрации LED перед обновлением.';fi
   done
  fi
  if led_ctl running >/dev/null 2>&1;then led_was_running=1;fi
  if ! led_stop;then
   # It may have finished between the last check and return. If so, remember
   # to restart the original running service on rollback; never start twice.
   if led_quiet;then led_stopped=1;fi
   fail 'Не удалось подтвердить остановку прежней индикации; файлы не заменены.'
  fi
  led_stopped=1
  case "$INSTALLED" in 0.1.0-alpha14|0.1.0-alpha15|0.1.0-alpha16|0.1.0-alpha17|0.1.0-alpha18|0.1.0-alpha19|0.1.0-alpha20|0.1.0-alpha21|0.1.0-alpha22|0.1.0-alpha23|0.1.0-alpha24|0.1.0-alpha25|0.1.0|0.1.1|0.1.2|0.1.3) led_recover || fail 'Не восстановлены прежние свойства LED.';;esac
 fi
 for f in $FILES; do
   [ "$f" != "$MENU" ] || [ "$PRESERVE_STOCK" != 1 ] || continue
   dest="$ROOT/$f"; dir=${dest%/*}
   if [ -f "$dest" ]; then
     [ "$(hash "$dest")" != "$(hash "$BASE/payload/$f")" ] || continue
     mkdir -p "$stage/old/${f%/*}"
     cp -p "$dest" "$stage/old/$f"
     [ "$(hash "$dest")" = "$(hash "$stage/old/$f")" ] || fail "Резервная копия не совпала: /$f"
   fi
   mkdir -p "$dir"
   current=$(mktemp "$dir/.nr-file.XXXXXX")
   cp "$BASE/payload/$f" "$current"
   case "$f" in usr/libexec/rpcd/nightfall.relay.names|usr/libexec/nightfall-relay-names-sync|etc/init.d/nightfall-relay-names-sync|usr/libexec/rpcd/nightfall.relay|usr/libexec/nightfall-relay-sampler|usr/libexec/nightfall-relay-history|etc/init.d/nightfall-relay-history|usr/libexec/nightfall-relay-update|usr/libexec/rpcd/nightfall.relay.update|etc/init.d/nightfall-relay-update-job|usr/libexec/nightfall-relay-leds|etc/init.d/nightfall-relay-leds) chmod 0755 "$current";; *) chmod 0644 "$current";; esac
   [ "$(hash "$BASE/payload/$f")" = "$(hash "$current")" ] || fail "Повреждён /$f"
   printf '%s\n' "$f" >> "$log"
   mv "$current" "$dest";current=''
 done
 if [ ! -f "$MANAGED" ]; then
  current=$(mktemp "$ROOT/usr/share/nightfall-relay/.nr-file.XXXXXX"); printf "%s\n" nightfall-relay-tar-v1 > "$current"; chmod 0644 "$current"; printf '%s\n' usr/share/nightfall-relay/.tar-managed >> "$log"; mv "$current" "$MANAGED"; current='';
 fi
 if [ "$lifecycle" = 1 ]; then
  if [ "$NEW_SERVICE" = 1 ]; then
   activation_attempted=1
   history_start_enable || fail 'Не удалось включить/запустить временную историю Relay; выполняется откат.'
  fi
  if [ "$led_was_running" = 1 ];then led_started=1;led_start || fail 'Не запустилась ранее работавшая индикация LED; выполняется откат.';fi
  rpc_attempted=1
  rpc_restart || fail 'LuCI не перечитал RPC; выполняется откат.'
  if [ "$names_was_active" = 1 ];then
   names_started=1
   names_start || fail 'Не запустилась ранее работавшая синхронизация имён; выполняется откат.'
  fi
 fi
 # Commit the staged LuCI configuration last, after all fallible service work.
 RELAY_THEME_CHECK=0 sh "$BASE/activate-theme.sh" || fail 'Не удалось включить тему NightfallRelay. Выполняется откат.'
 ok=1
fi
if [ "$ACTION" = remove ] && [ "$lifecycle" = 1 ]; then
 rpc_restart || fail 'Файлы удалены. Не удалось перечитать RPC; проверьте /etc/init.d/rpcd restart.'
fi
case "$ACTION" in install|upgrade) if [ "$PRESERVE_STOCK" = 1 ]; then echo 'Обновлено: сохранён штатный обзор. Новая панель: Статус → Nightfall Relay.'; else echo 'Установлено. Войдите в LuCI заново: Статус → Обзор (полная новая страница). Штатный обзор доступен по ссылке. Сетевые настройки сохранены.'; fi;; remove) echo 'Nightfall Relay удалён. Сетевые настройки не менялись.';; esac
