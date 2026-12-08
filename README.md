# Gmail Workspace

**English:** a lightweight multi-account Gmail desktop client for Windows, built with Electron.
Each account runs in its own isolated session, with a slim sidebar to switch between them,
proper desktop notifications that show the newest message instead of the whole thread,
drag & drop ordering, zoom shortcuts, light / dark theme and silent auto-updates.
Not affiliated with or endorsed by Google. The documentation below is in German.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Ein Multi-Account-Gmail-Client auf Electron-Basis. Jedes Konto läuft in einem
eigenen `<webview>` mit eigener Session-Partition, dazu eine schlanke
Seitenleiste im Apple-nahen Glasdesign. Ersetzt WebCatalog, ohne dessen
Update-Nerverei.

**Stand:** Version 1.0.2, funktionsfähig und als Installer gebaut.
Der Fehler mit dem Taskleisten-Symbol wurde erfolgreich behoben, siehe
[docs/taskleisten-icon.md](docs/taskleisten-icon.md). In Version 1.0.2 wurden Drag & Drop-Sortierung, Zoom-Shortcuts und das Gmail 2020 Logo ergänzt.

---

## Aufbau

```
main.js              Main-Prozess: Fenster, Benachrichtigungen, Theme, Icon
  ├── notification-text.js   Aufbereitung der Vorschautexte (getestet)
  ├── link-policy.js         Wohin ein Link gehört (getestet)
  └── auto-update.js         Stille Aktualisierung
preload.js           Läuft in jedem Gmail-Webview, fängt window.Notification ab
renderer.js          Seitenleiste, Konten, Einstellungen, Theme-Schalter
index.html           Fenstergerüst, Content-Security-Policy
styles.css           Design-Tokens und gesamte Gestaltung
vendor/              Lokale Kopien von Font Awesome und Cropper.js
assets/icon.png      Laufzeit-Icon (256 px)
assets/icon.ico      Laufzeit-Icon für Windows (16–256 px)
build/               Build-Ressourcen, nicht Teil des Programms
  ├── icon.ico              Icon für die .exe
  ├── icon.png              Quelle für die Icon-Erzeugung (1024 px, quadratisch)
  ├── icon-V2-source.png    Originallogo wie geliefert (1075 × 1060)
  └── mail-logo-source.png  Erstes Logo, abgelöst durch V2
test/                Testlauf mit `npm test`
```

Konten liegen in `localStorage` unter `gmail-accounts`
(`{id, name, email?, color, image?}`), die Theme-Wahl unter `gmail-theme`.
Sitzungsdaten und Cookies liegen je Konto in der Partition `persist:<id>` unter
`%APPDATA%\gmail-workspace`.

**Wichtig:** Entwicklungsmodus und installierte Fassung teilen sich dieses
Verzeichnis. Deshalb bleiben die Anmeldungen nach dem Installieren erhalten —
und deshalb gibt es eine Einzelinstanz-Sperre, sonst sperren sich zwei Kopien
gegenseitig die Sitzungsdateien (`Unable to create cache`).

---

## Benachrichtigungen — die zentrale Erkenntnis

Das war der aufwendigste Teil des Projekts. Die Kurzfassung, damit sie niemand
erneut erarbeiten muss:

**Gmail gibt den Text der neuesten Nachricht nirgends heraus.**

| Quelle | Was sie liefert |
|---|---|
| `options.body` von Gmails eigener Notification | **nur den Betreff**, keinen Nachrichtentext |
| Listen-Snippet `.y2` in `tr.zE` | Vorschau der **Konversation** |
| Atom-Feed `/mail/u/N/feed/atom` | ebenfalls **Konversation** |

Beide Vorschauen bleiben bei der **ältesten ungelesenen** Nachricht stehen,
solange der Thread ungelesen ist. Im Feed nachgewiesen: bei drei ungelesenen
Nachrichten meldet er `<fullcount>1</fullcount>`, ein einziges `<entry>`, dessen
Link `view=conv` enthält, und dessen `<issued>` der ersten Nachricht entspricht.

**Konsequenz für die Umsetzung:** Für Folge-Nachrichten in einem ungelesenen
Thread gibt es keinen korrekten Vorschautext. Die App erkennt diesen Fall daran,
dass sich das Listen-Snippet seit der letzten Benachrichtigung dieses Threads
nicht verändert hat (`trackThread` in `notification-text.js`), und zeigt dann
`N. neue Nachricht in diesem Thread` statt eines falschen Textes. Sobald der
Thread gelesen wird, gibt es wieder echten Text.

