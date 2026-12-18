// Les deux onglets des services de l'Atelier (Karaoké, Scanner, Texte d'une photo…), un seul code pour
// tous : le service ouvert (APPLICATION.id) dit ses entrées, ses réglages et ses textes (catalogue.tsx).
// « Nouveau » : choisir les fichiers (importer, photo ou micro), les nommer, régler, lancer, voir la fiche.
// « Historique » : la même fiche pour chaque élément, avec Renommer · Refaire · Supprimer.

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { APPLICATION } from '../socle/application';
import type { PropsEcranHistorique, PropsEcranNouveau } from '../socle/application';
import { STATUS_LABEL } from '../socle/types';
import type { SongRecord, SongStorage } from '../socle/types';
import { interrompu } from '../socle/navigateur/travaux';
import { BoutonRefaire, useRenommerSupprimer } from '../socle/ui/Actions';
import { ChoixSource, LigneNom, PrisePhoto } from '../socle/ui/ChoixSource';
import { FenetreNom } from '../socle/ui/FenetreNom';
import { InfosMorceau, Libelle, useFichiers } from '../socle/ui/Fichiers';
import { Logo } from '../socle/ui/Logo';
import { EnteteCarte, ListeHistorique, formatDate, useHistorique } from '../socle/ui/Historique';
import { IconeCorbeille, IconeCrayon, IconeFichier, IconeMicro, IconePhoto } from '../socle/ui/Icones';
import { BoutonMicro, CarteEnregistrement, useMicro } from '../socle/ui/Micro';
import { Resultats } from '../socle/ui/Resultats';
import type { Sortie } from '../socle/ui/Resultats';
import { Avancement, ErreurCopiable } from '../socle/ui/Travail';
import type { ModeVisionneuse } from '../socle/ui/Visionneuse';
import { SERVICES } from './catalogue';
import type { IdService, Service } from './catalogue';
import { MANIFESTE, lireManifeste, reglagesDepart, traiter, typeDe } from './moteur';
import type { Manifeste, Progression } from './moteur';
import type { ValeursReglages } from './types';

const SERVICE: Service = SERVICES[APPLICATION.id as IdService];
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Durée maximale d'un enregistrement au micro (la transcription accepte de longues réunions). */
const DUREE_MICRO = SERVICE.id === 'transcription' ? 1800 : 300;

// ---------------------------------------------------------------- Fiche (commune aux deux onglets)

