# 🎄 Mörderspiel

Ein Mörderspiel für die **Friendsmas Party Marie & Jan**, als handyfreundliche Web-App. Läuft kostenlos auf GitHub Pages, der Spielstand liegt in Supabase.

## So läuft der Abend

1. **Spielleitung** öffnet die Startseite (das Cockpit), legt mit einem Admin-Passwort ein Spiel an und zeigt den QR-Code herum.
2. **Gäste** scannen den QR-Code und melden sich mit Vornamen, erstem Buchstaben des Nachnamens und einem frei wählbaren Passwort an. Die Spielleitung kann selbst mitspielen: „🎮 Ich spiele selbst mit“ im Cockpit, danach oben rechts „Zur Spieler-Ansicht“ und in der Spieler-Ansicht ganz unten „Einstellungen“ zurück ins Cockpit.
3. Im Cockpit sieht die Spielleitung live, wer angemeldet ist, und tippt auf **„Mörder zuteilen“** (ab 3 Gästen). Die App bildet einen zufälligen Kreis: Jeder jagt genau eine Person.
4. **Morden:** Gib deinem Ziel irgendetwas in die Hand (Getränk, Süßigkeit, Stift …). Sobald es angenommen ist: „Frohe Weihnachten, du bist tot.“
5. **Opfer** tippt „Ich wurde ermordet“ und zeigt seine 4-stellige PIN. **Mörder** tippt die PIN ein und übernimmt das Ziel des Opfers.
6. **Früher nach Hause?** Der Gast tippt „Ich gehe nach Hause“, oder die Spielleitung tippt im Cockpit bei ihm auf 🚪. Wer ihn gejagt hat, bekommt automatisch sein Ziel.
7. **Ende:** Wer als Letzter übrig bleibt, gewinnt. Die Spielleitung kann auch vorher beenden, dann zählen die Morde. Alle sehen ihre persönliche Statistik, Ranking, Fun-Facts und die komplette Mordkette.

Das Cockpit zeigt während des Spiels nur, wer noch lebt und wer raus ist, nie wer wen jagt oder wer führt. So kann die Spielleitung mitspielen.

### Raum-Ansicht fürs Tablet

Im Cockpit unter „📺 Raum-Ansicht fürs Tablet“ gibt es einen QR-Code und einen Link (`raum.html#<spiel>`). Mit der iPad-Kamera scannen, in Safari über „Teilen → Zum Home-Bildschirm“ als Vollbild-App ablegen. Die Seite ist nur Anzeige: vorher QR-Code und Namen der Angemeldeten, während des Spiels „Noch X von Y im Spiel“, Morde und Spieldauer, am Ende eine Show mit Gewinner, Ranking, Fun-Facts und Mordkette. Damit niemand auffliegt, kommen die Zahlen während des Spiels nur gesammelt im 10-Minuten-Takt und mindestens 5 Minuten verzögert, ohne Namen, Uhrzeiten oder Unterschied zwischen Mord und Heimgehen.

## Einrichten (einmalig)

### 1. Supabase

1. In [Supabase](https://supabase.com/dashboard) das Projekt öffnen (Region am besten EU, z. B. Frankfurt).
2. **SQL Editor** → Inhalt von [`supabase/schema.sql`](supabase/schema.sql) einfügen → **Run**. Das legt die Tabellen und Funktionen an (alles mit Präfix `moerder_`) und darf auch mehrfach laufen.
3. **Project Settings → API Keys**: die Projekt-URL und den **Publishable Key** (`sb_publishable_…`) kopieren.
4. Beides in [`js/config.js`](js/config.js) eintragen.

Der Publishable Key ist zum Veröffentlichen gedacht. Die Tabellen sind für den Browser komplett gesperrt (Row Level Security an, keine Rechte). Der Browser kann nur die Mörderspiel-Funktionen aufrufen, und die prüfen jeweils das Token der Spielleitung bzw. des Gastes.

### 2. GitHub Pages

1. Im Repository **Settings → Pages**.
2. Bei *Source* „**Deploy from a branch**“, Branch `main`, Ordner `/ (root)`, **Save**.
3. Nach ein, zwei Minuten läuft das Spiel unter **https://jasandi.github.io/moerderspiel/**

## Datenschutz

- Gespeichert werden nur: Vorname + Nachname-Initial, das Passwort als bcrypt-Hash und der Spielverlauf.
- Kurzer Hinweis auf der Anmeldeseite, alles Weitere auf [`datenschutz.html`](datenschutz.html).
- Keine Cookies, keine Tracker, keine externen Schriften oder Skripte. Die QR-Bibliothek liegt in `vendor/`.
- Nach der Party im Cockpit **„Alle Daten dieses Spiels löschen“**. Spiele, die älter als 14 Tage sind, werden außerdem bei der nächsten Nutzung automatisch gelöscht.

## Tests

Die Tests laufen gegen ein lokales Postgres (spielt Supabase nach) und mit Playwright im Handy-Format.

```sh
npm install
npx playwright install chromium
PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres npm test
```

- `tests/db.test.js`: Datenbank wie aus dem Browser aufgerufen. Zugriffsschutz, Anmeldung, Start, PIN-Sperre, gleichzeitige Morde, Heimgehen, Neu-Zuteilen, Löschen und zwei komplette Partys mit **40 Gästen**.
- `tests/e2e.test.js`: echte Browser, jeder Gast mit eigenem „Handy“. Spielleitung, Anmeldung, falsche PIN, vorzeitiges Ende und eine komplette Partie mit **40 Gästen** samt Heimgehern.
- `npm run screenshots` spielt einen Abend mit 8 Gästen durch und legt Screenshots in `screenshots/` ab.
- `npm run serve` startet die App mit Test-Datenbank zum Ausprobieren auf http://localhost:8000.

Die Tests laufen auch automatisch bei jedem Push (GitHub Actions).

## Design und Farben

Dunkles Waldgrün als Hintergrund, cremefarbene Karten mit rot-weißem Geschenkband, Rot und Gold als Akzente. Alle Farben stehen als Variablen oben in `css/style.css`:

| Variable | Farbe | Wofür |
| --- | --- | --- |
| `--bg`, `--bg2` | `#0c2217`, `#123222` | Hintergrundverlauf (Waldgrün) |
| `--card` | `#fbf7ef` | Karten |
| `--red`, `--red-dark` | `#b3001b`, `#870014` | Haupt-Buttons, Überschriften, Zähler-Kasten |
| `--green` | `#2e7d4f` | grüne Buttons, Links in Karten |
| `--gold` | `#e3b341` | Motto, große Zahlen, Fortschrittsbalken |

Helle Texte auf dem Hintergrund sind grünlich-hellgrau (z. B. `#d2e8d9`) und haben mindestens 6:1 Kontrast. Wer den Hintergrund ändert, passt auch `theme-color` im `<head>` der vier HTML-Seiten an (Farbe der Browserleiste).

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html`, `js/cockpit.js` | Cockpit der Spielleitung |
| `spiel.html`, `js/gast.js` | App für die Gäste (Anmeldung bis Endstand) |
| `raum.html`, `js/raum.js` | Raum-Ansicht fürs Tablet |
| `datenschutz.html` | Datenschutzhinweis |
| `js/backend.js` | Aufrufe der Supabase-Funktionen |
| `js/config.js` | Supabase-URL, Publishable Key, Motto |
| `js/common.js`, `js/rules.js`, `css/style.css` | Hilfsfunktionen, Spielregeln, weihnachtliches Design |
| `supabase/schema.sql` | Tabellen und Funktionen für Supabase |
| `tests/` | Tests und Testserver |
