# Gmail Workspace Client

Ein hochmoderner, nativer Multi-Account Gmail-Client, der mit Electron gebaut wurde. Die Applikation isoliert verschiedene Gmail-Konten durch dedizierte Sessions und verfügt über ein elegantes, an Apple/Google-Material angelehntes "Glassmorphism"-Design.

## Features (Aktueller Stand)

*   **Multi-Account Support:** Gleichzeitige, vollständig isolierte Anmeldung bei mehreren Gmail-Konten (via Electron `partition`).
*   **Modernes UI/UX Design:**
    *   Nahtloser "Milchglas"-Effekt (Glassmorphism) für die gesamte App-Umrandung (Seitenleiste & Titelleiste).
    *   Runde, softe Ecken für das Mail-Interface und ein dezenter 3D-Schatten, der die Leisten vom Hauptinhalt abhebt.
    *   Responsive Sidebar mit Account-Switching in Echtzeit (inkl. Blue-Indicator).
*   **Account-Verwaltung:**
    *   Hinzufügen, Umbenennen und Löschen von Accounts über ein dediziertes Einstellungsmenü.
    *   Unterstützung für das Hochladen, Zoomen und exakte Zuschneiden von eigenen Profilbildern (via `Cropper.js`).
*   **G-Fetch (Google Avatar Fetch):**
    *   Automatisiertes Extrahieren des hochauflösenden (192px) Google-Profilbildes direkt aus dem eingeloggten Account.
*   **Erweiterte Windows-Benachrichtigungen:**
    *   Fängt interne Gmail-Benachrichtigungen per Injected Script (`preload.js`) ab.
    *   Zieht selbstständig den **Betreff** und den **Nachrichtentext** aus dem HTML der Gmail-Webseite (Da Google dies teilweise nicht weitergibt).
    *   Leitet die Benachrichtigung an das native Windows-11-Info-Center weiter.
    *   **Klick-Aktion:** Ein Klick auf die Windows-Benachrichtigung fokussiert die App, wechselt sofort zum passenden Account-Tab und klickt die E-Mail an, sodass sie sofort geöffnet wird!

## Nächste Schritte / Offene Todos

Um die App komplett "Production-Ready" zu machen, stehen in Zukunft noch folgende Punkte an:

- [ ] **Packaging / Build:** Die App mit `electron-builder` (oder `electron-forge`) in eine fertige, installierbare `.exe`-Datei (Setup) kompilieren.
- [ ] **System-Tray (Infobereich):** Die App beim Klicken auf "Schließen" nicht beenden, sondern in den Windows-System-Tray minimieren, damit sie im Hintergrund weiter Benachrichtigungen empfängt.
- [ ] **Downloads/Anhänge:** Das Herunterladen von E-Mail-Anhängen direkt in der App richtig handhaben (Download-Dialog des Betriebssystems aufrufen).
- [ ] **Kontextmenü:** Rechtsklick-Menü hinzufügen (Kopieren, Einfügen, Ausschneiden, etc.), da dieses im `<webview>` standardmäßig fehlt.
- [ ] **Tastenkombinationen:** Globale Hotkeys hinzufügen (z. B. `Strg+N` für eine neue E-Mail).
- [ ] **Theme-Toggle:** Einen manuellen Button in den Einstellungen hinzufügen, um zwischen Light Mode und Dark Mode zu wechseln (anstatt nur dem System zu folgen).

## Setup für die Weiterentwicklung

1. Repository klonen
2. `npm install` im Verzeichnis ausführen
3. `npm start` ausführen, um die App im Development-Modus zu starten.
