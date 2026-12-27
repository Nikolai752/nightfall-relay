# Nightfall Relay on your phone

With NightfallRelay selected in LuCI, the sign-in dialog follows the system colour scheme. LuCI handles authentication. Returning to the dashboard refreshes its measurements.

[Русский](PHONE.md) · [简体中文](PHONE.zh-CN.md)

Open Nightfall Relay in a separate web-app window with its own icon, like the main Nightfall theme. Select **Phone web app** at the bottom of the dashboard, or open `/luci-static/nightfall-relay/app.html` on your repeater. This public installation helper contains no network telemetry. The optional global Relay theme is not required: the regular LuCI Bootstrap theme also works.

- **iPhone/iPad:** in Safari, use Share → Add to Home Screen. Enable Open as Web App if offered. Then launch the Relay icon from the home screen.
- **Android:** use the browser menu → Install app / Add to Home screen, or the page's install button when offered. Installation availability depends on the browser and trusted HTTPS; LAN HTTP may only offer a plain shortcut. Do not disable certificate checks to install it.

The app opens the regular `/cgi-bin/luci/admin/status/nightfall-relay` route. If a session is expired or the browser isolates installed app sessions, the normal LuCI login appears; access permissions and logout remain unchanged. The repeater must be reachable over the local network. There is no offline mode: Relay registers no service worker and does not cache protected RPC responses, telemetry or credentials. All icons and manifest assets are local; no external requests are needed.

After an update, close and reopen the installed app and check its version. If the OS retains the old icon, remove only the home-screen icon and add it again; this does not change router settings. No firmware or LuCI configuration changes are required to use the shortcut.
