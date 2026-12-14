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
import { studyKey } from "../game/storage/study-v1.js";

/**
 * Resolve a path entered into the terminal, including a leading home-directory shortcut.
 * @param {string} path
 * @returns {string}
 */
export function exchangePath(path) {
  if (path === "~") return homedir();
  if (path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")))
    return resolve(homedir(), path.slice(2));
  return resolve(path);
}

/** Install shared campaigns and learning data alongside private settings before importing the game. */
export function installTerminalStorage() {
  /** @type {string} Project data directory, or the explicit directory shared with Vite. */
  const directory = sharedDataDirectory();
  /** @type {string} Keep terminal settings and stats at their existing location. */
  const privateDirectory = terminalDataDirectory();
  /** Campaign entries keep their v1 filenames and are shared with local development Web. */
  const { storage, compareAndSet } = openCampaignStorage(directory, privateDirectory);
  /** @type {import('../game/storage/runtime.js').StorageAdapter} Terminal-only settings and stats. */
  const privateStorage =
    directory === privateDirectory ? storage : createDiskStorage(privateDirectory);
  /** @type {string | null | undefined} Bytes loaded for this session or last successfully written by it. */
  let studyPrevious;
  /** @param {string | null} value Never replace a profile changed by another terminal or window. */
  function writeStudy(value) {
    /** An unread profile may only be created, not replaced. */
    const result = compareAndSet("study", studyPrevious ?? null, value);
    if (!result.ok) {
      if ("tooLarge" in result) throw new Error("词库和学习进度不能超过 2 MiB。");
      throw new Error("词库或学习进度已被其他窗口或终端更改，未覆盖。请重新启动游戏后重试。");
    }
    studyPrevious = value;
  }
  /** @param {string} key @returns {import('../game/storage/runtime.js').StorageAdapter} Entry owner. */
  const adapterFor = (key) => (isCampaignKey(key) ? storage : privateStorage);
  setStorageAdapter({
    /** @param {string} key @returns {string | null} Value or null for an unset entry. */
    get(key) {
      if (key === studyKey) {
        if (studyPrevious === undefined) studyPrevious = storage.get(key);
        return studyPrevious;
      }
      return adapterFor(key).get(key);
    },
    /** @param {string} key @param {string} value Atomically replace one entry. */
    set(key, value) {
      if (key === studyKey) writeStudy(value);
      else adapterFor(key).set(key, value);
    },
    /** @param {string} key Entry to remove. */
    remove(key) {
      if (key === studyKey) writeStudy(null);
      else adapterFor(key).remove(key);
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