Der Atom-Feed wurde ausprobiert und wieder **entfernt** — er löst das Problem
nicht und kostete einen Netzabruf pro Benachrichtigung. Der einzige Weg zu
echtem Text pro Nachricht wäre die **Gmail API mit OAuth**
(`users.messages.get` liefert ein `snippet` je Nachricht).

Bekannte Schwäche der Erkennung: zwei aufeinanderfolgende Nachrichten mit
identischem Text nach dem Lesen sehen aus wie ein unverändertes Snippet und
bekommen fälschlich den Hinweis. Im Alltag praktisch ausgeschlossen, beim Testen
mit Copy-Paste aber möglich — dort unterschiedliche Texte verwenden.

### Weitere Details

* Der Vorschautext wird auf 80 Zeichen an der Wortgrenze gekürzt; das füllt die
  zwei Zeilen, die Windows unter dem Betreff anzeigt.
* `extractNewestMessage` muss ohne Zeilenumbrüche auskommen: Gmail-Snippets sind
  immer einzeilig. Zitat-Header dürfen deshalb **nicht** auf `\n` verankert
  werden — das war ein eigener Fehler in der ersten Fassung.
* Erkannt werden beide deutschen Zitatformen (`Am … schrieb …:` und
  `Name <mail> schrieb am …:`), die englische, `>`-Zitate und
  Weiterleitungs-Header.
* `NOTIFY_DEBUG=1 npm start` protokolliert pro Benachrichtigung, welche Quelle
  welchen Text geliefert hat und welche gewonnen hat.
* **Klick-Aktion:** fokussiert die App, wechselt zum passenden Konto und öffnet
  die neueste ungelesene Mail.

---

## Darstellung

* Design-Tokens in `styles.css`: gestufte Text-, Füll- und Trennfarben nach
  Apple-Vorbild, dazu Radien-, Schatten- und Bewegungsskala. Hell und Dunkel
  bleiben dadurch automatisch stimmig.
* **Theme-Schalter** in den Einstellungen (System / Hell / Dunkel). Umgesetzt
  über `nativeTheme.themeSource` im Main-Prozess — dadurch folgen Oberfläche,
  Fensterknöpfe **und die eingebetteten Gmail-Ansichten** derselben Wahl. Die
  Fensterknöpfe müssen bei jedem Wechsel über `setTitleBarOverlay` nachgezogen
  werden, sonst werden sie unsichtbar.
* Kontokacheln: acht Farbverläufe, Anfangsbuchstabe des Namens, eigenes
  Profilbild optional (Zuschneiden über Cropper.js, Speicherung als Base64).
  Der Buchstabe läuft beim Tippen live mit, ohne Neu-Rendern — sonst verlöre das
  Eingabefeld den Fokus.
* **Farbe der Kachel wählen:** der kleine Knopf in der Ecke der Kachel öffnet ein
  Feld mit den acht Farben; die gewählte trägt Haken und Ring. Neue Konten
  bekommen die erste noch freie Farbe (`nextFreeColor`), ein bloßer Zähler
  begänne nach jedem Programmstart wieder vorn und vergäbe Farben doppelt.
  Zwei Eigenheiten der Umsetzung: das Auswahlfeld hängt am `<body>` und wird per
  `getBoundingClientRect` platziert — innerhalb der Einstellungsliste würde es
  von deren `overflow` und `mask-image` beschnitten und am Rand verblassen; und
  die Farbe wird gezielt per `classList` getauscht statt über `renderSettings()`,
  das dem offenen Feld seinen Anker entzöge. Der Ring um die gewählte Farbe ist
  neutral (`--text-secondary`), ein blauer verschwände auf den blauen Feldern.
* Benachrichtigungs-Bubble: eigener Ring in Leistenfarbe, Tabellenziffern,
  ab 100 `99+`. Die Abdunklung inaktiver Konten liegt bewusst auf der Kachel und
  nicht auf dem Container, damit die Zahl überall gleich gut lesbar bleibt.
* **Profilbild aus Google übernehmen:** liest Name, Adresse und Bild aus dem
  `aria-label` des Konto-Schalters (`Google-Konto: Name (mail@example.com)`),
  ersatzweise die Adresse aus dem Seitentitel.
* **Drag & Drop:** Konten lassen sich sowohl in der Seitenleiste als auch im
  Einstellungsmenü frei per Maus sortieren. Das UI aktualisiert sich dabei synchron
  ohne die E-Mail-Sitzungen (WebViews) neu zu laden.
