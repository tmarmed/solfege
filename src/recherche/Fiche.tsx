// Recherche de travail — la fiche d'une offre : le tunnel en 6 étapes (Offre, CV, Candidature, Réponse,
// Préparation, Résultat). Elle s'ouvre sur l'étape où en est l'offre ; les étapes faites se rouvrent
// en touchant leur pastille. Chaque décision est écrite dans le tableau de suivi (colonne Décision…).
// Elle s'ouvre dans la fenêtre du tunnel du socle (FenetreTunnel), comme l'assistant de Président.

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { isDemoMode } from '../socle/auth';
import { saveFile } from '../socle/navigateur/save';
import type { SongRecord, SongStorage } from '../socle/types';
import { Confirmation } from '../socle/ui/Confirmation';
import { Navette } from '../socle/ui/Navette';
import { ErreurCopiable } from '../socle/ui/Travail';
import { FenetreTunnel, NavTunnel, TitreEtape, Tunnel } from '../socle/ui/Tunnel';
import { Attente, LienOffre, PastilleIA, messageDe } from './Commun';
import { CV_EXEMPLE } from './demo';
import {
  ajouterModele, enregistrerOffre, enregistrerPdf, enregistrerPreparation, enregistrerVersion, lireModele, lireOffreRangee, lirePdf,
  lirePreparation, lireVersion, modeleConseille, modeles, trouverDossier, versionsCv,
} from './dossiers';
import type { Modele, VersionCv } from './dossiers';
import { adapterCv, modifierCv, preparerEntretien, texteOffre } from './ia';
import type { CvAdapte, Preparation } from './ia';
import { DECISION, E, ETAPES, aujourdhui, etapeDe, titreOffre } from './offres';
import type { ChampEcrit, Offre, SourceOffres } from './offres';
import { cvEnPdf } from './pdf';

interface Props {
  storage: SongStorage;
  source: SourceOffres;
  offre: Offre;
  onChange: (o: Offre) => void;
  /** Fermer la fenêtre ; refusé (avec un avis) tant qu'un travail est en cours. */
  onFermer: () => void;
}

/** Ce qu'une étape reçoit : l'offre, son dossier, et de quoi écrire. */
interface Ctx {
  storage: SongStorage;
  offre: Offre;
  dossier: SongRecord | null;
  setDossier: (d: SongRecord) => void;
  /** Lance un travail (IA, écriture) : roue, puis erreur copiable avec « Relancer » si besoin. */
  travail: (texte: string, f: () => Promise<void>) => Promise<void>;
  /** Écrit dans le tableau, puis ouvre l'étape suivante. */
  decider: (champs: Partial<Record<ChampEcrit, string>>, ensuite?: number) => Promise<void>;
  aller: (etape: number) => void;
  occupe: boolean;
}

export function FicheOffre({ storage, source, offre: initiale, onChange, onFermer }: Props) {
  const [offre, setOffre] = useState(initiale);
  const atteinte = etapeDe(offre);
  const [ouverte, setOuverte] = useState(atteinte);
  const [dossier, setDossier] = useState<SongRecord | null>(null);
  const [encours, setEncours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ texte: string; relancer: () => void } | null>(null);

  useEffect(() => { void trouverDossier(storage, initiale).then(setDossier, () => {}); }, [storage, initiale]);
  const [avis, setAvis] = useState(false);
  const fermer = useCallback(() => { if (encours) setAvis(true); else onFermer(); }, [encours, onFermer]);

  const travail = useCallback(async function lancer(texte: string, f: () => Promise<void>): Promise<void> {
    setErreur(null);
    setAvis(false);
    setEncours(texte);
    try {
      await f();
    } catch (e) {
      setErreur({ texte: messageDe(e), relancer: () => void lancer(texte, f) });
    } finally {
      setEncours(null);
    }
  }, []);

  const decider = useCallback(async (champs: Partial<Record<ChampEcrit, string>>, ensuite?: number) => {
    await travail('Enregistrement dans le tableau de suivi…', async () => {
      const o = await source.ecrire(offre, champs);
      setOffre(o);
      onChange(o);
      setOuverte(ensuite ?? etapeDe(o));
    });
  }, [travail, source, offre, onChange]);

  const ctx: Ctx = { storage, offre, dossier, setDossier, travail, decider, aller: setOuverte, occupe: !!encours };
  const Corps = [EtapeOffre, EtapeCv, EtapeCandidature, EtapeReponse, EtapePreparation, EtapeResultat][ouverte];

  return (
    <FenetreTunnel
      titre={titreOffre(offre)}
      avis={avis && encours ? 'Un travail est en cours : attendez la fin avant de fermer.' : null}
      onFermer={fermer}
      tunnel={<Tunnel etapes={ETAPES} atteinte={atteinte} ouverte={ouverte} onOuvrir={encours ? undefined : (i) => { setErreur(null); setOuverte(i); }} libelle="Avancement de la candidature" />}
    >
      <div className="recherche-fiche">
        <Corps {...ctx} />
        {encours && <Attente texte={encours} />}
        {erreur && <ErreurCopiable texte={erreur.texte} onRelancer={erreur.relancer} occupe={!!encours} />}
      </div>
    </FenetreTunnel>
  );
}

