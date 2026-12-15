// Recherche de travail — lecture et écriture du tableau de suivi existant (Google Sheets, API REST).
// Chaque onglet dont la première ligne a les colonnes « Entreprise », « Poste » et « Décision » est lu
// (ex. « Client direct », « ESN ») ; le « Tableau de bord » est ignoré.

import { authFetch } from '../socle/auth';
import { COLONNES, DECISION, aujourdhui, lettre, lireEntetes, normaliser, offreDepuisLigne } from './offres';
import type { Champ, ChampEcrit, Offre, SourceOffres } from './offres';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

const plage = (onglet: string, a1: string) => `'${onglet.replace(/'/g, "''")}'!${a1}`;

async function appeler<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await authFetch(url, init);
  if (r.ok) return (await r.json()) as T;
  let detail = '';
  try { detail = ((await r.json()) as { error?: { message?: string } }).error?.message ?? ''; } catch { /* corps illisible */ }
  if (r.status === 403 || r.status === 404) {
    throw new Error(`Le tableau de suivi est inaccessible (${r.status}${detail ? ` : ${detail}` : ''}). Vérifiez son lien dans « Réglages » et que ce compte Google peut le modifier.`);
  }
  throw new Error(`Erreur Google Sheets ${r.status}${detail ? ` : ${detail}` : ''}`);
}

interface Onglet { titre: string; cols: Partial<Record<Champ, number>> }

export class TableurOffres implements SourceOffres {
  private onglets: Onglet[] = [];
  private id: string;
  constructor(id: string) { this.id = id; }

  async lister(): Promise<Offre[]> {
    const meta = await appeler<{ sheets?: { properties: { title: string } }[] }>(`${SHEETS}/${this.id}?fields=sheets.properties.title`);
    const titres = (meta.sheets ?? []).map((s) => s.properties.title);
    if (!titres.length) return [];
    const plages = titres.map((t) => `ranges=${encodeURIComponent(plage(t, 'A1:Z'))}`).join('&');
    type Lot = { valueRanges?: { values?: unknown[][] }[] };
    const [valeurs, formules] = await Promise.all([
      appeler<Lot>(`${SHEETS}/${this.id}/values:batchGet?${plages}&valueRenderOption=FORMATTED_VALUE`),
      appeler<Lot>(`${SHEETS}/${this.id}/values:batchGet?${plages}&valueRenderOption=FORMULA`),
    ]);
    const offres: Offre[] = [];
    this.onglets = [];
    titres.forEach((titre, n) => {
      const lignes = valeurs.valueRanges?.[n]?.values ?? [];
      const cols = lireEntetes(lignes[0] ?? []);
      if (!cols) return;
      this.onglets.push({ titre, cols });
      const brutes = formules.valueRanges?.[n]?.values ?? [];
      for (let i = 1; i < lignes.length; i++) {
        const o = offreDepuisLigne(titre, i + 1, lignes[i], brutes[i] ?? [], cols);
        if (o) offres.push(o);
      }
    });
    if (!this.onglets.length) throw new Error('Aucun onglet d’offres trouvé dans ce tableau : il faut une première ligne avec « Entreprise », « Poste » et « Décision ».');
    // Les plus récentes d'abord (date repérée jj/mm/aaaa), puis par ligne.
    const cle = (o: Offre) => { const m = o.date.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}` : ''; };
    return offres.sort((a, b) => cle(b).localeCompare(cle(a)) || b.ligne - a.ligne);
  }

  private async onglet(titre: string): Promise<Onglet> {
    if (!this.onglets.length) await this.lister();
    const o = this.onglets.find((x) => x.titre === titre);
    if (!o) throw new Error(`L’onglet « ${titre} » n’existe plus dans le tableau de suivi.`);
    return o;
  }

  /** La ligne a pu bouger (tri, ligne ajoutée) : on la retrouve avant d'écrire. */
  private async ligneDe(o: Offre): Promise<number> {
    const { cols } = await this.onglet(o.onglet);
    const r = await appeler<{ values?: unknown[][] }>(`${SHEETS}/${this.id}/values/${encodeURIComponent(plage(o.onglet, `A${o.ligne}:Z${o.ligne}`))}`);
    const cell = (c: Champ) => normaliser(String(r.values?.[0]?.[cols[c] ?? -1] ?? ''));
    if (cell('poste') === normaliser(o.poste) && cell('entreprise') === normaliser(o.entreprise)) return o.ligne;
    const relue = (await this.lister()).find((x) => x.id === o.id);
    if (!relue) throw new Error(`L’offre « ${o.poste} » n’est plus dans le tableau de suivi.`);
    return relue.ligne;
  }

  async ecrire(o: Offre, champs: Partial<Record<ChampEcrit, string>>): Promise<Offre> {
    const { cols } = await this.onglet(o.onglet);
    const ligne = await this.ligneDe(o);
    const data = (Object.entries(champs) as [ChampEcrit, string][]).map(([c, v]) => {
      if (cols[c] === undefined) throw new Error(`Colonne « ${COLONNES[c][0]} » introuvable dans l’onglet « ${o.onglet} ».`);
      return { range: plage(o.onglet, `${lettre(cols[c]!)}${ligne}`), values: [[v]] };
    });
    await appeler(`${SHEETS}/${this.id}/values:batchUpdate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
    });
    return { ...o, ...champs, ligne };
  }

  async ajouter(nouvelle: Partial<Offre>, genre: 'client' | 'esn'): Promise<void> {
    if (!this.onglets.length) await this.lister();
    const cible = this.onglets.find((x) => normaliser(x.titre).includes(genre === 'esn' ? 'esn' : 'client')) ?? this.onglets[0];
    const largeur = Math.max(...Object.values(cible.cols).map((i) => i ?? 0)) + 1;
    const ligne: string[] = Array(largeur).fill('');
    const valeurs: Partial<Record<Champ, string>> = { date: aujourdhui(), source: 'Ajout manuel', decision: DECISION.aDecider, ...nouvelle };
    for (const [c, v] of Object.entries(valeurs) as [Champ, string][]) {
      if (cible.cols[c] !== undefined && typeof v === 'string') ligne[cible.cols[c]!] = v;
    }
    await appeler(`${SHEETS}/${this.id}/values/${encodeURIComponent(plage(cible.titre, 'A1'))}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [ligne] }),
    });
  }
}