* **Zoom-Steuerung:** Die Tastenkürzel `Strg +`, `Strg -` und `Strg 0` zoomen gezielt
  nur die Gmail-Oberfläche, während das eigene UI (Seitenleiste, Menüs) gestochen scharf
  und maßstabsgetreu bleibt.

---

## Sicherheit

| Maßnahme | Wo |
|---|---|
| Keine fremden Skripte — Font Awesome und Cropper.js liegen lokal | `vendor/` |
| Content-Security-Policy, Skripte nur aus dem Programm | `index.html` |
| Maskierung von Name, Adresse und Bild-URL vor `innerHTML` | `escapeHtml` in `renderer.js` |
| Links im Standardbrowser statt im App-Fenster | `link-policy.js` |
| Berechtigungen: nur Benachrichtigungen, alles andere abgelehnt | `main.js` |
| Einzelinstanz-Sperre | `main.js` |

**Warum das mit den Skripten wichtig ist:** Das Hauptfenster läuft mit
`nodeIntegration: true` und `contextIsolation: false`. Nachgeladener Fremdcode
hätte dort vollen Zugriff auf das Dateisystem. Vorher kamen zwei Bibliotheken
von cdnjs.

**Linkverhalten:** Google-Adressen (`*.google.com`, `*.googleusercontent.com`,
`*.gstatic.com`) bleiben in der App, sonst bricht die Anmeldung ab. Gmails
Weiterleiter `google.com/url?q=…` wird ausgepackt, damit im Browser die echte
Zieladresse in der Adresszeile steht. Andere Schemata (`javascript:`, `file:`,
`data:`) werden verworfen.

**Bewusst so gelassen:** `contextIsolation=no` in den Gmail-Webviews. Ohne das
könnte `preload.js` `window.Notification` nicht ersetzen, und daran hängt die
gesamte Benachrichtigungsfunktion. Node ist in den Webviews aus, Gmail-Seitencode
kommt also nicht an `require`. Das Schlimmste wäre eine Benachrichtigung mit
erfundenem Text.

**Nicht behoben:** Die `.exe` ist nicht signiert, deshalb meldet sich Windows
SmartScreen beim ersten Start einmal. Ein Zertifikat kostet etwa 200–400 € im
Jahr.

---

## Icons

Quelle ist `build/icon-V2-source.png` (1075 × 1060, transparente Ecken). Da
Icon-Formate quadratische Kacheln verlangen, wird die Grafik **unverzerrt und
unbeschnitten** mittig auf eine quadratische transparente Fläche gelegt; daraus
entstehen `build/icon.png` (1024 px) und `assets/icon.png` (256 px), und daraus
wiederum `build/icon.ico` mit sieben Kacheln (16, 24, 32, 48, 64, 128, 256).
`assets/icon.ico` ist eine Kopie davon für die Laufzeit.

Die Erzeugung läuft nun automatisch über das Skript `generate-icons.js`, welches
das neue Logo (`mail-logo_V5.png`) mit `sharp` quadratisch auffüllt, auf 1024
bzw. 256 Pixel skaliert und über `png-to-ico` die passenden `.ico`-Dateien
generiert. Aufruf: `node generate-icons.js`.

**Zwei Fallstricke, die schon zugeschlagen haben:**

1. Das Laufzeit-Icon muss über `extraResources` **neben** dem asar-Archiv liegen
   und über `process.resourcesPath` geladen werden. Native Windows-APIs können
   nicht aus einem asar lesen; zeigt der Pfad hinein, schlägt das Laden still
   fehl und Electron nimmt sein eigenes Logo. `main.js` protokolliert deshalb
   beim Start, ob das Icon geladen wurde.
2. Font Awesome verweist intern auf `../webfonts/`. Die Schriften müssen daher
   in `vendor/webfonts/` liegen, nicht in `vendor/fontawesome/webfonts/`, sonst
   sind alle Symbole leere Kästchen.

---

## Build und Auslieferung

```bash
npm start                    # Entwicklungsmodus
NOTIFY_DEBUG=1 npm start     # zusätzlich Benachrichtigungs-Protokoll
npm test                     # 25 Tests, Benachrichtigungs- und Link-Logik
npm run build                # Installer nach dist/, ohne Veröffentlichung
npm run release              # baut und lädt zu GitHub Releases (braucht GH_TOKEN)
```

