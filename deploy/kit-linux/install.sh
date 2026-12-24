#!/bin/bash
# Lumina Stock - offline installation (and update) on a Linux PC. Needs no internet.
#
#   sudo bash install.sh                         install, or update an installed PC
#   sudo bash install.sh --reset-admin-password  new temporary password for the store owner
#
# First install:
#   1. asks the store name, the owner's name / email and the website port,
#   2. installs Node.js and PostgreSQL 17 from installers/ into /opt/lumina-stock
#      (its own database server on 127.0.0.1, any PostgreSQL already on the PC is not touched),
#   3. creates the database and its tables, the store and the owner account,
#   4. runs the website at startup (systemd: lumina-stock, lumina-stock-db), opens the firewall port,
#      and installs the Lumina Stock desktop app (if the kit has desktop/),
#   5. schedules a nightly backup (02:00, /var/lib/lumina-stock/backups),
#   6. shows the owner's password ONCE and the Installation ID for the license.
# Update (already installed): backs up the database first, updates the tables, replaces the
# program files, keeps the data and settings.
set -uo pipefail
umask 022

KIT=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
LUMINA_HOME=/opt/lumina-stock
LUMINA_DATA=/var/lib/lumina-stock
. "$KIT/files/lumina-services.sh"
. "$KIT/files/lumina-desktop.sh"
DB_NAME=lumina_stock
LICENSE_DIR="$LUMINA_DATA/license"
UNITS=/etc/systemd/system

