import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './socle/App.tsx';
import { ACCUEIL, ATELIER } from './socle/application';
import { Accueil } from './socle/ui/Accueil';

// Toutes les applications sur un même site : changer d'application (l'ancre #solfege, #balade…) recharge la page.
if (ATELIER) window.addEventListener('hashchange', () => window.location.reload());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {ACCUEIL ? <Accueil /> : <App />}
  </StrictMode>,
);
