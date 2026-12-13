import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    registerSW({ immediate: true });
  }
  if (!document.querySelector('script[data-eco-switcher]')) {
    const switcherScript = document.createElement('script');
    switcherScript.type = 'module';
    switcherScript.src = '/eco/app-switcher.js';
    switcherScript.dataset.ecoSwitcher = 'true';
    switcherScript.onerror = () => {
      // Fail soft per ECOSYSTEM_CONTRACTS.md §7A
    };
    document.head.appendChild(switcherScript);
  }
}

createRoot(document.getElementById('root')!).render(<App />);
