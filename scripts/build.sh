#!/bin/sh
set -eu
cd "$(dirname "$0")/.."; v=$(cat VERSION); base="nightfall-relay-$v"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/$base" dist;cp -R payload "$out/$base/payload"
cp install.sh README.md LICENSE NOTICE.upstream CHANGELOG.md "$out/$base/"
mkdir -p "$out/$base/docs";cp docs/UPDATES.md "$out/$base/docs/"
cp -R upgrade "$out/$base/"; (cd "$out/$base/upgrade"; sha256sum *.sha256 > ../UPGRADE-SHA256SUMS)
(cd "$out/$base/payload"; find . -type f | LC_ALL=C sort | xargs sha256sum > ../SHA256SUMS)
chmod 755 "$out/$base/payload/usr/libexec/rpcd/nightfall.relay" \
 "$out/$base/payload/usr/libexec/nightfall-relay-sampler" \
 "$out/$base/payload/usr/libexec/nightfall-relay-history" \
 "$out/$base/payload/etc/init.d/nightfall-relay-history" \
 "$out/$base/payload/usr/libexec/nightfall-relay-update" \
 "$out/$base/payload/usr/libexec/rpcd/nightfall.relay.update" \
 "$out/$base/payload/etc/init.d/nightfall-relay-update-job"
tar --format=ustar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$out" -cf - "$base" | gzip -n -9 > "dist/$base.tar.gz"
(cd dist; sha256sum "$base.tar.gz" > "$base.tar.gz.sha256")
printf 'Archive: ';wc -c < "dist/$base.tar.gz"
printf 'Installed file bytes: '; wc -c $(find payload -type f | LC_ALL=C sort) | tail -1