c_step=$'\e[36m'; c_ok=$'\e[32m'; c_warn=$'\e[33m'; c_err=$'\e[31m'; c_off=$'\e[0m'
step() { echo; echo "${c_step}== $*${c_off}"; }
done_() { echo "   ${c_ok}$*${c_off}"; }
warn() { echo "   ${c_warn}$*${c_off}"; }
die() { echo; echo "${c_err}$*${c_off}" >&2; exit 1; }
# ask <variable> <question> [default] [required]
ask() {
    local __var=$1 q=$2 def=${3:-} req=${4:-} a
    while true; do
        if [ -n "$def" ]; then read -r -p "   $q [$def]: " a || a=''; else read -r -p "   $q: " a || a=''; fi
        a=$(printf '%s' "$a" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
        [ -z "$a" ] && a=$def
        if [ -n "$a" ] || [ -z "$req" ]; then printf -v "$__var" '%s' "$a"; return; fi
        warn 'This is required.'
    done
}
new_password() {
    local s
    s=$(head -c 400 /dev/urandom | LC_ALL=C tr -dc 'A-HJ-NP-Za-km-z2-9')
    printf '%s' "${s:0:${1:-24}}"
}
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
# Same as the website (src/lib/license/offline-license.ts):
# SHA-256 of "Lumina Stock|<machine id in lower case>", 64 hex characters.
installation_id() {
    local machine
    machine=$(tr -d '[:space:]' < /etc/machine-id | tr 'A-Z' 'a-z')
    printf '%s' "Lumina Stock|$machine" | sha256sum | cut -d' ' -f1
}
lan_addresses() {
    ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1
}
save_setting() {   # save_setting KEY VALUE: replaces or adds the line in lumina.env
    local tmp
    tmp=$(mktemp)
    grep -v "^$1=" "$ENV_FILE" > "$tmp" || true
    printf '%s=%s\n' "$1" "$2" >> "$tmp"
    cat "$tmp" > "$ENV_FILE"
    rm -f "$tmp"
}
# Runs node in a tools folder with the database settings; output in $TOOL_OUT, exit code returned.
run_tool() {
    local dir=$1; shift
    TOOL_OUT=$(cd "$dir" && (
        load_env
        export DIRECT_URL="$DATABASE_URL" CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
        "$LUMINA_HOME/node/bin/node" "$@"
    ) 2>&1)
}
# lumina-setup.mjs: its last {"result": ...} line, as "key=value" lines (result, store, email, password, message, stores, users).
run_setup() {
    run_tool "$LUMINA_HOME/tools" lumina-setup.mjs "$@"
    SETUP=$(printf '%s\n' "$TOOL_OUT" | grep '^{"result"' | tail -n 1 |
        "$LUMINA_HOME/node/bin/node" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const o=JSON.parse(s);for(const[k,v]of Object.entries(o))console.log(`${k}=${String(v).replace(/\n/g," ")}`)}catch{console.log("result=error");console.log("message=no answer")}})')
    [ "$(setup_value result)" = 'error' ] && printf '%s\n' "$TOOL_OUT" | grep -v '^{"result"' | tail -n 10
    return 0
}
setup_value() { printf '%s\n' "$SETUP" | sed -n "s/^$1=//p" | head -n 1; }
update_schema() {
    local i
    for i in 1 2; do
        run_tool "$1" node_modules/prisma/build/index.js db push --skip-generate --schema prisma/schema.prisma && return 0
        sleep 3
    done
    printf '%s\n' "$TOOL_OUT" | tail -n 25
    return 1
}
show_credentials() {   # store email password url
    local f="$LUMINA_DATA/FirstLogin.txt"
    cat > "$f" <<EOF
Lumina Stock - sign-in
Created            : $(date '+%Y-%m-%d %H:%M')
Store              : $1
Address            : $4
Login email        : $2
Temporary password : $3

1. License: the License page opens first. Send its Installation ID to your
   Lumina Stock provider and install the license file you receive.
2. Sign in with the email and temporary password above.
3. Choose your own password: round button top-right > Change Password.
4. Delete this file afterwards (sudo rm $f).
   Forgotten password: sudo bash reset-admin-password.sh in the kit.
EOF
    chmod 600 "$f"
    echo
    echo "${c_warn} WRITE THIS DOWN:${c_off}"
    echo "${c_warn}   Login email        : $2${c_off}"
    echo "${c_warn}   Password           : $3${c_off}"
    echo "   (also saved in $f - only root can read it; delete it after the first sign-in)"
}
# Program folders: the kit's copy goes to <name>.new first (the database tables are updated from
# there), then it is swapped in. A failed update leaves the installed folders as they were.
stage_dir() {
    rm -rf "${LUMINA_HOME:?}/$1.new"
    cp -a "$KIT/$1" "$LUMINA_HOME/$1.new"
}
swap_dir() {
    rm -rf "${LUMINA_HOME:?}/$1.old"
    [ -d "$LUMINA_HOME/$1" ] && mv "$LUMINA_HOME/$1" "$LUMINA_HOME/$1.old"
    mv "$LUMINA_HOME/$1.new" "$LUMINA_HOME/$1"
    rm -rf "${LUMINA_HOME:?}/$1.old"
}
# Engines copied from a Windows PC lose their "executable" mark.
fix_engines() {
    find "$1" -type f \( -name 'schema-engine-*' -o -name 'query-engine-*' \) ! -name '*.node' -exec chmod 755 {} + 2>/dev/null
    return 0
}
write_units() {
    cat > "$UNITS/lumina-stock-db.service" <<EOF
[Unit]
Description=Lumina Stock database (PostgreSQL)
After=network.target

[Service]
Type=simple
User=$LUMINA_USER
Group=$LUMINA_USER
ExecStart=$LUMINA_HOME/pgsql/bin/postgres -D $PGDATA_DIR
ExecReload=/bin/kill -HUP \$MAINPID
KillMode=mixed
KillSignal=SIGINT
TimeoutSec=120
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
    cat > "$UNITS/lumina-stock.service" <<EOF
[Unit]
Description=Lumina Stock website
Requires=lumina-stock-db.service
After=lumina-stock-db.service network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$LUMINA_USER
Group=$LUMINA_USER
WorkingDirectory=$LUMINA_HOME/app
EnvironmentFile=$ENV_FILE
Environment=NODE_ENV=production HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
ExecStartPre=/bin/bash $LUMINA_HOME/lumina-services.sh wait-db
ExecStart=$LUMINA_HOME/node/bin/node server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
    cat > "$UNITS/lumina-stock-backup.service" <<EOF
[Unit]
Description=Lumina Stock nightly backup

[Service]
Type=oneshot
ExecStart=/bin/bash $LUMINA_HOME/lumina-backup.sh Daily
EOF
    cat > "$UNITS/lumina-stock-backup.timer" <<EOF
[Unit]
Description=Lumina Stock nightly backup at 02:00

[Timer]
OnCalendar=*-*-* 02:00:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload
    systemctl enable lumina-stock-db.service lumina-stock.service lumina-stock-backup.timer >/dev/null 2>&1
}

