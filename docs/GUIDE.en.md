# Nightfall Relay 0.1.3 — English guide

[Русский README](../README.md) · [简体中文指南](GUIDE.zh-CN.md) · [Phone app](PHONE.en.md) · [Changelog](../CHANGELOG.md) · [UI language](LOCALIZATION.md)

Nightfall Relay is a lightweight native LuCI dashboard for an OpenWrt repeater/access point, not firmware or a replacement for the main Nightfall router theme. It monitors local WDS/AP links, clients, RSSI/PHY, LAN gateway latency and loss, passive radio survey, and system resources. The Windows 11 Fluent-style interface retains the owner's design, with separate detail windows, light/dark palettes, visible history gaps and animations driven only by fresh byte-counter deltas. Russian and English UI are available. The project is authored and maintained by **Nikolai752 (YaFokusnik)** with contributions from Codex (Apache-2.0). Previous gallery screenshots use synthetic alpha22 data, not a physical 0.1.3 device.

## Liquid Glass (since 0.1.2)

**Native shell update (0.1.3):** the same navigation, geometry, typography, controls, tables, tabs and dialogs throughout NightfallRelay. From 1100 px the rail is shared by Fluent and Glass; mobile has one menu button. The native menu now offers the same browser-local colour and material selectors. Long native dialogs scroll internally; narrow data tables scroll locally, diagnostics forms stack. Glass uses one blurred surface and tinted nested elements; opaque Fluent retains the same layout. Stock LuCI actions, permissions, services and data are unchanged.


Press **Glass** beside the dashboard colour selector; press again for Fluent. Light, dark and automatic colour selection work independently. This choice is stored only in this browser; switching does not affect the router, cards or RAM history. With the optional **NightfallRelay** LuCI theme the native menu and sign-in form share the material; with other LuCI themes it is confined to the Relay dashboard. Reduced transparency, increased contrast and browsers without backdrop blur use opaque surfaces.

