// « Mon compte » (roue ⚙︎ en haut à droite), commun à toutes les applications, dans le style des réglages
// de Président : le compte Google, les IA (clés gardées sur l'appareil, ajout d'une IA) et l'IA utilisée
// par chaque application du socle.

import { useEffect, useState } from 'react';
import { APPLICATIONS } from '../../applications';
import { APPLICATION, ATELIER } from '../application';
import type { Application } from '../application';
import { ajouterIA, changerCleIA, choisirIA, cleIA, iaDeApplication, retirerIA, surChangementIA, toutesLesIA } from '../ia/reglages';
import type { IA } from '../ia/reglages';
import { testerIA } from '../ia/appel';
import type { UserInfo } from '../types';
import { EnteteFenetre, Fenetre } from './Fenetre';
import { TitreSection } from './President';

interface Props {
  utilisateur: UserInfo | null;
  demo: boolean;
  onFermer: () => void;
  onDeconnecter: () => void;
  onQuitterDemo?: () => void;
}

const ICONES: Record<string, string> = { claude: '🟠', deepseek: '🔵', gemini: '🟢' };

/** Applications qui se servent d'une IA : toutes dans l'Atelier, sinon celle qui est ouverte. */
const APPS_AVEC_IA = (ATELIER ? (Object.values(APPLICATIONS) as Application[]) : [APPLICATION]).filter((a) => a.ia);

function LigneIA({ ia, onChange }: { ia: IA; onChange: () => void }) {
  const [ouverte, setOuverte] = useState(false);
  const [cle, setCle] = useState('');
  const aCle = !!cleIA(ia.id);
  return (
    <div className="ligne-president ligne-ia">
      <span className="ligne-president-icone" aria-hidden="true">{ICONES[ia.id] ?? '🤖'}</span>
      <div className="ligne-president-textes">
        <strong>{ia.nom}</strong>
        <span>{ia.detail}</span>
        {ouverte && (
          <div className="ligne-ia-cle">
            <input className="champ-president" type="password" autoComplete="off" aria-label={`Clé ${ia.nom}`} placeholder={aCle ? 'Nouvelle clé' : `Clé ${ia.nom}`} value={cle} onChange={(e) => setCle(e.target.value)} />
            <div className="ligne-ia-boutons">
              <button type="button" className="bouton" disabled={!cle.trim()} onClick={() => { changerCleIA(ia.id, cle); setCle(''); setOuverte(false); onChange(); }}>Enregistrer</button>
              {aCle && <button type="button" className="bouton bouton-secondaire" onClick={() => { changerCleIA(ia.id, ''); setOuverte(false); onChange(); }}>Effacer la clé</button>}
              {ia.ajoutee && <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => { retirerIA(ia.id); onChange(); }}>Retirer cette IA</button>}
            </div>
          </div>
        )}
      </div>
      <button type="button" className={aCle ? 'etat-ok etat-bouton' : 'etat-attente etat-bouton'} aria-expanded={ouverte} onClick={() => setOuverte((v) => !v)}>
        {aCle ? 'Clé OK' : 'Ajouter la clé'}
      </button>
    </div>
  );
}

