// Test de GoogleStorage contre un faux Google (Drive v3 + Sheets v4) simulé dans `fetch`.
// Lancement : npx tsx src/storage/google.test.ts

import { ENTETES, GoogleStorage } from './google';

interface FauxFichier {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  trashed: boolean;
  contenu?: Blob;
}
interface FauxOnglet {
  sheetId: number;
  title: string;
  lignes: (string | number)[][];
}

function verifier(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ÉCHEC : ${message}`);
}
function egal(obtenu: unknown, attendu: unknown, message: string) {
  const a = JSON.stringify(obtenu);
  const b = JSON.stringify(attendu);
  if (a !== b) throw new Error(`ÉCHEC : ${message}\n  obtenu  : ${a}\n  attendu : ${b}`);
}

class FauxGoogle {
  fichiers = new Map<string, FauxFichier>();
  onglets = new Map<string, FauxOnglet[]>();
  sessions = new Map<string, { cible?: string; meta: Partial<FauxFichier>; type: string; taille: number }>();
  journal: string[] = [];
  compteur = 0;
  /** Nombre d'écritures simultanées maximal observé dans le tableur (doit rester à 1). */
  ecrituresSimultanees = 0;
  maxSimultanees = 0;
  /** Si > 0, la prochaine requête renvoie 401 (jeton expiré) — pour information seulement. */

  reponse(corps: unknown, status = 200, entetes: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json', ...entetes } });
  }
  erreur(status: number, message: string): Response {
    return this.reponse({ error: { code: status, message } }, status);
  }
  vue(f: FauxFichier, champs: string | null) {
    const tout: Record<string, unknown> = {
      id: f.id,
      name: f.name,
      trashed: f.trashed,
      webViewLink: `https://drive.google.com/file/d/${f.id}/view`,
    };
    if (!champs) return { kind: 'drive#file', id: f.id, name: f.name, mimeType: f.mimeType };
    const resultat: Record<string, unknown> = {};
    for (const c of champs.split(',')) {
      verifier(c in tout, `champ Drive inconnu : ${c}`);
      resultat[c] = tout[c];
    }
    return resultat;
  }

  /** Décode « Onglet!A1:N1 » → onglet + bornes. */
  plage(spreadsheetId: string, brut: string) {
    const a1 = decodeURIComponent(brut);
    const m = /^(?:'((?:[^']|'')+)'|([A-Za-z0-9_]+))!([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(a1);
    verifier(m, `plage A1 invalide : ${a1}`);
    const titre = (m[1] ?? m[2]).replace(/''/g, "'");
    const onglet = this.onglets.get(spreadsheetId)?.find((o) => o.title === titre);
    const col = (s: string) => s.charCodeAt(0) - 65;
    return {
      a1,
      onglet,
      c1: col(m[3]),
      l1: m[4] ? Number(m[4]) : 1,
      c2: m[5] ? col(m[5]) : col(m[3]),
      l2: m[6] ? Number(m[6]) : m[5] ? Infinity : m[4] ? Number(m[4]) : Infinity,
    };
  }

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const methode = init.method ?? 'GET';
    const u = new URL(url);
    this.journal.push(`${methode} ${u.origin}${u.pathname}`);
    const corps = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    const entetes = new Headers(init.headers);
    await new Promise((r) => setTimeout(r, 1));

    // ---------- Envoi « resumable » ----------
    if (u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/upload/drive/v3/files')) {
      const session = u.searchParams.get('upload_id');
      if (session) {
        verifier(methode === 'PUT', 'le contenu doit être envoyé en PUT');
        const s = this.sessions.get(session);
        verifier(s, 'session d’envoi inconnue');
        verifier(init.body instanceof Blob, 'le contenu doit être un Blob');
        egal(init.body.size, s.taille, 'taille annoncée dans X-Upload-Content-Length');
        this.sessions.delete(session);
        let f: FauxFichier;
        if (s.cible) {
          f = this.fichiers.get(s.cible)!;
          if (s.meta.name) f.name = s.meta.name;
        } else {
          f = {
            id: `fichier${++this.compteur}`,
            name: s.meta.name ?? 'Sans titre',
            mimeType: s.type,
            parents: s.meta.parents ?? [],
            appProperties: {},
            trashed: false,
          };
          this.fichiers.set(f.id, f);
        }
        f.contenu = init.body;
        return this.reponse(this.vue(f, u.searchParams.get('fields')));
      }
      egal(u.searchParams.get('uploadType'), 'resumable', 'uploadType');
      verifier(entetes.get('Content-Type')?.startsWith('application/json'), 'métadonnées en JSON');
      verifier(entetes.get('X-Upload-Content-Type'), 'X-Upload-Content-Type manquant');
      const cible = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname)?.[1];
      if (cible) {
        verifier(methode === 'PATCH', 'remplacement = PATCH');
        verifier(!('parents' in corps!), 'pas de « parents » lors d’un remplacement');
        const f = this.fichiers.get(cible);
        if (!f || f.trashed) return this.erreur(404, 'File not found');
      } else {
        verifier(methode === 'POST' && u.pathname === '/upload/drive/v3/files', 'création = POST /files');
        const parent = (corps!.parents as string[])[0];
        verifier(this.fichiers.get(parent)?.mimeType === 'application/vnd.google-apps.folder', 'parent = dossier existant');
      }
      const id = `session${++this.compteur}`;
      this.sessions.set(id, {
        cible,
        meta: corps as Partial<FauxFichier>,
        type: entetes.get('X-Upload-Content-Type')!,
        taille: Number(entetes.get('X-Upload-Content-Length')),
      });
      const suite = new URL(url);
      suite.searchParams.set('upload_id', id);
      return new Response(null, { status: 200, headers: { Location: suite.toString() } });
    }

    // ---------- Drive ----------
    if (u.hostname === 'www.googleapis.com' && u.pathname === '/drive/v3/files') {
      if (methode === 'GET') {
        const q = u.searchParams.get('q') ?? '';
        const m = /^appProperties has \{ key='solfegeRole' and value='(\w+)' \} and mimeType='([^']+)' and trashed=false$/.exec(q);
        verifier(m, `requête de recherche inattendue : ${q}`);
        egal(u.searchParams.get('fields'), 'files(id,name,webViewLink)', 'champs de la recherche');
        const trouves = [...this.fichiers.values()].filter(
          (f) => f.appProperties.solfegeRole === m[1] && f.mimeType === m[2] && !f.trashed,
        );
        return this.reponse({ files: trouves.map((f) => this.vue(f, 'id,name,webViewLink')) });
      }
      verifier(methode === 'POST', 'création Drive = POST');
      const f: FauxFichier = {
        id: `fichier${++this.compteur}`,
        name: corps!.name as string,
        mimeType: corps!.mimeType as string,
        parents: (corps!.parents as string[]) ?? ['root'],
        appProperties: (corps!.appProperties as Record<string, string>) ?? {},
        trashed: false,
      };
      this.fichiers.set(f.id, f);
      if (f.mimeType === 'application/vnd.google-apps.spreadsheet') {
        // Comme le vrai Drive : un tableur neuf a un onglet au nom dépendant de la langue.
        this.onglets.set(f.id, [{ sheetId: 0, title: 'Feuille 1', lignes: [] }]);
      }
      return this.reponse(this.vue(f, u.searchParams.get('fields')));
    }
    const drive = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (u.hostname === 'www.googleapis.com' && drive) {
      const f = this.fichiers.get(decodeURIComponent(drive[1]));
      if (!f) return this.erreur(404, 'File not found');
      if (methode === 'PATCH') {
        if (corps!.trashed === true) f.trashed = true;
        if (typeof corps!.name === 'string') f.name = corps!.name;
        return this.reponse(this.vue(f, u.searchParams.get('fields')));
      }
      verifier(methode === 'GET', 'lecture Drive = GET');
      if (u.searchParams.get('alt') === 'media') return new Response(f.contenu ?? new Blob([]), { status: 200 });
      return this.reponse(this.vue(f, u.searchParams.get('fields')));
    }

    // ---------- Sheets ----------
    if (u.hostname === 'sheets.googleapis.com') {
      const lot = /^\/v4\/spreadsheets\/([^/:]+):batchUpdate$/.exec(u.pathname);
      if (lot) {
        verifier(methode === 'POST', 'batchUpdate = POST');
        const onglets = this.onglets.get(lot[1]);
        if (!onglets) return this.erreur(404, 'Requested entity was not found.');
        for (const requete of corps!.requests as Record<string, any>[]) {
          if (requete.updateSheetProperties) {
            const { properties, fields } = requete.updateSheetProperties;
            egal(fields, 'title,gridProperties.frozenRowCount', 'masque de champs');
            const o = onglets.find((x) => x.sheetId === properties.sheetId);
            verifier(o, 'onglet à renommer introuvable');
            o.title = properties.title;
          } else if (requete.deleteDimension) {
            const r = requete.deleteDimension.range;
            egal(r.dimension, 'ROWS', 'dimension');
            const o = onglets.find((x) => x.sheetId === r.sheetId);
            verifier(o, 'onglet introuvable pour deleteDimension');
            verifier(r.endIndex === r.startIndex + 1 && r.startIndex >= 1, 'une seule ligne, jamais les en-têtes');
            o.lignes.splice(r.startIndex, 1);
          } else {
            throw new Error(`requête batchUpdate inattendue : ${JSON.stringify(requete)}`);
          }
        }
        return this.reponse({ spreadsheetId: lot[1], replies: [{}] });
      }
      const meta = /^\/v4\/spreadsheets\/([^/:]+)$/.exec(u.pathname);
      if (meta) {
        verifier(methode === 'GET', 'métadonnées = GET');
        egal(u.searchParams.get('fields'), 'sheets.properties(sheetId,title)', 'champs du tableur');
        const onglets = this.onglets.get(meta[1]);
        if (!onglets) return this.erreur(404, 'Requested entity was not found.');
        return this.reponse({ sheets: onglets.map((o) => ({ properties: { sheetId: o.sheetId, title: o.title } })) });
      }
      const valeurs = /^\/v4\/spreadsheets\/([^/:]+)\/values\/([^/]+?)(:append)?$/.exec(u.pathname);
      verifier(valeurs, `URL Sheets inattendue : ${u.pathname}`);
      const p = this.plage(valeurs[1], valeurs[2]);
      if (!p.onglet) return this.erreur(400, `Unable to parse range: ${p.a1}`);
      const lignes = p.onglet.lignes;
      if (methode === 'GET') {
        egal(u.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE', 'valueRenderOption');
        const fin = Math.min(p.l2, lignes.length);
        let extrait: (string | number)[][] = [];
        for (let l = p.l1; l <= fin; l++) {
          const ligne = (lignes[l - 1] ?? []).slice(p.c1, p.c2 + 1);
          // Comme l'API : les cellules vides de fin de ligne sont omises.
          while (ligne.length && ligne[ligne.length - 1] === '') ligne.pop();
          extrait.push(ligne);
        }
        if (u.searchParams.get('majorDimension') === 'COLUMNS') extrait = [extrait.map((l) => l[0] ?? '')];
        return this.reponse(extrait.length ? { range: p.a1, values: extrait } : { range: p.a1 });
      }
      // Écritures
      egal(u.searchParams.get('valueInputOption'), 'RAW', 'valueInputOption');
      this.ecrituresSimultanees++;
      this.maxSimultanees = Math.max(this.maxSimultanees, this.ecrituresSimultanees);
      await new Promise((r) => setTimeout(r, 3));
      this.ecrituresSimultanees--;
      const donnees = corps!.values as (string | number)[][];
      egal(donnees.length, 1, 'une seule ligne par écriture');
      verifier(donnees[0].every((v) => v !== null && v !== undefined), 'pas de null (sinon la cellule n’est pas effacée)');
      if (valeurs[3]) {
        verifier(methode === 'POST', 'append = POST');
        egal(u.searchParams.get('insertDataOption'), 'INSERT_ROWS', 'insertDataOption');
        lignes.push(donnees[0]);
        return this.reponse({ updates: { updatedRange: `${p.onglet.title}!A${lignes.length}` } });
      }
      verifier(methode === 'PUT', 'mise à jour = PUT');
      egal(p.l1, p.l2, 'mise à jour d’une seule ligne');
      egal(p.c2 - p.c1 + 1, donnees[0].length, 'largeur de la plage = nombre de valeurs');
      lignes[p.l1 - 1] = donnees[0];
      return this.reponse({ updatedRange: p.a1 });
    }
    throw new Error(`URL inattendue : ${methode} ${url}`);
  };

  compter(motif: string): number {
    return this.journal.filter((l) => l.includes(motif)).length;
  }
  lignes(): (string | number)[][] {
    const tableur = [...this.fichiers.values()].find((f) => f.appProperties.solfegeRole === 'historique' && !f.trashed)!;
    return this.onglets.get(tableur.id)!.find((o) => o.title === 'Chansons')!.lignes;
  }
}

