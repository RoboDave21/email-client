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

Warum etwas so gelöst ist, steht in [docs/bewertung-2026-12.md](docs/bewertung-2026-12.md)
(nur bei Bedarf lesen).

---

## Aufbau

```
main.js              Main-Prozess: Fenster, Tastenkürzel, Verbindung der Teile
  ├── notifications.js       Windows-Benachrichtigungen
  ├── notification-text.js   Aufbereitung der Vorschautexte
  ├── unread.js              Zahl der ungelesenen Mails
  ├── link-policy.js         Wohin ein Link gehört
  ├── child-windows.js       Kalenderfenster, eines je Konto
  ├── window-state.js        Merkt sich Bildschirm und Größe der Fenster
  ├── context-menu.js        Rechtsklick-Menü
  ├── settings-store.js      Einstellungen (settings.json)
  ├── accounts-data.js       Löscht Daten entfernter Konten
  ├── login-item.js          Mit Windows starten
  └── auto-update.js         Aktualisierung
preload.js           Läuft in jedem Gmail-Webview: Benachrichtigungen, Zähler ablesen
taskbar-overlay.js   Zahlensymbol in der Taskleiste, direkt über Windows (koffi)
renderer.js          Seitenleiste, Konten, Einstellungen, Theme-Schalter
index.html           Fenstergerüst, Content-Security-Policy
styles.css           Design-Tokens und gesamte Gestaltung
vendor/              Lokale Kopien von Font Awesome und Cropper.js, von Hand aktualisiert
assets/icon.png      Laufzeit-Icon (256 px)
assets/icon.ico      Laufzeit-Icon für Windows (16–256 px)
build/               Build-Ressourcen, nicht Teil des Programms
  ├── icon.ico              Icon für die .exe
  ├── icon.png              Quelle für die Icon-Erzeugung (1024 px, quadratisch)
  ├── icon-V2-source.png    Originallogo wie geliefert (1075 × 1060)
  └── mail-logo-source.png  Erstes Logo, abgelöst durch V2
test/                `npm test` (Logik), `npm run smoke` (echte App), `npm run test:packaged` (nach dem Build)
.github/             Automatische Prüfung, Releases, Update-Meldungen
```

Konten liegen in `localStorage` unter `gmail-accounts`
(`{id, name, email?, color, image?}`), die Theme-Wahl unter `gmail-theme`, alle
übrigen Einstellungen in `settings.json`.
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
* **Klick-Aktion:** holt die App nach vorn, wechselt zum Konto und reicht den Klick
  an Gmails eigenen Handler weiter, der die gemeinte Mail kennt. Reagiert Gmail
  nicht, wird die Zeile mit demselben Betreff und Absender geöffnet.
* Meldungen sind nach Konto gruppiert und verschwinden aus dem Info-Center, sobald
  das Konto keine ungelesenen Mails mehr hat.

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
| Berechtigungen: nur Benachrichtigungen, Vollbild und Kopieren per Knopf | `main.js` |
| Cookies auf der Festplatte verschlüsselt, `RunAsNode` aus | `electronFuses` in `package.json` |
| Daten entfernter Konten werden gelöscht | `accounts-data.js` |
| Einzelinstanz-Sperre | `main.js` |

**Warum das mit den Skripten wichtig ist:** Das Hauptfenster läuft mit
`nodeIntegration: true` und `contextIsolation: false`. Nachgeladener Fremdcode
hätte dort vollen Zugriff auf das Dateisystem. Vorher kamen zwei Bibliotheken
von cdnjs.

**Linkverhalten:** Eine feste Liste von Google-Adressen (Anmeldung, Mail, Kalender,
Drive, Docs und weitere, siehe `link-policy.js`) bleibt in der App. Alles andere geht
in den Standardbrowser, auch `sites.google.com` und `script.google.com`, weil dort
jeder Seiten anlegen kann. Gmails Weiterleiter `google.com/url?q=…` wird ausgepackt,
damit im Browser die echte Zieladresse steht. Andere Schemata (`javascript:`,
`file:`, `data:`) werden verworfen.

