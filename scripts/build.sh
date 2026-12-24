#!/bin/sh
set -eu
cd "$(dirname "$0")/.."; v=$(cat VERSION); base="nightfall-relay-$v"
# Keep the delivered software version, the browser marker and APK metadata in sync.
[ "$(cat payload/usr/share/nightfall-relay/VERSION)" = "$v" ] || { echo 'Update payload VERSION' >&2; exit 1; }
grep -Fxq "PKG_VERSION:=$(printf '%s' "$v" | tr '-' '_')" Makefile || { echo 'Update APK metadata version' >&2; exit 1; }
grep -Fxq "const updaterVersion='$v';" payload/www/luci-static/resources/view/nightfall-relay/overview.js || { echo 'Update browser version marker' >&2; exit 1; }
# A TAR release does not change the stock LuCI resource revision. Refuse an
# archive whose native page would still request JS/CSS under the old revision.
grep -Fq "L.env.resource_version = 'nightfall-$v';" payload/usr/share/ucode/luci/template/nightfall-relay/overview.ut || { echo 'Update the LuCI module resource revision' >&2; exit 1; }
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/$base" dist;cp -R payload "$out/$base/payload"
cp install.sh README.md LICENSE NOTICE.upstream CHANGELOG.md TESTING.md "$out/$base/"
mkdir -p "$out/$base/docs";cp docs/UPDATES.md docs/COMMANDS.md "$out/$base/docs/"
# Optional, explicitly committed owner public key only; no secrets or untracked key material.
if [ -e release-key.pub ] || [ -L release-key.pub ];then
 [ -f release-key.pub ] && [ ! -L release-key.pub ] && [ "$(wc -c < release-key.pub)" -le 512 ]
 awk 'NR==1&&/^untrusted comment: /{c=1} NR==2&&length($0)==56&&/^RW[A-Za-z0-9+\/]+$/{k=1} END{exit !(NR==2&&c&&k)}' release-key.pub
 cp release-key.pub "$out/$base/release-key.pub"
fi
cp -R upgrade "$out/$base/"; (cd "$out/$base/upgrade"; sha256sum *.sha256 > ../UPGRADE-SHA256SUMS)
(cd "$out/$base/payload"; find . -type f | LC_ALL=C sort | xargs sha256sum > ../SHA256SUMS)
chmod 755 "$out/$base/payload/usr/libexec/rpcd/nightfall.relay" \
 "$out/$base/payload/usr/libexec/nightfall-relay-sampler" \
 "$out/$base/payload/usr/libexec/nightfall-relay-history" \
 "$out/$base/payload/etc/init.d/nightfall-relay-history" \
 "$out/$base/payload/usr/libexec/nightfall-relay-update" \
 "$out/$base/payload/usr/libexec/rpcd/nightfall.relay.update" \
 "$out/$base/payload/etc/init.d/nightfall-relay-update-job" \
 "$out/$base/payload/usr/libexec/nightfall-relay-leds" \
 "$out/$base/payload/etc/init.d/nightfall-relay-leds"
tar --format=ustar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$out" -cf - "$base" | gzip -n -9 > "dist/$base.tar.gz"
(cd dist; sha256sum "$base.tar.gz" > "$base.tar.gz.sha256")
printf 'Archive: ';wc -c < "dist/$base.tar.gz"
printf 'Installed file bytes: '; wc -c $(find payload -type f | LC_ALL=C sort) | tail -1
