// Test du dépôt des cours préparés dans le compte Google (src/ecole/bibliotheque.ts), contre le faux Google.
// Lancement : npx tsx tests/ecole/bibliotheque.test.ts  (après npx tsx tests/ecole/exemples.ts)

import { readFileSync } from 'node:fs';
import { deposer } from '../../src/ecole/bibliotheque';
import type { CoursPrepare, OutilsDepot } from '../../src/ecole/bibliotheque';
import type { Cours } from '../../src/ecole/modele';
import { GoogleStorage } from '../../src/socle/storage/google';
import { FauxGoogle, egal, fauxCache, verifier } from '../fauxGoogle';

const DOSSIER = new URL('../../public/exemples-ecole/', import.meta.url);
const lire = async (nom: string) => JSON.parse(readFileSync(new URL(nom, DOSSIER), 'utf8')) as unknown;
const liste = (await lire('bibliotheque.json')) as CoursPrepare[];
const noms = { prefixe: 'ecole', dossier: 'À l’école', tableur: 'À l’école – Suivi' };

function appareil(): { outils: OutilsDepot; notes: string[]; attentes: number[] } {
  const etat = { notes: [] as string[], attentes: [] as number[] };
  return { ...etat, outils: { lire, attendre: async (ms) => void etat.attentes.push(ms), deja: () => etat.notes, noter: (c) => { etat.notes.splice(0, etat.notes.length, ...c); }, pasMs: 0, repriseMs: 5 } };
}

const demo = (await lire('index.json')) as { id: string; mesure: string; tonalite: string }[];
egal(liste.map((p) => `exemple-${p.cle}`).sort().join(), demo.map((e) => e.id).sort().join(), 'tout ce que montre le lien de démo est déposé');
verifier(!liste.some((p) => /^Exemple/.test(p.titre)), 'les titres sont sans « Exemple n — »');

// 1. Premier dépôt : tout arrive dans le tableur, prêt à lire.
const google = new FauxGoogle();
const stockage = new GoogleStorage({ fetch: google.fetch, cache: fauxCache(), throttleMs: 60, noms });
const a = appareil();
let rafraichi = 0;
egal(await deposer(stockage, a.outils, () => { rafraichi++; }), liste.length, 'tous les documents déposés');
egal(rafraichi, liste.length, 'le Suivi est rafraîchi à chaque document');
const suivi = await stockage.listSongs();
egal(suivi.length, liste.length, 'une ligne par document');
verifier(suivi.every((c) => c.statut === 'termine'), 'tous « terminés »');
egal(suivi.map((c) => `${c.tonalite} ${c.mesure}`).sort().join(), demo.map((e) => `${e.tonalite} ${e.mesure}`).sort().join(), 'mêmes matières et même avancement que la démo');
const sdd = suivi.find((c) => c.titre.includes('SDD') && c.fichiers[0].name === 'cours.json')!;
const relu = JSON.parse(await (await stockage.getFile(sdd.id, sdd.fichiers[0])).text()) as Cours;
egal(relu.specialite, 'Specification Driven Development', 'le cours se relit depuis le compte');
verifier(relu.parties.length === 8, 'avec ses parties');
const serie = suivi.find((c) => c.tonalite === relu.specialite && c.fichiers[0].name === 'exercices.json');
verifier(serie, 'sa série d’exercices est dans la même matière');
egal(a.notes.length, liste.length, 'tout est noté sur l’appareil');
console.log('ok 1 — premier dépôt');

// 2. Nouvelle connexion sur le même appareil : rien n'est redéposé (même après une suppression).
await stockage.deleteSong(sdd.id);
egal(await deposer(stockage, a.outils, () => {}), 0, 'rien de redéposé');
egal((await stockage.listSongs()).length, liste.length - 1, 'le cours supprimé ne revient pas');
console.log('ok 2 — pas de doublon, pas de retour');

// 3. Autre appareil, même compte : les documents déjà là ne sont pas doublés ; le manquant est déposé.
const b = appareil();
const ailleurs = new GoogleStorage({ fetch: google.fetch, cache: fauxCache(), throttleMs: 60, noms });
egal(await deposer(ailleurs, b.outils, () => {}), 1, 'seul le document absent est déposé');
egal((await ailleurs.listSongs()).length, liste.length, 'aucun doublon');
console.log('ok 3 — autre appareil');

// 4. Un cours ajouté plus tard à la liste est déposé à la connexion suivante.
a.notes.splice(a.notes.indexOf('sql'), 1);
const avant = (await stockage.listSongs()).length;
await stockage.deleteSong((await stockage.listSongs()).find((c) => c.tonalite === 'SQL pour l’analyse' && c.fichiers[0].name === 'cours.json')!.id);
egal(await deposer(stockage, a.outils, () => {}), 1, 'le nouveau cours est déposé');
egal((await stockage.listSongs()).length, avant, 'et lui seul');
console.log('ok 4 — nouveau cours');

// 4 bis. Compte qui a reçu les cours avant l'ajout des exemples scolaires : seuls ces quatre-là arrivent.
const ancien = appareil();
const g3 = new FauxGoogle();
const compte = new GoogleStorage({ fetch: g3.fetch, cache: fauxCache(), throttleMs: 60, noms });
const scolaires = ['mecanique', 'suites', 'mouvements', 'revolution'];
await deposer(compte, { ...ancien.outils, lire: async (nom) => (nom === 'bibliotheque.json' ? liste.filter((p) => !scolaires.includes(p.cle)) : lire(nom)) }, () => {});
egal(await deposer(compte, ancien.outils, () => {}), 4, 'les quatre documents manquants sont ajoutés');
egal((await compte.listSongs()).length, liste.length, 'sans doublon');
egal(await deposer(new GoogleStorage({ fetch: g3.fetch, cache: fauxCache(), throttleMs: 60, noms }), appareil().outils, () => {}), 0, 'et reconnus depuis un autre appareil');
console.log('ok 4 bis — compte déjà rempli');

// 5. Google refuse une écriture (trop de demandes) : nouvel essai après une attente, sans doublon.
const g2 = new FauxGoogle();
let refus = 2;
let ajouts = 0;
const fetchCapricieux: typeof g2.fetch = async (url, init) => {
  if (String(url).includes(':append') && init?.method === 'POST' && ++ajouts > 3 && refus > 0) { refus--; return new Response('{"error":{"message":"Quota exceeded"}}', { status: 429 }); }
  return g2.fetch(url, init);
};
const c = appareil();
const fragile = new GoogleStorage({ fetch: fetchCapricieux, cache: fauxCache(), throttleMs: 60, noms });
egal(await deposer(fragile, c.outils, () => {}), liste.length, 'tout est déposé malgré les refus');
egal((await fragile.listSongs()).length, liste.length, 'une seule ligne par document');
verifier(c.attentes.length >= 1, 'après une attente');
console.log('ok 5 — refus de Google');
console.log('École (cours préparés) : tout est bon');
