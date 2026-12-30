# Feed recipe for SDK-based official APK build. No kernel module, architecture-dependent binary or host code.
include $(TOPDIR)/rules.mk
PKG_NAME:=luci-app-nightfall-relay
PKG_VERSION:=0.1.3
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
include $(INCLUDE_DIR)/package.mk

define Package/luci-app-nightfall-relay
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Nightfall Relay - local repeater dashboard
  DEPENDS:=+luci-base +luci-theme-bootstrap
  PKGARCH:=all
endef
define Package/luci-app-nightfall-relay/description
  Wi-Fi/WDS telemetry, optional LED schedule in LuCI. Needs the existing iw program for wireless data.
endef
define Build/Prepare
	true
endef
define Build/Compile
	true
endef
define Package/luci-app-nightfall-relay/install
	$(INSTALL_DIR) $(1)
	$(CP) ./payload/* $(1)/
	$(INSTALL_DIR) $(1)/etc/uci-defaults
	$(CP) ./scripts/activate-theme.sh $(1)/etc/uci-defaults/99-nightfall-relay-theme
	chmod 755 $(1)/usr/libexec/rpcd/nightfall.relay.names $(1)/usr/libexec/nightfall-relay-names-sync $(1)/etc/init.d/nightfall-relay-names-sync $(1)/usr/libexec/rpcd/nightfall.relay $(1)/usr/libexec/nightfall-relay-sampler $(1)/usr/libexec/nightfall-relay-history $(1)/etc/init.d/nightfall-relay-history $(1)/usr/libexec/nightfall-relay-update $(1)/usr/libexec/rpcd/nightfall.relay.update $(1)/etc/init.d/nightfall-relay-update-job $(1)/usr/libexec/nightfall-relay-leds $(1)/etc/init.d/nightfall-relay-leds
	$(RM) $(1)/usr/share/luci/menu.d/zz-nightfall-relay-overview.json
	# Standard OpenWrt APK postinst enables/starts every packaged init.d entry,
	# even with administrator credentials retained from an older installation.
	# Keep local manual names; the optional network worker belongs to TAR only.
	$(RM) $(1)/etc/init.d/nightfall-relay-names-sync $(1)/usr/libexec/nightfall-relay-names-sync $(1)/usr/share/nightfall-relay/names-sync.uc
endef
define Package/luci-app-nightfall-relay/preinst
#!/bin/sh
[ ! -e "$${IPKG_INSTROOT}/usr/share/nightfall-relay/.tar-managed" ] || { echo 'Remove the TAR edition before using APK.' >&2; exit 1; }
exit 0
endef
$(eval $(call BuildPackage,luci-app-nightfall-relay))
