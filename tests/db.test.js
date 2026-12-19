// Datenbank (supabase/schema.sql) gegen ein lokales Postgres, aufgerufen wie
// aus dem Browser: als Rolle „anon“. Enthält komplette Partys mit 40 Gästen.
const test = require('node:test');
const assert = require('node:assert/strict');
const { resetDb, rpcAsAnon, sqlAsAnon } = require('./support/db');

let pool;
const rpc = (fn, args) => rpcAsAnon(pool, fn, args);
const fails = async (promise, code) => {
  await assert.rejects(promise, e => { assert.match(e.message, new RegExp(code)); return true; });
};

test.before(async () => { pool = await resetDb(); });
test.after(async () => { await pool.end(); });

// Hilfen: Spiel anlegen, Gäste anmelden, Stand eines Gastes
async function newGame(pw, titel = 'Friendsmas Party Marie & Jan') {
  const [a] = await rpc('moerder_runde_anlegen', { p_passwort: pw, p_titel: titel });
  return { R: a.runde, T: a.token };
}
async function addGuests(R, n, prefix = 'Gast') {
  const out = [];
  for (let i = 0; i < n; i++) {
    const name = `${prefix}${i} ${String.fromCharCode(65 + (i % 26))}`;
    const [g] = await rpc('moerder_anmelden', { p_runde: R, p_name: name, p_passwort: 'pw-' + i });
    out.push({ id: g.id, token: g.token, name, pw: 'pw-' + i });
  }
  return out;
}
const status = g => rpc('moerder_mein_status', { p_gast: g.id, p_token: g.token });
const cockpit = ({ R, T }) => rpc('moerder_cockpit', { p_runde: R, p_token: T });
const byName = (guests, name) => guests.find(g => g.name === name);

test('Browser kommt nicht direkt an Tabellen und interne Funktionen', async () => {
  for (const t of ['moerder_runden', 'moerder_gaeste', 'moerder_admin_sitzungen', 'moerder_ereignisse']) {
    await fails(sqlAsAnon(pool, `select * from public.${t}`), 'permission denied');
    await fails(sqlAsAnon(pool, `delete from public.${t}`), 'permission denied');
  }
  for (const f of [`moerder_sha('x')`, `moerder_ist_admin(gen_random_uuid(), 'x')`, `moerder_ausscheiden(gen_random_uuid(), 'mord', null)`]) {
    await fails(sqlAsAnon(pool, `select public.${f}`), 'permission denied');
  }
});

test('Spielleitung: Passwort-Regeln, Login auf zweitem Gerät, fremde Tokens abgelehnt', async () => {
  await fails(rpc('moerder_runde_anlegen', { p_passwort: 'kurz', p_titel: '' }), 'admin_passwort_ungueltig');
  const g = await newGame('tannenbaum24');
  await fails(rpc('moerder_admin_login', { p_passwort: 'falsch' }), 'admin_falsch');
  const [b] = await rpc('moerder_admin_login', { p_passwort: 'tannenbaum24' });
  assert.equal(b.runde, g.R);
  assert.equal(b.titel, 'Friendsmas Party Marie & Jan');
  assert.equal((await cockpit(g)).phase, 'anmeldung');
  assert.equal((await cockpit({ R: g.R, T: b.token })).phase, 'anmeldung', 'beide Geräte bleiben gültig');
  await fails(cockpit({ R: g.R, T: 'geraten' }), 'kein_zugriff');
  const other = await newGame('anderes-spiel');
  await fails(cockpit({ R: g.R, T: other.T }), 'kein_zugriff');
});

