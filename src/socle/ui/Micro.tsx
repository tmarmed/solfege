// Enregistrement au micro, commun à toutes les applications : le gros bouton rond de l'écran de choix
// (ou le message quand le micro ne marche pas), la carte « Enregistrement en cours » (chrono, niveau,
// Arrêter, Annuler) et la logique (autorisation, minuteries, durée maximale).

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { inClaudeArtifact } from '../navigateur/save';
import { micBlockedByPage, micErrorOf, micSupported, openMic } from '../navigateur/recorder';
import type { MicSession } from '../navigateur/recorder';
import { IconeMicro } from './Icones';

export type EtatMicro = 'repos' | 'ouverture' | 'enregistrement' | 'refuse' | 'aucun' | 'bloque';

/** Le micro ne peut pas marcher sur cette page (démo hébergée par Claude, ou navigateur sans micro). */
export const microImpossible = () => inClaudeArtifact() || micBlockedByPage() || !micSupported();

/** Message à afficher quand le micro ne marche pas (même texte sur l'écran de choix et sur la fiche). */
export function problemeMicro(etat: EtatMicro): { titre: string; texte: string } | null {
  if (etat === 'bloque') {
    return {
      titre: 'Le micro ne fonctionne pas ici',
      texte: inClaudeArtifact() || micBlockedByPage()
        ? 'Cette page de démonstration est hébergée par Claude, qui interdit l’accès au micro. L’enregistrement fonctionnera dans la version installée de l’application. En attendant, importez un fichier audio.'
        : 'Ce navigateur ne permet pas d’enregistrer avec le micro. Essayez Chrome ou Safari à jour, ou importez un fichier audio.',
    };
  }
  if (etat === 'refuse') {
    return { titre: 'Le micro est bloqué', texte: 'L’accès au micro a été refusé. Pour l’autoriser : touchez « aA » dans la barre d’adresse (iPhone) ou le cadenas (Android, ordinateur), puis Micro → Autoriser, et rechargez la page.' };
  }
  if (etat === 'aucun') return { titre: 'Aucun micro trouvé', texte: 'Aucun micro n’a été trouvé. Branchez un micro ou vérifiez les réglages de l’appareil.' };
  return null;
}

/** Ce qui suit le « ou » de l'écran de choix : le gros bouton rond du micro, ou ce qui l'empêche. */
export function BoutonMicro({ etat, onDemarrer, aide }: { etat: EtatMicro; onDemarrer: () => void; aide: string }) {
  const possible = !microImpossible();
  const probleme = problemeMicro(etat);
  if (probleme) {
    return (
      <>
        <span className="micro-rond micro-rond-bloque" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="3" x2="21" y2="21" /><path d="M9 9v2a3 3 0 0 0 5.1 2.1" /><path d="M15 9.3V5a3 3 0 0 0-5.9-.6" /><path d="M5 11a7 7 0 0 0 11 5.7" /><line x1="12" y1="18" x2="12" y2="22" /></svg>
        </span>
        <strong>{probleme.titre}</strong>
        <span className="message message-erreur" role="alert">{probleme.texte}</span>
        {etat !== 'bloque' && <button type="button" className="bouton bouton-secondaire" onClick={onDemarrer}>Réessayer</button>}
      </>
    );
  }
  return (
    <>
      <button type="button" className={possible ? 'micro-rond' : 'micro-rond micro-rond-indisponible'} onClick={onDemarrer} disabled={etat === 'ouverture'} aria-label="Enregistrer avec le micro">
        <IconeMicro taille={38} />
      </button>
      <strong>Enregistrer avec le micro</strong>
      {possible ? (
        <span className="discret petit">
          {etat === 'ouverture' ? 'Autorisez l’accès au micro dans la fenêtre du navigateur. Si rien ne s’affiche, le micro est bloqué sur cette page.' : aide}
        </span>
      ) : (
        <span className="message message-info">{micSupported() ? 'Le micro ne fonctionne pas dans cette démo : Claude, qui héberge la page, l’interdit. Il fonctionnera dans la version installée.' : 'Ce navigateur ne permet pas d’enregistrer avec le micro.'}</span>
      )}
    </>
  );
}

