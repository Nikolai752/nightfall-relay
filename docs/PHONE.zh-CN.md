# 在手机上使用 Nightfall Relay

在 LuCI 中选择 NightfallRelay 主题后，登录窗口会跟随系统的浅色或深色模式。登录验证由 LuCI 处理。返回面板时会重新获取测量值。

[Русский](PHONE.md) · [English](PHONE.en.md)

Nightfall Relay 可以像主 Nightfall 主题一样，使用独立窗口和主屏幕图标。从面板底部选择手机 Web 应用链接，或在中继器上打开 `/luci-static/nightfall-relay/app.html`。该公开安装帮助页不提供网络遥测数据；无需启用 Relay 全局主题，标准 LuCI Bootstrap 也支持。

- **iPhone/iPad：** 在 Safari 中打开该页面，选择共享 → 添加到主屏幕。如果提供“作为 Web App 打开”选项，请启用。然后从主屏幕启动 Relay。
- **Android：** 在浏览器菜单中选择安装应用或添加到主屏幕；如果网页提供安装按钮，也可使用它。是否可安装取决于浏览器及受信任的 HTTPS，局域网 HTTP 可能只能添加普通快捷方式。不要为安装关闭证书校验。

应用打开标准 `/cgi-bin/luci/admin/status/nightfall-relay` 路径。会话过期或浏览器隔离 Web 应用会话时，仍显示标准 LuCI 登录页面；访问权限和退出登录机制不变。必须可以连接本地中继器。不支持离线工作：不注册 service worker，不缓存受保护的 RPC 响应、遥测数据或登录凭据。所有图标和清单均为本地资源，无需访问外部站点。

更新后关闭并重新打开应用，核对版本。如果系统保留旧图标，只需删除主屏幕快捷方式并重新添加；不会更改路由器配置。无需为快捷方式更新固件或修改 LuCI 配置。
