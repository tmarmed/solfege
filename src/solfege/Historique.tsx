// Onglet « Historique » : liste des chansons analysées, avec leurs partitions.

import { useCallback, useState } from 'react';
import { STATUS_LABEL } from '../socle/types';
import type { PropsEcranHistorique } from '../socle/application';
import { EnteteCarte, ListeHistorique, formatDate, useHistorique } from '../socle/ui/Historique';
import type { SongRecord, SongStorage } from '../socle/types';
import { derniereVersion, fichiersDeVersion, texteSuppressionPiece, versionAffichee, versionsDe } from '../socle/versions';
import { Confirmation } from '../socle/ui/Confirmation';
import { BoutonRefaire } from '../socle/ui/Actions';
import { FenetreModification } from './FenetreModification';
import type { ActionFiche } from './FenetreModification';
import { InfosMorceau, Libelle, LigneEcoute, ListeFichiers, elementsInfos } from '../socle/ui/Fichiers';
import { IconeCorbeille, IconeCrayon, IconeMicro } from '../socle/ui/Icones';

export type PropsHistorique = PropsEcranHistorique;

function messageDe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Texte à copier pour signaler une erreur : le message et le contexte utile. */
function rapportErreur(chanson: SongRecord): string {
  return [
    `Erreur Solfège : ${chanson.erreur || 'L’analyse a échoué.'}`,
    `Morceau : ${chanson.titre}`,
    `Date : ${new Date(chanson.date).toLocaleString('fr-FR')}`,
    chanson.dureeSecondes !== undefined ? `Durée : ${chanson.dureeSecondes} s` : '',
    `Fichiers : ${chanson.fichiers.map((f) => f.name).join(', ') || 'aucun'}`,
    `Navigateur : ${navigator.userAgent}`,
    `Adresse : ${window.location.origin}`,
  ].filter(Boolean).join('\n');
}

export function Historique({ storage, refreshKey, actif = true, onOuvertureFiche }: PropsHistorique) {
  const [fenetre, setFenetre] = useState<{ chanson: SongRecord; action: ActionFiche } | null>(null);
  const ouvrir = (chanson: SongRecord, action: ActionFiche) => { onOuvertureFiche?.(chanson.id); setFenetre({ chanson, action }); };
  const etat = useHistorique(storage, refreshKey, actif, (c) => c.statut === 'analyse');
  const { charger } = etat;

  const supprimer = async (id: string) => {
    await storage.deleteSong(id);
    etat.retirer(id);
  };

  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><path fill="currentColor" d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" /></svg>,
        titre: 'Aucune chanson pour l’instant',
        texte: 'Importez un fichier audio dans l’onglet « Nouveau » : ses partitions apparaîtront ici.',
      }}
    >
      {etat.elements?.map((chanson) => <Carte key={chanson.id} chanson={chanson} storage={storage} onSupprimer={supprimer} onOuvrir={ouvrir} />)}
      {fenetre && (
        <FenetreModification
          storage={storage}
          chanson={fenetre.chanson}
          action={fenetre.action}
          onFermer={() => { setFenetre(null); void charger(true); }}
          onChange={() => void charger(true)}
        />
      )}
    </ListeHistorique>
  );
}

interface PropsCarte {
  chanson: SongRecord;
  storage: SongStorage;
  onSupprimer: (id: string) => Promise<void>;
  /** Ouvre l'écran de modification (modifier, réenregistrer, ou relancer une analyse en erreur). */
  onOuvrir: (chanson: SongRecord, action: ActionFiche) => void;
}

