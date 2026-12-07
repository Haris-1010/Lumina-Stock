#!/bin/bash
# Lumina Stock (Linux offline kit): put a backup back. REPLACES the current data.
#   sudo /opt/lumina-stock/lumina-restore.sh /var/lib/lumina-stock/backups/lumina-Daily-....tar.gz
# The current data is first moved aside to /var/lib/lumina-stock/pgdata.before-restore-<date>.
set -uo pipefail
. "$(dirname "$(readlink -f "$0")")/lumina-services.sh"

[ "$(id -u)" -eq 0 ] || { echo 'Run with sudo.' >&2; exit 1; }
file=${1:-}
if [ -z "$file" ] || [ ! -f "$file" ]; then
    echo "Usage: sudo $0 <backup file>"
    echo 'Backups:'
    ls -1t "$LUMINA_DATA/backups"/lumina-*.tar.gz 2>/dev/null | head -n 15
    exit 2
fi
tar -tzf "$file" pgdata/PG_VERSION >/dev/null 2>&1 || { echo "$file is not a Lumina Stock backup." >&2; exit 1; }

read -r -p "Replace ALL current Lumina Stock data with $(basename "$file")? Type YES: " answer
[ "$answer" = 'YES' ] || { echo 'Cancelled. Nothing was changed.'; exit 0; }

app_stop
db_stop
stamp=$(date +%Y%m%d-%H%M%S)
work="$LUMINA_DATA/restore-$stamp"
mkdir -p "$work"
if ! tar -xzf "$file" -C "$work"; then
    echo 'Could not unpack the backup. Nothing was changed.' >&2
    db_start; app_start; exit 1
fi
mv "$PGDATA_DIR" "$LUMINA_DATA/pgdata.before-restore-$stamp"
mv "$work/pgdata" "$PGDATA_DIR"
if [ -d "$work/license" ]; then
    [ -d "$LUMINA_DATA/license" ] && mv "$LUMINA_DATA/license" "$LUMINA_DATA/license.before-restore-$stamp"
    mv "$work/license" "$LUMINA_DATA/license"
fi
rmdir "$work" 2>/dev/null || true
chown -R "$LUMINA_USER:" "$PGDATA_DIR" "$LUMINA_DATA/license" 2>/dev/null
chmod 700 "$PGDATA_DIR"
rm -f "$PGDATA_DIR/postmaster.pid"

if db_start; then
    app_start
    echo "Restored. The data from before is in $LUMINA_DATA/pgdata.before-restore-$stamp (delete it when all is well)."
else
    echo "The database did not start with the restored data. The data from before is in" >&2
    echo "$LUMINA_DATA/pgdata.before-restore-$stamp - send $LUMINA_DATA/logs to your Lumina Stock provider." >&2
    exit 1
fi
