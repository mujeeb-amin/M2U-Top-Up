import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App.jsx';
import { LanguageProvider } from './i18n/LanguageProvider.jsx';
import './styles.css';

const updateCopy = {
  en: 'An Afghan Power update is ready. Reload now? Unsaved form changes will be lost.',
  'ps-AF': 'د افغان پاور نوې بڼه چمتو ده. پاڼه اوس بیا پرانیزئ؟ د فورم ناخوندي بدلونونه به له منځه لاړ شي.',
  'fa-AF': 'نسخهٔ تازهٔ افغان پاور آماده است. صفحه دوباره بار شود؟ تغییرات ذخیره‌نشدهٔ فرم از دست می‌رود.',
};

function updateMessage() {
  try {
    return updateCopy[window.localStorage.getItem('m2u-topup.language')] || updateCopy.en;
  } catch {
    return updateCopy.en;
  }
}

async function registerServiceWorker() {
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    const offeredWorkers = new WeakSet();

    function offerUpdate() {
      const worker = registration.waiting;
      if (!worker || !navigator.serviceWorker.controller || offeredWorkers.has(worker)) return;
      offeredWorkers.add(worker);
      if (!window.confirm(updateMessage())) return;

      navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
      worker.postMessage('SKIP_WAITING');
    }

    function watchInstall() {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', offerUpdate);
    }

    registration.addEventListener('updatefound', watchInstall);
    watchInstall();
    offerUpdate();
    window.setInterval(() => {
      if (navigator.onLine) registration.update().catch(() => {});
    }, 60 * 60 * 1000);
  } catch {
    // Service worker registration can be unavailable in a normal web session.
  }
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', registerServiceWorker, { once: true });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('afghan-power-install-prompt', { detail: event }));
  });
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>,
);