/** Le fichier « traitement.json » d'un élément : relu quand ses fichiers changent. */
function useManifeste(storage: SongStorage, element: SongRecord, direct?: Manifeste | null): Manifeste | null {
  const [lu, setLu] = useState<Manifeste | null>(direct ?? null);
  const fichier = element.fichiers.find((f) => f.name === MANIFESTE);
  const cle = `${element.id}|${fichier?.fileId ?? ''}|${element.statut}`;
  useEffect(() => {
    if (direct) { setLu(direct); return; }
    let annule = false;
    void lireManifeste(storage, element).then((m) => { if (!annule) setLu(m); });
    return () => { annule = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, cle, direct]);
  return lu;
}

const MODE: Record<string, ModeVisionneuse> = { pdf: 'document', image: 'image', texte: 'texte', audio: 'audio' };

/** Les résultats d'un élément : un bouton par fichier produit (voir ou écouter, et télécharger). */
function ResultatsElement({ storage, element, manifeste, onErreur }: { storage: SongStorage; element: SongRecord; manifeste: Manifeste; onErreur: (m: string | null) => void }) {
  const { setVisio, occupe, lire, telecharger, fenetre } = useFichiers(storage, element.id, onErreur);
  const sorties: Sortie[] = [];
  for (const s of manifeste.sorties) {
    const f = element.fichiers.find((x) => x.name === s.nom);
    if (!f) continue;
    const type = typeDe(f.name);
    const mode = MODE[type] ?? 'document';
    // Téléchargé sous le nom de l'élément : « Vacances - livret-a-imprimer.pdf ».
    const nom = `${element.titre} - ${f.name}`;
    sorties.push({
      cle: f.name,
      libelle: s.libelle,
      action: type === 'audio' ? 'ecouter' : 'voir',
      onOuvrir: () => setVisio({
        titre: element.titre,
        sousTitre: SERVICE.nom,
        libelle: s.libelle,
        mode,
        charger: async () => {
          const b = await lire(f);
          if (type === 'texte') return { texte: await b.text() };
          if (type === 'image') return { image: b };
          if (type === 'audio') return { audio: b };
          return { document: b };
        },
        telecharger: () => telecharger(f, nom),
      }),
      onTelecharger: () => void telecharger(f, nom),
      occupe: occupe === f.name,
    });
  }
  return (
    <>
      <Resultats pour={element.titre} sorties={sorties} />
      {fenetre}
    </>
  );
}

/** Informations écrites en texte : « Pages : 3, Format : A4, Rendu : gris ». */
const infosEnTexte = (m: Manifeste | null) => Object.entries(m?.infos ?? {}).map(([k, v]) => `${k} : ${v}`);

/** Renommer · Refaire · Supprimer. */
function ActionsElement({ storage, element, occupe, onRefaire, onChange, onSupprime }: {
  storage: SongStorage;
  element: SongRecord;
  occupe?: boolean;
  onRefaire: () => void;
  onChange: (e: SongRecord) => void;
  onSupprime: () => void;
}) {
  const actions = useRenommerSupprimer({ storage, element, mots: SERVICE.mots, onChange, onSupprime });
  const bloque = occupe || actions.occupe;
  const avecEntrees = element.fichiers.some((f) => f.name === MANIFESTE);
  return (
    <>
      {actions.erreur && <p className="message message-erreur" role="alert">{actions.erreur}</p>}
      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire" onClick={actions.renommer} disabled={bloque}>
          <IconeCrayon /><Libelle long="Renommer" court="Renommer" />
        </button>
        <BoutonRefaire onRefaire={onRefaire} disabled={bloque || !avecEntrees} />
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={actions.supprimer} disabled={bloque} aria-label={`Supprimer ${SERVICE.mots.le}`}>
          <IconeCorbeille /><Libelle long={`Supprimer ${SERVICE.mots.le}`} court="Supprimer" />
        </button>
      </footer>
      {actions.fenetres}
    </>
  );
}

/** Le contenu d'un élément : infos, résultats, ou erreur avec « Relancer ». */
function CorpsElement({ storage, element, manifeste, erreur, onRelancer, onErreur }: {
  storage: SongStorage;
  element: SongRecord;
  manifeste: Manifeste | null;
  erreur: string | null;
  onRelancer: () => void;
  onErreur: (m: string | null) => void;
}) {
  const coupe = interrompu(element);
  if (element.statut === 'erreur' || coupe) {
    return <ErreurCopiable texte={erreur ?? (coupe ? 'Le travail a été interrompu (page fermée ou rechargée pendant le calcul).' : element.erreur || 'Le travail a échoué.')} onRelancer={onRelancer} />;
  }
  if (element.statut === 'analyse') return element.etape ? <p className="etape">{element.etape}</p> : null;
  return (
    <>
      <InfosMorceau elements={infosEnTexte(manifeste)} instruments={[]} />
      {manifeste && <ResultatsElement storage={storage} element={element} manifeste={manifeste} onErreur={onErreur} />}
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
    </>
  );
}

// ---------------------------------------------------------------- Onglet « Nouveau »

type Phase = 'choix' | 'travail' | 'fiche';

const nomSansExtension = (f: File) => f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
const accepte = (f: File) => (SERVICE.entrees.type === 'image'
  ? f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)
  : f.type.startsWith('audio/') || f.type.startsWith('video/') || /\.(mp3|wav|m4a|ogg|flac|aac|webm|mp4|mov)$/i.test(f.name));

