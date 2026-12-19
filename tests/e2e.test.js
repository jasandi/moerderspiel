// Echte Browser-Abläufe (Playwright, Handy-Format) gegen den Testserver mit
// lokalem Postgres. Jeder Gast hat ein eigenes Browser-Profil, also wie ein eigenes Handy.
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { resetDb } = require('./support/db');
const { start } = require('./support/server');

let browser, pool, srv;
const jsErrors = [];

test.before(async () => {
  pool = await resetDb();
  srv = await start(0);
  // CHROMIUM_PATH: optional eigener Browser (falls Playwright-Version und Browser nicht passen)
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
test.after(async () => {
  if (browser) await browser.close();
  if (srv) await srv.close();
  if (pool) await pool.end();
});

async function phone() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => jsErrors.push(e.message));
  page.on('dialog', d => d.accept());
  return page;
}

async function createGame(password) {
  const admin = await phone();
  await admin.goto(srv.url + 'index.html');
  await admin.waitForSelector('#start:not([hidden])');
  assert.equal(await admin.inputValue('#c-title'), 'Friendsmas Party Marie & Jan', 'Motto ist vorbelegt');
  await admin.fill('#c-pass', password);
  await admin.click('#create-form button[type=submit]');
  await admin.waitForSelector('#phase-anmeldung:not([hidden])');
  const signupUrl = await admin.evaluate(() => new URL('spiel.html', location.href).href + '#' + JSON.parse(localStorage.getItem('ms:cockpit')).runde);
  return { admin, signupUrl };
}

async function register(signupUrl, first, initial, pw, { expect = '#v-wait' } = {}) {
  const p = await phone();
  await p.goto(signupUrl);
  await p.waitForSelector('#v-signup:not([hidden])');
  await p.fill('#first', first);
  await p.fill('#initial', initial);
  await p.fill('#pass', pw);
  await p.click('#signup-form button[type=submit]');
  await p.waitForSelector(`${expect}:not([hidden])`, { timeout: 10000 });
  return p;
}

const count = (page, sel, n) => page.waitForFunction(([s, v]) => document.querySelector(s).textContent.trim() === String(v), [sel, n], { timeout: 15000 });
const text = async (page, sel) => (await page.textContent(sel)).trim();

// Mord im Browser: Opfer zeigt PIN, Mörder tippt sie ein
async function murder(killer, victim) {
  await victim.click('#die');
  await victim.waitForSelector('#die-pin:not([hidden])');
  const pin = await text(victim, '#my-pin');
  assert.match(pin, /^\d{4}$/, 'PIN ist 4-stellig');
  await killer.fill('#pin-input', pin);
  await killer.evaluate(() => { document.querySelector('#kill-msg').hidden = true; });
  await killer.click('#kill-form button[type=submit]');
  await killer.waitForFunction(() => !document.querySelector('#kill-msg').hidden || !document.querySelector('#v-end').hidden, null, { timeout: 10000 });
}

test('Spielleitung: anlegen, falsches Passwort, Login auf zweitem Gerät', async () => {
  const { admin } = await createGame('cockpit-login');
  assert.equal(await text(admin, '#a-count'), '0');
  assert.ok(await admin.isDisabled('#start-game'), 'Start erst ab 3 Gästen');
  assert.match(await text(admin, '#start-hint'), /Noch 3 Gäste/);
  const second = await phone();
  await second.goto(srv.url + 'index.html');
  await second.fill('#l-pass', 'falsch!!');
  await second.click('#login-form button[type=submit]');
  await second.waitForSelector('#login-error:not([hidden])');
  await second.fill('#l-pass', 'cockpit-login');
  await second.click('#login-form button[type=submit]');
  await second.waitForSelector('#phase-anmeldung:not([hidden])');
  await admin.click('#logout');
  await admin.waitForSelector('#start:not([hidden])');
});

