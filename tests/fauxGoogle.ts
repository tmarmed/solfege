// Faux Google (Drive v3 + Sheets v4) simulé dans `fetch` : sert aux tests du stockage et de la session.

export interface FauxFichier {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  trashed: boolean;
  contenu?: Blob;
}
export interface FauxOnglet {
  sheetId: number;
  title: string;
  lignes: (string | number)[][];
}

export function verifier(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ÉCHEC : ${message}`);
}
export function egal(obtenu: unknown, attendu: unknown, message: string) {
  const a = JSON.stringify(obtenu);
  const b = JSON.stringify(attendu);
  if (a !== b) throw new Error(`ÉCHEC : ${message}\n  obtenu  : ${a}\n  attendu : ${b}`);
}

export class FauxGoogle {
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
      if (methode === 'DELETE') {
        // Suppression définitive : le fichier disparaît (et, pour un dossier, tout son contenu).
        const aSupprimer = [f.id, ...[...this.fichiers.values()].filter((x) => x.parents.includes(f.id)).map((x) => x.id)];
        for (const id of aSupprimer) this.fichiers.delete(id);
        return new Response(null, { status: 204 });
      }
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

export function fauxCache() {
  const donnees = new Map<string, string>();
  return {
    donnees,
    getItem: (c: string) => donnees.get(c) ?? null,
    setItem: (c: string, v: string) => void donnees.set(c, v),
    removeItem: (c: string) => void donnees.delete(c),
  };
}

