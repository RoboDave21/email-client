# Gelöst: Taskleiste zeigt das Electron-Logo

**Stand:** 10.08.2026, Version 1.0.0. Gelöst.
**Lösung:** Die `AppUserModelID` wurde auf `de.davidgrbic.gmailworkspace` in der `package.json` und `main.js` geändert, da die alte ID wahrscheinlich durch die Entwicklung (über `npm start`) eine falsche Zuordnung im Windows-Cache verursacht hatte. Außerdem wurde das neue Icon (`mail-logo_V5.png`) im Rahmen dieses Fixes hinterlegt und konvertiert.

## Symptom

Das App-Icon (blauer Briefumschlag) erscheint korrekt

* im Explorer bei der `.exe`,
* in der Windows-Suche,
* bei den Verknüpfungen im Startmenü und auf dem Desktop,

**nur nicht auf dem Taskleisten-Knopf** — dort zeigt Windows das
Standard-Electron-Atom. Der Fehler bleibt nach einem Neustart bestehen und trat
auch auf einem zweiten PC auf.

## Was bereits gemessen und ausgeschlossen wurde

Alles Folgende wurde am laufenden System überprüft, nicht vermutet:

| Prüfung | Ergebnis |
|---|---|
| Icon in der installierten `.exe` (`ExtractAssociatedIcon`) | Umschlag ✔ korrekt |
| `dist/.icon-ico/icon.ico` bzw. `build/icon.ico` | 7 Größen: 16, 24, 32, 48, 64, 128, 256 ✔ |
| Startmenü-Verknüpfung: Ziel und `IconLocation` | `…\Gmail Workspace.exe,0` ✔ |
| Startmenü-Verknüpfung: `System.AppUserModel.ID` | `com.gmail.workspace` ✔ |
| Desktop-Verknüpfung: `System.AppUserModel.ID` | `com.gmail.workspace` ✔ |
| AUMID, die die App setzt (`app.setAppUserModelId`) | `com.gmail.workspace` — identisch ✔ |
| Angeheftete Taskleisten-Verknüpfung mit altem Icon | existiert nicht ✔ |
| **Fenster-Icon des laufenden Prozesses** (`WM_GETICON`, SMALL / BIG / SMALL2) | Umschlag ✔ korrekt |
| 16-px-Kachel aus `ICON_SMALL2` gerendert | Umschlag ✔ korrekt |
| Laden des Laufzeit-Icons im gepackten Programm | `[icon] App-Icon geladen (256x256): …\resources\icon.ico` ✔ |

Damit ist die naheliegende Erklärung **widerlegt**: das Fenster meldet Windows
das richtige Symbol, und zwar genau über die Schnittstelle, aus der die
Taskleiste ihren Knopf-Icon normalerweise bezieht.

### Bereits behoben (war eine echte, aber andere Ursache)

Das Laufzeit-Icon lag zunächst als Pfad `__dirname/assets/icon.png` vor. Im
gepackten Programm zeigt der ins asar-Archiv, aus dem native Windows-APIs nicht
lesen können. Das Laden schlug still fehl, und Electron nahm sein eigenes Logo.
Behoben über `extraResources` + `process.resourcesPath`. Danach war das
Fenster-Icon nachweislich korrekt — **das Taskleisten-Problem blieb aber.**

## Nicht gelungen

Die Taskleiste konnte nicht abfotografiert werden: sie steht auf automatisches
Ausblenden, `CopyFromScreen` auf den Bereich von `Shell_TrayWnd` (0,1392,
2560×48) erwischt das darunterliegende Fenster. Ein Versuch mit `PrintWindow`
und `PW_RENDERFULLCONTENT` auf das Taskleisten-Fenster steht noch aus.

## Hypothesen, nach Wahrscheinlichkeit

### 1. AppUserModelID-Auflösung (wahrscheinlichste)

Sobald ein Prozess über `app.setAppUserModelId()` eine eigene AUMID setzt,
gruppiert Windows den Taskleisten-Knopf darunter und löst Anzeigename und Symbol
über die **zur AUMID passende Verknüpfung** auf — nicht mehr allein über das
Fensterhandle. Passt die Auflösung nicht, kann ein Ersatzsymbol erscheinen,
obwohl `WM_GETICON` korrekt antwortet. Das erklärt das Symptom als einziges
vollständig.

Verdacht auf eine "vergiftete" Zuordnung: Während der Entwicklung lief die App
sehr oft über `npm start`, also als `electron.exe` — **mit derselben AUMID**
`com.gmail.workspace`. Windows kann sich diese Verbindung AUMID → Electron-Binary
samt Symbol gemerkt haben.

