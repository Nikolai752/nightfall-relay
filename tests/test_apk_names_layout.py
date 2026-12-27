#!/usr/bin/env python3
"""Exercise the actual SDK packaging recipe in an isolated staging directory.

No host init operation or target installation. The standard APK postinst can
only enable packaged init.d entries, so the optional network worker is absent
even if an operator retains a previous credential file.
"""
from pathlib import Path
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
NAME = "luci-app-nightfall-relay"
key = "define Package/" + NAME + "/install\n"
make = (ROOT / "Makefile").read_text()
assert make.count(key) == 1
body = make.split(key, 1)[1].split("\nendef", 1)[0]
local = ["lib/upgrade/keep.d/nightfall-relay", "usr/libexec/rpcd/nightfall.relay.names", "usr/share/nightfall-relay/names.uc",
         "usr/share/rpcd/acl.d/luci-app-nightfall-relay-names.json"]
network = ["etc/init.d/nightfall-relay-names-sync", "usr/libexec/nightfall-relay-names-sync",
           "usr/share/nightfall-relay/names-sync.uc"]
with tempfile.TemporaryDirectory() as td:
    dest = Path(td) / "staging"
    rules = Path(td) / "layout.mk"
    rules.write_text("INSTALL_DIR := install -d\nCP := cp -fpR\nRM := rm -f\n" + key + body +
                     "\nendef\nall:\n\t$(call Package/" + NAME + "/install," + str(dest) + ")\n")
    subprocess.run(["make", "--silent", "-f", str(rules)], cwd=ROOT, check=True)
    assert (dest/'etc/uci-defaults/99-nightfall-relay-theme').read_bytes()==(ROOT/'scripts/activate-theme.sh').read_bytes()
    for name in local:
        assert (dest / name).read_bytes() == (ROOT / "payload" / name).read_bytes(), name
    for name in network:
        assert not (dest / name).exists(), name
    version = (ROOT / "VERSION").read_text().strip()
    package = "nightfall-relay-" + version
    with tarfile.open(ROOT / "dist" / (package + ".tar.gz")) as archive:
        for name in local + network:
            assert archive.getmember(package + "/payload/" + name).isfile(), name
        # Only the list of private paths is shipped, not runtime contents.
        private=(ROOT/"payload/lib/upgrade/keep.d/nightfall-relay").read_text().splitlines()
        assert private == ["/etc/nightfall-relay-names.json", "/etc/nightfall-relay-names-sync.json", "/etc/nightfall-relay-names-sync.ca", "/etc/nightfall-relay-leds.conf", "/etc/nightfall-relay-update.pub"]
        for path in private:
            assert package+"/payload"+path not in archive.getnames()
            assert not (dest/path.lstrip("/")).exists()

print("PASS: real package file layout, APK includes manual names but no auto-startable upstream worker; TAR retains both.")
