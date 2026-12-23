// Refait les cours d'exemple du mode démo d'École (public/exemples-ecole/) à partir des découpages
// préparés de src/ecole/demo.ts : npx tsx tests/ecole/exemples.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { MECANIQUE, REVOLUTION, SUITES, exercicesDemo } from '../../src/ecole/demo';
import { coursDepuisIA, exercicesDepuisIA, pointsDesCours, resume } from '../../src/ecole/modele';
import type { Cours, Noeud, Statut } from '../../src/ecole/modele';
import * as dimensionnel from './cours/dimensionnel';
import * as culture from './cours/culture';
import * as sql from './cours/sql';
import * as donnees from './cours/donnees';
import * as evaluation from './cours/evaluation';
import * as agents from './cours/agents';
import * as reglementation from './cours/reglementation';
import * as cadrage from './cours/cadrage';
import * as communication from './cours/communication';
import { ARCHITECTE, FDE, INGENIEUR, SDD, SERIE_ARCHITECTE, SERIE_FDE, SERIE_INGENIEUR, SERIE_SDD, avecPoints } from './metiers';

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
const points = pointsDesCours([{ id: 'exemple-mecanique', cours: mecanique }]);
const serie: Cours = { sorte: 'exercices', titre: 'Mouvements', specialite: 'Physique', source: { genre: 'fichiers', detail: 'Exercices mouvements.jpg' }, ia: 'Claude', parties: exercicesDepuisIA(exercicesDemo(points), points) };
serie.parties[0].enfants[0].statut = 'finalise';
serie.parties[0].statut = 'en_cours';
exemples.push({ cle: 'mouvements', titre: 'Exemple 4 — Mouvements', date: '2026-12-16T18:00:00.000Z', cours: serie });
exemples.push({ cle: 'revolution', titre: 'Exemple 3 — La Révolution française', date: '2026-12-14T10:00:00.000Z', cours: revolution });

// Les métiers demandés (17 déc. 2026) et le SDD (23 déc. 2026) : un cours et une série d'exercices chacun, dans leur matière.
for (const [cle, d, serieTitres, date] of [['fde', FDE, SERIE_FDE, '2026-12-17T18:00:00.000Z'], ['architecte', ARCHITECTE, SERIE_ARCHITECTE, '2026-12-17T18:05:00.000Z'], ['ingenieur', INGENIEUR, SERIE_INGENIEUR, '2026-12-17T19:00:00.000Z'], ['sdd', SDD, SERIE_SDD, '2026-12-23T10:00:00.000Z'],
  // Neuf cours demandés le 23 déc. 2026 (un fichier chacun dans tests/ecole/cours/).
  ['dimensionnel', dimensionnel.COURS, dimensionnel.SERIE, '2026-12-23T14:00:00.000Z'],
  ['culture', culture.COURS, culture.SERIE, '2026-12-23T14:05:00.000Z'],
  ['sql', sql.COURS, sql.SERIE, '2026-12-23T14:10:00.000Z'],
  ['donnees', donnees.COURS, donnees.SERIE, '2026-12-23T14:15:00.000Z'],
  ['evaluation', evaluation.COURS, evaluation.SERIE, '2026-12-23T14:20:00.000Z'],
  ['agents', agents.COURS, agents.SERIE, '2026-12-23T14:25:00.000Z'],
  ['reglementation', reglementation.COURS, reglementation.SERIE, '2026-12-23T14:30:00.000Z'],
  ['cadrage', cadrage.COURS, cadrage.SERIE, '2026-12-23T14:35:00.000Z'],
  ['communication', communication.COURS, communication.SERIE, '2026-12-23T14:40:00.000Z'],
] as const) {
  const cours = coursDepuisIA(d, { genre: 'saisie', detail: `Cours préparé : ${d.specialite}` }, 'Claude');
  const pts = pointsDesCours([{ id: `exemple-${cle}`, cours }]);
  const exos: Cours = { sorte: 'exercices', titre: serieTitres.titre, specialite: d.specialite, source: { genre: 'saisie', detail: `Exercices préparés : ${d.specialite}` }, ia: 'Claude', parties: exercicesDepuisIA(avecPoints(serieTitres, pts), pts) };
  exemples.push({ cle, titre: d.titre, date, cours });
  exemples.push({ cle: `${cle}-exercices`, titre: serieTitres.titre, date: date.replace(':00.000Z', ':30.000Z'), cours: exos });
}

const index = exemples.map(({ cle, titre, date, cours }) => {
  const nom = cours.sorte === 'exercices' ? 'exercices.json' : 'cours.json';
  writeFileSync(new URL(`${cle}.${nom}`, DOSSIER), JSON.stringify({ sorte: 'cours', ...cours, titre: titre.replace(/^Exemple \d — /, '') }));
  return {
    id: `exemple-${cle}`,
    titre,
    date,
    statut: 'termine',
    ...resume(cours),
    fichiers: [{ name: nom, kind: 'analyse', fileId: `exemple-${cle}|analyse|${cle}.${nom}` }],
  };
});
writeFileSync(new URL('index.json', DOSSIER), JSON.stringify(index));
// Les cours préparés que la version Google dépose dans le compte de l'utilisateur (src/ecole/bibliotheque.ts) :
// tout sauf les exemples scolaires de la démo (« Exemple n — … »), chaque cours suivi de sa série d'exercices.
const prepares = exemples.filter((e) => !/^Exemple \d/.test(e.titre)).map(({ cle, titre, cours }) => ({
  cle, fichier: `${cle}.${cours.sorte === 'exercices' ? 'exercices.json' : 'cours.json'}`, titre, specialite: cours.specialite, sorte: cours.sorte ?? 'cours',
}));
writeFileSync(new URL('bibliotheque.json', DOSSIER), JSON.stringify(prepares));
console.log(`${index.length} exemples écrits dans public/exemples-ecole/`);
