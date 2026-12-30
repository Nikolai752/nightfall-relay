# Nightfall Relay 0.1.3 — 简体中文指南

[俄语 README](../README.md) · [English guide](GUIDE.en.md) · [手机 Web 应用](PHONE.zh-CN.md) · [更新日志](../CHANGELOG.md) · [界面语言](LOCALIZATION.md)

Nightfall Relay 是 OpenWrt 中继器/接入点的轻量原生 LuCI 应用，不是固件，也不替换主路由 Nightfall 主题。监测本地 WDS/AP、连接客户端、RSSI/PHY、LAN 网关延迟和丢包、被动频道统计及系统资源。保留作者 Windows 11 Fluent 风格设计，具备详情弹窗、浅色/深色、真实历史缺口和只根据最新字节计数差值显示的动态线路。界面支持俄语及英语。项目作者及维护者为 **Nikolai752 (YaFokusnik)**，Codex 参与开发，采用 Apache-2.0 许可证。旧图库截图为 alpha22 合成数据，不代表 0.1.3 实体设备验证。

## 液态玻璃（自 0.1.2 起）

**原生界面更新（0.1.3）：** NightfallRelay 所有原生页面统一导航、圆角、字体、表单、表格、选项卡和对话框。宽度达到 1100 px 时 Fluent 与 Glass 均使用侧栏；手机仅保留一个菜单按钮。原生菜单可切换浏览器本地配色与材质。长对话框内部滚动，窄屏数据表格局部滚动，诊断表单纵向排列。Glass 使用真实模糊表面及轻量半透明内部组件；Fluent 使用相同布局的不透明表面。不更改 LuCI 原生操作、权限、服务和数据。


在面板顶部的配色选择器旁点击 **Glass（玻璃）**，再次点击即可恢复 Fluent。浅色、深色和跟随系统的选项不受影响。此设置仅保存在当前浏览器中，不会更改路由器、卡片或内存中的历史数据。选用 **NightfallRelay** 作为 LuCI 主题时，原生菜单和登录窗口也使用此样式；使用其他 LuCI 主题时，仅 Relay 面板受影响。系统要求降低透明度、提高对比度或浏览器不支持背景模糊时，界面使用不透明背景。

