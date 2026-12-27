#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Last step of a TAR transaction. Also sourced by OpenWrt uci-defaults for APK.
(
 set -eu
 root=${RELAY_TEST_ROOT:-}
 theme=/luci-static/nightfall-relay
 templates="$root/usr/share/ucode/luci/template/themes"
 config="$root/etc/config/luci"
 for f in header.ut footer.ut sysauth.ut;do
  if [ ! -s "$templates/bootstrap/$f" ];then
   echo 'Bootstrap отсутствует. Сохранено текущее оформление LuCI.' >&2
   exit 0
  fi
 done
 if [ ! -s "$root/www/luci-static/bootstrap/cascade.css" ];then
  echo 'Нет стилей Bootstrap. Сохранено текущее оформление LuCI.' >&2
  exit 0
 fi
 [ -f "$config" ] && [ ! -L "$config" ] || exit 1
 check_clean(){
  changes=$(uci -q -c "$root/etc/config" changes luci) || return 1
  [ -z "$changes" ] || { echo 'Сначала примените или отмените несохранённые изменения LuCI.' >&2;return 1; }
 }
 check_clean
 umask 077
 work=$(mktemp -d)
 tmp=''
 trap 'if [ -n "$tmp" ];then rm -f "$tmp";fi;rm -rf "$work"' EXIT
 trap 'exit 1' HUP INT TERM
 mkdir "$work/config" "$work/delta"
 cp "$config" "$work/original"
 cp "$work/original" "$work/config/relaytheme"
 # A private copy and separate package name keep other LuCI transactions intact.
 cfg(){ uci -q -c "$work/config" -t "$work/delta" "$@"; }
 [ "$(cfg get relaytheme.main)" = core ] || exit 1
 [ "$(cfg get relaytheme.themes)" = internal ] || exit 1
 registered=$(cfg get relaytheme.themes.NightfallRelay || :)
 if [ -n "$registered" ] && [ "$registered" != "$theme" ];then
  echo 'Имя NightfallRelay уже занято другой темой.' >&2;exit 1
 fi
 if [ "${RELAY_THEME_CHECK:-0}" = 1 ];then exit 0;fi
 for f in header.ut footer.ut sysauth.ut;do [ -s "$templates/nightfall-relay/$f" ] || exit 1;done
 [ -s "$root/www$theme/cascade.css" ] || exit 1
 if [ "$registered" = "$theme" ] && [ "$(cfg get relaytheme.main.mediaurlbase)" = "$theme" ];then exit 0;fi
 cfg set "relaytheme.themes.NightfallRelay=$theme"
 cfg set "relaytheme.main.mediaurlbase=$theme"
 cfg commit relaytheme
 cmp -s "$work/original" "$work/config/relaytheme" && exit 1
 [ "$(cfg get relaytheme.themes.NightfallRelay)" = "$theme" ] || exit 1
 [ "$(cfg get relaytheme.main.mediaurlbase)" = "$theme" ] || exit 1
 tmp=$(mktemp "$root/etc/config/.nightfall-luci.XXXXXX")
 cp -p "$config" "$tmp"
 cat "$work/config/relaytheme" >"$tmp"
 check_clean
 cmp -s "$work/original" "$config" || exit 1
 mv -f "$tmp" "$config"
 tmp=''
)
