#!/bin/bash
# Lumina Stock (Linux offline kit): database backup.
#   sudo /opt/lumina-stock/lumina-backup.sh [Reason]      (Reason: Daily, PreUpdate, Manual, ...)
# Runs every night at 02:00 (systemd timer lumina-stock-backup) and before every update.
#
# The database is stopped for a few seconds and its folder is packed into
# /var/lib/lumina-stock/backups/lumina-<Reason>-<date>.tar.gz together with the license folder.
# The website is started again if it was running. Backups older than 30 days are deleted,
# PreUpdate backups are kept. Restore: sudo /opt/lumina-stock/lumina-restore.sh <file>
set -uo pipefail
REASON=${1:-Daily}
KEEP_DAYS=${KEEP_DAYS:-30}
. "$(dirname "$(readlink -f "$0")")/lumina-services.sh"

[ "$(id -u)" -eq 0 ] || { echo 'Run with sudo.' >&2; exit 1; }
BACKUPS="$LUMINA_DATA/backups"
mkdir -p "$BACKUPS" && chmod 700 "$BACKUPS"
file="$BACKUPS/lumina-$REASON-$(date +%Y%m%d-%H%M%S).tar.gz"

app_was_running=0
app_running && app_was_running=1
db_was_running=0
db_running && db_was_running=1

app_stop
db_stop
parts=(pgdata)
[ -d "$LUMINA_DATA/license" ] && parts+=(license)
tar -czf "$file.part" -C "$LUMINA_DATA" "${parts[@]}"
status=$?
if [ $db_was_running -eq 1 ]; then db_start || echo 'WARNING: the database did not start again.' >&2; fi
if [ $app_was_running -eq 1 ]; then app_start; fi

if [ $status -ne 0 ]; then
    rm -f "$file.part"
    echo "Backup FAILED (tar exit $status)." >&2
    exit 1
fi
mv "$file.part" "$file"
chmod 600 "$file"
find "$BACKUPS" -maxdepth 1 -name 'lumina-*.tar.gz' ! -name '*PreUpdate*' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $file"
