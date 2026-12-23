// Connexion Google (Google Identity Services, « token client » OAuth 2, sans serveur).
// En mode démo (pas d'identifiant client ou « ?demo » dans l'adresse), rien de tout cela n'est utilisé.

import { APPLICATION } from './application';
import type { UserInfo } from './types';

export const CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();

const SCOPE_FICHIERS = 'https://www.googleapis.com/auth/drive.file';
const SCOPES_SOCLE = `${SCOPE_FICHIERS} openid email profile`;
/** Accès demandés à Google : ceux du socle, plus ceux de l'application ouverte (ex. lire un tableur existant). */
export const SCOPES = [SCOPES_SOCLE, APPLICATION.scopes ?? ''].join(' ').trim();
/**
 * Accès sans lesquels rien ne marche : les fichiers de l'utilisateur (toutes les applications ; Google laisse
 * décocher cette case), plus ceux propres à l'application. Un jeton qui ne les a pas n'est pas gardé.
 */
const SCOPES_EXIGES = [SCOPE_FICHIERS, ...(APPLICATION.scopes ?? '').split(/\s+/).filter(Boolean)];

const CLE_CONNECTE = 'solfege.connecte';
const CLE_EMAIL = 'solfege.email';
const CLE_JETON = 'solfege.jeton';
/** Profil Google (nom, e-mail, photo) gardé sur l'appareil : l'application s'ouvre sans repasser par la connexion. */
const CLE_PROFIL = 'solfege.profil';
const URL_GSI = 'https://accounts.google.com/gsi/client';
/** Marge avant l'expiration réelle (1 h) pour renouveler le jeton à l'avance. */
const MARGE_MS = 5 * 60 * 1000;

// --- Types minimaux de Google Identity Services ---
interface ReponseJeton {
  access_token?: string;
  scope?: string;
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
  /** Accès accordés par Google (absent pour un jeton gardé avant ce champ). */
  portee?: string;
}

/** Vrai si le jeton donne tous les accès indispensables. */
function porteeSuffisante(portee: string | undefined): boolean {
  const accordes = (portee ?? '').split(/\s+/);
  return SCOPES_EXIGES.every((s) => accordes.includes(s));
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
/** Client Google préparé à l'avance : la fenêtre Google doit s'ouvrir pendant le toucher, sans attente. */
let client: ClientJeton | null = null;
let demandeCourante: { resolve: (v: string) => void; reject: (e: Error) => void } | null = null;

/** État de la session : « a_renouveler » = un appel Google attend que l'utilisateur touche « Continuer ». */
export type EtatSession = 'ok' | 'a_renouveler';
let etat: EtatSession = 'ok';
const abonnes = new Set<(e: EtatSession) => void>();
/** Appels Google en attente d'un nouveau jeton (hors d'un toucher, la fenêtre Google serait bloquée). */
let enAttente: { resolve: (v: string) => void; reject: (e: Error) => void }[] = [];

export function surEtatSession(cb: (e: EtatSession) => void): () => void {
  abonnes.add(cb);
  cb(etat);
  return () => { abonnes.delete(cb); };
}
function changerEtat(e: EtatSession) {
  if (etat === e) return;
  etat = e;
  for (const cb of abonnes) cb(e);
}

function lireJetonSession(): Jeton | null {
  try {
    const brut = localStorage.getItem(CLE_JETON) ?? sessionStorage.getItem(CLE_JETON);
    if (!brut) return null;
    const j = JSON.parse(brut) as Jeton;
    if (!porteeSuffisante(j.portee)) return null;
    return typeof j.valeur === 'string' && typeof j.expire === 'number' ? j : null;
  } catch {
    return null;
  }
}

/** Vrai si l'on est connecté (jeton encore bon) mais qu'il manque un accès propre à l'application ouverte. */
export function accesManquant(): boolean {
  if (jeton) return false;
  try {
    const j = JSON.parse(localStorage.getItem(CLE_JETON) ?? 'null') as Jeton | null;
    return !!j && Date.now() < j.expire && !porteeSuffisante(j.portee);
  } catch {
    return false;
  }
}

function memoriserJeton(j: Jeton | null) {
  jeton = j;
  try {
    if (j) localStorage.setItem(CLE_JETON, JSON.stringify(j));
    else localStorage.removeItem(CLE_JETON);
    sessionStorage.removeItem(CLE_JETON);
  } catch {
    // Stockage indisponible : le jeton reste seulement en mémoire.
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
      return `Accès refusé. ${APPLICATION.nom} a besoin de ces autorisations pour enregistrer votre travail.`;
    default:
      return `Connexion Google impossible (${type}).`;
  }
}

/** Charge Google Identity Services et prépare le client (une seule fois). */
function preparerClient(): Promise<void> {
  return chargerGsi().then(() => {
    if (client) return;
    client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: (reponse) => {
        const d = demandeCourante;
        demandeCourante = null;
        if (reponse.error || !reponse.access_token) {
          d?.reject(new Error(reponse.error_description || messageErreur(reponse.error ?? 'inconnue')));
          return;
        }
        if (reponse.scope !== undefined && !porteeSuffisante(reponse.scope)) {
          d?.reject(new Error(`Accès incomplet : recommencez et cochez toutes les cases dans la fenêtre Google. ${APPLICATION.nom} en a besoin pour ranger votre travail dans votre compte.`));
          return;
        }
        const duree = Number(reponse.expires_in) || 3600;
        memoriserJeton({ valeur: reponse.access_token, expire: Date.now() + duree * 1000, portee: reponse.scope ?? SCOPES });
        localStorage.setItem(CLE_CONNECTE, '1');
        d?.resolve(reponse.access_token);
        // Les appels qui attendaient repartent tout seuls.
        const attente = enAttente;
        enAttente = [];
        for (const a of attente) a.resolve(reponse.access_token);
        changerEtat('ok');
      },
      error_callback: (erreur) => {
        const d = demandeCourante;
        demandeCourante = null;
        d?.reject(new Error(messageErreur(erreur.type)));
      },
    });
  });
}

