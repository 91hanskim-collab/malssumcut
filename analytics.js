/* Optional Google Analytics for the published 말씀컷 web app. */
(() => {
  'use strict';
  const measurementId = 'G-FQYDZE294E';
  const preferenceKey = 'malssumcut.analyticsConsent';
  const pageLocation = 'https://91hanskim-collab.github.io/malssumcut/';
  const production = location.hostname === '91hanskim-collab.github.io' &&
    (location.pathname === '/malssumcut' || location.pathname.startsWith('/malssumcut/'));
  const events = new Set(['analysis_started', 'analysis_completed', 'edit_requested',
    'export_completed', 'youtube_upload_completed']);
  let enabled = false;
  let preference = null;
  try { preference = localStorage.getItem(preferenceKey); } catch (_) {}
  function enable() {
    if (!production || enabled) return;
    enabled = true;
    window['ga-disable-' + measurementId] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    let referrer = '';
    try {
      const url = new URL(document.referrer);
      if (url.origin !== location.origin && /^https?:$/.test(url.protocol)) referrer = url.origin + '/';
    } catch (_) {}
    window.gtag('js', new Date());
    window.gtag('config', measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: pageLocation,
      page_referrer: referrer,
      page_title: '말씀컷 웹'
    });
    window.gtag('event', 'page_view', {page_location: pageLocation, page_referrer: referrer, page_title: '말씀컷 웹'});
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
    document.head.appendChild(script);
  }
  function track(name) {
    if (enabled && events.has(name)) window.gtag('event', name);
  }
  window.MalssumMetrics = Object.freeze({track});
  function start() {
    if (!production) return;
    const banner = document.getElementById('analytics-consent');
    const settings = document.getElementById('analytics-settings');
    if (!banner || !settings) return;
    function choose(value) {
      preference = value;
      try { localStorage.setItem(preferenceKey, value); } catch (_) {}
      banner.hidden = true;
      if (value === 'yes') enable();
      else if (enabled) {
        enabled = false;
        window['ga-disable-' + measurementId] = true;
        // Reload to stop the loaded tag from running on this page.
        location.reload();
      }
    }
    document.getElementById('analytics-yes').addEventListener('click', () => choose('yes'));
    document.getElementById('analytics-no').addEventListener('click', () => choose('no'));
    settings.addEventListener('click', () => { banner.hidden = false; });
    settings.hidden = false;
    if (preference === 'yes') enable();
    if (preference !== 'yes' && preference !== 'no') banner.hidden = false;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
