/* Lebensscheibe als Bild teilen. */
import { APP_NAME, APP_SLUG } from '../../../app/brand';
import { tr } from '../../../i18n';
import { NIGHT } from '../../theme';
import { drawDisc, type Ring } from './Disc';

/** Lebensscheibe als Bild (1080 × 1350) teilen oder herunterladen. Gibt die Rückmeldung für die Anzeige zurück. */
export async function shareDisc(rings: Ring[], name: string, line: string): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return tr`Das Bild ließ sich nicht erstellen.`;
  const { ground, ink } = NIGHT.light;
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, 1080, 1350);
  drawDisc(ctx, 540, 530, rings, { inner: 40, outer: 430, line: ground });
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  let size = 84;
  do ctx.font = `800 ${size}px Anybody, sans-serif`;
  while (ctx.measureText(name).width > 960 && (size -= 4) > 40);
  ctx.fillText(name, 540, 1120);
  ctx.font = '500 40px Gabarito, sans-serif';
  ctx.fillText(line, 540, 1190);
  ctx.fillText(APP_NAME, 540, 1280);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) return tr`Das Bild ließ sich nicht erstellen.`;
  const file = new File([blob], `${APP_SLUG}-scheibe.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return null;
    } catch (err) {
      // Abgebrochen ist kein Fehler; alles andere fällt auf den Download zurück.
      if (err instanceof DOMException && err.name === 'AbortError') return null;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
  return tr`Bild gespeichert.`;
}
