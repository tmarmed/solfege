// Test de GoogleStorage contre un faux Google (Drive v3 + Sheets v4) simulé dans `fetch`.
// Lancement : npx tsx src/storage/google.test.ts

import { ENTETES, GoogleStorage } from './google';

import { FauxGoogle, egal, fauxCache, verifier } from '../../../tests/fauxGoogle';

const google = new FauxGoogle();
const cache = fauxCache();
const stockage = new GoogleStorage({ fetch: google.fetch, cache, throttleMs: 60 });

// --- 1. Préparation : dossier + tableur créés une seule fois, même avec des appels simultanés
const [vide1, vide2] = await Promise.all([stockage.listSongs(), stockage.listSongs()]);
egal(vide1, [], 'historique vide au départ');
egal(vide2, [], 'historique vide au départ (2)');
const dossiers = [...google.fichiers.values()].filter((f) => f.appProperties.solfegeRole === 'racine');
const tableurs = [...google.fichiers.values()].filter((f) => f.appProperties.solfegeRole === 'historique');
egal(dossiers.length, 1, 'un seul dossier « Solfège »');
egal(tableurs.length, 1, 'un seul tableur');
egal(dossiers[0].name, 'Solfège', 'nom du dossier');
egal(tableurs[0].name, 'Solfège – Historique', 'nom du tableur');
egal(tableurs[0].parents, [dossiers[0].id], 'le tableur est dans le dossier');
egal(google.lignes(), [[...ENTETES]], 'ligne d’en-têtes');
egal(google.onglets.get(tableurs[0].id)!.length, 1, 'premier onglet renommé, pas d’onglet en plus');

// Une nouvelle session (identifiants en cache) ne recrée rien.
const session2 = new GoogleStorage({ fetch: google.fetch, cache, throttleMs: 60 });
await session2.listSongs();
egal(google.fichiers.size, 2, 'rien de recréé avec le cache');
// Sans cache (autre appareil) : retrouvés par appProperties.
await new GoogleStorage({ fetch: google.fetch, cache: fauxCache(), throttleMs: 60 }).listSongs();
egal(google.fichiers.size, 2, 'rien de recréé sans cache');
console.log('ok 1 — préparation');

// --- 2. createSong
const audio = new Blob([new Uint8Array(5000)], { type: 'audio/mpeg' });
const a = await stockage.createSong('Clair de lune', audio, 'clair.mp3');
const b = await stockage.createSong("L'été = chaud", audio, 'ete.mp3');
egal(a.statut, 'en_attente', 'statut initial');
verifier(a.dossierId && a.dossierUrl, 'dossier de la chanson');
const dossierA = google.fichiers.get(a.dossierId)!;
verifier(dossierA.name.startsWith('Clair de lune – '), `nom du dossier : ${dossierA.name}`);
egal(dossierA.parents, [dossiers[0].id], 'dossier de la chanson dans « Solfège »');
egal(a.fichiers.length, 1, 'audio enregistré');
const audioDrive = google.fichiers.get(a.fichiers[0].fileId!)!;
egal([audioDrive.name, audioDrive.mimeType, audioDrive.parents, audioDrive.contenu!.size], ['clair.mp3', 'audio/mpeg', [a.dossierId], 5000], 'audio dans Drive');
verifier(a.fichiers[0].url?.startsWith('https://'), 'lien webViewLink');
egal(google.lignes().length, 3, 'deux lignes ajoutées');
egal(google.lignes()[1].slice(0, 4), [a.id, 'Clair de lune', a.date, 'en_attente'], 'ligne de A');
egal(google.lignes()[2][1], "L'été = chaud", 'titre écrit tel quel (RAW)');
const c3 = await stockage.createSong('Ode à la joie — piano', audio, 'ode.mp3');
verifier(google.fichiers.get(c3.dossierId!)!.name.startsWith('Ode à la joie — piano – '), 'nom choisi par l’utilisateur = nom du dossier Drive');
await stockage.deleteSong(c3.id);
console.log('ok 2 — createSong');

// --- 3. updateSong : bonne ligne, fusion, progression regroupée, écritures en série
const maj = await stockage.updateSong(b.id, { statut: 'analyse', etape: 'Préparation' });
egal([maj.statut, maj.etape, maj.titre], ['analyse', 'Préparation', "L'été = chaud"], 'fusion du patch');
egal(google.lignes()[2].slice(3, 5), ['analyse', 'Préparation'], 'ligne de B réécrite');
egal(google.lignes()[1][3], 'en_attente', 'ligne de A intacte');

const avant = google.compter('PUT https://sheets');
for (let i = 1; i <= 20; i++) void stockage.updateSong(b.id, { etape: `Séparation ${i * 5} %` });
await new Promise((r) => setTimeout(r, 5));
egal(google.compter('PUT https://sheets'), avant, 'progression non écrite tout de suite');
egal((await stockage.listSongs()).find((c) => c.id === b.id)!.etape, 'Séparation 100 %', 'listSongs rend la version en mémoire');
await new Promise((r) => setTimeout(r, 150));
egal(google.compter('PUT https://sheets'), avant + 1, '20 progressions = 1 écriture');
egal(google.lignes()[2][4], 'Séparation 100 %', 'dernière progression écrite');

