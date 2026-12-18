/*
 * Mörderspiel – gemeinsame Hilfsfunktionen für Cockpit und Gäste-App.
 */
const MS = (() => {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function $(sel, root = document) { return root.querySelector(sel); }

  function load(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* privater Modus */ }
  }
  function forget(key) { try { localStorage.removeItem(key); } catch (e) { /* egal */ } }

  // Uhrzeit „21:43“
  function clock(iso) {
    return iso ? new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–';
  }
  // Dauer „1 Std 05 Min“ / „12 Min“
  function duration(ms) {
    const min = Math.max(0, Math.floor(ms / 60000));
    const h = Math.floor(min / 60), m = min % 60;
    return h ? `${h} Std ${String(m).padStart(2, '0')} Min` : `${m} Min`;
  }

  function motto(t) {
    return t || (typeof MS_CONFIG !== 'undefined' && MS_CONFIG.motto) || 'Frohe Weihnachten!';
  }

  function qrSvg(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) { prompt('Link kopieren:', text); return false; }
  }

  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Schneefall im Hintergrund
  function snow(count = 40) {
    if (reduced()) return;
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
    if (reduced()) return;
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

  // Ranking-Liste (Cockpit und Gäste nach Spielende)
  function rankingHtml(ranking) {
    let place = 0, last = null;
    return '<ol class="ranking">' + ranking.map((r, i) => {
      const key = r.status === 'sieger' ? 'S' : r.kills;
      if (key !== last) { place = i + 1; last = key; }
      const podium = r.status === 'sieger' || r.kills > 0;
      const medal = !podium ? `${place}.` : place === 1 ? '🥇' : place === 2 ? '🥈' : place === 3 ? '🥉' : `${place}.`;
      const tag = r.status === 'sieger' ? ' <span class="tag gold">Sieger</span>'
        : r.status === 'gegangen' ? ' <span class="tag">gegangen</span>'
        : r.status === 'lebt' ? ' <span class="tag green">überlebt</span>' : '';
      return `<li><span class="medal">${medal}</span><span class="who">${esc(r.name)}${tag}</span><span class="kills">${r.kills} 🔪</span></li>`;
    }).join('') + '</ol>';
  }

  return { esc, $, load, save, forget, clock, duration, motto, qrSvg, copy, snow, confetti, rankingHtml };
})();
