// Logo de l'application (en-tête et écran de connexion) : une seule définition par application.

import { APPLICATION } from '../application';

export function Logo({ grand = false }: { grand?: boolean }) {
  const taille = grand ? 40 : 22;
  return (
    <span className={grand ? 'logo logo-grand' : 'logo'} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={taille} height={taille}>{APPLICATION.logo}</svg>
    </span>
  );
}
