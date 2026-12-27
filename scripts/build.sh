#!/bin/sh
set -eu
export LC_ALL=C
cd "$(dirname "$0")/.."; v=$(cat VERSION); base="nightfall-relay-$v"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/$base" dist;cp -R payload "$out/$base/payload"
cp scripts/activate-theme.sh install.sh README.md LICENSE NOTICE.upstream CHANGELOG.md TESTING.md "$out/$base/"
# Ship only public manuals, never screenshots, fixtures or configuration from a working tree.
mkdir -p "$out/$base/docs"
for manual in COMMANDS DEVICE-NAMES UPDATES FAQ PHONE PHONE.en PHONE.zh-CN LOCALIZATION GUIDE.en GUIDE.zh-CN; do
  cp "docs/$manual.md" "$out/$base/docs/"
done
# Optional, explicitly committed owner public key only; no secrets or untracked key material.
if [ -e release-key.pub ] || [ -L release-key.pub ];then
 [ -f release-key.pub ] && [ ! -L release-key.pub ] && [ "$(wc -c < release-key.pub)" -le 512 ]
 awk 'NR==1&&/^untrusted comment: /{c=1} NR==2&&length($0)==56&&/^RW[A-Za-z0-9+\/]+$/{k=1} END{exit !(NR==2&&c&&k)}' release-key.pub
 cp release-key.pub "$out/$base/release-key.pub"
fi
cp -R upgrade "$out/$base/"; (cd "$out/$base/upgrade"; sha256sum *.sha256 > ../UPGRADE-SHA256SUMS)
(cd "$out/$base/payload"; find . -type f | LC_ALL=C sort | xargs sha256sum > ../SHA256SUMS)
chmod 755 "$out/$base/payload/usr/libexec/rpcd/nightfall.relay.names" "$out/$base/payload/usr/libexec/nightfall-relay-names-sync" "$out/$base/payload/etc/init.d/nightfall-relay-names-sync" "$out/$base/payload/usr/libexec/rpcd/nightfall.relay" \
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