* **Installer:** `dist/Gmail Workspace-Setup-1.0.0.exe`, NSIS, ca. 101,5 MB.
  Installiert **ohne Admin-Rechte** nach `%LOCALAPPDATA%\Programs\gmail-workspace`
  (`oneClick: true`, `perMachine: false`).
* **Auto-Update** (`auto-update.js`): prüft 20 Sekunden nach dem Start und danach
  alle sechs Stunden, lädt im Hintergrund, installiert beim nächsten Beenden.
  Ohne jeden Dialog. Fehler werden geschluckt und einzeilig protokolliert.
* Im Entwicklungsmodus ist die Aktualisierung abgeschaltet (`app.isPackaged`).

### Wo die Updates herkommen

Öffentliches Repo **[RoboDave21/email-client-releases](https://github.com/RoboDave21/email-client-releases)**,
Version 1.0.0 ist dort veröffentlicht.

Hintergrund der Entscheidung: Das Code-Repo `RoboDave21/email-client` ist privat.
Aus einem privaten Repo könnte die App nur mit einem eingebauten GitHub-Token
lesen — und das ließe sich aus der `.exe` auslesen. Deshalb ein **zweites,
öffentliches Repo nur für die Installer**; der Quellcode bleibt privat.

**Neue Version veröffentlichen:**

```bash
# version in package.json erhöhen, dann:
GH_TOKEN="$(gh auth token)" npm run release
```

Installierte Kopien holen sie sich danach von selbst. Je Release müssen drei
Dateien im Repo liegen: die `.exe`, `latest.yml` und die `.blockmap`. Ohne
`latest.yml` findet die App keine Aktualisierung, ohne Blockmap lädt sie immer
die ganze Datei statt nur der geänderten Teile.

**Ende-zu-Ende geprüft** (10.08.2026): Eine testweise auf 0.9.0 gesetzte Fassung
fand 1.0.0, lud sie im Hintergrund und meldete
`Version 1.0.0 liegt bereit und wird beim Beenden installiert.` — ohne Dialog.
Der anonyme Abruf von `releases.atom` und `latest.yml` liefert `HTTP 200`, die
App braucht also keinen Zugangsschlüssel.

### Electron aktuell halten

Gmail aktualisiert sich serverseitig, der eingebaute Chromium nicht. Zwei- bis
viermal im Jahr:

```bash
npm install --save-dev electron@latest && npm test && npm run release
```

Versionsstände: Electron 43.3.0, electron-builder 26.15.3, electron-updater 6.8.9.

---

## Offene Punkte

- [x] **Taskleisten-Symbol** zeigte das Electron-Logo. Behoben durch Änderung der
      `AppUserModelID`. Dokumentation: [docs/taskleisten-icon.md](docs/taskleisten-icon.md)
- [ ] **Code-Signing**, damit die SmartScreen-Warnung verschwindet.
- [ ] **System-Tray:** beim Schließen in den Infobereich minimieren statt
      beenden, damit Benachrichtigungen weiterlaufen.
- [ ] **Downloads/Anhänge** sauber behandeln (Speichern-Dialog).
- [ ] **Kontextmenü** per Rechtsklick (Kopieren, Einfügen), fehlt im `<webview>`.
- [ ] **Tastenkombinationen**, z. B. `Strg+N` für eine neue Mail.
- [ ] **Gmail API mit OAuth**, falls echte Vorschautexte pro Nachricht gewünscht
      sind (siehe Abschnitt Benachrichtigungen).

---

## Entwicklung

1. `npm install`
2. `npm start`
3. `npm test` vor jedem Build.

Die getestete Logik liegt bewusst in eigenen Dateien
(`notification-text.js`, `link-policy.js`), die `electron` erst bei Bedarf
nachladen — dadurch laufen die Tests mit reinem Node.

---

## Mitmachen

Fehlermeldungen, Ideen und Pull Requests sind willkommen (gern auch auf Englisch).

## Lizenz

Der eigene Code steht unter der [MIT-Lizenz](LICENSE).
Mitgelieferte Bibliotheken behalten ihre eigenen Lizenzen:
[Font Awesome Free 6.4.0](https://fontawesome.com/license/free) (Icons CC BY 4.0, Schriften SIL OFL 1.1, Code MIT)
und [Cropper.js 1.5.13](https://github.com/fengyuanchen/cropperjs) (MIT).
Gmail und das Gmail-Logo sind Marken von Google LLC; sie fallen nicht unter die MIT-Lizenz.