test('Anmeldung: Name aus zwei Feldern, doppelter Name, Entfernen, Zurück zur Anmeldung mit Nachzügler', { timeout: 120000 }, async () => {
  const { admin, signupUrl } = await createGame('anmeldung-test');
  const anna = await register(signupUrl, 'anna', 'm', 'abcd');
  assert.match(await text(anna, '#wait-hello'), /Anna M/, 'Vorname groß, Buchstabe angehängt');
  const d = await phone();
  await d.goto(signupUrl);
  await d.waitForSelector('#v-signup:not([hidden])');
  await d.type('#initial', 'Müller');
  assert.equal(await d.inputValue('#initial'), 'M', 'Nachname-Feld nimmt nur einen Buchstaben');
  await d.fill('#first', 'Anna'); await d.fill('#pass', 'wxyz');
  await d.click('#signup-form button[type=submit]');
  await d.waitForSelector('#signup-error:not([hidden])');
  assert.match(await text(d, '#signup-error'), /gibt es schon/);

  await register(signupUrl, 'Anna', 'K', 'abcd');
  await count(admin, '#a-count', 2);
  assert.match(await text(admin, '#a-warn'), /Anna/, 'Hinweis bei gleichem Vornamen');
  const ben = await register(signupUrl, 'Ben', 'S', 'abcd');
  const falsch = await register(signupUrl, 'Falsch', 'X', 'abcd');
  await count(admin, '#a-count', 4);
  await admin.locator('#a-list li', { hasText: 'Falsch X' }).locator('button').click();
  await count(admin, '#a-count', 3);
  await falsch.waitForSelector('#v-signup:not([hidden])', { timeout: 10000 });

  await admin.click('#start-game');
  await admin.waitForSelector('#phase-laeuft:not([hidden])');
  for (const g of [anna, ben]) await g.waitForSelector('#v-play:not([hidden])', { timeout: 10000 });
  // Nach dem Start: neue Anmeldung geht nicht, Einloggen schon
  const late = await phone();
  await late.goto(signupUrl);
  await late.waitForSelector('#v-signup:not([hidden])');
  await late.waitForFunction(() => /Einloggen/.test(document.querySelector('#signup-btn').textContent));
  await late.fill('#first', 'Zu'); await late.fill('#initial', 'S'); await late.fill('#pass', 'abcd');
  await late.click('#signup-form button[type=submit]');
  await late.waitForSelector('#signup-error:not([hidden])');
  assert.match(await text(late, '#signup-error'), /läuft schon/);

  // Zurück zur Anmeldung, Nachzügler rein, neu zuteilen
  await admin.click('#back-to-signup');
  await admin.waitForSelector('#phase-anmeldung:not([hidden])');
  await anna.waitForSelector('#v-wait:not([hidden])', { timeout: 10000 });
  const nach = await register(signupUrl, 'Nachzügler', 'N', 'abcd');
  await count(admin, '#a-count', 4);
  await admin.click('#start-game');
  await admin.waitForSelector('#phase-laeuft:not([hidden])');
  await nach.waitForSelector('#v-play:not([hidden])', { timeout: 10000 });
  assert.equal(await text(admin, '#l-total'), '4');
});

