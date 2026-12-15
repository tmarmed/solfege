// Recherche de travail — onglet « Nouveau », de haut en bas :
//   1. « Mes CV modèles » (PDF) : la base de chaque CV adapté ;
//   2. « Ajouter des offres » : « Importer une offre » (un lien ou un texte, lu par l'IA) ou « Chercher
//      maintenant » (l'IA cherche de nouvelles offres sur le web selon vos critères) ;
//   3. « À trier » : les offres du tableau encore « À décider » (Retenir, Voir l'offre, Écarter) ;
//   4. « Réglages » : lien du tableau, clé Claude, critères de recherche.
// Jamais de doublon : une offre déjà dans le tableau (à trier, suivie, terminée ou écartée) n'est pas ajoutée.

import { useCallback, useEffect, useState } from 'react';
import type { PropsEcranNouveau } from '../socle/application';
import { isDemoMode } from '../socle/auth';
import { saveFile } from '../socle/navigateur/save';
import type { SongRecord, SongStorage } from '../socle/types';
import { ChoixSource } from '../socle/ui/ChoixSource';
import { Confirmation } from '../socle/ui/Confirmation';
import { EnteteCarte } from '../socle/ui/Historique';
import { IconeCorbeille } from '../socle/ui/Icones';
import { ErreurCopiable } from '../socle/ui/Travail';
import { Attente, InfosOffre, LienOffre, PastilleIA, messageDe, sousTitreOffre } from './Commun';
import { ajouterModele, enregistrerOffre, lireModele, modeles, supprimerModele } from './dossiers';
import type { Modele } from './dossiers';
import { chercherOffres, lireOffre } from './ia';
import type { OffreLue } from './ia';
import { DECISION, E, doublonDe, estEcartee, etapeDe, ouEst, statutDe, titreOffre } from './offres';
import type { Offre } from './offres';
import { changerCleClaude, changerCriteres, changerTableur, cleClaude, criteres, idTableur, tableur } from './reglages';
import { sourceOffres } from './source';

export function NouveauRecherche({ storage, onSongChanged, onVoirHistorique }: PropsEcranNouveau) {
  const [version, setVersion] = useState(0);
  const source = sourceOffres();
  const reglagesFaits = isDemoMode() || (!!tableur() && !!cleClaude());
  const change = () => { setVersion((v) => v + 1); onSongChanged(); };
  return (
    <>
      {!source && <Reglages premier onChange={() => setVersion((v) => v + 1)} />}
      <CvModeles storage={storage} />
      {source && <AjoutOffres storage={storage} onAjout={change} onVoirSuivi={onVoirHistorique} />}
      {source && <ATrier key={version} onChange={onSongChanged} onVoirSuivi={onVoirHistorique} />}
      {source && <Reglages ouvert={!reglagesFaits} onChange={change} />}
    </>
  );
}

/** Les CV modèles et leur contenu, pour que l'IA note les offres et conseille un CV. */
async function pdfsModeles(storage: SongStorage) {
  const m = await modeles(storage);
  return Promise.all(m.liste.map(async (x) => ({ nom: x.nom, pdf: await lireModele(storage, m.dossier!, x) })));
}

const DOUBLON = (o: Offre) => `Cette offre est déjà dans votre tableau, ${ouEst(o)} : « ${titreOffre(o)} »${o.date ? `, repérée le ${o.date}` : ''}. Elle n’est pas ajoutée une deuxième fois.`;

// --- Ajouter des offres : importer (lien ou texte) ou chercher maintenant ---

const IconeImporter = () => <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path fill="currentColor" d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" /></svg>;
const IconeLoupe = () => <svg viewBox="0 0 24 24" width="38" height="38" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" /></svg>;

