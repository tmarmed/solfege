// Affichage de la partition (OpenSheetMusicDisplay) et export PDF.

import { jsPDF } from 'jspdf';
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import 'svg2pdf.js';

const BASE_OPTIONS = {
  backend: 'svg',
  autoBeam: true,
  drawTitle: true,
  drawComposer: false,
  drawPartNames: true,
  drawMetronomeMarks: true,
} as const;

/** Un titre long est écrit plus petit pour ne pas déborder de la page. */
function fitTitle(osmd: OpenSheetMusicDisplay): void {
  const len = osmd.Sheet?.TitleString?.length ?? 0;
  if (len > 34) osmd.EngravingRules.SheetTitleHeight = Math.max(1.6, (4 * 34) / len);
}

/** Affiche la partition dans `container` (largeur adaptée à l'écran). */
export async function renderScore(container: HTMLElement, xml: string): Promise<void> {
  container.innerHTML = '';
  const osmd = new OpenSheetMusicDisplay(container, { ...BASE_OPTIONS, autoResize: false, drawingParameters: container.clientWidth < 600 ? 'compact' : 'default' });
  await osmd.load(xml);
  fitTitle(osmd);
  if (container.clientWidth < 600) osmd.zoom = 0.6;
  osmd.render();
}

/** Affiche la partition mise en pages A4 (les mêmes pages que le PDF), ajustées à la largeur de l'écran. */
export async function renderPages(container: HTMLElement, xml: string): Promise<number> {
  container.innerHTML = '';
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-20000px;top:0;width:1100px;background:#fff';
  document.body.appendChild(host);
  try {
    const osmd = new OpenSheetMusicDisplay(host, { ...BASE_OPTIONS, autoResize: false, pageFormat: 'A4_P' });
    await osmd.load(xml);
    fitTitle(osmd);
    osmd.render();
    const svgs = Array.from(host.querySelectorAll('svg'));
    svgs.forEach((svg, i) => {
      const w = parseFloat(svg.getAttribute('width') ?? '0'), h = parseFloat(svg.getAttribute('height') ?? '0');
      if (!svg.getAttribute('viewBox') && w && h) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.style.cssText = 'display:block;width:100%;height:auto;background:#fff';
      const page = document.createElement('div');
      page.className = 'page-pdf';
      page.setAttribute('aria-label', `Page ${i + 1} sur ${svgs.length}`);
      page.appendChild(svg);
      container.appendChild(page);
    });
    return svgs.length;
  } finally {
    host.remove();
  }
}

/** Met en pages A4 et renvoie le PDF. */
export async function scoreToPdf(xml: string): Promise<Blob> {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-20000px;top:0;width:1100px;background:#fff';
  document.body.appendChild(host);
  try {
    const osmd = new OpenSheetMusicDisplay(host, { ...BASE_OPTIONS, autoResize: false, pageFormat: 'A4_P' });
    await osmd.load(xml);
    fitTitle(osmd);
    osmd.render();
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const svgs = Array.from(host.querySelectorAll('svg'));
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
    for (let i = 0; i < svgs.length; i++) {
      // Le texte du tempo (« = 116 ») est en points avec espaces préservés : svg2pdf ne l'écrit pas tel quel.
      svgs[i].querySelectorAll('text').forEach((t) => {
        const size = t.getAttribute('font-size') ?? '';
        if (size.endsWith('pt')) t.setAttribute('font-size', `${(parseFloat(size) * 4) / 3}px`);
        if (t.hasAttribute('xml:space')) { t.removeAttribute('xml:space'); t.textContent = (t.textContent ?? '').replace(/^ +/, '\u00a0'); }
        if (t.getAttribute('font-family') === 'times') t.setAttribute('font-family', 'Times New Roman');
      });
      if (i > 0) pdf.addPage();
      await pdf.svg(svgs[i], { x: 0, y: 0, width: W, height: H });
    }
    return pdf.output('blob');
  } finally {
    host.remove();
  }
}
