Lumina Stock - offline installation kit for LINUX
=================================================

INSTALL ON A NEW PC
  1. Copy LuminaKit-Linux_<date>.tar.gz to the PC (USB stick) and unpack it in your home
     folder (right-click > Extract Here, or:  tar -xzf LuminaKit-Linux_<date>.tar.gz).
  2. Open a terminal in the unpacked folder and run:
         sudo bash install.sh
  3. Answer the questions (store name, phone, city, owner's name and login email, port).
  4. The owner's email + TEMPORARY password are shown at the end and saved in
     /var/lib/lumina-stock/FirstLogin.txt (only root can read it: sudo cat ...).
  5. Open "Lumina Stock" from the applications menu or the icon on the desktop (the desktop
     app; without it open http://localhost:3000/license in Firefox or Chrome). It shows the
     activation screen: "Copy ID" or "Send on WhatsApp" and send the Installation ID to your
     Lumina Stock provider (it is also shown at the end of the installation and saved in
     /var/lib/lumina-stock/InstallationID.txt). Drop the .json license file you receive on the
     screen, or copy the license text from WhatsApp and press Ctrl+V, then "Activate Lumina
     Stock" and "Continue to sign in".
  6. Sign in with the email and password, then choose your own password (round button
     top-right > Change Password) and delete FirstLogin.txt.

  FORGOTTEN PASSWORD:  sudo bash reset-admin-password.sh
  It gives the store owner a NEW temporary password. Nothing else is changed.

  Needs: 64-bit Linux on an Intel/AMD PC (x86_64) with systemd, e.g. Ubuntu 20.04 or newer,
  Linux Mint 20+, Debian 11+, Fedora. No internet. Everything else is in the kit:
    installers/node-v...-linux-x64.tar.gz                Node.js
    installers/embedded-postgres-linux-x64-17....tgz     PostgreSQL 17
  Lumina Stock runs its own database server (127.0.0.1, port 5433 or the next free one);
  a PostgreSQL that is already on the PC is not touched.

UPDATE AN EXISTING PC
  Unpack the new kit and run  sudo bash install.sh  again. It:
    - backs up the database first (/var/lib/lumina-stock/backups/lumina-PreUpdate-*.tar.gz),
    - updates the database tables (if that is not possible, nothing is changed and the
      old version keeps running),
    - replaces the program files and keeps all data and settings.

OTHER PCs / PHONES ON THE SAME NETWORK
  Linux counter PCs: copy the kit there and run  sudo bash install-desktop.sh
  (only the desktop app: no database, no license there). It searches the shop network and
  shows the main computer: click it, or type the address the installer showed
  (e.g. 192.168.1.10). Ctrl+Shift+S in the app shows this screen again (change computer).
  Remove it again:  sudo bash install-desktop.sh --remove
  Windows counter PCs: Lumina-Stock-Desktop-Setup-<version>.exe from the Windows kit.
  Phones / tablets: at the end the installer shows addresses like http://192.168.1.10:3000 -
  open that in Chrome or Firefox. The port is opened in the firewall if ufw or
  firewalld is switched on. Give this PC a fixed IP address in the router so the address
  does not change.

STARTING AND STOPPING
  Lumina Stock starts with the PC by itself (systemd services lumina-stock-db and lumina-stock).
  Restart it:  sudo systemctl restart lumina-stock
  Status:      sudo /opt/lumina-stock/lumina-services.sh status
  Logs:        journalctl -u lumina-stock    and    journalctl -u lumina-stock-db

BACKUPS
  Every night at 02:00 (systemd timer lumina-stock-backup) into /var/lib/lumina-stock/backups,
  kept 30 days (pre-update backups are kept). The website stops for a few seconds meanwhile.
  Copy that folder to a USB stick / another PC regularly (sudo cp -r ...).
  Backup now:  sudo /opt/lumina-stock/lumina-backup.sh Manual
  Restore (replaces the current data!):
               sudo /opt/lumina-stock/lumina-restore.sh /var/lib/lumina-stock/backups/<file>.tar.gz

LICENSE
  Lumina Stock only works with a license file made for this PC. When it expires the
  program stops (all data is kept) until a new license file is installed on the License
  page (http://localhost:3000/license). 15 days before the end a warning shows at the top.
  Renewal = just a new license file. A new PC (or Linux re-installed) gets a new
  Installation ID and needs a new license.
  Keep the date and time of this PC correct: a clock turned back stops the program.

WHERE THINGS ARE
  Program          /opt/lumina-stock/app (website), node (Node.js), pgsql (PostgreSQL), tools
  Settings         /opt/lumina-stock/lumina.env   (port, database login, secret key)
  Database         /var/lib/lumina-stock/pgdata   (database "lumina_stock", user "lumina")
  Backups          /var/lib/lumina-stock/backups  (database + license)
  License          /var/lib/lumina-stock/license/license.json

OFFLINE NOTES
  Everything for selling, stock, invoices, purchases, customers and reports works offline.
  Features that call outside services (AI assistant, e-mail, WhatsApp, online payments,
  importing from websites) need internet and their keys added to lumina.env
  (then: sudo systemctl restart lumina-stock).