**Bewusst so gelassen:** `contextIsolation=no` in den Gmail-Webviews. Ohne das
könnte `preload.js` `window.Notification` nicht ersetzen, und daran hängt die
gesamte Benachrichtigungsfunktion. Node ist in den Webviews aus, Gmail-Seitencode
kommt also nicht an `require`. Das Schlimmste wäre eine Benachrichtigung mit
erfundenem Text.

**Nicht behoben:** Die `.exe` ist nicht signiert, deshalb meldet sich Windows
SmartScreen beim ersten Start einmal. Gründe in der Bewertung.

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
npm test                     # Tests der Logik, ohne Electron
npm run smoke                # startet die echte App mit leerem Profil und bedient sie
npm run build                # Installer nach dist/, ohne Veröffentlichung
```

Der Installer (NSIS) braucht **keine Admin-Rechte** und installiert nach
`%LOCALAPPDATA%\Programs\gmail-workspace`.

### Neue Version veröffentlichen

```bash
npm version minor            # erhöht die Version und setzt den Tag
git push --follow-tags
```

GitHub Actions (`release.yml`) testet, baut und veröffentlicht. Installierte Kopien
holen sich die Version von selbst: Sie prüfen 20 Sekunden nach dem Start und danach alle
sechs Stunden, laden im Hintergrund und zeigen dann den Update-Knopf. Ohne Klick wird
beim nächsten Beenden installiert.

Je Release müssen drei Dateien vorliegen: `.exe`, `latest.yml` und `.blockmap`. Ohne
`latest.yml` findet die App keine Aktualisierung.

Fassungen bis 1.0.3 aktualisieren sich nicht mehr von selbst. Dort den neuesten Installer
einmal von Hand ausführen, die Konten bleiben erhalten.

### Electron aktuell halten

Gmail aktualisiert sich serverseitig, der eingebaute Chromium nicht. Electron pflegt nur
die letzten drei Hauptversionen, alle acht Wochen kommt eine neue.

1. Dependabot meldet neue Fassungen wöchentlich als Pull Request.
2. `pruefung.yml` führt dort die Tests und den Probelauf aus.
3. Einmal im Monat zusammenführen und veröffentlichen, bei kritischen Lücken sofort.

---

## Offene Punkte

- [ ] **Code-Signing**, damit die SmartScreen-Warnung verschwindet (vorerst zurückgestellt).
- [ ] **Downloads/Anhänge:** Ordner merken statt jedes Mal nachfragen.
- [ ] **Hauptfenster ohne Node-Zugriff** (`contextIsolation` mit eigenem Preload).
- [ ] **Selten genutzte Konten schlafen legen**, um Speicher zu sparen.
- [ ] **Gmail API mit OAuth**, falls echte Vorschautexte pro Nachricht gewünscht sind.

---

## Entwicklung

1. `npm install`
2. `npm start`
3. `npm test` und `npm run smoke` vor jedem Build.

Die getestete Logik liegt bewusst in eigenen Dateien, die `electron` erst bei Bedarf
nachladen. Dadurch laufen die Tests mit reinem Node.

---

## Mitmachen

Fehlermeldungen, Ideen und Pull Requests sind willkommen (gern auch auf Englisch).

## Lizenz

Der eigene Code steht unter der [MIT-Lizenz](LICENSE).
Mitgelieferte Bibliotheken behalten ihre eigenen Lizenzen:
[Font Awesome Free 6.4.0](https://fontawesome.com/license/free) (Icons CC BY 4.0, Schriften SIL OFL 1.1, Code MIT)
und [Cropper.js 1.5.13](https://github.com/fengyuanchen/cropperjs) (MIT).
Gmail und das Gmail-Logo sind Marken von Google LLC; sie fallen nicht unter die MIT-Lizenz.
