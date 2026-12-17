// École — onglet « Nouveau » : la zone commune du socle (Importer | Prendre une photo, puis un lien, puis
// « Saisie libre »). Des fichiers (PDF, photos) passent par un écran « prêt » (ajouter des pages, nom,
// spécialité) ; un lien ou une saisie libre partent tout de suite. L'IA choisie dans « Mon compte »
// découpe le cours ; la fiche s'affiche ensuite ici (Résultat / Modifier) et rejoint le Suivi.

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { PropsEcranNouveau } from '../socle/application';
import { isDemoMode } from '../socle/auth';
import { cleIA, iaDeApplication } from '../socle/ia/reglages';
import type { SongRecord } from '../socle/types';
import { ChoixSource, PrisePhoto } from '../socle/ui/ChoixSource';
import { IconeFichier, IconePhoto } from '../socle/ui/Icones';
import { Avancement, ErreurCopiable } from '../socle/ui/Travail';
import type { Progression } from '../socle/ui/Travail';
import { creerCours } from './cours';
import { FicheCours } from './FicheCours';
import type { Source } from './ia';

type Phase = 'choix' | 'pret' | 'travail' | 'fiche';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ACCEPTES = 'application/pdf,.pdf,image/*';
const accepte = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name) || f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
const taille = (o: number) => (o > 1e6 ? `${(o / 1e6).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(o / 1e3))} ko`);

/** La ligne « IA utilisée : … », commune aux écrans de l'onglet. */
export function LigneIA() {
  if (isDemoMode()) return <p className="discret petit">Mode démo : réponses de l’IA préparées à l’avance, rien n’est envoyé.</p>;
  const ia = iaDeApplication('ecole');
  if (!cleIA(ia.id)) {
    return <p className="message message-info">Aucune IA n’a encore de clé : ajoutez-en une dans « Mon compte » (⚙︎ en haut à droite). DeepSeek et Gemini sont gratuits ou presque.</p>;
  }
  return <p className="discret petit">IA utilisée : <strong>{ia.nom}</strong> — à changer dans « Mon compte » (⚙︎ en haut).</p>;
}

