import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const isNativeApp = () => Capacitor.isNativePlatform();

/**
 * Inside the Claude artifact viewer, a page's own downloads are blocked; the viewer's
 * `downloads` capability saves files instead (after the viewer confirms). Elsewhere
 * (a normal browser, the Android app) there is no `window.claude` and this stays null.
 */
interface ViewerDownloads {
  save(o: { filename: string; data: Blob }): Promise<unknown>;
}
type ViewerWindow = { claude?: { use?: (name: string) => Promise<unknown> } };
const viewer = typeof window !== 'undefined' ? (window as unknown as ViewerWindow).claude : undefined;
const viewerDownloads: Promise<ViewerDownloads | null> | null = viewer?.use
  ? viewer.use('downloads').then((d) => (d as ViewerDownloads) ?? null, () => null)
  : null;

/** Saves through the viewer when the page runs in one. Returns false when it does not. */
async function saveInViewer(fileName: string, blob: Blob) {
  const d = viewerDownloads && (await viewerDownloads);
  if (!d) return false;
  try {
    await d.save({ filename: fileName, data: blob });
  } catch (e) {
    // The viewer declined in its confirmation: not an error for the user
    if ((e as { code?: string })?.code !== 'declined') throw e;
  }
  return true;
}

/**
 * Saves a text file for the user. In the browser this is a normal download;
 * in the Android app (where WebView downloads do nothing) the file is written
 * to the app cache and handed to the system share sheet (Drive, email, Files…).
 */
export async function saveTextFile(fileName: string, text: string, mimeType: string) {
  if (isNativeApp()) {
    const { uri } = await Filesystem.writeFile({ path: fileName, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: fileName, files: [uri] });
    return;
  }
  if (await saveInViewer(fileName, new Blob([text], { type: mimeType }))) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mimeType }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * Saves a binary file (Excel, PDF) the same way as saveTextFile: a download in the browser,
 * the system share sheet in the Android app.
 */
export async function saveBinaryFile(fileName: string, data: Uint8Array, mimeType: string) {
  if (isNativeApp()) {
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    const { uri } = await Filesystem.writeFile({ path: fileName, data: btoa(bin), directory: Directory.Cache });
    await Share.share({ title: fileName, files: [uri] });
    return;
  }
  const blob = new Blob([data as BlobPart], { type: mimeType });
  if (await saveInViewer(fileName, blob)) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
