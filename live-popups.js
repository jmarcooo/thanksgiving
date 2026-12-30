import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  initializeFirestore,
  doc,
  setDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

(function initThanksgivingLivePopups() {
  // Never run on admin.html, tune-tv.html, or party-screen.html (exempt) or on pages that already mount native popups (index.html)
  if (/(?:admin|tune-tv|party-screen)\.html$/i.test(window.location.pathname)) return;
  if (
    document.getElementById('lucky-drop-modal') ||
    document.getElementById('tune-answer-modal') ||
    document.getElementById('tg-lp-root')
  ) {
    return;
  }

  const firebaseConfig = {
    apiKey: "AIzaSyC-oPsGJH7jxWchqrg0l64vIwvTt0xr8EQ",
    authDomain: "thanksgiving-party.firebaseapp.com",
    projectId: "thanksgiving-party",
    storageBucket: "thanksgiving-party.firebasestorage.app",
    messagingSenderId: "615906056849",
    appId: "1:615906056849:web:af90d637c7f63a1e583d30",
    measurementId: "G-B50N3691B1"
  };

  // Dedicated named Firebase app so this module never conflicts with the host page's [DEFAULT] app
  const APP_NAME = 'tg-live-popups';
  const app = getApps().find((a) => a.name === APP_NAME) || initializeApp(firebaseConfig, APP_NAME);
  const db = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true
  });

  const GUEST_PROFILE_KEY = 'tg2026_guest_identity_v2';
  const BINGO_LAST_PLAYER_KEY = 'tg2026_bingo_last_player_v1';
  const FALLBACK_GUEST_KEY = 'tg2026_live_popup_guest_v1';

  function resolveGuestProfile() {
    for (const storageKey of [GUEST_PROFILE_KEY, BINGO_LAST_PLAYER_KEY, FALLBACK_GUEST_KEY]) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const name = String(parsed?.name || '').trim();
        if (!name) continue;
        const family = String(parsed?.family || '').trim();
        const guestKey = String(parsed?.guestKey || `${name.toLowerCase()}__${family.toLowerCase()}`);
        if (guestKey === '__test_player__') continue;
        return { guestKey, name, family };
      } catch (_) {}
    }
    return null;
  }

  function saveFallbackGuestProfile(name, family = '') {
    const cleanName = String(name || '').trim();
    const cleanFamily = String(family || '').trim();
    if (!cleanName) return null;
    const profile = {
      guestKey: `${cleanName.toLowerCase()}__${cleanFamily.toLowerCase()}`,
      name: cleanName,
      family: cleanFamily
    };
    try {
      localStorage.setItem(FALLBACK_GUEST_KEY, JSON.stringify(profile));
    } catch (_) {}
    return profile;
  }

  function toMillis(ts) {
    if (!ts) return 0;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
    const n = Number(ts);
    return Number.isFinite(n) ? n : 0;
  }

  // ---------- Inject Scoped Styles & DOM ----------
  const styleEl = document.createElement('style');
  styleEl.id = 'tg-lp-styles';
  styleEl.textContent = `
    body.tg-lp-scroll-lock {
      overflow: hidden !important;
    }
    #tg-lp-root {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: #2c1e16;
    }
    #tg-lp-root *, #tg-lp-root *::before, #tg-lp-root *::after {
      box-sizing: border-box;
    }
    .tg-lp-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(34, 15, 16, 0.72);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      overflow-y: auto;
    }
    .tg-lp-backdrop.is-open {
      display: flex;
      animation: tgLpFadeIn 0.2s ease-out;
    }
    @keyframes tgLpFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes tgLpPopIn {
      from { opacity: 0; transform: translateY(14px) scale(0.96); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes tgLpPulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.07); }
    }
    @keyframes tgLpConfettiFall {
      0% { transform: translateY(-20px) rotate(0deg); opacity: 1; }
      100% { transform: translateY(420px) rotate(520deg); opacity: 0; }
    }
    .tg-lp-card {
      position: relative;
      width: 100%;
      max-width: 410px;
      background: linear-gradient(180deg, #fffdf9 0%, #fbf6ec 100%);
      border: 2px solid rgba(185, 117, 23, 0.34);
      border-radius: 26px;
      padding: 26px 22px 22px;
      text-align: center;
      box-shadow: 0 26px 64px rgba(34, 12, 13, 0.42);
      overflow: hidden;
      animation: tgLpPopIn 0.24s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .tg-lp-card.is-winner {
      background: linear-gradient(180deg, #fffcf2 0%, #fef1cf 100%);
      border-color: rgba(185, 117, 23, 0.72);
    }
    .tg-lp-card.is-tune {
      border-color: rgba(128, 14, 19, 0.28);
      background: linear-gradient(180deg, #fffdf9 0%, #f8f2e8 100%);
    }
    .tg-lp-close {
      position: absolute;
      top: 12px;
      right: 12px;
      width: 34px;
      height: 34px;
      border-radius: 999px;
      border: 1px solid rgba(91, 0, 6, 0.14);
      background: rgba(255, 255, 255, 0.88);
      color: #5b0006;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      z-index: 3;
      padding: 0;
    }
    .tg-lp-close:hover {
      background: #ffffff;
    }
    .tg-lp-confetti {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 1;
    }
    .tg-lp-confetti-piece {
      position: absolute;
      top: -12px;
      width: 8px;
      height: 14px;
      border-radius: 3px;
      animation-name: tgLpConfettiFall;
      animation-timing-function: ease-in;
      animation-fill-mode: forwards;
    }
    .tg-lp-icon-wrap {
      position: relative;
      z-index: 2;
      width: 66px;
      height: 66px;
      margin: 0 auto 12px;
      border-radius: 20px;
      background: linear-gradient(135deg, #800e13, #b97517);
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 12px 26px rgba(128, 14, 19, 0.28);
      animation: tgLpPulse 1.3s ease-in-out infinite;
    }
    .tg-lp-icon-wrap.is-still {
      animation: none;
    }
    .tg-lp-icon-wrap.is-tune {
      background: linear-gradient(135deg, #800e13, #5b0006);
      animation: none;
    }
    .tg-lp-icon-wrap .material-symbols-outlined {
      font-size: 34px;
      font-variation-settings: 'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 36;
    }
    .tg-lp-eyebrow {
      position: relative;
      z-index: 2;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #b97517;
      margin-bottom: 4px;
    }
    .tg-lp-eyebrow.is-tune {
      color: #800e13;
    }
    .tg-lp-title {
      position: relative;
      z-index: 2;
      margin: 0 0 8px;
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 1.7rem;
      line-height: 1.15;
      color: #5b0006;
      font-weight: 800;
    }
    .tg-lp-msg {
      position: relative;
      z-index: 2;
      margin: 0 0 14px;
      font-size: 0.9rem;
      line-height: 1.45;
      color: #5a463a;
    }
    .tg-lp-timer-wrap {
      position: relative;
      z-index: 2;
      margin: 0 0 16px;
    }
    .tg-lp-timer-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.76rem;
      font-weight: 700;
      color: #7c5c43;
      margin-bottom: 6px;
    }
    .tg-lp-timer-num {
      color: #800e13;
      font-size: 0.92rem;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .tg-lp-timer-track {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: rgba(128, 14, 19, 0.12);
      overflow: hidden;
    }
    .tg-lp-timer-bar {
      height: 100%;
      width: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #b97517, #800e13);
      transition: width 0.1s linear;
    }
    .tg-lp-field {
      position: relative;
      z-index: 2;
      text-align: left;
      margin-bottom: 12px;
    }
    .tg-lp-field label {
      display: block;
      font-size: 0.74rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #6b4e3d;
      margin-bottom: 5px;
    }
    .tg-lp-input {
      width: 100%;
      padding: 12px 14px;
      border-radius: 14px;
      border: 1.5px solid rgba(128, 14, 19, 0.22);
      background: #ffffff;
      color: #2c1e16;
      font-family: inherit;
      font-size: 16px;
      font-weight: 600;
      outline: none;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .tg-lp-input:focus {
      border-color: #800e13;
      box-shadow: 0 0 0 3px rgba(128, 14, 19, 0.12);
    }
    .tg-lp-btn {
      position: relative;
      z-index: 2;
      width: 100%;
      border: none;
      border-radius: 16px;
      padding: 14px 18px;
      font-family: inherit;
      font-size: 0.98rem;
      font-weight: 800;
      letter-spacing: 0.02em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: transform 0.14s ease, filter 0.14s ease, opacity 0.14s ease;
    }
    .tg-lp-btn:active:not(:disabled) {
      transform: scale(0.98);
    }
    .tg-lp-btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }
    .tg-lp-btn-primary {
      background: linear-gradient(135deg, #800e13 0%, #a1171e 100%);
      color: #ffffff;
      box-shadow: 0 10px 24px rgba(128, 14, 19, 0.3);
    }
    .tg-lp-btn-primary:hover:not(:disabled) {
      filter: brightness(1.06);
    }
    .tg-lp-btn-secondary {
      background: #efe6d8;
      color: #5b0006;
    }
    .tg-lp-btn-secondary:hover:not(:disabled) {
      background: #e6dac7;
    }
    .tg-lp-player-pill {
      position: relative;
      z-index: 2;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(128, 14, 19, 0.08);
      color: #5b0006;
      font-size: 0.78rem;
      font-weight: 700;
      margin-bottom: 12px;
    }
    .tg-lp-proof {
      position: relative;
      z-index: 2;
      display: none;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 14px 16px;
      margin: 0 0 14px;
      border-radius: 16px;
      background: #ffffff;
      border: 1.5px dashed rgba(185, 117, 23, 0.65);
    }
    .tg-lp-proof-code {
      font-size: 1.15rem;
      font-weight: 900;
      letter-spacing: 0.08em;
      color: #800e13;
    }
    .tg-lp-proof-holder {
      font-size: 0.84rem;
      font-weight: 700;
      color: #5a463a;
    }
    .tg-lp-submitted-box {
      position: relative;
      z-index: 2;
      padding: 16px;
      border-radius: 18px;
      background: #edf7f0;
      border: 1.5px solid rgba(21, 128, 61, 0.28);
      margin-bottom: 14px;
    }
    .tg-lp-submitted-label {
      font-size: 0.72rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: #15803d;
      margin-bottom: 4px;
    }
    .tg-lp-submitted-answer {
      font-size: 1.15rem;
      font-weight: 800;
      color: #14532d;
      margin-bottom: 4px;
      word-break: break-word;
    }
    .tg-lp-submitted-time {
      font-size: 0.78rem;
      font-weight: 700;
      color: #166534;
    }
    .tg-lp-form {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tg-lp-toast {
      position: fixed;
      left: 50%;
      bottom: 24px;
      transform: translateX(-50%) translateY(16px);
      z-index: 10000;
      background: #2c1617;
      color: #fffdf9;
      padding: 11px 18px;
      border-radius: 999px;
      font-size: 0.85rem;
      font-weight: 700;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
      max-width: calc(100vw - 32px);
      text-align: center;
    }
    .tg-lp-toast.is-visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  `;
  document.head.appendChild(styleEl);

  const root = document.createElement('div');
  root.id = 'tg-lp-root';
  root.innerHTML = `
    <!-- Lucky Drop Popup -->
    <div id="tg-lp-drop-modal" class="tg-lp-backdrop" role="dialog" aria-modal="true" aria-labelledby="tg-lp-drop-title">
      <div id="tg-lp-drop-card" class="tg-lp-card">
        <button id="tg-lp-drop-close" class="tg-lp-close" type="button" aria-label="Close popup">
          <span class="material-symbols-outlined" style="font-size:19px;">close</span>
        </button>
        <div id="tg-lp-drop-confetti" class="tg-lp-confetti"></div>
        <div id="tg-lp-drop-icon-wrap" class="tg-lp-icon-wrap">
          <span id="tg-lp-drop-icon" class="material-symbols-outlined">redeem</span>
        </div>
        <div id="tg-lp-drop-eyebrow" class="tg-lp-eyebrow">Surprise Drop</div>
        <h3 id="tg-lp-drop-title" class="tg-lp-title">₱100</h3>
        <p id="tg-lp-drop-msg" class="tg-lp-msg">First person to tap CLAIM wins!</p>

        <div id="tg-lp-drop-timer-wrap" class="tg-lp-timer-wrap">
          <div class="tg-lp-timer-row">
            <span>Time Remaining</span>
            <span id="tg-lp-drop-timer-text" class="tg-lp-timer-num">10s</span>
          </div>
          <div class="tg-lp-timer-track">
            <div id="tg-lp-drop-timer-bar" class="tg-lp-timer-bar"></div>
          </div>
        </div>

        <div id="tg-lp-drop-claim-area">
          <div id="tg-lp-drop-player-pill" class="tg-lp-player-pill" style="display:none;"></div>
          <div id="tg-lp-drop-name-wrap" class="tg-lp-field" style="display:none;">
            <label for="tg-lp-drop-name-input">Your Name</label>
            <input id="tg-lp-drop-name-input" class="tg-lp-input" type="text" placeholder="Enter your name to claim" autocomplete="name" maxlength="60" />
          </div>
          <button id="tg-lp-drop-claim-btn" class="tg-lp-btn tg-lp-btn-primary" type="button">
            <span class="material-symbols-outlined" style="font-size:20px;">bolt</span>
            <span id="tg-lp-drop-claim-label">CLAIM PRIZE NOW!</span>
          </button>
        </div>

        <div id="tg-lp-drop-result-area" style="display:none;">
          <div id="tg-lp-drop-proof" class="tg-lp-proof">
            <div id="tg-lp-drop-proof-code" class="tg-lp-proof-code">CODE #2026</div>
            <div id="tg-lp-drop-proof-holder" class="tg-lp-proof-holder"></div>
          </div>
          <button id="tg-lp-drop-done-btn" class="tg-lp-btn tg-lp-btn-secondary" type="button">Close</button>
        </div>
      </div>
    </div>

    <!-- Name That Tune Live Guest Answer / Buzzer Popup -->
    <div id="tg-lp-tune-modal" class="tg-lp-backdrop" role="dialog" aria-modal="true" aria-labelledby="tg-lp-tune-title">
      <div class="tg-lp-card is-tune">
        <button id="tg-lp-tune-close" class="tg-lp-close" type="button" aria-label="Close answer box">
          <span class="material-symbols-outlined" style="font-size:19px;">close</span>
        </button>
        <div class="tg-lp-icon-wrap is-tune">
          <span id="tg-lp-tune-icon" class="material-symbols-outlined">music_note</span>
        </div>
        <div id="tg-lp-tune-eyebrow" class="tg-lp-eyebrow is-tune">Name That Tune · 10s Only</div>
        <h3 id="tg-lp-tune-title" class="tg-lp-title">Song #1</h3>
        <p id="tg-lp-tune-player-tag" class="tg-lp-msg">Type your song guess fast!</p>

        <div id="tg-lp-tune-timer-wrap" class="tg-lp-timer-wrap">
          <div class="tg-lp-timer-row">
            <span>Time Remaining</span>
            <span id="tg-lp-tune-timer-text" class="tg-lp-timer-num">10s</span>
          </div>
          <div class="tg-lp-timer-track">
            <div id="tg-lp-tune-timer-bar" class="tg-lp-timer-bar"></div>
          </div>
        </div>

        <form id="tg-lp-tune-form" class="tg-lp-form">
          <div id="tg-lp-tune-name-wrap" class="tg-lp-field" style="display:none;">
            <label for="tg-lp-tune-name-input">Your Name</label>
            <input id="tg-lp-tune-name-input" class="tg-lp-input" type="text" placeholder="Enter your name" autocomplete="name" maxlength="60" />
          </div>
          <div id="tg-lp-tune-answer-wrap" class="tg-lp-field">
            <label for="tg-lp-tune-answer-input">Your Song Answer</label>
            <input id="tg-lp-tune-answer-input" class="tg-lp-input" type="text" placeholder="Song title or artist..." autocomplete="off" maxlength="120" />
          </div>
          <button id="tg-lp-tune-submit-btn" class="tg-lp-btn tg-lp-btn-primary" type="submit">
            <span class="material-symbols-outlined" style="font-size:20px;">send</span>
            <span id="tg-lp-tune-submit-label">Submit Answer</span>
          </button>

          <div id="tg-lp-tune-buzzer-wrap" style="display:none;text-align:center;padding:8px 0 4px;">
            <button id="tg-lp-tune-buzzer-btn" type="button" style="width:184px;height:184px;border-radius:9999px;border:6px solid #f7d9d4;background:radial-gradient(circle at 35% 30%, #c81d25 0%, #800e13 68%, #5b0006 100%);color:#ffffff;box-shadow:0 16px 36px rgba(128,14,19,0.42), inset 0 6px 12px rgba(255,255,255,0.28);display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;cursor:pointer;font-family:inherit;transition:transform 0.08s ease;touch-action:manipulation;user-select:none;-webkit-tap-highlight-color:transparent;">
              <span class="material-symbols-outlined" style="font-size:52px;font-variation-settings:'FILL' 1;">notifications_active</span>
              <span id="tg-lp-tune-buzzer-label" style="font-size:22px;font-weight:900;letter-spacing:0.06em;text-transform:uppercase;">BUZZ IN!</span>
            </button>
            <p style="font-size:12px;color:#6b574b;margin:12px 0 0;font-weight:600;">Tap the moment you recognize the song!</p>
          </div>
        </form>

        <div id="tg-lp-tune-submitted-state" style="display:none;">
          <div class="tg-lp-submitted-box">
            <div id="tg-lp-tune-submitted-label" class="tg-lp-submitted-label">Answer Locked In!</div>
            <div id="tg-lp-tune-submitted-answer" class="tg-lp-submitted-answer"></div>
            <div id="tg-lp-tune-submitted-time" class="tg-lp-submitted-time"></div>
          </div>
          <button id="tg-lp-tune-done-btn" class="tg-lp-btn tg-lp-btn-secondary" type="button">Done</button>
        </div>
      </div>
    </div>

    <!-- Human Bingo Card Creation Redirect Popup -->
    <div id="tg-lp-bingo-modal" class="tg-lp-backdrop" role="dialog" aria-modal="true" aria-labelledby="tg-lp-bingo-title">
      <div class="tg-lp-card">
        <button id="tg-lp-bingo-close" class="tg-lp-close" type="button" aria-label="Close Human Bingo prompt">
          <span class="material-symbols-outlined" style="font-size:19px;">close</span>
        </button>
        <div class="tg-lp-icon-wrap is-still">
          <span class="material-symbols-outlined">grid_on</span>
        </div>
        <div class="tg-lp-eyebrow">Human Bingo · Up Next!</div>
        <h3 id="tg-lp-bingo-title" class="tg-lp-title">Build Your Human Bingo Card!</h3>
        <p id="tg-lp-bingo-msg" class="tg-lp-msg">Tap below to create and lock in your unique Human Bingo card before we start!</p>
        <a id="tg-lp-bingo-cta" href="./bingo.html" class="tg-lp-btn tg-lp-btn-primary" style="text-decoration:none;margin-bottom:10px;">
          <span class="material-symbols-outlined" style="font-size:20px;">grid_on</span>
          <span id="tg-lp-bingo-cta-label">Create My Bingo Card</span>
          <span class="material-symbols-outlined" style="font-size:19px;">arrow_forward</span>
        </a>
        <button id="tg-lp-bingo-later" class="tg-lp-btn tg-lp-btn-secondary" type="button">Maybe Later</button>
      </div>
    </div>

    <div id="tg-lp-toast" class="tg-lp-toast" role="status" aria-live="polite"></div>
  `;
  document.body.appendChild(root);

  let toastTimer = null;
  function showToast(message, durationMs = 3200) {
    const el = document.getElementById('tg-lp-toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, durationMs);
  }

  function syncScrollLock() {
    const dropOpen = document.getElementById('tg-lp-drop-modal')?.classList.contains('is-open');
    const tuneOpen = document.getElementById('tg-lp-tune-modal')?.classList.contains('is-open');
    const bingoOpen = document.getElementById('tg-lp-bingo-modal')?.classList.contains('is-open');
    document.body.classList.toggle('tg-lp-scroll-lock', Boolean(dropOpen || tuneOpen || bingoOpen));
  }

  function playChime(isWin = false) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const notes = isWin ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = ctx.currentTime + idx * 0.09;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.09, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.22);
      });
    } catch (_) {}
  }

  function launchConfetti() {
    const layer = document.getElementById('tg-lp-drop-confetti');
    if (!layer) return;
    layer.innerHTML = '';
    const colors = ['#800e13', '#b97517', '#5d6044', '#e0a938', '#d98c8e', '#a8bc9e'];
    for (let i = 0; i < 34; i += 1) {
      const piece = document.createElement('span');
      piece.className = 'tg-lp-confetti-piece';
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${(Math.random() * 0.45).toFixed(2)}s`;
      piece.style.animationDuration = `${(1.4 + Math.random() * 0.8).toFixed(2)}s`;
      layer.appendChild(piece);
    }
  }

  // ==========================================================
  // 1. LUCKY DROP LISTENER & TRANSACTION CLAIM
  // ==========================================================
  const LUCKY_DROP_REF = doc(db, 'lucky_drops', 'current');
  let liveDropData = null;
  let hasSeenInitialDropSnap = false;
  let dismissedDropId = null;
  let wonDropIdByMe = null;
  let lastSoundedDropId = null;
  let claimInFlight = false;
  let dropCountdownInterval = null;
  let dropAutoCloseInterval = null;
  let activeDropTimerId = null;
  let activeDropLocalStart = 0;
  let autoCloseKey = '';
  let localExpiredDropId = null;

  function clearDropCountdown() {
    if (dropCountdownInterval) {
      clearInterval(dropCountdownInterval);
      dropCountdownInterval = null;
    }
    activeDropTimerId = null;
  }

  let dropRevealDelayTimer = null;
  let pendingRevealDropId = null;
  let revealedDropId = null;
  let dropJitterCache = { dropId: '', jitterMs: 0 };

  function normalizeDropName(name) {
    return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function getDropFairPlayDelays(data, profile) {
    if (!data || data.fairPlayBoost === false) {
      return { priorWins: 0, wonLastDrop: false, revealDelayMs: 0, claimHoldMs: 0 };
    }
    const myKey = String(profile?.guestKey || '').trim();
    const myName = normalizeDropName(profile?.name);
    if (!myKey && !myName) {
      return { priorWins: 0, wonLastDrop: false, revealDelayMs: 0, claimHoldMs: 0 };
    }
    const history = Array.isArray(data.history) ? data.history : [];
    const pastHistory = history.filter((item) => item && item.dropId !== data.dropId);
    const isMe = (item) => {
      if (!item) return false;
      if (myKey && item.claimedGuestKey && String(item.claimedGuestKey).trim() === myKey) return true;
      if (myName && normalizeDropName(item.claimedBy) === myName) return true;
      return false;
    };
    const priorWins = pastHistory.filter(isMe).length;
    if (priorWins <= 0) {
      return { priorWins: 0, wonLastDrop: false, revealDelayMs: 0, claimHoldMs: 0 };
    }
    const wonLastDrop = pastHistory.length > 0 && isMe(pastHistory[0]);
    if (dropJitterCache.dropId !== data.dropId) {
      dropJitterCache = {
        dropId: String(data.dropId || ''),
        jitterMs: Math.floor(Math.random() * 140)
      };
    }
    let baseReveal = 550;
    let claimHoldMs = 900;
    if (priorWins === 1) {
      baseReveal = wonLastDrop ? 900 : 550;
      claimHoldMs = wonLastDrop ? 1350 : 900;
    } else if (priorWins === 2) {
      baseReveal = 1150;
      claimHoldMs = 1850;
    } else {
      baseReveal = 1350;
      claimHoldMs = 2350;
    }
    return {
      priorWins,
      wonLastDrop,
      revealDelayMs: baseReveal + dropJitterCache.jitterMs,
      claimHoldMs
    };
  }

  function clearDropRevealDelay() {
    if (dropRevealDelayTimer) {
      clearTimeout(dropRevealDelayTimer);
      dropRevealDelayTimer = null;
    }
    pendingRevealDropId = null;
  }

  function clearDropAutoClose() {
    if (dropAutoCloseInterval) {
      clearInterval(dropAutoCloseInterval);
      dropAutoCloseInterval = null;
    }
    autoCloseKey = '';
  }

  function closeLuckyDropModal() {
    clearDropRevealDelay();
    clearDropCountdown();
    clearDropAutoClose();
    if (liveDropData?.dropId) {
      dismissedDropId = liveDropData.dropId;
    }
    document.getElementById('tg-lp-drop-modal')?.classList.remove('is-open');
    syncScrollLock();
  }

  function startDropAutoClose(key, baseLabel, onAutoClose) {
    if (autoCloseKey === key && dropAutoCloseInterval) return;
    clearDropAutoClose();
    autoCloseKey = key;
    const doneBtn = document.getElementById('tg-lp-drop-done-btn');
    let remaining = 5;
    if (doneBtn) doneBtn.textContent = `${baseLabel} (${remaining}s)`;

    dropAutoCloseInterval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearDropAutoClose();
        closeLuckyDropModal();
        if (typeof onAutoClose === 'function') onAutoClose();
      } else if (doneBtn) {
        doneBtn.textContent = `${baseLabel} (${remaining}s)`;
      }
    }, 1000);
  }

  function renderLuckyDropModal(data, { isInitialSnap = false, forceReveal = false } = {}) {
    const modal = document.getElementById('tg-lp-drop-modal');
    const card = document.getElementById('tg-lp-drop-card');
    const iconWrap = document.getElementById('tg-lp-drop-icon-wrap');
    const iconEl = document.getElementById('tg-lp-drop-icon');
    const eyebrowEl = document.getElementById('tg-lp-drop-eyebrow');
    const titleEl = document.getElementById('tg-lp-drop-title');
    const msgEl = document.getElementById('tg-lp-drop-msg');
    const timerWrap = document.getElementById('tg-lp-drop-timer-wrap');
    const timerText = document.getElementById('tg-lp-drop-timer-text');
    const timerBar = document.getElementById('tg-lp-drop-timer-bar');
    const claimArea = document.getElementById('tg-lp-drop-claim-area');
    const playerPill = document.getElementById('tg-lp-drop-player-pill');
    const nameWrap = document.getElementById('tg-lp-drop-name-wrap');
    const claimBtn = document.getElementById('tg-lp-drop-claim-btn');
    const claimLabel = document.getElementById('tg-lp-drop-claim-label');
    const resultArea = document.getElementById('tg-lp-drop-result-area');
    const proofBox = document.getElementById('tg-lp-drop-proof');
    const proofCode = document.getElementById('tg-lp-drop-proof-code');
    const proofHolder = document.getElementById('tg-lp-drop-proof-holder');
    const confetti = document.getElementById('tg-lp-drop-confetti');
    if (!modal || !card) return;

    if (!data || data.status === 'idle' || !data.dropId) {
      clearDropRevealDelay();
      clearDropCountdown();
      clearDropAutoClose();
      modal.classList.remove('is-open');
      syncScrollLock();
      return;
    }

    if (data.dropId === dismissedDropId) return;

    const durationSec = Number(data.durationSec) || 10;
    const isLocallyExpired = localExpiredDropId === data.dropId;

    if (data.status === 'active' && !isLocallyExpired) {
      const serverTsMs = toMillis(data.createdAt);
      const refCreatedMs = serverTsMs || Number(data.createdAtMs) || 0;
      if (isInitialSnap && refCreatedMs && (Date.now() - refCreatedMs) > 120000 && !modal.classList.contains('is-open')) {
        dismissedDropId = data.dropId;
        return;
      }

      if (!forceReveal && !modal.classList.contains('is-open') && revealedDropId !== data.dropId) {
        const { revealDelayMs } = getDropFairPlayDelays(data, resolveGuestProfile());
        if (revealDelayMs > 0) {
          if (pendingRevealDropId !== data.dropId) {
            clearDropRevealDelay();
            pendingRevealDropId = data.dropId;
            const targetId = data.dropId;
            dropRevealDelayTimer = setTimeout(() => {
              dropRevealDelayTimer = null;
              pendingRevealDropId = null;
              revealedDropId = targetId;
              if (liveDropData && liveDropData.dropId === targetId && liveDropData.status !== 'idle') {
                renderLuckyDropModal(liveDropData, { isInitialSnap: false, forceReveal: true });
              }
            }, revealDelayMs);
          }
          return;
        }
      }
      clearDropRevealDelay();
      revealedDropId = data.dropId;

      clearDropAutoClose();
      card.classList.remove('is-winner');
      iconWrap?.classList.remove('is-still');
      if (confetti) confetti.innerHTML = '';
      if (iconEl) iconEl.textContent = 'redeem';
      if (eyebrowEl) eyebrowEl.textContent = `Surprise Drop · ${durationSec}s Only!`;
      if (titleEl) titleEl.textContent = data.prize || '₱100';
      if (msgEl) msgEl.textContent = data.message || `First person to tap CLAIM wins ${data.prize || '₱100'}!`;

      const profile = resolveGuestProfile();
      if (profile && profile.name) {
        if (playerPill) {
          playerPill.style.display = 'inline-flex';
          playerPill.textContent = `Claiming as ${profile.name}${profile.family ? ` (${profile.family})` : ''}`;
        }
        if (nameWrap) nameWrap.style.display = 'none';
      } else {
        if (playerPill) playerPill.style.display = 'none';
        if (nameWrap) nameWrap.style.display = 'block';
      }

      if (timerWrap) timerWrap.style.display = 'block';
      if (claimArea) claimArea.style.display = 'block';
      if (resultArea) resultArea.style.display = 'none';
      if (claimBtn) claimBtn.disabled = false;
      if (claimLabel) claimLabel.textContent = `CLAIM ${data.prize || 'PRIZE'} NOW!`;

      if (!modal.classList.contains('is-open')) {
        modal.classList.add('is-open');
        syncScrollLock();
      }
      if (lastSoundedDropId !== data.dropId) {
        lastSoundedDropId = data.dropId;
        playChime(false);
      }

      if (activeDropTimerId !== data.dropId) {
        clearDropCountdown();
        activeDropTimerId = data.dropId;
        activeDropLocalStart = Date.now();
        const totalMs = durationSec * 1000;

        const tickDrop = () => {
          const elapsed = Date.now() - activeDropLocalStart;
          const leftMs = Math.max(0, totalMs - elapsed);
          const leftSec = Math.ceil(leftMs / 1000);
          const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
          if (timerText) timerText.textContent = `${leftSec}s`;
          if (timerBar) timerBar.style.width = `${pct.toFixed(1)}%`;

          if (leftMs <= 0) {
            clearDropCountdown();
            localExpiredDropId = data.dropId;
            renderLuckyDropModal({ ...data, status: 'expired' });
          }
        };

        tickDrop();
        dropCountdownInterval = setInterval(tickDrop, 100);
      }
      return;
    }

    if (data.status === 'expired' || (data.status === 'active' && isLocallyExpired)) {
      clearDropCountdown();
      if (!modal.classList.contains('is-open')) return;
      card.classList.remove('is-winner');
      iconWrap?.classList.add('is-still');
      if (confetti) confetti.innerHTML = '';
      if (timerWrap) timerWrap.style.display = 'none';
      if (claimArea) claimArea.style.display = 'none';
      if (resultArea) resultArea.style.display = 'block';
      if (proofBox) proofBox.style.display = 'none';
      if (iconEl) iconEl.textContent = 'timer_off';
      if (eyebrowEl) eyebrowEl.textContent = 'Drop Expired';
      if (titleEl) titleEl.textContent = data.prize || '₱100';
      if (msgEl) msgEl.textContent = `Time’s up! Nobody claimed the ${data.prize || 'prize'} within ${durationSec} seconds.`;
      startDropAutoClose(`expired-${data.dropId}`, 'Closing');
      return;
    }

    if (data.status === 'claimed' && (modal.classList.contains('is-open') || wonDropIdByMe === data.dropId || pendingRevealDropId === data.dropId)) {
      clearDropRevealDelay();
      revealedDropId = data.dropId;
      clearDropCountdown();
      const iWon = wonDropIdByMe === data.dropId;
      if (timerWrap) timerWrap.style.display = 'none';
      if (claimArea) claimArea.style.display = 'none';
      if (resultArea) resultArea.style.display = 'block';
      iconWrap?.classList.add('is-still');

      if (iWon) {
        card.classList.add('is-winner');
        if (iconEl) iconEl.textContent = 'emoji_events';
        if (eyebrowEl) eyebrowEl.textContent = 'You Were First!';
        if (titleEl) titleEl.textContent = `You Won ${data.prize || '₱100'}!`;
        if (msgEl) msgEl.textContent = 'Congratulations — you tapped CLAIM faster than everyone else!';
        if (proofBox) proofBox.style.display = 'flex';
        if (proofCode) proofCode.textContent = `CODE #${data.dropCode || '2026'}`;
        if (proofHolder) {
          proofHolder.textContent = `${data.claimedBy || 'Winner'}${data.claimedFamily ? ` · ${data.claimedFamily}` : ''}`;
        }
        startDropAutoClose(`won-${data.dropId}`, 'Close', () => {
          showToast(`You won ${data.prize || '₱100'}! Code #${data.dropCode || '2026'}`, 5000);
        });
      } else {
        card.classList.remove('is-winner');
        if (confetti) confetti.innerHTML = '';
        if (iconEl) iconEl.textContent = 'bolt';
        if (eyebrowEl) eyebrowEl.textContent = 'Already Claimed!';
        if (titleEl) titleEl.textContent = data.prize || '₱100';
        const elapsedSec = (data.claimedAtMs && data.createdAtMs)
          ? ` in ${Math.max(0.1, (data.claimedAtMs - data.createdAtMs) / 1000).toFixed(1)}s`
          : '';
        const fam = data.claimedFamily ? ` (${data.claimedFamily})` : '';
        if (msgEl) {
          msgEl.textContent = `${data.claimedBy || 'Someone'}${fam} grabbed it${elapsedSec}! Stay tuned for the next surprise drop.`;
        }
        if (proofBox) proofBox.style.display = 'none';
        startDropAutoClose(`claimed-${data.dropId}`, 'Closing');
      }

      if (!modal.classList.contains('is-open')) {
        modal.classList.add('is-open');
        syncScrollLock();
      }
    }
  }

  document.getElementById('tg-lp-drop-close')?.addEventListener('click', closeLuckyDropModal);
  document.getElementById('tg-lp-drop-done-btn')?.addEventListener('click', closeLuckyDropModal);

  document.getElementById('tg-lp-drop-claim-btn')?.addEventListener('click', async () => {
    if (claimInFlight || !liveDropData || liveDropData.status !== 'active') return;
    if (localExpiredDropId === liveDropData.dropId) return;

    let profile = resolveGuestProfile();
    if (!profile || !profile.name) {
      const nameInput = document.getElementById('tg-lp-drop-name-input');
      const typedName = String(nameInput?.value || '').trim();
      if (!typedName) {
        showToast('Enter your name first to claim!');
        nameInput?.focus();
        return;
      }
      profile = saveFallbackGuestProfile(typedName);
    }

    const targetDropId = liveDropData.dropId;
    const claimBtn = document.getElementById('tg-lp-drop-claim-btn');
    const claimLabel = document.getElementById('tg-lp-drop-claim-label');
    claimInFlight = true;
    if (claimBtn) claimBtn.disabled = true;
    if (claimLabel) claimLabel.textContent = 'CLAIMING...';

    try {
      // Silent Fair-Play grace hold for previous winners so first-time winners get priority
      const { claimHoldMs } = getDropFairPlayDelays(liveDropData, profile);
      if (claimHoldMs > 0) {
        const holdUntil = Date.now() + claimHoldMs;
        while (Date.now() < holdUntil) {
          if (!liveDropData || liveDropData.dropId !== targetDropId || liveDropData.status !== 'active') {
            if (liveDropData && liveDropData.dropId === targetDropId) {
              renderLuckyDropModal(liveDropData);
            }
            return;
          }
          const step = Math.min(80, Math.max(20, holdUntil - Date.now()));
          await new Promise((r) => setTimeout(r, step));
        }
        if (!liveDropData || liveDropData.dropId !== targetDropId || liveDropData.status !== 'active') {
          if (liveDropData && liveDropData.dropId === targetDropId) {
            renderLuckyDropModal(liveDropData);
          }
          return;
        }
      }

      const runClaimAttempt = () => runTransaction(db, async (tx) => {
        const snap = await tx.get(LUCKY_DROP_REF);
        if (!snap.exists()) return { won: false, expired: true };
        const d = snap.data();
        if (d.dropId !== targetDropId) return { won: false, expired: true };
        if (d.status !== 'active' || d.claimedBy) {
          return { won: false, data: d };
        }
        const nowMs = Date.now();
        const historyEntry = {
          dropId: d.dropId,
          dropCode: d.dropCode || '',
          prize: d.prize || '₱100',
          claimedGuestKey: profile.guestKey || '',
          claimedBy: profile.name,
          claimedFamily: profile.family || '',
          claimedAtMs: nowMs
        };
        const prevHistory = Array.isArray(d.history) ? d.history : [];
        const nextData = {
          ...d,
          status: 'claimed',
          claimedBy: profile.name,
          claimedFamily: profile.family || '',
          claimedAtMs: nowMs,
          history: [historyEntry, ...prevHistory.slice(0, 19)]
        };
        tx.update(LUCKY_DROP_REF, {
          status: 'claimed',
          claimedBy: profile.name,
          claimedFamily: profile.family || '',
          claimedAtMs: nowMs,
          claimedAt: serverTimestamp(),
          history: nextData.history
        });
        return { won: true, data: nextData };
      }, { maxAttempts: 8 });

      let outcome = null;
      let lastErr = null;
      const retryableCodes = new Set([
        'aborted',
        'failed-precondition',
        'unavailable',
        'deadline-exceeded',
        'resource-exhausted'
      ]);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (liveDropData && liveDropData.dropId === targetDropId && liveDropData.status !== 'active') {
          outcome = { won: false, data: liveDropData };
          lastErr = null;
          break;
        }
        try {
          outcome = await runClaimAttempt();
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          const code = String(err?.code || '').toLowerCase();
          if (!retryableCodes.has(code) || attempt === 2) break;
          const waitMs = 180 + Math.floor(Math.random() * 240) + attempt * 150;
          await new Promise((r) => setTimeout(r, waitMs));
        }
      }
      if (lastErr) throw lastErr;

      if (outcome.won) {
        wonDropIdByMe = targetDropId;
        liveDropData = outcome.data;
        launchConfetti();
        playChime(true);
        renderLuckyDropModal(outcome.data);
      } else if (outcome.data) {
        liveDropData = outcome.data;
        renderLuckyDropModal(outcome.data);
      } else {
        localExpiredDropId = targetDropId;
        renderLuckyDropModal({ ...liveDropData, status: 'expired' });
      }
    } catch (err) {
      console.error('Lucky drop claim error:', err);
      const code = String(err?.code || '').toLowerCase();
      if (code === 'resource-exhausted') {
        showToast('Firebase Blaze still activating — wait a few seconds & tap CLAIM again!');
      } else if (code === 'permission-denied') {
        showToast('Claim blocked by Firestore rules — notify host.');
      } else {
        showToast(`Signal hiccup (${code || 'retry'}) — tap CLAIM again!`);
      }
      if (claimBtn) claimBtn.disabled = false;
      if (claimLabel) claimLabel.textContent = `CLAIM ${liveDropData?.prize || 'PRIZE'} NOW!`;
    } finally {
      claimInFlight = false;
    }
  });

  onSnapshot(
    LUCKY_DROP_REF,
    (snap) => {
      const isInitialSnap = !hasSeenInitialDropSnap;
      hasSeenInitialDropSnap = true;
      liveDropData = snap.exists() ? snap.data() : null;
      renderLuckyDropModal(liveDropData, { isInitialSnap });
    },
    (err) => {
      console.error('Lucky drop listener error:', err);
    }
  );

  // ==========================================================
  // 2. NAME THAT TUNE LIVE ANSWER POP-OUT
  // ==========================================================
  const TUNE_STATE_REF = doc(db, 'lucky_drops', 'tune_current');
  const TUNE_MAX_DURATION_SEC = 10;
  let liveTuneState = null;
  let hasSeenInitialTuneSnap = false;
  let dismissedTuneSessionKey = '';
  let expiredTuneSessionKey = '';
  let activeTuneTimerSessionKey = '';
  let activeTuneLocalStart = 0;
  let tuneCountdownInterval = null;
  let lastSoundedTuneSessionKey = '';
  let tuneSubmitting = false;

  function getTuneSessionKey(state) {
    if (!state || !state.roundId) return '';
    return `${state.roundId}_${state.startedAtMs || 0}`;
  }

  function clearTuneCountdown() {
    if (tuneCountdownInterval) {
      clearInterval(tuneCountdownInterval);
      tuneCountdownInterval = null;
    }
    activeTuneTimerSessionKey = '';
  }

  function getSubmittedTuneKey(roundId) {
    return `tg2026_tune_ans_${roundId}`;
  }

  function readSubmittedTuneRecord(roundId) {
    if (!roundId) return null;
    try {
      const raw = sessionStorage.getItem(getSubmittedTuneKey(roundId));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveSubmittedTuneRecord(roundId, rec) {
    if (!roundId) return;
    try {
      sessionStorage.setItem(getSubmittedTuneKey(roundId), JSON.stringify(rec));
    } catch (_) {}
  }

  function closeTuneAnswerModal() {
    clearTuneCountdown();
    const sk = getTuneSessionKey(liveTuneState);
    if (sk) {
      dismissedTuneSessionKey = sk;
    }
    document.getElementById('tg-lp-tune-modal')?.classList.remove('is-open');
    syncScrollLock();
  }

  function playBuzzerSound() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(740, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(987.77, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.28);
    } catch (_) {}
  }

  function renderTuneAnswerModal(state, { isInitialSnap = false } = {}) {
    const modal = document.getElementById('tg-lp-tune-modal');
    const iconEl = document.getElementById('tg-lp-tune-icon');
    const eyebrowEl = document.getElementById('tg-lp-tune-eyebrow');
    const titleEl = document.getElementById('tg-lp-tune-title');
    const playerTagEl = document.getElementById('tg-lp-tune-player-tag');
    const timerWrap = document.getElementById('tg-lp-tune-timer-wrap');
    const timerText = document.getElementById('tg-lp-tune-timer-text');
    const timerBar = document.getElementById('tg-lp-tune-timer-bar');
    const formEl = document.getElementById('tg-lp-tune-form');
    const nameWrap = document.getElementById('tg-lp-tune-name-wrap');
    const nameInput = document.getElementById('tg-lp-tune-name-input');
    const answerWrap = document.getElementById('tg-lp-tune-answer-wrap');
    const answerInput = document.getElementById('tg-lp-tune-answer-input');
    const submitBtn = document.getElementById('tg-lp-tune-submit-btn');
    const buzzerWrap = document.getElementById('tg-lp-tune-buzzer-wrap');
    const buzzerBtn = document.getElementById('tg-lp-tune-buzzer-btn');
    const buzzerLabel = document.getElementById('tg-lp-tune-buzzer-label');
    const submittedBox = document.getElementById('tg-lp-tune-submitted-state');
    const submittedLabelEl = document.getElementById('tg-lp-tune-submitted-label');
    const submittedAnsEl = document.getElementById('tg-lp-tune-submitted-answer');
    const submittedTimeEl = document.getElementById('tg-lp-tune-submitted-time');
    if (!modal) return;

    if (!state || !state.active || !state.roundId) {
      clearTuneCountdown();
      modal.classList.remove('is-open');
      syncScrollLock();
      return;
    }

    const isBuzzer = state.mode === 'buzzer';
    const sessionKey = getTuneSessionKey(state);
    const durationSec = Math.min(TUNE_MAX_DURATION_SEC, Number(state.durationSec) || TUNE_MAX_DURATION_SEC);

    if (isInitialSnap && !modal.classList.contains('is-open')) {
      const refStartMs = toMillis(state.startedAt) || Number(state.startedAtMs) || 0;
      const staleLimitMs = isBuzzer ? 30 * 60 * 1000 : (durationSec + 5) * 1000;
      if (refStartMs && (Date.now() - refStartMs) > staleLimitMs) {
        dismissedTuneSessionKey = sessionKey;
        return;
      }
    }

    const prevSessionKey = modal.getAttribute('data-session-key') || '';
    if (prevSessionKey !== sessionKey) {
      modal.setAttribute('data-session-key', sessionKey);
      if (dismissedTuneSessionKey !== sessionKey) dismissedTuneSessionKey = '';
      if (expiredTuneSessionKey !== sessionKey) expiredTuneSessionKey = '';
      if (answerInput) answerInput.value = '';
    }

    if (dismissedTuneSessionKey === sessionKey || (!isBuzzer && expiredTuneSessionKey === sessionKey)) {
      clearTuneCountdown();
      modal.classList.remove('is-open');
      syncScrollLock();
      return;
    }

    if (iconEl) iconEl.textContent = isBuzzer ? 'notifications_active' : 'music_note';
    if (eyebrowEl) eyebrowEl.textContent = isBuzzer ? 'Name That Tune · Live Buzzer' : 'Name That Tune · 10s Only';
    if (titleEl) {
      titleEl.textContent = String(state.promptLabel || `Song #${state.roundNumber || 1}`).trim();
    }

    const profile = resolveGuestProfile();
    if (profile && profile.name) {
      if (nameWrap) nameWrap.style.display = 'none';
      if (playerTagEl) {
        playerTagEl.textContent = isBuzzer
          ? `Buzzing as ${profile.name}${profile.family ? ` (Team ${profile.family})` : ''}`
          : `Answering as ${profile.name}${profile.family ? ` (Team ${profile.family})` : ''}`;
      }
    } else {
      if (nameWrap) nameWrap.style.display = 'block';
      if (playerTagEl) {
        playerTagEl.textContent = isBuzzer
          ? 'Enter your name then slam BUZZ IN!'
          : 'Enter your name and song guess fast!';
      }
    }

    if (answerWrap) answerWrap.style.display = isBuzzer ? 'none' : 'block';
    if (submitBtn) submitBtn.style.display = isBuzzer ? 'none' : '';
    if (buzzerWrap) buzzerWrap.style.display = isBuzzer ? 'block' : 'none';
    if (buzzerBtn) buzzerBtn.disabled = false;
    if (buzzerLabel) buzzerLabel.textContent = 'BUZZ IN!';

    const submitted = readSubmittedTuneRecord(state.roundId);
    if (submitted) {
      if (formEl) formEl.style.display = 'none';
      if (submittedBox) submittedBox.style.display = 'block';
      if (submittedLabelEl) submittedLabelEl.textContent = isBuzzer ? 'Buzzed In!' : 'Answer Locked In!';
      if (submittedAnsEl) submittedAnsEl.textContent = isBuzzer ? 'Look at the TV screen!' : (submitted.answer || '');
      if (submittedTimeEl) submittedTimeEl.textContent = submitted.timeLabel ? `${isBuzzer ? 'Buzzed' : 'Submitted'} at ${submitted.timeLabel}` : 'Locked in!';
    } else {
      if (formEl) formEl.style.display = 'flex';
      if (submittedBox) submittedBox.style.display = 'none';
    }

    const wasOpen = modal.classList.contains('is-open');
    modal.classList.add('is-open');
    syncScrollLock();

    if (lastSoundedTuneSessionKey !== sessionKey && !submitted) {
      lastSoundedTuneSessionKey = sessionKey;
      playChime(false);
    }

    if (isBuzzer) {
      clearTuneCountdown();
      if (timerWrap) timerWrap.style.display = 'none';
    } else {
      if (timerWrap) timerWrap.style.display = 'block';
      if (activeTuneTimerSessionKey !== sessionKey) {
        clearTuneCountdown();
        activeTuneTimerSessionKey = sessionKey;
        activeTuneLocalStart = Date.now();
        const totalMs = durationSec * 1000;

        const tickTune = () => {
          const elapsed = Date.now() - activeTuneLocalStart;
          const leftMs = Math.max(0, totalMs - elapsed);
          const leftSec = Math.ceil(leftMs / 1000);
          const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
          if (timerText) timerText.textContent = `${leftSec}s`;
          if (timerBar) timerBar.style.width = `${pct.toFixed(1)}%`;

          if (leftMs <= 0) {
            clearTuneCountdown();
            expiredTuneSessionKey = sessionKey;
            modal.classList.remove('is-open');
            syncScrollLock();
          }
        };

        tickTune();
        tuneCountdownInterval = setInterval(tickTune, 100);
      }
    }

    if (!wasOpen && !submitted) {
      setTimeout(() => {
        if (isBuzzer) {
          if (!(profile && profile.name)) nameInput?.focus();
        } else {
          if (profile && profile.name) answerInput?.focus();
          else nameInput?.focus();
        }
      }, 90);
    }
  }

  async function submitTuneEntry({ isBuzzer = false } = {}) {
    if (tuneSubmitting || !liveTuneState?.active || !liveTuneState?.roundId) return;
    if (!isBuzzer && expiredTuneSessionKey === getTuneSessionKey(liveTuneState)) return;

    const profile = resolveGuestProfile();
    const nameInput = document.getElementById('tg-lp-tune-name-input');
    const answerInput = document.getElementById('tg-lp-tune-answer-input');
    const submitBtn = document.getElementById('tg-lp-tune-submit-btn');
    const submitLabel = document.getElementById('tg-lp-tune-submit-label');
    const buzzerBtn = document.getElementById('tg-lp-tune-buzzer-btn');
    const buzzerLabel = document.getElementById('tg-lp-tune-buzzer-label');

    const playerName = String(profile?.name || nameInput?.value || '').trim();
    const playerFamily = String(profile?.family || '').trim();
    const answer = isBuzzer ? 'BUZZED IN!' : String(answerInput?.value || '').trim();

    if (!playerName) {
      showToast('Please enter your name first!');
      nameInput?.focus();
      return;
    }
    if (!isBuzzer && !answer) {
      showToast('Type your song answer first!');
      answerInput?.focus();
      return;
    }

    if (!profile?.name) {
      saveFallbackGuestProfile(playerName, playerFamily);
    }

    if (isBuzzer) {
      playBuzzerSound();
      try { navigator.vibrate?.(80); } catch (_) {}
    }

    const roundId = liveTuneState.roundId;
    const guestKey = String(profile?.guestKey || `${playerName.toLowerCase()}__${playerFamily.toLowerCase()}`);
    const slug = guestKey.toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 64) || 'guest';
    const docId = `tune_ans_${roundId}_${slug}`;

    tuneSubmitting = true;
    if (submitBtn) submitBtn.disabled = true;
    if (submitLabel) submitLabel.textContent = 'Sending...';
    if (buzzerBtn) {
      buzzerBtn.disabled = true;
      buzzerBtn.style.transform = 'scale(0.94)';
    }
    if (buzzerLabel) buzzerLabel.textContent = 'BUZZING...';

    try {
      const nowMs = Date.now();
      await setDoc(doc(db, 'lucky_drops', docId), {
        type: 'tune_answer',
        mode: isBuzzer ? 'buzzer' : 'typing',
        roundId,
        roundNumber: Number(liveTuneState.roundNumber) || 1,
        guestKey,
        playerName,
        playerFamily,
        answer,
        submittedAt: serverTimestamp(),
        clientSubmittedAtMs: nowMs
      });
      const d = new Date(nowMs);
      const baseTime = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
      const tenths = Math.floor((nowMs % 1000) / 100);
      const timeLabel = baseTime.replace(/(\d{2}:\d{2}:\d{2})/, `$1.${tenths}`);
      saveSubmittedTuneRecord(roundId, { answer, timeLabel, mode: isBuzzer ? 'buzzer' : 'typing' });
      renderTuneAnswerModal(liveTuneState);
      showToast(isBuzzer ? 'BUZZED IN! Check the TV screen!' : 'Answer submitted!');
    } catch (err) {
      console.error('Submit tune answer error:', err);
      showToast(isBuzzer ? 'Signal hiccup — tap BUZZ IN again!' : 'Signal hiccup — tap Submit Answer again!');
    } finally {
      tuneSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
      if (submitLabel) submitLabel.textContent = 'Submit Answer';
      if (buzzerBtn) {
        buzzerBtn.disabled = false;
        buzzerBtn.style.transform = '';
      }
      if (buzzerLabel) buzzerLabel.textContent = 'BUZZ IN!';
    }
  }

  document.getElementById('tg-lp-tune-close')?.addEventListener('click', closeTuneAnswerModal);
  document.getElementById('tg-lp-tune-done-btn')?.addEventListener('click', closeTuneAnswerModal);

  document.getElementById('tg-lp-tune-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitTuneEntry({ isBuzzer: liveTuneState?.mode === 'buzzer' });
  });

  document.getElementById('tg-lp-tune-buzzer-btn')?.addEventListener('click', () => {
    submitTuneEntry({ isBuzzer: true });
  });

  onSnapshot(
    TUNE_STATE_REF,
    (snap) => {
      const isInitialSnap = !hasSeenInitialTuneSnap;
      hasSeenInitialTuneSnap = true;
      liveTuneState = snap.exists() ? snap.data() : null;
      renderTuneAnswerModal(liveTuneState, { isInitialSnap });
    },
    (err) => {
      console.error('Name That Tune listener error:', err);
    }
  );

  // ==========================================================
  // 3. HUMAN BINGO CARD CREATION REDIRECT POP-UP
  // ==========================================================
  const isAlreadyOnBingoPage = /bingo\.html$/i.test(window.location.pathname);
  if (!isAlreadyOnBingoPage) {
    const BINGO_PROMPT_REF = doc(db, 'lucky_drops', 'bingo_prompt');
    let liveBingoPrompt = null;
    let hasSeenInitialBingoSnap = false;
    let dismissedBingoPromptId = '';
    let soundedBingoPromptId = '';

    function closeBingoPromptModal() {
      if (liveBingoPrompt?.promptId) {
        dismissedBingoPromptId = liveBingoPrompt.promptId;
      }
      document.getElementById('tg-lp-bingo-modal')?.classList.remove('is-open');
      syncScrollLock();
    }

    function renderBingoPromptModal(data, { isInitialSnap = false } = {}) {
      const modal = document.getElementById('tg-lp-bingo-modal');
      const titleEl = document.getElementById('tg-lp-bingo-title');
      const msgEl = document.getElementById('tg-lp-bingo-msg');
      const ctaLabelEl = document.getElementById('tg-lp-bingo-cta-label');
      if (!modal) return;

      if (!data || !data.active || !data.promptId) {
        modal.classList.remove('is-open');
        syncScrollLock();
        return;
      }

      if (isInitialSnap && !modal.classList.contains('is-open')) {
        const refMs = toMillis(data.updatedAt) || Number(data.createdAtMs) || 0;
        if (refMs && (Date.now() - refMs) > 30 * 60 * 1000) {
          dismissedBingoPromptId = data.promptId;
          return;
        }
      }

      if (dismissedBingoPromptId === data.promptId) {
        modal.classList.remove('is-open');
        syncScrollLock();
        return;
      }

      if (titleEl) titleEl.textContent = String(data.title || 'Build Your Human Bingo Card!').trim();
      if (msgEl) {
        msgEl.textContent = String(data.message || 'Tap below to create and lock in your unique Human Bingo card before we start!').trim();
      }
      if (ctaLabelEl) ctaLabelEl.textContent = String(data.ctaLabel || 'Create My Bingo Card').trim();

      modal.classList.add('is-open');
      syncScrollLock();
      if (soundedBingoPromptId !== data.promptId) {
        soundedBingoPromptId = data.promptId;
        playChime(false);
      }
    }

    document.getElementById('tg-lp-bingo-close')?.addEventListener('click', closeBingoPromptModal);
    document.getElementById('tg-lp-bingo-later')?.addEventListener('click', closeBingoPromptModal);

    onSnapshot(
      BINGO_PROMPT_REF,
      (snap) => {
        const isInitialSnap = !hasSeenInitialBingoSnap;
        hasSeenInitialBingoSnap = true;
        liveBingoPrompt = snap.exists() ? snap.data() : null;
        renderBingoPromptModal(liveBingoPrompt, { isInitialSnap });
      },
      (err) => {
        console.error('Bingo prompt listener error:', err);
      }
    );
  }
})();