test('Anmeldung: Namensregeln, doppelte Namen, Wieder-Einloggen, Entfernen, Obergrenze 60', async () => {
  const g = await newGame('anmelde-regeln');
  await fails(rpc('moerder_anmelden', { p_runde: g.R, p_name: '  ', p_passwort: 'abcd' }), 'name_ungueltig');
  await fails(rpc('moerder_anmelden', { p_runde: g.R, p_name: 'Anna M', p_passwort: 'abc' }), 'passwort_ungueltig');
  await fails(rpc('moerder_anmelden', { p_runde: '00000000-0000-0000-0000-000000000000', p_name: 'Anna M', p_passwort: 'abcd' }), 'runde_unbekannt');
  const [a] = await rpc('moerder_anmelden', { p_runde: g.R, p_name: '  Anna   M ', p_passwort: 'abcd' });
  assert.equal(a.name, 'Anna M');
  await fails(rpc('moerder_anmelden', { p_runde: g.R, p_name: 'anna m', p_passwort: 'anders' }), 'name_vergeben');
  const [again] = await rpc('moerder_anmelden', { p_runde: g.R, p_name: 'ANNA M', p_passwort: 'abcd' });
  assert.equal(again.id, a.id);
  assert.equal(await status({ id: a.id, token: a.token }), null, 'altes Token ungültig nach neuem Login');
  assert.equal((await status({ id: a.id, token: again.token })).status, 'dabei');
  await rpc('moerder_gast_entfernen', { p_runde: g.R, p_token: g.T, p_gast: a.id });
  assert.equal(await status({ id: a.id, token: again.token }), null);
  await addGuests(g.R, 60);
  await fails(rpc('moerder_anmelden', { p_runde: g.R, p_name: 'Nummer 61', p_passwort: 'abcd' }), 'runde_voll');
});

test('Start braucht mindestens 3 Gäste; danach keine neuen Anmeldungen', async () => {
  const g = await newGame('mindestens-drei');
  await addGuests(g.R, 2);
  await fails(rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T }), 'zu_wenige');
  await addGuests(g.R, 1, 'Dritter');
  assert.equal(await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T }), 3);
  await fails(rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T }), 'spiel_laeuft');
  await fails(rpc('moerder_anmelden', { p_runde: g.R, p_name: 'Zu Spät', p_passwort: 'abcd' }), 'anmeldung_geschlossen');
  await fails(rpc('moerder_gast_entfernen', { p_runde: g.R, p_token: g.T, p_gast: '00000000-0000-0000-0000-000000000000' }), 'spiel_laeuft');
});

test('Auslosung: ein Kreis durch alle 40, eindeutige 4-stellige PINs, Cockpit verrät keine Ziele', async () => {
  const g = await newGame('kreis-40');
  const guests = await addGuests(g.R, 40);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const st = await Promise.all(guests.map(status));
  const pins = new Set();
  const next = new Map();
  st.forEach((s, i) => {
    assert.equal(s.status, 'lebt'); assert.equal(s.phase, 'laeuft');
    assert.match(s.pin, /^\d{4}$/); pins.add(s.pin);
    assert.notEqual(s.ziel, guests[i].name);
    next.set(guests[i].name, s.ziel);
  });
  assert.equal(pins.size, 40, 'jede PIN nur einmal');
  let p = guests[0].name; const seen = new Set();
  for (let i = 0; i < 40; i++) { seen.add(p); p = next.get(p); }
  assert.equal(seen.size, 40); assert.equal(p, guests[0].name, 'ein einziger Kreis');

  const c = await cockpit(g);
  const json = JSON.stringify(c);
  assert.equal(c.gaeste.length, 40);
  assert.ok(!/ziel|pin|kills|kette|ranking/i.test(json), 'Cockpit enthält während des Spiels keine Ziele, PINs oder Morde pro Person');
});

test('Mord: falsche PIN, Sperre nach 3 Fehlversuchen, richtige PIN übernimmt das Ziel', async () => {
  const g = await newGame('mord-regeln');
  const guests = await addGuests(g.R, 4);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const killer = guests[0];
  const ks = await status(killer);
  const victim = byName(guests, ks.ziel);
  const vs = await status(victim);
  const wrong = vs.pin === '0000' ? '0001' : '0000';
  for (let i = 0; i < 2; i++) {
    const r = await rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: wrong });
    assert.equal(r.ergebnis, 'falsch'); assert.equal(r.gesperrt, false);
  }
  const r3 = await rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: wrong });
  assert.equal(r3.gesperrt, true, 'nach dem 3. Fehlversuch gesperrt');
  await fails(rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: vs.pin }), 'gesperrt');
  // Sperre ablaufen lassen (Zeit zurückdrehen)
  await pool.query(`update public.moerder_gaeste set gesperrt_bis = now() - interval '1 second' where id = $1`, [killer.id]);
  // PIN eines anderen Gastes (nicht des Ziels) zählt nicht
  const third = guests.find(x => x !== killer && x !== victim);
  const ts = await status(third);
  if (ts.pin !== vs.pin) assert.equal((await rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: ts.pin })).ergebnis, 'falsch');
  const ok = await rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: ' ' + vs.pin.split('').join(' ') });
  assert.equal(ok.ergebnis, 'mord');
  assert.equal(ok.opfer, victim.name);
  assert.equal(ok.neues_ziel, vs.ziel, 'Mörder übernimmt das Ziel des Opfers');
  const after = await status(victim);
  assert.equal(after.status, 'tot'); assert.equal(after.pin, null); assert.equal(after.ziel, null);
  await fails(rpc('moerder_mord', { p_gast: victim.id, p_token: victim.token, p_pin: '1234' }), 'nicht_im_spiel');
  const c = await cockpit(g);
  assert.equal(c.morde, 1);
  assert.ok(c.letzter_mord);
  assert.ok(!('kette' in c), 'Mordkette erst nach Spielende');
});

