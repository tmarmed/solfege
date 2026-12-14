// Journal d'une analyse, gardé sur l'appareil : sert à dire précisément où et comment une analyse
// s'est arrêtée (page rechargée, mémoire insuffisante, erreur), et à reprendre à la bonne étape.

export interface Appareil {
  ios: boolean;
  mobile: boolean;
  /** Mémoire de l'appareil annoncée par le navigateur (Go), si connue. */
  memoire?: number;
  coeurs?: number;
  nom: string;
}

export function appareil(): Appareil {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const mobile = ios || /Android|Mobile/.test(ua);
  const memoire = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const nom = /iPad/.test(ua) || (ios && !/iPhone|iPod/.test(ua)) ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'ordinateur';
  return { ios, mobile, memoire, coeurs: navigator.hardwareConcurrency, nom };
}

interface Etape { t: number; m: string }
interface Journal { debut: number; mode: string; etapes: Etape[] }

const cle = (id: string) => `solfege.journal.${id}`;

function lire(id: string): Journal | null {
  try { return JSON.parse(localStorage.getItem(cle(id)) ?? 'null') as Journal | null; } catch { return null; }
}
function ecrire(id: string, j: Journal) {
  try { localStorage.setItem(cle(id), JSON.stringify(j)); } catch { /* stockage plein ou indisponible */ }
}

export function journalDebut(id: string, mode: string): void {
  ecrire(id, { debut: Date.now(), mode, etapes: [] });
}

/** Note une étape (une même étape qui avance ne remplace que son pourcentage). */
export function journalEtape(id: string, message: string): void {
  const j = lire(id);
  if (!j) return;
  const sansPourcent = (m: string) => m.replace(/\(?\d+\s*%\)?/g, '').replace(/\s+/g, ' ').trim();
  const derniere = j.etapes[j.etapes.length - 1];
  if (derniere && sansPourcent(derniere.m) === sansPourcent(message)) { derniere.m = message; derniere.t = Date.now(); }
  else j.etapes.push({ t: Date.now(), m: message });
  if (j.etapes.length > 30) j.etapes.splice(0, j.etapes.length - 30);
  ecrire(id, j);
}

export function journalEfface(id: string): void {
  try { localStorage.removeItem(cle(id)); } catch { /* ignoré */ }
}

const heure = (t: number) => new Date(t).toLocaleTimeString('fr-FR');

/** Lignes de détail à ajouter à un message d'erreur. */
export function journalDetails(id: string | null, extra: string[] = []): string {
  const a = appareil();
  const lignes: string[] = [];
  const j = id ? lire(id) : null;
  if (j) {
    const der = j.etapes[j.etapes.length - 1];
    if (der) lignes.push(`Dernière étape atteinte : « ${der.m} » à ${heure(der.t)}, ${Math.round((der.t - j.debut) / 1000)} s après le début.`);
    lignes.push(`Étapes : ${j.etapes.map((e) => e.m).join(' → ') || 'aucune'}.`);
    lignes.push(`Type d'analyse : ${j.mode}.`);
  }
  lignes.push(`Appareil : ${a.nom}${a.memoire ? `, mémoire ${a.memoire} Go` : ''}${a.coeurs ? `, ${a.coeurs} cœurs` : ''}.`);
  return [...extra, ...lignes].join('\n');
}
