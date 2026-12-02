// Réglages de mise en partition : les mêmes champs sur l'écran « Enregistrement prêt » et dans la
// fenêtre « Corriger si besoin » de l'écran de modification.

import { useEffect, useState } from 'react';
import type { SeparationMode } from '../core/pipeline';
import type { ReglagesVersion } from '../types';

export type Reglages = Omit<ReglagesVersion, 'mode'>;

interface Champs {
  /** Titre du morceau (nouveau morceau seulement). */
  titre?: { valeur: string; onChange: (t: string) => void };
  /** Instrument : libellés détaillés (deux portées, une portée…) sur une partition déjà écrite. */
  instrument?: 'simple' | 'detaille';
  tablature?: boolean;
  mesure?: boolean;
  premierTemps?: boolean;
}

interface Props {
  reglages: Reglages;
  mode: SeparationMode;
  onReglages: (r: Reglages) => void;
  onMode: (m: SeparationMode) => void;
  champs: Champs;
}

export function ChampsReglages({ reglages, mode, onReglages, onMode, champs }: Props) {
  const changer = (patch: Partial<Reglages>) => onReglages({ ...reglages, ...patch });
  return (
    <div className="reglages">
      {champs.titre && (
        <label>Titre
          <input type="text" value={champs.titre.valeur} onChange={(e) => champs.titre!.onChange(e.target.value)} />
        </label>
      )}
      {champs.instrument && (
        <label>{champs.instrument === 'detaille' ? 'Instrument' : 'Instrument principal'}
          <select value={reglages.instrument} onChange={(e) => changer({ instrument: e.target.value as Reglages['instrument'] })}>
            <option value="auto">Automatique</option>
            <option value="piano">{champs.instrument === 'detaille' ? 'Piano (deux portées)' : 'Piano'}</option>
            <option value="guitare">{champs.instrument === 'detaille' ? 'Guitare (une portée)' : 'Guitare'}</option>
            <option value="voix">{champs.instrument === 'detaille' ? 'Voix (mélodie chantée)' : 'Voix'}</option>
          </select>
        </label>
      )}
      {champs.tablature && (
        <label>Tablature
          <select value={reglages.tablature ? 'oui' : 'non'} onChange={(e) => changer({ tablature: e.target.value === 'oui' })}>
            <option value="oui">Portée + tablature</option>
            <option value="non">Portée seule</option>
          </select>
        </label>
      )}
      <label>Pulsation comptée au début
        <select value={reglages.compte} onChange={(e) => changer({ compte: e.target.value as Reglages['compte'], decalage: 0 })}>
          <option value="non">Non</option>
          <option value="auto">Oui, à retrouver automatiquement</option>
          {['2', '3', '4', '5', '6', '7', '8'].map((n) => <option key={n} value={n}>Oui, {n} temps comptés</option>)}
        </select>
      </label>
      {champs.mesure && (
        <label>Mesure
          <select value={reglages.mesure} onChange={(e) => changer({ mesure: e.target.value as Reglages['mesure'], decalage: 0 })}>
            <option value="auto">Automatique</option>
            <option value="2">2 temps</option>
            <option value="3">3 temps</option>
            <option value="4">4 temps</option>
          </select>
        </label>
      )}
      {champs.premierTemps && (
        <label>Premier temps
          <span className="pas">
            <button type="button" className="bouton bouton-secondaire" aria-label="Décaler le premier temps d’un temps plus tôt" onClick={() => changer({ decalage: reglages.decalage - 1 })}>◀</button>
            <span className="petit">{reglages.decalage === 0 ? 'détecté' : `${reglages.decalage > 0 ? '+' : ''}${reglages.decalage} temps`}</span>
            <button type="button" className="bouton bouton-secondaire" aria-label="Décaler le premier temps d’un temps plus tard" onClick={() => changer({ decalage: reglages.decalage + 1 })}>▶</button>
          </span>
        </label>
      )}
      <label>Type de morceau
        <select value={mode} onChange={(e) => onMode(e.target.value as SeparationMode)}>
          <option value="auto">Automatique</option>
          <option value="solo">Un seul instrument (rapide)</option>
          <option value="groupe">Plusieurs instruments (séparation)</option>
        </select>
      </label>
    </div>
  );
}

interface PropsFenetre {
  /** Réglages de la version affichée (point de départ). */
  reglages: Reglages;
  mode: SeparationMode;
  champs: Champs;
  texte: string;
  /** Raison pour laquelle on ne peut pas appliquer (10 versions…), ou rien. */
  bloque?: string | null;
  onAppliquer: (r: Reglages, m: SeparationMode) => void;
  onAnnuler: () => void;
}

/** Fenêtre « Corriger si besoin » : les changements ne comptent qu'après « Appliquer ». */
export function FenetreReglages({ reglages, mode, champs, texte, bloque, onAppliquer, onAnnuler }: PropsFenetre) {
  const [r, setR] = useState(reglages);
  const [m, setM] = useState(mode);
  const change = JSON.stringify({ ...r, m }) !== JSON.stringify({ ...reglages, m: mode });
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onAnnuler(); } };
    window.addEventListener('keydown', touche, true);
    return () => window.removeEventListener('keydown', touche, true);
  }, [onAnnuler]);
  return (
    <div className="confirmation-fond">
      <div className="confirmation-boite fenetre-reglages" role="dialog" aria-modal="true" aria-label="Corriger si besoin">
        <h2>Corriger si besoin</h2>
        <p>{texte}</p>
        <ChampsReglages reglages={r} mode={m} onReglages={setR} onMode={setM} champs={champs} />
        {bloque && <p className="message message-info">{bloque}</p>}
        <div className="confirmation-boutons">
          <button type="button" className="bouton bouton-secondaire" onClick={onAnnuler}>Annuler</button>
          <button type="button" className="bouton" onClick={() => onAppliquer(r, m)} disabled={!change || !!bloque}>Appliquer</button>
        </div>
      </div>
    </div>
  );
}
