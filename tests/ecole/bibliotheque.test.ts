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

verifier(liste.length >= 26 && liste.length % 2 === 0, 'la liste a un cours et une série par matière');
verifier(!liste.some((p) => /^Exemple/.test(p.titre)), 'les exemples scolaires de la démo ne sont pas déposés');

// 1. Premier dépôt : tout arrive dans le tableur, prêt à lire.
const google = new FauxGoogle();
const stockage = new GoogleStorage({ fetch: google.fetch, cache: fauxCache(), throttleMs: 60, noms });
const a = appareil();
let rafraichi = 0;
egal(await deposer(stockage, a.outils, () => { rafraichi++; }), liste.length, 'tous les documents déposés');
egal(rafraichi, liste.length, 'le Suivi est rafraîchi à chaque document');
const suivi = await stockage.listSongs();
egal(suivi.length, liste.length, 'une ligne par document');
verifier(suivi.every((c) => c.statut === 'termine' && c.mesure === 'À lire'), 'tous « terminés », avancement « À lire »');
egal(new Set(suivi.map((c) => c.tonalite)).size, liste.length / 2, 'une matière par cours');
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
