// Partitions enregistrées d'un morceau (une ligne par instrument : PDF · MusicXML · MIDI) et bouton
// « Morceau original ». Communs à l'Historique et à l'écran de modification.

import { useCallback, useState } from 'react';
import { saveFile } from '../browser/save';
import type { FileKind, SongFile, SongStorage } from '../types';
import { grouperParInstrument } from '../versions';
import { BoutonDouble } from './BoutonDouble';
import { Visionneuse } from './Visionneuse';
import type { OuvertureVisionneuse } from './Visionneuse';

const LIBELLE_TYPE: Record<FileKind, string> = { audio: 'Audio', pdf: 'PDF', musicxml: 'MusicXML', midi: 'MIDI', analyse: 'Analyse' };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Visionneuse + téléchargement d'un fichier enregistré, partagés par les deux composants ci-dessous. */
function useFichiers(storage: SongStorage, songId: string, onErreur: (m: string | null) => void) {
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const fermer = useCallback(() => setVisio(null), []);
  const lire = (f: SongFile) => storage.getFile(songId, f);
  const telecharger = async (f: SongFile) => {
    onErreur(null);
    setOccupe(f.name);
    try {
      const m = await saveFile(await lire(f), f.name);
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
            <span className="fichiers-boutons">
              {g.fichiers.map((f) => (
                <BoutonDouble
                  key={f.name}
                  libelle={LIBELLE_TYPE[f.kind]}
                  action={f.kind === 'midi' ? 'ecouter' : 'voir'}
                  pour={g.nom}
                  onOuvrir={() => ouvrir(g.nom, g.fichiers, f)}
                  onTelecharger={() => void telecharger(f)}
                  occupe={occupe === f.name}
                />
              ))}
            </span>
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
