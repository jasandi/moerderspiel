(async () => {
  'use strict';
  const { $, esc } = MS;
  MS.snow(30);
  $('#rules').innerHTML = RULES_HTML;

  let game;
  try {
    if (!location.hash || location.hash.length < 10) throw new Error('In diesem Link fehlt dein Auftrag.');
    game = await MS.decodePayload(location.hash);
    if (!game || !Array.isArray(game.n) || typeof game.i !== 'number') throw new Error('Dieser Link ist ungültig.');
  } catch (e) {
    $('#load-error-text').textContent = e.message || 'Dieser Link ist ungültig.';
    $('#load-error').hidden = false;
    return;
  }

  const me = game.i;
  const myName = game.n[me];
  const STORE = `ms:p:${game.g}:${me}`;
  // Spielstand auf diesem Gerät: aktueller Auftrag, Opfer, tot/gewonnen
  const state = Object.assign({ m: game.m, kills: [], dead: false, deathCode: null, won: false }, MS.load(STORE, {}));
  const persist = () => MS.save(STORE, state);

  document.title = `Mörderspiel – ${myName}`;
  $('#party-title').textContent = game.t || 'Frohe Weihnachten!';
  $('#hello').textContent = `Hallo, ${myName}! 🎅`;
  $('#app').hidden = false;

  function render() {
    const [t, w, p] = state.m;
    $('#m-target').textContent = game.n[t];
    $('#m-weapon').textContent = game.w[w];
    $('#m-place').textContent = game.p[p];
    $('#m-sentence').innerHTML =
      `Bring <strong>${esc(game.n[t])}</strong> dazu, <strong>${esc(game.w[w])}</strong> von dir anzunehmen, während ihr beide <strong>${esc(game.p[p])}</strong> seid.`;

    const playing = !state.dead && !state.won;
    $('#win').hidden = !state.won;
    $('#dead').hidden = !state.dead;
    $('#death-code').textContent = state.deathCode || '';
    $('#mission').hidden = !playing;
    $('#kill-card').hidden = !playing;
    $('#die-card').hidden = !playing;

    $('#history-card').hidden = !state.kills.length;
    $('#history').innerHTML = state.kills.map(k => `<li>🗡️ ${esc(k)}</li>`).join('');
    $('#win-kills').textContent = state.kills.length === 1 ? '1 Opfer geht auf dein Konto.' : `${state.kills.length} Opfer gehen auf dein Konto.`;
  }

  // Auftrag auf- und zudecken
  const showMission = on => { $('#cover').hidden = on; $('#mission-body').hidden = !on; };
  $('#reveal').addEventListener('click', () => showMission(true));
  $('#hide').addEventListener('click', () => showMission(false));
  // Beim Wechsel in eine andere App wieder verstecken
  document.addEventListener('visibilitychange', () => { if (document.hidden) showMission(false); });

  // Code eines Opfers (oder Notfall-Code der Spielleitung) eingeben
  const msg = $('#code-msg');
  function say(text, ok) {
    msg.className = ok ? 'ok' : 'error';
    msg.textContent = text;
    msg.hidden = false;
  }
  $('#kill-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = $('#code-input').value;
    if (MS.normalizeCode(input).length !== 8) return say('Ein Code hat 8 Zeichen, z. B. K7QM-3XPA.');

    const victim = state.m[0];
    const next = MS.readKillCode(game.g, victim, input);
    if (next) {
      state.kills.push(game.n[victim]);
      if (next[0] === me) {
        state.won = true;
        persist(); render();
        MS.confetti();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      state.m = next;
      persist(); render();
      $('#code-input').value = '';
      showMission(false);
      say(`🎉 ${game.n[victim]} ist erledigt! Dein neuer Auftrag wartet oben.`, true);
      MS.confetti();
      return;
    }

    const restored = MS.readRestoreCode(game.g, me, input);
    if (restored) {
      state.m = restored;
      persist(); render();
      $('#code-input').value = '';
      showMission(false);
      return say('🛟 Spielstand wiederhergestellt. Dein Auftrag ist wieder aktuell.', true);
    }

    say(`Dieser Code passt nicht zu deinem Ziel ${game.n[victim]}. Vertippt? Versuch es noch einmal.`);
  });

  // Ermordet werden
  $('#die').addEventListener('click', () => {
    if (!confirm('Wurdest du wirklich ermordet? Danach bist du raus und siehst den Code für deinen Mörder.')) return;
    state.dead = true;
    state.deathCode = MS.killCode(game.g, me, state.m);
    persist(); render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  persist();
  render();
})();
