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

/** Affiche la partition dans `container` (largeur adaptée à l'écran). */
export async function renderScore(container: HTMLElement, xml: string): Promise<void> {
  container.innerHTML = '';
  const osmd = new OpenSheetMusicDisplay(container, { ...BASE_OPTIONS, autoResize: false, drawingParameters: container.clientWidth < 600 ? 'compact' : 'default' });
  await osmd.load(xml);
  if (container.clientWidth < 600) osmd.zoom = 0.75;
  osmd.render();
}

/** Met en pages A4 et renvoie le PDF. */
export async function scoreToPdf(xml: string): Promise<Blob> {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-20000px;top:0;width:1100px;background:#fff';
  document.body.appendChild(host);
  try {
    const osmd = new OpenSheetMusicDisplay(host, { ...BASE_OPTIONS, autoResize: false, pageFormat: 'A4_P' });
    await osmd.load(xml);
    osmd.render();
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const svgs = Array.from(host.querySelectorAll('svg'));
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
    for (let i = 0; i < svgs.length; i++) {
      if (i > 0) pdf.addPage();
      await pdf.svg(svgs[i], { x: 0, y: 0, width: W, height: H });
    }
    return pdf.output('blob');
  } finally {
    host.remove();
  }
}