test('Falsche PIN, Sperre nach 3 Versuchen, Spielleitung beendet vorzeitig, Endstand für alle', { timeout: 120000 }, async () => {
  const { admin, signupUrl } = await createGame('pin-und-ende');
  const names = ['Lena S', 'Tom B', 'Mia K', 'Max R'];
  const g = [];
  for (const n of names) g.push(await register(signupUrl, n.split(' ')[0], n.split(' ')[1], 'abcd'));
  await count(admin, '#a-count', 4);
  await admin.click('#start-game');
  for (const p of g) await p.waitForSelector('#v-play:not([hidden])', { timeout: 10000 });

  // Ziel ist zuerst verdeckt
  assert.ok(await g[0].isVisible('#cover'));
  assert.ok(await g[0].isHidden('#m-target'));
  await g[0].click('#reveal');
  const target = names.indexOf(await text(g[0], '#m-target'));
  assert.ok(target >= 0 && target !== 0);

  await g[0].fill('#pin-input', '12');
  await g[0].click('#kill-form button[type=submit]');
  assert.match(await text(g[0], '#kill-msg'), /4 Ziffern/);
  const victimPin = await g[target].evaluate(() => document.querySelector('#my-pin').textContent);
  const wrong = victimPin === '0000' ? '0001' : '0000';
  for (let i = 0; i < 3; i++) {
    await g[0].fill('#pin-input', wrong);
    await g[0].click('#kill-form button[type=submit]');
    await g[0].waitForTimeout(200);
  }
  assert.match(await text(g[0], '#kill-msg'), /eine Minute warten/);
  // Sperre aufheben (Zeit vorspulen) und richtig morden
  await pool.query(`update public.moerder_gaeste set gesperrt_bis = null where name = 'Lena S'`);
  await murder(g[0], g[target]);
  assert.match(await text(g[0], '#kill-msg'), new RegExp(`${names[target]} ist erledigt`));
  await g[target].waitForSelector('#v-out:not([hidden])', { timeout: 10000 });
  assert.match(await text(g[target], '#out-card'), /ermordet/);
  await count(admin, '#l-kills', 1);

  await admin.click('#end-game');
  await admin.waitForSelector('#phase-beendet:not([hidden])');
  assert.match(await text(admin, '#e-winner'), /Lena S/, 'meiste Morde');
  assert.equal(await admin.locator('#e-ranking li').count(), 4);
  for (const p of g) await p.waitForSelector('#v-end:not([hidden])', { timeout: 10000 });
  assert.equal(await g[1].locator('#end-ranking li').count(), 4);
  assert.match(await text(g[1], '#end-me'), /Platz \d+ von 4/);
  assert.match(await text(g[1], '#end-me'), /Im Spiel warst du/);
  assert.match(await text(g[1], '#end-facts'), /Spieldauer/);
});