The [main theme’s Liquid Glass preset](https://github.com/Nikolai752/nightfall-openwrt/tree/8f42c81b9071901a027391f47241bae37cefa625) supplies the four Mica glows, card fill and opacity, rim and inner highlight. From 1100 px the dashboard’s native menu sits on the left; phones keep the existing menu button. This does not add primary-router functions to the repeater.

Beside the main theme: [light](screenshots/glass-vs-nightfall-light.webp) · [dark](screenshots/glass-vs-nightfall-dark.webp) · [phone](screenshots/glass-vs-nightfall-phone.webp).

No **Glass** button in 0.1.1? Update to 0.1.3. In 0.1.3, a different global LuCI theme will keep its own menus and sign-in form. The [online screenshot gallery](https://github.com/Nikolai752/nightfall-relay/tree/12c307b11a8dfcf02f0bf9783f169084b2c62954/docs/screenshots) also works when reading the small TAR, which ships without images.

[Light desktop](screenshots/glass-after-light-1280.webp) · [Dark desktop](screenshots/glass-after-dark-1280.webp) · [Phone](screenshots/glass-after-light-390.webp) · [Resources dialog](screenshots/glass-resources-dark-390.webp). Actual LuCI interface with synthetic data.

## Get started safely

Use OpenWrt 25.12.x with ucode LuCI, root SSH, sufficient `/overlay` and RAM, existing `jsonfilter` and `iw` for wireless measurements. Minimum installer reserve is 512 KiB overlay; actual package/transaction checks still apply. `flock`, `usign`, `curl` with valid TLS CA and correct router time are needed for corresponding optional functions. Never install on the main WR router by mistake. Do not mix TAR and experimental APK formats. If upgrading firmware (sysupgrade), first make a private local OpenWrt backup; the app may require reinstallation.

From the **signed release [v0.1.3](https://github.com/Nikolai752/nightfall-relay/releases/tag/v0.1.3)**, download three assets: `nightfall-relay-0.1.3.tar.gz`, `.tar.gz.sig`, and `.tar.gz.sha256`. Publication and owner OTA activation are separate. Check the actual release and channel state rather than relying on a version label. For the official stable release, verify the detached signature with the previously independently pinned public key `/etc/nightfall-relay-update.pub`; an adjacent checksum or a key bundled in an unverified archive is not authentication. If the key is missing, establish it only after independent verification of the trusted owner's public key using [the trust procedure](UPDATES.md). Do not overwrite an existing pinned key or accept arbitrary keys. Never copy a private signing key to a router.

Example Windows PowerShell, replacing the documentation-only address with your RE address:

```powershell
scp -O .\nightfall-relay-0.1.3.tar.gz .\nightfall-relay-0.1.3.tar.gz.sig .\nightfall-relay-0.1.3.tar.gz.sha256 root@192.0.2.2:/tmp/
ssh root@192.0.2.2
```

Compare the SSH host key independently when connecting. On the RE, in a fresh extraction directory:

```sh
cd /tmp &&
[ ! -e nightfall-relay-0.1.3 ] && [ ! -L nightfall-relay-0.1.3 ] &&
usign -V -m nightfall-relay-0.1.3.tar.gz -x nightfall-relay-0.1.3.tar.gz.sig -p /etc/nightfall-relay-update.pub &&
sha256sum -c nightfall-relay-0.1.3.tar.gz.sha256 &&
tar -xzf nightfall-relay-0.1.3.tar.gz &&
cd nightfall-relay-0.1.3
```

Stop if either verification fails. For a fresh install (or repair of the exact same version), run:

```sh
sh ./install.sh check && sh ./install.sh install
```

For an existing supported **TAR** version, instead run:

```sh
sh ./install.sh check-upgrade && sh ./install.sh upgrade && cat /usr/share/nightfall-relay/VERSION
```

Only full exact predecessor manifests are accepted, including the official 0.1.0, 0.1.1 and 0.1.2 releases. Alpha23 and known owner alpha24/25 builds have manifests; those alpha24/25 candidates were not official signed releases and do not establish hardware testing. Modified or mixed files are rejected; do not force or uninstall as a workaround. Keep the current verified archive, and save private configuration locally. Ordinary application updates preserve owner settings, service enable/running state, names, CA/pairing, update key, LED schedule and RAM history; imported-name cache refreshes. Rollback attempts to preserve the prior installation if a normal transaction fails. An abrupt power cut is not guaranteed recoverable. If rollback fails, keep reported temporary backups and logs, do not reboot or force.

Open LuCI **Status → Nightfall Relay** or **Overview**; log in again if required and reload. With stock Bootstrap installed, 0.1.2 and later register and select NightfallRelay on install and upgrade. The next login page uses the new style. The earlier 0.1.1 archive still needs manual registration and selection. Stock overview is available via `?stock=1` at the ordinary overview URL or `sh ./install.sh restore-overview` from the exact installed archive. To remove, select your old global theme, re-verify the installed release archive, extract and use `sh ./install.sh remove`. Do not delete private files or unrelated packages manually.

## Read-only diagnostics and service commands

Run on the RE, not WR. The following summary avoids client identifiers:

```sh
cat /usr/share/nightfall-relay/VERSION
for s in nightfall-relay-history nightfall-relay-leds nightfall-relay-names-sync; do
  /etc/init.d/"$s" enabled; echo "$s enabled=$?"
  /etc/init.d/"$s" running; echo "$s running=$?"
done
ubus call nightfall.relay history '{}' | jsonfilter -e '@.state'
[ ! -f /tmp/nightfall-relay-history/samples.tsv ] || wc -l -c /tmp/nightfall-relay-history/samples.tsv
uptime; free -k; df -h /overlay /tmp
ubus call nightfall.relay.update status '{}'
```

Exit code 0 means enabled/running. Wi-Fi can be compared locally with `iw dev`, `iw dev <STA-interface> link` and `iw dev <AP-interface> station dump`; never publish raw MAC/IP/SSID/history output. `ubus call nightfall.relay snapshot '{}'` contains private data.

To stop/start the RAM sampler deliberately (choose one):

```sh
/etc/init.d/nightfall-relay-history stop && /etc/init.d/nightfall-relay-history disable
# or
/etc/init.d/nightfall-relay-history enable && /etc/init.d/nightfall-relay-history start
```

In **Link history → Traffic**, the WDS collector uses two consecutive byte readings to calculate receive and transmit rates. It keeps up to an hour in RAM while LuCI is closed. Select 5, 15 or 60 minutes. Reboots, peer changes, counter resets and missing samples can leave gaps. Allow two samples after updating from 0.1.0.

**LEDs** shows five driver readings and a countdown based on router time. Two white lights mean good signal. One means moderate signal. Solid red means weak signal and flashing red indicates a disconnected uplink. Night settings control signal, power, red outage warnings and supported LAN lights independently. The lamp test lights each supported indicator for two seconds. Network connectivity stays on.

LED control is optional, normally disabled. It changes supported RE3000 indicators only, including optional green:lan dimming. Night mode uses router time; the red LED can blink for a confirmed WDS outage even at night. Use the dashboard lamp test while running. CLI demo requires the service to be stopped. Example:

```sh
/usr/libexec/nightfall-relay-leds status
/usr/libexec/nightfall-relay-leds night
/usr/libexec/nightfall-relay-leds night 23 7
# to disable night schedule only:
/usr/libexec/nightfall-relay-leds night off
# optional service enable/start:
/etc/init.d/nightfall-relay-leds enable && /etc/init.d/nightfall-relay-leds start
# or stop/disable and restore supported triggers:
/etc/init.d/nightfall-relay-leds stop && /etc/init.d/nightfall-relay-leds disable
```

See the [full SSH reference](COMMANDS.md) for LED demo, backup and maintenance; do not demo during installation. A reboot should be requested only via the native confirmed LuCI action while no installation/rollback is in progress. Dedicated write permission `luci-app-nightfall-relay-reboot` grants only `system.reboot`, not file.exec/general shell or other system RPCs. Read-only and unrelated Relay write roles do not inherently receive it. Cancellation does nothing. Reboot interrupts WDS and loses RAM history; it is not a factory reset. A lost response is not proof of success; wait for access to return, never retry automatically.

## Updates, privacy and names

In Maintenance → Relay Updates, the trusted signed channel can be checked manually. The check is not installation:

```sh
ubus call nightfall.relay.update check '{"automatic":false}'
ubus call nightfall.relay.update status '{}'
```

If configured, periodic checks run only with a visible page at the bounded interval (no automatic installation). Installing requires an explicit confirmed offered version and digest. Stable does not automatically offer alpha releases. The workflow publishes a signed immutable archive, compares downloaded assets, and does not change `main/update/` itself. Expired metadata or TLS/signature failure must fail closed. The owner activates the exact verified `latest.json` and `.sig` together separately. More details in [UPDATES](UPDATES.md).

Manual device names are saved on RE keyed by MAC, not IP. Confirmed upstream names are optional (main Nightfall 1.31.2 or compatible limited TLS source) and have freshness limits, not indefinite truth. Unknown devices remain unknown; a randomized MAC is a new identity. A manually chosen device kind/icon is browser-local and MAC-keyed, never guessed from vendor/IP or uploaded to WR. A reused IP does not transfer a prior name or icon. No automatic import of older browser labels. See [Device names](DEVICE-NAMES.md) for secure pairing: separate least-privilege service account, verified certificate, no WR administrator password, and optional RAM-only name cache. Credentials, addresses or private config/backup must not be shared. Ordinary TAR updates do not alter these settings. Before sysupgrade inspect `sysupgrade -l`, and keep the OpenWrt private backup local; it can contain service password, password hashes, client names and MACs. Reinstall compatible app after firmware update if necessary.

## Diagnostics and FAQ

- **WDS quality and clients:** hourly quality accounts for signal, verified WAN-independent LAN gateway probes, actual interruptions and observation coverage. Missing readings do not mean disconnect or stable operation. Channel hints require recent measured survey coverage; no scanning, auto-channel tuning, or network changes. PHY is a negotiated radio rate, not actual Internet throughput. A weak-signal badge uses measured client signal. The panel lists local associations, not all DHCP leases.
- **Placement:** collect ten fresh 1-second samples while stationary. Compare at most eight browser-stored locations only when BSSID, frequency, and channel width match. Older or incomparable records cannot be ranked as best. The graph shows observed measurements, not inferred signal.
- **Resources:** CPU/memory labels use 70/90% and 75/90%; temperature states at 70/85°C. Hourly CPU and CPU/SoC temperature use the existing passive 30-second RAM sampler, up to 121 samples, 64 stations per snapshot and 768 KiB. No new history writes to flash/USB. Old 19-field samples, an initial/reset CPU count, non-matching or unavailable sensor and gaps are unknown. Heating/recovery events use ≥85/≤80°C hysteresis on comparable measurements. Live mini charts are separate and only collect while the page is open. Thresholds are informational, not hardware limits.
- **Privacy:** link-history CSV contains numeric telemetry/time only, no MAC/IP/SSID/names; the report and screenshot modes are visual aids, not access controls. Verify any file/screenshot before publishing; raw RPC data and backups may contain private information. Gallery data is synthetic.
- **Phone:** [install on iPhone or Android](PHONE.en.md). Local launcher/manifest/icons, normal LuCI authentication, no service worker, offline data or storing passwords by Relay. Local HTTP may give only a shortcut depending on platform; do not weaken TLS. Restart the web app after updates; an expired session requires normal login. No global theme required.
- **Evidence:** [TESTING.md](../TESTING.md) describes real native OpenWrt fixture and Chromium/WebKit synthetic tests. Check CI at the exact release commit. Actual 0.1.3 installation, reboot/night LEDs, real iPhone, radio and sustained ARM load are not proved by synthetic tests.

[Full command reference](COMMANDS.md) · [Release history RU/EN/中文](../CHANGELOG.md) · [Support project](https://github.com/Nikolai752/nightfall-relay/issues) — redact private details.