// Spielt eine ganze Party nur über die Gäste-Funktionen
async function playParty(g, guests, { leaveEvery = 0 } = {}) {
  let step = 0;
  for (;;) {
    const c = await cockpit(g);
    if (c.phase === 'beendet') return c;
    const alive = c.gaeste.filter(x => x.status === 'lebt');
    step++;
    if (leaveEvery && step % leaveEvery === 0 && alive.length > 2) {
      // abwechselnd: Spielleitung meldet „gegangen“ bzw. Gast tippt selbst „Ich gehe“
      const leaver = byName(guests, alive[Math.floor(Math.random() * alive.length)].name);
      const hunterBefore = (await Promise.all(alive.map(a => byName(guests, a.name)).map(async x => ({ x, s: await status(x) }))))
        .find(h => h.s.ziel === leaver.name);
      const leaverTarget = (await status(leaver)).ziel;
      if (step % 2) await rpc('moerder_admin_gegangen', { p_runde: g.R, p_token: g.T, p_gast: leaver.id });
      else await rpc('moerder_ich_gehe', { p_gast: leaver.id, p_token: leaver.token });
      const hs = await status(hunterBefore.x);
      assert.equal(hs.ziel, leaverTarget, 'Jäger übernimmt das Ziel des Gegangenen');
      assert.match(hs.hinweis, /hat die Party verlassen/);
      assert.equal(hs.kills, hunterBefore.s.kills, 'Gehen zählt nicht als Mord');
      await rpc('moerder_hinweis_gelesen', { p_gast: hunterBefore.x.id, p_token: hunterBefore.x.token });
      assert.equal((await status(hunterBefore.x)).hinweis, null);
      assert.equal((await status(leaver)).status, 'gegangen');
      continue;
    }
    const killer = byName(guests, alive[Math.floor(Math.random() * alive.length)].name);
    const ks = await status(killer);
    const victim = byName(guests, ks.ziel);
    const vs = await status(victim);
    const r = await rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: vs.pin });
    assert.ok(['mord', 'sieg'].includes(r.ergebnis));
  }
}

test('komplette Party mit 40 Gästen: Morde in zufälliger Reihenfolge bis zum Sieger', async () => {
  const g = await newGame('party-40-a');
  const guests = await addGuests(g.R, 40);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const c = await playParty(g, guests);
  assert.equal(c.phase, 'beendet');
  const winners = c.ranking.filter(r => r.status === 'sieger');
  assert.equal(winners.length, 1);
  assert.equal(c.ranking[0].status, 'sieger', 'Sieger steht oben');
  assert.equal(c.ranking.length, 40);
  assert.equal(c.ranking.reduce((s, r) => s + r.kills, 0), 39, '39 Morde insgesamt');
  assert.equal(c.morde, 39);
  assert.equal(c.kette.length, 39);
  assert.ok(c.kette.every(e => e.art === 'mord' && e.taeter && e.opfer));
  // Gäste sehen nach Spielende auch das Ranking
  const s = await status(guests[3]);
  assert.equal(s.phase, 'beendet');
  assert.equal(s.ranking.length, 40);
  assert.equal(s.kette.length, 39, 'Gäste sehen nach Spielende die Mordkette');
  assert.ok(s.gestartet && s.beendet, 'Start- und Endzeit für die Statistik');
  await fails(rpc('moerder_mord', { p_gast: guests[0].id, p_token: guests[0].token, p_pin: '0000' }), 'spiel_laeuft_nicht');
});

