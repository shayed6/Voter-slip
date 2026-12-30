import type { SavedProfile, SlipConfig, SlipImages, VoterRow } from "../types.ts";

const DB_NAME = "voter_slip_extractor_db";
const DB_VERSION = 1;
const STORE_NAME = "app_state";

export interface PersistedAppState {
  voters?: VoterRow[];
  customColumns?: string[];
  config?: Partial<SlipConfig>;
  images?: SlipImages;
  profiles?: SavedProfile[];
  activeProfileId?: string | null;
  savedAt?: number;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    } finally {
      db.close();
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    } finally {
      db.close();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

export async function loadPersistedState(): Promise<PersistedAppState> {
  const [voters, customColumns, config, images, profiles, activeProfileId, savedAt] =
    await Promise.all([
      idbGet<VoterRow[]>("voters"),
      idbGet<string[]>("customColumns"),
      idbGet<Partial<SlipConfig>>("config"),
      idbGet<SlipImages>("images"),
      idbGet<SavedProfile[]>("profiles"),
      idbGet<string | null>("activeProfileId"),
      idbGet<number>("savedAt"),
    ]);

  return {
    voters,
    customColumns,
    config,
    images,
    profiles,
    activeProfileId,
    savedAt,
  };
}

export async function savePersistedVoters(voters: VoterRow[]): Promise<number> {
  const now = Date.now();
  await Promise.all([idbSet("voters", voters), idbSet("savedAt", now)]);
  return now;
}

export async function savePersistedCustomColumns(
  customColumns: string[]
): Promise<number> {
  const now = Date.now();
  await Promise.all([
    idbSet("customColumns", customColumns),
    idbSet("savedAt", now),
  ]);
  return now;
}

export async function savePersistedConfig(config: SlipConfig): Promise<number> {
  const now = Date.now();
  await Promise.all([idbSet("config", config), idbSet("savedAt", now)]);
  return now;
}

export async function savePersistedImages(images: SlipImages): Promise<number> {
  const now = Date.now();
  await Promise.all([idbSet("images", images), idbSet("savedAt", now)]);
  return now;
}

export async function savePersistedProfiles(
  profiles: SavedProfile[],
  activeProfileId: string | null
): Promise<number> {
  const now = Date.now();
  await Promise.all([
    idbSet("profiles", profiles),
    idbSet("activeProfileId", activeProfileId),
    idbSet("savedAt", now),
  ]);
  return now;
}

export async function clearPersistedVoters(): Promise<void> {
  await idbDelete("voters");
}

export async function clearPersistedVotersAndImages(): Promise<void> {
  await Promise.all([idbDelete("voters"), idbDelete("images")]);
}