export const temps = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Carte « Enregistrement en cours » : chrono, niveau du son, consigne, Arrêter et Annuler. */
export function CarteEnregistrement({ badge, secondes, niveaux, consigne, note, onArreter, onAnnuler }: {
  badge: string;
  secondes: number;
  niveaux: number[];
  consigne?: ReactNode;
  note: string;
  onArreter: () => void;
  onAnnuler: () => void;
}) {
  return (
    <section className="carte nouveau micro-carte" aria-live="polite">
      <span className="micro-badge"><span className="micro-point" aria-hidden="true" />{badge}</span>
      <span className="micro-chrono">{temps(secondes)}</span>
      <div className="micro-niveau" role="img" aria-label="Niveau du son">
        {Array.from({ length: 48 }, (_, i) => {
          const v = niveaux[niveaux.length - 48 + i] ?? 0;
          return <span key={i} className={v > 0.85 ? 'fort' : undefined} style={{ height: `${Math.max(6, v * 100)}%` }} />;
        })}
      </div>
      {consigne && <p className="micro-consigne">{consigne}</p>}
      <button type="button" className="micro-stop" onClick={onArreter} aria-label="Arrêter l’enregistrement">
        <svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
        <span>Arrêter</span>
      </button>
      <button type="button" className="lien" onClick={onAnnuler}>Annuler</button>
      <p className="discret petit">{note}</p>
    </section>
  );
}

/** Nom d'un enregistrement : « Enregistrement du 14 déc. 2026 18h05 ». */
export function nomEnregistrement(): string {
  const quand = new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `Enregistrement du ${quand}`.replace(/[:/]/g, 'h').replace(/\s+/g, ' ');
}

/** Logique d'un enregistrement : `onFichier` reçoit le fichier enregistré, nommé. */
export function useMicro({ dureeMax, onFichier, onErreur }: { dureeMax: number; onFichier: (f: File) => void; onErreur: (m: string) => void }) {
  const [etat, setEtat] = useState<EtatMicro>('repos');
  const [secondes, setSecondes] = useState(0);
  const [niveaux, setNiveaux] = useState<number[]>([]);
  const session = useRef<MicSession | null>(null);
  const minuterie = useRef<number | null>(null);
  const rappels = useRef({ onFichier, onErreur });
  useEffect(() => { rappels.current = { onFichier, onErreur }; });
  const arreterMinuterie = () => { if (minuterie.current !== null) window.clearInterval(minuterie.current); minuterie.current = null; };
  useEffect(() => () => { arreterMinuterie(); session.current?.close(); }, []);

  const arreter = async () => {
    const s = session.current;
    if (!s) return;
    arreterMinuterie();
    session.current = null;
    try {
      const audio = await s.stop();
      setEtat('repos');
      rappels.current.onFichier(new File([audio], `${nomEnregistrement()}.${audio.name.split('.').pop()}`, { type: audio.type }));
    } catch (e) {
      setEtat('repos');
      rappels.current.onErreur(e instanceof Error ? e.message : String(e));
    }
  };

  const annuler = () => {
    arreterMinuterie();
    session.current?.close();
    session.current = null;
    setEtat('repos');
  };

  const demarrer = async () => {
    if (microImpossible()) { setEtat('bloque'); return; }
    setEtat('ouverture');
    try {
      const s = await openMic(); // le navigateur demande l'autorisation ici
      session.current = s;
      setSecondes(0);
      setNiveaux([]);
      s.start();
      const debut = Date.now();
      setEtat('enregistrement');
      minuterie.current = window.setInterval(() => {
        const t = (Date.now() - debut) / 1000;
        setSecondes(t);
        setNiveaux((n) => [...n.slice(-47), s.level()]);
        if (t >= dureeMax) void arreter();
      }, 100);
    } catch (e) {
      const type = micErrorOf(e);
      setEtat(type === 'refuse' ? (microImpossible() ? 'bloque' : 'refuse') : type === 'aucun' ? 'aucun' : 'repos');
      if (type === 'autre') rappels.current.onErreur('Le micro n’a pas pu démarrer. Vérifiez qu’aucune autre application ne l’utilise.');
    }
  };

  return { etat, secondes, niveaux, demarrer, arreter, annuler, reinitialiser: () => setEtat('repos') };
}
