// Stockage Google : l'historique dans un Google Sheet, les fichiers dans Google Drive.
// Appels REST directs (Drive v3, Sheets v4) avec `fetch`, sans bibliothèque.

import type { FileKind, NouveauFichier, Renommage, SongFile, SongRecord, SongStatus, SongStorage, VersionInfo } from '../types';
import { appliquerRenommages } from '../versions';

const DRIVE = 'https://www.googleapis.com/drive/v3';
const DRIVE_ENVOI = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

const MIME_DOSSIER = 'application/vnd.google-apps.folder';
const MIME_TABLEUR = 'application/vnd.google-apps.spreadsheet';

export const NOM_DOSSIER = 'Solfège';
export const NOM_TABLEUR = 'Solfège – Historique';
export const ONGLET = 'Chansons';
export const ENTETES = [
  'id', 'titre', 'date', 'statut', 'etape', 'erreur', 'duree_s', 'tempo',
  'tonalite', 'mesure', 'instruments', 'dossier_url', 'dossier_id', 'fichiers', 'versions',
] as const;
/** Dernière colonne de l'onglet (15 colonnes : A à O). */
const DERNIERE_COL = 'O';

const CLE_RACINE = 'solfege.drive.racine';
const CLE_TABLEUR = 'solfege.drive.tableur';

const STATUTS: SongStatus[] = ['en_attente', 'analyse', 'termine', 'erreur'];

const MIME_PAR_TYPE: Record<FileKind, string> = {
  audio: 'application/octet-stream',
  pdf: 'application/pdf',
  musicxml: 'application/vnd.recordare.musicxml+xml',
  midi: 'audio/midi',
  analyse: 'application/json',
};

type Cellule = string | number;

export interface CacheCles {
  getItem(cle: string): string | null;
  setItem(cle: string, valeur: string): void;
  removeItem(cle: string): void;
}

export interface OptionsGoogle {
  /** `fetch` qui ajoute déjà le jeton d'accès (voir `authFetch` dans `src/auth.ts`). */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Mémoire des identifiants Drive (localStorage dans le navigateur). */
  cache?: CacheCles;
  /** Délai minimal entre deux écritures de simple progression (`etape`) pour une chanson. */
  throttleMs?: number;
}

export class ErreurGoogle extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ErreurGoogle';
    this.status = status;
  }
}

interface FichierDrive {
  id: string;
  name?: string;
  webViewLink?: string;
  trashed?: boolean;
}

const cacheVide: CacheCles = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

function cacheParDefaut(): CacheCles {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // localStorage inaccessible (navigation privée stricte…).
  }
  return cacheVide;
}

/** Plage A1 encodée pour l'URL, ex. « Chansons!A2:N ». */
function plage(a1: string, onglet: string = ONGLET): string {
  const nom = /^[A-Za-z0-9_]+$/.test(onglet) ? onglet : `'${onglet.replace(/'/g, "''")}'`;
  return encodeURIComponent(`${nom}!${a1}`);
}

