# KDE Claude Usage: a Plasma 6 panel widget. `make install` installs it for this user (no sudo).
ID      := io.github.vishnu_kyatannawar.claudeusage
VERSION := $(shell sed -n 's/.*"Version": "\(.*\)".*/\1/p' package/metadata.json)
QMLLINT ?= $(firstword $(wildcard /usr/lib/qt6/bin/qmllint /usr/lib/qt6/libexec/qmllint) qmllint)

.PHONY: test lint install uninstall package

test:
	TZ=Asia/Kolkata node --test tests/limits.test.mjs
	python3 -m pytest -q tests/fetch_test.py

lint:
	$(QMLLINT) package/contents/ui/*.qml package/contents/config/config.qml
	python3 -m py_compile package/contents/code/fetch.py

install:
	kpackagetool6 -t Plasma/Applet -u package 2>/dev/null || kpackagetool6 -t Plasma/Applet -i package

uninstall:
	kpackagetool6 -t Plasma/Applet -r $(ID)

# dist/kde-claude-usage-VERSION.plasmoid: a zip of package/, installable with kpackagetool6 or "Get New Widgets"
package:
	mkdir -p dist
	rm -f dist/kde-claude-usage-$(VERSION).plasmoid
	cd package && zip -qr ../dist/kde-claude-usage-$(VERSION).plasmoid . -x '*__pycache__*'
	@echo dist/kde-claude-usage-$(VERSION).plasmoid
