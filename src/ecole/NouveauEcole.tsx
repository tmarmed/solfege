// À l'école — onglet « Nouveau » : la zone commune du socle (Importer | Prendre une photo, puis un lien,
// puis « Saisie libre »). L'IA regarde d'abord le document : un cours ou des exercices, et sa matière
// (« Changer » corrige). Puis elle découpe le cours, ou découpe les exercices et relie chaque question
// aux points des cours de la matière. La fiche s'affiche ensuite ici (Résultat / Modifier).

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { PropsEcranNouveau } from '../socle/application';
import { isDemoMode } from '../socle/auth';
import { cleIA, iaDeApplication } from '../socle/ia/reglages';
import type { SongRecord } from '../socle/types';
import { ChoixSource, LigneReconnu, PrisePhoto } from '../socle/ui/ChoixSource';
import { IconeFichier, IconePhoto } from '../socle/ui/Icones';
import { Avancement, ErreurCopiable } from '../socle/ui/Travail';
import type { Progression } from '../socle/ui/Travail';
import { creerDocument, fichierCours, sorteDe } from './cours';
import { FicheCours } from './FicheCours';
import { preparer, reconnaitre } from './ia';
import type { Source, SourcePrete } from './ia';
import { SORTES } from './modele';
import type { Sorte } from './modele';