export function NouveauEcole({ storage, onSongChanged, onVoirHistorique, ouvertAilleurs }: PropsEcranNouveau) {
  const [phase, setPhase] = useState<Phase>('choix');
  const [progression, setProgression] = useState<Progression>({ fraction: 0, message: '' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [fichiers, setFichiers] = useState<File[]>([]);
  const [titre, setTitre] = useState('');
  const [specialite, setSpecialite] = useState('');
  const [specialites, setSpecialites] = useState<string[]>([]);
  const [element, setElement] = useState<SongRecord | null>(null);
  /** La dernière source envoyée, gardée pour « Relancer » sans tout refaire. */
  const [derniere, setDerniere] = useState<Source | null>(null);

  // Les spécialités déjà dans le Suivi, proposées à l'écran « prêt ».
  useEffect(() => {
    if (phase !== 'pret') return;
    void storage.listSongs().then((l) => setSpecialites([...new Set(l.map((c) => c.tonalite ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'))), () => {});
  }, [phase, storage]);

  const recommencer = useCallback(() => {
    setDerniere(null);
    setPhase('choix'); setFichiers([]); setElement(null); setErreur(null); setTitre(''); setSpecialite('');
  }, []);

  // Cours ouvert dans une fenêtre du Suivi : l'onglet Nouveau le lâche.
  useEffect(() => {
    if (ouvertAilleurs && element?.id === ouvertAilleurs && phase === 'fiche') recommencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvertAilleurs]);

  const recevoir = (liste: File[]) => {
    const bons = liste.filter(accepte);
    setErreur(bons.length < liste.length ? `Seuls les PDF et les photos sont acceptés : ${liste.filter((f) => !accepte(f)).map((f) => f.name).join(', ')} ${liste.length - bons.length > 1 ? 'ont été laissés' : 'a été laissé'} de côté.` : null);
    if (!bons.length) return;
    setFichiers((avant) => [...avant, ...bons]);
    setPhase('pret');
  };

  const lancer = async (source: Source) => {
    setDerniere(source);
    setErreur(null);
    setPhase('travail');
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      const r = await creerCours(storage, source, { titre, specialite }, setProgression, () => onSongChanged());
      setElement(r.element);
      setPhase('fiche');
    } catch (e) {
      setErreur(message(e));
      setPhase(source.genre === 'fichiers' ? 'pret' : 'choix');
    } finally {
      onSongChanged();
    }
  };

  let contenu: ReactNode;
  if (phase === 'travail') {
    contenu = (
      <section className="carte nouveau">
        <h2 className="titre-section">Découpage du cours</h2>
        <Avancement {...progression} defaut="L’IA travaille" />
        <p className="discret petit">L’IA lit le cours et le découpe en parties : cela peut prendre une à deux minutes. Gardez cette page ouverte.</p>
      </section>
    );
  } else if (phase === 'fiche' && element) {
    contenu = (
      <section className="nouveau">
        <div className="resultat-entete">
          <p className="message message-succes" role="status">Le cours est découpé. Il est aussi dans le Suivi.</p>
          <button type="button" className="bouton bouton-secondaire" onClick={recommencer}>Nouveau cours</button>
        </div>
        <section className="carte">
          <FicheCours
            key={element.id}
            storage={storage}
            element={element}
            onChange={(e) => { setElement(e); onSongChanged(); }}
            onSupprime={() => { recommencer(); onSongChanged(); }}
          />
        </section>
      </section>
    );
  } else if (phase === 'pret') {
    contenu = (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Document prêt</h2>
        </div>
        <ul className="liste-president">
          {fichiers.map((f, i) => (
            <li key={`${f.name}-${i}`} className="ligne-president">
              {/\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? <IconeFichier /> : <IconePhoto />}
              <span className="ligne-president-textes"><strong>{f.name}</strong><span>{taille(f.size)}</span></span>
              <button type="button" className="lien" aria-label={`Retirer ${f.name}`} onClick={() => { const reste = fichiers.filter((_, j) => j !== i); setFichiers(reste); if (!reste.length) setPhase('choix'); }}>Retirer</button>
            </li>
          ))}
        </ul>
        <div className="nom-ligne">
          <label className="bouton bouton-secondaire">
            <input type="file" accept={ACCEPTES} multiple hidden onChange={(e) => { recevoir(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            <IconeFichier /> Ajouter un fichier
          </label>
          <label className="bouton bouton-secondaire">
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { recevoir(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            <IconePhoto /> Prendre une page en photo
          </label>
        </div>
        <label className="etiquette-president">Nom du cours (facultatif)
          <input className="champ-president" placeholder="Proposé par l’IA si vide" value={titre} onChange={(e) => setTitre(e.target.value)} />
        </label>
        <label className="etiquette-president">Spécialité (facultatif)
          <input className="champ-president" list="specialites-ecole" placeholder="Proposée par l’IA si vide" value={specialite} onChange={(e) => setSpecialite(e.target.value)} />
          <datalist id="specialites-ecole">{specialites.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <LigneIA />
        {erreur && <ErreurCopiable texte={erreur} onRelancer={() => void lancer({ genre: 'fichiers', fichiers })} />}
        <button type="button" className="bouton bouton-explorer" onClick={() => void lancer({ genre: 'fichiers', fichiers })}>Découper avec l’IA</button>
        <button type="button" className="lien" onClick={recommencer}>Choisir d’autres fichiers</button>
      </section>
    );
  } else {
    const relancer = derniere && derniere.genre !== 'fichiers' ? derniere : null;
    contenu = (
      <ChoixSource
        titre="Nouveau cours"
        onVoirHistorique={onVoirHistorique}
        depot={{ accept: ACCEPTES, icone: <IconeFichier />, titre: 'Importer', aide: 'PDF ou photos — ou glissez-les ici', plusieurs: true }}
        onFichiers={recevoir}
        second={<PrisePhoto libelle="Prendre une photo" aide="Bien à plat, avec de la lumière" onPhoto={(p) => recevoir([p])} />}
        lien={{ libelle: 'Un lien vers une page de cours', bouton: 'Lire', onLire: (lien) => void lancer({ genre: 'lien', lien }) }}
        saisieLibre={{
          libelle: 'Saisie libre',
          exemple: 'Un sujet (« les suites géométriques, terminale »), une matière, ou le texte d’un cours collé ici…',
          aide: 'Un sujet : l’IA rédige le cours puis le découpe. Un texte : elle le découpe tel quel.',
          onEnvoyer: (texte) => void lancer({ genre: 'saisie', texte }),
        }}
      >
        {erreur && <ErreurCopiable texte={erreur} onRelancer={relancer ? () => void lancer(relancer) : undefined} />}
        <LigneIA />
        <p className="discret petit">
          L’IA découpe le cours en parties et sous-parties, jusqu’à ce qu’il faut retenir : formules, définitions, théorèmes, dates…
          Chaque élément garde son texte d’origine.
        </p>
      </ChoixSource>
    );
  }
  return contenu;
}
