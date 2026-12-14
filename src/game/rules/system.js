import { createCampaign } from "../state/campaign.js";
import { sanitizeV1, Store } from "../storage/save-v1.js";
import { createCharacterRules } from "./character.js";
import { createCombatRules } from "./combat.js";
import { createEconomyRules } from "./economy.js";
import { DATA } from "./gamedata.js";
import { createRolls } from "./numbers.js";
import { createQuestRules } from "./quests.js";
import { createStudy } from "./study.js";
import { createWorldRules } from "./world.js";

/** @typedef {import('./types.js').CharacterChoice} CharacterChoice */
/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').LogEntry} LogEntry */

export { Store };
export const Util = createRolls(() => Math.random());
export const campaign = createCampaign(Store.loadSettings(), Store.loadMeta());

/** Synchronous gameplay effects, delivered in their original action order. */
export const Bus = {
  /** @type {Record<string, Array<(payload: *) => void>>} */
  handlers: {},
  /** @param {string} name @param {(payload: *) => void} fn */
  on(name, fn) {
    (Bus.handlers[name] ??= []).push(fn);
  },
  /** @param {string} name @param {*} [payload] */
  emit(name, payload) {
    Bus.handlers[name]?.forEach((fn) => fn(payload));
  },
};

/** Study progress lives outside campaign slots, including while on the title screen. */
export const Study = createStudy(Store, (msg) => Bus.emit("toast", { msg, type: "error" }));
for (/** Existing campaigns may have misses before the player loads their first hero. */ const slot of Store.SLOTS) {
  Study.migrate(Store.readSlot(slot)?.state.missedWords);
}

const runtime = {
  get state() {
    return campaign.getState().state;
  },
  get settings() {
    return campaign.getState().settings;
  },
  get meta() {
    return campaign.getState().meta;
  },
  get world() {
    return runtime.state?.world ?? null;
  },
  get fight() {
    return campaign.getState().fight;
  },
  set fight(fight) {
    campaign.replace({ fight });
  },
};
const effects = {
  emit: Bus.emit,
  /** @param {string} text @param {string} [type] */
  log: (text, type) => Game.log(text, type),
  requestAutosave: () => Game.requestAutosave(),
};
const character = createCharacterRules(runtime, effects, Util);
export const { Rep, Bag, Hero, Achievements } = character;
export const Quests = createQuestRules(runtime, effects, character);
const worldSystems = { ...character, Quests, rolls: Util };
export const World = createWorldRules(runtime, effects, worldSystems);
const gameplaySystems = { ...worldSystems, World, Study };
export const Combat = createCombatRules(runtime, effects, gameplaySystems);
export const { Economy, Crafting } = createEconomyRules(runtime, effects, gameplaySystems);

/**
 * Publish public mutating rules as single campaign actions. Rule calls made
 * within an action share its live records and are published together.
 * @template {Record<string, *>} T
 * @param {T} system
 * @param {...keyof T} names
 */
function bindActions(system, ...names) {
  for (const name of names) {
    const method = system[name];
    system[name] = /** @type {T[typeof name]} */ (
      (...args) => campaign.transact(() => method(...args))
    );
  }
}

bindActions(Rep, "change");
bindActions(Bag, "add", "remove");
bindActions(Hero, "heal", "addXp", "spendPoint", "equip", "unequip", "useItem");
bindActions(Quests, "start", "refresh", "advance", "turnIn");
bindActions(
  World,
  "nextRumor",
  "advance",
  "travel",
  "explore",
  "resolveEvent",
  "forage",
  "rest",
  "camp",
  "respawn",
);
bindActions(
  Combat,
  "start",
  "addStatus",
  "tickStatuses",
  "checkOver",
  "dealToEnemy",
  "playerAction",
  "useAbility",
  "useItem",
  "enemyTurn",
  "startPlayerTurn",
  "finish",
);
bindActions(Economy, "buy", "sell");
bindActions(Crafting, "craft");
bindActions(Achievements, "unlock", "check");

/** @type {ReturnType<typeof setTimeout> | undefined} */
let autosaveTimer;