test('Party mit 40 Gästen, bei der immer wieder jemand nach Hause geht', async () => {
  const g = await newGame('party-40-b');
  const guests = await addGuests(g.R, 40);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const c = await playParty(g, guests, { leaveEvery: 4 });
  const gone = c.ranking.filter(r => r.status === 'gegangen').length;
  assert.ok(gone >= 5, `es sind ${gone} gegangen`);
  assert.equal(c.ranking.filter(r => r.status === 'sieger').length, 1);
  assert.equal(c.morde + gone, 39);
  assert.equal(c.kette.filter(e => e.art === 'gegangen').length, gone);
  assert.ok(c.kette.filter(e => e.art === 'gegangen').every(e => e.taeter === null));
});

test('Sonderfälle beim Gehen: Letzte zwei, Spielleitung beendet vorzeitig', async () => {
  // Von drei geht einer, dann einer ermordet → Sieger
  const g = await newGame('sonderfall-1');
  const guests = await addGuests(g.R, 3);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  await rpc('moerder_ich_gehe', { p_gast: guests[0].id, p_token: guests[0].token });
  await fails(rpc('moerder_ich_gehe', { p_gast: guests[0].id, p_token: guests[0].token }), 'nicht_im_spiel');
  await fails(rpc('moerder_admin_gegangen', { p_runde: g.R, p_token: g.T, p_gast: guests[0].id }), 'gast_nicht_im_spiel');
  // die zwei Übrigen jagen sich jetzt gegenseitig
  const s1 = await status(guests[1]), s2 = await status(guests[2]);
  assert.equal(s1.ziel, guests[2].name); assert.equal(s2.ziel, guests[1].name);
  // einer geht → der andere gewinnt sofort
  await rpc('moerder_admin_gegangen', { p_runde: g.R, p_token: g.T, p_gast: guests[2].id });
  const w = await status(guests[1]);
  assert.equal(w.status, 'sieger'); assert.equal(w.phase, 'beendet');

  // Spielleitung beendet, bevor einer übrig ist: Ranking nach Morden
  const h = await newGame('sonderfall-2');
  const hg = await addGuests(h.R, 6);
  await rpc('moerder_spiel_starten', { p_runde: h.R, p_token: h.T });
  const ks = await status(hg[0]);
  const vs = await status(byName(hg, ks.ziel));
  await rpc('moerder_mord', { p_gast: hg[0].id, p_token: hg[0].token, p_pin: vs.pin });
  await rpc('moerder_spiel_beenden', { p_runde: h.R, p_token: h.T });
  const c = await cockpit(h);
  assert.equal(c.phase, 'beendet');
  assert.equal(c.ranking[0].name, hg[0].name, 'meiste Morde oben');
  assert.equal(c.ranking[0].kills, 1);
});

test('Zurück zur Anmeldung: Nachzügler dazu, neu zuteilen, alte Aufträge verfallen', async () => {
  const g = await newGame('neu-zuteilen');
  const guests = await addGuests(g.R, 4);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const old = await status(guests[0]);
  await rpc('moerder_zur_anmeldung', { p_runde: g.R, p_token: g.T });
  const s = await status(guests[0]);
  assert.equal(s.phase, 'anmeldung'); assert.equal(s.status, 'dabei'); assert.equal(s.ziel, null); assert.equal(s.pin, null);
  const [late] = await addGuests(g.R, 1, 'Nachzügler');
  assert.equal(await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T }), 5);
  assert.equal((await status(late)).status, 'lebt');
  assert.ok(old.pin); // alter Stand existierte
  assert.equal((await cockpit(g)).morde, 0);
});

test('Gleichzeitige Morde auf dieselbe PIN zählen nur einmal', async () => {
  const g = await newGame('gleichzeitig');
  const guests = await addGuests(g.R, 5);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const ks = await status(guests[0]);
  const vs = await status(byName(guests, ks.ziel));
  const results = await Promise.allSettled([1, 2, 3].map(() => rpc('moerder_mord', { p_gast: guests[0].id, p_token: guests[0].token, p_pin: vs.pin })));
  const kills = results.filter(r => r.status === 'fulfilled' && r.value.ergebnis === 'mord').length;
  assert.equal(kills, 1);
  assert.equal((await cockpit(g)).morde, 1);
});

