import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./save-v1.js";
import { studyKey, studyLimit } from "./study-v1.js";

/** @typedef {import('./runtime.js').StorageAdapter} StorageAdapter */
/** @typedef {{ok: true} | {ok: false, value: string | null} | {ok: false, tooLarge: true}} SlotWriteResult */

/** Data must follow the checkout, not the caller's current working directory. */
export const projectDataDirectory = fileURLToPath(new URL("../../../data", import.meta.url));

/** @returns {string} The shared slot directory selected by both local runtimes. */
export function sharedDataDirectory() {
  return process.env.MQ_TUI_DATA_DIR ? resolve(process.env.MQ_TUI_DATA_DIR) : projectDataDirectory;
}

/** @returns {string} Original terminal directory, still used for terminal settings and stats. */
export function terminalDataDirectory() {
  if (process.env.MQ_TUI_DATA_DIR) return sharedDataDirectory();
  /** @type {string | undefined} Optional absolute per-user data root. */
  const xdg = process.env.XDG_DATA_HOME;
  if (xdg && isAbsolute(xdg)) return join(xdg, "medieval-quest-rpg");
  if (process.platform === "darwin")
    return join(homedir(), "Library", "Application Support", "medieval-quest-rpg");
  if (process.platform === "win32")
    return join(
      process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
      "medieval-quest-rpg",
    );
  return join(homedir(), ".local", "share", "medieval-quest-rpg");
}

/** @param {string} directory @param {string} key @returns {string} Path for one storage entry. */
function entryPath(directory, key) {
  return join(directory, `${encodeURIComponent(key)}.json`);
}