# ---------------------------------------------------------------- checks
[ "$(id -u)" -eq 0 ] || die 'Run it with sudo:  sudo bash install.sh'
[ "$(uname -m)" = 'x86_64' ] || die "Lumina Stock needs a 64-bit Intel/AMD PC (x86_64); this PC is $(uname -m)."
[ -f "$KIT/app/server.js" ] || die "The kit is incomplete: $KIT/app/server.js is missing."
for tool in tar gzip setpriv sha256sum; do command -v "$tool" >/dev/null 2>&1 || die "'$tool' is missing on this PC."; done
[ -s /etc/machine-id ] || die '/etc/machine-id is missing (needed for the license).'
version=$(cat "$KIT/version.txt" 2>/dev/null || true)
echo "Lumina Stock offline installer (Linux) $version"
is_update=0
[ -f "$ENV_FILE" ] && [ -f "$LUMINA_HOME/app/server.js" ] && is_update=1
if ! has_systemd; then
    warn 'systemd is not running on this PC: Lumina Stock will be started now, but not at every'
    warn "startup by itself. Start it after a restart with: sudo $LUMINA_HOME/lumina-services.sh start"
fi

if [ "${1:-}" = '--reset-admin-password' ]; then
    [ $is_update -eq 1 ] || die 'Lumina Stock is not installed on this PC yet - run install.sh first.'
    step 'New temporary password for the store owner'
    db_running || db_start || die 'The database is not running.'
    run_setup reset
    [ "$(setup_value result)" = 'reset' ] || die "Could not create a new password: $(setup_value message) Nothing was changed."
    show_credentials "$(setup_value store)" "$(setup_value email)" "$(setup_value password)" "http://localhost:$(env_value PORT)"
    exit 0
fi

# ---------------------------------------------------------------- 1. questions
if [ $is_update -eq 0 ]; then
    step '1/8 Store details'
    ask store 'Store / business name' '' required
    ask phone 'Phone'
    ask city 'City'
    ask owner "Owner's name" 'Store Owner'
    ask email 'Owner login email' 'owner@lumina.local'
    ask port 'Website port' '3000'
    [[ "$port" =~ ^[0-9]+$ ]] || die "Port '$port' is not a number."
    port_in_use "$port" && die "Port $port is already used by another program. Run install.sh again and choose another port (e.g. 3001)."
else
    step '1/8 Lumina Stock is already installed - updating it (data and settings are kept)'
    port=$(env_value PORT)
fi

# ---------------------------------------------------------------- 2. user + folders
step '2/8 Lumina Stock user and folders'
if ! id "$LUMINA_USER" >/dev/null 2>&1; then
    useradd --system --home-dir "$LUMINA_DATA" --no-create-home --shell /usr/sbin/nologin "$LUMINA_USER" ||
        die "Could not create the system user '$LUMINA_USER'."
fi
mkdir -p "$LUMINA_HOME" "$LUMINA_DATA" "$LUMINA_DATA/logs" "$LICENSE_DIR" "$LUMINA_DATA/backups"
chown "$LUMINA_USER:" "$LUMINA_DATA" "$LUMINA_DATA/logs" "$LICENSE_DIR"
chmod 750 "$LUMINA_DATA"
chmod 700 "$LUMINA_DATA/backups"
done_ "$LUMINA_HOME (program), $LUMINA_DATA (data)."

# ---------------------------------------------------------------- 3. backup before update
if [ $is_update -eq 1 ]; then
    step '3/8 Backup before update'
    app_stop
    if bash "$KIT/files/lumina-backup.sh" PreUpdate; then
        done_ 'Database backed up.'
    else
        warn 'The backup failed.'
        read -r -p '   Continue the update without a backup? (y/N): ' go || go=''
        [[ "$go" =~ ^[yY] ]] || { app_start; die 'Update cancelled. Nothing was changed.'; }
    fi
else
    step '3/8 Backup before update (skipped: new installation)'