test('40 Gäste: Anmeldung, Start, ganze Partie mit Morden und Heimgehern bis zum Sieger', { timeout: 900000 }, async () => {
  const { admin, signupUrl } = await createGame('friendsmas-40');
  const N = 40;
  const firsts = ['Lena', 'Tom', 'Sophie', 'Max', 'Paula', 'Jonas', 'Mia', 'Felix', 'Emma', 'Noah'];
  const names = [], guests = [];
  for (let i = 0; i < N; i++) {
    const first = firsts[i % 10], initial = String.fromCharCode(65 + Math.floor(i / 10) * 3 + (i % 3));
    names.push(`${first} ${initial}`);
    guests.push(await register(signupUrl, first, initial, 'pw-' + i));
  }
  assert.equal(new Set(names).size, N);
  await count(admin, '#a-count', N);
  await admin.click('#start-game');
  await admin.waitForSelector('#phase-laeuft:not([hidden])', { timeout: 20000 });
  assert.equal(await text(admin, '#l-alive'), '40');
  assert.equal(await text(admin, '#l-total'), '40');

  // Alle Handys zeigen ihr Ziel; zusammen ein einziger Kreis
  const target = [];
  for (let i = 0; i < N; i++) {
    await guests[i].waitForSelector('#v-play:not([hidden])', { timeout: 20000 });
    target[i] = names.indexOf(await text(guests[i], '#m-target'));
    assert.ok(target[i] >= 0 && target[i] !== i);
  }
  let p = 0; const seen = new Set();
  for (let i = 0; i < N; i++) { seen.add(p); p = target[p]; }
  assert.equal(seen.size, N); assert.equal(p, 0, 'ein Kreis durch alle 40');

  const alive = new Set(guests.map((_, i) => i));
  let kills = 0, gone = 0, step = 0, winner = -1;
  while (alive.size > 1) {
    step++;
    const list = [...alive];
    if (step % 7 === 0 && alive.size > 2) {
      // jemand geht nach Hause: abwechselnd über das Cockpit und selbst in der App
      const leaver = list[Math.floor(Math.random() * list.length)];
      const hunter = list.find(h => target[h] === leaver);
      if (step % 14 === 0) {
        await admin.locator('#l-alive-list li', { hasText: names[leaver] }).locator('button').click();
      } else {
        await guests[leaver].click('#go-home');
      }
      await guests[leaver].waitForSelector('#v-out:not([hidden])', { timeout: 10000 });
      assert.match(await text(guests[leaver], '#out-card'), /Gute Heimfahrt/);
      alive.delete(leaver); gone++;
      target[hunter] = target[leaver];
      // Jäger bekommt Hinweis und das neue Ziel
      await guests[hunter].waitForSelector('#notice:not([hidden])', { timeout: 10000 });
      assert.match(await text(guests[hunter], '#notice-text'), new RegExp(`${names[leaver]} hat die Party verlassen`));
      await guests[hunter].waitForFunction(t => document.querySelector('#m-target').textContent.trim() === t, names[target[hunter]], { timeout: 10000 });
      await guests[hunter].click('#notice-ok');
      continue;
    }
    const killer = list[Math.floor(Math.random() * list.length)];
    const victim = target[killer];
    assert.equal(await text(guests[killer], '#m-target'), names[victim], 'Handy zeigt das richtige Ziel');
    await murder(guests[killer], guests[victim]);
    alive.delete(victim); kills++;
    if (target[victim] === killer) { winner = killer; break; }
    target[killer] = target[victim];
    assert.equal(await text(guests[killer], '#m-target'), names[target[killer]], 'neues Ziel ist das des Opfers');
    if (kills % 10 === 0) {
      await count(admin, '#l-kills', kills);
      assert.equal(await text(admin, '#l-alive'), String(alive.size));
      assert.equal(await text(admin, '#l-gone'), String(gone));
      assert.equal(await admin.locator('#l-out-list li').count(), kills + gone);
      // Cockpit verrät nicht, wer wen jagt
      const html = await admin.innerHTML('#phase-laeuft');
      assert.ok(!html.includes('🔪 ' + names[target[killer]]));
    }
  }
  assert.equal(alive.size, 1);
  assert.equal([...alive][0], winner);

  // Sieger, Endstand für alle, Abschluss im Cockpit
  await guests[winner].waitForSelector('#v-end:not([hidden])', { timeout: 10000 });
  assert.match(await text(guests[winner], '#end-card'), /Du hast gewonnen/);
  for (const g of guests) await g.waitForSelector('#v-end:not([hidden])', { timeout: 15000 });
  await admin.waitForSelector('#phase-beendet:not([hidden])', { timeout: 10000 });
  assert.match(await text(admin, '#e-winner'), new RegExp(`${names[winner]} gewinnt`));
  assert.equal(await admin.locator('#e-ranking li').count(), N);
  assert.equal(await admin.locator('#e-chain li').count(), kills + gone);
  assert.match(await text(admin, '#e-facts'), /Spieldauer/);
  // persönliche Statistik und Fun-Facts auf jedem Handy
  const wMe = await text(guests[winner], '#end-me');
  assert.match(wMe, /Platz 1 von/);
  assert.match(wMe, /Dich hat niemand erwischt/);
  for (const g of guests) {
    assert.match(await text(g, '#end-me'), /Platz \d+ von \d+/);
    assert.match(await text(g, '#end-facts'), /Spieldauer/);
  }
  assert.equal(await guests[0].locator('#end-chain li').count(), kills + gone);

  // Gast mit neuem Handy: Name + Passwort → sieht den Endstand
  const re = await phone();
  await re.goto(signupUrl);
  await re.waitForSelector('#v-signup:not([hidden])');
  await re.fill('#first', 'tom'); await re.fill('#initial', 'B'); await re.fill('#pass', 'pw-1');
  await re.click('#signup-form button[type=submit]');
  await re.waitForSelector('#v-end:not([hidden])', { timeout: 10000 });
});