function dateLisible(iso: string): string {
  const d = new Date(iso);
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${deux(d.getDate())}-${deux(d.getMonth() + 1)}-${d.getFullYear()} ${deux(d.getHours())}h${deux(d.getMinutes())}`;
}

function nouvelId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function versLigne(c: SongRecord): Cellule[] {
  // Attention : une chaîne vide efface bien la cellule (null la laisserait inchangée).
  return [
    c.id,
    c.titre,
    c.date,
    c.statut,
    c.etape ?? '',
    c.erreur ?? '',
    c.dureeSecondes ?? '',
    c.tempo ?? '',
    c.tonalite ?? '',
    c.mesure ?? '',
    c.instruments.join(', '),
    c.dossierUrl ?? '',
    c.dossierId ?? '',
    // Sans les liens (inutiles, et une cellule est limitée à 50 000 caractères : 10 versions doivent tenir).
    JSON.stringify(c.fichiers.map(({ url: _url, ...f }) => f)),
    c.versions?.length ? JSON.stringify(c.versions) : '',
  ];
}

export function depuisLigne(ligne: unknown[]): SongRecord | null {
  const texte = (i: number): string => (ligne[i] === undefined || ligne[i] === null ? '' : String(ligne[i]));
  const option = (i: number): string | undefined => texte(i) || undefined;
  const nombre = (i: number): number | undefined => {
    if (texte(i) === '') return undefined;
    const n = Number(texte(i).replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  };
  const id = texte(0);
  if (!id) return null;
  let fichiers: SongFile[] = [];
  try {
    const brut: unknown = JSON.parse(texte(13) || '[]');
    if (Array.isArray(brut)) fichiers = brut as SongFile[];
  } catch {
    // Cellule modifiée à la main : on ignore la liste des fichiers.
  }
  let versions: VersionInfo[] | undefined;
  try {
    const brut: unknown = JSON.parse(texte(14) || 'null');
    if (Array.isArray(brut) && brut.length) versions = brut as VersionInfo[];
  } catch {
    // Cellule modifiée à la main : le morceau est vu comme n'ayant qu'une version.
  }
  const statut = texte(3) as SongStatus;
  return {
    id,
    titre: texte(1),
    date: texte(2),
    statut: STATUTS.includes(statut) ? statut : 'en_attente',
    etape: option(4),
    erreur: option(5),
    dureeSecondes: nombre(6),
    tempo: nombre(7),
    tonalite: option(8),
    mesure: option(9),
    instruments: texte(10).split(',').map((s) => s.trim()).filter(Boolean),
    dossierUrl: option(11),
    dossierId: option(12),
    fichiers,
    ...(versions ? { versions } : {}),
  };
}

function parDateDecroissante(a: SongRecord, b: SongRecord): number {
  return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
}

export class GoogleStorage implements SongStorage {
  private appel: OptionsGoogle['fetch'];
  private cache: CacheCles;
  private throttleMs: number;

  private pret: Promise<void> | null = null;
  private racineId = '';
  private tableurId = '';
  /** Identifiant numérique de l'onglet « Chansons » (pour supprimer une ligne). */
  private ongletId = 0;

  private chansons = new Map<string, SongRecord>();
  /** Chansons dont la version en mémoire est plus récente que celle du tableur. */
  private aEcrire = new Set<string>();
  private derniereEcriture = new Map<string, number>();
  private minuteries = new Map<string, ReturnType<typeof setTimeout>>();
  /** File d'attente : une seule écriture à la fois dans le tableur. */
  private file: Promise<unknown> = Promise.resolve();

  constructor(options: OptionsGoogle) {
    this.appel = options.fetch;
    this.cache = options.cache ?? cacheParDefaut();
    this.throttleMs = options.throttleMs ?? 2000;
  }

  // ---------------------------------------------------------------- API publique

  async listSongs(): Promise<SongRecord[]> {
    await this.preparer();
    const lues = await this.lireLignes();
    const resultat: SongRecord[] = [];
    const vues = new Set<string>();
    for (const chanson of lues) {
      if (vues.has(chanson.id)) continue;
      vues.add(chanson.id);
      // Si une écriture est en attente, la version en mémoire fait foi.
      const locale = this.aEcrire.has(chanson.id) ? this.chansons.get(chanson.id) : undefined;
      const retenue = locale ?? chanson;
      this.chansons.set(chanson.id, retenue);
      resultat.push(retenue);
    }
    for (const id of [...this.chansons.keys()]) {
      if (vues.has(id)) continue;
      if (this.aEcrire.has(id)) resultat.push(this.chansons.get(id)!);
      else this.chansons.delete(id);
    }
    return resultat.sort(parDateDecroissante);
  }

  async createSong(titre: string, audio: Blob, audioName: string): Promise<SongRecord> {
    await this.preparer();
    const date = new Date().toISOString();
    const dossier = await this.json<FichierDrive>(`${DRIVE}/files?fields=${encodeURIComponent('id,webViewLink')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: `${titre} – ${dateLisible(date)}`,
        mimeType: MIME_DOSSIER,
        parents: [this.racineId],
        appProperties: { solfegeRole: 'chanson' },
      }),
    });
    const envoye = await this.envoyer(audio, audioName, audio.type || MIME_PAR_TYPE.audio, { dossierId: dossier.id });
    const chanson: SongRecord = {
      id: nouvelId(),
      titre,
      date,
      statut: 'en_attente',
      instruments: [],
      dossierId: dossier.id,
      dossierUrl: dossier.webViewLink ?? `https://drive.google.com/drive/folders/${dossier.id}`,
      fichiers: [{ name: audioName, kind: 'audio', fileId: envoye.id, url: envoye.webViewLink }],
    };
    this.chansons.set(chanson.id, chanson);
    await this.enfiler(async () => {
      await this.json(
        `${SHEETS}/${this.tableurId}/values/${plage('A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [versLigne(chanson)] }) },
      );
      this.derniereEcriture.set(chanson.id, Date.now());
    });
    return chanson;
  }

  async updateSong(id: string, patch: Partial<Omit<SongRecord, 'id'>>): Promise<SongRecord> {
    const trouvee = await this.trouver(id);
    // Relecture synchrone : un autre appel simultané a pu modifier la chanson pendant l'attente.
    const actuelle = this.chansons.get(id) ?? trouvee;
    const fusion: SongRecord = { ...actuelle, ...patch, id };
    this.chansons.set(id, fusion);
    this.aEcrire.add(id);

    // Les simples mises à jour de progression sont regroupées (au plus une écriture toutes les ~2 s).
    const progressionSeule = Object.keys(patch).every((cle) => cle === 'etape');
    const ecoule = Date.now() - (this.derniereEcriture.get(id) ?? 0);
    if (progressionSeule && ecoule < this.throttleMs) {
      if (!this.minuteries.has(id)) {
        const minuterie = setTimeout(() => {
          this.minuteries.delete(id);
          this.ecrire(id).catch((e) => console.warn('Solfège : mise à jour de la progression impossible', e));
        }, this.throttleMs - ecoule);
        this.minuteries.set(id, minuterie);
      }
      return fusion;
    }
    await this.ecrire(id);
    return this.chansons.get(id) ?? fusion;
  }

  async addFile(id: string, file: NouveauFichier): Promise<SongFile> {
    const chanson = await this.trouver(id);
    if (!chanson.dossierId) throw new Error('Cette chanson n’a pas de dossier Drive.');
    const type = file.blob.type || MIME_PAR_TYPE[file.kind];
    // Nouvelle analyse : on remplace le fichier du même nom au lieu de créer un doublon.
    const existant = chanson.fichiers.find((f) => f.name === file.name && f.fileId);
    let envoye: FichierDrive | null = null;
    if (existant?.fileId) {
      try {
        envoye = await this.envoyer(file.blob, file.name, type, { fichierId: existant.fileId });
      } catch (e) {
        // Fichier supprimé entre-temps dans Drive : on le recrée.
        if (!(e instanceof ErreurGoogle && e.status === 404)) throw e;
      }
    }
    if (!envoye) envoye = await this.envoyer(file.blob, file.name, type, { dossierId: chanson.dossierId });

    const fichier: SongFile = { name: file.name, kind: file.kind, fileId: envoye.id, url: envoye.webViewLink };
    if (file.instrument) fichier.instrument = file.instrument;
    if (file.version && file.version !== 1) fichier.version = file.version;

    // On repart de la version la plus récente (d'autres fichiers ont pu être ajoutés pendant l'envoi).
    const recente = this.chansons.get(id) ?? chanson;
    const dejaLa = recente.fichiers.some((f) => f.name === file.name);
    const fichiers = dejaLa
      ? recente.fichiers.map((f) => (f.name === file.name ? fichier : f))
      : [...recente.fichiers, fichier];
    this.chansons.set(id, { ...recente, fichiers });
    this.aEcrire.add(id);
    await this.ecrire(id);
    return fichier;
  }

  async getFile(_id: string, file: SongFile): Promise<Blob> {
    if (!file.fileId) throw new Error(`Le fichier « ${file.name} » n’a pas d’identifiant Drive.`);
    const reponse = await this.appel(`${DRIVE}/files/${encodeURIComponent(file.fileId)}?alt=media`);
    if (!reponse.ok) throw await this.erreur(reponse);
    return reponse.blob();
  }

  async deleteFiles(id: string, fichiers: SongFile[]): Promise<SongRecord> {
    const chanson = await this.trouver(id);
    for (const f of fichiers) {
      if (!f.fileId) continue;
      try {
        await this.json(`${DRIVE}/files/${encodeURIComponent(f.fileId)}?fields=id`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        });
      } catch (e) {
        // Fichier déjà supprimé à la main : rien à faire.
        if (!(e instanceof ErreurGoogle && e.status === 404)) throw e;
      }
    }
    const noms = new Set(fichiers.map((f) => f.name));
    const recente = this.chansons.get(id) ?? chanson;
    const suite = { ...recente, fichiers: recente.fichiers.filter((f) => !noms.has(f.name)) };
    this.chansons.set(id, suite);
    this.aEcrire.add(id);
    await this.ecrire(id);
    return suite;
  }

  async renameSong(id: string, titre: string): Promise<SongRecord> {
    const chanson = await this.trouver(id);
    if (chanson.dossierId) {
      await this.json(`${DRIVE}/files/${encodeURIComponent(chanson.dossierId)}?fields=id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ name: `${titre} – ${dateLisible(chanson.date)}` }),
      });
    }
    return this.updateSong(id, { titre });
  }

  async renameFiles(id: string, renommages: Renommage[]): Promise<SongRecord> {
    const chanson = await this.trouver(id);
    const faits: Renommage[] = [];
    try {
      for (const r of renommages) {
        if (r.fichier.fileId && r.fichier.name !== r.name) {
          await this.json(`${DRIVE}/files/${encodeURIComponent(r.fichier.fileId)}?fields=id`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: JSON.stringify({ name: r.name }),
          });
        }
        faits.push(r);
      }
    } finally {
      // Même si un renommage échoue, la fiche reflète ceux qui ont réussi.
      const recente = this.chansons.get(id) ?? chanson;
      this.chansons.set(id, { ...recente, fichiers: appliquerRenommages(recente.fichiers, faits) });
      this.aEcrire.add(id);
      await this.ecrire(id);
    }
    return this.chansons.get(id)!;
  }

  async deleteSong(id: string): Promise<void> {
    await this.preparer();
    this.annulerMinuterie(id);
    await this.enfiler(async () => {
      const dossierId = this.chansons.get(id)?.dossierId ?? (await this.lireLignes()).find((c) => c.id === id)?.dossierId;
      const ligne = await this.numeroLigne(id);
      if (ligne !== null) {
        await this.json(`${SHEETS}/${this.tableurId}:batchUpdate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requests: [
              { deleteDimension: { range: { sheetId: this.ongletId, dimension: 'ROWS', startIndex: ligne - 1, endIndex: ligne } } },
            ],
          }),
        });
      }
      this.chansons.delete(id);
      this.aEcrire.delete(id);
      this.derniereEcriture.delete(id);
      if (dossierId) {
        try {
          await this.json(`${DRIVE}/files/${encodeURIComponent(dossierId)}?fields=id`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trashed: true }),
          });
        } catch (e) {
          // Dossier déjà supprimé à la main : rien à faire.
          if (!(e instanceof ErreurGoogle && e.status === 404)) throw e;
        }
      }
    });
  }

  /** Écrit tout de suite les progressions en attente (utile avant de quitter la page, et pour les tests). */
  async flush(): Promise<void> {
    await Promise.all([...this.aEcrire].map((id) => this.ecrire(id)));
    await this.file.catch(() => {});
  }

  // ---------------------------------------------------------------- Écritures dans le tableur

  private enfiler<T>(tache: () => Promise<T>): Promise<T> {
    const suite = this.file.then(tache, tache);
    this.file = suite.catch(() => {});
    return suite;
  }

  private annulerMinuterie(id: string) {
    const minuterie = this.minuteries.get(id);
    if (minuterie !== undefined) clearTimeout(minuterie);
    this.minuteries.delete(id);
  }

  /** Écrit la version en mémoire la plus récente de la chanson dans sa ligne. */
  private ecrire(id: string): Promise<void> {
    this.annulerMinuterie(id);
    return this.enfiler(async () => {
      const chanson = this.chansons.get(id);
      // Supprimée entre-temps, ou déjà écrite par une tâche précédente de la file.
      if (!chanson || !this.aEcrire.has(id)) return;
      this.aEcrire.delete(id);
      this.derniereEcriture.set(id, Date.now());
      try {
        const ligne = await this.numeroLigne(id);
        const corps = JSON.stringify({ values: [versLigne(chanson)] });
        const entetes = { 'Content-Type': 'application/json' };
        if (ligne === null) {
          // Ligne supprimée à la main dans le tableur : on la recrée.
          await this.json(
            `${SHEETS}/${this.tableurId}/values/${plage('A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
            { method: 'POST', headers: entetes, body: corps },
          );
        } else {
          await this.json(
            `${SHEETS}/${this.tableurId}/values/${plage(`A${ligne}:${DERNIERE_COL}${ligne}`)}?valueInputOption=RAW`,
            { method: 'PUT', headers: entetes, body: corps },
          );
        }
      } catch (e) {
        if (this.chansons.has(id)) this.aEcrire.add(id);
        throw e;
      }
    });
  }

  /** Numéro de ligne (à partir de 1) de la chanson dans l'onglet, ou `null`. */
  private async numeroLigne(id: string): Promise<number | null> {
    const donnees = await this.json<{ values?: unknown[][] }>(
      `${SHEETS}/${this.tableurId}/values/${plage('A:A')}?majorDimension=COLUMNS&valueRenderOption=UNFORMATTED_VALUE`,
    );
    const colonne = donnees.values?.[0] ?? [];
    // Indice 0 = ligne d'en-têtes.
    for (let i = 1; i < colonne.length; i++) if (String(colonne[i]) === id) return i + 1;
    return null;
  }

  private async lireLignes(): Promise<SongRecord[]> {
    const donnees = await this.json<{ values?: unknown[][] }>(
      `${SHEETS}/${this.tableurId}/values/${plage(`A2:${DERNIERE_COL}`)}?valueRenderOption=UNFORMATTED_VALUE`,
    );
    const chansons: SongRecord[] = [];
    for (const ligne of donnees.values ?? []) {
      const chanson = depuisLigne(ligne);
      if (chanson) chansons.push(chanson);
    }
    return chansons;
  }

  private async trouver(id: string): Promise<SongRecord> {
    await this.preparer();
    let chanson = this.chansons.get(id);
    if (!chanson) {
      await this.listSongs();
      chanson = this.chansons.get(id);
    }
    if (!chanson) throw new Error('Chanson introuvable dans l’historique.');
    return chanson;
  }

  // ---------------------------------------------------------------- Préparation (dossier + tableur)

  private preparer(): Promise<void> {
    if (!this.pret) {
      this.pret = this.initialiser().catch((e) => {
        this.pret = null;
        throw e;
      });
    }
    return this.pret;
  }

  private async initialiser(): Promise<void> {
    // 1. Dossier « Solfège »
    let racine = await this.verifier(this.cache.getItem(CLE_RACINE));
    if (!racine) racine = await this.chercher('racine', MIME_DOSSIER);
    if (!racine) racine = await this.creer(NOM_DOSSIER, MIME_DOSSIER, 'racine');
    this.racineId = racine.id;
    this.cache.setItem(CLE_RACINE, racine.id);

    // 2. Tableur « Solfège – Historique »
    let tableur = await this.verifier(this.cache.getItem(CLE_TABLEUR));
    if (!tableur) tableur = await this.chercher('historique', MIME_TABLEUR);
    if (!tableur) tableur = await this.creer(NOM_TABLEUR, MIME_TABLEUR, 'historique', racine.id);
    this.tableurId = tableur.id;
    this.cache.setItem(CLE_TABLEUR, tableur.id);

    // 3. Onglet « Chansons » avec sa ligne d'en-têtes
    const infos = await this.json<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
      `${SHEETS}/${this.tableurId}?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`,
    );
    const onglets = (infos.sheets ?? []).map((s) => s.properties);
    const existant = onglets.find((o) => o.title === ONGLET);
    if (existant) {
      this.ongletId = existant.sheetId;
      const premiere = await this.json<{ values?: unknown[][] }>(`${SHEETS}/${this.tableurId}/values/${plage(`A1:${DERNIERE_COL}1`)}?valueRenderOption=UNFORMATTED_VALUE`);
      if ((premiere.values?.[0]?.length ?? 0) < ENTETES.length) await this.ecrireEntetes(ONGLET);
      return;
    }
    const entetes = { 'Content-Type': 'application/json' };
    const premier = onglets[0];
    if (!premier) {
      const ajout = await this.json<{ replies: { addSheet: { properties: { sheetId: number } } }[] }>(
        `${SHEETS}/${this.tableurId}:batchUpdate`,
        {
          method: 'POST',
          headers: entetes,
          body: JSON.stringify({
            requests: [{ addSheet: { properties: { title: ONGLET, gridProperties: { frozenRowCount: 1 } } } }],
          }),
        },
      );
      this.ongletId = ajout.replies[0].addSheet.properties.sheetId;
      await this.ecrireEntetes(ONGLET);
      return;
    }
    // Tableur tout neuf : on écrit d'abord les en-têtes dans le premier onglet, puis on le renomme
    // (ainsi, un onglet « Chansons » existant a toujours ses en-têtes).
    await this.ecrireEntetes(premier.title);
    await this.json(`${SHEETS}/${this.tableurId}:batchUpdate`, {
      method: 'POST',
      headers: entetes,
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: { sheetId: premier.sheetId, title: ONGLET, gridProperties: { frozenRowCount: 1 } },
              fields: 'title,gridProperties.frozenRowCount',
            },
          },
        ],
      }),
    });
    this.ongletId = premier.sheetId;
  }

  private async ecrireEntetes(onglet: string): Promise<void> {
    await this.json(`${SHEETS}/${this.tableurId}/values/${plage(`A1:${DERNIERE_COL}1`, onglet)}?valueInputOption=RAW`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [[...ENTETES]] }),
    });
  }

  /** Vérifie qu'un identifiant mémorisé désigne toujours un fichier présent (et pas dans la corbeille). */
  private async verifier(id: string | null): Promise<FichierDrive | null> {
    if (!id) return null;
    try {
      const fichier = await this.json<FichierDrive>(
        `${DRIVE}/files/${encodeURIComponent(id)}?fields=${encodeURIComponent('id,trashed,webViewLink')}`,
      );
      return fichier.trashed ? null : fichier;
    } catch (e) {
      if (e instanceof ErreurGoogle && (e.status === 404 || e.status === 403)) return null;
      throw e;
    }
  }

  private async chercher(role: string, mime: string): Promise<FichierDrive | null> {
    const q = `appProperties has { key='solfegeRole' and value='${role}' } and mimeType='${mime}' and trashed=false`;
    const params = new URLSearchParams({ q, spaces: 'drive', fields: 'files(id,name,webViewLink)', pageSize: '10' });
    const liste = await this.json<{ files?: FichierDrive[] }>(`${DRIVE}/files?${params.toString()}`);
    return liste.files?.[0] ?? null;
  }

  private creer(nom: string, mime: string, role: string, parent?: string): Promise<FichierDrive> {
    return this.json<FichierDrive>(`${DRIVE}/files?fields=${encodeURIComponent('id,webViewLink')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: nom,
        mimeType: mime,
        appProperties: { solfegeRole: role },
        ...(parent ? { parents: [parent] } : {}),
      }),
    });
  }

  // ---------------------------------------------------------------- Envoi de fichiers (protocole « resumable »)

  /**
   * Envoi en deux temps : 1) ouverture d'une session avec les métadonnées, 2) envoi du contenu
   * à l'adresse reçue dans l'en-tête `Location`. Convient aux gros fichiers audio.
   */
  private async envoyer(
    blob: Blob,
    nom: string,
    type: string,
    cible: { dossierId: string } | { fichierId: string },
  ): Promise<FichierDrive> {
    const champs = `uploadType=resumable&fields=${encodeURIComponent('id,name,webViewLink')}`;
    const remplacement = 'fichierId' in cible;
    const url = remplacement
      ? `${DRIVE_ENVOI}/files/${encodeURIComponent(cible.fichierId)}?${champs}`
      : `${DRIVE_ENVOI}/files?${champs}`;
    const metadonnees = remplacement ? { name: nom } : { name: nom, parents: [cible.dossierId] };
    const session = await this.appel(url, {
      method: remplacement ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': type,
        'X-Upload-Content-Length': String(blob.size),
      },
      body: JSON.stringify(metadonnees),
    });
    if (!session.ok) throw await this.erreur(session);
    const adresse = session.headers.get('Location');
    if (!adresse) throw new ErreurGoogle(session.status, 'Google Drive n’a pas renvoyé d’adresse d’envoi.');
    const reponse = await this.appel(adresse, { method: 'PUT', headers: { 'Content-Type': type }, body: blob });
    if (!reponse.ok) throw await this.erreur(reponse);
    return (await reponse.json()) as FichierDrive;
  }

  // ---------------------------------------------------------------- Utilitaires HTTP

  private async json<T = unknown>(url: string, init?: RequestInit): Promise<T> {
    const reponse = await this.appel(url, init);
    if (!reponse.ok) throw await this.erreur(reponse);
    if (reponse.status === 204) return undefined as T;
    return (await reponse.json()) as T;
  }

  private async erreur(reponse: Response): Promise<ErreurGoogle> {
    let detail = '';
    try {
      const corps = (await reponse.json()) as { error?: { message?: string } };
      detail = corps.error?.message ?? '';
    } catch {
      // Réponse sans JSON.
    }
    if (reponse.status === 403 && /has not been used|is disabled|not been enabled/i.test(detail)) {
      return new ErreurGoogle(403, 'Les API Google Drive et Google Sheets doivent être activées dans le projet Google Cloud (voir docs/connexion-google.md).');
    }
    return new ErreurGoogle(reponse.status, `Erreur Google (${reponse.status})${detail ? ` : ${detail}` : ''}`);
  }
}
