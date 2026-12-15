// Recherche de travail — mode démo : des offres inventées, gardées dans ce navigateur, et les réponses
// de l'IA préparées à l'avance (aucune clé Claude, aucun envoi).

import { DECISION, aujourdhui, titreOffre } from './offres';
import type { ChampEcrit, Offre, SourceOffres } from './offres';
import type { CvAdapte, Preparation, OffreLue, OffreTrouvee } from './ia';

const CLE = 'recherche-demo.offres';

function offre(n: number, o: Partial<Offre>): Offre {
  const base: Offre = {
    id: '', onglet: 'Client direct', ligne: n + 1, date: '', entreprise: '', clientFinal: '', secteur: '', poste: '', lieu: '', teletravail: '',
    source: 'Exemple', lien: '', note: '', cvRecommande: '', decision: DECISION.aDecider, dateEnvoi: '', relance1: '', relance2: '',
    reponse: '', entretien: '', commentaires: '',
  };
  const r = { ...base, ...o };
  r.id = `${r.onglet}|exemple-${n}`;
  return r;
}

const EXEMPLES: Offre[] = [
  offre(1, { date: '14/12/2026', entreprise: 'Atelier Nuage', secteur: 'Logiciel', poste: 'Tech Lead Java', lieu: 'Lyon', teletravail: '2 jours par semaine', note: '17', cvRecommande: 'TECH-LEAD', commentaires: 'Équipe de 6, Spring Boot, Kafka.' }),
  offre(2, { date: '14/12/2026', entreprise: 'Transports Horizon', secteur: 'Mobilité', poste: 'Architecte logiciel', lieu: 'Nantes', teletravail: 'Hybride', note: '15', cvRecommande: 'ARCHITECTE' }),
  offre(3, { onglet: 'ESN', date: '13/12/2026', entreprise: 'Conseil Delta', clientFinal: 'Assureur', poste: 'Développeur Java senior', lieu: 'Paris', teletravail: '3 jours', note: '13', cvRecommande: 'DEV-SENIOR' }),
  offre(4, { date: '10/12/2026', entreprise: 'Éditions Boréal', secteur: 'Édition', poste: 'Lead développeur', lieu: 'Paris', note: '16', cvRecommande: 'TECH-LEAD', decision: DECISION.retenue }),
  offre(5, { date: '02/12/2026', entreprise: 'Santé Plus', secteur: 'Santé', poste: 'Responsable d’équipe de développement', lieu: 'Lille', note: '16', cvRecommande: 'CHEF-GROUPE', decision: DECISION.envoye, dateEnvoi: '04/12/2026', relance1: '11/12/2026' }),
  offre(6, { date: '25/11/2026', entreprise: 'Banque Verte', secteur: 'Banque de détail', poste: 'Tech Lead Java / Angular', lieu: 'Paris', note: '18', cvRecommande: 'TECH-LEAD', decision: DECISION.entretien, dateEnvoi: '26/11/2026', entretien: '18/12/2026' }),
  offre(7, { date: '12/11/2026', entreprise: 'Studio Pixel', secteur: 'Jeu vidéo', poste: 'Architecte back-end', lieu: 'Bordeaux', note: '14', decision: DECISION.refus, dateEnvoi: '13/11/2026', reponse: 'Refus (01/12/2026)' }),
];

function lire(): Offre[] {
  try { const t = localStorage.getItem(CLE); if (t) return JSON.parse(t) as Offre[]; } catch { /* repli */ }
  return EXEMPLES.map((o) => ({ ...o }));
}
function garder(l: Offre[]) { try { localStorage.setItem(CLE, JSON.stringify(l)); } catch { /* mémoire seule */ } }

export class OffresDemo implements SourceOffres {
  async lister() { await pause(200); return lire(); }
  async ecrire(o: Offre, champs: Partial<Record<ChampEcrit, string>>) {
    const l = lire();
    const i = l.findIndex((x) => x.id === o.id);
    if (i < 0) throw new Error('Offre introuvable.');
    l[i] = { ...l[i], ...champs };
    garder(l);
    return l[i];
  }
  async ajouter(nouvelle: Partial<Offre>, genre: 'client' | 'esn') {
    const l = lire();
    const n = l.length + 1;
    l.unshift(offre(100 + n, { ...nouvelle, onglet: genre === 'esn' ? 'ESN' : 'Client direct', date: aujourdhui(), source: nouvelle.source || 'Ajout manuel', decision: DECISION.aDecider }));
    garder(l);
  }
}

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Réponses préparées de l'IA (mode démo) ---

export function offreLueDemo(lien: string, texte: string): OffreLue {
  return {
    entreprise: 'Société Exemple', secteur: 'Services numériques', poste: 'Tech Lead Java', lieu: 'Rennes', teletravail: '2 jours par semaine',
    esn: false, clientFinal: '', note: 15, cvRecommande: 'TECH-LEAD', commentaire: 'Offre d’exemple (mode démo) : Java 21, Spring, encadrement de 4 personnes.',
    texte: texte || `Offre d’exemple lue depuis ${lien || 'le texte collé'} : Tech Lead Java, Spring Boot, Kafka, encadrement d’une équipe de 4 développeurs, revues de code, architecture.`,
  };
}