test('Raum-Ansicht auf dem iPad: QR und Namen, im Spiel nur verzögerte Zahlen, am Ende die Show', { timeout: 120000 }, async () => {
  const { admin, signupUrl } = await createGame('raum-tablet');
  const raumUrl = await admin.getAttribute('#raum-link', 'href');
  assert.equal(await admin.getAttribute('#play-myself', 'href'), signupUrl, 'Knopf „Ich spiele selbst mit“ führt zur Anmeldung');
  assert.ok(await admin.locator('#raum-qr svg').count(), 'QR-Code für das Tablet im Cockpit');
  // Spielleitung spielt selbst mit, auf demselben Handy, und wechselt hin und her
  assert.ok(await admin.isHidden('#to-player'));
  await admin.click('#play-myself');
  await admin.waitForSelector('#v-signup:not([hidden])');
  assert.ok(await admin.isVisible('#to-cockpit'), 'unauffälliger Weg zurück ins Cockpit');
  await admin.fill('#first', 'Jan'); await admin.fill('#initial', 's'); await admin.fill('#pass', 'abcd');
  await admin.click('#signup-form button[type=submit]');
  await admin.waitForSelector('#v-wait:not([hidden])');
  await admin.click('#to-cockpit');
  await admin.waitForSelector('#phase-anmeldung:not([hidden])');
  await count(admin, '#a-count', 1);
  assert.ok(await admin.isVisible('#to-player'), 'Umschalter zur Spieler-Ansicht');
  await admin.click('#to-player');
  await admin.waitForSelector('#v-wait:not([hidden])');
  await admin.click('#to-cockpit');
  await admin.waitForSelector('#phase-anmeldung:not([hidden])');
  assert.match(raumUrl, /raum\.html#[0-9a-f-]{36}$/);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true });
  const tab = await ctx.newPage();
  tab.on('pageerror', e => jsErrors.push(e.message));
  await tab.goto(raumUrl);
  await tab.waitForSelector('#r-anmeldung:not([hidden])');
  assert.ok(await tab.locator('#r-qr svg').count(), 'QR-Code zur Anmeldung');
  const names = ['Lena S', 'Tom B', 'Mia K', 'Max R'];
  const g = [];
  for (const n of names) g.push(await register(signupUrl, n.split(' ')[0], n.split(' ')[1], 'abcd'));
  await tab.reload();
  await count(tab, '#r-count', 5);
  assert.match(await text(tab, '#r-names'), /Lena S/);
  assert.equal(await tab.locator('button:not(#r-start), input').count(), 0, 'keine Bedienelemente außer Vollbild');

  await count(admin, '#a-count', 5);
  await admin.click('#start-game');
  for (const p of g) await p.waitForSelector('#v-play:not([hidden])', { timeout: 10000 });
  // ein Gast, dessen Ziel nicht die Spielleitung ist, mordet
  let killer = -1, target = -1;
  for (let i = 0; i < g.length && killer < 0; i++) {
    await g[i].click('#reveal');
    const t = names.indexOf(await text(g[i], '#m-target'));
    if (t >= 0) { killer = i; target = t; }
  }
  await murder(g[killer], g[target]);
  await tab.reload();
  await tab.waitForSelector('#r-laeuft:not([hidden])');
  assert.equal(await text(tab, '#r-alive'), '5', 'Mord eben noch nicht sichtbar');
  assert.equal(await text(tab, '#r-kills'), '0');
  const body = await text(tab, 'body');
  for (const n of [...names, 'Jan S']) assert.ok(!body.includes(n), 'keine Namen während des Spiels');

  await pool.query(`update public.moerder_runden set gestartet = gestartet - interval '20 minutes'`);
  await pool.query(`update public.moerder_ereignisse set zeit = zeit - interval '20 minutes'`);
  await tab.reload();
  await count(tab, '#r-alive', 4);
  assert.equal(await text(tab, '#r-kills'), '1');
  const live = await text(tab, '#r-live-facts');
  assert.match(live, /Schnellster Mord/); assert.match(live, /Fleißigste Hände/); assert.match(live, /Mordrate/);
  for (const n of [...names, 'Jan S']) assert.ok(!live.includes(n), 'Fun-Facts ohne Namen');

  await admin.click('#end-game');
  await admin.waitForSelector('#phase-beendet:not([hidden])');
  await tab.reload();
  await tab.waitForSelector('#r-beendet:not([hidden])');
  assert.match(await text(tab, '#r-winner'), new RegExp(names[killer]));
  assert.equal(await tab.locator('#r-ranking li').count(), 5);
  assert.match(await text(tab, '#r-facts'), /Spieldauer/);
  assert.equal(await tab.locator('#r-chain li').count(), 1);
  await ctx.close();
});

test('keine JavaScript-Fehler in allen Abläufen', () => {
  assert.deepEqual(jsErrors, []);
});
