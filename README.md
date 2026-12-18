# 🎄 Mörderspiel

Ein Mörderspiel für die Weihnachtsparty, als kleine Web-App ohne Server, ohne Datenbank und ohne Build-Schritt. Läuft kostenlos auf GitHub Pages und auf jedem Handy.

## So funktioniert's

1. **Spielleitung** öffnet die Seite (`index.html`), trägt am Abend die Gäste ein und tippt auf **Auslosen**. Die App bildet eine zufällige Kette (jeder jagt genau einen anderen, alle zusammen bilden einen Kreis) und gibt jedem einen Gegenstand und einen Ort.
2. Jeder Gast bekommt **seinen eigenen Link**: QR-Code am Handy der Spielleitung scannen, Link per Messenger teilen oder alle QR-Codes ausdrucken und verteilen. Der Auftrag steckt verschleiert im Link, ein Blick auf den Link verrät nichts.
3. **Auftrag:** Bring dein Ziel dazu, deinen Gegenstand von dir anzunehmen, während ihr beide am Ort seid. Dann: „Frohe Weihnachten, du bist tot.“
4. **Wer ermordet wurde**, tippt auf „Ich wurde ermordet“ und gibt dem Mörder den angezeigten 8-stelligen Code (z. B. `K7QM-3XPA`).
5. **Der Mörder** tippt den Code bei sich ein und übernimmt damit den aktuellen Auftrag seines Opfers. Wer als Letzter übrig bleibt, hat gewonnen.

Gegenstände und Orte lassen sich vor dem Auslosen anpassen (am besten an eure Wohnung).

### Notfälle

- **Handy hat den Spielstand verloren** (anderer Browser, privater Modus): Unter „Für Notfälle“ auf der Spielleitungsseite den aktuellen Auftrag des Gastes einstellen. Der Gast tippt den angezeigten Wiederherstellungs-Code in seiner App ein.
- **Gesamte Auslosung ansehen:** ebenfalls unter „Für Notfälle“ (Spoiler!).
- Die Auslosung wird nur im Browser der Spielleitung gespeichert. Also am besten auf dem Gerät auslosen, das man den ganzen Abend dabeihat.

## GitHub Pages aktivieren

1. Im Repository auf **Settings → Pages** gehen.
2. Unter **Build and deployment** bei *Source* „**Deploy from a branch**“ wählen.
3. Bei *Branch* `main` und Ordner `/ (root)` auswählen, **Save** klicken.
4. Nach ein bis zwei Minuten ist das Spiel erreichbar unter
   **https://jasandi.github.io/moerderspiel/**

Hinweis: Bei einem kostenlosen GitHub-Konto funktioniert Pages nur für öffentliche Repositories (dieses ist öffentlich). Das ist unbedenklich: Die Aufträge stehen nicht im Repository, sie entstehen erst am Abend im Browser.

## Lokal ausprobieren

Einfach `index.html` im Browser öffnen, oder für einen Test mit mehreren Geräten im WLAN:

```sh
python3 -m http.server 8000
```

und dann `http://<IP-des-Rechners>:8000` aufrufen.

## Technik

- Reines HTML, CSS und JavaScript, keine Abhängigkeiten außer [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT, liegt in `vendor/`).
- Der Link-Inhalt steht hinter dem `#` und wird deshalb nie an einen Server geschickt. Er ist komprimiert und verschleiert, aber nicht wirklich verschlüsselt: Wer den Quelltext studiert, könnte schummeln. Für eine Party reicht das.
- Die Codes enthalten den aktuellen Auftrag des Opfers plus eine Prüfsumme, sodass nur der richtige Code zum richtigen Ziel passt.
- Bis zu 60 Gäste.

| Datei | Inhalt |
| --- | --- |
| `index.html`, `js/spielleiter.js` | Spielleitung: Gäste eintragen, auslosen, Links/QR-Codes verteilen |
| `spiel.html`, `js/gast.js` | Gastseite: Auftrag, Code eingeben, „Ich wurde ermordet“ |
| `js/common.js` | Link-Kodierung, Codes, Hilfsfunktionen |
| `js/rules.js` | Spielregeln |
| `css/style.css` | Weihnachtliches Design, Druckansicht für QR-Karten |
