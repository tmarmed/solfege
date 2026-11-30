// Onglet « Nouveau » — version provisoire, remplacée par l'écran d'import.

import type { SongStorage } from '../types';

interface Props {
  storage: SongStorage;
  onSongChanged: () => void;
}

export function Nouveau(_props: Props) {
  return (
    <section className="carte">
      <h2>Nouveau</h2>
      <p className="discret">L’import d’un fichier audio arrive bientôt.</p>
    </section>
  );
}
