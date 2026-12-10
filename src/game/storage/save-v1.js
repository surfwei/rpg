import { DATA } from "../rules/gamedata.js";
import { campaignDay } from "../rules/clock.js";
import { clamp } from "../rules/numbers.js";

/** @typedef {import('../rules/types.js').GameState} GameState */
/** @typedef {import('../rules/types.js').HeroState} HeroState */
/** @typedef {import('../rules/types.js').Meta} Meta */
/** @typedef {import('../rules/types.js').SaveRecord} SaveRecord */
/** @typedef {import('../rules/types.js').Settings} Settings */
/** @typedef {import('../rules/types.js').SlotRecord} SlotRecord */

/** v1 save slots, player settings, and lifetime progress in browser storage. */
export const Store = {
  /** @type {string[]} Autosave and manual slots, in display order. */
  SLOTS: ["auto", "1", "2", "3"],
  /** @type {Record<string, string>} Session fallback when localStorage is blocked. */
  memory: {},
  /** Stable v1 storage keys shared by all sessions on the same origin. */
  keys: {
    settings: "mq.settings.v1",
    meta: "mq.meta.v1",
    /** @param {string} slot */
    save: (slot) => `mq.save.v1.${slot}`,
  },

  /**
   * Read a raw storage value.
   * @param {string} key
   * @returns {string | null}
   */
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return Store.memory[key] || null;
    }
  },
  /**
   * Write a raw storage value.
   * @param {string} key
   * @param {string} value
   */
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (e) {
      Store.memory[key] = value;
    }
  },
  /**
   * Remove a storage entry.
   * @param {string} key
   */
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (e) {
      delete Store.memory[key];
    }
  },
  /**
   * Parse an entry, returning the fallback if it is missing or unreadable.
   * @param {string} key
   * @param {*} fallback
   * @returns {*}
   */
  getJson(key, fallback) {
    /** @type {string | null} Serialized entry. */
    const raw = Store.get(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  },

  /** @returns {Settings} Initial settings, including the device's reduced-motion preference. */
  defaultSettings() {
    /** @type {boolean} Whether the player requested reduced motion at OS level. */
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return {
      musicVolume: 0.35,
      sfxVolume: 0.7,
      autoSave: true,
      difficulty: "normal",
      reduceMotion: !!reduce,
    };
  },
  /** @returns {Settings} Saved settings with defaults applied to missing entries. */
  loadSettings() {
    /** @type {Partial<Settings>} Previously stored overrides. */
    const saved = Store.getJson(Store.keys.settings, {});
    /** @type {Settings} Complete preferences for the current session. */
    const settings = Object.assign(Store.defaultSettings(), saved);
    if (!DATA.DIFFICULTY[settings.difficulty]) settings.difficulty = "normal";
    return settings;
  },
  /**
   * Persist player settings.
   * @param {Settings} settings
   */
  saveSettings(settings) {
    Store.set(Store.keys.settings, JSON.stringify(settings));
  },

  /** @returns {Meta} Lifetime counters and achievement flags. */
  loadMeta() {
    return Object.assign(
      { playSeconds: 0, quests: 0, kills: 0, achievements: {} },
      Store.getJson(Store.keys.meta, {}),
    );
  },
  /**
   * Persist lifetime progress separately from the active campaign.
   * @param {Meta} meta
   */
  saveMeta(meta) {
    Store.set(Store.keys.meta, JSON.stringify(meta));
  },

  /**
   * Read a fresh v1 save record or return null if no usable record exists.
   * @param {string} slot
   * @returns {SaveRecord | null}
   */
  readSlot(slot) {
    /** @type {SaveRecord | null} Parsed record before the version check. */
    const data = Store.getJson(Store.keys.save(slot), null);
    return data && data.version === 1 && data.state ? data : null;
  },
  /**
   * Write campaign state and summary fields to a v1 slot.
   * @param {string} slot
   * @param {GameState} state
   * @returns {SaveRecord}
   */
  writeSlot(slot, state) {
    /** @type {HeroState} Hero described by the save summary. */
    const hero = state.hero;
    /** @type {SaveRecord} v1 serialization envelope. */
    const record = {
      version: 1,
      savedAt: Date.now(),
      summary: {
        name: hero.name,
        level: hero.level,
        race: hero.race,
        cls: hero.cls,
        location: state.world.location,
        day: campaignDay(state.world.time),
        playSeconds: state.playSeconds,
      },
      state,
    };
    Store.set(Store.keys.save(slot), JSON.stringify(record));
    return record;
  },
  /**
   * Clear one save slot without touching shared settings or lifetime progress.
   * @param {string} slot
   */
  deleteSlot(slot) {
    Store.remove(Store.keys.save(slot));
  },
  /** @returns {SlotRecord[]} Save slots and their records in display order. */
  listSlots() {
    return Store.SLOTS.map((slot) => ({ slot, record: Store.readSlot(slot) }));
  },
  /** @returns {SlotRecord | null} Most recently saved campaign and its slot. */
  latest() {
    /** @type {SlotRecord[]} Occupied slots eligible for Continue. */
    const found = Store.listSlots().filter((s) => s.record);
    found.sort((a, b) => b.record.savedAt - a.record.savedAt);
    return found[0] || null;
  },
  /** Reset all game saves, lifetime progress, and settings. */
  clearAll() {
    Store.SLOTS.forEach(Store.deleteSlot);
    Store.remove(Store.keys.meta);
    Store.remove(Store.keys.settings);
  },
};

/**
 * Reconcile data IDs and fields in a loaded v1 campaign.
 * @param {GameState} state
 * @returns {GameState}
 */
export function sanitizeV1(state) {
  if (!state || !state.hero || !state.world) throw new Error("Corrupt save");
  /** @type {HeroState} Loaded hero state to reconcile. */
  const h = state.hero;
  if (!DATA.races[h.race] || !DATA.classes[h.cls] || !DATA.backgrounds[h.background])
    throw new Error("Unknown character data");
  if (!DATA.locations[state.world.location]) state.world.location = "market";
  Object.keys(h.inventory).forEach((id) => {
    if (!DATA.items[id] || !(h.inventory[id] > 0)) delete h.inventory[id];
  });
  Object.keys(h.equipment).forEach((slot) => {
    if (h.equipment[slot] && !DATA.items[h.equipment[slot]]) h.equipment[slot] = null;
  });
  Object.keys(state.quests).forEach((id) => {
    if (!DATA.quests[id]) delete state.quests[id];
  });
  state.log = state.log || [];
  state.stats = Object.assign({ kills: {}, totalKills: 0, crafted: 0 }, state.stats);
  state.achievements = state.achievements || {};
  state.world = Object.assign(
    { visited: {}, exploreCounts: {}, eventCounts: {}, flags: {}, ending: null, deaths: 0 },
    state.world,
  );
  h.hp = clamp(Math.round(h.hp) || 1, 1, 9999);
  return state;
}
