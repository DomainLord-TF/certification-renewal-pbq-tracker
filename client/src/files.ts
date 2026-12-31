// Certificate files (PDF, JPEG, PNG) kept in the browser's IndexedDB, keyed by
// certification id. localStorage holds only a few megabytes and text, so the
// file bytes live here and the certification record keeps a short
// description (name, type, size, date). Like the rest of the tracker, nothing
// leaves the device.
//
// Two object stores: "files" holds the current files; "undo" holds a copy of
// them taken just before a backup is restored, so the restore can be undone.

import {
  MAX_CERTIFICATE_BYTES,
  cleanFileName,
  encodeBase64,
  sniffCertificateType,
  type BackupFileEntry,
  type CertificateMeta,
  type RestoredFile,
} from "./store";

const DB_NAME = "certification-tracker-files";
const DB_VERSION = 1;
const FILES = "files";
const UNDO = "undo";

interface StoredFile {
  certificationId: number;
  meta: CertificateMeta;
  blob: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("This browser has no file storage (IndexedDB), so certificate files can't be kept."));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: "certificationId" });
        if (!db.objectStoreNames.contains(UNDO)) db.createObjectStore(UNDO, { keyPath: "certificationId" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error("The browser wouldn't open file storage (IndexedDB). Private windows sometimes block it."));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function run<T>(storeName: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const req = fn(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error ?? new Error("File storage failed."));
        tx.onabort = () => {
          const err = tx.error;
          reject(
            err && err.name === "QuotaExceededError"
              ? new Error("The browser is out of storage space for files. Remove some certificate files and try again.")
              : (err ?? new Error("File storage failed.")),
          );
        };
      }),
  );
}

export interface PreparedFile {
  meta: CertificateMeta;
  blob: Blob;
}

/**
 * Checks a chosen file and gets it ready to store. The type comes from the
 * file's own bytes, so a renamed file of another kind is refused, and the
 * stored blob is labelled with that checked type.
 */
export async function prepareCertificateFile(file: File): Promise<PreparedFile> {
  if (file.size === 0) throw new Error("That file is empty.");
  if (file.size > MAX_CERTIFICATE_BYTES) throw new Error("That file is over 10 MB. Try a smaller scan or a PDF export.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffCertificateType(bytes);
  if (!type) throw new Error("Only PDF, JPEG and PNG files can be kept as certificates.");
  return {
    meta: { name: cleanFileName(file.name, type), type, size: bytes.length, addedAt: new Date().toISOString() },
    blob: new Blob([bytes], { type }),
  };
}

export async function saveCertificateFile(certificationId: number, file: PreparedFile): Promise<void> {
  await run(FILES, "readwrite", (s) => s.put({ certificationId, meta: file.meta, blob: file.blob } satisfies StoredFile));
  // Ask the browser not to clear stored data under storage pressure. It may
  // say no; the files are still saved either way.
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* ignore */
  }
}

export async function getCertificateFile(certificationId: number): Promise<StoredFile | null> {
  const row = await run<StoredFile>(FILES, "readonly", (s) => s.get(certificationId));
  return row ?? null;
}

export async function deleteCertificateFile(certificationId: number): Promise<void> {
  await run(FILES, "readwrite", (s) => s.delete(certificationId));
}

async function allFrom(storeName: string): Promise<StoredFile[]> {
  return ((await run<StoredFile[]>(storeName, "readonly", (s) => s.getAll())) ?? []) as StoredFile[];
}

/** Removes stored files whose certification no longer exists. */
export async function pruneCertificateFiles(keepIds: Iterable<number>): Promise<void> {
  const keep = new Set(keepIds);
  const all = await allFrom(FILES);
  const stale = all.filter((f) => !keep.has(f.certificationId));
  if (stale.length === 0) return;
  await run(FILES, "readwrite", (s) => {
    for (const f of stale) s.delete(f.certificationId);
  });
}

/** Every stored file as base64 backup entries. */
export async function backupEntries(): Promise<BackupFileEntry[]> {
  const all = await allFrom(FILES);
  const out: BackupFileEntry[] = [];
  for (const f of all) {
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    out.push({ certificationId: f.certificationId, name: f.meta.name, type: f.meta.type, addedAt: f.meta.addedAt, data: encodeBase64(bytes) });
  }
  return out;
}

/** Copies the current files to the undo store, replacing what was there. */
export async function snapshotForUndo(): Promise<void> {
  const all = await allFrom(FILES);
  await run(UNDO, "readwrite", (s) => {
    s.clear();
    for (const f of all) s.put(f);
  });
}

/** Writes restored files; with replace, the current files are cleared first. */
export async function writeRestoredFiles(files: RestoredFile[], replace: boolean): Promise<void> {
  await run(FILES, "readwrite", (s) => {
    if (replace) s.clear();
    for (const f of files) {
      s.put({ certificationId: f.certificationId, meta: f.meta, blob: new Blob([f.bytes], { type: f.meta.type }) } satisfies StoredFile);
    }
  });
}

/** Puts the files back as they were before the last restore. */
export async function restoreUndoSnapshot(): Promise<void> {
  const saved = await allFrom(UNDO);
  await run(FILES, "readwrite", (s) => {
    s.clear();
    for (const f of saved) s.put(f);
  });
  await run(UNDO, "readwrite", (s) => s.clear());
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
