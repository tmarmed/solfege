// Connexion Google (Google Identity Services, « token client » OAuth 2, sans serveur).
// En mode démo (pas d'identifiant client ou « ?demo » dans l'adresse), rien de tout cela n'est utilisé.

import type { UserInfo } from './types';

export const CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();

export const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email profile';

const CLE_CONNECTE = 'solfege.connecte';
const CLE_EMAIL = 'solfege.email';
const CLE_JETON = 'solfege.jeton';
const URL_GSI = 'https://accounts.google.com/gsi/client';
/** Marge avant l'expiration réelle (1 h) pour renouveler le jeton à l'avance. */
const MARGE_MS = 5 * 60 * 1000;

// --- Types minimaux de Google Identity Services ---
interface ReponseJeton {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}
interface ClientJeton {
  requestAccessToken(options?: { prompt?: string; login_hint?: string }): void;
}
interface ConfigClientJeton {
  client_id: string;
  scope: string;
  callback: (reponse: ReponseJeton) => void;
  error_callback?: (erreur: { type: string; message?: string }) => void;
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient(config: ConfigClientJeton): ClientJeton } } };
  }
}

interface Jeton {
  valeur: string;
  expire: number;
}

/** Vrai si une clé d'API Google est configurée pour ce site. */
export function googleConfigure(): boolean {
  return CLIENT_ID !== '';
}

/** Mode démo : pas d'identifiant client, ou « ?demo » dans l'adresse. */
/**
 * La démo est-elle proposée par ce site ? Non sur le site livré (Netlify : VITE_DEMO=non) ;
 * oui ailleurs (lien Claude, ordinateur de développement).
 */
export const DEMO_DISPONIBLE: boolean = (import.meta.env.VITE_DEMO ?? '').trim().toLowerCase() !== 'non';

export function isDemoMode(): boolean {
  if (!DEMO_DISPONIBLE) return false;
  return !googleConfigure() || new URLSearchParams(window.location.search).has('demo');
}

/** Vrai si l'utilisateur s'était connecté lors d'une visite précédente. */
export function wasSignedIn(): boolean {
  return localStorage.getItem(CLE_CONNECTE) === '1';
}

let jeton: Jeton | null = lireJetonSession();
let demandeEnCours: Promise<string> | null = null;
let chargementGsi: Promise<void> | null = null;

function lireJetonSession(): Jeton | null {
  try {
    const brut = sessionStorage.getItem(CLE_JETON);
    if (!brut) return null;
    const j = JSON.parse(brut) as Jeton;
    return typeof j.valeur === 'string' && typeof j.expire === 'number' ? j : null;
  } catch {
    return null;
  }
}

function memoriserJeton(j: Jeton | null) {
  jeton = j;
  try {
    if (j) sessionStorage.setItem(CLE_JETON, JSON.stringify(j));
    else sessionStorage.removeItem(CLE_JETON);
  } catch {
    // Stockage de session indisponible : le jeton reste seulement en mémoire.
  }
}

function jetonValide(): boolean {
  return jeton !== null && Date.now() < jeton.expire - MARGE_MS;
}

function chargerGsi(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!chargementGsi) {
    chargementGsi = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = URL_GSI;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        chargementGsi = null;
        script.remove();
        reject(new Error('Impossible de charger la connexion Google. Vérifiez votre connexion Internet.'));
      };
      document.head.appendChild(script);
    });
  }
  return chargementGsi;
}

function messageErreur(type: string): string {
  switch (type) {
    case 'popup_failed_to_open':
      return 'La fenêtre de connexion Google a été bloquée par le navigateur.';
    case 'popup_closed':
      return 'La fenêtre de connexion a été fermée avant la fin.';
    case 'access_denied':
      return 'Accès refusé. Solfège a besoin de ces autorisations pour enregistrer vos partitions.';
    default:
      return `Connexion Google impossible (${type}).`;
  }
}