test('Datenschutz: Spielleitung löscht das ganze Spiel, alte Spiele werden aufgeräumt', async () => {
  const g = await newGame('loeschen-test');
  const guests = await addGuests(g.R, 3);
  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const other = await newGame('fremdes-spiel');
  await fails(rpc('moerder_runde_loeschen', { p_runde: g.R, p_token: other.T }), 'kein_zugriff');
  await rpc('moerder_runde_loeschen', { p_runde: g.R, p_token: g.T });
  assert.equal(await status(guests[0]), null, 'Gast-Daten sind weg');
  assert.equal((await rpc('moerder_runde_info', { p_runde: g.R })).length, 0);
  const left = await pool.query('select count(*)::int as n from public.moerder_gaeste where runde_id = $1', [g.R]);
  assert.equal(left.rows[0].n, 0);
  // Spiele älter als 14 Tage verschwinden bei der nächsten Nutzung
  const old = await newGame('altes-spiel');
  await addGuests(old.R, 2);
  await pool.query(`update public.moerder_runden set erstellt = now() - interval '15 days' where id = $1`, [old.R]);
  await rpc('moerder_runde_info', { p_runde: other.R });
  const rest = await pool.query('select count(*)::int as n from public.moerder_runden where id = $1', [old.R]);
  assert.equal(rest.rows[0].n, 0);
});

test('Raum-Ansicht: öffentlich, verrät während des Spiels nichts, Zahlen gesammelt und verzögert', async () => {
  const raum = R => rpc('moerder_raum', { p_runde: R });
  assert.equal(await raum('00000000-0000-0000-0000-000000000000'), null);
  const g = await newGame('raum-ansicht');
  const guests = await addGuests(g.R, 6);
  let r = await raum(g.R);
  assert.equal(r.phase, 'anmeldung');
  assert.equal(r.angemeldet, 6);
  assert.equal(r.namen.length, 6);
  assert.ok(!/token|pw|id"/i.test(JSON.stringify(r)), 'keine Tokens oder IDs');

  await rpc('moerder_spiel_starten', { p_runde: g.R, p_token: g.T });
  const killer = guests[0];
  const victim = byName(guests, (await status(killer)).ziel);
  assert.equal((await rpc('moerder_mord', { p_gast: killer.id, p_token: killer.token, p_pin: (await status(victim)).pin })).ergebnis, 'mord');
  const leaver = guests.find(x => x !== killer && x !== victim);
  await rpc('moerder_ich_gehe', { p_gast: leaver.id, p_token: leaver.token });

  r = await raum(g.R);
  assert.equal(r.phase, 'laeuft');
  assert.equal(r.gesamt, 6);
  assert.equal(r.im_spiel, 6, 'frische Ereignisse sind noch nicht zu sehen');
  assert.equal(r.morde, 0);
  assert.equal(r.schnellster_min, null);
  assert.equal(r.top_kills, 0);
  assert.equal(r.mordrate, null, 'Mordrate erst ab 15 Minuten');
  const json = JSON.stringify(r);
  for (const x of guests) assert.ok(!json.includes(x.name), 'keine Namen während des Spiels');
  assert.ok(!/ziel|pin|kette|ranking|zeit|opfer|taeter|gegangen/i.test(json), 'keine Ziele, PINs, Uhrzeiten oder Heimgeher');

  // 20 Minuten später (Zeit zurückdrehen): jetzt gesammelt sichtbar, Heimgehen zählt wie raus
  await pool.query(`update public.moerder_runden set gestartet = gestartet - interval '20 minutes' where id = $1`, [g.R]);
  await pool.query(`update public.moerder_ereignisse set zeit = zeit - interval '20 minutes' where runde_id = $1`, [g.R]);
  r = await raum(g.R);
  assert.equal(r.im_spiel, 4);
  assert.equal(r.morde, 1);
  // anonyme Fun-Facts: ohne Namen, schnellster Mord auf 5 Minuten gerundet
  assert.equal(r.schnellster_min, 5);
  assert.equal(r.top_kills, 1);
  assert.equal(Number(r.mordrate), 4, '1 Mord in 15 Minuten = 4 pro Stunde');
  const json2 = JSON.stringify(r);
  for (const x of guests) assert.ok(!json2.includes(x.name), 'Fun-Facts ohne Namen');

  await rpc('moerder_spiel_beenden', { p_runde: g.R, p_token: g.T });
  r = await raum(g.R);
  assert.equal(r.phase, 'beendet');
  assert.equal(r.ranking.length, 6);
  assert.equal(r.kette.length, 2);
});