/** À appeler au démarrage : Google est prêt avant le premier toucher (sinon la fenêtre serait bloquée). */
export function prechargerConnexion(): void {
  if (googleConfigure()) void preparerClient().catch(() => {});
}

/**
 * Demande un jeton d'accès. `silencieux` : sans écran de consentement si l'accès a déjà été accordé
 * (la fenêtre Google s'ouvre et se referme seule). `forcer` : remplace une demande restée sans réponse
 * (fenêtre fermée à la main).
 */
function demanderJeton(silencieux: boolean, forcer = false): Promise<string> {
  if (demandeEnCours && !forcer) return demandeEnCours;
  if (forcer && demandeCourante) {
    demandeCourante.reject(new Error('Demande remplacée.'));
    demandeCourante = null;
  }
  const demande = new Promise<string>((resolve, reject) => {
    const ouvrir = () => {
      demandeCourante = { resolve, reject };
      const email = localStorage.getItem(CLE_EMAIL) ?? undefined;
      // Appel synchrone : il doit rester dans le toucher de l'utilisateur.
      if (silencieux || email) client!.requestAccessToken({ prompt: '', login_hint: email });
      else client!.requestAccessToken({});
    };
    if (client) ouvrir();
    else preparerClient().then(ouvrir, reject);
  });
  demandeEnCours = demande;
  const liberer = () => {
    if (demandeEnCours === demande) demandeEnCours = null;
  };
  demande.then(liberer, liberer);
  return demande;
}

/** Connexion à la demande de l'utilisateur (clic sur « Se connecter avec Google »). */
export async function signIn(): Promise<UserInfo> {
  await demanderJeton(false, true);
  return fetchUserInfo();
}

/**
 * Au chargement de la page : l'utilisateur déjà connecté sur cet appareil retrouve l'application tout de
 * suite, sans écran de connexion (profil gardé sur l'appareil). Si le jeton a expiré, il sera renouvelé
 * au premier toucher (bandeau « Continuer »), sans repasser par la connexion.
 */
export function sessionMemorisee(): UserInfo | null {
  if (!googleConfigure()) return null;
  if (!wasSignedIn() && !jetonValide()) return null;
  try {
    const brut = localStorage.getItem(CLE_PROFIL);
    if (brut) {
      const p = JSON.parse(brut) as UserInfo;
      if (p && typeof p.email === 'string') return p;
    }
  } catch {
    // Profil illisible : on repart de l'e-mail.
  }
  const email = localStorage.getItem(CLE_EMAIL);
  return email ? { nom: email, email } : null;
}

/** Renouvelle la session, à appeler sur un toucher (« Continuer » du bandeau). */
export function renouvelerSession(): Promise<string> {
  return demanderJeton(true, true);
}

/** Jeton d'accès valide ; renouvelé en silence s'il est expiré ou sur le point de l'être. */
export async function getAccessToken(): Promise<string> {
  if (jetonValide()) return jeton!.valeur;
  // Pendant un toucher de l'utilisateur, la fenêtre Google peut s'ouvrir : on renouvelle tout de suite.
  const nav = navigator as Navigator & { userActivation?: { isActive: boolean } };
  if (nav.userActivation?.isActive) return demanderJeton(true);
  // Sinon le navigateur la bloquerait : on attend que l'utilisateur touche « Continuer » (bandeau).
  return new Promise<string>((resolve, reject) => {
    enAttente.push({ resolve, reject });
    changerEtat('a_renouveler');
  });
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
  return appeler(await getAccessToken());
}

export async function fetchUserInfo(): Promise<UserInfo> {
  const reponse = await authFetch('https://www.googleapis.com/oauth2/v3/userinfo');
  if (!reponse.ok) throw new Error(`Impossible de lire le profil Google (${reponse.status}).`);
  const profil = (await reponse.json()) as { name?: string; email?: string; picture?: string };
  const email = profil.email ?? '';
  if (email) localStorage.setItem(CLE_EMAIL, email);
  const utilisateur: UserInfo = { nom: profil.name || email || 'Utilisateur', email, photo: profil.picture };
  try { localStorage.setItem(CLE_PROFIL, JSON.stringify(utilisateur)); } catch { /* stockage indisponible */ }
  return utilisateur;
}

/** Oublie la session sur cet appareil (l'autorisation Google elle-même n'est pas révoquée). */
export function signOut(): void {
  memoriserJeton(null);
  localStorage.removeItem(CLE_CONNECTE);
  localStorage.removeItem(CLE_EMAIL);
  localStorage.removeItem(CLE_PROFIL);
  const attente = enAttente;
  enAttente = [];
  for (const a of attente) a.reject(new Error('Déconnecté.'));
  changerEtat('ok');
}
