// Premier écran de l'onglet « Nouveau », commun à toutes les applications : une grande zone coupée en
// deux — « Importer » d'un côté, le gros bouton rond de l'application de l'autre (« Enregistrer » au micro
// dans Solfège, « Prendre une photo » dans École…) —, puis, si l'application s'en sert, « ou » un lien,
// et « ou » une saisie libre (sujet, matière, texte collé…). Chaque application montre ce qui lui sert.
// Aussi, pour l'écran « prêt » : la ligne « Nom : … [Renommer] », et « L'IA a reconnu : … [Changer] ».

import { useState } from 'react';
import type { ReactNode } from 'react';
import { IconeCrayon, IconePhoto } from './Icones';

interface PropsChoix {
  titre: string;
  onVoirHistorique?: () => void;
  /** La zone « Importer » : types de fichiers acceptés, dessin, titre et ligne d'aide. */
  depot: { accept?: string; icone: ReactNode; titre: ReactNode; aide: string; plusieurs?: boolean };
  /** Fichiers choisis ou glissés dans la zone. */
  onFichiers?: (fichiers: File[]) => void;
  /** À la place des fichiers : la zone est un bouton (ex. « Importer une offre » ouvre le champ du lien). */
  onClic?: () => void;
  /** Zone « Importer » ouverte (bouton enfoncé). */
  ouvert?: boolean;
  /** Ce qui suit le « ou » : le gros bouton rond de l'application. */
  second: ReactNode;
  /** Facultatif : « ou un lien » vers une page. */
  lien?: { libelle?: string; bouton?: string; onLire: (url: string) => void };
  /** Facultatif : « ou saisie libre » (sujet, matière, texte collé…). */
  saisieLibre?: { libelle?: string; aide?: string; exemple?: string; bouton?: string; onEnvoyer: (texte: string) => void };
  /** Désactive le lien et la saisie libre (travail en cours). */
  occupe?: boolean;
  erreur?: string | null;
  /** Texte d'explication sous les sources. */
  children?: ReactNode;
}

export function ChoixSource({ titre, onVoirHistorique, depot, onFichiers, onClic, ouvert, second, lien, saisieLibre, occupe, erreur, children }: PropsChoix) {
  const [survol, setSurvol] = useState(false);
  const [url, setUrl] = useState('');
  const [texte, setTexte] = useState('');
  const urlValide = /^https?:\/\/\S+\.\S+/.test(url.trim());
  const recevoir = (liste: FileList | null | undefined) => {
    const fichiers = Array.from(liste ?? []);
    if (fichiers.length) onFichiers?.(depot.plusieurs ? fichiers : fichiers.slice(0, 1));
  };
  return (
    <section className="carte nouveau">
      <div className="resultat-entete">
        <h2 className="titre-section">{titre}</h2>
        {onVoirHistorique && <button type="button" className="lien" onClick={onVoirHistorique}>Voir le suivi</button>}
      </div>
      <div className="sources sources-zone">
        {onClic ? (
          <button type="button" className={ouvert ? 'depot depot-survol' : 'depot'} aria-expanded={ouvert} onClick={onClic}>
            <span className="depot-icone" aria-hidden="true">{depot.icone}</span>
            <strong>{depot.titre}</strong>
            <span className="discret petit">{depot.aide}</span>
          </button>
        ) : (
        <label
          className={survol ? 'depot depot-survol' : 'depot'}
          onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => { e.preventDefault(); setSurvol(false); recevoir(e.dataTransfer.files); }}
        >
          <input type="file" accept={depot.accept} multiple={depot.plusieurs} hidden onChange={(e) => { recevoir(e.target.files); e.target.value = ''; }} />
          <span className="depot-icone" aria-hidden="true">{depot.icone}</span>
          <strong>{depot.titre}</strong>
          <span className="discret petit">{depot.aide}</span>
        </label>
        )}
        <span className="sources-separation" aria-hidden="true" />
        <div className="source-micro">{second}</div>
      </div>
      {lien && (
        <div className="source-ligne">
          <span className="sources-ou-ligne">ou</span>
          <label className="etiquette-president" htmlFor="source-lien">{lien.libelle ?? 'Un lien vers une page'}</label>
          <form className="source-lien" onSubmit={(e) => { e.preventDefault(); if (urlValide && !occupe) { lien.onLire(url.trim()); setUrl(''); } }}>
            <input id="source-lien" className="champ-president" type="url" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
            <button type="submit" className="bouton" disabled={!urlValide || occupe}>{lien.bouton ?? 'Lire'}</button>
          </form>
        </div>
      )}
      {saisieLibre && (
        <div className="source-ligne">
          <span className="sources-ou-ligne">ou</span>
          <label className="etiquette-president" htmlFor="source-saisie">{saisieLibre.libelle ?? 'Saisie libre'}</label>
          <textarea id="source-saisie" className="champ-president" rows={3} placeholder={saisieLibre.exemple} value={texte} onChange={(e) => setTexte(e.target.value)} />
          {saisieLibre.aide && <span className="discret petit">{saisieLibre.aide}</span>}
          <button type="button" className="bouton" disabled={!texte.trim() || occupe} onClick={() => { saisieLibre.onEnvoyer(texte.trim()); setTexte(''); }}>{saisieLibre.bouton ?? 'Envoyer à l’IA'}</button>
        </div>
      )}
      {erreur && <p className="message message-erreur">{erreur}</p>}
      {children}
    </section>
  );
}

/** Gros bouton rond « Prendre une photo » : ouvre l'appareil photo du téléphone. */
export function PrisePhoto({ libelle, aide, onPhoto }: { libelle: string; aide?: string; onPhoto: (photo: File) => void }) {
  return (
    <>
      <label className="micro-rond" aria-label={libelle}>
        <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ''; }} />
        <IconePhoto taille={38} />
      </label>
      <strong>{libelle}</strong>
      {aide && <span className="discret petit">{aide}</span>}
    </>
  );
}

/** Ligne « Nom : … [Renommer] » de l'écran « prêt ». */
export function LigneNom({ nom, onRenommer }: { nom: string; onRenommer: () => void }) {
  return (
    <div className="nom-ligne">
      <span className="discret">Nom :</span>
      <strong>{nom}</strong>
      <button type="button" className="bouton bouton-secondaire" onClick={onRenommer}><IconeCrayon /> Renommer</button>
    </div>
  );
}

/** « L'IA a reconnu : … [Changer] » de l'écran « prêt » : ce que l'application a compris du document, et le moyen de le corriger. */
export function LigneReconnu({ texte, libelleChanger, onChanger }: { texte: ReactNode; libelleChanger: string; onChanger: () => void }) {
  return (
    <div className="reconnu">
      <span className="reconnu-titre">L’IA a reconnu :</span>
      <div className="reconnu-ligne">
        <strong>{texte}</strong>
        <button type="button" className="bouton bouton-secondaire" aria-label={libelleChanger} onClick={onChanger}>Changer</button>
      </div>
    </div>
  );
}
