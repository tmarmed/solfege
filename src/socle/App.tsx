// Coque de l'application : connexion, en-tête et les deux onglets.

import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { DEMO_DISPONIBLE, fetchUserInfo, googleConfigure, isDemoMode, prechargerConnexion, renouvelerSession, sessionMemorisee, signIn, signOut, surEtatSession } from './auth';
import type { EtatSession } from './auth';
import { createStorage } from './storage';
import type { UserInfo } from './types';
import { APPLICATION, ATELIER, ouvrirApplication } from './application';
import { IconeGauche } from './ui/Icones';
import { Connexion } from './ui/Connexion';
import { Logo } from './ui/Logo';
import { MonCompte } from './ui/MonCompte';

type Onglet = 'nouveau' | 'historique';
type Phase = 'chargement' | 'connexion' | 'pret';

const DEMO = isDemoMode();

/** Les deux onglets de l'application publiée, fournis par elle (src/applications.tsx). */
const ECRANS = { Nouveau: lazy(APPLICATION.ecrans.Nouveau), Historique: lazy(APPLICATION.ecrans.Historique) };

function messageDe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export default function App() {
  // Déjà connecté sur cet appareil : l'application s'ouvre tout de suite, sans écran de connexion.
  const [utilisateur, setUtilisateur] = useState<UserInfo | null>(() => (DEMO ? null : sessionMemorisee()));
  const [phase, setPhase] = useState<Phase>(() => (DEMO || utilisateur ? 'pret' : 'connexion'));
  const [etatSession, setEtatSession] = useState<EtatSession>('ok');
  const [renouvellement, setRenouvellement] = useState<{ enCours: boolean; erreur: string | null }>({ enCours: false, erreur: null });
  const [connexionEnCours, setConnexionEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet>('nouveau');
  const [refreshKey, setRefreshKey] = useState(0);
  /** Morceau ouvert dans la fenêtre de modification de l'Historique : l'onglet Nouveau ne doit plus l'afficher. */
  const [ouvertAilleurs, setOuvertAilleurs] = useState<string | null>(null);
  const [compteOuvert, setCompteOuvert] = useState(false);

  // Google est préparé dès l'ouverture : sa fenêtre pourra s'ouvrir au premier toucher, sans être bloquée.
  useEffect(() => {
    if (DEMO) return;
    prechargerConnexion();
    return surEtatSession((e) => {
      setEtatSession(e);
      if (e === 'ok') setRenouvellement({ enCours: false, erreur: null });
    });
  }, []);

  // Profil complet (nom, photo) relu en arrière-plan quand on ne connaît que l'e-mail.
  const profilPartiel = !!utilisateur && !utilisateur.photo && utilisateur.nom === utilisateur.email;
  useEffect(() => {
    if (DEMO || !profilPartiel) return;
    void fetchUserInfo().then(setUtilisateur).catch(() => {});
  }, [profilPartiel]);

  /** Reconnexion après expiration : nouveau jeton Google (la fenêtre s'ouvre et se referme seule si l'accès est déjà accordé). */
  const continuerSession = () => {
    setRenouvellement({ enCours: true, erreur: null });
    renouvelerSession().catch((e) => setRenouvellement({ enCours: false, erreur: messageDe(e) }));
  };

  const storage = useMemo(() => (phase === 'pret' ? createStorage(DEMO ? 'demo' : 'google') : null), [phase]);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Version Google : ce que l'application prévoit à la première connexion (ex. un exemple dans l'historique).
  useEffect(() => {
    if (DEMO || !storage || !utilisateur?.email || !APPLICATION.premiereConnexion) return;
    void APPLICATION.premiereConnexion(storage, utilisateur.email, refresh).catch((e) => console.warn('Première connexion :', e));
  }, [storage, utilisateur, refresh]);

  const connecter = async () => {
    setConnexionEnCours(true);
    setErreur(null);
    try {
      setUtilisateur(await signIn());
      setPhase('pret');
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setConnexionEnCours(false);
    }
  };

  const allerEnDemo = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('demo', '');
    window.location.assign(url.toString().replace('demo=', 'demo'));
  };

  const quitterDemo = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('demo');
    window.location.assign(url.toString());
  };

  const deconnecter = () => {
    signOut();
    setUtilisateur(null);
    setPhase('connexion');
    setOnglet('nouveau');
  };

  if (phase === 'chargement') {
    return (
      <div className="connexion">
        <p className="discret centre">
          <span className="roue" aria-hidden="true" /> Connexion à Google…
        </p>
      </div>
    );
  }

  if (phase === 'connexion' || !storage) {
    return <Connexion enCours={connexionEnCours} erreur={erreur} onConnexion={() => void connecter()} onDemo={DEMO_DISPONIBLE ? allerEnDemo : undefined} />;
  }

  return (
    <div className="app">
      <header className="entete">
        <div className="entete-contenu">
          <div className="marque">
            {ATELIER && (
              <button type="button" className="retour-accueil" onClick={() => ouvrirApplication(null)} aria-label="Toutes les applications" title="Toutes les applications">
                <IconeGauche />
              </button>
            )}
            <Logo />
            <span className="marque-nom">{APPLICATION.nom}</span>
            {DEMO && <span className="badge-demo"><span className="badge-demo-mot">Mode </span>démo</span>}
          </div>
          {/* Comme dans Président : la roue ouvre le compte (profil, IA, déconnexion). */}
          <button type="button" className="entete-reglages" aria-label="Mon compte" title="Mon compte" onClick={() => setCompteOuvert(true)}>⚙︎</button>
        </div>
        <h1 className="grand-titre">{onglet === 'nouveau' ? 'Nouveau' : 'Suivi'}</h1>
      </header>

      <nav className="onglets" role="tablist" aria-label="Navigation principale">
        <button type="button" role="tab" id="onglet-nouveau" aria-selected={onglet === 'nouveau'} aria-controls="panneau-nouveau" className="onglet" onClick={() => setOnglet('nouveau')}>
          <span className="onglet-icone" aria-hidden="true">＋</span>
          Nouveau
        </button>
        <button type="button" role="tab" id="onglet-historique" aria-selected={onglet === 'historique'} aria-controls="panneau-historique" className="onglet" onClick={() => setOnglet('historique')}>
          <span className="onglet-icone" aria-hidden="true">✓</span>
          Suivi
        </button>
      </nav>

      {compteOuvert && (
        <MonCompte
          utilisateur={utilisateur}
          demo={DEMO}
          onFermer={() => setCompteOuvert(false)}
          onDeconnecter={() => { setCompteOuvert(false); deconnecter(); }}
          onQuitterDemo={DEMO && googleConfigure() ? quitterDemo : undefined}
        />
      )}

      <main className="contenu">
        {/* Session expirée : directement la page de connexion, par-dessus l'application (rien n'est perdu dessous). */}
        {etatSession === 'a_renouveler' && (
          <Connexion
            enCours={renouvellement.enCours}
            erreur={renouvellement.erreur}
            onConnexion={continuerSession}
            expiree={{ onAutreCompte: deconnecter }}
          />
        )}
        {DEMO && (
          <p className="message message-info">
            Mode démo : rien n’est envoyé à Google, le suivi et les fichiers restent dans ce navigateur.
          </p>
        )}
        <Suspense fallback={<p className="discret centre"><span className="roue" aria-hidden="true" /> Chargement…</p>}>
        {/* « Nouveau » reste monté quand on change d'onglet : une analyse longue peut y être en cours. */}
        <div role="tabpanel" id="panneau-nouveau" aria-labelledby="onglet-nouveau" hidden={onglet !== 'nouveau'}>
          <ECRANS.Nouveau storage={storage} onSongChanged={refresh} onVoirHistorique={() => setOnglet('historique')} ouvertAilleurs={ouvertAilleurs} />
        </div>
        <div role="tabpanel" id="panneau-historique" aria-labelledby="onglet-historique" hidden={onglet !== 'historique'}>
          <ECRANS.Historique storage={storage} refreshKey={refreshKey} actif={onglet === 'historique'} onOuvertureFiche={setOuvertAilleurs} onVoirNouveau={() => setOnglet('nouveau')} />
        </div>
        </Suspense>
      </main>
    </div>
  );
}
