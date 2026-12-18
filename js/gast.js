// Gäste-App: anmelden, warten, Ziel sehen, PIN eingeben, ermordet werden,
// nach Hause gehen, Endstand. Der Spielstand liegt in Supabase.
(async () => {
  'use strict';
  const { $, esc } = MS;
  const POLL_MS = 4000;
  MS.snow(30);
  $('#rules').innerHTML = RULES_HTML;
  $('#motto').textContent = MS.motto();

  const runde = location.hash.replace(/^#/, '').trim();
  const STORE = `ms:gast:${runde}`;
  // Spielleitung spielt mit: unauffälliger Link zurück ins Cockpit, nur auf ihrem eigenen Gerät
  const admin = MS.load('ms:cockpit');
  if (admin && admin.runde === runde) $('#to-cockpit-wrap').hidden = false;
  let me = MS.load(STORE);   // { id, token, name }
  let st = null;              // letzter Stand vom Server
  let timer = null;
  let pinShown = false;
  let lastTarget = null;

  const views = ['v-signup', 'v-wait', 'v-play', 'v-out', 'v-end'];
  const showView = id => views.forEach(v => { $('#' + v).hidden = v !== id; });
  const msg = (box, text, ok) => { box.className = ok ? 'ok' : 'error'; box.textContent = text || ''; box.hidden = !text; };
  const fail = text => { $('#load-error-text').textContent = text; $('#load-error').hidden = false; showView(null); };

  if (!SB.enabled) return fail('Das Spiel ist noch nicht eingerichtet.');
  if (!/^[0-9a-f-]{36}$/i.test(runde)) return fail('Dieser Link ist unvollständig. Bitte den QR-Code der Spielleitung scannen.');

  // ---------- Anmelden ----------
  const first = $('#first'), initial = $('#initial');
  initial.addEventListener('input', () => { initial.value = initial.value.replace(/[^A-Za-zÄÖÜäöü]/g, '').slice(0, 1).toUpperCase(); });

  async function showSignup(errorText) {
    me = null; MS.forget(STORE); stopPolling();
    $('#switch').hidden = true; $('#go-home').hidden = true;
    showView('v-signup');
    if (errorText) msg($('#signup-error'), errorText);
    try {
      const info = await SB.rundeInfo(runde);
      if (!info) return fail('Dieses Spiel gibt es nicht (mehr). Bitte den QR-Code der Spielleitung nochmal scannen.');
      $('#motto').textContent = MS.motto(info.titel);
      if (info.phase !== 'anmeldung') {
        $('#signup-title').textContent = '🔑 Wieder einloggen';
        $('#signup-intro').innerHTML = 'Das Spiel läuft schon. <strong>Schon angemeldet?</strong> Dann mit demselben Namen und Passwort wieder rein.';
        $('#signup-btn').textContent = 'Einloggen';
      }
    } catch (e) { msg($('#signup-error'), e.message); }
  }

  $('#signup-form').addEventListener('submit', async e => {
    e.preventDefault();
    const box = $('#signup-error');
    const f = first.value.trim().replace(/\s+/g, ' ');
    const i = initial.value.trim().toUpperCase();
    const pw = $('#pass').value;
    if (!f) return msg(box, 'Bitte gib deinen Vornamen ein.');
    if (!/^[A-ZÄÖÜ]$/.test(i)) return msg(box, 'Bitte den ersten Buchstaben deines Nachnamens eintragen.');
    if (pw.length < 4) return msg(box, 'Das Passwort braucht mindestens 4 Zeichen.');
    const name = `${f.charAt(0).toUpperCase()}${f.slice(1)} ${i}`;
    const btn = e.submitter; btn.disabled = true;
    try {
      const r = await SB.anmelden(runde, name, pw);
      me = { id: r.id, token: r.token, name: r.name };
      MS.save(STORE, me);
      msg(box, '');
      startPolling();
    } catch (err) { msg(box, err.message); }
    btn.disabled = false;
  });

  $('#switch').addEventListener('click', () => {
    if (confirm('Abmelden? Mit deinem Namen und Passwort kommst du jederzeit wieder rein.')) showSignup();
  });

  // ---------- Stand holen ----------
  async function check() {
    if (!me) return;
    try {
      const s = await SB.meinStatus(me);
      if (!s) return showSignup('Du bist auf diesem Handy nicht mehr angemeldet (oder die Spielleitung hat dich entfernt). Bitte nochmal einloggen.');
      st = s;
      render();
    } catch (err) {
      $('#play-stats').textContent = '⚠️ ' + err.message;
    }
  }
  function startPolling() { stopPolling(); check(); timer = setInterval(check, POLL_MS); }
  function stopPolling() { if (timer) clearInterval(timer); timer = null; }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hideMission();
    else if (me) check();
  });

  // ---------- Darstellung ----------
  function render() {
    $('#motto').textContent = MS.motto(st.titel);
    $('#switch').hidden = false;
    $('#go-home').hidden = !(st.phase === 'laeuft' && st.status === 'lebt');

    if (st.phase === 'anmeldung') {
      $('#wait-hello').textContent = `Du bist dabei, ${st.name}! 🎅`;
      pinShown = false; lastTarget = null;
      return showView('v-wait');
    }
    if (st.phase === 'beendet') return renderEnd();

    if (st.status === 'lebt') {
      showView('v-play');
      $('#me-name').textContent = st.name;
      if (st.ziel !== lastTarget) {
        if (lastTarget) hideMission();
        lastTarget = st.ziel;
      }
      $('#m-target').textContent = st.ziel;
      $('#m-target2').textContent = st.ziel;
      $('#notice').hidden = !st.hinweis;
      $('#notice-text').textContent = st.hinweis ? `🚪 ${st.hinweis}` : '';
      $('#die-ask').hidden = pinShown;
      $('#die-pin').hidden = !pinShown;
      $('#my-pin').textContent = st.pin || '';
      $('#play-stats').textContent = `Noch ${st.lebend} von ${st.gesamt} im Spiel · deine Morde: ${st.kills}`;
      return;
    }
    // raus
    showView('v-out');
    const k = st.kills === 1 ? '1 Mord' : `${st.kills} Morde`;
    $('#out-card').innerHTML = st.status === 'gegangen'
      ? `<span class="emoji">🏠</span><h2>Gute Heimfahrt, ${esc(st.name)}!</h2><p>Du bist ausgestiegen. Danke fürs Mitspielen! Auf deinem Konto: ${k}.</p>`
      : `<span class="emoji">💀</span><h2>Du wurdest ermordet</h2><p>Mund halten und weiterfeiern. 🍷 Auf deinem Konto: ${k}.</p><p class="muted small">Noch ${st.lebend} von ${st.gesamt} im Spiel. Den Endstand siehst du hier, sobald das Spiel vorbei ist.</p>`;
  }

  let endShown = false;
  function renderEnd() {
    showView('v-end');
    const won = st.status === 'sieger';
    const k = st.kills === 1 ? '1 Mord' : `${st.kills} Morde`;
    $('#end-card').innerHTML = won
      ? `<span class="emoji">🏆</span><h2>Du hast gewonnen!</h2><p>Bis zum Schluss überlebt. Frohe Weihnachten, Meistermörder! (${k})</p>`
      : `<span class="emoji">🏁</span><h2>Das Spiel ist vorbei</h2><p>Du: ${k}. Hier ist der Endstand:</p>`;
    const ranking = st.ranking || [], chain = st.kette || [];
    const end = st.beendet || st.jetzt;
    $('#end-me').innerHTML = myStats(ranking, chain, end).map(f => `<li>${f}</li>`).join('');
    $('#end-ranking').innerHTML = MS.rankingHtml(ranking);
    $('#end-facts').innerHTML = MS.funFacts(ranking, chain, st.gestartet, end).map(f => `<li>${f}</li>`).join('');
    $('#end-chain').innerHTML = MS.chainHtml(chain);
    if (!endShown) { endShown = true; if (won) MS.confetti(); }
  }

  // Persönliche Statistik am Spielende
  function myStats(ranking, chain, end) {
    const out = [], me = st.name;
    const victims = chain.filter(e => e.art === 'mord' && e.taeter === me);
    const idx = ranking.findIndex(r => r.name === me);
    if (idx >= 0) {
      const mine = ranking[idx];
      const place = ranking.findIndex(r => (r.status === 'sieger') === (mine.status === 'sieger') && r.kills === mine.kills) + 1;
      out.push(`🏅 Platz <strong>${place}</strong> von ${ranking.length}.`);
    }
    out.push(victims.length
      ? `🔪 Deine Opfer (${victims.length}): <strong>${victims.map(v => esc(v.opfer)).join(', ')}</strong>.`
      : '🔪 Du hast niemanden erwischt. Vielleicht nächstes Jahr!');
    if (victims.length) out.push(`⚡ Dein erster Mord: nach ${MS.duration(new Date(victims[0].zeit) - new Date(st.gestartet))}, an ${esc(victims[0].opfer)}.`);
    const death = chain.find(e => e.art === 'mord' && e.opfer === me);
    const left = chain.find(e => e.art === 'gegangen' && e.opfer === me);
    if (death) out.push(`💀 Erwischt hat dich <strong>${esc(death.taeter)}</strong>, um ${MS.clock(death.zeit)} Uhr.`);
    else if (left) out.push(`🚪 Du bist um ${MS.clock(left.zeit)} Uhr nach Hause gegangen.`);
    else out.push('💚 Dich hat niemand erwischt!');
    const outAt = st.raus_um || (death && death.zeit) || (left && left.zeit) || end;
    out.push(`⏱️ Im Spiel warst du <strong>${MS.duration(new Date(outAt) - new Date(st.gestartet))}</strong>.`);
    return out;
  }

  // ---------- Ziel auf- und zudecken ----------
  function hideMission() { $('#cover').hidden = false; $('#mission-body').hidden = true; }
  $('#reveal').addEventListener('click', () => { $('#cover').hidden = true; $('#mission-body').hidden = false; });
  $('#hide').addEventListener('click', hideMission);

  $('#notice-ok').addEventListener('click', async () => {
    $('#notice').hidden = true;
    try { await SB.hinweisGelesen(me); } catch (e) { /* egal */ }
  });

  // ---------- PIN eingeben (Mord) ----------
  $('#kill-form').addEventListener('submit', async e => {
    e.preventDefault();
    const box = $('#kill-msg');
    const pin = $('#pin-input').value.replace(/[oO]/g, '0').replace(/\D/g, '');
    if (pin.length !== 4) return msg(box, 'Die PIN hat 4 Ziffern.');
    const btn = e.submitter; btn.disabled = true;
    try {
      const r = await SB.mord(me, pin);
      if (r.ergebnis === 'falsch') {
        msg(box, r.gesperrt
          ? 'Falsche PIN. Nach 3 Fehlversuchen musst du eine Minute warten.'
          : `Diese PIN passt nicht zu deinem Ziel ${r.ziel}. Vertippt? Versuch es noch einmal.`);
      } else {
        $('#pin-input').value = '';
        hideMission();
        await check();
        if (r.ergebnis === 'sieg') { msg(box, ''); window.scrollTo({ top: 0, behavior: 'smooth' }); }
        else msg(box, `🎉 ${r.opfer} ist erledigt! Dein neues Ziel wartet oben.`, true);
        if (navigator.vibrate) navigator.vibrate(150);
        MS.confetti();
      }
    } catch (err) { msg(box, err.message); }
    btn.disabled = false;
  });

  // ---------- Ermordet werden ----------
  $('#die').addEventListener('click', () => {
    if (!confirm('Wurdest du wirklich ermordet? Dann zeig deinem Mörder jetzt deine PIN.')) return;
    pinShown = true;
    render();
    $('#die-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('#die-cancel').addEventListener('click', () => { pinShown = false; render(); });

  // ---------- Nach Hause gehen ----------
  $('#go-home').addEventListener('click', async () => {
    if (!confirm('Gehst du nach Hause? Dann bist du raus (ohne ermordet zu werden), und wer dich gejagt hat, bekommt dein Ziel.')) return;
    try { await SB.ichGehe(me); await check(); window.scrollTo({ top: 0 }); }
    catch (err) { alert(err.message); }
  });

  if (me) startPolling(); else showSignup();
})();
