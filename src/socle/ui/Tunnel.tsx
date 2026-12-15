// Tunnel d'étapes, commun à toutes les applications, repris de l'assistant de l'application Président :
// une fenêtre qui s'ouvre par-dessus la page (plein écran sur téléphone, feuille centrée sur grand écran),
// avec en haut le titre et la croix, juste dessous la rangée de pastilles — chacune avec son icône et
// son NOM (« ✓ Offre », « 📝 CV »…) : faites en vert, l'étape ouverte en bleu, les suivantes en gris —,
// puis le titre « Étape 2/6 · CV », une aide, le contenu de l'étape, et en bas « ‹ Retour » / bouton principal.
// En version compacte (cartes du Suivi), les mêmes pastilles, plus petites, montrent où en est l'élément.

import type { ReactNode } from 'react';
import { EnteteFenetre, Fenetre } from './Fenetre';

export interface EtapeTunnel { cle: string; nom: string; icone?: string }

interface PropsTunnel {
  etapes: EtapeTunnel[];
  /** Position de l'élément dans le tunnel (0 = première étape) : les étapes avant sont faites. */
  atteinte: number;
  /** Étape affichée (par défaut : l'étape atteinte). */
  ouverte?: number;
  /** Ouvre une étape (absent : pastilles non cliquables). Les étapes après l'étape atteinte restent fermées. */
  onOuvrir?: (position: number) => void;
  compact?: boolean;
  /** Pour les lecteurs d'écran (« Avancement de la candidature »). */
  libelle: string;
}

export function Tunnel({ etapes, atteinte, ouverte = atteinte, onOuvrir, compact, libelle }: PropsTunnel) {
  return (
    <ol className={compact ? 'tunnel tunnel-compact' : 'tunnel'} aria-label={libelle}>
      {etapes.map((e, i) => {
        const faite = i < atteinte;
        const active = !compact && i === ouverte;
        const enCours = i === atteinte;
        const classe = `tunnel-etape${active ? ' tunnel-etape-active' : faite ? ' tunnel-etape-faite' : enCours ? ' tunnel-etape-encours' : ''}`;
        const titre = `Étape ${i + 1} : ${e.nom}${faite ? ' (faite)' : enCours ? ' (en cours)' : ''}`;
        const contenu = (
          <>
            <span className="tunnel-icone" aria-hidden="true">{faite && !active ? '✓' : e.icone ?? i + 1}</span>
            <span className="tunnel-nom">{e.nom}</span>
          </>
        );
        return (
          <li key={e.cle}>
            {onOuvrir && i <= atteinte && !active ? (
              <button type="button" className={classe} onClick={() => onOuvrir(i)} aria-label={titre} title={titre}>{contenu}</button>
            ) : (
              <span className={classe} aria-label={titre} title={titre} aria-current={active || (compact && enCours) ? 'step' : undefined}>{contenu}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** La fenêtre du tunnel : en-tête (titre, croix), pastilles fixes, puis le contenu qui défile. */
export function FenetreTunnel({ titre, avis, onFermer, tunnel, children }: {
  titre: string; avis?: string | null; onFermer: () => void; tunnel: ReactNode; children: ReactNode;
}) {
  return (
    <Fenetre libelle={titre} onFermer={onFermer} feuille>
      <EnteteFenetre titre={titre} avis={avis} onFermer={onFermer} />
      {tunnel}
      <div className="fenetre-corps tunnel-corps">{children}</div>
    </Fenetre>
  );
}

/** Titre d'une étape : « Étape 2/6 · CV » et sa ligne d'aide. */
export function TitreEtape({ position, total, nom, aide }: { position: number; total: number; nom: string; aide?: ReactNode }) {
  return (
    <div className="tunnel-tete">
      <h2 className="tunnel-titre">Étape {position + 1}/{total} · {nom}</h2>
      {aide && <p className="discret">{aide}</p>}
    </div>
  );
}

/** Bas d'une étape : « ‹ Retour » à gauche (lien), action principale à droite. */
export function NavTunnel({ onRetour, children }: { onRetour?: () => void; children?: ReactNode }) {
  return (
    <div className="tunnel-nav">
      {onRetour ? <button type="button" className="lien" onClick={onRetour}>‹ Retour</button> : <span />}
      {children}
    </div>
  );
}
