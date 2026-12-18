// Zugriff auf die Supabase-Funktionen (ohne Bibliothek, nur fetch).
const SB = (() => {
  'use strict';
  const url = (typeof MS_CONFIG !== 'undefined' && MS_CONFIG.supabaseUrl || '').replace(/\/+$/, '');
  const key = typeof MS_CONFIG !== 'undefined' && MS_CONFIG.supabaseKey || '';
  const enabled = !!(url && key);

  const MESSAGES = {
    name_ungueltig: 'Bitte gib deinen Vornamen ein.',
    passwort_ungueltig: 'Das Passwort braucht mindestens 4 Zeichen.',
    runde_unbekannt: 'Dieses Spiel gibt es nicht (mehr). Bitte den QR-Code der Spielleitung nochmal scannen.',
    name_vergeben: 'Diesen Namen gibt es schon. Bist du das? Dann stimmt das Passwort nicht. Sonst nimm einen anderen Buchstaben oder deinen Spitznamen.',
    anmeldung_geschlossen: 'Das Spiel läuft schon, neue Anmeldungen gehen nicht mehr. Sag der Spielleitung Bescheid.',
    runde_voll: 'Es sind schon 60 Gäste angemeldet, mehr geht nicht.',
    kein_zugriff: 'Kein Zugriff auf dieses Spiel. Bitte neu anmelden.',
    admin_passwort_ungueltig: 'Das Admin-Passwort braucht mindestens 6 Zeichen.',
    admin_falsch: 'Zu diesem Admin-Passwort gibt es kein Spiel.',
    zu_viele_runden: 'Gerade sind zu viele Spiele angelegt. Bitte später nochmal.',
    zu_wenige: 'Es braucht mindestens 3 Gäste.',
    spiel_laeuft: 'Das Spiel läuft schon.',
    spiel_laeuft_nicht: 'Das Spiel läuft gerade nicht.',
    gast_nicht_im_spiel: 'Diese Person ist schon raus.',
    nicht_angemeldet: 'Du bist nicht mehr angemeldet. Bitte nochmal einloggen.',
    nicht_im_spiel: 'Du bist nicht mehr im Spiel.',
    gesperrt: 'Zu viele falsche PINs. Warte eine Minute und versuch es dann nochmal.',
  };

  class BackendError extends Error {
    constructor(code, msg) { super(msg || MESSAGES[code] || code); this.code = code; }
  }

  async function rpc(fn, args) {
    const headers = { 'Content-Type': 'application/json', apikey: key };
    if (!key.startsWith('sb_')) headers.Authorization = 'Bearer ' + key; // alter anon-Key (JWT)
    let res;
    try {
      res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args || {}) });
    } catch (e) {
      throw new BackendError('netz', 'Keine Verbindung. Bist du im WLAN oder hast du Netz?');
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { /* kein JSON */ }
    if (!res.ok) {
      const code = data && data.message || ('http_' + res.status);
      throw new BackendError(code, MESSAGES[code] || `Da ging etwas schief (${code}). Bitte nochmal versuchen.`);
    }
    return data;
  }
  const first = rows => (Array.isArray(rows) ? rows[0] : rows) || null;

  return {
    enabled, BackendError,
    // Spielleitung
    rundeAnlegen: async (pw, titel) => first(await rpc('moerder_runde_anlegen', { p_passwort: pw, p_titel: titel })),
    adminLogin: async pw => first(await rpc('moerder_admin_login', { p_passwort: pw })),
    cockpit: (s) => rpc('moerder_cockpit', { p_runde: s.runde, p_token: s.token }),
    gastEntfernen: (s, gast) => rpc('moerder_gast_entfernen', { p_runde: s.runde, p_token: s.token, p_gast: gast }),
    spielStarten: (s) => rpc('moerder_spiel_starten', { p_runde: s.runde, p_token: s.token }),
    adminGegangen: (s, gast) => rpc('moerder_admin_gegangen', { p_runde: s.runde, p_token: s.token, p_gast: gast }),
    spielBeenden: (s) => rpc('moerder_spiel_beenden', { p_runde: s.runde, p_token: s.token }),
    zurAnmeldung: (s) => rpc('moerder_zur_anmeldung', { p_runde: s.runde, p_token: s.token }),
    rundeLoeschen: (s) => rpc('moerder_runde_loeschen', { p_runde: s.runde, p_token: s.token }),
    // Gäste
    raum: (runde) => rpc('moerder_raum', { p_runde: runde }),
    rundeInfo: async runde => first(await rpc('moerder_runde_info', { p_runde: runde })),
    anmelden: async (runde, name, pw) => first(await rpc('moerder_anmelden', { p_runde: runde, p_name: name, p_passwort: pw })),
    meinStatus: (g) => rpc('moerder_mein_status', { p_gast: g.id, p_token: g.token }),
    mord: (g, pin) => rpc('moerder_mord', { p_gast: g.id, p_token: g.token, p_pin: pin }),
    ichGehe: (g) => rpc('moerder_ich_gehe', { p_gast: g.id, p_token: g.token }),
    hinweisGelesen: (g) => rpc('moerder_hinweis_gelesen', { p_gast: g.id, p_token: g.token }),
  };
})();
