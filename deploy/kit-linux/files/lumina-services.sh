#!/bin/bash
# Lumina Stock (Linux offline kit): start / stop the database and the website.
# Sourced by install.sh, lumina-backup.sh and lumina-restore.sh; also runs on its own:
#   lumina-services.sh start | stop | status | wait-db
# With systemd the services are lumina-stock-db and lumina-stock. Without systemd (WSL,
# containers, or LUMINA_NO_SYSTEMD=1) they are started directly and do not start with the PC.

LUMINA_HOME=${LUMINA_HOME:-/opt/lumina-stock}
LUMINA_DATA=${LUMINA_DATA:-/var/lib/lumina-stock}
LUMINA_USER=lumina
PGDATA_DIR="$LUMINA_DATA/pgdata"
ENV_FILE="$LUMINA_HOME/lumina.env"

has_systemd() {
    [ -z "${LUMINA_NO_SYSTEMD:-}" ] && [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1
}

# Value of KEY in lumina.env (last one wins), without sourcing the file.
env_value() {
    [ -f "$ENV_FILE" ] || return 0
    sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1
}

# Exports every KEY=VALUE of lumina.env (values are taken literally).
load_env() {
    local line key
    while IFS= read -r line || [ -n "$line" ]; do
        line=${line%$'\r'}
        case "$line" in ''|'#'*) continue ;; esac
        key=${line%%=*}
        [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
        export "$key=${line#*=}"
    done < "$ENV_FILE"
}

# wait_port <port> <seconds>: 0 when something listens on 127.0.0.1:<port>.
wait_port() {
    local i
    for ((i = 0; i < $2; i++)); do
        (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && return 0
        sleep 1
    done
    return 1
}

# Runs a command as the lumina user, from a folder it can read (PostgreSQL tools refuse e.g. /root).
as_lumina() { (cd "$LUMINA_DATA" && setpriv --reuid="$LUMINA_USER" --regid="$LUMINA_USER" --init-groups -- "$@"); }

db_running() { wait_port "$(env_value DB_PORT)" 1; }

db_start() {
    if has_systemd; then
        systemctl start lumina-stock-db.service
    elif ! db_running; then
        mkdir -p "$LUMINA_DATA/logs" && chown "$LUMINA_USER:" "$LUMINA_DATA/logs"
        as_lumina "$LUMINA_HOME/pgsql/bin/pg_ctl" -D "$PGDATA_DIR" -l "$LUMINA_DATA/logs/postgres.log" -w -t 60 start >/dev/null
    fi
    wait_port "$(env_value DB_PORT)" 60
}

db_stop() {
    if has_systemd; then
        systemctl stop lumina-stock-db.service 2>/dev/null || true   # not there yet on a first install
    elif [ -f "$PGDATA_DIR/postmaster.pid" ]; then
        as_lumina "$LUMINA_HOME/pgsql/bin/pg_ctl" -D "$PGDATA_DIR" -m fast -w -t 60 stop >/dev/null || true
    fi
}

app_running() {
    if has_systemd; then
        systemctl is-active --quiet lumina-stock.service
    else
        [ -f "$LUMINA_DATA/app.pid" ] && kill -0 "$(cat "$LUMINA_DATA/app.pid")" 2>/dev/null
    fi
}

app_start() {
    if has_systemd; then
        systemctl start lumina-stock.service
        return
    fi
    app_running && return 0
    mkdir -p "$LUMINA_DATA/logs" && chown "$LUMINA_USER:" "$LUMINA_DATA/logs"
    (
        load_env
        export NODE_ENV=production HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
        cd "$LUMINA_HOME/app" || exit 1
        nohup setpriv --reuid="$LUMINA_USER" --regid="$LUMINA_USER" --init-groups -- \
            "$LUMINA_HOME/node/bin/node" server.js >>"$LUMINA_DATA/logs/server.log" 2>&1 &
        echo $! > "$LUMINA_DATA/app.pid"
    )
}

app_stop() {
    if has_systemd; then
        systemctl stop lumina-stock.service 2>/dev/null || true
        return
    fi
    if app_running; then
        local pid i
        pid=$(cat "$LUMINA_DATA/app.pid")
        kill "$pid" 2>/dev/null || true
        for ((i = 0; i < 20; i++)); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
        kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$LUMINA_DATA/app.pid"
}

# Run on its own (not sourced).
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    case "${1:-}" in
        start) db_start && app_start ;;
        stop) app_stop; db_stop ;;
        status)
            if db_running; then echo 'Database: running'; else echo 'Database: stopped'; fi
            if app_running; then echo 'Website : running'; else echo 'Website : stopped'; fi ;;
        # systemd ExecStartPre of the website: wait up to 60 s for the database (never fails the start).
        wait-db) wait_port "$(env_value DB_PORT)" 60 || true ;;
        *) echo "Usage: $0 start|stop|status"; exit 2 ;;
    esac
fi
