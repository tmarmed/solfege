// Page d'accueil du site qui réunit toutes les applications du socle (« Atelier ») :
// « Que voulez-vous faire ? », une carte par application. Toucher une carte ouvre l'application.

import { APPLICATIONS } from '../../applications';
import { isDemoMode } from '../auth';
import { ouvrirApplication } from '../application';
import type { IdApplication } from '../application';

export function Accueil() {
  const demo = isDemoMode();
  const liste = Object.values(APPLICATIONS);
  return (
    <div className="app">
      <header className="entete">
        <div className="entete-contenu">
          <div className="marque">
            <span className="logo" aria-hidden="true">
              <svg viewBox="0 0 64 64" width="22" height="22"><path d="M14 46 28 18h8l14 28h-8l-3-7H25l-3 7zm14-13h8l-4-9z" fill="#fff" /></svg>
            </span>
            <span className="marque-nom">Atelier</span>
            {demo && <span className="badge-demo">Mode démo</span>}
          </div>
        </div>
      </header>
      <main className="contenu">
        <section className="carte accueil">
          <h2 className="titre-section">Que voulez-vous faire ?</h2>
          <ul className="accueil-liste">
            {liste.map((a) => (
              <li key={a.id}>
                <button type="button" className="accueil-carte" onClick={() => ouvrirApplication(a.id as IdApplication)}>
                  <span className="logo" aria-hidden="true"><svg viewBox="0 0 64 64" width="22" height="22">{a.logo}</svg></span>
                  <span className="accueil-textes">
                    <strong>{a.accueil.titre}</strong>
                    <span className="discret">{a.accueil.texte}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
