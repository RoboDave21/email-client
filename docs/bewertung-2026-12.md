# Bewertung und Entscheidungen, Dezember 2026

**Stand:** 27.12.2026. Bewertet wurde Version 1.0.3 (Commit `f4701d8`), umgesetzt ist
alles in Version 1.1.0, sofern unten nichts anderes steht.
**Zweck:** Nachschlagewerk. Muss nicht vor jeder Änderung gelesen werden, sondern
nur, wenn jemand wissen will, warum etwas so ist oder was noch offen ist.

Kennzeichnung der Belege:

* **gemessen**: mit der App in einem getrennten Testprofil nachgestellt
* **Code**: eindeutig aus dem Quelltext ablesbar
* **Annahme**: plausibel, aber noch nicht mit einem echten Gmail-Konto geprüft

## Mit echtem Konto noch zu prüfen

Die Tests laufen ohne Anmeldung. Diese Punkte hängen an Gmails Seitenaufbau:

* Der Zähler stimmt mit „Posteingang“ in Gmail überein, auch bei geöffneter Mail.
* Ein Klick auf eine Benachrichtigung öffnet genau die gemeldete Mail.
* Gruppierung im Info-Center und Verschwinden nach dem Lesen.
* Anhänge herunterladen und Mail drucken.

## Gesamturteil

Die Grundlage ist gut: getrennte Sitzung je Konto, keine Fremdskripte, strenge
Content-Security-Policy, Links im Standardbrowser, saubere Tests für die Textlogik.
Ein Neubau lohnt sich nicht. Handlungsbedarf besteht vor allem bei der veralteten
Electron-Version und bei Fehlern, die erst mit einem zweiten Fenster (Kalender)
auftreten.

## Fensterposition

### Fenster öffnet dort, wo es zuletzt war

* **Problem:** Das Fenster startete immer mit 1200 × 800 auf dem Hauptbildschirm.
* **Lösung:** `window-state.js` speichert Bildschirm, Größe und „maximiert“ in
  `window-state.json` im Profilordner und stellt sie beim Start wieder her.
* **Warum merken statt „immer Bildschirm 1“:** Es braucht keine Einstellung und
  funktioniert auch nach einem Umbau des Schreibtischs.
* **Gespeichert wird laufend**, nicht erst beim Schließen: Beim Herunterfahren von
  Windows kommt das Schließen-Ereignis nicht verlässlich an.
* **Fehlt der Bildschirm**, öffnet das Fenster auf dem Hauptbildschirm. Der
  gemerkte Platz bleibt erhalten, bis das Fenster von Hand verschoben wird.
* **Gemessen:** maximiert auf dem linken Bildschirm, hart beendet, neu gestartet:
  wieder maximiert links. Fehlender Bildschirm: Hauptbildschirm, Merkwert erhalten.
* **Einmalig nötig:** nach dem Update das Fenster einmal richtig hinstellen.
* **Verworfen:** Electrons eigene Speicherung (`windowStatePersistence`, seit Version
  45 vorhanden, experimentell). Gemessen: Ein maximiertes Fenster öffnete nach dem
  Neustart wieder auf dem Hauptbildschirm.
* **Verworfen:** „Ausführen: Maximiert“ in der Autostart-Verknüpfung. Damit lässt
  sich kein Bildschirm festlegen.

## Gefundene Fehler

### 1. Electron ist veraltet (Sicherheit, dringend)

Installiert ist 43.3.0 vom 04.08.2026 mit Chromium 150. Aktuell ist 45.8.2 mit
Chromium 156. Im 43er-Zweig sind seither 36 Patches erschienen, und er wird laut
endoflife.date nur bis etwa 05.01.2027 gepflegt. Weil die App fremde E-Mails
darstellt, sind Chromium-Lücken hier besonders wichtig.

**Umgesetzt:** Electron 45.8.2, dazu neue Fassungen von `electron-updater` und
`electron-builder`. Vorher meldete `npm audit` 17 Einträge; die meisten
betrafen nur Bauwerkzeuge, Electron selbst und `electron-updater` aber die App.

### 2. Offenes Kalenderfenster bringt die App durcheinander (gemessen)

`main.js` hält `BrowserWindow.getAllWindows()[0]` für das Hauptfenster. Ist ein
Kalenderfenster offen, steht dieses an erster Stelle. Folgen:

* Klick auf eine Benachrichtigung holt den Kalender statt der Mail nach vorn.
* Ein Theme-Wechsel wirft den Fehler `Titlebar overlay is not enabled`. Das passiert
  auch, wenn Windows selbst zwischen Hell und Dunkel umschaltet.
