// Fenêtre plein écran : tout ce qui s'affiche (partition, pages du PDF) et tout ce qui s'écoute
// (MIDI, audio d'origine) s'ouvre ici, avec « Télécharger » et « Fermer ».

import { useEffect, useRef, useState } from 'react';
import { midiToWav } from '../navigateur/playback';
import { IconeFermer, IconeTelecharger } from './Icones';
import { renderPages, renderScore } from '../navigateur/render';

/** « pdf » : partition mise en pages ; « document » : un fichier PDF tel quel ; « texte » : un texte à lire et copier. */
export type ModeVisionneuse = 'pdf' | 'musicxml' | 'midi' | 'audio' | 'image' | 'document' | 'texte';

export interface Contenu {
  /** Partition à afficher (MusicXML). */
  xml?: string;
  /** Fichier MIDI à jouer. */
  midi?: Uint8Array;
  /** Audio d'origine. */
  audio?: Blob;
  /** Photo (Balade). */
  image?: Blob;
  /** Fichier PDF à afficher tel quel. */
  document?: Blob;
  /** Texte à lire. */
  texte?: string;
}

export interface OuvertureVisionneuse {
  titre: string;
  sousTitre: string;
  mode: ModeVisionneuse;
  /** Ce qui est ouvert, si le libellé du mode ne convient pas (« Musique sans la voix »…). */
  libelle?: string;
  charger: () => Promise<Contenu>;
  telecharger: () => Promise<void>;
}

const LIBELLE: Record<ModeVisionneuse, string> = {
  pdf: 'Partition (PDF)',
  musicxml: 'Partition (MusicXML)',
  midi: 'MIDI',
  audio: 'Audio d’origine',
  image: 'Photo',
  document: 'Document',
  texte: 'Texte',
};



