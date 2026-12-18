// Screenshot-Protokoll: spielt einen Partyabend mit 8 Gästen durch und
// speichert Bilder aus Sicht der Gäste und der Spielleitung in screenshots/.
//   PGHOST=… PGUSER=… node tests/support/screenshots.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { resetDb } = require('./db');
const { start } = require('./server');

const OUT = path.join(__dirname, '..', '..', 'screenshots');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const pool = await resetDb();
  const srv = await start(0);
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const shots = [];
  const phone = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    p.on('dialog', d => d.accept());
    return p;
  };
  const shot = async (p, name, { full = false, el = null, top = false, wait = 500 } = {}) => {
    await p.waitForTimeout(wait);
    if (top) await p.evaluate(() => window.scrollTo(0, 0));
    if (el) await p.locator(el).first().scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: full });
    shots.push(name);
  };
  const text = async (p, s) => (await p.textContent(s)).trim();
  const tabletCtx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 2, hasTouch: true });
  const tablet = await tabletCtx.newPage();
  const slide = async name => {
    await tablet.evaluate(n => {
      const all = [...document.querySelectorAll('.r-slide')];
      all.forEach(x => x.classList.toggle('on', x.dataset.slide === n));
      document.querySelectorAll('#r-dots span').forEach((d, i) => d.classList.toggle('on', all[i].dataset.slide === n));
    }, name);
  };

  // ---------- Spielleitung legt das Spiel an ----------
  const admin = await phone();
  await admin.goto(srv.url + 'index.html');
  await admin.waitForSelector('#start:not([hidden])');
  await admin.fill('#c-pass', 'tannenbaum24');
  await shot(admin, '01-cockpit-spiel-anlegen');
  await admin.click('#create-form button[type=submit]');
  await admin.waitForSelector('#phase-anmeldung:not([hidden])');
  await shot(admin, '02-cockpit-anmeldung-offen', { wait: 800 });
  await admin.click('#signup-big');
  await shot(admin, '03-cockpit-qr-gross');
  await admin.click('#qr-close');
  const signupUrl = await admin.evaluate(() => new URL('spiel.html', location.href).href + '#' + JSON.parse(localStorage.getItem('ms:cockpit')).runde);

  // ---------- Gäste melden sich an (Jan spielt selbst mit) ----------
  const people = [['Jan', 'S'], ['Marie', 'K'], ['Lena', 'B'], ['Tom', 'W'], ['Sophie', 'R'], ['Max', 'H'], ['Lena', 'F'], ['Felix', 'M']];
  const names = people.map(([f, l]) => `${f} ${l}`);
  const g = [];
  for (const [i, [f, l]] of people.entries()) {
    const p = await phone();
    await p.goto(signupUrl);
    await p.waitForSelector('#v-signup:not([hidden])');
    await p.fill('#first', f); await p.fill('#initial', l); await p.fill('#pass', 'geheim' + i);
    if (i === 2) await shot(p, '04-gast-anmelden', { wait: 300 });
    await p.click('#signup-form button[type=submit]');
    await p.waitForSelector('#v-wait:not([hidden])');
    if (i === 2) await shot(p, '05-gast-wartet');
    g.push(p);
  }
  await admin.waitForFunction(() => document.querySelector('#a-count').textContent === '8', null, { timeout: 15000 });
  await shot(admin, '06-cockpit-gaesteliste', { full: true });
  await tablet.goto(await admin.getAttribute('#raum-link', 'href'));
  await tablet.waitForFunction(() => document.querySelector('#r-count').textContent === '8', null, { timeout: 15000 });
  await tablet.evaluate(() => { document.querySelector('#r-start').hidden = true; });
  await shot(tablet, '21-raum-anmeldung', { wait: 800 });

  // ---------- Start ----------
  await admin.click('#start-game');
  await admin.waitForSelector('#phase-laeuft:not([hidden])');
  for (const p of g) await p.waitForSelector('#v-play:not([hidden])', { timeout: 15000 });
  await shot(g[2], '07-gast-ziel-verdeckt');
  await g[2].click('#reveal');
  await shot(g[2], '08-gast-ziel-aufgedeckt');

  const targetOf = async i => names.indexOf(await text(g[i], '#m-target'));
  async function kill(killer, { pictures = false } = {}) {
    const victim = await targetOf(killer);
    await g[victim].click('#die');
    await g[victim].waitForSelector('#die-pin:not([hidden])');
    if (pictures) await shot(g[victim], '10-opfer-zeigt-pin', { el: '#die-card' });
    const pin = await text(g[victim], '#my-pin');
    await g[killer].fill('#pin-input', pin);
    if (pictures) await shot(g[killer], '11-moerder-tippt-pin', { el: '#kill-card' });
    await g[killer].click('#kill-form button[type=submit]');
    await g[killer].waitForTimeout(600);
    if (pictures) {
      await shot(g[killer], '12-moerder-erfolg', { el: '#kill-card', wait: 6500 });
      await g[victim].waitForSelector('#v-out:not([hidden])', { timeout: 10000 });
      await shot(g[victim], '13-opfer-ist-raus', { top: true });
    }
    return victim;
  }

  // falsche PIN zuerst
  await g[2].fill('#pin-input', '0000');
  await g[2].click('#kill-form button[type=submit]');
  await shot(g[2], '09-falsche-pin', { el: '#kill-card' });
  await kill(2, { pictures: true });

  // noch ein Mord, dann Cockpit
  const out = new Set();
  const statusOf = async i => (await g[i].isVisible('#v-play')) ? 'lebt' : 'raus';
  for (const i of [0, 1, 3, 4, 5, 6, 7]) {
    if ((await statusOf(i)) === 'lebt' && out.size < 1) { const v = await kill(i); out.add(v); }
  }
  await admin.waitForTimeout(3500);
  await shot(admin, '14-cockpit-spiel-laeuft', { full: true });
  // Raum-Ansicht 45 Minuten nach Start: die Morde von vor über 15 Minuten sind sichtbar
  await pool.query(`update public.moerder_runden set gestartet = gestartet - interval '47 minutes' where id = (select id from public.moerder_runden order by erstellt desc limit 1)`);
  await pool.query(`update public.moerder_ereignisse set zeit = zeit - interval '30 minutes'`);
  await tablet.reload();
  await tablet.waitForSelector('#r-laeuft:not([hidden])');
  await tablet.evaluate(() => { document.querySelector('#r-start').hidden = true; });
  await shot(tablet, '22-raum-spiel-laeuft', { wait: 2500 });

  // Spielleitung meldet „hat die Party verlassen“
  const c = await admin.evaluate(() => [...document.querySelectorAll('#l-alive-list li .name')].map(n => n.textContent.replace('💚', '').trim()));
  const leaverName = c.find(n => n !== 'Jan S' && n !== names[2]);
  const leaver = names.indexOf(leaverName);
  // Jäger des Gehenden finden
  let hunter = -1;
  for (let i = 0; i < 8; i++) if ((await statusOf(i)) === 'lebt' && (await targetOf(i)) === leaver) hunter = i;
  await admin.locator('#l-alive-list li', { hasText: leaverName }).locator('button').click();
  await g[hunter].waitForSelector('#notice:not([hidden])', { timeout: 10000 });
  await shot(g[hunter], '15-jaeger-bekommt-hinweis', { top: true });
  await g[hunter].click('#notice-ok');

  // Gast geht selbst nach Hause
  let selfLeaver = -1;
  for (let i = 0; i < 8; i++) if (i !== 0 && i !== hunter && i !== leaver && (await statusOf(i)) === 'lebt') { selfLeaver = i; break; }
  await g[selfLeaver].click('#go-home');
  await g[selfLeaver].waitForSelector('#v-out:not([hidden])');
  await shot(g[selfLeaver], '16-gast-geht-nach-hause', { top: true });

  // Rest der Partie
  for (let guard = 0; guard < 20; guard++) {
    await admin.waitForTimeout(4500);
    if (await admin.isVisible('#phase-beendet')) break;
    let done = false;
    for (let i = 0; i < 8 && !done; i++) {
      if ((await statusOf(i)) === 'lebt') { await kill(i); done = true; }
    }
  }
  await admin.waitForSelector('#phase-beendet:not([hidden])', { timeout: 15000 });

  // Für ein realistisches Protokoll: Zeitstempel über einen Abend verteilen
  await pool.query(`
    with r as (select id from public.moerder_runden order by erstellt desc limit 1),
    ev as (select e.id, row_number() over (order by e.zeit, e.id) as n, count(*) over () as total
           from public.moerder_ereignisse e where e.runde_id = (select id from r))
    update public.moerder_ereignisse e
    set zeit = date_trunc('day', now()) + interval '20 hours 30 minutes' + (ev.n * interval '23 minutes') + (ev.n * ev.n * interval '2 minutes')
    from ev where e.id = ev.id;
    update public.moerder_runden r set gestartet = date_trunc('day', now()) + interval '20 hours 30 minutes',
      beendet = (select max(zeit) from public.moerder_ereignisse e where e.runde_id = r.id) + interval '1 minute'
    where r.id = (select id from public.moerder_runden order by erstellt desc limit 1);
  `);

  let winner = -1;
  for (let i = 0; i < 8; i++) { await g[i].waitForSelector('#v-end:not([hidden])', { timeout: 15000 }); if (/gewonnen/.test(await text(g[i], '#end-card'))) winner = i; }
  await shot(g[winner], '17-gewinner', { top: true, wait: 2500 });
  const loser = winner === 3 ? 4 : 3;
  await shot(g[loser], '18-gast-endstand', { full: true });
  await admin.reload();
  await admin.waitForSelector('#phase-beendet:not([hidden])');
  await shot(admin, '19-cockpit-abschluss', { full: true, wait: 1500 });

  await tablet.reload();
  await tablet.waitForSelector('#r-beendet:not([hidden])');
  await tablet.evaluate(() => { document.querySelector('#r-start').hidden = true; });
  await slide('winner'); await shot(tablet, '23-raum-show-gewinner', { wait: 1500 });
  await slide('ranking'); await shot(tablet, '24-raum-show-ranking', { wait: 1200 });
  await slide('facts'); await shot(tablet, '25-raum-show-funfacts', { wait: 1200 });
  await slide('chain'); await shot(tablet, '26-raum-show-mordkette', { wait: 1200 });

  const dsgvo = await phone();
  await dsgvo.goto(srv.url + 'datenschutz.html');
  await shot(dsgvo, '20-datenschutz', { full: true });

  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(shots, null, 2));
  console.log(shots.join('\n'));
  await browser.close();
  await srv.close();
  await pool.end();
})().catch(e => { console.error(e); process.exit(1); });
