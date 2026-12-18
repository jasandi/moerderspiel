// Cockpit der Spielleitung: Spiel anlegen, Anmeldung live, Mörder zuteilen,
// Überblick während des Spiels (ohne zu verraten, wer wen jagt) und Abschluss.
(() => {
  'use strict';
  const { $, esc } = MS;
  const SESSION = 'ms:cockpit';
  const POLL_MS = 3000;

  let session = MS.load(SESSION);  // { runde, token }
  let data = null;                  // letzter Stand vom Server
  let timer = null;
  let lastPhase = null;

  const show = (box, msg) => { box.textContent = msg || ''; box.hidden = !msg; };
  const signupUrl = () => { const u = new URL('spiel.html', location.href); u.search = ''; u.hash = session.runde; return u.href; };
  const sections = ['start', 'phase-anmeldung', 'phase-laeuft', 'phase-beendet'];
  const showSection = id => sections.forEach(s => { $('#' + s).hidden = s !== id; });

  $('#motto').textContent = MS.motto();
  $('#c-title').value = MS.motto('');
  $('#rules').innerHTML = RULES_HTML;
  MS.snow();

  if (!SB.enabled) { $('#not-configured').hidden = false; return; }

  // ---------- Anlegen / Einloggen / Abmelden ----------
  function setSession(s) {
    session = s;
    if (s) MS.save(SESSION, s); else MS.forget(SESSION);
    data = null; lastPhase = null;
    refresh();
  }
  $('#create-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    try {
      const r = await SB.rundeAnlegen($('#c-pass').value, $('#c-title').value.trim());
      show($('#create-error'), '');
      setSession({ runde: r.runde, token: r.token });
    } catch (err) { show($('#create-error'), err.message); }
    btn.disabled = false;
  });
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    try {
      const r = await SB.adminLogin($('#l-pass').value);
      show($('#login-error'), '');
      setSession({ runde: r.runde, token: r.token });
    } catch (err) { show($('#login-error'), err.message); }
    btn.disabled = false;
  });
  $('#logout').addEventListener('click', () => {
    if (confirm('Abmelden? Mit dem Admin-Passwort kommst du jederzeit wieder rein.')) setSession(null);
  });
  $('#new-game').addEventListener('click', () => {
    if (confirm('Ein ganz neues Spiel anlegen? Dieses Spiel bleibt gespeichert, du landest aber wieder auf der Startseite.')) setSession(null);
  });

  // ---------- Daten holen ----------
  async function refresh() {
    clearTimeout(timer);
    if (!session) { render(); return; }
    try {
      data = await SB.cockpit(session);
      $('#live-dot').classList.remove('off');
    } catch (err) {
      if (err.code === 'kein_zugriff') { setSession(null); return; }
      $('#live-dot').classList.add('off');
    }
    render();
    timer = setTimeout(refresh, POLL_MS);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && session) refresh(); });

  // ---------- Darstellung ----------
  function render() {
    $('#logout').hidden = !session;
    $('#rules-card').hidden = !session;
    if (!session) { showSection('start'); return; }
    if (!data) return;
    $('#motto').textContent = MS.motto(data.titel);
    showSection('phase-' + data.phase);
    if (data.phase === 'anmeldung') renderSignup();
    if (data.phase === 'laeuft') renderRunning();
    if (data.phase === 'beendet') renderEnd();
    if (lastPhase && lastPhase !== data.phase && data.phase === 'beendet') MS.confetti();
    lastPhase = data.phase;
  }

  // Vor dem Spiel
  let qrFor = null;
  function renderSignup() {
    const gs = data.gaeste;
    $('#a-count').textContent = gs.length;
    if (qrFor !== session.runde) { $('#signup-qr').innerHTML = MS.qrSvg(signupUrl()); qrFor = session.runde; }
    $('#a-list').innerHTML = gs.length
      ? gs.map(g => `<li><span class="name">🎄 ${esc(g.name)}</span><button class="btn small ghost" data-remove="${esc(g.id)}" type="button" aria-label="${esc(g.name)} entfernen">✕</button></li>`).join('')
      : '<li class="muted">Noch niemand da. Zeig den QR-Code herum!</li>';
    // Hinweis bei gleichen Vornamen (gleiche Namen sind ausgeschlossen)
    const firsts = {};
    gs.forEach(g => { const f = g.name.split(' ')[0].toLowerCase(); firsts[f] = (firsts[f] || 0) + 1; });
    const twins = Object.entries(firsts).filter(([, n]) => n > 1).map(([f]) => f.charAt(0).toUpperCase() + f.slice(1));
    show($('#a-warn'), twins.length ? `Achtung, Vorname mehrfach: ${twins.join(', ')}. Die Gäste erkennen sich am Buchstaben vom Nachnamen.` : '');
    const missing = Math.max(0, 3 - gs.length);
    $('#start-game').disabled = missing > 0;
    $('#start-hint').textContent = missing
      ? `Noch ${missing} ${missing === 1 ? 'Gast' : 'Gäste'} bis zum Start.`
      : 'Danach ist die Anmeldung zu und jeder sieht sein Ziel auf dem Handy.';
  }
  $('#a-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const g = data.gaeste.find(x => x.id === b.dataset.remove);
    if (!g || !confirm(`${g.name} von der Gästeliste nehmen?`)) return;
    try { await SB.gastEntfernen(session, g.id); } catch (err) { show($('#a-error'), err.message); }
    refresh();
  });
  $('#start-game').addEventListener('click', async e => {
    if (!confirm(`Jetzt die Mörder zuteilen? ${data.gaeste.length} Gäste sind dabei. Danach kann sich niemand mehr anmelden.`)) return;
    e.target.disabled = true;
    try { await SB.spielStarten(session); show($('#a-error'), ''); window.scrollTo({ top: 0 }); }
    catch (err) { show($('#a-error'), err.message); }
    refresh();
  });
  $('#signup-big').addEventListener('click', () => {
    $('#qr-title').textContent = MS.motto(data && data.titel);
    $('#qr-box').innerHTML = MS.qrSvg(signupUrl());
    $('#qr-modal').hidden = false;
  });
  $('#qr-close').addEventListener('click', () => { $('#qr-modal').hidden = true; });
  $('#qr-modal').addEventListener('click', e => { if (e.target.id === 'qr-modal') $('#qr-modal').hidden = true; });
  $('#signup-copy').addEventListener('click', async e => {
    if (await MS.copy(signupUrl())) { e.target.textContent = '✓ Kopiert'; setTimeout(() => { e.target.textContent = 'Link kopieren'; }, 1500); }
  });

  // Während des Spiels
  function renderRunning() {
    const gs = data.gaeste.filter(g => g.status !== 'dabei');
    const alive = gs.filter(g => g.status === 'lebt' || g.status === 'sieger');
    const out = gs.filter(g => g.status === 'tot' || g.status === 'gegangen')
      .sort((a, b) => new Date(b.raus_um) - new Date(a.raus_um));
    const gone = out.filter(g => g.status === 'gegangen').length;
    const now = new Date(data.jetzt).getTime(); // Serverzeit, damit falsche Handy-Uhren egal sind
    $('#l-alive').textContent = alive.length;
    $('#l-total').textContent = gs.length;
    $('#l-bar').style.width = gs.length ? `${Math.round(100 * out.length / gs.length)}%` : '0%';
    $('#l-kills').textContent = data.morde;
    $('#l-gone').textContent = gone;
    $('#l-time').textContent = MS.duration(now - new Date(data.gestartet));
    $('#l-last').textContent = data.letzter_mord ? MS.clock(data.letzter_mord) : '–';
    $('#l-alive-list').innerHTML = alive.map(g =>
      `<li><span class="name">💚 ${esc(g.name)}</span><button class="btn small ghost" data-left="${esc(g.id)}" type="button" title="Hat die Party verlassen">🚪 gegangen</button></li>`).join('');
    $('#l-out-list').innerHTML = out.length
      ? out.map(g => `<li><span class="name">${g.status === 'gegangen' ? '🚪' : '💀'} ${esc(g.name)}</span><span class="muted small">${g.status === 'gegangen' ? 'gegangen' : 'ermordet'} · ${MS.clock(g.raus_um)}</span></li>`).join('')
      : '<li class="muted">Noch niemand. Ruhe vor dem Sturm …</li>';
  }
  $('#l-alive-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-left]');
    if (!b) return;
    const g = data.gaeste.find(x => x.id === b.dataset.left);
    if (!g || !confirm(`${g.name} hat die Party verlassen?\n\n${g.name} scheidet ohne Mord aus. Wer ${g.name} gejagt hat, bekommt automatisch das Ziel von ${g.name}.`)) return;
    try { await SB.adminGegangen(session, g.id); show($('#l-error'), ''); }
    catch (err) { show($('#l-error'), err.message); }
    refresh();
  });
  $('#end-game').addEventListener('click', async () => {
    if (!confirm('Spiel jetzt beenden? Dann gewinnt, wer die meisten Morde hat, und alle sehen den Endstand.')) return;
    try { await SB.spielBeenden(session); } catch (err) { show($('#l-error'), err.message); }
    refresh();
  });
  async function backToSignup() {
    if (!confirm('Zurück zur Anmeldung? Alle Aufträge und Morde verfallen. Danach kannst du Nachzügler aufnehmen und neu zuteilen.')) return;
    try { await SB.zurAnmeldung(session); } catch (err) { alert(err.message); }
    refresh();
  }
  $('#back-to-signup').addEventListener('click', backToSignup);
  $('#delete-all').addEventListener('click', async () => {
    if (!confirm('Wirklich alle Daten dieses Spiels löschen? Namen, Passwörter, Ranking und Mordkette sind danach unwiderruflich weg.')) return;
    try { await SB.rundeLoeschen(session); setSession(null); alert('Alle Daten dieses Spiels sind gelöscht.'); }
    catch (err) { alert(err.message); }
  });
  $('#again').addEventListener('click', backToSignup);

  // Nach dem Spiel
  function renderEnd() {
    const r = data.ranking || [];
    const chain = data.kette || [];
    const winner = r.find(x => x.status === 'sieger');
    const best = r.slice().sort((a, b) => b.kills - a.kills)[0];
    $('#e-winner').innerHTML = winner
      ? `<span class="emoji">🏆</span><h2>${esc(winner.name)} gewinnt!</h2><p>Bis zum Schluss überlebt, mit ${winner.kills} ${winner.kills === 1 ? 'Mord' : 'Morden'}.</p>`
      : `<span class="emoji">🏁</span><h2>Spiel beendet</h2><p>${best && best.kills ? `Die meisten Morde: <strong>${esc(r.filter(x => x.kills === best.kills).map(x => x.name).join(', '))}</strong> mit ${best.kills}.` : 'Niemand wurde ermordet. Was für eine friedliche Party!'}</p>`;
    $('#e-ranking').innerHTML = MS.rankingHtml(r);
    $('#e-facts').innerHTML = facts(r, chain).map(f => `<li>${f}</li>`).join('');
    $('#e-chain').innerHTML = chain.length
      ? chain.map(e => e.art === 'mord'
        ? `<li><span class="time">${MS.clock(e.zeit)}</span> <strong>${esc(e.taeter)}</strong> 🔪 ${esc(e.opfer)}</li>`
        : `<li><span class="time">${MS.clock(e.zeit)}</span> 🚪 ${esc(e.opfer)} ist nach Hause gegangen</li>`).join('')
      : '<li class="muted">Keine Ereignisse.</li>';
  }

  function facts(ranking, chain) {
    const out = [];
    const start = new Date(data.gestartet), end = new Date(data.beendet || data.jetzt);
    const kills = chain.filter(e => e.art === 'mord');
    out.push(`⏱️ Spieldauer: <strong>${MS.duration(end - start)}</strong>, ${kills.length} ${kills.length === 1 ? 'Mord' : 'Morde'}, ${ranking.length} Gäste.`);
    if (kills.length) {
      const f = kills[0];
      out.push(`⚡ Schnellster Mord: <strong>${esc(f.taeter)}</strong> erwischte ${esc(f.opfer)} nach nur ${MS.duration(new Date(f.zeit) - start)}.`);
      const top = Math.max(...ranking.map(r => r.kills));
      const killers = ranking.filter(r => r.kills === top).map(r => esc(r.name));
      out.push(`🔪 Fleißigste Hände: <strong>${killers.join(', ')}</strong> mit ${top} ${top === 1 ? 'Mord' : 'Morden'}.`);
      // längste Pause zwischen zwei Morden
      let gap = 0, gapAt = null;
      for (let i = 1; i < kills.length; i++) {
        const d = new Date(kills[i].zeit) - new Date(kills[i - 1].zeit);
        if (d > gap) { gap = d; gapAt = kills[i - 1].zeit; }
      }
      if (gap >= 60000) out.push(`😴 Längste Ruhepause: ${MS.duration(gap)} ab ${MS.clock(gapAt)} Uhr.`);
      const rate = kills.length / Math.max(1 / 60, (end - start) / 3600000);
      if (end - start > 15 * 60000) out.push(`📈 Mordrate: ${rate.toFixed(1).replace('.', ',')} Morde pro Stunde.`);
    }
    // am längsten überlebt (ohne Sieger): wer zuletzt rausflog
    const lastOut = chain.filter(e => e.art === 'mord').slice(-1)[0];
    if (lastOut) out.push(`🛡️ Am längsten durchgehalten (ohne Sieg): <strong>${esc(lastOut.opfer)}</strong>, raus um ${MS.clock(lastOut.zeit)} Uhr.`);
    const survivors = ranking.filter(r => r.status === 'lebt').length;
    if (survivors) out.push(`💚 ${survivors} ${survivors === 1 ? 'Gast hat' : 'Gäste haben'} bis zum Schluss überlebt.`);
    const gone = chain.filter(e => e.art === 'gegangen').length;
    if (gone) out.push(`🚪 ${gone} ${gone === 1 ? 'Gast ist' : 'Gäste sind'} vorher nach Hause gegangen.`);
    return out;
  }

  refresh();
})();
