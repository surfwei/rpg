import { DATA } from "../rules/gamedata.js";
import { campaignDay } from "../rules/clock.js";
import { clamp } from "../rules/numbers.js";
import { meanings } from "../rules/vocabulary.js";
import { getStorageAdapter } from "./runtime.js";

/** @typedef {import('../rules/types.js').GameState} GameState */
/** @typedef {import('../rules/types.js').HeroState} HeroState */
/** @typedef {import('../rules/types.js').Meta} Meta */
/** @typedef {import('../rules/types.js').SaveRecord} SaveRecord */
/** @typedef {import('../rules/types.js').Settings} Settings */
/** @typedef {import('../rules/types.js').SlotRecord} SlotRecord */

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isRecord(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !Object.hasOwn(value, "__proto__")
  );
}

/** @param {unknown} value @returns {value is string} */
function isText(value) {
  return typeof value === "string";
}

/** @param {unknown} value @returns {boolean} */
function isFlag(value) {
  return typeof value === "boolean";
}

/** @param {unknown} value @returns {boolean} */
function isId(value) {
  return isText(value) && !Object.hasOwn(Object.prototype, value);
}

/** @param {unknown} value @returns {boolean} */
function isNullableId(value) {
  return value === null || isId(value);
}

/**
 * @param {unknown} value
 * @param {(value: unknown) => boolean} check
 * @returns {boolean}
 */
function isMapOf(value, check) {
  if (!isRecord(value)) return false;
  for (const key in value) {
    if (!isId(key) || !check(value[key])) return false;
  }
  return true;
}

/**
 * Validate the fields needed to present and play an exchanged v1 campaign.
 * Older entries may omit fields that sanitizeV1 already defaults on load.
 * @param {string} text
 * @returns {SaveRecord}
 */
function parseSave(text) {
  /** @type {unknown} Untrusted JSON supplied by a file or local storage. */
  let data;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new Error("存档不是有效的 JSON。");
  }
  if (!isRecord(data)) throw new Error("存档格式无效。");
  if (data.version !== 1) throw new Error("仅支持 v1 存档。");

  /** @type {{savedAt?: unknown, summary?: unknown, state?: unknown}} Save envelope. */
  const { savedAt, summary, state } = data;
  if (
    !Number.isFinite(savedAt) ||
    !isRecord(summary) ||
    !isText(summary.name) ||
    !isId(summary.race) ||
    !isId(summary.cls) ||
    !isId(summary.location) ||
    !Number.isFinite(summary.level) ||
    !Number.isFinite(summary.day) ||
    !Number.isFinite(summary.playSeconds)
  )
    throw new Error("存档摘要不完整或已损坏。");

  if (!isRecord(state) || state.version !== 1 || !Number.isFinite(state.playSeconds))
    throw new Error("存档中的游历进度不完整或已损坏。");
  /** @type {{hero?: unknown, world?: unknown, quests?: unknown, stats?: unknown, achievements?: unknown, log?: unknown}} Campaign data. */
  const { hero, world, quests, stats, achievements, log } = state;
  if (
    !isRecord(hero) ||
    !isText(hero.name) ||
    !isId(hero.race) ||
    !isId(hero.cls) ||
    !isId(hero.background) ||
    !Object.hasOwn(DATA.races, hero.race) ||
    !Object.hasOwn(DATA.classes, hero.cls) ||
    !Object.hasOwn(DATA.backgrounds, hero.background) ||
    !Number.isInteger(hero.level) ||
    hero.level < 1 ||
    hero.level > DATA.MAX_LEVEL ||
    !Number.isFinite(hero.xp) ||
    !Number.isFinite(hero.points) ||
    !Number.isFinite(hero.gold) ||
    !Number.isFinite(hero.hp) ||
    !isRecord(hero.attrs) ||
    !isMapOf(hero.attrs, Number.isFinite) ||
    !isMapOf(hero.inventory, Number.isFinite) ||
    !isMapOf(hero.equipment, isNullableId) ||
    !isMapOf(hero.rep, Number.isFinite)
  )
    throw new Error("存档中的角色数据不完整或已损坏。");
  for (const id in DATA.STATS) {
    if (!Number.isFinite(hero.attrs[id])) throw new Error("存档中的角色属性不完整。");
  }

  if (
    !isRecord(world) ||
    !isId(world.location) ||
    !Number.isFinite(world.time) ||
    (world.visited !== undefined && !isMapOf(world.visited, isFlag)) ||
    (world.exploreCounts !== undefined && !isMapOf(world.exploreCounts, Number.isFinite)) ||
    (world.eventCounts !== undefined && !isMapOf(world.eventCounts, Number.isFinite)) ||
    (world.flags !== undefined && !isMapOf(world.flags, isWorldFlag)) ||
    (world.ending !== undefined && !isNullableId(world.ending)) ||
    (world.deaths !== undefined && !Number.isFinite(world.deaths))
  )
    throw new Error("存档中的世界数据不完整或已损坏。");

  if (
    !isMapOf(quests, isQuestEntry) ||
    (stats != null &&
      (!isRecord(stats) ||
        (stats.kills !== undefined && !isMapOf(stats.kills, Number.isFinite)) ||
        (stats.totalKills !== undefined && !Number.isFinite(stats.totalKills)) ||
        (stats.crafted !== undefined && !Number.isFinite(stats.crafted)))) ||
    (achievements != null && !isMapOf(achievements, isFlag)) ||
    (log != null && (!Array.isArray(log) || !log.every(isLogEntry)))
  )
    throw new Error("存档中的任务、统计或日志数据已损坏。");

  return /** @type {SaveRecord} */ (/** @type {unknown} */ (data));
}