function Carte({ chanson, storage, onSupprimer, onOuvrir }: PropsCarte) {
  const [copie, setCopie] = useState<'non' | 'ok' | 'manuel'>('non');
  const [confirmation, setConfirmation] = useState(false);
  const [suppression, setSuppression] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // L'Historique montre la dernière version qui a des partitions : une version ratée ne cache pas les bonnes.
  const versions = versionsDe(chanson);
  const derniere = derniereVersion(chanson);
  const affichee = versionAffichee(chanson);
  const derniereRatee = chanson.statut === 'erreur' && affichee.numero !== derniere.numero;
  const fichiers = fichiersDeVersion(chanson, affichee.numero);
  const audio = fichiers.find((f) => f.kind === 'audio');
  const relancable = fichiersDeVersion(chanson, derniere.numero).some((f) => f.kind === 'audio');
  const instruments = derniereRatee ? affichee.instruments ?? chanson.instruments : chanson.instruments;
  // Plusieurs versions : le morceau attend qu'on en choisisse une (« Finaliser avec cette version »).
  const aFinaliser = chanson.statut === 'termine' && versions.length > 1;

  const vue = derniereRatee ? affichee : chanson;

  const confirmer = async () => {
    setSuppression(true);
    setErreur(null);
    try {
      await onSupprimer(chanson.id);
    } catch (e) {
      setErreur(messageDe(e));
      setSuppression(false);
      setConfirmation(false);
    }
  };
  const fermerConfirmation = useCallback(() => setConfirmation(false), []);
  const occupee = chanson.statut === 'analyse';

  return (
    <article className="carte chanson">
      <EnteteCarte
        titre={chanson.titre}
        sousTitre={<>
          {formatDate(chanson.date)}
          {versions.length > 1 && ` · ${versions.length} versions (affichée : ${derniereRatee ? `la version ${versions.indexOf(versions.find((v) => v.numero === affichee.numero)!) + 1}, la dernière réussie` : 'la dernière'})`}
        </>}
        statut={aFinaliser ? 'afinaliser' : chanson.statut}
        libelle={aFinaliser ? `À finaliser · ${versions.length} versions` : STATUS_LABEL[chanson.statut]}
        roue={chanson.statut === 'analyse'}
      />

      {chanson.statut === 'analyse' && chanson.etape && <p className="etape">{chanson.etape}</p>}
      {chanson.statut === 'erreur' && (
        <div className="erreur-bloc">
          <p className="message message-erreur">
            {derniereRatee && <strong>La version {versions.length} a échoué : relancez-la, ou supprimez-la avec « Modifier ». Les partitions ci-dessous sont celles de la dernière version réussie.{'\n'}</strong>}
            {chanson.erreur || 'L’analyse a échoué.'}
          </p>
          <div className="erreur-actions">
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => {
                const texte = rapportErreur(chanson);
                const repli = () => setCopie('manuel');
                if (navigator.clipboard?.writeText) navigator.clipboard.writeText(texte).then(() => setCopie('ok'), repli);
                else repli();
              }}
            >
              {copie === 'ok' ? '✓ Erreur copiée' : 'Copier l’erreur'}
            </button>
            {relancable && (
              <button type="button" className="bouton" onClick={() => onOuvrir(chanson, 'relancer')}>
                ↻ Relancer l’analyse
              </button>
            )}
          </div>
          {copie === 'manuel' && (
            <>
              <p className="discret petit">La copie automatique n’est pas permise ici : sélectionnez le texte ci-dessous et copiez-le.</p>
              <textarea className="erreur-texte" readOnly value={rapportErreur(chanson)} onFocus={(e) => e.currentTarget.select()} />
            </>
          )}
        </div>
      )}

      <InfosMorceau elements={elementsInfos(vue)} instruments={instruments} />

      <ListeFichiers storage={storage} songId={chanson.id} titre={chanson.titre} fichiers={fichiers} instruments={instruments} onErreur={setErreur} />

      <LigneEcoute storage={storage} songId={chanson.id} titre={chanson.titre} audio={audio} dossierUrl={chanson.dossierUrl} onErreur={setErreur} />

      {erreur && (
        <p className="message message-erreur" role="alert">
          {erreur}
        </p>
      )}

      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire" onClick={() => onOuvrir(chanson, 'modifier')} disabled={occupee}>
          <IconeCrayon /><Libelle long="Modifier" court="Modifier" />
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => onOuvrir(chanson, 'reenregistrer')} disabled={occupee}>
          <IconeMicro /><Libelle long="Réenregistrer" court="Réenregistrer" />
        </button>
        <BoutonRefaire libelle="Refaire l’analyse" onRefaire={() => onOuvrir(chanson, 'refaire')} disabled={occupee || !relancable} />
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmation(true)} aria-label="Supprimer la pièce">
          <IconeCorbeille /><Libelle long="Supprimer la pièce" court="Supprimer" />
        </button>
      </footer>
      {confirmation && (
        <Confirmation
          titre="Supprimer cette pièce ?"
          texte={texteSuppressionPiece(chanson.titre, versions.length)}
          bouton="Supprimer la pièce"
          genre="danger"
          occupe={suppression}
          onConfirmer={() => void confirmer()}
          onAnnuler={fermerConfirmation}
        />
      )}
    </article>
  );
}
