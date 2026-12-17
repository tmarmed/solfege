// École — le modèle, sans navigateur : npx tsx tests/ecole/modele.test.ts
// Arbre construit à partir de la réponse à plat de l'IA, renumérotation, avancement, recherche, versions.

import { MECANIQUE } from '../../src/ecole/demo';
import { appliquerVersion, chercher, construireArbre, contenuDe, coursDepuisIA, nombreElements, parcourir, remplacerBloc, resume, statutCours, trouver, versionnerBloc } from '../../src/ecole/modele';
import { allerA } from '../../src/socle/versionsBloc';

let echecs = 0;
const ok = (c: boolean, t: string) => { console.log(c ? 'ok  —' : 'ÉCHEC —', t); if (!c) echecs++; };

// 1. Arbre : profondeur illimitée, parents manquants créés, numéros refaits dans l'ordre.
const a = construireArbre({
  blocs: [{ id: '3', titre: 'C' }, { id: '1', titre: 'A' }, { id: '1.2.1', titre: 'A21' }, { id: '1.1', titre: 'A1' }],
  elements: [
    { bloc: '1.2.1', type: 'Formule', titre: 'f', retenir: 'x = 1', origine: 'o', page: 2 },
    { bloc: '', type: 'Inconnu', titre: 'r', retenir: 'r', origine: '', page: 0 },
  ],
});
ok(a.parties.map((p) => `${p.id}:${p.titre}`).join(',') === '1:A,2:C', `sommets renumérotés (${a.parties.map((p) => p.id + ':' + p.titre)})`);
ok(a.parties[0].enfants.map((p) => p.id).join(',') === '1.1,1.2', 'parent « 1.2 » créé');
ok(a.parties[0].enfants[1].enfants[0].elements[0].retenir === 'x = 1', 'élément rangé au niveau 3');
ok(a.elementsRacine[0].type === 'À retenir', 'type inconnu → « À retenir »');

// 2. Cours de démo
const cours = coursDepuisIA(MECANIQUE, { genre: 'fichiers', detail: 'x.pdf' }, 'Claude');
ok(cours.parties.length === 4 && nombreElements(cours.parties) === 11, '4 parties, 11 éléments');
ok(parcourir(cours.parties).some((x) => x.profondeur === 2), 'trois niveaux');
ok(statutCours(cours.parties) === 'a_lire', 'avancement : à lire');
let parties = remplacerBloc(cours.parties, '1', (n) => ({ ...n, statut: 'finalise' }));
ok(statutCours(parties) === 'en_cours', 'une partie finalisée : en cours');
parties = parties.map((p) => ({ ...p, statut: 'finalise' as const }));
ok(statutCours(parties) === 'finalise', 'toutes finalisées : finalisé');
const r = resume({ ...cours, parties });
ok(r.tonalite === 'Physique' && r.mesure === 'Finalisé' && r.instruments[0] === '4/4 parties finalisées', `résumé (${r.instruments.join(' · ')})`);

// 3. Recherche : types cochés, sans accents
ok(chercher(cours, '', ['Formule']).length === 7, `7 formules (${chercher(cours, '', ['Formule']).length})`);
ok(chercher(cours, 'energie', []).length >= 3, 'recherche sans accents');
ok(chercher(cours, 'newton', ['Formule'])[0]?.chemin.join(' > ') === 'Lois de Newton', 'chemin du résultat');

// 4. Versions d'un bloc : la première est le contenu d'origine ; les sous-parties gardent leur avancement.
let bloc = trouver(cours.parties, '1')!;
bloc = { ...bloc, enfants: bloc.enfants.map((e) => ({ ...e, statut: 'en_cours' as const })) };
const v2 = versionnerBloc(bloc, { ...contenuDe(bloc), titre: 'Cinématique (refait)' }, 'demande');
ok(v2.historique!.versions.length === 2 && v2.historique!.active === 1, 'version 2 sur 2');
ok(v2.enfants.every((e) => e.statut === 'en_cours'), 'avancement des sous-parties gardé');
const v1 = appliquerVersion(v2, allerA(v2.historique!, 0));
ok(v1.titre === 'Cinématique' && v1.historique!.versions.length === 2, 'retour à la version 1');

if (echecs) { console.error(`${echecs} échec(s)`); process.exit(1); }
console.log('École (modèle) : tout est bon');
