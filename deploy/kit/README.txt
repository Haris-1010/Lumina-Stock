Lumina Stock - offline installation kit
=======================================

INSTALL ON A NEW PC
  1. Copy this whole folder to the PC (USB stick), e.g. to D:\LuminaKit.
  2. Double-click Install.cmd and allow administrator rights.
  3. Answer the questions (store name, phone, city, owner's name and login email, port).
  4. The owner's email + TEMPORARY password are shown at the end and saved in
     C:\LuminaStockData\FirstLogin.txt (opens in Notepad; only administrators can read it).
  5. The browser opens the License page (http://localhost:3000/license). Send its
     Installation ID to your Lumina Stock provider (WhatsApp is fine; it is also in
     C:\LuminaStockData\InstallationID.txt). Click "Choose license file", pick the .json file
     you receive, then "Install license" and "Continue to sign in".
  6. Sign in with the email and password, then choose your own password (round button
     top-right > Change Password) and delete FirstLogin.txt.

  FORGOTTEN PASSWORD: double-click Reset-AdminPassword.cmd. It gives the store owner a
  NEW temporary password (shown + saved in FirstLogin.txt). Nothing else is changed.

  Needs: Windows 10/11 or Windows Server 2016+ (64-bit). No internet.
  installers\ must contain (Make-Kit puts them there):
    - postgresql-17.x-x-windows-x64.exe   (PostgreSQL 17, EDB Windows installer)
    - node-v22.x.x-win-x64.zip            (Node.js, Windows 64-bit zip)
  If PostgreSQL is already installed on the PC, the installer uses it and asks for the
  password of its "postgres" user once.
  If that PostgreSQL already has a database "lumina_stock" made by someone else (e.g. on a
  development PC), the installer asks: 1 = new empty database (default), 2 = use it, 3 = stop.

UPDATE AN EXISTING PC
  Copy the new kit and double-click Install.cmd again. It:
    - backs up the database first (C:\LuminaStockData\Backups\lumina-PreUpdate-*.dump),
    - updates the database tables (if that is not possible, nothing is changed and the
      old version keeps running),
    - replaces the program files and keeps all data and settings.

OTHER PCs / PHONES ON THE SAME NETWORK
  At the end the installer shows addresses like http://192.168.1.10:3000 - open that in
  Chrome or Edge on the other PC or phone. The Windows firewall port is opened for
  private (home/work) networks. Give this PC a fixed IP address in the router so the
  address does not change.

STARTING AND STOPPING
  Lumina Stock starts with Windows by itself (Task Scheduler: "Lumina Stock").
  Restart it:  Task Scheduler > Lumina Stock > End, then Run (or restart the PC).
  Logs:        C:\LuminaStock\logs\server.log, server-error.log, starts.log

BACKUPS
  Every night at 02:00 (Task Scheduler: "Lumina Stock Nightly Backup") into
  C:\LuminaStockData\Backups, kept 30 days (pre-update backups are kept).
  Copy that folder to a USB stick / another PC regularly.
  Restore (replaces the current data!):
    "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" -h localhost -U postgres
        -d lumina_stock --clean --if-exists C:\LuminaStockData\Backups\<file>.dump

LICENSE
  Lumina Stock only works with a license file made for this PC. When it expires the
  program stops (all data is kept) until a new license file is installed on the License
  page (http://localhost:3000/license). 15 days before the end a warning shows at the top.
  Renewal = just a new license file. A new PC (or Windows re-installed) gets a new
  Installation ID and needs a new license.
  Keep the date and time of this PC correct: a clock turned back stops the program.

WHERE THINGS ARE
  Program          C:\LuminaStock\app          (website)  and  C:\LuminaStock\node (Node.js)
  Settings         C:\LuminaStock\lumina.env   (port, database login, secret key)
  Database         PostgreSQL, database "lumina_stock", user "lumina"
                   (DB_NAME in lumina.env: "lumina_stock_2" etc. when the PC already had a
                   database of that name that the installer was told not to use)
  Backups          C:\LuminaStockData\Backups
  License          C:\ProgramData\LuminaStock\license.json (copied into Backups\License every night)
  PostgreSQL admin C:\LuminaStockData\postgres-superuser.json (only if this kit installed PostgreSQL)

OFFLINE NOTES
  Everything for selling, stock, invoices, purchases, customers and reports works offline.
  Features that call outside services (AI assistant, e-mail, WhatsApp, online payments,
  importing from websites) need internet and their keys added to lumina.env.