// Rafale concurrente avec changement de statut : tout est écrit, dans l'ordre, sans chevauchement.
await Promise.all([
  stockage.updateSong(b.id, { etape: 'Transcription' }),
  stockage.updateSong(a.id, { statut: 'analyse' }),
  stockage.updateSong(b.id, { tempo: 96, tonalite: 'Ré mineur', mesure: '3/4', dureeSecondes: 184.5, instruments: ['Piano', 'Basse'] }),
  stockage.updateSong(b.id, { statut: 'termine', etape: undefined }),
]);
egal(google.lignes()[2].slice(3, 11), ['termine', '', '', 184.5, 96, 'Ré mineur', '3/4', 'Piano, Basse'], 'ligne finale de B');
egal(google.lignes()[1][3], 'analyse', 'ligne de A mise à jour');
egal(google.maxSimultanees, 1, 'jamais deux écritures en même temps dans le tableur');
console.log('ok 3 — updateSong');

// --- 4. addFile : ajout puis remplacement du fichier de même nom
const pdf1 = await stockage.addFile(b.id, { name: 'Piano.pdf', kind: 'pdf', instrument: 'Piano', blob: new Blob(['v1'], { type: 'application/pdf' }) });
const [xml] = await Promise.all([
  stockage.addFile(b.id, { name: 'Piano.musicxml', kind: 'musicxml', instrument: 'Piano', blob: new Blob(['<x/>']) }),
  stockage.addFile(b.id, { name: 'Conducteur.mid', kind: 'midi', blob: new Blob(['MThd']) }),
]);
egal(google.fichiers.get(xml.fileId!)!.mimeType, 'application/vnd.recordare.musicxml+xml', 'type MIME par défaut');
const nbFichiers = google.fichiers.size;
const pdf2 = await stockage.addFile(b.id, { name: 'Piano.pdf', kind: 'pdf', instrument: 'Piano', blob: new Blob(['version 2'], { type: 'application/pdf' }) });
egal(pdf2.fileId, pdf1.fileId, 'même fichier Drive après remplacement');
egal(google.fichiers.size, nbFichiers, 'pas de doublon dans Drive');
egal(await google.fichiers.get(pdf1.fileId!)!.contenu!.text(), 'version 2', 'contenu remplacé');
const fichiersB = JSON.parse(String(google.lignes()[2][13])) as { name: string; instrument?: string }[];
egal(fichiersB.map((f) => f.name).sort(), ['Conducteur.mid', 'Piano.musicxml', 'Piano.pdf', 'ete.mp3'], 'colonne « fichiers »');
egal(fichiersB.find((f) => f.name === 'Piano.pdf')!.instrument, 'Piano', 'instrument conservé');
egal(await (await stockage.getFile(b.id, pdf2)).text(), 'version 2', 'getFile (alt=media)');
console.log('ok 4 — addFile / getFile');

// --- 5. Relecture par une nouvelle session : mêmes données
const relu = await new GoogleStorage({ fetch: google.fetch, cache, throttleMs: 60 }).listSongs();
egal(relu.map((c) => c.id), [b.id, a.id], 'les plus récentes d’abord');
egal(relu[0], (await stockage.listSongs())[0], 'aller-retour ligne ↔ chanson');
egal(relu[0].etape, undefined, 'étape effacée');

// --- 6. deleteSong : la bonne ligne disparaît, le dossier va à la corbeille
await stockage.deleteSong(a.id);
egal(google.lignes().length, 2, 'une ligne en moins');
egal(google.lignes()[1][0], b.id, 'B est remontée en ligne 2');
egal(google.fichiers.has(a.dossierId), false, 'dossier de A supprimé pour de bon');
egal([...google.fichiers.values()].some((f) => f.parents.includes(a.dossierId!)), false, 'contenu du dossier de A supprimé aussi');
egal(google.fichiers.get(b.dossierId!)!.trashed, false, 'dossier de B intact');
await stockage.updateSong(b.id, { titre: 'Été' });
egal(google.lignes()[1][1], 'Été', 'mise à jour après décalage des lignes');
egal((await stockage.listSongs()).length, 1, 'A n’est plus listée');
let refuse = false;
await stockage.updateSong(a.id, { titre: 'x' }).catch(() => (refuse = true));
verifier(refuse, 'updateSong sur une chanson supprimée doit échouer');
console.log('ok 5 — relecture, deleteSong');