/** @param {string} path @returns {string | null} Contents of an entry that may not exist yet. */
function readEntry(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Flush a private same-directory staging file before attempting to publish it.
 * @template T
 * @param {string} path
 * @param {string} text
 * @param {(staged: string, destination: string) => T} publish
 * @returns {T}
 */
export function publishFile(path, text, publish) {
  /** @type {string} Staging path on the same filesystem as its destination. */
  const staged = join(dirname(path), `.mq-${randomUUID()}.tmp`);
  /** @type {number} Exclusive handle so cleanup can only remove this write's staging file. */
  const handle = openSync(staged, "wx", 0o600);
  try {
    try {
      writeFileSync(handle, text, "utf8");
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    return publish(staged, path);
  } finally {
    rmSync(staged, { force: true });
  }
}

/**
 * Link the staged file without ever replacing a name that already exists.
 * @param {string} staged
 * @param {string} path
 * @returns {boolean} Whether the link was created.
 */
function publishIfEmpty(staged, path) {
  try {
    linkSync(staged, path);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

/** @param {string} directory @returns {StorageAdapter} Atomic per-key persistence for Node/Bun. */
export function createDiskStorage(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return {
    /** @param {string} key @returns {string | null} Missing entries are distinct from empty files. */
    get(key) {
      return readEntry(entryPath(directory, key));
    },
    /** @param {string} key @param {string} value Publish a complete replacement. */
    set(key, value) {
      publishFile(entryPath(directory, key), value, renameSync);
    },
    /** @param {string} key Remove the named entry without disturbing its neighbors. */
    remove(key) {
      rmSync(entryPath(directory, key), { force: true });
    },
  };
}

/** @type {Set<string>} Route only the fixed v1 campaign keys to the shared directory. */
const campaignKeys = new Set(Store.SLOTS.map(Store.keys.save));

/** @param {string} key @returns {boolean} Identify a campaign, not a private setting or study data. */
export function isCampaignKey(key) {
  return campaignKeys.has(key);
}

/**
 * Copy old terminal campaigns once, whichever runtime first opens the shared directory.
 * Never change the source files or copy settings/lifetime stats.
 * @param {string} directory
 * @param {string} legacyDirectory
 */
function migrateTerminalSaves(directory, legacyDirectory) {
  if (directory === legacyDirectory) return;
  /** @type {string} Durable completion marker separate from resettable game state. */
  const marker = join(directory, ".tui-v1-migrated");
  if (readEntry(marker) !== null) return;
  /** @type {string} Prevent a second startup from using slots during the first migration. */
  const lock = join(directory, ".tui-v1-migration-in-progress");
  try {
    mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (readEntry(marker) !== null) return;
    throw new Error(
      `正在迁移旧终端存档。请稍后重试；如果上次迁移异常中止，请移除 ${lock} 后重试。`,
    );
  }
  try {
    if (readEntry(marker) !== null) return;
    for (const slot of Store.SLOTS) {
      /** @type {string} Preserve the original slot's file name and contents. */
      const key = Store.keys.save(slot);
      /** @type {string} The destination may already contain progress from the browser. */
      const path = entryPath(directory, key);
      if (readEntry(path) !== null) continue;
      /** @type {string | null} The original per-user slot, if previously used. */
      const text = readEntry(entryPath(legacyDirectory, key));
      if (text !== null) publishFile(path, text, publishIfEmpty);
    }
    publishFile(marker, "", renameSync);
  } finally {
    rmdirSync(lock);
  }
}

/**
 * Compare against the latest contents after staging, immediately before publication.
 * @param {string} path
 * @param {string | null} previous
 * @param {string | null} value
 * @returns {SlotWriteResult}
 */
function compareFile(path, previous, value) {
  if (value === previous || value === null) {
    /** @type {string | null} Even a no-op must be based on the current contents. */
    const current = readEntry(path);
    if (current !== previous) return { ok: false, value: current };
    if (value !== previous) rmSync(path, { force: true });
    return { ok: true };
  }
  return publishFile(path, value, (staged, destination) => {
    /** @type {string | null} Latest contents after the write has been fully staged. */
    const current = readEntry(destination);
    if (current !== previous) return { ok: false, value: current };
    if (previous === null) {
      if (!publishIfEmpty(staged, destination)) return { ok: false, value: readEntry(destination) };
    } else {
      renameSync(staged, destination);
    }
    return { ok: true };
  });
}

/**
 * Open the shared campaign storage, finishing any one-time migration before exposing slots.
 * @param {string} [directory]
 * @param {string} [legacyDirectory]
 */
export function openCampaignStorage(
  directory = sharedDataDirectory(),
  legacyDirectory = terminalDataDirectory(),
) {
  /** @type {StorageAdapter} Standard atomic storage for callers with synchronous slot access. */
  const storage = createDiskStorage(directory);
  migrateTerminalSaves(directory, legacyDirectory);
  return {
    storage,
    /** @returns {Record<string, string | null>} Keep the four-slot response until a profile exists. */
    list() {
      /** @type {Record<string, string | null>} Never expose arbitrary keys from the directory. */
      const slots = Object.fromEntries(
        Store.SLOTS.map((slot) => [slot, storage.get(Store.keys.save(slot))]),
      );
      /** @type {string | null} Missing profiles are also understood by older clients. */
      const study = storage.get(studyKey);
      if (study !== null) slots.study = study;
      return slots;
    },
    /**
     * Only the fixed campaign slots and the independent study record are writable.
     * @param {string} slot
     * @param {string | null} previous
     * @param {string | null} value
     * @returns {SlotWriteResult}
     */
    compareAndSet(slot, previous, value) {
      if (Store.SLOTS.includes(slot))
        return compareFile(entryPath(directory, Store.keys.save(slot)), previous, value);
      if (slot !== "study") throw new RangeError("Unknown shared slot");
      if (
        Buffer.byteLength(previous ?? "") > studyLimit ||
        Buffer.byteLength(value ?? "") > studyLimit
      )
        return { ok: false, tooLarge: true };

      /** Serialize the check and rename across Bun and Vite, not just within each process. */
      const lock = join(directory, ".study-v1-in-progress");
      try {
        mkdirSync(lock, { mode: 0o700 });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        throw new Error(`词库正在保存，请稍后重试。如果上次保存异常中止，请移除 ${lock} 后重试。`, {
          cause: error,
        });
      }
      try {
        return compareFile(entryPath(directory, studyKey), previous, value);
      } finally {
        rmdirSync(lock);
      }
    },
  };
}