fi

# ---------------------------------------------------------------- 4. Node.js + PostgreSQL programs
step '4/8 Node.js and PostgreSQL'
node_tar=$(ls -1 "$KIT"/installers/node-v*-linux-x64.tar.gz 2>/dev/null | sort -V | tail -n 1)
pg_tgz=$(ls -1 "$KIT"/installers/embedded-postgres-linux-x64-*.tgz 2>/dev/null | sort -V | tail -n 1)
[ -n "$node_tar" ] || [ -x "$LUMINA_HOME/node/bin/node" ] || die 'installers/node-v...-linux-x64.tar.gz is missing from the kit.'
[ -n "$pg_tgz" ] || [ -x "$LUMINA_HOME/pgsql/bin/postgres" ] || die 'installers/embedded-postgres-linux-x64-....tgz is missing from the kit.'
if [ -n "$pg_tgz" ] && [ -f "$PGDATA_DIR/PG_VERSION" ]; then
    kit_major=$(basename "$pg_tgz" | sed -E 's/^embedded-postgres-linux-x64-([0-9]+)\..*/\1/')
    data_major=$(cat "$PGDATA_DIR/PG_VERSION")
    [ "$kit_major" = "$data_major" ] || {
        [ $is_update -eq 1 ] && app_start
        die "The database is PostgreSQL $data_major but this kit has PostgreSQL $kit_major. Nothing was changed."
    }
fi
db_stop
tmp=$(mktemp -d)
if [ -n "$node_tar" ]; then
    tar -xzf "$node_tar" -C "$tmp" || die "Could not unpack $node_tar."
    rm -rf "${LUMINA_HOME:?}/node"
    mv "$tmp"/node-v*-linux-x64 "$LUMINA_HOME/node"