export function Visionneuse({ ouverture, onFermer }: { ouverture: OuvertureVisionneuse; onFermer: () => void }) {
  const [contenu, setContenu] = useState<Contenu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [telechargement, setTelechargement] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  const [urlAudio, setUrlAudio] = useState<string | null>(null);

  // Chargement du contenu
  useEffect(() => {
    let annule = false;
    ouverture.charger().then(
      (c) => { if (!annule) setContenu(c); },
      (e) => { if (!annule) setErreur(e instanceof Error ? e.message : String(e)); },
    );
    return () => { annule = true; };
  }, [ouverture]);

  // Fermer avec Échap, garder le focus dans la fenêtre, empêcher la page derrière de défiler
  useEffect(() => {
    fermer.current?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); document.body.style.overflow = avant; };
  }, [onFermer]);

  // Partition
  useEffect(() => {
    if (!contenu?.xml || !zone.current) return;
    const z = zone.current;
    z.textContent = 'Mise en page de la partition…';
    const rendu = ouverture.mode === 'pdf' ? renderPages(z, contenu.xml) : renderScore(z, contenu.xml);
    void rendu.catch((e) => { z.textContent = `Affichage impossible : ${e instanceof Error ? e.message : e}`; });
  }, [contenu, ouverture.mode]);

  // MIDI : transformé en fichier audio, lu par le même lecteur que le morceau original
  const [urlMidi, setUrlMidi] = useState<string | null>(null);
  useEffect(() => {
    if (!contenu?.midi) return;
    let annule = false;
    let url: string | null = null;
    void midiToWav(contenu.midi).then(
      (wav) => { if (annule) return; url = URL.createObjectURL(wav); setUrlMidi(url); },
      (e) => { if (!annule) setErreur(`Lecture du MIDI impossible : ${e instanceof Error ? e.message : e}`); },
    );
    return () => { annule = true; if (url) URL.revokeObjectURL(url); };
  }, [contenu]);

  // Photo
  const [urlImage, setUrlImage] = useState<string | null>(null);
  useEffect(() => {
    if (!contenu?.image) return;
    const url = URL.createObjectURL(contenu.image);
    setUrlImage(url);
    return () => URL.revokeObjectURL(url);
  }, [contenu]);

  // Document PDF
  const [urlDocument, setUrlDocument] = useState<string | null>(null);
  useEffect(() => {
    if (!contenu?.document) return;
    const url = URL.createObjectURL(new Blob([contenu.document], { type: 'application/pdf' }));
    setUrlDocument(url);
    return () => URL.revokeObjectURL(url);
  }, [contenu]);

  // Audio d'origine
  useEffect(() => {
    if (!contenu?.audio) return;
    const url = URL.createObjectURL(contenu.audio);
    setUrlAudio(url);
    return () => URL.revokeObjectURL(url);
  }, [contenu]);

  return (
    <div className="visio" role="dialog" aria-modal="true" aria-label={`${ouverture.titre} — ${ouverture.sousTitre} — ${ouverture.libelle ?? LIBELLE[ouverture.mode]}`}>
      <div className="visio-entete">
        <div className="visio-titres">
          <span className="visio-titre">{ouverture.titre}</span>
          <span className="visio-sous-titre">{ouverture.sousTitre} · {ouverture.libelle ?? LIBELLE[ouverture.mode]}</span>
        </div>
        <div className="visio-actions">
          {(ouverture.mode === 'pdf' || ouverture.mode === 'musicxml' || ouverture.mode === 'midi') && contenu?.xml && (
            <span className="visio-zoom">
              <button type="button" className="visio-bouton-carre" aria-label="Zoom arrière" onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}>−</button>
              <span className="visio-petit">{Math.round(zoom * 100)} %</span>
              <button type="button" className="visio-bouton-carre" aria-label="Zoom avant" onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))}>+</button>
            </span>
          )}
          <button
            type="button"
            className="visio-bouton"
            disabled={telechargement}
            onClick={() => { setTelechargement(true); void ouverture.telecharger().finally(() => setTelechargement(false)); }}
          >
            <IconeTelecharger taille={18} />
            <span className="visio-masque-mobile">{telechargement ? 'Préparation…' : 'Télécharger'}</span>
          </button>
          <button type="button" className="visio-bouton-carre visio-fermer" aria-label="Fermer" ref={fermer} onClick={onFermer}>
            <IconeFermer />
          </button>
        </div>
      </div>

      <div className="visio-corps">
        {erreur && <p className="message message-erreur">{erreur}</p>}
        {!contenu && !erreur && <p className="visio-chargement"><span className="roue" aria-hidden="true" /> Chargement…</p>}
        {contenu?.xml && (
          <div className="visio-zoomable" style={{ width: `${zoom * 100}%` }}>
            <div className={ouverture.mode === 'pdf' ? 'visio-pages' : 'visio-feuille'} ref={zone} />
          </div>
        )}
        {contenu?.midi && !contenu.xml && <p className="visio-chargement">Lecture du MIDI</p>}
        {urlImage && <img className="visio-image" src={urlImage} alt={ouverture.titre} />}
        {urlDocument && <iframe className="visio-document" src={urlDocument} title={`${ouverture.titre} — ${ouverture.libelle ?? 'Document'}`} />}
        {contenu?.texte !== undefined && <pre className="visio-texte" tabIndex={0}>{contenu.texte || '(aucun texte)'}</pre>}
        {urlAudio && (
          <div className="visio-audio">
            <span className="visio-audio-icone" aria-hidden="true">♪</span>
            <audio controls autoPlay playsInline src={urlAudio} />
          </div>
        )}
      </div>

      {ouverture.mode === 'midi' && (
        <div className="visio-lecteur">
          {urlMidi ? (
            <audio className="visio-audio-midi" controls autoPlay playsInline src={urlMidi} />
          ) : (
            !erreur && <span className="visio-petit"><span className="roue" aria-hidden="true" /> Préparation du son…</span>
          )}
        </div>
      )}
    </div>
  );
}
