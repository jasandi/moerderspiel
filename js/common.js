/*
 * Mörderspiel – gemeinsame Hilfsfunktionen für Spielleiter- und Gastseite.
 *
 * Alles läuft im Browser, ohne Server. Der Auftrag eines Gastes steckt
 * verschleiert im Link (hinter dem #, wird also nie an einen Server
 * geschickt). Wer den Quelltext liest, kann das entschlüsseln – für eine
 * Party reicht das völlig: Ein Blick auf den Link verrät nichts.
 */
const MS = (() => {
  'use strict';

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const MAX_PLAYERS = 60;

  // ---------- Base64url ----------
  function b64u(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  // ---------- Zufall ----------
  function randomBytes(n) {
    const a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return a;
  }
  function randomInt(max) {
    // gleichverteilt in [0, max)
    const a = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    do { crypto.getRandomValues(a); } while (a[0] >= limit);
    return a[0] % max;
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- Hash (cyrb53, kein Krypto, aber für eine Party genug) ----------
  function hash53(str, seed = 0) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }

  // Schlüsselstrom (xorshift32), um den Link-Inhalt zu verschleiern
  function xorStream(bytes, keyStr) {
    let x = (hash53(keyStr) % 0xffffffff) | 0 || 0x9e3779b9;
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      out[i] = bytes[i] ^ (x & 0xff);
    }
    return out;
  }

  // ---------- Kompression (falls der Browser es kann) ----------
  async function pipe(bytes, stream) {
    const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await res.arrayBuffer());
  }
  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try { return await pipe(bytes, new CompressionStream('deflate-raw')); }
    catch (e) { return null; }
  }
  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Dieser Browser ist zu alt, um den Auftrag zu öffnen.');
    }
    return pipe(bytes, new DecompressionStream('deflate-raw'));
  }

  // ---------- Link-Inhalt ----------
  // Format hinter dem #:  1<schlüssel>.<daten>
  async function encodePayload(obj) {
    const raw = enc.encode(JSON.stringify(obj));
    const packed = await deflate(raw);
    const body = new Uint8Array(1 + (packed ? packed.length : raw.length));
    body[0] = packed ? 1 : 0;
    body.set(packed || raw, 1);
    const key = b64u(randomBytes(6));
    return '1' + key + '.' + b64u(xorStream(body, key));
  }
  async function decodePayload(hash) {
    const s = hash.replace(/^#/, '');
    const m = /^1([A-Za-z0-9_-]{8})\.([A-Za-z0-9_-]+)$/.exec(s);
    if (!m) throw new Error('Dieser Link ist unvollständig oder ungültig.');
    const body = xorStream(unb64u(m[2]), m[1]);
    const data = body.subarray(1);
    const raw = body[0] === 1 ? await inflate(data) : data;
    return JSON.parse(dec.decode(raw));
  }

  // ---------- Codes (Crockford-Base32, 8 Zeichen, z. B. K7QM-3XPA) ----------
  // 18 Bit Auftrag (Ziel, Gegenstand, Ort je 6 Bit) + 22 Bit Prüfsumme.
  const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

  function macBits(gameKey, kind, who, t, w, p) {
    return hash53([gameKey, kind, who, t, w, p].join('|')) % 4194304; // 2^22
  }
  function makeCode(gameKey, kind, who, mission) {
    const [t, w, p] = mission;
    const data = (t << 12) | (w << 6) | p; // 18 Bit
    const mac = macBits(gameKey, kind, who, t, w, p);
    let n = BigInt(data) * 4194304n + BigInt(mac); // 40 Bit
    let s = '';
    for (let i = 0; i < 8; i++) { s = ALPHABET[Number(n & 31n)] + s; n >>= 5n; }
    return s.slice(0, 4) + '-' + s.slice(4);
  }
  function normalizeCode(input) {
    return String(input).toUpperCase()
      .replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V')
      .replace(/[^0-9A-Z]/g, '');
  }
  // Gibt [t, w, p] zurück, wenn der Code passt, sonst null.
  function readCode(gameKey, kind, who, input) {
    const s = normalizeCode(input);
    if (s.length !== 8) return null;
    let n = 0n;
    for (const ch of s) {
      const v = ALPHABET.indexOf(ch);
      if (v < 0) return null;
      n = n * 32n + BigInt(v);
    }
    const mac = Number(n % 4194304n);
    const data = Number(n / 4194304n);
    const t = (data >> 12) & 63, w = (data >> 6) & 63, p = data & 63;
    if (macBits(gameKey, kind, who, t, w, p) !== mac) return null;
    return [t, w, p];
  }

  // Code, den ein Opfer seinem Mörder gibt: enthält den aktuellen Auftrag des Opfers.
  const killCode = (gameKey, victim, mission) => makeCode(gameKey, 'K', victim, mission);
  const readKillCode = (gameKey, victim, input) => readCode(gameKey, 'K', victim, input);
  // Notfall-Code vom Spielleiter, um einen verlorenen Spielstand wiederherzustellen.
  const restoreCode = (gameKey, player, mission) => makeCode(gameKey, 'R', player, mission);
  const readRestoreCode = (gameKey, player, input) => readCode(gameKey, 'R', player, input);

  // ---------- Kleinkram ----------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function $(sel, root = document) { return root.querySelector(sel); }

  function load(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* privater Modus */ }
  }

  // Schneefall im Hintergrund
  function snow(count = 40) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'snow';
    box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < count; i++) {
      const f = document.createElement('span');
      f.textContent = Math.random() < 0.3 ? '❄' : '•';
      f.style.left = (Math.random() * 100) + 'vw';
      f.style.fontSize = (6 + Math.random() * 14) + 'px';
      f.style.opacity = (0.3 + Math.random() * 0.6).toFixed(2);
      f.style.animationDuration = (8 + Math.random() * 12) + 's';
      f.style.animationDelay = (-Math.random() * 20) + 's';
      box.appendChild(f);
    }
    document.body.prepend(box);
  }

  function confetti() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    const items = ['🎉', '⭐', '🎄', '🎁', '✨', '🔔'];
    for (let i = 0; i < 40; i++) {
      const f = document.createElement('span');
      f.textContent = items[i % items.length];
      f.style.left = (Math.random() * 100) + 'vw';
      f.style.animationDuration = (2.5 + Math.random() * 3) + 's';
      f.style.animationDelay = (Math.random() * 1.5) + 's';
      box.appendChild(f);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 8000);
  }

  return {
    MAX_PLAYERS, randomInt, shuffle, randomBytes, b64u,
    encodePayload, decodePayload,
    killCode, readKillCode, restoreCode, readRestoreCode, normalizeCode,
    esc, $, load, save, snow, confetti,
  };
})();
