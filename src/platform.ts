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

/** Where files are kept on Android: the phone's public Documents folder. */
export const ANDROID_FOLDER = 'WarehouseBlueprint';

/** Result of saving a file: where it was kept on the device, if anywhere visible. */
export interface SaveResult {
  /** e.g. "Documents/WarehouseBlueprint/report.pdf" (Android only). */
  savedTo?: string;
}

const isCancel = (e: unknown) => /cancel/i.test(e instanceof Error ? e.message : String(e));

/**
 * Android (WebView downloads do nothing): the file is saved to Documents/WarehouseBlueprint,
 * so it is kept, and is then offered in the system share sheet (open, print, Drive, Telegram…).
 * Closing the share sheet is not an error. On old Android versions where the Documents folder
 * cannot be written, only the share sheet is offered.
 */
async function saveNative(fileName: string, data: string, encoding?: Encoding): Promise<SaveResult> {
  let savedTo: string | undefined;
  try {
    await Filesystem.writeFile({ path: `${ANDROID_FOLDER}/${fileName}`, data, directory: Directory.Documents, recursive: true, encoding });
    savedTo = `Documents/${ANDROID_FOLDER}/${fileName}`;
  } catch {
    /* no access to Documents (old Android without storage permission): share only */
  }
  const { uri } = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache, encoding });
  try {
    await Share.share({ title: fileName, files: [uri] });
  } catch (e) {
    // Closing the share sheet rejects with "Share canceled"; once the file is saved, nothing is lost.
    if (!isCancel(e) && !savedTo) throw e;
  }
  return { savedTo };
}

/**
 * Saves a text file for the user: a normal download in the browser, the artifact viewer's
 * download in the viewer, Documents + share sheet in the Android app.
 */
export async function saveTextFile(fileName: string, text: string, mimeType: string): Promise<SaveResult> {
  if (isNativeApp()) return saveNative(fileName, text, Encoding.UTF8);
  const blob = new Blob([text], { type: mimeType });
  if (await saveInViewer(fileName, blob)) return {};
  download(fileName, blob);
  return {};
}

/** Saves a binary file (Excel, PDF) the same way as saveTextFile. */
export async function saveBinaryFile(fileName: string, data: Uint8Array, mimeType: string): Promise<SaveResult> {
  if (isNativeApp()) {
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return saveNative(fileName, btoa(bin));
  }
  const blob = new Blob([data as BlobPart], { type: mimeType });
  if (await saveInViewer(fileName, blob)) return {};
  download(fileName, blob);
  return {};
}

function download(fileName: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