function AjoutOffres({ storage, onAjout, onVoirSuivi }: { storage: SongStorage; onAjout: () => void; onVoirSuivi?: () => void }) {
  const source = sourceOffres()!;
  const [importer, setImporter] = useState(false);
  const [lien, setLien] = useState('');
  const [texte, setTexte] = useState('');
  const [lue, setLue] = useState<OffreLue | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ texte: string; relancer: () => void } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [doublon, setDoublon] = useState<string | null>(null);

  const agir = async (attente: string, f: () => Promise<void>, relancer: () => void) => {
    setOccupe(attente); setErreur(null); setInfo(null); setDoublon(null);
    try { await f(); } catch (e) { setErreur({ texte: messageDe(e), relancer }); } finally { setOccupe(null); }
  };

  const lire = () => agir('L’IA lit l’offre…', async () => {
    const offres = await source.lister();
    // Le lien est déjà dans le tableau : inutile de faire lire l'offre.
    const avant = lien.trim() && doublonDe(offres, { lien: lien.trim(), entreprise: '', poste: '' });
    if (avant) { setDoublon(DOUBLON(avant)); return; }
    const l = await lireOffre(lien.trim(), texte, await pdfsModeles(storage));
    const apres = doublonDe(offres, { lien: lien.trim(), entreprise: l.entreprise, poste: l.poste });
    if (apres) { setDoublon(DOUBLON(apres)); return; }
    setLue(l);
  }, () => void lire());

  const ajouter = () => agir('Ajout dans le tableau de suivi…', async () => {
    if (!lue) return;
    // Revérifié juste avant d'écrire (la tâche planifiée a pu l'ajouter entre-temps, ou un champ a été corrigé).
    const deja = doublonDe(await source.lister(), { lien: lien.trim(), entreprise: lue.entreprise, poste: lue.poste });
    if (deja) { setDoublon(DOUBLON(deja)); setLue(null); return; }
    await source.ajouter({
      entreprise: lue.entreprise, secteur: lue.secteur, clientFinal: lue.clientFinal, poste: lue.poste, lieu: lue.lieu, teletravail: lue.teletravail,
      lien: lien.trim(), note: lue.note ? String(lue.note) : '', cvRecommande: lue.cvRecommande, commentaires: lue.commentaire,
    }, lue.esn ? 'esn' : 'client');
    // Le texte lu est gardé avec l'offre : l'adaptation du CV n'aura pas à relire la page.
    const relue = doublonDe(await source.lister(), { lien: lien.trim(), entreprise: lue.entreprise, poste: lue.poste });
    if (relue) await enregistrerOffre(storage, relue, { lien: lien.trim(), texte: lue.texte });
    setInfo(`« ${lue.poste} » est ajoutée au tableau, dans « À trier ».`);
    setLue(null); setLien(''); setTexte(''); setImporter(false);
    onAjout();
  }, () => void ajouter());

  const chercher = () => agir('L’IA cherche de nouvelles offres sur le web… (une à deux minutes)', async () => {
    const offres = await source.lister();
    const deja = offres.flatMap((o) => [titreOffre(o), o.lien].filter(Boolean));
    const trouvees = await chercherOffres(criteres(), await pdfsModeles(storage), deja);
    const connues = [...offres];
    let ajoutees = 0;
    let doublons = 0;
    for (const t of trouvees) {
      if (doublonDe(connues, t)) { doublons++; continue; }
      const nouvelle: Partial<Offre> = {
        entreprise: t.entreprise, secteur: t.secteur, clientFinal: t.clientFinal, poste: t.poste, lieu: t.lieu, teletravail: t.teletravail, lien: t.lien,
        note: t.note ? String(t.note) : '', cvRecommande: t.cvRecommande, commentaires: t.commentaire, source: `Recherche IA${t.site ? ` (${t.site})` : ''}`,
      };
      await source.ajouter(nouvelle, t.esn ? 'esn' : 'client');
      // Deux résultats identiques dans la même recherche : le second est aussi un doublon.
      connues.push({ ...nouvelle, id: '', onglet: '', ligne: 0, date: '', decision: DECISION.aDecider } as Offre);
      ajoutees++;
    }
    const s = (n: number) => (n > 1 ? 's' : '');
    setInfo(
      !trouvees.length ? 'Aucune offre trouvée cette fois-ci. Élargissez vos critères dans « Réglages », ou réessayez demain.'
        : `${ajoutees ? `${ajoutees} nouvelle${s(ajoutees)} offre${s(ajoutees)} ajoutée${s(ajoutees)} dans « À trier »` : 'Aucune nouvelle offre'}`
          + `${doublons ? ` · ${doublons} déjà dans votre tableau, non ajoutée${s(doublons)}` : ''}.`,
    );
    if (ajoutees) onAjout();
  }, () => void chercher());

  const champ = (k: keyof OffreLue, titre: string) => (
    <label key={k}>
      <span className="discret petit">{titre}</span>
      <input className="recherche-champ" value={String(lue?.[k] ?? '')} onChange={(e) => setLue(lue && { ...lue, [k]: k === 'note' ? Number(e.target.value) || 0 : e.target.value })} />
    </label>
  );

  return (
    <ChoixSource
      titre="Ajouter des offres"
      onVoirHistorique={onVoirSuivi}
      depot={{ icone: <IconeImporter />, titre: 'Importer une offre', aide: 'Coller le lien d’une offre, ou son texte' }}
      onClic={() => { setImporter(!importer); setLue(null); setDoublon(null); }}
      ouvert={importer}
      second={(
        <>
          <button type="button" className="micro-rond" aria-label="Chercher maintenant" disabled={!!occupe} onClick={() => void chercher()}><IconeLoupe /></button>
          <strong>Chercher maintenant <PastilleIA /></strong>
          <span className="discret petit">De nouvelles offres selon vos critères, sans celles déjà dans le tableau</span>
        </>
      )}
    >
      {importer && !lue && (
        <div className="recherche-champs">
          <label>
            <span className="discret petit">Lien de l’offre</span>
            <input className="recherche-champ" type="url" inputMode="url" autoFocus placeholder="https://…" value={lien} onChange={(e) => { setLien(e.target.value); setDoublon(null); }} />
          </label>
          <label>
            <span className="discret petit">ou texte de l’offre (si la page ne se lit pas)</span>
            <textarea className="recherche-champ" value={texte} onChange={(e) => setTexte(e.target.value)} />
          </label>
          <button type="button" className="bouton bouton-explorer" disabled={!!occupe || (!lien.trim() && !texte.trim())} onClick={() => void lire()}>Lire l’offre <PastilleIA /></button>
        </div>
      )}
      {lue && (
        <div className="recherche-champs">
          <p className="discret petit">Vérifiez avant d’ajouter <PastilleIA /> :</p>
          {champ('poste', 'Poste')}
          {champ('entreprise', lue.esn ? 'ESN / cabinet' : 'Entreprise')}
          {lue.esn && champ('clientFinal', 'Client final')}
          {champ('lieu', 'Lieu')}
          {champ('teletravail', 'Télétravail')}
          {champ('note', 'Note /20')}
          {champ('cvRecommande', 'CV conseillé')}
          {champ('commentaire', 'Commentaire')}
          <div className="recherche-boutons">
            <button type="button" className="bouton bouton-secondaire" disabled={!!occupe} onClick={() => setLue(null)}>Annuler</button>
            <button type="button" className="bouton bouton-valider" disabled={!!occupe || !lue.poste.trim()} onClick={() => void ajouter()}>Ajouter au tableau</button>
          </div>
        </div>
      )}
      {occupe && <Attente texte={occupe} />}
      {doublon && (
        <p className="message message-info" role="status">
          {doublon} {onVoirSuivi && <button type="button" className="lien" onClick={onVoirSuivi}>Voir le suivi</button>}
        </p>
      )}
      {info && <p className="message message-succes" role="status">{info}</p>}
      {erreur && <ErreurCopiable texte={erreur.texte} onRelancer={erreur.relancer} occupe={!!occupe} />}
    </ChoixSource>
  );
}

