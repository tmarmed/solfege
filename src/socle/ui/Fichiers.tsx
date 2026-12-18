// Partitions enregistrées d'un morceau (une ligne par instrument : PDF · MusicXML · MIDI) et bouton
// « Morceau original ». Communs à l'Historique et à l'écran de modification.

import { useCallback, useState } from 'react';
import { saveFile } from '../navigateur/save';
import type { FileKind, SongFile, SongStorage } from '../types';
import { grouperParInstrument } from '../versions';
import { BoutonDouble } from './BoutonDouble';
import { IconeDossier } from './Icones';
import { Resultats } from './Resultats';
import { Visionneuse } from './Visionneuse';
import type { OuvertureVisionneuse } from './Visionneuse';

const LIBELLE_TYPE: Record<FileKind, string> = { audio: 'Audio', pdf: 'PDF', musicxml: 'MusicXML', midi: 'MIDI', analyse: 'Analyse', image: 'Photo', scene: 'Lieu en 3D', texte: 'Texte' };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Visionneuse + téléchargement d'un fichier enregistré : communs à toutes les applications. */
export function useFichiers(storage: SongStorage, songId: string, onErreur: (m: string | null) => void) {
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const fermer = useCallback(() => setVisio(null), []);
  const lire = (f: SongFile) => storage.getFile(songId, f);
  /** `nom` : nom du fichier enregistré sur l'appareil, s'il diffère du nom de stockage. */
  const telecharger = async (f: SongFile, nom = f.name) => {
    onErreur(null);
    setOccupe(f.name);
    try {
      const m = await saveFile(await lire(f), nom);
      if (m) onErreur(m);
    } catch (e) {
      onErreur(message(e));
    } finally {
      setOccupe(null);
    }
  };
  const fenetre = visio ? <Visionneuse ouverture={visio} onFermer={fermer} /> : null;
  return { setVisio, occupe, lire, telecharger, fenetre };
}

interface PropsListe {
  storage: SongStorage;
  songId: string;
  titre: string;
  fichiers: SongFile[];
  instruments: string[];
  onErreur: (m: string | null) => void;
}

export function ListeFichiers({ storage, songId, titre, fichiers, instruments, onErreur }: PropsListe) {
  const { setVisio, occupe, lire, telecharger, fenetre } = useFichiers(storage, songId, onErreur);
  const groupes = grouperParInstrument(fichiers, instruments);
  if (!groupes.length) return null;
  const ouvrir = (nom: string, liste: SongFile[], f: SongFile) => {
    const xml = liste.find((x) => x.kind === 'musicxml');
    setVisio({
      titre,
      sousTitre: nom,
      mode: f.kind === 'pdf' ? 'pdf' : f.kind === 'midi' ? 'midi' : 'musicxml',
      charger: async () => ({
        xml: xml ? await (await lire(xml)).text() : undefined,
        midi: f.kind === 'midi' ? new Uint8Array(await (await lire(f)).arrayBuffer()) : undefined,
      }),
      telecharger: () => telecharger(f),
    });
  };
  return (
    <>
      <ul className="fichiers">
        {groupes.map((g) => (
          <li key={g.nom} className="fichiers-ligne">
            <span className="fichiers-nom">{g.nom}</span>
            <Resultats
              pour={g.nom}
              sorties={g.fichiers.map((f) => ({
                cle: f.name,
                libelle: LIBELLE_TYPE[f.kind],
                action: f.kind === 'midi' ? 'ecouter' : 'voir',
                onOuvrir: () => ouvrir(g.nom, g.fichiers, f),
                onTelecharger: () => void telecharger(f),
                occupe: occupe === f.name,
              }))}
            />
          </li>
        ))}
      </ul>
      {fenetre}
    </>
  );
}

interface PropsAudio {
  storage: SongStorage;
  songId: string;
  titre: string;
  audio: SongFile;
  onErreur: (m: string | null) => void;
}

export function BoutonMorceauOriginal({ storage, songId, titre, audio, onErreur }: PropsAudio) {
  const { setVisio, occupe, lire, telecharger, fenetre } = useFichiers(storage, songId, onErreur);
  return (
    <>
      <BoutonDouble
        libelle="Morceau original"
        action="ecouter"
        pour={titre}
        onOuvrir={() => setVisio({ titre, sousTitre: 'Morceau d’origine', mode: 'audio', charger: async () => ({ audio: await lire(audio) }), telecharger: () => telecharger(audio) })}
        onTelecharger={() => void telecharger(audio)}
        occupe={occupe === audio.name}
      />
      {fenetre}
    </>
  );
}

/** Informations d'un morceau, écrites en texte (pas de pastilles) : « 0 min 42 s, 100 bpm, mesure 4/4, Sol majeur ». */
export function InfosMorceau({ elements, instruments }: { elements: (string | undefined | false)[]; instruments: string[] }) {
  const ligne = elements.filter(Boolean).join(', ');
  if (!ligne && !instruments.length) return null;
  return (
    <p className="infos-texte">
      {ligne}
      {ligne && instruments.length > 0 && <br />}
      {instruments.length > 0 && <>Instruments : {instruments.join(', ')}</>}
    </p>
  );
}

/** Éléments affichés pour un morceau ou une version, dans le même ordre partout. */
export function elementsInfos(v: { dureeSecondes?: number; tempo?: number; mesure?: string; tonalite?: string }): string[] {
  return [
    v.dureeSecondes !== undefined ? formatDuree(v.dureeSecondes) : '',
    v.tempo !== undefined ? `${Math.round(v.tempo)} bpm` : '',
    v.mesure ? `mesure ${v.mesure}` : '',
    v.tonalite ?? '',
  ].filter(Boolean);
}

/** « 0 min 42 s » */
export function formatDuree(secondes: number): string {
  const total = Math.round(secondes);
  return `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, '0')} s`;
}

/** Bouton « Dossier » (lien vers le dossier en ligne) : masqué pour le moment. Mettre à `true` pour le réafficher. */
export const AFFICHER_DOSSIER_DRIVE = false;

/** Écoute du morceau original à gauche, lien vers le dossier en ligne à droite, sur la même ligne. */
export function LigneEcoute({ storage, songId, titre, audio, dossierUrl, onErreur }: { storage: SongStorage; songId: string; titre: string; audio?: SongFile; dossierUrl?: string; onErreur: (m: string | null) => void }) {
  if (!audio && !dossierUrl) return null;
  return (
    <div className="ligne-ecoute">
      {audio ? <BoutonMorceauOriginal storage={storage} songId={songId} titre={titre} audio={audio} onErreur={onErreur} /> : <span />}
      {dossierUrl && AFFICHER_DOSSIER_DRIVE && (
        <a className="bouton bouton-secondaire bouton-drive" href={dossierUrl} target="_blank" rel="noopener noreferrer">
          <IconeDossier /> Dossier en ligne
        </a>
      )}
    </div>
  );
}

/** Libellé complet sur grand écran, court sur téléphone (pour garder les boutons sur une ligne). */
export function Libelle({ long, court }: { long: string; court: string }) {
  return (
    <>
      <span className="libelle-long">{long}</span>
      <span className="libelle-court">{court}</span>
    </>
  );
}