/** Demande un jeton d'accès. `silencieux` : sans écran de consentement si l'accès a déjà été accordé. */
function demanderJeton(silencieux: boolean): Promise<string> {
  if (demandeEnCours) return demandeEnCours;
  const demande = (async () => {
    await chargerGsi();
    return new Promise<string>((resolve, reject) => {
      const client = window.google!.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: (reponse) => {
          if (reponse.error || !reponse.access_token) {
            reject(new Error(reponse.error_description || messageErreur(reponse.error ?? 'inconnue')));
            return;
          }
          const duree = Number(reponse.expires_in) || 3600;
          memoriserJeton({ valeur: reponse.access_token, expire: Date.now() + duree * 1000 });
          localStorage.setItem(CLE_CONNECTE, '1');
          resolve(reponse.access_token);
        },
        error_callback: (erreur) => reject(new Error(messageErreur(erreur.type))),
      });
      const email = localStorage.getItem(CLE_EMAIL) ?? undefined;
      if (silencieux) client.requestAccessToken({ prompt: '', login_hint: email });
      else client.requestAccessToken(email ? { prompt: '', login_hint: email } : {});
    });
  })();
  demandeEnCours = demande;
  const liberer = () => {
    if (demandeEnCours === demande) demandeEnCours = null;
  };
  demande.then(liberer, liberer);
  return demande;
}

/** Connexion à la demande de l'utilisateur (clic sur « Se connecter avec Google »). */
export async function signIn(): Promise<UserInfo> {
  await demanderJeton(false);
  return fetchUserInfo();
}

/**
 * Au chargement de la page : retrouve la session précédente sans écran de consentement.
 * Renvoie `null` si ce n'est pas possible (jamais connecté, fenêtre bloquée…).
 */
export async function restoreSession(): Promise<UserInfo | null> {
  if (!googleConfigure()) return null;
  if (!jetonValide() && !wasSignedIn()) return null;
  try {
    return await fetchUserInfo();
  } catch {
    return null;
  }
}

/** Jeton d'accès valide ; renouvelé en silence s'il est expiré ou sur le point de l'être. */
export async function getAccessToken(): Promise<string> {
  if (jetonValide()) return jeton!.valeur;
  return demanderJeton(true);
}

/**
 * À appeler sur un clic de l'utilisateur avant un long travail : si le jeton expire dans moins de
 * `minutes`, on le renouvelle tout de suite (la fenêtre Google n'est pas bloquée pendant un clic).
 */
export async function ensureFreshToken(minutes: number): Promise<void> {
  if (!googleConfigure()) return;
  if (jeton !== null && Date.now() < jeton.expire - minutes * 60 * 1000) return;
  await demanderJeton(true);
}

/** `fetch` avec le jeton Google ; en cas de 401, renouvelle le jeton et réessaie une fois. */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const appeler = async (valeur: string) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${valeur}`);
    return fetch(url, { ...init, headers });
  };
  const reponse = await appeler(await getAccessToken());
  if (reponse.status !== 401) return reponse;
  memoriserJeton(null);
  let nouveau: string;
  try {
    nouveau = await demanderJeton(true);
  } catch {
    throw new Error('Votre session Google a expiré. Reconnectez-vous pour continuer.');
  }
  return appeler(nouveau);
}

export async function fetchUserInfo(): Promise<UserInfo> {
  const reponse = await authFetch('https://www.googleapis.com/oauth2/v3/userinfo');
  if (!reponse.ok) throw new Error(`Impossible de lire le profil Google (${reponse.status}).`);
  const profil = (await reponse.json()) as { name?: string; email?: string; picture?: string };
  const email = profil.email ?? '';
  if (email) localStorage.setItem(CLE_EMAIL, email);
  return { nom: profil.name || email || 'Utilisateur', email, photo: profil.picture };
}

/** Oublie la session sur cet appareil (l'autorisation Google elle-même n'est pas révoquée). */
export function signOut(): void {
  memoriserJeton(null);
  localStorage.removeItem(CLE_CONNECTE);
  localStorage.removeItem(CLE_EMAIL);
}