外观与[主路由主题的 Liquid Glass 预设](https://github.com/Nikolai752/nightfall-openwrt/tree/8f42c81b9071901a027391f47241bae37cefa625)一致：Mica 的四处渐变、卡片填充色与透明度、边框和内高光。在宽度至少 1100 px 的面板上，原生菜单位于左侧；手机仍使用原有的菜单按钮。不会向中继器添加主路由器的功能。

与主路由主题对比：[浅色](screenshots/glass-vs-nightfall-light.webp) · [深色](screenshots/glass-vs-nightfall-dark.webp) · [手机](screenshots/glass-vs-nightfall-phone.webp)。

0.1.1 中找不到 **Glass（玻璃）** 按钮时，请升级至 0.1.3。在 0.1.3 中，使用其他全局 LuCI 主题时，菜单和登录页也会保留原主题样式。小型 TAR 不包含图片，可查看[在线截图](https://github.com/Nikolai752/nightfall-relay/tree/12c307b11a8dfcf02f0bf9783f169084b2c62954/docs/screenshots)。

[桌面浅色](screenshots/glass-after-light-1280.webp) · [桌面深色](screenshots/glass-after-dark-1280.webp) · [手机](screenshots/glass-after-light-390.webp) · [资源窗口](screenshots/glass-resources-dark-390.webp)。截图为真实 LuCI 界面，使用模拟数据。

## 安全安装

使用 OpenWrt 25.12.x、ucode LuCI、root SSH、足够 `/overlay` 与内存，Wi-Fi 数据需 `iw`，路由检查需 `jsonfilter`。安装程序保留至少 512 KiB overlay，仍需实际空间/事务检查。相应可选功能需要 `flock`、`usign`、`curl`、有效 TLS CA 和正确系统时钟。请在中继器而不是主路由上操作；不要混用 TAR 和实验性 APK。升级系统固件 sysupgrade 属于另一过程，需要先在本地安全保存 OpenWrt 私有备份，可能需要重装应用。

在官方准确签名的 [v0.1.3](https://github.com/Nikolai752/nightfall-relay/releases/tag/v0.1.3) 发布后，下载三个文件：`nightfall-relay-0.1.3.tar.gz`、`.tar.gz.sig` 和 `.tar.gz.sha256`。发布与维护者启用 OTA 是独立步骤。不要仅凭版本号判断已上线。必须用此前独立验证并固定的 `/etc/nightfall-relay-update.pub` 检查 detached 签名；旁边的校验和或未验证压缩包内的公钥不能认证作者。没有可信公钥时先停止，独立核实所有者公钥指纹，按[信任配置步骤](UPDATES.md)固定公钥。不覆盖现有可信公钥，不接受任意公钥；私有签名密钥绝不放入路由器。

Windows PowerShell 示例（将文档专用 IP 替换为自己的 RE 地址）：

```powershell
scp -O .\nightfall-relay-0.1.3.tar.gz .\nightfall-relay-0.1.3.tar.gz.sig .\nightfall-relay-0.1.3.tar.gz.sha256 root@192.0.2.2:/tmp/
ssh root@192.0.2.2
```

首次 SSH 连接独立核实主机密钥。以下命令在 RE 上执行，确保解压目录不存在。先验签，再校验 SHA-256，最后解压：

```sh
cd /tmp &&
[ ! -e nightfall-relay-0.1.3 ] && [ ! -L nightfall-relay-0.1.3 ] &&
usign -V -m nightfall-relay-0.1.3.tar.gz -x nightfall-relay-0.1.3.tar.gz.sig -p /etc/nightfall-relay-update.pub &&
sha256sum -c nightfall-relay-0.1.3.tar.gz.sha256 &&
tar -xzf nightfall-relay-0.1.3.tar.gz &&
cd nightfall-relay-0.1.3
```

任何验证失败即停止。首次安装或修复同一准确版本：

```sh
sh ./install.sh check && sh ./install.sh install
```

若已有支持的 **TAR** 版本，改用：

```sh
sh ./install.sh check-upgrade && sh ./install.sh upgrade && cat /usr/share/nightfall-relay/VERSION
```

只认可完整匹配的旧版文件清单，包括准确 alpha23 和已知作者 alpha24/25（后两者不是官方签名版本，也不代表已完成硬件测试）。人为修改或混合安装会被拒绝，不要强制绕过或先卸载。常规 TAR 更新保留用户配置、服务运行/自启动状态、名称、CA/配对、更新公钥、LED 定时和 RAM 历史；上游名称缓存会重新建立。普通安装错误会尝试回滚，但突然断电不保证恢复。如果回滚未完成，保留临时备份和日志，不重启、不强制继续。

打开 LuCI **状态 → Nightfall Relay** 或 **概览**，需要时重新登录、刷新。请保留 Bootstrap。自 0.1.2 起，安装程序在安装和升级时会自动注册并选择 NightfallRelay，下次打开登录页即可看到新样式。此前发布的 0.1.1 仍需手动注册和选择。原生概览可用 `?stock=1` 或 `sh ./install.sh restore-overview` 恢复。完整卸载：先选回原全局主题，再使用与已安装版本完全相同并已验签的归档，运行 `sh ./install.sh remove`。不要手动删除私有文件或其他系统软件包。

## SSH 检查与服务管理

在 RE 上执行；以下摘要不输出客户 MAC 或 IP：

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

返回码 0 表示启用/运行。用 `iw dev`、`iw dev <STA-interface> link`、`iw dev <AP-interface> station dump` 本地核实无线数据。不要公开原始 MAC/IP/SSID/history；`ubus call nightfall.relay snapshot '{}'` 包含私有数据。

按需关闭或开启 RAM 历史服务（二选一）：

```sh
/etc/init.d/nightfall-relay-history stop && /etc/init.d/nightfall-relay-history disable
# 或
/etc/init.d/nightfall-relay-history enable && /etc/init.d/nightfall-relay-history start
```

在 **Link history → Traffic** 中可以查看最近 5、15 或 60 分钟的 WDS 收发速率。关闭 LuCI 后仍会每约 30 秒在内存中记录一次。速率需要两次连续的字节计数。重启、更换上游、计数器重置或缺失采样时会留出空白。从 0.1.0 升级后请等待两次新采样。

**LEDs** 窗口显示五个指示灯的驱动状态和按路由器时间计算的倒计时。两个白灯表示信号好，一个白灯表示一般，红灯常亮表示信号弱，红灯闪烁表示上游断开。夜间可单独设置是否关闭信号灯、电源灯和支持的 LAN 灯，以及是否保留红灯警告。测试按钮依次点亮可控的灯，每个约两秒，不会关闭网络。

LED 为可选服务，默认关闭；只管理指定的 RE3000 指示灯，可选择在夜间关闭 green:lan。夜间模式依据路由器时间，确认 WDS 中断时夜间红灯仍可闪烁。服务运行时可在面板逐一测试指示灯。命令行演示须先停止服务，更新过程中不要演示。示例：

```sh
/usr/libexec/nightfall-relay-leds status
/usr/libexec/nightfall-relay-leds night
/usr/libexec/nightfall-relay-leds night 23 7
# 仅关闭夜间模式：
/usr/libexec/nightfall-relay-leds night off
# 可选开启服务：
/etc/init.d/nightfall-relay-leds enable && /etc/init.d/nightfall-relay-leds start
# 或停用服务并恢复受支持的原触发器：
/etc/init.d/nightfall-relay-leds stop && /etc/init.d/nightfall-relay-leds disable
```

更多演示、备份及恢复命令见[完整命令手册](COMMANDS.md)。重启只在无更新/回滚操作时通过 LuCI 的原生确认按钮进行。专用 ACL `luci-app-nightfall-relay-reboot` 只授予 `system.reboot` 写权限，不开放 `file.exec`、shell 或其他系统方法；只读及无关 Relay 写权限不自动获得该权限。取消不会执行操作；重启断开 WDS 并清空 RAM 历史，不恢复出厂设置。响应丢失不证明成功，等待连接恢复，不自动重试。

## 签名更新、名称与隐私

维护 → Relay 更新菜单可以手动检查已固定可信公钥的签名版本。以下仅检查，不安装：

```sh
ubus call nightfall.relay.update check '{"automatic":false}'
ubus call nightfall.relay.update status '{}'
```

可选定期检查仅在页面可见时按受限频率运行，不自动安装。安装需要明确确认所提供的版本和摘要。稳定版不会自动更新为 alpha。工作流发布不可覆盖的签名归档并比较下载的资源，不直接修改 `main/update/`。元数据过期、TLS 或签名失败必须停止。维护者另行将准确已验证的 `latest.json` 与 `.sig` 一起启用，见[更新说明](UPDATES.md)。

手动设备名称在 RE 上按 MAC 保存，不按 IP。可选主路由名称同步需要 Nightfall 1.31.2 或兼容的有限 TLS 来源；只用新鲜、可确认的名称，带确认有效期。未知设备保持未知；随机 MAC 变更后属于新的标识。手选设备图标按 MAC 存储在当前浏览器，不通过厂商或 IP 猜测、不上传 WR。IP 复用不继承旧设备名称/图标，也不自动导入旧浏览器标签。见[设备名称](DEVICE-NAMES.md)，同步只使用受限的独立账号、已验证 TLS 证书和 RAM 缓存，不使用主路由管理员密码。常规 TAR 更新保留配置。sysupgrade 前检查 `sysupgrade -l`；全量系统备份可能包含服务密码/密码哈希、名称和 MAC，仅在本地私密保存，禁止发布。固件更新后必要时重装兼容应用。

## 功能与常见问题

- **WDS 与客户端：** 一小时质量评价包含信号、已验证 LAN 网关丢包、实际中断和测量覆盖程度。缺失采样不等于断开，也不能据此判定稳定。仅当驱动提供最新频道占用测量时才给建议，不主动扫描、不自动换频道、不修改网络配置。PHY 是协商无线速率，不是互联网速度。客户端弱信号提示基于实际测量，列表只显示本地关联。
- **位置搜索：** 设备不移动时连续采集十次最新 1 秒测量。最多八个浏览器本地位置，仅比较相同 BSSID、频率及带宽的位置，条件不明或不一致的旧记录不能评为最佳。
- **资源：** CPU 状态阈值为 70/90%，内存为 75/90%，温度状态为 70/85°C。现有被动采样器每 30 秒在 RAM 存储一小时 CPU 与 CPU/SoC 温度，上限 121 样本、每样本 64 个站点、768 KiB。历史不写入闪存或 USB。旧 19 字段样本、CPU 初始/重置、传感器不支持及间隔缺失均为未知值，不填假零。仅相同可比较温度测量达到 ≥85°C 时记过热，≤80°C 时记恢复，阈值用于诊断，不控制硬件。页面实时小图表与后台历史分开。
- **隐私：** CSV 仅数字遥测与时间，不含 MAC/IP/SSID/名称；报告和截图模式并非访问控制。分享前人工检查，原始 RPC 数据/备份可能含隐私，图库使用合成数据。
- **手机：** [iPhone/Android 安装指南](PHONE.zh-CN.md)。本地 launcher、manifest、图标，LuCI 正常认证，无 service worker、离线遥测缓存或由 Relay 保存密码。依手机系统、浏览器及 HTTPS 信任情况，HTTP 可能仅支持快捷方式；不要关闭 TLS 验证。更新后重开应用，会话过期需正常登录，不用更换全局主题。
- **测试：** [TESTING.md](../TESTING.md) 说明原生 OpenWrt 测试环境及 Chromium/WebKit 合成数据测试。以准确发布提交的 CI 为准。0.1.3 在真实设备上的安装/重启、夜间灯、iPhone、无线和长期 ARM 负载需独立硬件验证，不能由模拟测试证明。

[完整命令手册](COMMANDS.md) · [更新日志 RU/EN/中文](../CHANGELOG.md) · [提交问题](https://github.com/Nikolai752/nightfall-relay/issues)：请去除私有数据。