function fauxCache() {
  const donnees = new Map<string, string>();
  return {
    donnees,
    getItem: (c: string) => donnees.get(c) ?? null,
    setItem: (c: string, v: string) => void donnees.set(c, v),
    removeItem: (c: string) => void donnees.delete(c),
  };
}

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
egal(google.fichiers.get(a.dossierId)!.trashed, true, 'dossier de A à la corbeille');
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
egal(google.fichiers.get(v2pdf.fileId!)!.trashed, true, 'fichier de la version 2 à la corbeille');
egal(google.fichiers.get(pdf2.fileId!)!.trashed, false, 'fichier de la version 1 intact');
egal(apres.fichiers.some((f) => f.version === 2), false, 'fichiers de la version 2 retirés de la fiche');
egal((JSON.parse(String(google.lignes()[1][13])) as { name: string }[]).some((f) => f.name.startsWith('V2 - ')), false, 'colonne « fichiers » à jour');
const v3 = await stockage.addFile(b.id, { name: 'V3 - Piano.mid', kind: 'midi', instrument: 'Piano', version: 3, blob: new Blob(['MThd']) });
const renomme = await stockage.renameFiles(b.id, [{ fichier: v3, name: 'Piano.mid', version: 1 }]);
egal(google.fichiers.get(v3.fileId!)!.name, 'Piano.mid', 'fichier renommé dans Drive');
const fr = renomme.fichiers.find((f) => f.fileId === v3.fileId)!;
egal([fr.name, fr.version], ['Piano.mid', undefined], 'fiche à jour après renommage');
verifier(String(google.lignes()[1][13]).includes('"Piano.mid"') && !String(google.lignes()[1][13]).includes('V3 - '), 'colonne « fichiers » après renommage');
console.log('ok 6 bis — versions');

// --- 7. Tableur mis à la corbeille : recréé à la prochaine session
tableurs[0].trashed = true;
const session3 = new GoogleStorage({ fetch: google.fetch, cache, throttleMs: 60 });
egal(await session3.listSongs(), [], 'nouveau tableur vide');
egal([...google.fichiers.values()].filter((f) => f.appProperties.solfegeRole === 'historique' && !f.trashed).length, 1, 'tableur recréé');
egal(google.lignes(), [[...ENTETES]], 'en-têtes du nouveau tableur');
console.log('ok 6 — tableur recréé s’il a disparu');

console.log('\nTous les tests GoogleStorage passent.');
