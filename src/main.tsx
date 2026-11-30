import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { reportWebVitals } from './utils/webVitals.ts';

// Política Cero Offline en Web: desregistrar cualquier Service Worker previo y purgar cachés de encuestas offline
if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        registrations.forEach((reg) => {
          reg.unregister().catch(() => {});
        });
      })
      .catch(() => {});
  }
  if ('caches' in window) {
    window.caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
      .catch(() => {});
  }
  try {
    Object.keys(localStorage).forEach((key) => {
      if (
        key.startsWith('votality_surveys_') ||
        key.startsWith('votality_survey_records') ||
        key === 'votality_active_form_fields' ||
        key === 'votality_form_fields' ||
        key.startsWith('votality_offline_')
      ) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // Ignorar errores de acceso a almacenamiento
  }
}

createRoot(document.getElementById('root')!).render(<App />);

// Monitoreo de rendimiento en tiempo real (RUM)
reportWebVitals();