function AjoutIA({ onFini }: { onFini: () => void }) {
  const [champs, setChamps] = useState({ nom: '', adresse: '', modele: '', photos: false });
  const [cle, setCle] = useState('');
  const [etat, setEtat] = useState<{ enCours: boolean; erreur: string | null }>({ enCours: false, erreur: null });
  const pret = champs.nom.trim() && /^https?:\/\//.test(champs.adresse.trim()) && champs.modele.trim() && cle.trim();
  const ajouter = async () => {
    setEtat({ enCours: true, erreur: null });
    const ia = ajouterIA(champs, cle);
    try {
      await testerIA(ia);
      onFini();
    } catch (e) {
      retirerIA(ia.id);
      setEtat({ enCours: false, erreur: e instanceof Error ? e.message : String(e) });
    }
  };
  const champ = (cleChamp: 'nom' | 'adresse' | 'modele', libelle: string, exemple: string) => (
    <label className="etiquette-president">{libelle}
      <input className="champ-president" placeholder={exemple} value={champs[cleChamp]} onChange={(e) => setChamps({ ...champs, [cleChamp]: e.target.value })} />
    </label>
  );
  return (
    <div className="ajout-ia">
      {champ('nom', 'Nom', 'Ex. : Mistral')}
      {champ('adresse', 'Adresse du service', 'https://api.mistral.ai/v1')}
      {champ('modele', 'Modèle', 'mistral-large-latest')}
      <label className="etiquette-president">Clé (gardée sur ce téléphone)
        <input className="champ-president" type="password" autoComplete="off" value={cle} onChange={(e) => setCle(e.target.value)} />
      </label>
      <label className="case-president"><input type="checkbox" checked={champs.photos} onChange={(e) => setChamps({ ...champs, photos: e.target.checked })} /> Elle lit les photos</label>
      {etat.erreur && <p className="message message-erreur" role="alert">{etat.erreur}</p>}
      <button type="button" className="bouton" disabled={!pret || etat.enCours} onClick={() => void ajouter()}>{etat.enCours ? 'Essai en cours…' : 'Tester et ajouter'}</button>
    </div>
  );
}

export function MonCompte({ utilisateur, demo, onFermer, onDeconnecter, onQuitterDemo }: Props) {
  const [, setTour] = useState(0);
  const rafraichir = () => setTour((t) => t + 1);
  useEffect(() => surChangementIA(rafraichir), []);
  const [ajout, setAjout] = useState(false);
  const ias = toutesLesIA();

  return (
    <Fenetre libelle="Mon compte" onFermer={onFermer} feuille>
      <EnteteFenetre titre="Mon compte" onFermer={onFermer} />
      <div className="fenetre-corps mon-compte">
        <div className="liste-president">
          <div className="ligne-president">
            {utilisateur?.photo ? <img className="avatar" src={utilisateur.photo} alt="" referrerPolicy="no-referrer" /> : <span className="avatar avatar-lettre" aria-hidden="true">{(utilisateur?.nom ?? 'D').charAt(0).toUpperCase()}</span>}
            <div className="ligne-president-textes">
              <strong>{utilisateur?.nom ?? 'Mode démo'}</strong>
              <span>{utilisateur ? utilisateur.email : 'Rien n’est envoyé à Google'}</span>
            </div>
            {utilisateur && <button type="button" className="lien" onClick={onDeconnecter}>Se déconnecter</button>}
            {demo && onQuitterDemo && <button type="button" className="lien" onClick={onQuitterDemo}>Quitter la démo</button>}
          </div>
        </div>

        <TitreSection>Mes IA</TitreSection>
        <div className="liste-president">
          {ias.map((ia) => <LigneIA key={ia.id} ia={ia} onChange={rafraichir} />)}
          <button type="button" className="lien ligne-ajout" aria-expanded={ajout} onClick={() => setAjout((v) => !v)}>+ Ajouter une IA</button>
        </div>
        {ajout && <AjoutIA onFini={() => { setAjout(false); rafraichir(); }} />}

        {APPS_AVEC_IA.length > 0 && (
          <>
            <TitreSection>IA par application</TitreSection>
            <div className="liste-president">
              {APPS_AVEC_IA.map((a) => (
                <label key={a.id} className="ligne-president">
                  <span className="ligne-president-textes"><strong>{a.nom}</strong></span>
                  <select className="champ-president champ-court" aria-label={`IA de ${a.nom}`} value={iaDeApplication(a.id).id} onChange={(e) => choisirIA(a.id, e.target.value)}>
                    {ias.map((ia) => <option key={ia.id} value={ia.id}>{ia.nom}{cleIA(ia.id) ? '' : ' (sans clé)'}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </>
        )}
        <p className="discret petit">Réglage commun à toutes les applications. Les clés restent sur ce téléphone : elles ne sont envoyées qu’à l’IA concernée, jamais au tableur Google.{demo ? ' En mode démo, les réponses de l’IA sont des exemples préparés : aucune clé n’est utilisée.' : ''}</p>
      </div>
    </Fenetre>
  );
}
