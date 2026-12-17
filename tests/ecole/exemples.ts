// Refait les cours d'exemple du mode démo d'École (public/exemples-ecole/) à partir des découpages
// préparés de src/ecole/demo.ts : npx tsx tests/ecole/exemples.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { MECANIQUE, REVOLUTION, SUITES } from '../../src/ecole/demo';
import { coursDepuisIA, resume } from '../../src/ecole/modele';
import type { Cours, Noeud, Statut } from '../../src/ecole/modele';

const DOSSIER = new URL('../../public/exemples-ecole/', import.meta.url);
mkdirSync(DOSSIER, { recursive: true });

const marquer = (parties: Noeud[], statuts: Statut[]) => parties.forEach((p, i) => { p.statut = statuts[i] ?? 'a_lire'; });

const exemples: { cle: string; titre: string; date: string; cours: Cours }[] = [];
const mecanique = coursDepuisIA(MECANIQUE, { genre: 'fichiers', detail: 'Mécanique - chapitre 2.pdf' }, 'Claude');
marquer(mecanique.parties, ['finalise', 'finalise', 'en_cours']);
exemples.push({ cle: 'mecanique', titre: 'Exemple 1 — Mécanique du point', date: '2026-12-16T09:00:00.000Z', cours: mecanique });
const suites = coursDepuisIA(SUITES, { genre: 'saisie', detail: 'les suites numériques, terminale' }, 'DeepSeek');
exemples.push({ cle: 'suites', titre: 'Exemple 2 — Suites numériques', date: '2026-12-15T18:00:00.000Z', cours: suites });
const revolution = coursDepuisIA(REVOLUTION, { genre: 'lien', detail: 'https://fr.wikipedia.org/wiki/Révolution_française' }, 'Claude');
marquer(revolution.parties, ['finalise', 'finalise', 'finalise']);
exemples.push({ cle: 'revolution', titre: 'Exemple 3 — La Révolution française', date: '2026-12-14T10:00:00.000Z', cours: revolution });

const index = exemples.map(({ cle, titre, date, cours }) => {
  writeFileSync(new URL(`${cle}.cours.json`, DOSSIER), JSON.stringify({ ...cours, titre: titre.replace(/^Exemple \d — /, '') }));
  return {
    id: `exemple-${cle}`,
    titre,
    date,
    statut: 'termine',
    ...resume(cours),
    fichiers: [{ name: 'cours.json', kind: 'analyse', fileId: `exemple-${cle}|analyse|${cle}.cours.json` }],
  };
});
writeFileSync(new URL('index.json', DOSSIER), JSON.stringify(index));
console.log(`${index.length} exemples écrits dans public/exemples-ecole/`);
