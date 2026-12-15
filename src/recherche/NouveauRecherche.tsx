// Recherche de travail — onglet « Nouveau » :
//   1. « À trier » : les offres que la tâche planifiée a mises dans le tableau (Décision « À décider ») :
//      Retenir (elle passe dans le Suivi, étape CV), Voir l'offre, Écarter ;
//   2. « Ajouter une offre » : un lien ou un texte, lu par l'IA, ajouté au tableau ;
//   3. « Mes CV modèles » (PDF) ; 4. « Réglages » : lien du tableau, clé Claude.

import { useCallback, useEffect, useState } from 'react';
import type { PropsEcranNouveau } from '../socle/application';
import { isDemoMode } from '../socle/auth';
import { saveFile } from '../socle/navigateur/save';
import type { SongRecord, SongStorage } from '../socle/types';
import { Confirmation } from '../socle/ui/Confirmation';
import { EnteteCarte } from '../socle/ui/Historique';
import { IconeCorbeille } from '../socle/ui/Icones';
import { ErreurCopiable } from '../socle/ui/Travail';
import { Attente, InfosOffre, LienOffre, PastilleIA, messageDe, sousTitreOffre } from './Commun';
import { ajouterModele, enregistrerOffre, lireModele, modeles, supprimerModele } from './dossiers';
import type { Modele } from './dossiers';
import { lireOffre } from './ia';
import type { OffreLue } from './ia';
import { DECISION, E, estEcartee, etapeDe, statutDe } from './offres';
import type { Offre } from './offres';
import { changerCleClaude, changerTableur, cleClaude, idTableur, tableur } from './reglages';
import { sourceOffres } from './source';

export function NouveauRecherche({ storage, onSongChanged, onVoirHistorique }: PropsEcranNouveau) {
  const [version, setVersion] = useState(0);
  const source = sourceOffres();
  const reglagesFaits = isDemoMode() || (!!tableur() && !!cleClaude());
  // `version` : relit la source après un changement de réglages.
  void version;
  return (
    <>
      {!source && <Reglages premier onChange={() => setVersion((v) => v + 1)} />}
      {source && <ATrier storage={storage} onChange={onSongChanged} onVoirSuivi={onVoirHistorique} />}
      {source && <AjoutOffre storage={storage} onAjout={onSongChanged} />}
      <CvModeles storage={storage} />
      {source && <Reglages ouvert={!reglagesFaits} onChange={() => { setVersion((v) => v + 1); onSongChanged(); }} />}
    </>
  );
}

// --- À trier ---

function ATrier({ storage, onChange, onVoirSuivi }: { storage: SongStorage; onChange: () => void; onVoirSuivi?: () => void }) {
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
  void storage;

  return (
    <section className="historique">
      <div className="titre-section">
        <h2>À trier</h2>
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
          <p className="discret">Les nouvelles offres trouvées chaque matin par la tâche planifiée apparaîtront ici.</p>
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

// --- Ajouter une offre ---

function AjoutOffre({ storage, onAjout }: { storage: SongStorage; onAjout: () => void }) {
  const [lien, setLien] = useState('');
  const [texte, setTexte] = useState('');
  const [lue, setLue] = useState<OffreLue | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const lire = async () => {
    setOccupe('L’IA lit l’offre…'); setErreur(null); setInfo(null);
    try {
      const m = await modeles(storage);
      const pdfs = await Promise.all(m.liste.map(async (x) => ({ nom: x.nom, pdf: await lireModele(storage, m.dossier!, x) })));
      setLue(await lireOffre(lien.trim(), texte, pdfs));
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setOccupe(null);
    }
  };

  const ajouter = async () => {
    if (!lue) return;
    setOccupe('Ajout dans le tableau de suivi…'); setErreur(null);
    try {
      const source = sourceOffres()!;
      const champs: Partial<Offre> = {
        entreprise: lue.entreprise, secteur: lue.secteur, clientFinal: lue.clientFinal, poste: lue.poste, lieu: lue.lieu, teletravail: lue.teletravail,
        lien: lien.trim(), note: lue.note ? String(lue.note) : '', cvRecommande: lue.cvRecommande, commentaires: lue.commentaire,
      };
      await source.ajouter(champs, lue.esn ? 'esn' : 'client');
      // Le texte lu est gardé avec l'offre : l'adaptation du CV n'aura pas à relire la page.
      const relue = (await source.lister()).find((o) => o.poste === lue.poste && o.entreprise === lue.entreprise && etapeDe(o) === E.offre);
      if (relue) await enregistrerOffre(storage, relue, { lien: lien.trim(), texte: lue.texte });
      setInfo(`« ${lue.poste} » est ajoutée au tableau, dans « À trier ».`);
      setLue(null); setLien(''); setTexte('');
      onAjout();
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setOccupe(null);
    }
  };

  const champ = (k: keyof OffreLue, titre: string) => (
    <label key={k}>
      <span className="discret petit">{titre}</span>
      <input className="recherche-champ" value={String(lue?.[k] ?? '')} onChange={(e) => setLue(lue && { ...lue, [k]: k === 'note' ? Number(e.target.value) || 0 : e.target.value })} />
    </label>
  );

  return (
    <section className="carte nouveau">
      <div className="resultat-entete">
        <h2 className="titre-section">Ajouter une offre</h2>
      </div>
      {!lue ? (
        <div className="recherche-champs">
          <p className="discret petit">Une offre vue ailleurs : donnez son lien (ou collez son texte), l’IA la lit et remplit sa ligne du tableau.</p>
          <label>
            <span className="discret petit">Lien de l’offre</span>
            <input className="recherche-champ" type="url" inputMode="url" placeholder="https://…" value={lien} onChange={(e) => setLien(e.target.value)} />
          </label>
          <label>
            <span className="discret petit">ou texte de l’offre</span>
            <textarea className="recherche-champ" value={texte} onChange={(e) => setTexte(e.target.value)} />
          </label>
          <button type="button" className="bouton bouton-explorer" disabled={!!occupe || (!lien.trim() && !texte.trim())} onClick={() => void lire()}>Lire l’offre <PastilleIA /></button>
        </div>
      ) : (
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
      {info && <p className="message message-succes" role="status">{info}</p>}
      {erreur && <ErreurCopiable texte={erreur} onRelancer={() => void (lue ? ajouter() : lire())} />}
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
  const [info, setInfo] = useState<string | null>(null);
  if (isDemoMode()) return null;
  const lienValide = !!idTableur(lien);
  const enregistrer = () => {
    changerTableur(lien);
    changerCleClaude(cle);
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