// --- À trier ---

function ATrier({ onChange, onVoirSuivi }: { onChange: () => void; onVoirSuivi?: () => void }) {
  const source = sourceOffres()!;
  const [offres, setOffres] = useState<Offre[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const charger = useCallback(async () => {
    setErreur(null);
    try { setOffres((await source.lister()).filter((o) => etapeDe(o) === E.offre && !estEcartee(o))); } catch (e) { setErreur(messageDe(e)); }
  }, [source]);
  useEffect(() => { void charger(); }, [charger]);

  const decider = async (o: Offre, decision: string) => {
    setOccupe(o.id); setErreur(null); setInfo(null);
    try {
      await source.ecrire(o, { decision });
      setOffres((l) => l?.filter((x) => x.id !== o.id) ?? null);
      if (decision === DECISION.retenue) setInfo(`« ${o.poste} » est retenue : continuez dans l’onglet Suivi (étape CV).`);
      onChange();
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setOccupe(null);
    }
  };

  return (
    <section className="historique">
      <div className="titre-section">
        <h2>À trier{offres?.length ? ` (${offres.length})` : ''}</h2>
        <button type="button" className="bouton bouton-secondaire" onClick={() => { setOffres(null); void charger(); }}>Actualiser</button>
      </div>
      {info && (
        <p className="message message-succes" role="status">
          {info} {onVoirSuivi && <button type="button" className="lien" onClick={onVoirSuivi}>Voir le suivi</button>}
        </p>
      )}
      {erreur && <ErreurCopiable texte={erreur} onRelancer={() => void charger()} />}
      {offres === null && !erreur && <p className="discret centre">Lecture du tableau de suivi…</p>}
      {offres?.length === 0 && (
        <div className="carte vide">
          <p className="vide-titre">Rien à trier</p>
          <p className="discret">Les nouvelles offres trouvées chaque matin par la tâche planifiée, ou par « Chercher maintenant », apparaîtront ici.</p>
        </div>
      )}
      {offres?.map((o) => {
        const s = statutDe(o);
        return (
          <article key={o.id} className="carte chanson">
            <EnteteCarte titre={o.poste} sousTitre={sousTitreOffre(o)} statut={s.classe} libelle={s.libelle} roue={occupe === o.id} />
            <InfosOffre offre={o} />
            {o.commentaires && <p className="infos-texte">{o.commentaires}</p>}
            <footer className="chanson-actions">
              <button type="button" className="bouton bouton-secondaire bouton-danger-texte" disabled={!!occupe} onClick={() => void decider(o, DECISION.ecartee)}>Écarter</button>
              <LienOffre offre={o} />
              <button type="button" className="bouton bouton-valider" disabled={!!occupe} onClick={() => void decider(o, DECISION.retenue)}>Retenir</button>
            </footer>
          </article>
        );
      })}
    </section>
  );
}

// --- Mes CV modèles ---

function CvModeles({ storage }: { storage: SongStorage }) {
  const [etat, setEtat] = useState<{ dossier: SongRecord | null; liste: Modele[] } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [aSupprimer, setASupprimer] = useState<Modele | null>(null);

  const charger = useCallback(async () => {
    try { setEtat(await modeles(storage)); } catch (e) { setErreur(messageDe(e)); }
  }, [storage]);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (f: () => Promise<unknown>) => {
    setOccupe(true); setErreur(null);
    try { await f(); await charger(); } catch (e) { setErreur(messageDe(e)); } finally { setOccupe(false); }
  };

  return (
    <section className="carte nouveau">
      <div className="resultat-entete">
        <h2 className="titre-section">Mes CV modèles</h2>
      </div>
      <p className="discret petit">Vos CV de base (PDF), nommés comme dans le tableau (ex. TECH-LEAD, ARCHITECTE) : l’IA part du CV conseillé pour l’adapter à chaque offre.</p>
      {etat === null && !erreur && <p className="discret">Chargement…</p>}
      {etat && (
        <div className="recherche-modeles">
          {etat.liste.length === 0 && <p className="discret">Aucun CV modèle pour l’instant.</p>}
          {etat.liste.map((m) => (
            <div key={m.nom} className="recherche-modele">
              <strong>{m.nom}</strong>
              <button type="button" className="bouton bouton-secondaire" disabled={occupe} onClick={() => void agir(async () => { const e = await saveFile(await lireModele(storage, etat.dossier!, m), `${m.nom}.pdf`); if (e) throw new Error(e); })}>Télécharger</button>
              <button type="button" className="bouton bouton-secondaire bouton-danger-texte" disabled={occupe} aria-label={`Supprimer ${m.nom}`} onClick={() => setASupprimer(m)}><IconeCorbeille /></button>
            </div>
          ))}
        </div>
      )}
      <label className={occupe ? 'bouton bouton-secondaire desactive' : 'bouton bouton-secondaire'}>
        <input type="file" accept="application/pdf,.pdf" multiple hidden disabled={occupe} onChange={(e) => {
          const fichiers = Array.from(e.target.files ?? []);
          e.target.value = '';
          void agir(async () => { for (const f of fichiers) await ajouterModele(storage, f, f.name); });
        }} />
        Ajouter un CV (PDF)
      </label>
      {occupe && <Attente texte="Un instant…" />}
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      {aSupprimer && etat?.dossier && (
        <Confirmation
          titre="Supprimer ce CV modèle ?" texte={`« ${aSupprimer.nom} » sera supprimé définitivement. Les CV déjà adaptés à partir de lui sont gardés.`}
          bouton="Supprimer" genre="danger" occupe={occupe}
          onAnnuler={() => setASupprimer(null)}
          onConfirmer={() => { const m = aSupprimer; setASupprimer(null); void agir(() => supprimerModele(storage, etat.dossier!, m)); }}
        />
      )}
    </section>
  );
}

// --- Réglages ---

function Reglages({ premier, ouvert, onChange }: { premier?: boolean; ouvert?: boolean; onChange: () => void }) {
  const [lien, setLien] = useState(tableur() ? `https://docs.google.com/spreadsheets/d/${tableur()}/edit` : '');
  const [cle, setCle] = useState(cleClaude());
  const [crit, setCrit] = useState(criteres());
  const [info, setInfo] = useState<string | null>(null);
  if (isDemoMode()) return null;
  const lienValide = !!idTableur(lien);
  const enregistrer = () => {
    changerTableur(lien);
    changerCleClaude(cle);
    changerCriteres(crit);
    setInfo('Réglages enregistrés sur cet appareil.');
    onChange();
  };
  const contenu = (
    <div className="recherche-champs">
      <label>
        <span>Lien de votre tableau de suivi (Google Sheets)</span>
        <input className="recherche-champ" type="url" placeholder="https://docs.google.com/spreadsheets/d/…" value={lien} onChange={(e) => setLien(e.target.value)} />
        <span className="discret petit">Le tableau que remplit chaque matin la tâche planifiée. Copiez son adresse depuis le navigateur.</span>
      </label>
      <label>
        <span>Clé Claude (API Anthropic)</span>
        <input className="recherche-champ" type="password" autoComplete="off" placeholder="sk-ant-…" value={cle} onChange={(e) => setCle(e.target.value)} />
        <span className="discret petit">Pour les fonctions marquées <PastilleIA />. Créez-la sur console.anthropic.com (« API Keys »). Elle reste sur cet appareil et n’est envoyée qu’à Claude.</span>
      </label>
      <label>
        <span>Critères pour « Chercher maintenant »</span>
        <textarea className="recherche-champ" placeholder="Ex. : Tech Lead ou architecte Java, Lyon ou télétravail, CDI, plus de 60 k€ ; éviter les entreprises en difficulté financière" value={crit} onChange={(e) => setCrit(e.target.value)} />
        <span className="discret petit">Les postes, lieux, salaires et ce qu’il faut éviter. Sans critères, l’IA part de votre CV modèle.</span>
      </label>
      {lien && !lienValide && <p className="message message-erreur">Ce lien n’est pas celui d’un tableau Google Sheets.</p>}
      <button type="button" className="bouton" disabled={!lienValide} onClick={enregistrer}>Enregistrer</button>
      {info && <p className="message message-succes" role="status">{info}</p>}
    </div>
  );
  if (premier) {
    return (
      <section className="carte nouveau">
        <div className="resultat-entete"><h2 className="titre-section">Pour commencer</h2></div>
        <p className="discret">Donnez le lien du tableau où la tâche planifiée range les offres : l’application y lit les offres et y note où en est chaque candidature.</p>
        {contenu}
      </section>
    );
  }
  return (
    <details className="carte nouveau" open={ouvert}>
      <summary className="titre-section">Réglages</summary>
      {contenu}
    </details>
  );
}