type Phase = 'choix' | 'reconnaissance' | 'pret' | 'travail' | 'fiche';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ACCEPTES = 'application/pdf,.pdf,image/*';
const estPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const accepte = (f: File) => estPdf(f) || f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
const taille = (o: number) => (o > 1e6 ? `${(o / 1e6).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(o / 1e3))} ko`);
const sorte = (s: Sorte) => SORTES.find((x) => x.id === s)!;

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
  const [source, setSource] = useState<Source | null>(null);
  /** La source déjà préparée pour l'IA (photos réduites, page lue) : pas refaite au lancement. */
  const [prete, setPrete] = useState<SourcePrete | null>(null);
  const [choix, setChoix] = useState<{ sorte: Sorte; titre: string; specialite: string }>({ sorte: 'cours', titre: '', specialite: '' });
  const [suivi, setSuivi] = useState<SongRecord[]>([]);
  const [element, setElement] = useState<SongRecord | null>(null);

  const matieres = [...new Set(suivi.map((c) => c.tonalite ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const coursDeLaMatiere = suivi.filter((c) => c.statut === 'termine' && fichierCours(c) && sorteDe(c) === 'cours' && (c.tonalite ?? '').toLocaleLowerCase('fr') === choix.specialite.trim().toLocaleLowerCase('fr')).length;

  const recommencer = useCallback(() => {
    setPhase('choix'); setSource(null); setPrete(null); setElement(null); setErreur(null);
    setChoix({ sorte: 'cours', titre: '', specialite: '' });
  }, []);

  // Document ouvert dans une fenêtre du Suivi : l'onglet Nouveau le lâche.
  useEffect(() => {
    if (ouvertAilleurs && element?.id === ouvertAilleurs && phase === 'fiche') recommencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvertAilleurs]);

  /** L'IA regarde le document : cours ou exercices, matière, titre. En cas d'échec, on continue avec « cours » (« Changer » reste possible). */
  const regarder = async (s: Source) => {
    setSource(s);
    setPrete(null);
    setErreur(null);
    setPhase('reconnaissance');
    setProgression({ fraction: 0.05, message: 'Préparation' });
    let liste: SongRecord[] = [];
    try { liste = await storage.listSongs(); } catch { /* la liste ne sert qu'aux propositions */ }
    setSuivi(liste);
    try {
      const p = await preparer(s, setProgression);
      setPrete(p);
      setProgression({ fraction: 0.6, message: 'L’IA regarde le document' });
      const r = await reconnaitre(s, p, [...new Set(liste.map((c) => c.tonalite ?? '').filter(Boolean))]);
      const connue = liste.map((c) => c.tonalite ?? '').find((m) => m.toLocaleLowerCase('fr') === r.specialite.toLocaleLowerCase('fr'));
      setChoix({ sorte: r.sorte, titre: r.titre, specialite: connue ?? r.specialite });
    } catch (e) {
      setErreur(`L’IA n’a pas pu reconnaître le document : ${message(e)} Choisissez ci-dessous ce que c’est, puis lancez.`);
    }
    setPhase('pret');
  };

  const recevoir = (liste: File[]) => {
    const bons = liste.filter(accepte);
    const refus = bons.length < liste.length ? `Seuls les PDF et les photos sont acceptés : ${liste.filter((f) => !accepte(f)).map((f) => f.name).join(', ')} ${liste.length - bons.length > 1 ? 'ont été laissés' : 'a été laissé'} de côté.` : null;
    if (!bons.length) { setErreur(refus); return; }
    if (phase === 'pret' && source?.genre === 'fichiers') {
      // Pages ajoutées : ce qui a été reconnu reste ; la préparation sera refaite au lancement.
      setSource({ genre: 'fichiers', fichiers: [...source.fichiers, ...bons] });
      setPrete(null);
      setErreur(refus);
    } else {
      void regarder({ genre: 'fichiers', fichiers: bons });
    }
  };

  const retirer = (i: number) => {
    if (source?.genre !== 'fichiers') return;
    const reste = source.fichiers.filter((_, j) => j !== i);
    if (!reste.length) { recommencer(); return; }
    setSource({ genre: 'fichiers', fichiers: reste });
    setPrete(null);
  };

  const lancer = async () => {
    if (!source) return;
    setErreur(null);
    setPhase('travail');
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      const p = prete ?? await preparer(source, setProgression);
      setPrete(p);
      const r = await creerDocument(storage, source, p, choix, setProgression, () => onSongChanged());
      setElement(r.element);
      setPhase('fiche');
    } catch (e) {
      // La source et le choix sont gardés : « Relancer » reprend sans tout refaire.
      setErreur(message(e));
      setPhase('pret');
    } finally {
      onSongChanged();
    }
  };

  const s = sorte(choix.sorte);
  let contenu: ReactNode;
  if (phase === 'reconnaissance' || phase === 'travail') {
    contenu = (
      <section className="carte nouveau">
        <h2 className="titre-section">{phase === 'reconnaissance' ? 'L’IA regarde le document' : choix.sorte === 'exercices' ? 'Lecture des exercices' : 'Découpage du cours'}</h2>
        <Avancement {...progression} defaut="L’IA travaille" />
        <p className="discret petit">
          {phase === 'reconnaissance'
            ? 'Elle reconnaît si c’est un cours ou des exercices, et la matière.'
            : choix.sorte === 'exercices'
              ? 'L’IA découpe les exercices en questions et cherche, pour chacune, les points des cours de la matière. Cela peut prendre une à deux minutes : gardez cette page ouverte.'
              : 'L’IA lit le cours et le découpe en parties : cela peut prendre une à deux minutes. Gardez cette page ouverte.'}
        </p>
      </section>
    );
  } else if (phase === 'fiche' && element) {
    contenu = (
      <section className="nouveau">
        <div className="resultat-entete">
          <p className="message message-succes" role="status">{choix.sorte === 'exercices' ? 'Les exercices sont prêts.' : 'Le cours est découpé.'} {choix.sorte === 'exercices' ? 'Ils sont' : 'Il est'} aussi dans le Suivi, dans « {choix.specialite || 'Autre'} ».</p>
          <button type="button" className="bouton bouton-secondaire" onClick={recommencer}>Nouveau document</button>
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
  } else if (phase === 'pret' && source) {
    contenu = (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Document prêt</h2>
        </div>
        {source.genre === 'fichiers' ? (
          <>
            <ul className="liste-president">
              {source.fichiers.map((f, i) => (
                <li key={`${f.name}-${i}`} className="ligne-president">
                  {estPdf(f) ? <IconeFichier /> : <IconePhoto />}
                  <span className="ligne-president-textes"><strong>{f.name}</strong><span>{taille(f.size)}</span></span>
                  <button type="button" className="lien" aria-label={`Retirer ${f.name}`} onClick={() => retirer(i)}>Retirer</button>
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
          </>
        ) : (
          <p className="source-resume"><span className="discret petit">{source.genre === 'lien' ? 'Lien' : 'Saisie libre'}</span>{source.genre === 'lien' ? source.lien : source.texte}</p>
        )}
        <LigneReconnu
          texte={<>{s.icone} {choix.sorte === 'exercices' ? 'Des exercices' : 'Un cours'}</>}
          libelleChanger={choix.sorte === 'exercices' ? 'Changer : c’est un cours' : 'Changer : ce sont des exercices'}
          onChanger={() => setChoix({ ...choix, sorte: choix.sorte === 'exercices' ? 'cours' : 'exercices' })}
        />
        <label className="etiquette-president">Matière
          <input className="champ-president" list="matieres-ecole" placeholder="Ex. : Physique" value={choix.specialite} onChange={(e) => setChoix({ ...choix, specialite: e.target.value })} />
          <datalist id="matieres-ecole">{matieres.map((m) => <option key={m} value={m} />)}</datalist>
        </label>
        <label className="etiquette-president">Nom
          <input className="champ-president" placeholder="Proposé par l’IA si vide" value={choix.titre} onChange={(e) => setChoix({ ...choix, titre: e.target.value })} />
        </label>
        {choix.sorte === 'exercices' && (
          coursDeLaMatiere > 0
            ? <p className="discret petit">Les points de chaque question seront cherchés dans {coursDeLaMatiere === 1 ? 'le cours' : `les ${coursDeLaMatiere} cours`} de {choix.specialite} du Suivi.</p>
            : <p className="message message-info">Aucun cours de {choix.specialite.trim() || 'cette matière'} dans le Suivi : l’IA rédigera les réponses, sans points du cours. Importez d’abord le cours pour les avoir.</p>
        )}
        <LigneIA />
        {erreur && <ErreurCopiable texte={erreur} onRelancer={() => void lancer()} />}
        <button type="button" className="bouton bouton-explorer" disabled={!choix.specialite.trim()} onClick={() => void lancer()}>
          {choix.sorte === 'exercices' ? 'Trouver les points de chaque question' : 'Découper le cours avec l’IA'}
        </button>
        <button type="button" className="lien" onClick={recommencer}>Choisir un autre document</button>
      </section>
    );
  } else {
    contenu = (
      <ChoixSource
        titre="Nouveau document"
        onVoirHistorique={onVoirHistorique}
        depot={{ accept: ACCEPTES, icone: <IconeFichier />, titre: 'Importer', aide: 'PDF ou photos — ou glissez-les ici', plusieurs: true }}
        onFichiers={recevoir}
        second={<PrisePhoto libelle="Prendre une photo" aide="Bien à plat, avec de la lumière" onPhoto={(p) => recevoir([p])} />}
        lien={{ libelle: 'Un lien vers une page', bouton: 'Lire', onLire: (lien) => void regarder({ genre: 'lien', lien }) }}
        saisieLibre={{
          libelle: 'Saisie libre',
          exemple: 'Un sujet (« les suites géométriques, terminale »), une matière, ou le texte d’un cours ou d’exercices collé ici…',
          aide: 'Un sujet : l’IA rédige le cours puis le découpe. Un texte : elle le découpe tel quel.',
          onEnvoyer: (texte) => void regarder({ genre: 'saisie', texte }),
        }}
      >
        {erreur && <ErreurCopiable texte={erreur} />}
        <LigneIA />
        <p className="discret petit">
          Un cours, ou des exercices : l’IA reconnaît ce que c’est. Un cours est découpé en parties jusqu’à ce qu’il faut retenir (formules, définitions, dates…).
          Des exercices sont découpés en questions ; pour chacune, d’abord les points du cours à utiliser, puis la réponse, cachée.
        </p>
      </ChoixSource>
    );
  }
  return contenu;
}