* Ein zweiter Programmstart holt das falsche Fenster nach vorn.

**Umgesetzt:** Das Hauptfenster steht in einer eigenen Variable.

### 3. Einstellungen schließen lädt alle Konten neu (gemessen)

`renderAccounts()` verwirft alle Gmail-Ansichten und baut sie neu auf, auch wenn
nichts geändert wurde. Ein offener Entwurf wird dabei unterbrochen, und bis alles
geladen ist, kommen keine Benachrichtigungen. Dasselbe passiert beim Umbenennen,
beim Bildwechsel und beim Hinzufügen eines Kontos.

**Umgesetzt:** `renderSidebar()` zeichnet nur die Leiste, `syncWebviews()` legt Ansichten
gezielt an oder entfernt sie.

### 4. Entfernte Konten bleiben auf der Festplatte angemeldet (Code)

Beim Entfernen verschwindet nur der Eintrag in der Liste. Der Sitzungsordner samt
Cookies bleibt liegen.

**Umgesetzt:** Beim Entfernen werden die Daten sofort geleert, der Ordner beim nächsten
Start gelöscht (vorher hält Chromium die Dateien offen). Reste früherer Konten zeigt die
Einstellungsseite an und löscht sie erst nach Rückfrage.

### 5. Der Zähler ist unzuverlässig (gemessen mit Beispieltiteln)

Er liest die erste Zahl in Klammern aus dem Seitentitel:

| Seitentitel | Anzeige in 1.0.3 |
|---|---|
| `Posteingang (12) - …` | 12, richtig |
| `Rechnung (2) - …` (Mail geöffnet) | 2, falsch |
| `Angebot (2026) - …` (Mail geöffnet) | 99+, falsch |
| `Hallo - …` (Mail geöffnet) | Zähler verschwindet |
| `Posteingang (1.234) - …` | Zähler verschwindet (Schreibweise ist Annahme) |

**Umgesetzt:** Die Zahl kommt aus dem Eintrag „Posteingang“ in Gmails Navigation, der auch
bei geöffneter Mail sichtbar ist. Der Titel dient nur noch als Ersatz, und nur in der
Posteingangsliste. **Annahme:** Die Navigation ist über Gmails interne Klassennamen
(`.n0`, `.bsU`) gefunden; ändert Google sie, greift der Ersatz.

**Verworfen:** der Atom-Feed (`fullcount`), ursprünglich empfohlen. Es ist unklar, ob er
Reiter wie „Werbung“ mitzählt; dann widerspräche der Zähler dem, was Gmail anzeigt. Außerdem
kostet er laufend Netzabrufe.

## Benachrichtigungen

Der Weg über die nativen Windows-Meldungen ist weiterhin richtig. Umgesetzt:

* **Klick geht verloren (gemessen):** Die `Notification` liegt nur in einer lokalen
  Variable. In der Messung waren 3 von 3 Objekten nach der Speicherbereinigung weg.
  Ein späterer Klick im Info-Center bewirkt dann nichts. Jetzt
  bleiben die letzten 100 Meldungen anklickbar. Stammt eine Meldung aus einem früheren
  Programmlauf, öffnet der Klick über `Notification.handleActivation()` nur die App.
* **Falsche Mail (Code):** Der Klick öffnet die oberste ungelesene Mail, nicht die
  gemeldete. Jetzt geht der Klick an Gmails eigenen `onclick`-Handler, der die
  Konversation kennt. **Annahme**.
* **Gruppieren:** `groupId` und `groupTitle` ordnen Meldungen im Info-Center nach
  Konto. Vorher war nicht erkennbar, welches Konto gemeint ist.
* **Aufräumen:** Ist ein Konto gelesen, verschwinden seine Meldungen. Über `close()` je
  Meldung, denn `Notification.removeGroup()` gibt es nur auf dem Mac.
* **Schließen beendet alles (Code):** Nach dem Schließen kommen keine Meldungen
  mehr. Dafür gibt es die Einstellung „Beim Schließen weiterlaufen“. Sie ist
  **standardmäßig aus**, damit das X nicht ungefragt etwas anderes tut als bisher.
* **Nicht empfohlen:** Antworten direkt in der Meldung. Das bräuchte die Gmail API
  mit OAuth und Googles Prüfverfahren.

## Zähler in der Taskleiste

**Entschieden und umgesetzt.** Windows zeigt dafür ein kleines Symbol, daher Zahlen bis 9,
darüber `9+`; die genaue Summe steht im Tooltip. `app.setBadgeCount` ist unter Windows
keine Alternative.

