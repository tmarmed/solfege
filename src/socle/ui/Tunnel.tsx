// Tunnel d'étapes, commun à toutes les applications (repris du tunnel de l'application Président) :
// une rangée de pastilles (faites ✓ en vert, l'étape ouverte en bleu avec son nom, les suivantes avec
// leur numéro), puis le titre « Étape 2/6 · CV », une aide, et en bas « ‹ Retour » / bouton principal.
// En version compacte (cartes du Suivi), les pastilles montrent seulement où en est l'élément.

import type { ReactNode } from 'react';

export interface EtapeTunnel { cle: string; nom: string }

interface PropsTunnel {
  etapes: EtapeTunnel[];
  /** Position de l'élément dans le tunnel (0 = première étape) : les étapes avant sont faites. */
  atteinte: number;
  /** Étape affichée (par défaut : l'étape atteinte). */
  ouverte?: number;
  /** Ouvre une étape déjà atteinte (absent : pastilles non cliquables). */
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
        const active = i === ouverte;
        const classe = `tunnel-etape${active ? ' tunnel-etape-active' : faite ? ' tunnel-etape-faite' : ''}`;
        const texte = active && !compact ? `${i + 1} · ${e.nom}` : faite && !active ? '✓' : String(i + 1);
        const titre = `Étape ${i + 1} : ${e.nom}${faite ? ' (faite)' : i === atteinte ? ' (en cours)' : ''}`;
        return (
          <li key={e.cle}>
            {onOuvrir && i <= atteinte && !active ? (
              <button type="button" className={classe} onClick={() => onOuvrir(i)} aria-label={titre} title={titre}>{texte}</button>
            ) : (
              <span className={classe} aria-label={titre} title={titre} aria-current={active ? 'step' : undefined}>{compact && active ? `${i + 1} · ${e.nom}` : texte}</span>
            )}
          </li>
        );
      })}
    </ol>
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
