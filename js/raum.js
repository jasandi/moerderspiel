// Raum-Ansicht für ein Tablet, das den ganzen Abend für alle sichtbar läuft.
// Nur Anzeige. Verrät während des Spiels nichts, was jemanden auffliegen lässt:
// keine Namen, keine Uhrzeiten, Zähler kommen gesammelt und verzögert vom Server.
(() => {
  'use strict';
  const { $, esc } = MS;
  const runde = decodeURIComponent(location.hash.slice(1));
  const POLL_MS = 20000;
  const SLIDE_MS = 14000;
  const SPRUECHE = [
    '🎁 Nimm nichts an, was dir jemand in die Hand drückt … oder doch?',
    '🍪 Der Plätzchenteller ist der gefährlichste Ort des Abends.',
    '🥂 Wer dir ein Getränk reicht, meint es vielleicht nicht gut.',
    '🎅 Auch der Weihnachtsmann übergibt Geschenke. Verdächtig.',
    '🖊️ „Kannst du mal kurz halten?“ sind oft die letzten Worte.',
    '🤫 Wer erwischt wurde: Mund halten und weiterfeiern.',
    '🍫 Süßigkeiten sind lecker. Und tödlich.',
  ];

  let data = null, offset = 0, slide = 0, slideTimer = null, spruch = 0;
  const phases = ['r-anmeldung', 'r-laeuft', 'r-beendet'];
  const showPhase = id => phases.forEach(p => { $('#' + p).hidden = p !== id; });
  const msg = t => { $('#r-msg').textContent = t || ''; $('#r-msg').hidden = !t; };

  $('#r-motto').textContent = MS.motto();
  MS.snow(60);

  if (!SB.enabled) return msg('Noch nicht eingerichtet: In js/config.js fehlen die Supabase-Daten.');
  if (!/^[0-9a-f-]{36}$/i.test(runde)) return msg('Diesen Link bitte aus dem Cockpit öffnen („Raum-Ansicht“).');

  const signupUrl = () => { const u = new URL('spiel.html', location.href); u.search = ''; u.hash = runde; return u.href; };

  async function refresh() {
    try {
      const d = await SB.raum(runde);
      if (!d) { showPhase(null); return msg('Dieses Spiel gibt es nicht mehr.'); }
      msg('');
      offset = new Date(d.jetzt) - Date.now();
      const phaseChanged = !data || data.phase !== d.phase;
      data = d;
      render(phaseChanged);
    } catch (e) { console.error(e); /* Netz weg: alten Stand stehen lassen, nächster Versuch kommt */ }
  }

  let qrDone = false;
  function render(phaseChanged) {
    if (data.titel) $('#r-motto').textContent = data.titel;
    if (data.phase === 'anmeldung') {
      showPhase('r-anmeldung');
      if (!qrDone) { $('#r-qr').innerHTML = MS.qrSvg(signupUrl()); qrDone = true; }
      $('#r-count').textContent = data.angemeldet;
      $('#r-names').innerHTML = data.namen.map(n => `<li>${esc(n)}</li>`).join('');
      $('#r-names').classList.toggle('many', data.namen.length > 24);
    } else if (data.phase === 'laeuft') {
      showPhase('r-laeuft');
      $('#r-alive').textContent = data.im_spiel;
      $('#r-total').textContent = data.gesamt;
      $('#r-kills').textContent = data.morde;
      $('#r-bar').style.width = (100 * data.im_spiel / Math.max(1, data.gesamt)) + '%';
      // anonyme Fun-Facts (vom Server schon verzögert und ohne Namen)
      const live = [];
      if (data.schnellster_min) live.push(`<div><span>⚡ Schnellster Mord</span><b>nach rund ${MS.duration(data.schnellster_min * 60000)}</b></div>`);
      if (data.top_kills > 0) live.push(`<div><span>🔪 Fleißigste Hände</span><b>${data.top_kills} ${data.top_kills === 1 ? 'Mord' : 'Morde'} · wer? Geheim!</b></div>`);
      if (data.mordrate != null && data.morde > 0) live.push(`<div><span>📈 Mordrate</span><b>${String(data.mordrate).replace('.', ',')} pro Stunde</b></div>`);
      $('#r-live-facts').innerHTML = live.join('');
      $('#r-live-facts').hidden = !live.length;
      tick();
    } else {
      showPhase('r-beendet');
      if (phaseChanged) { renderShow(); MS.confetti(); }
    }
  }

  function tick() {
    if (!data || data.phase !== 'laeuft') return;
    const min = Math.max(0, Math.floor((Date.now() + offset - new Date(data.gestartet)) / 60000));
    $('#r-time').textContent = `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
  }

  function renderShow() {
    const r = data.ranking || [], chain = data.kette || [];
    const winner = r.find(x => x.status === 'sieger');
    const top = r.length ? Math.max(...r.map(x => x.kills)) : 0;
    $('#r-winner').innerHTML = winner
      ? `<div class="e">🏆</div><div class="k">Gewinner des Abends</div><div class="n">${esc(winner.name)}</div><div class="s">bis zum Schluss überlebt, mit ${winner.kills} ${winner.kills === 1 ? 'Mord' : 'Morden'}</div>`
      : `<div class="e">🏁</div><div class="k">Spiel beendet</div><div class="n">${top ? esc(r.filter(x => x.kills === top).map(x => x.name).join(' & ')) : 'Frieden auf Erden'}</div><div class="s">${top ? `die meisten Morde: ${top}` : 'niemand wurde ermordet'}</div>`;
    $('#r-ranking').innerHTML = MS.rankingHtml(r);
    $('#r-ranking').classList.toggle('many', r.length > 12);
    $('#r-facts').innerHTML = MS.funFacts(r, chain, data.gestartet, data.beendet || data.jetzt).map(f => `<li>${f}</li>`).join('');
    $('#r-chain').innerHTML = MS.chainHtml(chain);
    $('#r-chain').classList.toggle('many', chain.length > 14);
    const slides = [...document.querySelectorAll('.r-slide')];
    $('#r-dots').innerHTML = slides.map(() => '<span></span>').join('');
    slide = 0; showSlide();
    clearInterval(slideTimer);
    slideTimer = setInterval(() => { slide = (slide + 1) % slides.length; showSlide(); }, SLIDE_MS);
  }
  function showSlide() {
    document.querySelectorAll('.r-slide').forEach((s, i) => s.classList.toggle('on', i === slide));
    document.querySelectorAll('#r-dots span').forEach((s, i) => s.classList.toggle('on', i === slide));
  }

  function nextSpruch() { $('#r-spruch').textContent = SPRUECHE[spruch++ % SPRUECHE.length]; }

  // Bildschirm wach halten (iPad Safari ab iPadOS 16.4) und Vollbild nach einem Tippen
  let lock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) { /* nicht erlaubt */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); refresh(); } });
  $('#r-start').addEventListener('click', async () => {
    await keepAwake();
    const el = document.documentElement;
    try { await (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen && el.webkitRequestFullscreen()); } catch (e) { /* egal */ }
    $('#r-start').hidden = true;
  });
  keepAwake();

  nextSpruch();
  setInterval(nextSpruch, 12000);
  setInterval(tick, 15000);
  setInterval(refresh, POLL_MS);
  refresh();
})();