**Nachtrag 30.12.2026, Schärfe:** Bis 1.1.1 war die Zahl auf Bildschirmen mit mehr als
100 % Skalierung unscharf. Electrons `setOverlayIcon` rechnet jedes Bild fest auf 16 × 16
Pixel herunter (`taskbar_host.cc`, `kOverlayIconSize`), Windows zeigt es bei 150 % aber
mit 24 Pixeln. `taskbar-overlay.js` ruft deshalb `ITaskbarList3::SetOverlayIcon` direkt
auf und übergibt das Bild in genau der angezeigten Größe. Verglichen wurden 24, 32 und 48
Pixel, am schärfsten ist die exakte Größe.

- **Neue Abhängigkeit:** `koffi` ruft Windows-Funktionen ohne eigenen Compiler auf. Die
  Version ist fest eingetragen, weil das Paket Maschinencode mitbringt.
- **Rückfall:** Lädt `koffi` nicht oder lehnt Windows ab, gilt wieder Electrons Weg.
- **Wegfallen kann es,** sobald Electron die Größe nicht mehr fest vorgibt.

## Kalender im eigenen Fenster

**Entschieden: eigenes Fenster behalten, aber richtig machen.** Es nutzt die richtige
Anmeldung, und man sieht Kalender und Mail nebeneinander. Im Standardbrowser wäre oft
das falsche Google-Konto aktiv.

Schlecht gelöst war die Ausführung (gemessen): Jeder Klick öffnete ein weiteres
Fenster mit 800 × 600, deckungsgleich über dem vorigen.

**Umgesetzt:** ein Kalenderfenster je Konto, das wiederverwendet wird, sich seinen
Platz merkt und den Kontonamen im Titel trägt.

**Google Meet** öffnet dagegen im Standardbrowser: Die App verweigert Kamera und
Mikrofon grundsätzlich.

## Updates

### Update-Knopf

Automatische Updates gab es bereits, sie waren nur unsichtbar. Installiert wurde erst
beim Beenden der App. In der Praxis lag 1.0.3 deshalb neun Tage fertig bereit
(geladen am 11.09., installiert am 20.09.2026).

**Entschieden und umgesetzt:** weiterhin ohne Dialoge, aber sichtbar. In der Seitenleiste
erscheint ein grüner Knopf, sobald ein Update fertig geladen ist. Unter „Updates & Info“
stehen Version, Stand der Prüfung und „Nach Updates suchen“.

### Electron aktuell halten

Electron bringt alle acht Wochen eine Hauptversion heraus und pflegt die letzten
drei. „Zwei- bis viermal im Jahr“, wie bisher geplant, war zu selten.

**Entschieden und eingerichtet** (`.github/`), wirksam nach dem ersten Push:

1. Dependabot meldet neue Electron-Versionen als Pull Request.
2. GitHub Actions führt dort die Tests aus und startet die App einmal zur Probe.
3. Einmal im Monat zusammenführen und eine Version veröffentlichen, bei kritischen
   Lücken sofort.
4. Ein Versions-Tag baut und veröffentlicht automatisch.

Bewusst **nicht** vollautomatisch: Ein fehlerhaftes Update landet sonst ungeprüft auf
allen Rechnern.

**Umzug des Release-Repos:** Das getrennte Repo war nötig, solange der Quellcode privat war.
Inzwischen ist er öffentlich. Ab 1.1.0 sucht die App im Code-Repo: So kann GitHub mit
seinem eingebauten Schlüssel veröffentlichen, und es braucht keinen zusätzlichen Zugang.
Das alte Repo wird nicht mehr gebraucht. Fassungen bis 1.0.3 suchen nur dort und müssen
einmal von Hand aktualisiert werden.

### Signierung

**Empfehlung: vorerst nicht.** Microsofts günstiger Dienst Artifact Signing steht
Einzelpersonen nur in den USA und Kanada offen, in der EU nur Organisationen. Da die
Updates nicht signiert sind, hängt ihre Echtheit am GitHub-Konto: Dort unbedingt
Zwei-Faktor-Anmeldung verwenden.

## Namensauflösung über Windows

**Anlass:** Bei DNS-Störungen des Routers baute die App sehr viele TCP-Verbindungen zu
Port 53 auf. Windows meldete wiederholt, dass keine freien Ports mehr da sind (Ereignisse
4231 und 4266).

