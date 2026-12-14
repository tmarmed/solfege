// Fabrique les exemples du mode démo d'À retenir (public/exemples-aretenir/) à partir des pages de test :
// les points à retenir sont ceux que l'application extrait vraiment du texte lu ; les liens
// question → points, les explications et les réponses sont rédigés à la main (le modèle à atteindre).
//   npx tsx tests/aretenir/exemples.ts
import fs from 'node:fs';
import path from 'node:path';
import { elementsFiche, extraireExercice, extrairePoints, reconnaitre } from '../../src/aretenir/analyse';
import type { Fiche } from '../../src/aretenir/analyse';

const ici = path.dirname(new URL(import.meta.url).pathname);
const sortie = path.join(ici, '../../public/exemples-aretenir');
fs.mkdirSync(sortie, { recursive: true });
const lire = (nom: string) => fs.readFileSync(path.join(ici, nom), 'utf8');

const EXEMPLES = [
  {
    id: 'maths', titre: 'Exemple 1 — Triangle rectangle et droites parallèles', date: '2026-12-14T10:00:00.000Z', niveau: '3ᵉ',
    acquis: ['racine carrée', 'produit en croix', 'arrondi', 'touches cos⁻¹, sin⁻¹ et tan⁻¹ de la calculatrice'],
    questions: [
      { points: ['R1'], pourquoi: 'ABC est rectangle en B et on cherche le troisième côté.', reponse: 'AC² = AB² + BC² = 6² + 8² = 100, donc AC = 10 cm.' },
      { points: ['R3'], pourquoi: 'On connaît le côté opposé (BC) et le côté adjacent (AB) : c’est la tangente.', reponse: 'tan(BAC) = BC / AB = 8 / 6, donc BAC ≈ 53°.' },
      { points: ['R4'], pourquoi: '(MN) est parallèle à (BC), avec M sur [AB] et N sur [AC].', reponse: 'AM / AB = MN / BC, donc MN = 4,5 × 8 / 6 = 6 cm.' },
      { points: ['R5'], pourquoi: 'Aire de ABC moins aire de AMN (la formule sert deux fois). On réutilise MN, trouvé à la question 3.', reponse: 'Aire de ABC = 6 × 8 / 2 = 24 cm². Aire de AMN = 4,5 × 6 / 2 = 13,5 cm². Aire de MBCN = 24 − 13,5 = 10,5 cm².' },
      { points: ['R4', 'R2'], pourquoi: 'D’abord Thalès pour trouver AN, puis la réciproque de Pythagore avec les trois côtés.', reponse: 'Thalès : AN / AC = AM / AB, donc AN = 10 × 4,5 / 6 = 7,5 cm. Puis AM² + MN² = 20,25 + 36 = 56,25 et AN² = 7,5² = 56,25. Il y a égalité : AMN est rectangle en M.' },
    ],
  },
  {
    id: 'geo', titre: 'Exemple 2 — Les aires urbaines en France', date: '2026-12-14T09:00:00.000Z', niveau: '3ᵉ',
    acquis: ['lire une carte et sa légende', 'situer les grandes villes françaises'],
    questions: [
      { points: ['R2'], pourquoi: 'Il faut situer son logement parmi les trois parties d’une aire urbaine.', reponse: 'Dans la couronne périurbaine : une commune éloignée du centre, d’où l’on vient chaque jour travailler en ville.' },
      { points: ['R5'], pourquoi: 'Un pavillon loin du centre et un trajet en voiture sont les signes à reconnaître.', reponse: 'La périurbanisation : la ville s’étend sur les campagnes, avec des maisons individuelles et des trajets quotidiens en voiture.' },
      { points: ['R4', 'R3'], pourquoi: 'La définition donne les critères ; le repère situe Lyon parmi les plus grandes villes.', reponse: 'Lyon est l’une des plus grandes aires urbaines de France. Elle concentre des emplois qualifiés et des sièges d’entreprises, comme à la Part-Dieu, et attire des habitants venus de loin pour y travailler.' },
    ],
  },
];

const index = EXEMPLES.map((e) => {
  const cours = lire(`${e.id}-cours.txt`);
  const exercice = extraireExercice(lire(`${e.id}-exercice.txt`), 'E1', 'Exercice 1');
  if (exercice.questions.length !== e.questions.length) throw new Error(`${e.id} : ${exercice.questions.length} questions lues, ${e.questions.length} attendues`);
  const fiche: Fiche = {
    matiere: reconnaitre(cours).matiere, niveau: e.niveau, pages: 1, points: extrairePoints(cours), acquis: e.acquis,
    exercices: [{ ...exercice, questions: exercice.questions.map((q, i) => ({ ...q, ...e.questions[i] })) }],
  };
  fs.writeFileSync(path.join(sortie, `${e.id}.fiche.json`), JSON.stringify(fiche));
  const fichier = (name: string, kind: string, cle: string) => ({ name, kind, fileId: `exemple-${e.id}|${kind}|${cle}` });
  return {
    id: `exemple-${e.id}`, titre: e.titre, date: e.date, statut: 'termine', instruments: elementsFiche(fiche),
    fichiers: [fichier('Cours - page 1.jpg', 'image', `${e.id}-cours.jpg`), fichier('Exercice 1 - page 1.jpg', 'image', `${e.id}-exercice.jpg`), fichier('fiche.json', 'analyse', `${e.id}.fiche.json`)],
  };
});
fs.writeFileSync(path.join(sortie, 'index.json'), JSON.stringify(index));
console.log('exemples écrits :', index.map((e) => e.titre).join(' ; '));
