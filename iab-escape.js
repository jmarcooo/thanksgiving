(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;

  const ua = navigator.userAgent || navigator.vendor || '';

  // Detect common social/chat in-app browsers (Facebook Messenger, Facebook, Instagram, TikTok, Viber, Line, etc.)
  const isMessenger = /\b(FBAN\/Messenger|MessengerForiOS|MessengerLiteForiOS|Orca-Android)\b/i.test(ua);
  const isFacebook = !isMessenger && /\b(FBAN|FBAV|FB_IAB)\b/i.test(ua);
  const isInstagram = /\bInstagram\b/i.test(ua);
  const isTikTok = /\b(BytedanceWebview|musical_ly|TikTok)\b/i.test(ua);
  const isViber = /\bViber\b/i.test(ua);
  const isLine = /\bLine\//i.test(ua);
  const isSnapchat = /\bSnapchat\b/i.test(ua);
  const isTwitter = /\bTwitter\b/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroidWebView = isAndroid && /;\s*wv\)/i.test(ua);

  const isInAppBrowser = (
    isMessenger
    || isFacebook
    || isInstagram
    || isTikTok
    || isViber
    || isLine
    || isSnapchat
    || isTwitter
    || isAndroidWebView
  );

  if (!isInAppBrowser) return;

  const DISMISS_KEY = 'tg2026_iab_dismissed';
  const AUTO_TRIED_KEY = 'tg2026_iab_auto_tried';

  const appName = isMessenger
    ? 'Messenger'
    : isFacebook
      ? 'Facebook'
      : isInstagram
        ? 'Instagram'
        : isTikTok
          ? 'TikTok'
          : isViber
            ? 'Viber'
            : isLine
              ? 'LINE'
              : 'this app';

  const currentUrl = window.location.href;
  const scheme = window.location.protocol === 'http:' ? 'http' : 'https';
  const urlWithoutScheme = currentUrl.replace(/^https?:\/\//i, '');
  const encodedFallback = encodeURIComponent(currentUrl);
  const androidIntentUrl =
    `intent://${urlWithoutScheme}#Intent;scheme=${scheme};action=android.intent.action.VIEW;` +
    `category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodedFallback};end`;
  const androidChromeIntentUrl =
    `intent://${urlWithoutScheme}#Intent;scheme=${scheme};package=com.android.chrome;` +
    `action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;` +
    `S.browser_fallback_url=${encodedFallback};end`;
  const iosSafariUrl = `x-safari-${scheme}://${urlWithoutScheme}`;
  const iosChromeUrl = `${scheme === 'https' ? 'googlechromes' : 'googlechrome'}://${urlWithoutScheme}`;

  // On Android in-app browsers, attempt automatic handoff to the user's default browser once per tab
  if (isAndroid) {
    let alreadyTried = false;
    try {
      alreadyTried = sessionStorage.getItem(AUTO_TRIED_KEY) === '1';
      if (!alreadyTried) sessionStorage.setItem(AUTO_TRIED_KEY, '1');
    } catch (_) {}

    if (!alreadyTried) {
      setTimeout(() => {
        try {
          window.location.href = androidIntentUrl;
        } catch (_) {}
      }, 120);
    }
  }

  // Respect user's choice if they already tapped "Continue" in this session
  try {
    if (sessionStorage.getItem(DISMISS_KEY) === '1') return;
  } catch (_) {}

  function mountPrompt() {
    if (!document.body || document.getElementById('tg-iab-overlay')) return;

    const style = document.createElement('style');
    style.id = 'tg-iab-style';
    style.textContent = `
      #tg-iab-overlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: rgba(24, 15, 13, 0.72);
        backdrop-filter: blur(7px);
        -webkit-backdrop-filter: blur(7px);
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 16px;
        padding-bottom: max(18px, env(safe-area-inset-bottom));
        font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        animation: tgIabFade 180ms ease-out;
      }
      @media (min-width: 560px) {
        #tg-iab-overlay { align-items: center; }
      }
      @keyframes tgIabFade {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      #tg-iab-card {
        width: min(100%, 410px);
        background: #fbf9f5;
        color: #1b1c1a;
        border: 1px solid rgba(128, 14, 19, 0.18);
        border-radius: 22px;
        padding: 20px 18px 18px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.36);
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .tg-iab-top {
        display: flex;
        align-items: flex-start;
        gap: 12px;
      }
      .tg-iab-badge {
        width: 42px;
        height: 42px;
        border-radius: 13px;
        background: rgba(128, 14, 19, 0.1);
        color: #800e13;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
        font-size: 22px;
      }
      .tg-iab-eyebrow {
        margin: 0 0 2px;
        font-size: 10.5px;
        font-weight: 700;
        letter-spacing: 0.11em;
        text-transform: uppercase;
        color: #800e13;
      }
      .tg-iab-title {
        margin: 0;
        font-family: "Playfair Display", Georgia, serif;
        font-size: 20px;
        line-height: 1.2;
        color: #5b0006;
      }
      .tg-iab-desc {
        margin: 0;
        font-size: 13px;
        line-height: 1.5;
        color: #58413f;
      }
      .tg-iab-steps {
        background: #f5f3ef;
        border: 1px solid rgba(140, 113, 110, 0.24);
        border-radius: 14px;
        padding: 11px 13px;
        font-size: 12.5px;
        line-height: 1.5;
        color: #2f2422;
      }
      .tg-iab-steps strong {
        color: #5b0006;
      }
      .tg-iab-status {
        display: none;
        margin: 0;
        font-size: 12px;
        line-height: 1.45;
        color: #800e13;
        text-align: center;
        font-weight: 600;
      }
      .tg-iab-actions {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 2px;
      }
      .tg-iab-btn {
        width: 100%;
        min-height: 44px;
        border-radius: 12px;
        padding: 10px 14px;
        font-size: 14px;
        font-weight: 700;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        cursor: pointer;
        border: 1px solid transparent;
        box-sizing: border-box;
        transition: opacity 140ms ease, transform 140ms ease;
      }
      .tg-iab-btn:active { transform: scale(0.985); }
      .tg-iab-btn--primary {
        background: #800e13;
        color: #ffffff;
      }
      .tg-iab-btn--secondary {
        background: #ffffff;
        color: #5b0006;
        border-color: rgba(128, 14, 19, 0.24);
      }
      .tg-iab-btn--ghost {
        background: transparent;
        color: #6b5654;
        min-height: 36px;
        font-size: 12.5px;
        font-weight: 600;
      }
    `;
    document.head.appendChild(style);

    const iosStepHtml = isMessenger || isFacebook
      ? 'Tap <strong>Open in Safari</strong> or <strong>Open in Chrome</strong> below — or tap <strong>⋯</strong> (top/bottom right) &rarr; <strong>“Open in External Browser”</strong>.'
      : isInstagram
        ? 'Tap <strong>Open in Safari</strong> or <strong>Open in Chrome</strong> below — or tap <strong>⋯</strong> (top right) &rarr; <strong>“Open in external browser”</strong>.'
        : 'Tap <strong>Open in Safari</strong> or <strong>Open in Chrome</strong> below — or tap <strong>⋯</strong> &rarr; <strong>“Open in Safari / Browser”</strong>.';

    const androidStepHtml =
      'Tap <strong>Open in Default Browser</strong> or <strong>Open in Chrome</strong> below — or tap <strong>⋮</strong> (top right) &rarr; <strong>“Open in browser”</strong>.';

    const actionsHtml = isIOS
      ? `
          <a id="tg-iab-safari-btn" class="tg-iab-btn tg-iab-btn--primary" href="${iosSafariUrl}">Open in Safari</a>
          <a id="tg-iab-chrome-btn" class="tg-iab-btn tg-iab-btn--secondary" href="${iosChromeUrl}">Open in Chrome</a>
          <button type="button" id="tg-iab-dismiss-btn" class="tg-iab-btn tg-iab-btn--ghost">Continue inside ${appName}</button>
        `
      : `
          <a id="tg-iab-open-btn" class="tg-iab-btn tg-iab-btn--primary" href="${androidIntentUrl}">Open in Default Browser</a>
          <a id="tg-iab-chrome-btn" class="tg-iab-btn tg-iab-btn--secondary" href="${androidChromeIntentUrl}">Open in Chrome</a>
          <button type="button" id="tg-iab-dismiss-btn" class="tg-iab-btn tg-iab-btn--ghost">Continue inside ${appName}</button>
        `;

    const overlay = document.createElement('div');
    overlay.id = 'tg-iab-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'tg-iab-title');

    overlay.innerHTML = `
      <div id="tg-iab-card">
        <div class="tg-iab-top">
          <span class="tg-iab-badge" aria-hidden="true">&#8599;</span>
          <div>
            <p class="tg-iab-eyebrow">Thanksgiving 2026</p>
            <h2 id="tg-iab-title" class="tg-iab-title">Open in ${isIOS ? 'Safari or Chrome' : 'Default Browser'}</h2>
          </div>
        </div>
        <p class="tg-iab-desc">
          You’re viewing this inside <strong>${appName}’s</strong> built-in browser. Open in your default browser so your check-in stays saved, photos upload in full quality, and HD cards download smoothly.
        </p>
        <div class="tg-iab-steps">
          ${isIOS ? iosStepHtml : androidStepHtml}
        </div>
        <div class="tg-iab-actions">
          ${actionsHtml}
        </div>
        <p id="tg-iab-status" class="tg-iab-status" role="status"></p>
      </div>
    `;

    document.body.appendChild(overlay);

    const statusEl = document.getElementById('tg-iab-status');
    const dismissBtn = document.getElementById('tg-iab-dismiss-btn');

    const attachFallbackWatch = (btnId, browserLabel) => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      btn.addEventListener('click', () => {
        if (statusEl) {
          statusEl.style.display = 'none';
          statusEl.textContent = '';
        }
        setTimeout(() => {
          if (!document.hidden && statusEl) {
            statusEl.textContent = isIOS
              ? `${browserLabel} didn’t open automatically — tap ⋯ (top/bottom right) and choose “Open in External Browser”.`
              : `${browserLabel} didn’t open automatically — tap ⋮ (top right) and choose “Open in browser”.`;
            statusEl.style.display = 'block';
          }
        }, 1400);
      });
    };

    attachFallbackWatch('tg-iab-safari-btn', 'Safari');
    attachFallbackWatch('tg-iab-chrome-btn', 'Chrome');
    attachFallbackWatch('tg-iab-open-btn', 'Your browser');

    const closePrompt = () => {
      try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch (_) {}
      overlay.remove();
    };

    dismissBtn?.addEventListener('click', closePrompt);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closePrompt();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountPrompt, { once: true });
  } else {
    mountPrompt();
  }
})();
