(() => {
  'use strict';
  const { $, esc } = MS;
  const STORE = 'ms:gm';
  const LISTS = 'ms:gm:lists';

  const DEFAULT_WEAPONS = [
    'eine Zuckerstange', 'einen Lebkuchen', 'eine Christbaumkugel', 'ein Stück Lametta',
    'einen Glühweinbecher', 'eine Mandarine', 'einen Zimtstern', 'eine Walnuss',
    'einen Tannenzapfen', 'eine Weihnachtskarte', 'einen Strohstern', 'ein Glöckchen',
    'ein Teelicht', 'einen Schoko-Weihnachtsmann', 'eine Serviette', 'einen Bierdeckel',
    'einen Teelöffel', 'einen Korken', 'ein Plätzchen', 'eine Haarklammer',
    'ein Geschenkband', 'eine Nuss', 'einen Kugelschreiber', 'ein Feuerzeug',
    'eine Spielkarte', 'einen Strohhalm', 'eine Weihnachtsmütze', 'ein Bonbon',
  ];
  const DEFAULT_PLACES = [
    'in der Küche', 'im Flur', 'auf dem Balkon', 'am Weihnachtsbaum', 'am Buffet',
    'neben dem Kühlschrank', 'auf dem Sofa', 'an der Garderobe', 'am Fenster',
    'an der Bar', 'an der Haustür', 'am Esstisch', 'neben der Musikbox',
    'unter dem Mistelzweig', 'neben dem Geschenketisch', 'am Bücherregal',
  ];

  const el = {
    title: $('#title'), names: $('#names'), weapons: $('#weapons'), places: $('#places'),
    nameCount: $('#name-count'), weaponCount: $('#weapon-count'), placeCount: $('#place-count'),
    setup: $('#setup'), game: $('#game'), err: $('#setup-error'),
    list: $('#player-list'), overview: $('#overview'), gameTitle: $('#game-title'),
    modal: $('#qr-modal'), qrName: $('#qr-name'), qrBox: $('#qr-box'),
    rPlayer: $('#r-player'), rTarget: $('#r-target'), rWeapon: $('#r-weapon'), rPlace: $('#r-place'), rCode: $('#r-code'),
  };

  let game = MS.load(STORE);
  let current = -1; // Index des Gastes in der QR-Anzeige

  const lines = ta => ta.value.split('\n').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);

  // ---------- Einrichten ----------
  function initLists() {
    const saved = MS.load(LISTS);
    el.weapons.value = (saved && saved.weapons || DEFAULT_WEAPONS).join('\n');
    el.places.value = (saved && saved.places || DEFAULT_PLACES).join('\n');
    if (saved && saved.names) el.names.value = saved.names.join('\n');
    if (saved && saved.title) el.title.value = saved.title;
    updateCounts();
  }
  function saveLists() {
    MS.save(LISTS, { title: el.title.value.trim(), names: lines(el.names), weapons: lines(el.weapons), places: lines(el.places) });
  }
  function updateCounts() {
    el.nameCount.textContent = lines(el.names).length;
    el.weaponCount.textContent = lines(el.weapons).length;
    el.placeCount.textContent = lines(el.places).length;
  }
  [el.title, el.names, el.weapons, el.places].forEach(t => t.addEventListener('input', () => { updateCounts(); saveLists(); }));
  $('#reset-lists').addEventListener('click', () => {
    el.weapons.value = DEFAULT_WEAPONS.join('\n');
    el.places.value = DEFAULT_PLACES.join('\n');
    updateCounts(); saveLists();
  });

  // n Einträge zufällig ziehen; nur wenn die Liste zu kurz ist, wiederholt sich etwas
  function pick(list, n) {
    let out = [];
    while (out.length < n) out = out.concat(MS.shuffle(list));
    return out.slice(0, n);
  }

  function showError(msg) {
    el.err.textContent = msg;
    el.err.hidden = !msg;
    if (msg) el.err.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function draw() {
    const names = lines(el.names);
    const weapons = lines(el.weapons);
    const places = lines(el.places);
    if (names.length < 3) return showError('Bitte mindestens 3 Gäste eintragen.');
    if (names.length > MS.MAX_PLAYERS) return showError(`Höchstens ${MS.MAX_PLAYERS} Gäste.`);
    const seen = new Set();
    for (const n of names) {
      const k = n.toLowerCase();
      if (seen.has(k)) return showError(`„${n}“ steht doppelt in der Liste. Bitte die Namen unterscheidbar machen.`);
      seen.add(k);
    }
    if (!weapons.length) return showError('Bitte mindestens einen Gegenstand eintragen.');
    if (!places.length) return showError('Bitte mindestens einen Ort eintragen.');
    showError('');

    const n = names.length;
    // Eine einzige Kette durch alle Gäste: jeder jagt den Nächsten im Kreis.
    const order = MS.shuffle([...Array(n).keys()]);
    const targets = new Array(n);
    order.forEach((p, k) => { targets[p] = order[(k + 1) % n]; });

    const g = {
      key: MS.b64u(MS.randomBytes(9)),
      title: el.title.value.trim(),
      names, targets,
      weapons: pick(weapons, n), // weapons[i] ist der Startgegenstand von Gast i
      places: pick(places, n),
      links: [], handedOut: [],
      created: Date.now(),
    };
    const base = new URL('spiel.html', location.href);
    base.hash = ''; base.search = '';
    for (let i = 0; i < n; i++) {
      const payload = { g: g.key, t: g.title, i, n: g.names, w: g.weapons, p: g.places, m: [targets[i], i, i] };
      g.links.push(base.href + '#' + await MS.encodePayload(payload));
      g.handedOut.push(false);
    }
    game = g;
    MS.save(STORE, game);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  $('#draw').addEventListener('click', () => {
    if (game && !confirm('Es gibt schon eine Auslosung. Wirklich neu auslosen? Die alten Links funktionieren dann nicht mehr zusammen mit den neuen.')) return;
    draw().catch(e => showError('Fehler beim Auslosen: ' + e.message));
  });

  $('#new-game').addEventListener('click', () => {
    if (!confirm('Neues Spiel starten? Die aktuelle Auslosung wird auf diesem Gerät gelöscht. Bereits verteilte Links funktionieren weiter, passen aber nicht zu einer neuen Auslosung.')) return;
    game = null;
    localStorage.removeItem(STORE);
    render();
  });

  // ---------- Verteilen ----------
  function render() {
    el.setup.hidden = !!game;
    el.game.hidden = !game;
    if (!game) return;
    el.gameTitle.textContent = game.title ? `Aufträge verteilen – ${game.title}` : 'Aufträge verteilen';

    el.list.innerHTML = game.names.map((name, i) => `
      <li>
        <span class="name">${esc(name)} ${game.handedOut[i] ? '<span class="done">✓ verteilt</span>' : ''}</span>
        <button class="btn small" data-qr="${i}" type="button">QR-Code</button>
        <button class="btn small ghost" data-share="${i}" type="button">${navigator.share ? 'Teilen' : 'Link kopieren'}</button>
      </li>`).join('');

    el.overview.innerHTML = '<tr><th>Gast</th><th>Ziel</th><th>Gegenstand / Ort</th></tr>' +
      game.names.map((name, i) => `<tr><td>${esc(name)}</td><td>${esc(game.names[game.targets[i]])}</td><td>${esc(game.weapons[i])}<br><span class="muted">${esc(game.places[i])}</span></td></tr>`).join('');

    const opts = arr => arr.map((v, i) => `<option value="${i}">${esc(v)}</option>`).join('');
    el.rPlayer.innerHTML = opts(game.names);
    el.rTarget.innerHTML = opts(game.names);
    el.rWeapon.innerHTML = opts(game.weapons);
    el.rPlace.innerHTML = opts(game.places);
    el.rPlayer.onchange = () => {
      const i = +el.rPlayer.value;
      el.rTarget.value = game.targets[i]; el.rWeapon.value = i; el.rPlace.value = i;
      updateRestore();
    };
    [el.rTarget, el.rWeapon, el.rPlace].forEach(s => { s.onchange = updateRestore; });
    el.rPlayer.onchange();

    $('#rules').innerHTML = RULES_HTML;
    renderPrint();
  }

  function updateRestore() {
    const p = +el.rPlayer.value, t = +el.rTarget.value;
    if (p === t) { el.rCode.textContent = 'Ziel ≠ Gast wählen'; return; }
    el.rCode.textContent = MS.restoreCode(game.key, p, [t, +el.rWeapon.value, +el.rPlace.value]);
  }

  function qrSvg(text) {
    const qr = qrcode(0, 'L');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  }

  function markHandedOut(i) {
    game.handedOut[i] = true;
    MS.save(STORE, game);
    render();
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) { prompt('Link kopieren:', text); return false; }
  }

  el.list.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.qr !== undefined) {
      current = +b.dataset.qr;
      el.qrName.textContent = game.names[current];
      el.qrBox.innerHTML = qrSvg(game.links[current]);
      el.modal.hidden = false;
    } else if (b.dataset.share !== undefined) {
      const i = +b.dataset.share;
      const text = `🎄 Dein geheimer Auftrag fürs Mörderspiel, ${game.names[i]}. Nicht weitergeben!`;
      if (navigator.share) {
        try { await navigator.share({ title: 'Mörderspiel', text, url: game.links[i] }); markHandedOut(i); }
        catch (err) { /* abgebrochen */ }
      } else if (await copy(game.links[i])) {
        b.textContent = '✓ Kopiert';
        setTimeout(() => markHandedOut(i), 900);
      }
    }
  });

  $('#qr-done').addEventListener('click', () => { el.modal.hidden = true; markHandedOut(current); });
  $('#qr-copy').addEventListener('click', async e => {
    if (await copy(game.links[current])) e.target.textContent = '✓ Kopiert';
    setTimeout(() => { e.target.textContent = 'Link kopieren'; }, 1500);
  });
  el.modal.addEventListener('click', e => { if (e.target === el.modal) el.modal.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') el.modal.hidden = true; });

  function renderPrint() {
    $('#print-area').innerHTML = '<div class="print-grid">' + game.names.map((name, i) => `
      <div class="print-card">
        <h3>🎄 ${esc(name)}</h3>
        <div class="qr">${qrSvg(game.links[i])}</div>
        <p>Scannen und deinen geheimen Auftrag lesen. Nicht herzeigen!</p>
      </div>`).join('') + '</div>';
  }
  $('#print').addEventListener('click', () => window.print());

  initLists();
  render();
  MS.snow();
})();
