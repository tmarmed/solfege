// Un travail long sur l'appareil (analyse, création, lecture) : barre d'avancement, et erreur
// détaillée que l'on peut copier, avec « Relancer ». Commun à toutes les applications.

import { useState } from 'react';
import { APPLICATION } from '../application';
import { IconeRelancer } from './Icones';

export interface Progression { fraction: number; message: string }

/** Barre d'avancement d'un travail (onglet Nouveau et Historique). */
export function Avancement({ fraction, message: texte, defaut = 'Création en cours' }: Progression & { defaut?: string }) {
  return (
    <>
      <div className="barre" role="progressbar" aria-valuenow={Math.round(fraction * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="barre-plein" style={{ width: `${Math.max(2, fraction * 100)}%` }} />
      </div>
      <p className="etape"><span className="roue" aria-hidden="true" /> {texte || defaut} — {Math.round(fraction * 100)} %</p>
    </>
  );
}

/** Erreur détaillée (étape, appareil), copiable, avec « Relancer » (sans renvoyer le fichier d'origine). */
export function ErreurCopiable({ texte, onRelancer, occupe }: { texte: string; onRelancer?: () => void; occupe?: boolean }) {
  const [copie, setCopie] = useState<'non' | 'ok' | 'manuel'>('non');
  const rapport = `Erreur ${APPLICATION.nom} : ${texte}\nNavigateur : ${navigator.userAgent}\nAdresse : ${window.location.origin}`;
  return (
    <div className="erreur-bloc">
      <p className="message message-erreur">{texte}</p>
      <div className="erreur-actions">
        <button
          type="button"
          className="bouton bouton-secondaire"
          onClick={() => {
            const repli = () => setCopie('manuel');
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(rapport).then(() => setCopie('ok'), repli);
            else repli();
          }}
        >
          {copie === 'ok' ? '✓ Erreur copiée' : 'Copier l’erreur'}
        </button>
        {onRelancer && <button type="button" className="bouton" onClick={onRelancer} disabled={occupe}><IconeRelancer /> Relancer</button>}
      </div>
      {copie === 'manuel' && (
        <>
          <p className="discret petit">La copie automatique n’est pas permise ici : sélectionnez le texte ci-dessous et copiez-le.</p>
          <textarea className="erreur-texte" readOnly value={rapport} onFocus={(e) => e.currentTarget.select()} />
        </>
      )}
    </div>
  );
}