/** « Chercher maintenant » en démo : trois offres inventées, dont une déjà dans le tableau (Atelier Nuage). */
export function offresTrouveesDemo(): OffreTrouvee[] {
  const o = (x: Partial<OffreTrouvee>): OffreTrouvee => ({
    entreprise: '', secteur: '', poste: '', lieu: '', teletravail: '', esn: false, clientFinal: '', note: 14, cvRecommande: 'TECH-LEAD', commentaire: '', lien: '', site: 'Exemple', ...x,
  });
  return [
    o({ entreprise: 'Atelier Nuage', secteur: 'Logiciel', poste: 'Tech Lead Java', lieu: 'Lyon', lien: 'https://exemple.fr/offres/atelier-nuage-tech-lead', commentaire: 'Déjà connue : ne doit pas être ajoutée deux fois.' }),
    o({ entreprise: 'Logistique Alizé', secteur: 'Transport', poste: 'Responsable technique Java', lieu: 'Marseille', teletravail: '2 jours', note: 16, lien: 'https://exemple.fr/offres/alize-responsable-technique', commentaire: 'Offre d’exemple (mode démo) : équipe de 5, Java 21, AWS.' }),
    o({ entreprise: 'Groupe Cèdre', clientFinal: 'Mutuelle', esn: true, secteur: 'Assurance', poste: 'Architecte Java', lieu: 'Toulouse', teletravail: 'Hybride', note: 15, cvRecommande: 'ARCHITECTE', lien: 'https://exemple.fr/offres/cedre-architecte', commentaire: 'Offre d’exemple (mode démo) : micro-services, Kafka.' }),
  ];
}

export const CV_EXEMPLE: CvAdapte = {
  nom: 'Camille Martin',
  titre: 'Tech Lead Java',
  contact: 'camille.martin@exemple.fr · 06 00 00 00 00 · Lyon',
  profil: 'Tech Lead Java avec 12 ans d’expérience : conception d’architectures, encadrement d’équipes et livraison de services critiques.',
  experiences: [
    { id: 'e1', poste: 'Tech Lead', entreprise: 'Entreprise A', periode: '2020 – aujourd’hui', points: ['Encadrement d’une équipe de 6 développeurs', 'Architecture de micro-services Spring Boot', 'Mise en place de l’intégration continue'], ajouts: [], pourquoi: '' },
    { id: 'e2', poste: 'Développeur Java senior', entreprise: 'Entreprise B', periode: '2015 – 2020', points: ['Développement d’une plateforme de paiement', 'Optimisation des performances (temps de réponse divisé par 3)'], ajouts: [], pourquoi: '' },
    { id: 'e3', poste: 'Développeur Java', entreprise: 'Entreprise C', periode: '2012 – 2015', points: ['Applications web Java EE', 'Tests automatisés'], ajouts: [], pourquoi: '' },
  ],
  competences: ['Java 21', 'Spring Boot', 'Kafka', 'PostgreSQL', 'Docker', 'Kubernetes'],
  formation: ['Diplôme d’ingénieur en informatique'],
  langues: ['Anglais professionnel'],
};

export function cvAdapteDemo(base: CvAdapte, offreTitre: string, demande?: { section: string; texte: string }): CvAdapte {
  const cv: CvAdapte = JSON.parse(JSON.stringify(base));
  if (!demande) {
    cv.profil = `${cv.profil} Motivé par le poste de ${offreTitre}.`;
    const ajout1 = 'Mise en place d’échanges par événements avec Kafka (12 services)';
    const ajout2 = 'Accompagnement de 3 développeurs juniors (revues de code, binômes)';
    cv.experiences[0] = { ...cv.experiences[0], points: [...cv.experiences[0].points, ajout1, ajout2], ajouts: [ajout1, ajout2], pourquoi: 'L’offre demande Kafka et de l’encadrement : ces deux points étaient dans votre expérience, ils sont mis en avant.' };
    const ajout3 = 'Supervision et alertes de production (astreintes)';
    cv.experiences[1] = { ...cv.experiences[1], points: [...cv.experiences[1].points, ajout3], ajouts: [ajout3], pourquoi: 'L’offre parle de services critiques : la production est mise en avant.' };
    cv.experiences[2] = { ...cv.experiences[2], ajouts: [], pourquoi: 'Rien à ajouter : expérience ancienne, gardée telle quelle.' };
    return cv;
  }
  const e = cv.experiences.find((x) => x.id === demande.section);
  if (e) {
    const ajout = `Point reformulé à votre demande : « ${demande.texte.slice(0, 80)} »`;
    e.points = [...e.points.filter((p) => !e.ajouts.includes(p)), ajout];
    e.ajouts = [ajout];
    e.pourquoi = 'Modifié selon votre demande.';
  } else {
    cv.profil = `${base.profil} (${demande.texte.slice(0, 80)})`;
  }
  return cv;
}

export function preparationDemo(o: Pick<Offre, 'poste' | 'entreprise'>): Preparation {
  return {
    aRetenir: [
      { titre: 'L’entreprise', points: [`${o.entreprise} : relire son site, ses produits et ses dernières actualités.`, 'Préparer une question sur l’organisation de l’équipe.'] },
      { titre: 'Le poste', points: [`${titreOffre(o)} : encadrement, architecture, qualité du code.`, 'Mettre en avant les résultats chiffrés (temps de réponse divisé par 3).'] },
      { titre: 'Vos atouts', points: ['12 ans de Java, dont 5 en tant que Tech Lead.', 'Expérience Kafka et micro-services.'] },
    ],
    exercices: [
      { question: 'Présentez-vous en deux minutes.', type: 'comportemental', reponse: 'Parcours en trois temps : développeur, senior, Tech Lead ; finir sur ce qui vous attire dans ce poste.' },
      { question: 'Comment garantir l’ordre des messages dans Kafka ?', type: 'technique', reponse: 'L’ordre n’est garanti qu’à l’intérieur d’une partition : utiliser une clé de message (ex. identifiant client) pour envoyer les messages liés dans la même partition.' },
      { question: 'Un développeur de l’équipe livre souvent en retard. Que faites-vous ?', type: 'comportemental', reponse: 'Entretien individuel pour comprendre la cause, découper les tâches, binômes, points réguliers ; exemple concret vécu.' },
    ],
  };
}
