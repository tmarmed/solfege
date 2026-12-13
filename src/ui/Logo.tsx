// Logo de l'application (en-tête et écran de connexion) : une seule définition par application.

import { APPLICATION } from '../application';

const DESSINS = {
  // Note de musique
  solfege: (
    <path
      d="M26 44.5a6.5 6.5 0 1 1-3-5.48V18.5a2 2 0 0 1 1.5-1.94l18-4.5A2 2 0 0 1 45 14v24.5a6.5 6.5 0 1 1-3-5.48V22.06l-16 4V44.5z"
      fill="#fff"
    />
  ),
  // Personnage qui marche
  balade: (
    <g fill="#fff">
      <circle cx="35" cy="12" r="5" />
      <path d="M31 20.5a3 3 0 0 1 3.9-1.4l5.6 2.6a3 3 0 0 1 1.6 1.9l1.8 6.2 5.3 2.8a2.5 2.5 0 1 1-2.3 4.4l-6.2-3.3a2.5 2.5 0 0 1-1.2-1.5l-.7-2.4-2.6 8.6 6 5.6a3 3 0 0 1 .9 1.8l1.2 9.5a2.8 2.8 0 1 1-5.5.7l-1.1-8.5-6.5-6-2.8 6.6a3 3 0 0 1-.9 1.1l-7.2 5.6a2.8 2.8 0 1 1-3.4-4.4l6.6-5.1 6.8-16.4-3.3-1.3-3 5.4a2.5 2.5 0 1 1-4.4-2.4l4-7.2a2.5 2.5 0 0 1 1.3-1.1z" />
    </g>
  ),
} as const;

export function Logo({ grand = false }: { grand?: boolean }) {
  const taille = grand ? 40 : 22;
  return (
    <span className={grand ? 'logo logo-grand' : 'logo'} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={taille} height={taille}>{DESSINS[APPLICATION.id]}</svg>
    </span>
  );
}