export function NouveauService({ storage, onSongChanged, onVoirHistorique, ouvertAilleurs }: PropsEcranNouveau) {
  const { entrees: E, saisie } = SERVICE;
  const [phase, setPhase] = useState<Phase>('choix');
  const [entrees, setEntrees] = useState<File[]>([]);
  const [titre, setTitre] = useState('');
  const [nomOuvert, setNomOuvert] = useState(false);
  const [nomChoisi, setNomChoisi] = useState(false);
  const [reglages, setReglages] = useState<ValeursReglages>(() => reglagesDepart(SERVICE));
  const [progression, setProgression] = useState<Progression>({ fraction: 0, message: '' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [element, setElement] = useState<SongRecord | null>(null);
  const [manifeste, setManifeste] = useState<Manifeste | null>(null);
  const [indisponible, setIndisponible] = useState<string | null>(null);
  useEffect(() => { void SERVICE.indisponible?.().then(setIndisponible, () => {}); }, []);

  const ajouter = (fichiers: File[], nom?: string) => {
    setErreur(null);
    const bons = fichiers.filter(accepte);
    if (!bons.length) {
      setErreur(E.type === 'image' ? 'Ce fichier n’est pas une photo. Choisissez une photo (JPEG, PNG, HEIC…).' : 'Ce fichier n’est pas un son. Choisissez un fichier audio (MP3, WAV, M4A…).');
      return;
    }
    const place = E.max - entrees.length;
    if (place <= 0) { setErreur(`${E.max} ${E.nom[E.max > 1 ? 1 : 0]} au plus.`); return; }
    if (bons.length > place) setErreur(`${E.max} ${E.nom[1]} au plus : seuls les ${place} premiers fichiers sont ajoutés.`);
    const premiers = !entrees.length;
    setEntrees((l) => [...l, ...bons.slice(0, place)]);
    if (premiers) {
      setTitre(nom ?? nomSansExtension(bons[0]));
      setNomChoisi(false);
      setNomOuvert(true);
    }
  };

  const micro = useMicro({ dureeMax: DUREE_MICRO, onFichier: (f) => ajouter([f], nomSansExtension(f)), onErreur: setErreur });

  const recommencer = useCallback(() => {
    setPhase('choix');
    setEntrees([]);
    setElement(null);
    setManifeste(null);
    setErreur(null);
    setTitre('');
    setReglages(reglagesDepart(SERVICE));
  }, []);

  // Élément ouvert dans l'Historique : l'onglet Nouveau le lâche.
  useEffect(() => {
    if (ouvertAilleurs && element?.id === ouvertAilleurs && phase === 'fiche') recommencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvertAilleurs]);

  const lancer = async (demande: Parameters<typeof traiter>[2]) => {
    setErreur(null);
    setPhase('travail');
    setProgression({ fraction: 0, message: 'Préparation' });
    let cree: SongRecord | null = null;
    try {
      const r = await traiter(storage, SERVICE, demande, setProgression, (e) => { cree = e; setElement(e); onSongChanged(); });
      setElement(r.element);
      setManifeste(r.manifeste);
      setEntrees([]);
      setPhase('fiche');
    } catch (e) {
      setErreur(message(e));
      // L'élément a été créé avant l'erreur : on montre sa fiche, avec « Relancer » (les fichiers sont gardés).
      const id = (cree as SongRecord | null)?.id;
      const relu = id ? (await storage.listSongs().catch(() => [] as SongRecord[])).find((x) => x.id === id) : undefined;
      if (relu) { setElement(relu); setEntrees([]); setPhase('fiche'); } else setPhase('choix');
    } finally {
      onSongChanged();
    }
  };

  const second = E.second === 'photo'
    ? <PrisePhoto libelle="Prendre une photo" aide={E.aideSecond} onPhoto={(f) => ajouter([f])} />
    : <BoutonMicro etat={micro.etat} onDemarrer={() => void micro.demarrer()} aide={E.aideSecond} />;

  let contenu: ReactNode;
  if (micro.etat === 'enregistrement') {
    contenu = (
      <CarteEnregistrement
        badge={entrees.length ? `Enregistrement : ${E.nom[0]} ${entrees.length + 1}` : 'Enregistrement en cours'}
        secondes={micro.secondes}
        niveaux={micro.niveaux}
        note={`Gardez cette page ouverte · ${DUREE_MICRO / 60} min au plus`}
        onArreter={() => void micro.arreter()}
        onAnnuler={micro.annuler}
      />
    );
  } else if (phase === 'travail') {
    contenu = (
      <section className="carte nouveau">
        <h2 className="titre-section">{majuscule(SERVICE.mots.nom)} « {element?.titre ?? titre} »</h2>
        <Avancement {...progression} defaut="Travail en cours" />
        <p className="discret petit">Le travail se fait sur cet appareil : gardez cette page ouverte.</p>
      </section>
    );
  } else if (phase === 'fiche' && element) {
    contenu = (
      <section className="nouveau fiche">
        <div className="carte">
          <div className="resultat-entete">
            <h2 className="titre-section">{element.titre}</h2>
            <button className="bouton bouton-secondaire" onClick={recommencer}>{saisie.titre}</button>
          </div>
          {element.statut === 'termine' && <p className="message message-succes" role="status">C’est prêt. Retrouvez-le aussi dans l’onglet Historique.</p>}
          <CorpsElement storage={storage} element={element} manifeste={manifeste} erreur={erreur} onRelancer={() => void lancer({ element })} onErreur={setErreur} />
          <ActionsElement
            storage={storage}
            element={element}
            onRefaire={() => void lancer({ element })}
            onChange={(e) => { setElement(e); onSongChanged(); }}
            onSupprime={() => { recommencer(); onSongChanged(); }}
          />
        </div>
      </section>
    );
  } else if (entrees.length && !nomOuvert) {
    const manque = E.min - entrees.length;
    const deplacer = (i: number, d: number) => setEntrees((l) => { const c = [...l]; [c[i], c[i + d]] = [c[i + d], c[i]]; return c; });
    contenu = (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">{saisie.titre}</h2>
        </div>
        <LigneNom nom={titre} onRenommer={() => setNomOuvert(true)} />
        {nomChoisi && <p className="message message-succes" role="status">Nom enregistré.</p>}
        <ol className="entrees-liste">
          {entrees.map((f, i) => (
            <li key={`${i}-${f.name}-${f.size}`}>
              <span className="entrees-nom">{E.type === 'image' ? <IconePhoto /> : <IconeMicro />} {f.name}</span>
              <span className="entrees-actions">
                {entrees.length > 1 && <button type="button" className="bouton bouton-secondaire bouton-carre" aria-label={`Monter « ${f.name} »`} disabled={i === 0} onClick={() => deplacer(i, -1)}>▲</button>}
                {entrees.length > 1 && <button type="button" className="bouton bouton-secondaire bouton-carre" aria-label={`Descendre « ${f.name} »`} disabled={i === entrees.length - 1} onClick={() => deplacer(i, 1)}>▼</button>}
                <button type="button" className="bouton bouton-secondaire" aria-label={`Retirer « ${f.name} »`} onClick={() => setEntrees((l) => l.filter((_, j) => j !== i))}>Retirer</button>
              </span>
            </li>
          ))}
        </ol>
        {E.max > 1 && entrees.length < E.max && (
          <div className="entrees-ajout">
            <label className="bouton bouton-secondaire">
              <input type="file" accept={E.accept} multiple hidden onChange={(e) => { ajouter(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
              <IconeFichier /> Importer d’autres {E.nom[1]}
            </label>
            {E.second === 'photo' ? (
              <label className="bouton bouton-secondaire">
                <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) ajouter([f]); e.target.value = ''; }} />
                <IconePhoto /> Prendre une photo
              </label>
            ) : (
              <button type="button" className="bouton bouton-secondaire" onClick={() => void micro.demarrer()}><IconeMicro /> Enregistrer</button>
            )}
          </div>
        )}
        {SERVICE.reglages.length > 0 && (
          <div className="reglages">
            {SERVICE.reglages.map((r) => (
              <label key={r.cle}>{r.libelle}
                {r.type === 'choix' ? (
                  <select value={reglages[r.cle]} onChange={(e) => setReglages({ ...reglages, [r.cle]: e.target.value })}>
                    {r.options?.map((o) => <option key={o.valeur} value={o.valeur}>{o.libelle}</option>)}
                  </select>
                ) : (
                  <input type="text" value={reglages[r.cle]} placeholder={r.aide} onChange={(e) => setReglages({ ...reglages, [r.cle]: e.target.value })} />
                )}
              </label>
            ))}
          </div>
        )}
        {indisponible && <p className="message message-info" role="status">{indisponible}</p>}
        {manque > 0 && <p className="message message-info">Ajoutez encore {manque} {E.nom[manque > 1 ? 1 : 0]} : il en faut au moins {E.min}.</p>}
        <button className="bouton" onClick={() => void lancer({ entrees, titre, reglages })} disabled={manque > 0 || !titre.trim() || !!indisponible}>
          {saisie.bouton}
        </button>
        <button type="button" className="lien" onClick={recommencer}>Tout recommencer</button>
        {erreur && <p className="message message-erreur">{erreur}</p>}
        {micro.etat !== 'repos' && micro.etat !== 'ouverture' && <BoutonMicro etat={micro.etat} onDemarrer={() => void micro.demarrer()} aide={E.aideSecond} />}
      </section>
    );
  } else {
    contenu = (
      <ChoixSource
        titre={saisie.titre}
        onVoirHistorique={onVoirHistorique}
        depot={{
          accept: E.accept,
          icone: E.type === 'image' ? <IconePhoto taille={30} /> : '♪',
          titre: E.max > 1 ? `Importer des ${E.nom[1]}` : 'Importer un fichier',
          aide: E.formats,
          plusieurs: E.max > 1,
        }}
        onFichiers={(f) => ajouter(f)}
        second={second}
        erreur={erreur}
      >
        {indisponible ? <p className="message message-info" role="status">{indisponible}</p> : <p className="discret petit">{saisie.note}</p>}
      </ChoixSource>
    );
  }

  return (
    <>
      {contenu}
      {entrees.length > 0 && nomOuvert && (
        <FenetreNom
          titre={`Nom du ${SERVICE.mots.nom}`}
          propose={titre}
          onValider={(nom) => { setTitre(nom); setNomChoisi(true); setNomOuvert(false); }}
          onGarder={() => setNomOuvert(false)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- Onglet « Historique »

export function HistoriqueService({ storage, refreshKey, actif = true }: PropsEcranHistorique) {
  const etat = useHistorique(storage, refreshKey, actif, (e) => e.statut === 'analyse' && !interrompu(e));
  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <Logo grand />,
        titre: 'Rien pour l’instant',
        texte: SERVICE.vide,
      }}
    >
      {etat.elements?.map((e) => (
        <CarteElement key={e.id} storage={storage} element={e} onChange={etat.remplacer} onSupprime={() => etat.retirer(e.id)} />
      ))}
    </ListeHistorique>
  );
}

function CarteElement({ storage, element, onChange, onSupprime }: { storage: SongStorage; element: SongRecord; onChange: (e: SongRecord) => void; onSupprime: () => void }) {
  const [progression, setProgression] = useState<Progression | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [direct, setDirect] = useState<Manifeste | null>(null);
  const manifeste = useManifeste(storage, element, direct);
  const coupe = interrompu(element);
  const statut = coupe ? 'erreur' : element.statut;

  const refaire = async () => {
    setErreur(null);
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      const r = await traiter(storage, SERVICE, { element }, setProgression);
      setDirect(r.manifeste);
      onChange(r.element);
    } catch (e) {
      setErreur(message(e));
      const relu = (await storage.listSongs().catch(() => [] as SongRecord[])).find((x) => x.id === element.id);
      if (relu) onChange(relu);
    } finally {
      setProgression(null);
    }
  };

  return (
    <article className="carte chanson">
      <EnteteCarte
        titre={element.titre}
        sousTitre={formatDate(element.date)}
        statut={progression ? 'analyse' : statut}
        libelle={progression || statut === 'analyse' ? 'En cours' : STATUS_LABEL[statut]}
        roue={!!progression || statut === 'analyse'}
      />
      {progression
        ? <Avancement {...progression} defaut="Travail en cours" />
        : <CorpsElement storage={storage} element={element} manifeste={manifeste} erreur={erreur} onRelancer={() => void refaire()} onErreur={setErreur} />}
      <ActionsElement storage={storage} element={element} occupe={!!progression || statut === 'analyse'} onRefaire={() => void refaire()} onChange={onChange} onSupprime={onSupprime} />
    </article>
  );
}
