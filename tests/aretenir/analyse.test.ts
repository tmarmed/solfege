// À retenir : du texte lu sur les pages d'essai (tests/aretenir/*.txt, lus par Tesseract sur les
// images *.jpg) jusqu'aux points à retenir et aux liens question → points.
// Usage : npx tsx tests/aretenir/analyse.test.ts   (VERBEUX=1 : tout le détail)
import fs from 'node:fs';
import path from 'node:path';
import { extraireExercice, extrairePoints, noter, reconnaitre, relier } from '../../src/aretenir/analyse';
import { lireVocabulaire, proximiteDe } from '../../src/aretenir/vocabulaire';

const ici = path.dirname(new URL(import.meta.url).pathname);
const lire = (n: string) => fs.readFileSync(path.join(ici, n), 'utf8');
const modeles = path.join(ici, '../../public/models/aretenir');
const b = fs.readFileSync(path.join(modeles, 'vecteurs-fr.bin'));
const proximite = proximiteDe(lireVocabulaire(fs.readFileSync(path.join(modeles, 'mots-fr.txt'), 'utf8'), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));

let rates = 0;
const ok = (vrai: boolean, texte: string) => { console.log(`${vrai ? 'ok ' : 'RATÉ'} — ${texte}`); if (!vrai) rates++; };

// Ce qu'un professeur attend : les points du cours à utiliser pour chaque question (par leur nom).
const ATTENDU: Record<string, { matiere: string; points: number; liens: string[][] }> = {
  maths: { matiere: 'Mathématiques', points: 5, liens: [['Pythagore'], ['Trigonométrie'], ['Thalès'], ['Aire'], ['Thalès', 'Réciproque']] },
  geo: { matiere: 'Géographie', points: 5, liens: [['Aire urbaine'], ['Périurbanisation'], ['Métropole', 'aires urbaines']] },
};

let justes = 0, partiels = 0, total = 0;
for (const [nom, attendu] of Object.entries(ATTENDU)) {
  const cours = lire(`${nom}-cours.txt`), exo = lire(`${nom}-exercice.txt`);
  const rc = reconnaitre(cours), re = reconnaitre(exo);
  ok(rc.genre === 'cours' && re.genre === 'exercices', `${nom} : cours et exercices reconnus (${rc.genre}, ${re.genre})`);
  ok(rc.matiere === attendu.matiere, `${nom} : matière du cours (${rc.matiere})`);
  const points = extrairePoints(cours);
  ok(points.length === attendu.points, `${nom} : ${points.length} points à retenir (attendu ${attendu.points})`);
  if (process.env.VERBEUX) for (const p of points) console.log(`   ${p.id} · ${p.type} · ${p.nom} — ${p.texte}${p.usage ? `  [${p.usage}]` : ''}`);
  const exercice = relier(extraireExercice(exo, 'E1', 'Exercice 1'), points, proximite);
  ok(exercice.questions.length === attendu.liens.length, `${nom} : ${exercice.questions.length} questions (attendu ${attendu.liens.length})`);
  exercice.questions.forEach((q, i) => {
    const trouves = q.points.map((id) => points.find((p) => p.id === id)!.nom);
    const voulus = attendu.liens[i] ?? [];
    const bons = voulus.filter((v) => trouves.some((t) => t.toLowerCase().includes(v.toLowerCase())));
    total++;
    const juste = bons.length === voulus.length && trouves.length === voulus.length;
    if (juste) justes++; else if (bons.length) partiels++;
    console.log(`   Q${q.n} ${juste ? 'juste  ' : bons.length ? 'partiel' : 'faux   '} : trouvé [${trouves.join(' + ')}], attendu [${voulus.join(' + ')}] — ${q.pourquoi}`);
    if (process.env.VERBEUX) console.log('      ' + noter(q.texte, exercice.enonce, points, proximite).map((n) => `${n.id} ${n.score.toFixed(2)}`).join('  '));
  });
}
console.log(`\nLiens question → points : ${justes} justes, ${partiels} en partie justes, ${total - justes - partiels} faux, sur ${total}.`);
if (rates) { console.log(`${rates} vérification(s) ratée(s)`); process.exit(1); }
console.log('Lecture et découpage : tout est bon');
