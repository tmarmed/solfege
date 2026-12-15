import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'

// Page d'accueil propre à chaque application du socle (VITE_APPLICATION, voir src/applications.tsx) :
// titre, description, manifeste et icônes. Solfège garde sa page telle quelle ; « atelier » (par défaut) réunit toutes les applications.
const PAGES: Record<string, { nom: string; description: string; recherche: string }> = {
  atelier: {
    nom: 'Atelier',
    description: 'Atelier : toutes les applications réunies (Solfège, Balade, À retenir, Recherche de travail).',
    recherche: 'Page d’accueil qui réunit plusieurs applications : Solfège (partitions d’un morceau ou d’un chant), Balade (une photo devient un lieu en 3D) À retenir (les points à retenir d’un cours et leur usage dans les exercices) et Recherche de travail (suivi des candidatures, CV adapté à chaque offre par l’IA, préparation d’entretien).',
  },
  balade: {
    nom: 'Balade',
    description: 'Balade : transformez une photo en lieu en 3D, où l’on se déplace en marchant avec son téléphone.',
    recherche: 'Application qui transforme une photo en lieu en 3D grâce à une intelligence artificielle de profondeur. On importe ou prend une photo, puis on se promène dedans : on regarde en tournant le téléphone, on avance en marchant, et un joystick fait aller à gauche, à droite ou en arrière. Proche d’une visite façon Street View ou d’une photo 3D (Gaussian splatting).',
  },
  aretenir: {
    nom: 'À retenir',
    description: 'À retenir : photographiez un cours pour en tirer les points à retenir, puis voyez pour chaque question d’exercice quels points du cours utiliser.',
    recherche: 'Application pour les élèves : on photographie un cours, elle en tire les points à retenir (formules, théorèmes, définitions, dates, repères, chiffres). On photographie ensuite un exercice ou un examen : pour chaque question, elle montre d’abord quels points du cours utiliser, seuls ou combinés, la réponse ne venant qu’ensuite. Toutes matières (mathématiques, géographie, histoire…). La lecture des photos se fait sur l’appareil.',
  },
}

function pageApplication(application: string): Plugin {
  return {
    name: 'page-application',
    transformIndexHtml(html) {
      const page = PAGES[application]
      if (!page) return html
      return html
        .replace(/<title>[^<]*<\/title>/, `<title>${page.nom}</title>\n    <meta name="claude:search" content="${page.recherche}" />`)
        .replace(/(name="apple-mobile-web-app-title" content=")[^"]*/, `$1${page.nom}`)
        .replace(/(name="description" content=")[^"]*/, `$1${page.description}`)
        .replace('./manifest.webmanifest', `./manifest-${application}.webmanifest`)
        .replace('./favicon.svg', `./favicon-${application}.svg`)
        .replace('./apple-touch-icon.png', `./apple-touch-icon-${application}.png`)
    },
  }
}

// Chemins relatifs : le site fonctionne dans un sous-dossier (GitHub Pages).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const application = (process.env.VITE_APPLICATION ?? env.VITE_APPLICATION ?? '').trim().toLowerCase() || 'atelier'
  return {
    base: './',
    plugins: [react(), pageApplication(application)],
    worker: { format: 'es' },
    build: { chunkSizeWarningLimit: 4000 },
  }
})