// --- 1. Offre ---

function EtapeOffre({ offre, decider, aller, occupe }: Ctx) {
  const lignes: [string, string][] = [
    ['Entreprise', offre.entreprise], ['Client final', offre.clientFinal], ['Secteur', offre.secteur], ['Lieu', offre.lieu],
    ['Télétravail', offre.teletravail], ['Source', offre.source], ['Repérée le', offre.date], ['Note', offre.note && `${offre.note}/20`],
    ['CV conseillé', offre.cvRecommande], ['Commentaires', offre.commentaires], ['Tableau', `${offre.onglet}, ligne ${offre.ligne}`],
  ];
  const aTrier = etapeDe(offre) === E.offre;
  return (
    <>
      <TitreEtape position={E.offre} total={ETAPES.length} nom="Offre" aide={titreOffre(offre)} />
      <section className="carte">
        <dl className="recherche-details">
          {lignes.filter(([, v]) => v).map(([k, v]) => <Ligne key={k} titre={k}>{v}</Ligne>)}
        </dl>
      </section>
      <LienOffre offre={offre} classe="lien" texte="Ouvrir l’annonce ↗" />
      <NavTunnel>
        {aTrier ? (
          <div className="recherche-boutons">
            <button type="button" className="bouton bouton-secondaire bouton-danger-texte" disabled={occupe} onClick={() => void decider({ decision: DECISION.ecartee }, E.offre)}>Écarter</button>
            <button type="button" className="bouton bouton-valider" disabled={occupe} onClick={() => void decider({ decision: DECISION.retenue }, E.cv)}>Retenir ›</button>
          </div>
        ) : (
          <button type="button" className="bouton" onClick={() => aller(E.cv)}>Suivant ›</button>
        )}
      </NavTunnel>
    </>
  );
}

const Ligne = ({ titre, children }: { titre: string; children: ReactNode }) => (<><dt>{titre}</dt><dd>{children}</dd></>);

// --- 2. CV ---

