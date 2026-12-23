/** Nur in der App-Hülle für iOS und Android: Spielstände doppelt sichern, Zurück-Taste, Dateien teilen. */
const PREFIXES = ['boltdrive.', 'bytelife.'];

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

export function isNative(): boolean {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor?.isNativePlatform?.() === true;
}

const localKeys = () => Object.keys(localStorage).filter((k) => PREFIXES.some((p) => k.startsWith(p)));

/**
 * Das System darf den Browser-Speicher einer App leeren, die Preferences nicht. Deshalb liegt dort eine Kopie.
 * Vor dem Start der App aufrufen: Fehlt etwas im Browser-Speicher, kommt es zurück und die Seite lädt einmal neu.
 */
export async function startNative(): Promise<void> {
  const [{ Preferences }, { App }] = await Promise.all([import('@capacitor/preferences'), import('@capacitor/app')]);
  const saved = new Map<string, string>();
  const { keys } = await Preferences.keys();
  for (const key of keys.filter((k) => PREFIXES.some((p) => k.startsWith(p)))) {
    const { value } = await Preferences.get({ key });
    if (value !== null) saved.set(key, value);
  }
  // Nur ein ganz leerer Speicher wurde geleert. Einzelne fehlende Schlüssel hat das Spiel selbst gelöscht.
  if (saved.size > 0 && localKeys().length === 0) {
    for (const [key, value] of saved) localStorage.setItem(key, value);
    location.reload();
    return new Promise(() => {});
  }

  const mirror = async () => {
    const now = localKeys();
    if (now.length === 0) return;
    for (const key of now) {
      const value = localStorage.getItem(key);
      if (value === null || saved.get(key) === value) continue;
      saved.set(key, value);
      await Preferences.set({ key, value });
    }
    for (const key of [...saved.keys()].filter((k) => !now.includes(k))) {
      saved.delete(key);
      await Preferences.remove({ key });
    }
  };
  setInterval(() => void mirror(), 15_000);
  document.addEventListener('visibilitychange', () => document.hidden && void mirror());

  // Android: Zurück schließt erst das offene Blatt oder den Ort, dann geht die App in den Hintergrund.
  await App.addListener('backButton', () => {
    if (document.querySelector('.sheet') || window.history.state?.area) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else void App.minimizeApp();
  });
}

const base64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

/** Datei weitergeben, auf Wunsch mit Text: in der App und auf dem Handy über das Teilen-Menü, sonst als Download. false = abgebrochen. */
export async function shareFile(file: File, text?: string): Promise<boolean> {
  if (isNative()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const { uri } = await Filesystem.writeFile({ path: file.name, data: await base64(file), directory: Directory.Cache });
    try {
      await Share.share({ files: [uri], text });
      return true;
    } catch {
      return false;
    }
  }
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], ...(text ? { text } : {}) });
      return true;
    } catch (err) {
      // Abgebrochen ist kein Fehler; alles andere fällt auf den Download zurück.
      if (err instanceof DOMException && err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
