# KDE Claude Usage: a Plasma 6 panel widget, and the same widget for the Noctalia shell (niri and other Wayland
# compositors). `make install` / `make install-noctalia` install them for this user (no sudo).
ID      := io.github.vishnu_kyatannawar.claudeusage
VERSION := $(shell sed -n 's/.*"Version": "\(.*\)".*/\1/p' package/metadata.json)
NOCTALIA_ID  := vishnu-kyatannawar/claude-usage
NOCTALIA_DIR := $(or $(XDG_DATA_HOME),$(HOME)/.local/share)/noctalia/plugins/claude-usage
QMLLINT ?= $(firstword $(wildcard /usr/lib/qt6/bin/qmllint /usr/lib/qt6/libexec/qmllint) qmllint)

.PHONY: test lint install uninstall install-noctalia uninstall-noctalia package

test:
	TZ=Asia/Kolkata node --test tests/limits.test.mjs tests/noctalia.test.mjs
	python3 -m pytest -q tests/fetch_test.py

lint:
	$(QMLLINT) package/contents/ui/*.qml package/contents/config/config.qml
	python3 -m py_compile package/contents/code/fetch.py
	node --check noctalia/claude-usage/view.mjs

install:
	kpackagetool6 -t Plasma/Applet -u package 2>/dev/null || kpackagetool6 -t Plasma/Applet -i package

uninstall:
	kpackagetool6 -t Plasma/Applet -r $(ID)

# Noctalia finds plugins in its data folder ("local" source); the plugin carries its own copy of the rules and fetcher.
# Enabling needs Noctalia running; then add the "Claude Usage" widget to a bar (Settings → Bar).
install-noctalia:
	rm -rf $(NOCTALIA_DIR)
	mkdir -p $(NOCTALIA_DIR)/code
	cp -r noctalia/claude-usage/. $(NOCTALIA_DIR)/
	cp package/contents/code/limits.js package/contents/code/fetch.py $(NOCTALIA_DIR)/code/
	-noctalia msg plugins enable $(NOCTALIA_ID)

uninstall-noctalia:
	-noctalia msg plugins disable $(NOCTALIA_ID)
	rm -rf $(NOCTALIA_DIR)

# dist/kde-claude-usage-VERSION.plasmoid: a zip of package/, installable with kpackagetool6 or "Get New Widgets"
package:
	mkdir -p dist
	rm -f dist/kde-claude-usage-$(VERSION).plasmoid
	cd package && zip -qr ../dist/kde-claude-usage-$(VERSION).plasmoid . -x '*__pycache__*'
	@echo dist/kde-claude-usage-$(VERSION).plasmoid
