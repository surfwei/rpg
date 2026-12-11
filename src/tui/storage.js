import { linkSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  createDiskStorage,
  isCampaignKey,
  openCampaignStorage,
  publishFile,
  sharedDataDirectory,
  terminalDataDirectory,
} from "../game/storage/disk.js";
import { setStorageAdapter } from "../game/storage/runtime.js";

/**
 * Resolve a path entered into the terminal, including a leading home-directory shortcut.
 * @param {string} path
 * @returns {string}
 */
function exchangePath(path) {
  if (path === "~") return homedir();
  if (path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")))
    return resolve(homedir(), path.slice(2));
  return resolve(path);
}

/** Install shared campaign slots and private terminal settings before importing the game. */
export function installTerminalStorage() {
  /** @type {string} Project data directory, or the explicit directory shared with Vite. */
  const directory = sharedDataDirectory();
  /** @type {string} Keep terminal settings and stats at their existing location. */
  const privateDirectory = terminalDataDirectory();
  /** Campaign entries keep their v1 filenames and are shared with local development Web. */
  const { storage } = openCampaignStorage(directory, privateDirectory);
  if (directory === privateDirectory) {
    setStorageAdapter(storage);
    return;
  }
  /** @type {import('../game/storage/runtime.js').StorageAdapter} Terminal-only settings and stats. */
  const privateStorage = createDiskStorage(privateDirectory);
  /** @param {string} key @returns {import('../game/storage/runtime.js').StorageAdapter} Entry owner. */
  const adapterFor = (key) => (isCampaignKey(key) ? storage : privateStorage);
  setStorageAdapter({
    /** @param {string} key @returns {string | null} Value or null for an unset entry. */
    get(key) {
      return adapterFor(key).get(key);
    },
    /** @param {string} key @param {string} value Atomically replace one entry. */
    set(key, value) {
      adapterFor(key).set(key, value);
    },
    /** @param {string} key Entry to remove. */
    remove(key) {
      adapterFor(key).remove(key);
    },
  });
}

/**
 * Read a UTF-8 save exchange file; missing or inaccessible files throw.
 * @param {string} path
 * @returns {string}
 */
export function readSaveFile(path) {
  return readFileSync(exchangePath(path), "utf8");
}

/**
 * Export a complete save file without replacing any existing path, including a symlink.
 * @param {string} path
 * @param {string} text
 */
export function writeSaveFile(path, text) {
  publishFile(exchangePath(path), text, linkSync);
}