function EtapeCv(ctx: Ctx) {
  const { storage, offre, dossier, setDossier, travail, decider, aller, occupe } = ctx;
  const [liste, setListe] = useState<{ dossier: SongRecord | null; liste: Modele[] } | null>(null);
  const [choisi, setChoisi] = useState('');
  const [texte, setTexte] = useState<string | null>(null);
  const [colle, setColle] = useState('');
  const versions = versionsCv(dossier);
  const [position, setPosition] = useState(0);
  const [version, setVersion] = useState<VersionCv | null>(null);
  const [demande, setDemande] = useState<{ section: string; texte: string } | null>(null);
  /** CV déjà validé, puis refait à partir d'un autre modèle : il se valide de nouveau (sans changer l'étape). */
  const [refait, setRefait] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const titre = titreOffre(offre);
  const dejaValide = etapeDe(offre) > E.cv;

  const chargerModeles = useCallback(async () => {
    const m = await modeles(storage);
    setListe(m);
    setChoisi((c) => c || modeleConseille(m.liste, offre.cvRecommande)?.nom || '');
  }, [storage, offre.cvRecommande]);
  useEffect(() => { void chargerModeles().catch(() => setListe({ dossier: null, liste: [] })); }, [chargerModeles]);
  useEffect(() => {
    if (!dossier) { setTexte(null); return; }
    void lireOffreRangee(storage, dossier).then((c) => setTexte(c?.texte ?? null), () => setTexte(null));
  }, [storage, dossier]);
  // La dernière version s'affiche ; la navette montre les précédentes.
  const derniere = versions[versions.length - 1] ?? 0;
  useEffect(() => { setPosition(versions.length); }, [versions.length]);
  const numero = versions[position - 1] ?? 0;
  useEffect(() => {
    if (!dossier || !numero) { setVersion(null); return; }
    void lireVersion(storage, dossier, numero).then(setVersion, () => setVersion(null));
  }, [storage, dossier, numero]);

  const modele = liste?.liste.find((m) => m.nom === choisi);
  const pdfModele = async (nom = version?.modele ?? choisi) => {
    const m = liste?.liste.find((x) => x.nom === nom);
    return m && liste?.dossier ? lireModele(storage, liste.dossier, m) : null;
  };

  const lireLeTexte = () => travail('Lecture de l’annonce par l’IA…', async () => {
    const t = colle.trim() || (await texteOffre(offre.lien));
    setDossier(await enregistrerOffre(storage, offre, { lien: offre.lien, texte: t }));
    setTexte(t);
    setColle('');
  });

  // Le CV modèle se choisit à tout moment : chaque adaptation donne une nouvelle version (les autres restent).
  const adapter = () => travail(`L’IA adapte votre CV ${modele?.nom ?? ''} à l’offre…`, async () => {
    if (!modele || !liste?.dossier || !dossier || !texte) return;
    const cv = await adapterCv(await lireModele(storage, liste.dossier, modele), modele.nom, texte, titre);
    setDossier(await enregistrerVersion(storage, dossier, derniere + 1, { cv, valides: [], modele: modele.nom, date: new Date().toISOString() }));
    setInfo(null);
    if (dejaValide) setRefait(true);
  });

  const valider = (section: string, oui: boolean) => travail('Enregistrement…', async () => {
    if (!dossier || !version) return;
    const valides = oui ? [...new Set([...version.valides, section])] : version.valides.filter((s) => s !== section);
    const v = { ...version, valides };
    setVersion(v);
    setDossier(await enregistrerVersion(storage, dossier, numero, v));
  });

  const modifier = (section: string, consigne: string) => travail('L’IA modifie votre CV…', async () => {
    if (!dossier || !version || !texte) return;
    const cv = await modifierCv(version.cv, await pdfModele(), texte, titre, section, consigne);
    setDemande(null);
    setDossier(await enregistrerVersion(storage, dossier, derniere + 1, { ...version, cv, valides: version.valides.filter((s) => s !== section), date: new Date().toISOString() }));
  });

  const reprendre = () => travail('Enregistrement…', async () => {
    if (!dossier || !version) return;
    setDossier(await enregistrerVersion(storage, dossier, derniere + 1, { ...version, date: new Date().toISOString() }));
  });

  const finaliser = () => travail('Création du CV en PDF…', async () => {
    if (!dossier || !version) return;
    setDossier(await enregistrerPdf(storage, dossier, await cvEnPdf(version.cv)));
    if (!dejaValide) { await decider({ decision: DECISION.cvValide }, E.candidature); return; }
    setRefait(false);
    setInfo('CV mis à jour : c’est cette version que « Télécharger le CV » donne maintenant.');
  });

  const ajouterExemple = () => travail('Ajout du CV d’exemple…', async () => {
    await ajouterModele(storage, await cvEnPdf(CV_EXEMPLE), 'TECH-LEAD');
    await chargerModeles();
  });

  const sections = version ? ['profil', ...version.cv.experiences.map((e) => e.id)] : [];
  const toutValide = !!version && sections.every((s) => version.valides.includes(s));
  const estDerniere = numero === derniere;
  const ouvert = !dejaValide || refait;

  return (
    <>
      <TitreEtape position={E.cv} total={ETAPES.length} nom="CV" aide={<>L’IA adapte votre CV modèle à l’offre <PastilleIA />, sans rien inventer. Validez chaque partie, ou demandez une modification.</>} />

      {/* L'annonce : lue une fois, puis gardée dans le dossier de l'offre. */}
      {texte === null && (
        <section className="carte recherche-section">
          <h3>Le texte de l’annonce</h3>
          <p className="discret">L’IA en a besoin pour adapter le CV.{offre.lien ? ' Elle peut lire la page de l’annonce, ou vous pouvez coller son texte.' : ' Collez son texte ci-dessous.'}</p>
          <textarea className="recherche-champ" placeholder="Collez ici le texte de l’annonce (facultatif si le lien suffit)" value={colle} onChange={(e) => setColle(e.target.value)} />
          <button type="button" className="bouton" disabled={occupe || (!colle.trim() && !offre.lien && !isDemoMode())} onClick={() => void lireLeTexte()}>
            {colle.trim() ? 'Garder ce texte' : <>Lire l’annonce <PastilleIA /></>}
          </button>
        </section>
      )}

      {texte !== null && (
        <section className="carte recherche-section">
          <h3>CV modèle</h3>
          {liste === null ? <p className="discret">Chargement des CV modèles…</p> : liste.liste.length === 0 ? (
            <>
              <p className="message message-info">Aucun CV modèle : ajoutez vos CV (PDF) dans l’onglet « Nouveau », rubrique « Mes CV modèles ».</p>
              {isDemoMode() && <button type="button" className="bouton bouton-secondaire" disabled={occupe} onClick={() => void ajouterExemple()}>Utiliser le CV d’exemple</button>}
            </>
          ) : (
            <>
              <label className="recherche-champs">
                <span className="discret">
                  {versions.length ? 'Partir d’un autre CV modèle (une nouvelle version est créée, les autres sont gardées)' : 'Modèle de départ'}
                  {offre.cvRecommande ? ` — conseillé : ${offre.cvRecommande}` : ''}
                </span>
                <select className="recherche-champ" value={choisi} onChange={(e) => setChoisi(e.target.value)} disabled={occupe}>
                  {liste.liste.map((m) => <option key={m.nom} value={m.nom}>{m.nom}</option>)}
                </select>
              </label>
              <button type="button" className={versions.length ? 'bouton bouton-secondaire' : 'bouton bouton-explorer'} disabled={occupe || !modele} onClick={() => void adapter()}>
                {versions.length ? 'Adapter avec ce CV' : 'Adapter mon CV'} <PastilleIA />
              </button>
            </>
          )}
        </section>
      )}

      {versions.length > 0 && (
        <div className="fiche-navette">
          <Navette position={position} total={versions.length} detail={version ? `Modèle ${version.modele}` : undefined} onAller={setPosition} desactive={occupe} />
        </div>
      )}

      {version && (
        <>
          <PartieCv
            titre="Profil" valide={version.valides.includes('profil')} modifiable={estDerniere && ouvert} occupe={occupe}
            demande={demande?.section === 'profil' ? demande.texte : null} onDemande={(t) => setDemande(t === null ? null : { section: 'profil', texte: t })}
            onValider={(oui) => void valider('profil', oui)} onEnvoyer={(t) => void modifier('profil', t)}
          >
            <p className="infos-texte">{version.cv.profil}</p>
          </PartieCv>
          {version.cv.experiences.map((e) => (
            <PartieCv
              key={e.id} titre={`${e.poste} — ${e.entreprise}`} sousTitre={e.periode} valide={version.valides.includes(e.id)}
              modifiable={estDerniere && ouvert} occupe={occupe}
              demande={demande?.section === e.id ? demande.texte : null} onDemande={(t) => setDemande(t === null ? null : { section: e.id, texte: t })}
              onValider={(oui) => void valider(e.id, oui)} onEnvoyer={(t) => void modifier(e.id, t)}
            >
              <ul>{e.points.map((p) => <li key={p}>{e.ajouts.includes(p) ? <span className="cv-ajout">{p}</span> : p}</li>)}</ul>
              {e.pourquoi && <p className="discret petit"><PastilleIA /> {e.pourquoi}</p>}
            </PartieCv>
          ))}
          {!estDerniere && ouvert && (
            <button type="button" className="bouton bouton-secondaire" disabled={occupe} onClick={() => void reprendre()}>Reprendre cette version</button>
          )}
        </>
      )}

      {info && <p className="message message-succes" role="status">{info}</p>}

      <NavTunnel onRetour={() => aller(E.offre)}>
        {ouvert && version && estDerniere ? (
          <button type="button" className="bouton bouton-valider" disabled={occupe || !toutValide} title={toutValide ? undefined : 'Validez d’abord chaque partie'} onClick={() => void finaliser()}>Valider le CV ›</button>
        ) : dejaValide ? (
          <button type="button" className="bouton" onClick={() => aller(E.candidature)}>Suivant ›</button>
        ) : null}
      </NavTunnel>
    </>
  );
}

