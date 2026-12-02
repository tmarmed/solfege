// Fenêtre plein écran : tout ce qui s'affiche (partition, pages du PDF) et tout ce qui s'écoute
// (MIDI, audio d'origine) s'ouvre ici, avec « Télécharger » et « Fermer ».

import { useEffect, useRef, useState } from 'react';
import { MidiPlayer, unlockAudio } from '../browser/playback';
import { renderPages, renderScore } from '../browser/render';

export type ModeVisionneuse = 'pdf' | 'musicxml' | 'midi' | 'audio';

export interface Contenu {
  /** Partition à afficher (MusicXML). */
  xml?: string;
  /** Fichier MIDI à jouer. */
  midi?: Uint8Array;
  /** Audio d'origine. */
  audio?: Blob;
}

export interface OuvertureVisionneuse {
  titre: string;
  sousTitre: string;
  mode: ModeVisionneuse;
  charger: () => Promise<Contenu>;
  telecharger: () => Promise<void>;
}

const LIBELLE: Record<ModeVisionneuse, string> = {
  pdf: 'Partition (PDF)',
  musicxml: 'Partition (MusicXML)',
  midi: 'MIDI',
  audio: 'Audio d’origine',
};

function temps(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

const IconeFermer = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></svg>
);
const IconeTelecharger = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><polyline points="7 10 12 15 17 10" /><path d="M4 19h16" /></svg>
);
const IconeLecture = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4" /></svg>
);
const IconePause = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
);

export function Visionneuse({ ouverture, onFermer }: { ouverture: OuvertureVisionneuse; onFermer: () => void }) {
  const [contenu, setContenu] = useState<Contenu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [, setTic] = useState(0);
  const [telechargement, setTelechargement] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  const [lecteur, setLecteur] = useState<MidiPlayer | null>(null);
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

  // Lecteur MIDI : démarre tout seul, s'arrête à la fermeture
  useEffect(() => {
    if (!contenu?.midi) return;
    const p = new MidiPlayer(contenu.midi, () => setTic((t) => t + 1));
    p.play(0);
    const timer = window.setInterval(() => setTic((t) => t + 1), 250);
    // le lecteur est créé ici parce qu'il dépend du contenu chargé (asynchrone)
    queueMicrotask(() => setLecteur(p));
    return () => { window.clearInterval(timer); p.stop(); setLecteur(null); };
  }, [contenu]);

  // Audio d'origine
  useEffect(() => {
    if (!contenu?.audio) return;
    const url = URL.createObjectURL(contenu.audio);
    setUrlAudio(url);
    return () => URL.revokeObjectURL(url);
  }, [contenu]);

  const p = lecteur;
  const position = p ? p.position() : 0;
  const duree = p ? p.duration : 0;

  return (
    <div className="visio" role="dialog" aria-modal="true" aria-label={`${ouverture.titre} — ${ouverture.sousTitre} — ${LIBELLE[ouverture.mode]}`}>
      <div className="visio-entete">
        <div className="visio-titres">
          <span className="visio-titre">{ouverture.titre}</span>
          <span className="visio-sous-titre">{ouverture.sousTitre} · {LIBELLE[ouverture.mode]}</span>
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
            <IconeTelecharger />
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
        {urlAudio && (
          <div className="visio-audio">
            <span className="visio-audio-icone" aria-hidden="true">♪</span>
            <audio controls autoPlay playsInline src={urlAudio} />
          </div>
        )}
      </div>

      {p && (
        <div className="visio-lecteur">
          <button
            type="button"
            className="visio-lecture"
            aria-label={p.playing ? 'Pause' : 'Lecture'}
            onClick={() => { if (p.playing) p.pause(); else { unlockAudio(); p.play(); } }}
          >
            {p.playing ? <IconePause /> : <IconeLecture />}
          </button>
          <span className="visio-petit">{temps(position)}</span>
          <input
            type="range"
            className="visio-avancement"
            aria-label="Position dans le morceau"
            min={0}
            max={Math.max(0.1, duree)}
            step={0.1}
            value={Math.min(position, duree)}
            onChange={(e) => { unlockAudio(); p.seek(Number(e.target.value)); }}
          />
          <span className="visio-petit">{temps(duree)}</span>
        </div>
      )}
    </div>
  );
}
