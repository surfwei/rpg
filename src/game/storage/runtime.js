import { studyKey } from "./study-v1.js";

/**
 * @typedef {object} StorageAdapter
 * @property {(key: string) => string | null} get
 * @property {(key: string, value: string) => void} set
 * @property {(key: string) => void} remove
 * @property {() => boolean} [prefersReducedMotion]
 */

/** @type {Map<string, string | null>} In-session overrides when browser writes fail. */
let session;

/** @type {StorageAdapter} Browser saves keep their existing localStorage keys. */
let activeStorage = {
  /** @param {string} key @returns {string | null} Browser or session value. */
  get(key) {
    /** @type {string | null | undefined} A null override represents a removed entry. */
    const override = session?.get(key);
    if (override !== undefined) return override;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /** @param {string} key @param {string} value Raw value to persist. */
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
      session?.delete(key);
    } catch (error) {
      // An imported book must not appear saved if it will disappear on refresh.
      if (key === studyKey && typeof window !== "undefined") throw error;
      (session ??= new Map()).set(key, value);
    }
  },
  /** @param {string} key Browser entry to remove. */
  remove(key) {
    try {
      window.localStorage.removeItem(key);
      session?.delete(key);
    } catch {
      (session ??= new Map()).set(key, null);
    }
  },
  /** @returns {boolean} The device's requested motion preference. */
  prefersReducedMotion() {
    return (
      typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)
    );
  },
};

/**
 * Install runtime persistence before initializing any campaign settings or meta.
 * @param {StorageAdapter} adapter
 */
export function setStorageAdapter(adapter) {
  activeStorage = adapter;
}

/** @returns {StorageAdapter} The active runtime's persistence. */
export function getStorageAdapter() {
  return activeStorage;
}
