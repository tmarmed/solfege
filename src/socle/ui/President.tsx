// Composants repris de l'application Président (tmarmed/default, dossier mobile/), à l'identique :
// même aspect, mêmes noms en commentaire. Président est une application React Native ; le socle est un
// site web : ils sont donc refaits ici une seule fois, et toutes les applications du socle les utilisent.
//   Chips       → Puces          (rangée de boutons à choix unique : filtres « Toutes spécialités »…)
//   Segmented   → Segments       (sélecteur à segments de même largeur : « Tous / À lire / En cours »)
//   TaskItem    → CarteSuivi     (carte blanche, bande de couleur à gauche, rond à cocher, titre, infos)
//   fab         → BoutonFlottant (rond bleu « + » en bas à droite)
//   menu sheet  → FeuilleBas     (feuille qui monte du bas sur un fond assombri)
//   header      → GrandTitre     (titre de 28 px)

import { useEffect } from 'react';
import type { ReactNode } from 'react';

export interface OptionPuce<T extends string> { value: T; label: string; color?: string }

/** Chips de Président : boutons à choix unique ; `compact` = une seule ligne qui défile. */
export function Puces<T extends string>({ options, value, onChange, compact, libelle }: { options: OptionPuce<T>[]; value: T; onChange: (v: T) => void; compact?: boolean; libelle?: string }) {
  return (
    <div className={compact ? 'puces puces-compactes' : 'puces'} role="group" aria-label={libelle}>
      {options.map((o) => {
        const actif = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            className="puce"
            aria-pressed={actif}
            onClick={() => onChange(o.value)}
            style={actif ? { background: o.color ?? 'var(--primaire)', borderColor: o.color ?? 'var(--primaire)' } : undefined}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Segmented de Président : segments de même largeur. */
export function Segments<T extends string>({ options, value, onChange, libelle }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; libelle?: string }) {
  return (
    <div className="segments" role="group" aria-label={libelle}>
      {options.map((o) => (
        <button key={o.value} type="button" className="segment" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** TaskItem de Président : bande de couleur, rond (coché = fini), titre, ligne d'infos, actions à droite. */
export function CarteSuivi({ couleur, fini, onRond, libelleRond, titre, infos, onOuvrir, actions, children }: {
  couleur?: string;
  fini?: boolean;
  /** Toucher le rond (ex. voir le résultat de l'IA). */
  onRond?: () => void;
  libelleRond?: string;
  titre: ReactNode;
  infos?: ReactNode;
  onOuvrir?: () => void;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const rond = <Rond fini={fini} cache={!onRond} />;
  const corps = (
    <>
      <span className="carte-suivi-titre">{titre}</span>
      {infos && <span className="carte-suivi-infos">{infos}</span>}
    </>
  );
  return (
    <article className="carte-suivi">
      <div className="carte-suivi-ligne">
        <span className="carte-suivi-bande" style={{ background: couleur ?? 'var(--primaire)' }} aria-hidden="true" />
        {onRond ? <button type="button" className="carte-suivi-bouton-rond" aria-label={libelleRond} onClick={onRond}>{rond}</button> : <span className="carte-suivi-bouton-rond">{rond}</span>}
        {onOuvrir ? <button type="button" className="carte-suivi-corps" onClick={onOuvrir}>{corps}</button> : <div className="carte-suivi-corps">{corps}</div>}
        {actions && <div className="carte-suivi-actions">{actions}</div>}
      </div>
      {children}
    </article>
  );
}

/** Rond de Président : vide, ou vert avec une coche quand c'est fait. */
export function Rond({ fini, cache = true }: { fini?: boolean; cache?: boolean }) {
  return <span className={fini ? 'carte-suivi-rond carte-suivi-rond-fini' : 'carte-suivi-rond'} aria-hidden={cache}>{fini ? '✓' : ''}</span>;
}

/** Bouton discret, juste une petite icône (ex. le crayon « Modifier » qu'on utilise peu). `actif` : enfoncé. */
export function BoutonDiscret({ libelle, onClick, actif, children }: { libelle: string; onClick: () => void; actif?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="bouton-discret" aria-label={libelle} title={libelle} aria-pressed={actif === undefined ? undefined : actif} onClick={onClick}>
      {children}
    </button>
  );
}

/** Petit bouton gris arrondi de Président (« Modifier », « 3 sous-tâches »…). */
export function PetitBouton({ children, onClick, libelle }: { children: ReactNode; onClick: () => void; libelle?: string }) {
  return <button type="button" className="petit-bouton" aria-label={libelle} onClick={onClick}>{children}</button>;
}

/** Bouton flottant « + » de Président. */
export function BoutonFlottant({ libelle, onClick }: { libelle: string; onClick: () => void }) {
  return <button type="button" className="bouton-flottant" aria-label={libelle} title={libelle} onClick={onClick}>+</button>;
}

/** Feuille qui monte du bas (menus et formulaires de Président). Échap ou le fond la ferment. */
export function FeuilleBas({ titre, sousTitre, onFermer, children }: { titre: string; sousTitre?: string; onFermer: () => void; children: ReactNode }) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); document.body.style.overflow = avant; };
  }, [onFermer]);
  return (
    <div className="feuille-fond" onClick={onFermer}>
      <div className="feuille-bas" role="dialog" aria-modal="true" aria-label={titre} onClick={(e) => e.stopPropagation()}>
        <div className="feuille-tete">
          <div className="feuille-titres">
            {sousTitre && <span className="feuille-sous-titre">{sousTitre}</span>}
            <strong className="feuille-titre">{titre}</strong>
          </div>
          <button type="button" className="feuille-fermer" aria-label="Fermer" onClick={onFermer}>✕</button>
        </div>
        <div className="feuille-corps">{children}</div>
      </div>
    </div>
  );
}

/** Titre de section de Président : petites majuscules grises. */
export function TitreSection({ children }: { children: ReactNode }) {
  return <h2 className="titre-president">{children}</h2>;
}