fi
if [ -n "$pg_tgz" ]; then
    tar -xzf "$pg_tgz" -C "$tmp" || die "Could not unpack $pg_tgz."
    rm -rf "${LUMINA_HOME:?}/pgsql"
    mv "$tmp/package/native" "$LUMINA_HOME/pgsql"
    # The package keeps its library links in pg-symlinks.json ("native/lib/x.so.5.17" -> "native/lib/x.so.5").
    "$LUMINA_HOME/node/bin/node" -e '
        const fs = require("fs"), path = require("path");
        const home = process.argv[1];
        for (const { source, target } of JSON.parse(fs.readFileSync(path.join(home, "pg-symlinks.json"), "utf8"))) {
            const t = path.join(home, target.replace(/^native\//, ""));
            const s = path.join(home, source.replace(/^native\//, ""));
            try { fs.unlinkSync(t); } catch {}
            fs.symlinkSync(path.relative(path.dirname(t), s), t);
        }' "$LUMINA_HOME/pgsql" || die 'Could not set up the PostgreSQL libraries.'
fi
rm -rf "$tmp"
chmod -R a+rX "$LUMINA_HOME/node" "$LUMINA_HOME/pgsql"
"$LUMINA_HOME/node/bin/node" -v >/dev/null 2>&1 || die 'Node.js does not run on this PC.'
"$LUMINA_HOME/pgsql/bin/postgres" --version >/dev/null 2>&1 || die 'PostgreSQL does not run on this PC.'
done_ "Node.js $("$LUMINA_HOME/node/bin/node" -v), $("$LUMINA_HOME/pgsql/bin/postgres" --version | sed 's/^postgres (PostgreSQL) /PostgreSQL /')."

# ---------------------------------------------------------------- 5. database
step '5/8 Database'
if [ ! -f "$PGDATA_DIR/PG_VERSION" ]; then
    db_port=5433
    while port_in_use "$db_port"; do db_port=$((db_port + 1)); done
    db_password=$(new_password)
    pwfile=$(mktemp)
    printf '%s' "$db_password" > "$pwfile"
    chown "$LUMINA_USER:" "$pwfile"
    mkdir -p "$PGDATA_DIR" && chown "$LUMINA_USER:" "$PGDATA_DIR" && chmod 700 "$PGDATA_DIR"
    init_out=$(as_lumina "$LUMINA_HOME/pgsql/bin/initdb" -D "$PGDATA_DIR" -U "$LUMINA_USER" --pwfile="$pwfile" \
        --auth=scram-sha-256 -E UTF8 --locale=C 2>&1)
    init_status=$?
    rm -f "$pwfile"
    [ $init_status -eq 0 ] || { printf '%s\n' "$init_out" | tail -n 15; die 'Creating the database failed.'; }
    cat >> "$PGDATA_DIR/postgresql.conf" <<EOF

# ---- Lumina Stock (offline installer) ----
listen_addresses = '127.0.0.1'
port = $db_port
unix_socket_directories = ''
max_connections = 50
EOF
    if [ $is_update -eq 0 ] || [ ! -f "$ENV_FILE" ]; then
        (umask 027; printf '%s\n' '# Lumina Stock settings (written by the offline installer). Only root and the lumina user can read this file.' \
            "PORT=$port" "AUTH_SECRET=$(new_password 48)" 'COOKIE_SECURE=false' > "$ENV_FILE")
    fi
    db_url="postgresql://$LUMINA_USER:$db_password@127.0.0.1:$db_port/$DB_NAME?schema=public"
    save_setting DB_HOST 127.0.0.1
    save_setting DB_PORT "$db_port"
    save_setting DB_NAME "$DB_NAME"
    save_setting DB_USER "$LUMINA_USER"
    save_setting DB_PASSWORD "$db_password"
    save_setting DATABASE_URL "$db_url"
    save_setting DIRECT_URL "$db_url"
    done_ "New database server on 127.0.0.1:$db_port."
else
    [ -f "$ENV_FILE" ] && [ -n "$(env_value DB_PASSWORD)" ] ||
        die "$PGDATA_DIR exists but its settings ($ENV_FILE) are missing. Move that folder away to start with an empty database."
    # A first install that stopped half-way: keep its database, use the port answered now.
    [ $is_update -eq 0 ] && save_setting PORT "$port"
    done_ 'Existing database kept.'
fi
chown root:"$LUMINA_USER" "$ENV_FILE"
chmod 640 "$ENV_FILE"
# Offline license check on (also for PCs installed before the kit had it).
[ "$(env_value LICENSE_MODE)" = 'offline' ] || save_setting LICENSE_MODE offline
[ "$(env_value LICENSE_DIR)" = "$LICENSE_DIR" ] || save_setting LICENSE_DIR "$LICENSE_DIR"

if has_systemd; then
    cp "$KIT/files/lumina-services.sh" "$LUMINA_HOME/lumina-services.sh"
    write_units
fi
db_start || die "The database server did not start. See: journalctl -u lumina-stock-db  (or $LUMINA_DATA/logs/postgres.log)"
done_ 'Database server running.'

# ---------------------------------------------------------------- 6. tables + program files
step '6/8 Database tables and program files'
for dir in app tools; do stage_dir "$dir" || { [ $is_update -eq 1 ] && app_start; die "Copying $dir failed (disk full?)."; }; done
fix_engines "$LUMINA_HOME/tools.new"
fix_engines "$LUMINA_HOME/app.new"
# Tables first, from the new copy: if that fails, the installed version is untouched.
if ! update_schema "$LUMINA_HOME/tools.new"; then
    rm -rf "${LUMINA_HOME:?}/app.new" "${LUMINA_HOME:?}/tools.new"
    [ $is_update -eq 1 ] && { app_start; echo "${c_err}   The previous version was started again; nothing was changed. The backup is in $LUMINA_DATA/backups.${c_off}"; }
    die 'Database tables could not be created / updated. Send the messages above to your Lumina Stock provider.'
fi
done_ 'Database tables are up to date.'
for dir in app tools; do swap_dir "$dir" || die "Installing $dir failed."; done
for f in lumina-services.sh lumina-backup.sh lumina-restore.sh; do
    install -m 755 "$KIT/files/$f" "$LUMINA_HOME/$f"
done
[ -n "$version" ] && printf '%s\n' "$version" > "$LUMINA_HOME/version.txt"
chmod -R a+rX "$LUMINA_HOME/app" "$LUMINA_HOME/tools"
# Next.js keeps a cache next to the website.
mkdir -p "$LUMINA_HOME/app/.next/cache" && chown -R "$LUMINA_USER:" "$LUMINA_HOME/app/.next/cache"
done_ "Installed in $LUMINA_HOME."

# ---------------------------------------------------------------- 7. store + owner
store_created=''
run_setup status
[ "$(setup_value result)" = 'status' ] || die "Could not read the database: $(setup_value message)"
if [ "$(setup_value stores)" = '0' ]; then
    step '7/8 Creating the store and the owner account'
    if [ $is_update -eq 1 ]; then
        echo '   The database has no store yet.'
        ask store 'Store / business name' '' required
        ask phone 'Phone'
        ask city 'City'
        ask owner "Owner's name" 'Store Owner'
        ask email 'Owner login email' 'owner@lumina.local'
    fi
    args=(create --store "$store" --owner "$owner" --email "$email")
    [ -n "$phone" ] && args+=(--phone "$phone")
    [ -n "$city" ] && args+=(--city "$city")
    run_setup "${args[@]}"
    [ "$(setup_value result)" = 'created' ] || die "Creating the store failed: $(setup_value message)"
    store_created=1
    cred_store=$(setup_value store); cred_email=$(setup_value email); cred_password=$(setup_value password)
    done_ "Store '$cred_store' created."
else
    step '7/8 Store (kept)'
    done_ "The database already has $(setup_value stores) store(s) and $(setup_value users) user(s)."
fi

# ---------------------------------------------------------------- 8. start + firewall + backups
step '8/8 Website, firewall and nightly backup'
app_start
url="http://localhost:$port"
if wait_port "$port" 90; then done_ 'The website is running.'; else warn "The website did not answer yet. See: journalctl -u lumina-stock  (or $LUMINA_DATA/logs/server.log)"; fi
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
    ufw allow "$port/tcp" comment 'Lumina Stock' >/dev/null && done_ "Firewall (ufw): port $port opened."
elif command -v firewall-cmd >/dev/null 2>&1 && [ "$(firewall-cmd --state 2>/dev/null)" = 'running' ]; then
    firewall-cmd --permanent --add-port="$port/tcp" >/dev/null && firewall-cmd --reload >/dev/null && done_ "Firewall (firewalld): port $port opened."
fi
if has_systemd; then
    systemctl start lumina-stock-backup.timer
    done_ "Nightly backup at 02:00 into $LUMINA_DATA/backups (kept 30 days)."
else
    warn "No systemd: no nightly backup. Make one with: sudo $LUMINA_HOME/lumina-backup.sh Manual"
fi

# The Lumina Stock desktop app (window with its own icon, opens this PC's website).
desktop_ok=''
install_desktop_app "$KIT" "$port"
case $? in
    0) desktop_ok=1; done_ 'Desktop app installed (applications menu and desktop icon: "Lumina Stock").' ;;
    2) ;;
    *) warn 'The desktop app could not be installed. The website still works in the browser.' ;;
esac

id=$(installation_id)
printf '%s\n' "$id" > "$LUMINA_DATA/InstallationID.txt"
[ -n "$store_created" ] && show_credentials "$cred_store" "$cred_email" "$cred_password" "$url"

echo
echo "${c_ok}Lumina Stock is installed.${c_off}"
echo "   This PC        : $url"
for a in $(lan_addresses); do echo "   Other PCs/phones: http://$a:$port"; done
echo "   Installation ID: $id"
echo "                    (also in $LUMINA_DATA/InstallationID.txt)"
if [ -n "$desktop_ok" ]; then
    echo
    echo '   Open "Lumina Stock" from the applications menu or the desktop icon.'
    echo '   Counter PCs: copy this kit there and run  sudo bash install-desktop.sh'
fi
if [ ! -f "$LICENSE_DIR/license.json" ]; then
    echo
    if [ -n "$desktop_ok" ]; then
        echo '   LICENSE: the app opens the activation screen. Send the Installation ID to your Lumina'
        echo '   Stock provider, then drop the license file you receive there (or paste its text).'
    else
        echo "   LICENSE: open $url/license, send the Installation ID to your Lumina Stock provider and"
        echo '   install the license file you receive there. Then sign in.'
    fi
fi