/** Campaign lifecycle, log, and save scheduling. */
export const Game = {
  get state() {
    return runtime.state;
  },
  set state(state) {
    campaign.replace(state ? { state } : { state, fight: null });
  },
  get settings() {
    return runtime.settings;
  },
  set settings(settings) {
    campaign.replace({ settings });
  },
  get meta() {
    return runtime.meta;
  },
  set meta(meta) {
    campaign.replace({ meta });
  },
  get world() {
    return runtime.world;
  },

  /**
   * Record a timestamped entry in the bounded campaign log.
   * @param {string} msg
   * @param {string} [type]
   */
  log(msg, type = "info") {
    const state = runtime.state;
    if (!state) return;
    campaign.transact(() => {
      /** @type {LogEntry} */
      const entry = { t: state.world.time, msg, type };
      state.log.push(entry);
      if (state.log.length > 60) state.log.shift();
      Bus.emit("log", entry);
    });
  },

  /**
   * Start a campaign with initial equipment, the lead quest, and an autosave.
   * @param {CharacterChoice} choice
   * @returns {GameState}
   */
  newGame({ name, race, cls, background }) {
    const hero = Hero.create({ name, race, cls, background });
    /** @type {GameState} */
    const state = {
      version: 1,
      playSeconds: 0,
      hero,
      world: {
        time: DATA.START_TIME,
        location: "market",
        visited: { market: true },
        exploreCounts: {},
        eventCounts: {},
        flags: {},
        ending: null,
        deaths: 0,
      },
      quests: {},
      stats: { kills: {}, totalKills: 0, crafted: 0 },
      achievements: {},
      log: [],
    };
    return campaign.transact(() => {
      campaign.replace({ state, fight: null });
      hero.hp = Hero.maxHp(hero);
      const starter = DATA.classes[cls].start;
      for (const slot of ["weapon", "head", "chest"]) {
        if (starter[slot]) hero.equipment[slot] = starter[slot];
      }
      for (const [id, qty] of starter.items) Bag.add(id, qty);
      for (const [id, qty] of DATA.backgrounds[background].items) Bag.add(id, qty);
      Game.log(
        `${name}（${DATA.races[race].name}·${DATA.classes[cls].name}）来到了埃瑟尔加德。`,
        "event",
      );
      Quests.start("m1");
      Game.saveSlot("auto");
      return state;
    });
  },

  /** @param {string} input Publish a camp attempt without advancing the world clock. */
  reviewSpelling(input) {
    return Study.reviewSpelling(input);
  },

  sanitize: sanitizeV1,

  /**
   * Read and activate a v1 campaign without changing the slot on disk.
   * @param {string} slot
   * @param {number} [expectedSavedAt] Exact save timestamp for a tab refresh.
   * @returns {boolean}
   */
  loadSlot(slot, expectedSavedAt) {
    const record = Store.readSlot(slot);
    if (!record || (expectedSavedAt !== undefined && record.savedAt !== expectedSavedAt))
      return false;
    let state;
    try {
      state = sanitizeV1(record.state);
      if (state.missedWords) {
        Study.migrate(state.missedWords);
        if (!Study.problem) delete state.missedWords;
      }
    } catch (error) {
      console.warn("Could not load save:", error.message);
      return false;
    }
    return campaign.transact(() => {
      campaign.replace({ state, fight: null });
      state.hero.hp = Math.min(state.hero.hp, Hero.maxHp(state.hero));
      Quests.refresh();
      return true;
    });
  },

  /**
   * Persist the current campaign and lifetime data outside combat.
   * @param {string} slot
   * @returns {number | null} Timestamp of the saved record, or null if saving failed.
   */
  saveSlot(slot) {
    const { state, fight, meta } = campaign.getState();
    if (!state || fight) return null;
    try {
      const record = Store.writeSlot(slot, state);
      Store.saveMeta(meta);
      Bus.emit("saved", slot);
      return record.savedAt;
    } catch (error) {
      console.warn("Save failed:", error.message);
      Bus.emit("toast", { msg: "保存失败。请检查本地存储是否可用。", type: "error" });
      return null;
    }
  },

  /** Cancel a queued snapshot before it can replace an explicitly imported autosave. */
  cancelAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = undefined;
  },

  requestAutosave() {
    if (!runtime.settings.autoSave || !runtime.state) return;
    Game.cancelAutosave();
    autosaveTimer = setTimeout(() => {
      autosaveTimer = undefined;
      Game.saveSlot("auto");
    }, 300);
  },

  tick() {
    const { state, meta } = campaign.getState();
    if (!state) return;
    campaign.transact(() => {
      state.playSeconds += 1;
      meta.playSeconds += 1;
      if (meta.playSeconds % 30 === 0) Store.saveMeta(meta);
    });
  },
};