**Ursache der Verbindungen:** Chromium fragt den Router mit einem eigenen Resolver ab,
statt Windows zu nutzen. Die Electron-Doku nennt ihn unter Windows „aus“, im Quellcode von
Electron 45.8.2 (Chromium 156) ist er an. Wiederholen sich UDP-Ports oder gehen sie aus,
wechselt er für den Rest der DNS-Sitzung auf TCP, mit einer Verbindung je Versuch
(`net/dns/dns_udp_tracker.cc`).

**Gemessen** mit Chromiums Netzwerkprotokoll, je dreimal die Gmail-Startseite:

| Variante | Ereignisse mit Port 53 | nach Neustart des Netzwerkdienstes |
|---|---|---|
| Standard | 144 | 144 |
| `app.configureHostResolver({ enableBuiltInResolver: false })` | 0 | 144 |
| Startschalter `disable-features=AsyncDns` | 0 | 0 |

**Entschieden und umgesetzt:** der Startschalter in `main.js`. Der Probelauf prüft ihn bei
jedem Electron-Update mit.

**Nicht bewiesen:** dass die App die Portmeldungen von Windows verursacht. Ein echter
DNS-Ausfall wurde nicht nachgestellt. Bleiben die Meldungen aus, war sie es vermutlich;
kommen sie weiter, liegt es an einem anderen Programm.

## Weitere Sicherheit

* **Cookies (gemessen):** Sie lagen unverschlüsselt auf der Festplatte. Seit 1.1.0 ist
  `EnableCookieEncryption` an und `RunAsNode` aus. Gemessen: Bestehende Anmeldungen
  bleiben erhalten, neue Cookies werden verschlüsselt, alte erst beim nächsten
  Erneuern durch Google. **Einbahnstraße:** Wer auf 1.0.3 zurückgeht, muss sich
  voraussichtlich neu anmelden.
* **Google-Seiten mit fremdem Inhalt (gemessen):** `sites.google.com` und
  `script.google.com` öffneten in der App ohne Adresszeile. Dort kann jeder Seiten
  anlegen, auch Phishing. Jetzt gilt eine feste Liste, alles andere geht in den Browser.
* **Hauptfenster mit vollem Node-Zugriff (Code):** Durch CSP und Maskierung heute
  abgesichert. **Offen.** Sauberer wäre `contextIsolation` mit eigenem Preload. Mittlerer Aufwand,
  nicht eilig.

## Bedienung und Aussehen

**Entschieden:** Das Design bleibt. Umgesetzt:

* **Einstellungsseite** statt Dialog: volle Seite mit Bereichen für Allgemein, Konten,
  Benachrichtigungen, Tastenkürzel sowie Updates & Info. Rückfragen erscheinen im Stil
  der App statt als Windows-Meldung.
* **Rechtsklick-Menü** mit Kopieren, Einfügen, Links und Rechtschreibvorschlägen.
* **Tastenkürzel:** Strg+1 bis 9 und Strg+Tab wechseln das Konto. Strg+W schließt nicht
  mehr die ganze App, Strg+R lädt nur das aktuelle Gmail neu. Beides kam vorher aus
  Electrons unsichtbarem Standardmenü (gemessen).
* **Kein Netz beim Windows-Start:** Die App zeigt einen Hinweis und versucht es von
  selbst weiter.
* **Mit Windows starten** als Schalter. Er erkennt auch eine von Hand angelegte
  Verknüpfung im Autostart-Ordner; beim Ausschalten wandert sie in den Papierkorb.

**Offen:** Speicherbedarf, gemessen rund 2,5 GB bei fünf Konten. Das ist der Preis dafür,
dass jedes Konto live läuft und meldet. Selten genutzte Konten könnten auf Wunsch
schlafen, dann aber ohne Meldungen.

## Geprüft und in Ordnung

* Hauptfenster schließen beendet die App auch bei offenem Kalender (gemessen).
* Gmail-Seiten haben keinen Node-Zugriff und laufen in der Sandbox (gemessen).
* Die Update-Kette funktioniert, 1.0.3 kam auf diesem Weg an.
* Konten, Namen und Theme überstehen den Wechsel von 1.0.3 auf 1.1.0 (gemessen mit den
  echten Programmen in einem Testprofil).

## Quellen

* [Electron: Versionsplan](https://electronjs.org/docs/latest/tutorial/electron-timelines)
* [endoflife.date: Electron](https://endoflife.date/electron)
* [Electron: Notification](https://electronjs.org/docs/latest/api/notification)
* [Electron: Fuses](https://electronjs.org/docs/latest/tutorial/fuses)
* [Microsoft: Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)