/** @param {unknown} value @returns {boolean} */
function isWorldFlag(value) {
  return isFlag(value) || Number.isFinite(value);
}

/** @param {unknown} value @returns {boolean} */
function isQuestEntry(value) {
  return (
    isRecord(value) &&
    (value.state === "active" || value.state === "ready" || value.state === "completed") &&
    Array.isArray(value.progress) &&
    value.progress.every(Number.isFinite) &&
    isNullableId(value.choice)
  );
}

/** @param {unknown} value @returns {boolean} */
function isLogEntry(value) {
  return isRecord(value) && Number.isFinite(value.t) && isText(value.msg) && isText(value.type);
}

/**
 * Resolve only a real slot; exchanged JSON never determines its destination.
 * @param {string} slot
 * @returns {string}
 */
function exchangeKey(slot) {
  if (!Store.SLOTS.includes(slot)) throw new Error("请选择有效的存档位置。");
  return Store.keys.save(slot);
}

/**
 * Derive display metadata from a campaign rather than trusting supplied summaries.
 * @param {GameState} state
 * @returns {SaveRecord["summary"]}
 */
function summarize(state) {
  /** @type {HeroState} Hero at the moment this save was taken. */
  const hero = state.hero;
  return {
    name: hero.name,
    level: hero.level,
    race: hero.race,
    cls: hero.cls,
    location: state.world.location,
    day: campaignDay(state.world.time),
    playSeconds: state.playSeconds,
  };
}

/** v1 save slots, player settings, and lifetime progress for the active runtime. */
export const Store = {
  /** @type {string[]} Autosave and manual slots, in display order. */
  SLOTS: ["auto", "1", "2", "3"],
  /** Stable v1 storage keys; each runtime keeps its own namespace. */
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
    return getStorageAdapter().get(key);
  },
  /**
   * Write a raw storage value.
   * @param {string} key
   * @param {string} value
   */
  set(key, value) {
    getStorageAdapter().set(key, value);
  },
  /**
   * Remove a storage entry.
   * @param {string} key
   */
  remove(key) {
    getStorageAdapter().remove(key);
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
    } catch {
      return fallback;
    }
  },

  /** @returns {Settings} Initial settings, including the device's reduced-motion preference. */
  defaultSettings() {
    /** @type {boolean} Whether the runtime requests reduced motion by default. */
    const reduce = getStorageAdapter().prefersReducedMotion?.() ?? false;
    return {
      musicVolume: 0.35,
      sfxVolume: 0.7,
      autoSave: true,
      difficulty: "normal",
      reduceMotion: reduce,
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
    /** @type {SaveRecord | null} Locally stored v1 record, reconciled when the campaign loads. */
    const data = Store.getJson(Store.keys.save(slot), null);
    return data?.version === 1 && data.state && isRecord(data.summary) ? data : null;
  },
  /**
   * Check for existing slot data, including a corrupt record that can still be overwritten.
   * @param {string} slot
   * @returns {boolean}
   */
  hasSlot(slot) {
    return Store.get(exchangeKey(slot)) !== null;
  },
  /**
   * Export one complete v1 slot as JSON, without touching the current campaign.
   * @param {string} slot
   * @returns {string}
   */
  exportSlot(slot) {
    /** @type {string | null} Exact slot contents used by either runtime. */
    const text = Store.get(exchangeKey(slot));
    if (text === null) throw new Error("该存档位置没有可导出的存档。");
    parseSave(text);
    return text;
  },
  /**
   * Validate and write a v1 record to the caller's explicit target.
   * The caller must obtain confirmation before replacing existing data.
   * @param {string} slot
   * @param {string} text
   * @returns {SaveRecord}
   */
  importSlot(slot, text) {
    /** @type {string} Storage location explicitly selected by the caller. */
    const key = exchangeKey(slot);
    /** @type {SaveRecord} Validated record, retaining the original snapshot and timestamp. */
    const record = parseSave(text);
    record.summary = summarize(record.state);
    Store.set(key, JSON.stringify(record));
    return record;
  },
  /**
   * Write campaign state and summary fields to a v1 slot.
   * @param {string} slot
   * @param {GameState} state
   * @returns {SaveRecord}
   */
  writeSlot(slot, state) {
    /** @type {SaveRecord} v1 serialization envelope. */
    const record = {
      version: 1,
      savedAt: Date.now(),
      summary: summarize(state),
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
  if (state.missedWords !== undefined) {
    /** Ignore malformed or retired entries without losing the rest of a v1 campaign. */
    const queue = Array.isArray(state.missedWords) ? state.missedWords : [];
    state.missedWords = [
      ...new Set(queue.filter((word) => isText(word) && Object.hasOwn(meanings, word))),
    ];
  }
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
