#!/bin/sh
# Pinned official x86-64 OpenWrt fixture for native ash, ucode, usign and LuCI.
set -eu
[ "$#" = 1 ] || exit 2
out=$1;mkdir -p "$out";cd "$out"
name=openwrt-25.12.7-x86-64-rootfs.tar.gz
if [ ! -f "$name" ];then
 curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --tlsv1.2 --max-time 120 --max-filesize 10485760 \
  "https://downloads.openwrt.org/releases/25.12.7/targets/x86/64/$name" -o "$name"
fi
printf '%s  %s\n' abfb7f4c6d9bd0be7da610ae4eff3918a64c8c4373e9128d653adc27535e8651 "$name" | sha256sum -c -
[ ! -e rootfs ] || { [ -f rootfs/lib/libc.so ] && exit 0;exit 1; }
mkdir rootfs;tar --no-same-owner --no-same-permissions -xzf "$name" -C rootfs
