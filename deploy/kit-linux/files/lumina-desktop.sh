#!/bin/bash
# Lumina Stock desktop app (Electron) for Linux. Sourced by install.sh (main computer) and
# install-desktop.sh (counter PCs); needs root.
#
#   install_desktop_app <kit folder> [port]
#
# Installs <kit>/desktop/app (and desktop/icon.png) into /opt/lumina-stock-desktop with a menu entry, an icon on the
# desktop of the user who ran sudo, and the command "lumina-stock". With a port this PC is the
# main computer: /opt/lumina-stock/desktop.json tells the app to open http://localhost:<port>.
# Without it the app finds the main computer on the shop network.
# Returns 2 when the kit has no desktop app (made with --no-desktop).

DESKTOP_HOME=/opt/lumina-stock-desktop
DESKTOP_EXE=lumina-stock-desktop
DESKTOP_ENTRY=/usr/share/applications/lumina-stock.desktop
DESKTOP_ICON=/usr/share/icons/hicolor/512x512/apps/lumina-stock.png
DESKTOP_CMD=/usr/local/bin/lumina-stock

desktop_entry_text() {
    cat <<EOF
[Desktop Entry]
Type=Application
Name=Lumina Stock
GenericName=Inventory and sales
Comment=Lumina Stock - stock, sales and accounts
Exec=$DESKTOP_CMD %U
Icon=lumina-stock
Terminal=false
Categories=Office;Finance;
StartupNotify=true
EOF
}

install_desktop_app() {
    local kit=$1 port=${2:-} src="$1/desktop/app"
    [ -f "$src/$DESKTOP_EXE" ] || return 2

    # New copy first, then swap: an app that is open keeps running from the old files.
    rm -rf "${DESKTOP_HOME:?}.new"
    cp -R "$src" "$DESKTOP_HOME.new" || return 1
    # A kit packed on Windows has lost the Linux file modes: set them again.
    chmod -R a+rX,go-w "$DESKTOP_HOME.new"
    chmod 755 "$DESKTOP_HOME.new/$DESKTOP_EXE"
    [ -f "$DESKTOP_HOME.new/chrome_crashpad_handler" ] && chmod 755 "$DESKTOP_HOME.new/chrome_crashpad_handler"
    find "$DESKTOP_HOME.new" -maxdepth 1 -name '*.so*' -exec chmod 755 {} +
    # Chromium's sandbox helper must belong to root and be setuid, or the app does not start on
    # Linux PCs that do not allow user namespaces (e.g. Ubuntu 24.04).
    if [ -f "$DESKTOP_HOME.new/chrome-sandbox" ]; then
        chown root:root "$DESKTOP_HOME.new/chrome-sandbox" && chmod 4755 "$DESKTOP_HOME.new/chrome-sandbox"
    fi
    rm -rf "${DESKTOP_HOME:?}.old"
    [ -d "$DESKTOP_HOME" ] && mv "$DESKTOP_HOME" "$DESKTOP_HOME.old"
    mv "$DESKTOP_HOME.new" "$DESKTOP_HOME" || return 1
    rm -rf "${DESKTOP_HOME:?}.old"

    printf '#!/bin/sh\nexec %s/%s "$@"\n' "$DESKTOP_HOME" "$DESKTOP_EXE" > "$DESKTOP_CMD" && chmod 755 "$DESKTOP_CMD"
    mkdir -p "$(dirname "$DESKTOP_ICON")"
    [ -f "$kit/desktop/icon.png" ] && install -m 644 "$kit/desktop/icon.png" "$DESKTOP_ICON"
    desktop_entry_text > "$DESKTOP_ENTRY" && chmod 644 "$DESKTOP_ENTRY"
    command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications 2>/dev/null
    command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t /usr/share/icons/hicolor 2>/dev/null

    if [ -n "$port" ]; then
        mkdir -p /opt/lumina-stock
        printf '{\n  "port": %s\n}\n' "$port" > /opt/lumina-stock/desktop.json
        chmod 644 /opt/lumina-stock/desktop.json
    fi

    # Icon on the desktop of the person who ran "sudo bash ...".
    local user=${SUDO_USER:-} home dir
    if [ -n "$user" ] && [ "$user" != root ]; then
        home=$(getent passwd "$user" | cut -d: -f6)
        dir=$(sudo -u "$user" xdg-user-dir DESKTOP 2>/dev/null || true)
        [ -n "$dir" ] && [ "$dir" != "$home" ] || dir="$home/Desktop"
        if [ -d "$dir" ]; then
            install -m 755 -o "$user" "$DESKTOP_ENTRY" "$dir/lumina-stock.desktop"
            # GNOME / Ubuntu ask before running a desktop file unless it is marked trusted.
            sudo -u "$user" gio set "$dir/lumina-stock.desktop" metadata::trusted true >/dev/null 2>&1 || true
        fi
    fi
    return 0
}