// --- 6 bis. Versions : fichiers numérotés, colonne « versions », suppression de fichiers
const v2audio = await stockage.addFile(b.id, { name: 'V2 - ete.mp3', kind: 'audio', version: 2, blob: new Blob(['audio v2']) });
const v2pdf = await stockage.addFile(b.id, { name: 'V2 - Piano.pdf', kind: 'pdf', instrument: 'Piano', version: 2, blob: new Blob(['pdf v2']) });
egal(v2pdf.version, 2, 'numéro de version du fichier');
const versionsB = [
  { numero: 1, date: '2026-12-02T10:00:00.000Z', origine: 'première analyse', tempo: 96 },
  { numero: 2, date: '2026-12-02T11:00:00.000Z', origine: 'réenregistrement', tempo: 100, reglages: { instrument: 'voix' as const, mesure: '3' as const, decalage: 0, tablature: true, compte: 'auto' as const } },
];
await stockage.updateSong(b.id, { versions: versionsB, tempo: 100 });
egal(google.lignes()[1].length, 15, '15 colonnes (A à O)');
const releVersions = (await new GoogleStorage({ fetch: google.fetch, cache, throttleMs: 60 }).listSongs())[0];
egal(releVersions.versions, versionsB, 'versions relues');
egal(releVersions.fichiers.find((f) => f.name === 'V2 - Piano.pdf')!.version, 2, 'version du fichier relue');
verifier(!String(google.lignes()[1][13]).includes('"url"'), 'pas de liens dans la colonne « fichiers »');
const apres = await stockage.deleteFiles(b.id, [v2audio, v2pdf]);
egal(google.fichiers.has(v2pdf.fileId!), false, 'fichier de la version 2 supprimé pour de bon');
egal(google.fichiers.get(pdf2.fileId!)!.trashed, false, 'fichier de la version 1 intact');
egal(apres.fichiers.some((f) => f.version === 2), false, 'fichiers de la version 2 retirés de la fiche');
egal((JSON.parse(String(google.lignes()[1][13])) as { name: string }[]).some((f) => f.name.startsWith('V2 - ')), false, 'colonne « fichiers » à jour');
const v3 = await stockage.addFile(b.id, { name: 'V3 - Piano.mid', kind: 'midi', instrument: 'Piano', version: 3, blob: new Blob(['MThd']) });
const renomme = await stockage.renameFiles(b.id, [{ fichier: v3, name: 'Piano.mid', version: 1 }]);
egal(google.fichiers.get(v3.fileId!)!.name, 'Piano.mid', 'fichier renommé dans Drive');
const fr = renomme.fichiers.find((f) => f.fileId === v3.fileId)!;
egal([fr.name, fr.version], ['Piano.mid', undefined], 'fiche à jour après renommage');
verifier(String(google.lignes()[1][13]).includes('"Piano.mid"') && !String(google.lignes()[1][13]).includes('V3 - '), 'colonne « fichiers » après renommage');
// Renommer le morceau : titre dans le tableur + nom du dossier Drive
const avantRenom = google.fichiers.get(b.dossierId!)!.name;
const renomme2 = await stockage.renameSong(b.id, 'Nouveau nom');
egal(renomme2.titre, 'Nouveau nom', 'titre mis à jour');
egal(google.fichiers.get(b.dossierId!)!.name.startsWith('Nouveau nom – '), true, 'dossier Drive renommé');
egal(google.fichiers.get(b.dossierId!)!.name.split(' – ')[1], avantRenom.split(' – ')[1], 'date du dossier conservée');
egal(google.lignes()[1][1], 'Nouveau nom', 'ligne du tableur à jour');
console.log('ok 6 bis — versions');

// --- 7. Tableur mis à la corbeille : recréé à la prochaine session
tableurs[0].trashed = true;
const session3 = new GoogleStorage({ fetch: google.fetch, cache, throttleMs: 60 });
egal(await session3.listSongs(), [], 'nouveau tableur vide');
egal([...google.fichiers.values()].filter((f) => f.appProperties.solfegeRole === 'historique' && !f.trashed).length, 1, 'tableur recréé');
egal(google.lignes(), [[...ENTETES]], 'en-têtes du nouveau tableur');
console.log('ok 6 — tableur recréé s’il a disparu');

// --- 7. Deux applications du socle dans le même compte Google : chacune son dossier et son tableur
{
  const g = new FauxGoogle();
  const solfege = new GoogleStorage({ fetch: g.fetch, cache: fauxCache(), throttleMs: 60 });
  const balade = new GoogleStorage({ fetch: g.fetch, cache: fauxCache(), throttleMs: 60, noms: { prefixe: 'balade', dossier: 'Balade', tableur: 'Balade – Historique' } });
  await solfege.listSongs();
  await balade.listSongs();
  const racines = [...g.fichiers.values()].filter((f) => f.appProperties.solfegeRole === 'racine' || f.appProperties.baladeRole === 'racine');
  egal(racines.map((f) => f.name).sort(), ['Balade', 'Solfège'], 'un dossier par application');
  egal([...g.fichiers.values()].filter((f) => f.appProperties.baladeRole === 'historique').map((f) => f.name), ['Balade – Historique'], 'tableur de Balade');
  const lieu = await balade.createSong('Salon', new Blob(['photo']), 'salon.jpg', undefined, 'image');
  egal(lieu.fichiers.map((f) => f.kind), ['image'], 'la photo d’origine est une image');
  egal((await solfege.listSongs()).length, 0, 'l’historique de Solfège ne voit pas les lieux de Balade');
  egal((await balade.listSongs()).map((l) => l.titre), ['Salon'], 'historique de Balade');
  console.log('ok 7 — deux applications dans le même compte');
}

console.log('\nTous les tests GoogleStorage passent.');