function PartieCv({ titre, sousTitre, valide, modifiable, occupe, demande, onDemande, onValider, onEnvoyer, children }: {
  titre: string; sousTitre?: string; valide: boolean; modifiable: boolean; occupe: boolean;
  demande: string | null; onDemande: (t: string | null) => void; onValider: (oui: boolean) => void; onEnvoyer: (t: string) => void; children: ReactNode;
}) {
  return (
    <section className="carte recherche-section">
      <header className="chanson-entete">
        <div className="chanson-titres">
          <h3>{titre}</h3>
          {sousTitre && <p className="discret petit">{sousTitre}</p>}
        </div>
        {valide && <span className="cv-valide">✓ Validée</span>}
      </header>
      {children}
      {modifiable && demande !== null && (
        <>
          <textarea className="recherche-champ" autoFocus placeholder="Que faut-il changer ? (ex. : mettre en avant la migration Java 17)" value={demande} onChange={(e) => onDemande(e.target.value)} />
          <div className="recherche-boutons">
            <button type="button" className="bouton bouton-secondaire" onClick={() => onDemande(null)} disabled={occupe}>Annuler</button>
            <button type="button" className="bouton" onClick={() => onEnvoyer(demande)} disabled={occupe || !demande.trim()}>Envoyer <PastilleIA /></button>
          </div>
        </>
      )}
      {modifiable && demande === null && (
        <div className="recherche-boutons">
          {valide ? (
            <button type="button" className="bouton bouton-secondaire" onClick={() => onValider(false)} disabled={occupe}>Annuler la validation</button>
          ) : (
            <>
              <button type="button" className="bouton bouton-secondaire" onClick={() => onDemande('')} disabled={occupe}>Demander une modification</button>
              <button type="button" className="bouton bouton-valider" onClick={() => onValider(true)} disabled={occupe}>Valider</button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

// --- 3. Candidature ---

function EtapeCandidature({ storage, offre, dossier, decider, aller, occupe }: Ctx) {
  const [avis, setAvis] = useState<string | null>(null);
  const envoyee = etapeDe(offre) > E.candidature;
  const telecharger = async () => {
    setAvis(null);
    try {
      const pdf = dossier && (await lirePdf(storage, dossier));
      if (!pdf) { setAvis('Le CV adapté n’a pas encore été créé (étape CV).'); return; }
      const m = await saveFile(pdf, `CV ${offre.entreprise || 'adapté'}.pdf`.replace(/[\\/:*?"<>|]/g, ' '));
      if (m) setAvis(m);
    } catch (e) {
      setAvis(messageDe(e));
    }
  };
  return (
    <>
      <TitreEtape position={E.candidature} total={ETAPES.length} nom="Candidature" aide="Téléchargez votre CV adapté, postulez sur le site de l’annonce, puis dites-le ici : la date d’envoi est notée dans le tableau." />
      <section className="carte recherche-section">
        <div className="recherche-boutons">
          <button type="button" className="bouton bouton-secondaire" onClick={() => void telecharger()}>Télécharger le CV</button>
          <LienOffre offre={offre} classe="bouton bouton-secondaire" texte="Postuler sur l’annonce ↗" />
        </div>
        {avis && <p className="message message-erreur" role="alert">{avis}</p>}
        {envoyee && <p className="message message-succes">Candidature envoyée{offre.dateEnvoi ? ` le ${offre.dateEnvoi}` : ''}.</p>}
      </section>
      <NavTunnel onRetour={() => aller(E.cv)}>
        {envoyee ? (
          <button type="button" className="bouton" onClick={() => aller(E.reponse)}>Suivant ›</button>
        ) : (
          <button type="button" className="bouton bouton-valider" disabled={occupe} onClick={() => void decider({ decision: DECISION.envoye, dateEnvoi: aujourdhui() }, E.reponse)}>J’ai postulé ›</button>
        )}
      </NavTunnel>
    </>
  );
}

// --- 4. Réponse ---

function EtapeReponse({ offre, decider, aller, occupe }: Ctx) {
  const [rappel, setRappel] = useState<string | null>(null);
  const [refus, setRefus] = useState(false);
  const atteinte = etapeDe(offre);
  const dateFr = (iso: string) => (iso ? iso.split('-').reverse().join('/') : 'Oui');
  return (
    <>
      <TitreEtape position={E.reponse} total={ETAPES.length} nom="Réponse" aide="En attente de la réponse du recruteur. Les relances sont suivies dans le tableau (S+1, S+2)." />
      <section className="carte">
        <dl className="recherche-details">
          <Ligne titre="Envoyée le">{offre.dateEnvoi || '—'}</Ligne>
          <Ligne titre="Relance S+1">{offre.relance1 || '—'}</Ligne>
          <Ligne titre="Relance S+2">{offre.relance2 || '—'}</Ligne>
          <Ligne titre="Réponse">{offre.reponse || '—'}</Ligne>
          {offre.entretien && <Ligne titre="Entretien">{offre.entretien}</Ligne>}
        </dl>
      </section>
      {atteinte === E.reponse && rappel === null && (
        <div className="recherche-boutons">
          <button type="button" className="bouton bouton-secondaire" disabled={occupe} onClick={() => void decider({ decision: DECISION.relance }, E.reponse)}>J’ai relancé</button>
          <button type="button" className="bouton bouton-secondaire bouton-danger-texte" disabled={occupe} onClick={() => setRefus(true)}>Refus</button>
          <button type="button" className="bouton bouton-valider" disabled={occupe} onClick={() => setRappel('')}>Ils m’ont rappelé</button>
        </div>
      )}
      {rappel !== null && (
        <section className="carte recherche-section">
          <label className="recherche-champs">
            <span>Date de l’entretien (si elle est connue)</span>
            <input type="date" className="recherche-champ" value={rappel} onChange={(e) => setRappel(e.target.value)} />
          </label>
          <div className="recherche-boutons">
            <button type="button" className="bouton bouton-secondaire" onClick={() => setRappel(null)} disabled={occupe}>Annuler</button>
            <button type="button" className="bouton bouton-valider" disabled={occupe} onClick={() => void decider({ decision: DECISION.entretien, entretien: dateFr(rappel) }, E.preparation)}>Préparer l’entretien ›</button>
          </div>
        </section>
      )}
      <NavTunnel onRetour={() => aller(E.candidature)}>
        {atteinte > E.reponse && <button type="button" className="bouton" onClick={() => aller(E.preparation)}>Suivant ›</button>}
      </NavTunnel>
      {refus && (
        <Confirmation
          titre="Refus du recruteur" texte={`La candidature « ${titreOffre(offre)} » sera notée « Refus » dans le tableau de suivi.`} bouton="Noter le refus" genre="principal" occupe={occupe}
          onAnnuler={() => setRefus(false)}
          onConfirmer={() => { setRefus(false); void decider({ decision: DECISION.refus, reponse: `Refus (${aujourdhui()})` }, E.resultat); }}
        />
      )}
    </>
  );
}

// --- 5. Préparation ---

function EtapePreparation({ storage, offre, dossier, setDossier, travail, aller, occupe }: Ctx) {
  const [prep, setPrep] = useState<Preparation | null>(null);
  const [partie, setPartie] = useState<'retenir' | 'exercices'>('retenir');
  const [vues, setVues] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!dossier) return;
    void lirePreparation(storage, dossier).then(setPrep, () => {});
  }, [storage, dossier]);
  const atteinte = etapeDe(offre);

  const preparer = () => travail('L’IA prépare votre entretien…', async () => {
    const d = dossier ?? (await enregistrerOffre(storage, offre, { lien: offre.lien, texte: offre.lien ? await texteOffre(offre.lien) : titreOffre(offre) }));
    const texte = (await lireOffreRangee(storage, d))?.texte ?? '';
    const n = versionsCv(d);
    const cv: CvAdapte | null = n.length ? (await lireVersion(storage, d, n[n.length - 1])).cv : null;
    const p = await preparerEntretien(cv, texte, titreOffre(offre), offre.entreprise);
    setDossier(await enregistrerPreparation(storage, d, p));
    setPrep(p);
    setVues(new Set());
  });

  return (
    <>
      <TitreEtape position={E.preparation} total={ETAPES.length} nom="Préparation" aide={<>Les points à retenir et des exercices pour l’entretien{offre.entretien && offre.entretien !== 'Oui' ? ` du ${offre.entretien}` : ''} <PastilleIA /></>} />
      {atteinte < E.preparation && <p className="message message-info">Cette étape s’ouvre quand le recruteur vous rappelle (étape Réponse).</p>}
      {atteinte >= E.preparation && !prep && (
        <button type="button" className="bouton bouton-explorer" disabled={occupe} onClick={() => void preparer()}>Préparer l’entretien <PastilleIA /></button>
      )}
      {prep && (
        <>
          <div className="parties" role="tablist">
            <button type="button" role="tab" aria-selected={partie === 'retenir'} className={partie === 'retenir' ? 'partie active' : 'partie'} onClick={() => setPartie('retenir')}>À retenir</button>
            <button type="button" role="tab" aria-selected={partie === 'exercices'} className={partie === 'exercices' ? 'partie active' : 'partie'} onClick={() => setPartie('exercices')}>Exercices ({prep.exercices.length})</button>
          </div>
          {partie === 'retenir' && prep.aRetenir.map((r) => (
            <section key={r.titre} className="carte recherche-section">
              <h3>{r.titre}</h3>
              <ul>{r.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </section>
          ))}
          {partie === 'exercices' && prep.exercices.map((x, i) => (
            <section key={x.question} className="carte recherche-section">
              <span className="discret petit">Question {i + 1} · {x.type}</span>
              <h4>{x.question}</h4>
              {vues.has(i) ? (
                <p className="question-reponse">{x.reponse}</p>
              ) : (
                <button type="button" className="bouton bouton-secondaire" onClick={() => setVues(new Set(vues).add(i))}>Voir la réponse</button>
              )}
            </section>
          ))}
          <button type="button" className="lien" disabled={occupe} onClick={() => void preparer()}>Refaire la préparation</button>
        </>
      )}
      <NavTunnel onRetour={() => aller(E.reponse)}>
        {atteinte >= E.preparation && <button type="button" className="bouton" onClick={() => aller(E.resultat)}>Résultat ›</button>}
      </NavTunnel>
    </>
  );
}

// --- 6. Résultat ---

function EtapeResultat({ offre, decider, aller, occupe }: Ctx) {
  const fini = etapeDe(offre) === E.resultat;
  const noter = (d: string) => void decider({ decision: d, reponse: `${d} (${aujourdhui()})` }, E.resultat);
  return (
    <>
      <TitreEtape position={E.resultat} total={ETAPES.length} nom="Résultat" aide="Comment s’est terminée cette candidature ?" />
      {fini && <p className={/^offre/i.test(offre.decision) ? 'message message-succes' : 'message message-info'}>{offre.decision}{offre.reponse && offre.reponse !== offre.decision ? ` — ${offre.reponse}` : ''}</p>}
      {etapeDe(offre) < E.preparation && !fini ? (
        <p className="message message-info">Le résultat se note après l’entretien.</p>
      ) : (
        <div className="recherche-boutons">
          <button type="button" className="bouton bouton-secondaire bouton-danger-texte" disabled={occupe} onClick={() => noter(DECISION.refus)}>Refus</button>
          <button type="button" className="bouton bouton-secondaire" disabled={occupe} onClick={() => noter(DECISION.abandon)}>Abandonnée</button>
          <button type="button" className="bouton bouton-valider" disabled={occupe} onClick={() => noter(DECISION.offreRecue)}>Offre reçue</button>
        </div>
      )}
      <NavTunnel onRetour={() => aller(E.preparation)} />
    </>
  );
}