**Test:** `app.setAppUserModelId("com.gmail.workspace")` in `main.js`
auskommentieren, neu bauen, installieren, aus dem **Startmenü** starten. Wird die
AUMID dann von der Verknüpfung geerbt, sollte das Symbol stimmen.
Achtung: Die AUMID wird für Benachrichtigungen gebraucht — nach dem Test prüfen,
ob im Toast noch „Gmail Workspace" mit Logo steht und nicht „Electron".

Variante: eine **andere** AUMID vergeben (z. B. `de.davidgrbic.gmailworkspace`)
in `appId` *und* im `setAppUserModelId`-Aufruf. Eine unbelastete Kennung umgeht
eine eventuell verdorbene Zuordnung. Das ist der risikoärmste Versuch.

### 2. Symbol-Zwischenspeicher von Windows

Erklärt den zweiten PC nur, wenn dort der **alte** Installer lief. Die
Dateinamen sind über alle Fassungen identisch, deshalb hilft der Dateiname nicht
zur Unterscheidung. Sicherste Quelle ist ab jetzt das Release auf GitHub:
https://github.com/RoboDave21/email-client-releases/releases — dort liegt nur
noch der korrigierte Stand. Die fehlerhafte Fassung war 100.689.686 Byte groß.

Zurücksetzen: `ie4uinit.exe -show`, ansonsten
`%LOCALAPPDATA%\Microsoft\Windows\Explorer\iconcache_*.db` bei beendetem
Explorer löschen und neu anmelden.

### 3. Fehlende Icon-Größe für die Skalierung des Bildschirms

Der Bildschirm läuft mit 2560 × 1440; bei 150 % Skalierung greift Windows für
die Taskleiste zu einer 24-px-Kachel. Die ist in der `.ico` vorhanden — dennoch
wäre zu prüfen, ob Electron beim Setzen des Fenster-Icons wirklich die passende
Größe weiterreicht oder nur die 256er.

**Test:** `nativeImage.createFromPath(...).getSize()` meldet 256 × 256. Statt
dessen gezielt kleine Darstellungen mitgeben, etwa über
`nativeImage.createFromPath` auf eine 32-px-Datei, und `win.setIcon()` nach dem
Erstellen zusätzlich aufrufen.

### 4. `titleBarStyle: 'hidden'` mit `titleBarOverlay`

Das Fenster hat keine echte Titelleiste. Ein Zusammenhang mit der Symbolwahl der
Taskleiste ist nicht bekannt, aber auch nicht ausgeschlossen.

**Test:** einmal probeweise ein Standardfenster ohne `titleBarStyle` bauen.

## Empfohlene Reihenfolge

1. Sicherstellen, dass auf **beiden** PCs der Installer aus dem GitHub-Release
   v1.0.0 verwendet wurde: https://github.com/RoboDave21/email-client-releases/releases
   Ältere lokale Kopien tragen denselben Dateinamen und enthalten noch den
   asar-Fehler.
2. Neue, unbelastete AUMID vergeben (Hypothese 1, Variante) — geringster
   Aufwand, größte Erfolgsaussicht.
3. Falls unverändert: `setAppUserModelId` ganz weglassen und aus dem Startmenü
   starten; anschließend Benachrichtigungen gegenprüfen.
4. Falls unverändert: `win.setIcon()` mit ausdrücklich kleinen Kacheln.
5. Zum Nachweis die Taskleiste per `PrintWindow` mit `PW_RENDERFULLCONTENT`
   abbilden, statt sich auf `WM_GETICON` zu verlassen.

## Nützliche Befehle für die Fehlersuche

```powershell
# Icon aus der .exe holen
[System.Drawing.Icon]::ExtractAssociatedIcon("$env:LOCALAPPDATA\Programs\gmail-workspace\Gmail Workspace.exe")

# Was meldet das laufende Fenster? (WM_GETICON = 0x7F; 0=SMALL, 1=BIG, 2=SMALL2)
SendMessage($hwnd, 0x7F, 2, 0)

# AUMID einer Verknüpfung lesen
$sh = New-Object -ComObject Shell.Application
$sh.Namespace("$env:APPDATA\Microsoft\Windows\Start Menu\Programs").ParseName("Gmail Workspace.lnk").ExtendedProperty("System.AppUserModel.ID")

# Größen in einer .ico auflisten
node -e "const b=require('fs').readFileSync('build/icon.ico');const n=b.readUInt16LE(4);for(let i=0;i<n;i++){const o=6+i*16;console.log((b[o]||256)+'x'+(b[o+1]||256))}"
```
