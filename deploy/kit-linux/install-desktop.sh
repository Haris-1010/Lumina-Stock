#!/bin/bash
# Lumina Stock desktop app only, for COUNTER PCs (the main computer gets it from install.sh):
#
#   sudo bash install-desktop.sh
#
# No database, no server and no license on this PC: the app finds the main computer on the
# shop network (or takes its address) and opens Lumina Stock from there.
# Remove it again:  sudo bash install-desktop.sh --remove
set -uo pipefail
umask 022

KIT=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
. "$KIT/files/lumina-desktop.sh"

[ "$(id -u)" -eq 0 ] || { echo 'Run it with sudo:  sudo bash install-desktop.sh' >&2; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo 'Lumina Stock needs a 64-bit Intel/AMD PC (x86_64).' >&2; exit 1; }

if [ "${1:-}" = --remove ]; then
    rm -rf "${DESKTOP_HOME:?}" "$DESKTOP_ENTRY" "$DESKTOP_ICON" "$DESKTOP_CMD"
    [ -n "${SUDO_USER:-}" ] && rm -f "$(getent passwd "$SUDO_USER" | cut -d: -f6)"/*/lumina-stock.desktop
    echo 'The Lumina Stock desktop app was removed (the shop data on the main computer is not touched).'
    exit 0
fi

install_desktop_app "$KIT"
case $? in
    0) echo
       echo $'\e[32mLumina Stock desktop app installed.\e[0m'
       echo '   Open "Lumina Stock" from the applications menu or the icon on the desktop.'
       echo '   The first time it searches the shop network for the main computer: click it,'
       echo '   or type its address (shown at the end of the installation on the main computer).' ;;
    2) echo 'This kit has no desktop app (desktop/app is missing).' >&2; exit 1 ;;
    *) echo 'Installing the desktop app failed (disk full?).' >&2; exit 1 ;;
esac
