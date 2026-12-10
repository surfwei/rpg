/* =============================================================================
   Medieval Quest - game rules
   Pure game logic with no DOM access. The UI (ui.js, main.js) listens to the
   events published on Bus and calls the functions below.

   Systems: Util, Bus, Store, Rep, Bag, Hero, Rewards, Quests, Combat,
            Economy, Crafting, World, Achievements, Game
   ============================================================================= */

import escapeHtml from 'xe-utils/escape.js';
import { DATA } from './gamedata.js';

/** @template T @typedef {T[keyof T]} CatalogEntry */
/** @typedef {import('./gamedata.js').Item} Item */
/** @typedef {CatalogEntry<typeof DATA.quests>} Quest */
/** @typedef {Quest['objectives'][number]} QuestObjective */
/** @typedef {CatalogEntry<typeof DATA.enemies>} Enemy */
/** @typedef {CatalogEntry<typeof DATA.locations>} Location */
/** @typedef {NonNullable<Location['events']>[number]} ExplorationEvent */
/** @typedef {'active' | 'ready' | 'completed'} QuestState */
/** @typedef {{state: QuestState, progress: number[], choice: string | null}} QuestEntry */
/** @typedef {{name: string, race: string, cls: string, background: string}} CharacterChoice */
/** @typedef {{ok: boolean, reason?: string}} ActionResult */
/** @typedef {{musicVolume: number, sfxVolume: number, autoSave: boolean, difficulty: string, reduceMotion: boolean}} Settings */
/** @typedef {{playSeconds: number, quests: number, kills: number, achievements: Record<string, boolean>}} Meta */
/** @typedef {{t: number, msg: string, type: string}} LogEntry */
/** @typedef {{kills: Record<string, number>, totalKills: number, crafted: number}} RunStats */
/**
 * @typedef {CharacterChoice & {
 *   level: number, xp: number, points: number, gold: number, hp: number,
 *   attrs: Record<string, number>, inventory: Record<string, number>,
 *   equipment: Record<string, string | null>, rep: Record<string, number>
 * }} HeroState
 */
/**
 * @typedef {object} WorldState
 * @property {number} time Simulated minutes since the beginning of day one.
 * @property {string} location
 * @property {Record<string, boolean>} visited
 * @property {Record<string, number>} exploreCounts
 * @property {Record<string, number>} eventCounts
 * @property {Record<string, boolean>} flags
 * @property {string | null} ending
 * @property {number} deaths
 */
/**
 * @typedef {object} GameState
 * @property {1} version
 * @property {number} playSeconds
 * @property {HeroState} hero
 * @property {WorldState} world
 * @property {Record<string, QuestEntry>} quests
 * @property {RunStats} stats
 * @property {Record<string, boolean>} achievements
 * @property {LogEntry[]} log
 */
/**
 * @typedef {object} SaveRecord
 * @property {1} version
 * @property {number} savedAt Epoch milliseconds.
 * @property {{name: string, level: number, race: string, cls: string, location: string, day: number, playSeconds: number}} summary
 * @property {GameState} state
 */
/** @typedef {{slot: string, record: SaveRecord | null}} SlotRecord */
/** @typedef {'player' | 'enemy'} CombatSide */
/** @typedef {'victory' | 'defeat' | 'fled'} FightOutcome */
/** @typedef {{id: string, turns: number, dmg?: number}} CombatStatus */
/**
 * @typedef {object} Fight
 * @property {string} enemyId
 * @property {Enemy} def
 * @property {string | null} source
 * @property {boolean} ambush
 * @property {{hp: number, maxHp: number, statuses: CombatStatus[], enraged: boolean, stunImmune: number}} enemy
 * @property {{statuses: CombatStatus[], defending: boolean, stunImmune: number}} player
 * @property {number} energy
 * @property {number} maxEnergy
 * @property {number} round
 * @property {FightOutcome | null} over
 * @property {number} actions
 */
/**
 * @typedef {object} CombatBeat
 * @property {string} kind
 * @property {string} text
 * @property {string} [statusId] Status applied or responsible for a skipped turn.
 * @property {number} amount
 * @property {CombatSide | null} target
 * @property {boolean} crit
 * @property {number} playerHp
 * @property {number} enemyHp
 * @property {number} energy
 * @property {string[]} playerStatuses
 * @property {string[]} enemyStatuses
 */
/** @typedef {{result: FightOutcome | null, enemy: Enemy, xp: number, gold: number, loot: Array<{id: string, qty: number}>, lines: string[], respawn?: {lost: number}}} CombatSummary */
/** @typedef {number | readonly number[]} Amount */
/**
 * @typedef {object} Reward
 * @property {number} [xp]
 * @property {Amount} [gold]
 * @property {Array<readonly [string, Amount] | {item: string, qty?: Amount, chance?: number}>} [items]
 * @property {Array<{item: string, qty?: number}>} [removeItems]
 * @property {Record<string, number>} [rep]
 * @property {number} [hp]
 */
/** @typedef {{requires?: {stat?: string, min?: number, item?: string, qty?: number, gold?: number}}} GatedChoice */
/** @typedef {{requiresQuest?: string, enemy?: string, lockedHint?: string, eventPool?: string[], hours?: number}} WorldAction */
/** @typedef {{text: string, lines: string[], fight: string | null}} EventResolution */

/* ---------------------------------------------------------------------------
   Utilities and event bus
   --------------------------------------------------------------------------- */

/** Shared rules for random rolls, bounds, and safe text interpolation. */
export const Util = {
    /** Sample the unit interval, excluding 1. */
    rand: () => Math.random(),
    /**
     * Roll a uniformly distributed integer between two inclusive bounds.
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    randInt(min, max) { return Math.floor(Util.rand() * (max - min + 1)) + min; },
    /**
     * Roll an inclusive range or pass through a fixed amount.
     * @param {Amount} value
     * @returns {number}
     */
    range(value) { return Array.isArray(value) ? Util.randInt(value[0], value[1]) : value; },
    /**
     * Pick an entry uniformly without copying or rearranging the list.
     * @template T
     * @param {readonly T[]} list
     * @returns {T | undefined}
     */
    pick(list) { return list[Math.floor(Util.rand() * list.length)]; },
    /**
     * Restrict a number to the given inclusive bounds.
     * @param {number} value
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    clamp(value, min, max) { return Math.max(min, Math.min(max, value)); },
    /**
     * Test a probability against one random draw.
     * @param {number} p
     * @returns {boolean}
     */
    chance(p) { return Util.rand() < p; },
    /**
     * Pick one entry with probability proportional to its weight.
     * @template T
     * @param {readonly T[]} entries
     * @param {(entry: T) => number} weightOf
     * @returns {T | undefined}
     */
    weightedPick(entries, weightOf) {
        /** @type {number} Total size of the weighted interval. */
        const total = entries.reduce((sum, e) => sum + weightOf(e), 0);
        /** @type {number} Remaining distance into the weighted interval. */
        let roll = Util.rand() * total;
        for (/** @type {T} */ const entry of entries) {
            roll -= weightOf(entry);
            if (roll <= 0) return entry;
        }
        return entries[entries.length - 1];
    },
    /**
     * Escape a value for interpolation in text or a quoted HTML attribute.
     * @param {unknown} text
     * @returns {string}
     */
    escape(text) { return escapeHtml(String(text)); }
};

/** Synchronous notifications from gameplay systems to their consumers. */
export const Bus = {
    /** @type {Record<string, Array<(payload: *) => void>>} */
    handlers: {},
    /**
     * Register a handler for a game event.
     * @param {string} name
     * @param {(payload: *) => void} fn
     */
    on(name, fn) { (Bus.handlers[name] = Bus.handlers[name] || []).push(fn); },
    /**
     * Deliver a game event in registration order.
     * @param {string} name
     * @param {*} [payload]
     */
    emit(name, payload) { (Bus.handlers[name] || []).forEach(fn => fn(payload)); }
};

/* ---------------------------------------------------------------------------
   Persistent storage: settings, lifetime stats and save slots
   --------------------------------------------------------------------------- */

/** v1 save slots, player settings, and lifetime progress in browser storage. */
export const Store = {
    /** @type {string[]} Autosave and manual slots, in display order. */
    SLOTS: ['auto', '1', '2', '3'],
    /** @type {Record<string, string>} Session fallback when localStorage is blocked. */
    memory: {},
    /** Stable v1 storage keys shared by all sessions on the same origin. */
    keys: {
        settings: 'mq.settings.v1',
        meta: 'mq.meta.v1',
        /** @param {string} slot */
        save: slot => `mq.save.v1.${slot}`
    },

    /**
     * Read a raw storage value.
     * @param {string} key
     * @returns {string | null}
     */
    get(key) {
        try { return window.localStorage.getItem(key); } catch (e) { return Store.memory[key] || null; }
    },
    /**
     * Write a raw storage value.
     * @param {string} key
     * @param {string} value
     */
    set(key, value) {
        try { window.localStorage.setItem(key, value); } catch (e) { Store.memory[key] = value; }
    },
    /**
     * Remove a storage entry.
     * @param {string} key
     */
    remove(key) {
        try { window.localStorage.removeItem(key); } catch (e) { delete Store.memory[key]; }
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
        try { return JSON.parse(raw); } catch (e) { return fallback; }
    },

    /** @returns {Settings} Initial settings, including the device's reduced-motion preference. */
    defaultSettings() {
        /** @type {boolean} Whether the player requested reduced motion at OS level. */
        const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        return { musicVolume: 0.35, sfxVolume: 0.7, autoSave: true, difficulty: 'normal', reduceMotion: !!reduce };
    },
    /** @returns {Settings} Saved settings with defaults applied to missing entries. */
    loadSettings() {
        /** @type {Partial<Settings>} Previously stored overrides. */
        const saved = Store.getJson(Store.keys.settings, {});
        /** @type {Settings} Complete preferences for the current session. */
        const settings = Object.assign(Store.defaultSettings(), saved);
        if (!DATA.DIFFICULTY[settings.difficulty]) settings.difficulty = 'normal';
        return settings;
    },
    /**
     * Persist player settings.
     * @param {Settings} settings
     */
    saveSettings(settings) { Store.set(Store.keys.settings, JSON.stringify(settings)); },

    /** @returns {Meta} Lifetime counters and achievement flags. */
    loadMeta() {
        return Object.assign({ playSeconds: 0, quests: 0, kills: 0, achievements: {} }, Store.getJson(Store.keys.meta, {}));
    },
    /**
     * Persist lifetime progress separately from the active campaign.
     * @param {Meta} meta
     */
    saveMeta(meta) { Store.set(Store.keys.meta, JSON.stringify(meta)); },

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
                day: World.clock(state).day,
                playSeconds: state.playSeconds
            },
            state
        };
        Store.set(Store.keys.save(slot), JSON.stringify(record));
        return record;
    },
    /**
     * Clear one save slot without touching shared settings or lifetime progress.
     * @param {string} slot
     */
    deleteSlot(slot) { Store.remove(Store.keys.save(slot)); },
    /** @returns {SlotRecord[]} Save slots and their records in display order. */
    listSlots() { return Store.SLOTS.map(slot => ({ slot, record: Store.readSlot(slot) })); },
    /** @returns {SlotRecord | null} Most recently saved campaign and its slot. */
    latest() {
        /** @type {SlotRecord[]} Occupied slots eligible for Continue. */
        const found = Store.listSlots().filter(s => s.record);
        found.sort((a, b) => b.record.savedAt - a.record.savedAt);
        return found[0] || null;
    },
    /** Reset all game saves, lifetime progress, and settings. */
    clearAll() {
        Store.SLOTS.forEach(Store.deleteSlot);
        Store.remove(Store.keys.meta);
        Store.remove(Store.keys.settings);
    }
};

/* ---------------------------------------------------------------------------
   Reputation
   --------------------------------------------------------------------------- */

/** Standing with each of the world's factions. */
export const Rep = {
    /**
     * Change standing within the reputation bounds and log the applied difference.
     * @param {string} faction
     * @param {number} amount
     * @returns {number | null} Applied change or null for an unknown faction.
     */
    change(faction, amount) {
        /** @type {Record<string, number>} Current faction standings. */
        const rep = Game.state.hero.rep;
        if (!(faction in rep)) return null;
        /** @type {number} Starting standing. */
        const before = rep[faction];
        rep[faction] = Util.clamp(before + amount, -100, 100);
        /** @type {number} Actual change after applying reputation bounds. */
        const delta = rep[faction] - before;
        if (delta !== 0) {
            /** @type {string} Display prefix for a gain. */
            const sign = delta > 0 ? '+' : '';
            Game.log(`${DATA.FACTIONS[faction].name}声望 ${sign}${delta}。`, delta > 0 ? 'good' : 'bad');
        }
        return delta;
    },
    /**
     * Read a faction's current standing.
     * @param {string} faction
     * @returns {number}
     */
    value(faction) { return Game.state.hero.rep[faction] || 0; },
    /**
     * Describe which tier a numeric standing belongs to.
     * @param {number} value
     * @returns {string}
     */
    title(value) {
        if (value <= -50) return '憎恨';
        if (value <= -15) return '不信任';
        if (value < 15) return '中立';
        if (value < 40) return '尊重';
        if (value < 70) return '敬重';
        return '崇敬';
    }
};

/* ---------------------------------------------------------------------------
   Inventory
   --------------------------------------------------------------------------- */

/** Carried item stacks, excluding currently equipped items. */
export const Bag = {
    /**
     * Add to the stack for an item.
     * @param {string} id
     * @param {number} [qty=1]
     */
    add(id, qty = 1) {
        if (!DATA.items[id]) throw new Error(`Unknown item: ${id}`);
        /** @type {Record<string, number>} Stacks by item ID. */
        const inv = Game.state.hero.inventory;
        inv[id] = (inv[id] || 0) + qty;
    },
    /**
     * Remove an item quantity only when the full amount is available.
     * @param {string} id
     * @param {number} [qty=1]
     * @returns {boolean}
     */
    remove(id, qty = 1) {
        /** @type {Record<string, number>} Stacks by item ID. */
        const inv = Game.state.hero.inventory;
        if ((inv[id] || 0) < qty) return false;
        inv[id] -= qty;
        if (inv[id] <= 0) delete inv[id];
        return true;
    },
    /**
     * Read the carried quantity of an item.
     * @param {string} id
     * @returns {number}
     */
    count(id) { return Game.state.hero.inventory[id] || 0; },
    /** @type {Record<string, number>} Sort rank for inventory display groups. */
    typeOrder: { weapon: 0, armor: 1, trinket: 2, consumable: 3, material: 4, junk: 5, quest: 6 },
    /** @returns {Array<{item: Item, qty: number}>} Known stacks sorted by type and name. */
    list() {
        return Object.entries(Game.state.hero.inventory)
            .map(([id, qty]) => ({ item: DATA.items[id], qty }))
            .filter(entry => entry.item)
            .sort((a, b) => (Bag.typeOrder[a.item.type] - Bag.typeOrder[b.item.type]) || a.item.name.localeCompare(b.item.name));
    }
};

/* ---------------------------------------------------------------------------
   The hero: attributes, equipment, levelling
   --------------------------------------------------------------------------- */

/** Character creation, effective stats, and equipment management. */
export const Hero = {
    /**
     * Create the initial hero from the character-creation choices.
     * @param {CharacterChoice} choice
     * @returns {HeroState}
     */
    create({ name, race, cls, background }) {
        /** Selected race. */
        const r = DATA.races[race];
        /** Selected class. */
        const c = DATA.classes[cls];
        /** Selected background. */
        const b = DATA.backgrounds[background];
        if (!r || !c || !b) throw new Error('Invalid character choices');
        /** @type {Record<string, number>} The permanent attributes before any equipment bonuses. */
        const attrs = {};
        Object.keys(DATA.STATS).forEach(k => {
            attrs[k] = DATA.BASE_ATTRIBUTE + (r.stats[k] || 0) + (c.stats[k] || 0) + (b.stats[k] || 0);
        });
        /** @type {HeroState} Initial hero save state. */
        const hero = {
            name, race, cls, background,
            level: 1, xp: 0, points: 0, gold: b.gold,
            attrs, hp: 1,
            inventory: {},
            equipment: { weapon: null, head: null, chest: null, trinket: null },
            rep: { the_crown: 0, merchants_guild: 0, common_folk: 0 }
        };
        return hero;
    },

    /**
     * Combine the passive bonuses from race and background.
     * @param {HeroState} [hero]
     * @returns {Record<string, number>}
     */
    mods(hero = Game.state.hero) {
        /** @type {Record<string, number>} Passive modifiers by effect. */
        const total = { armor: 0, crit: 0, xpMult: 0, goldMult: 0, discount: 0, energy: 0, rage: 0 };
        [DATA.races[hero.race].mods, DATA.backgrounds[hero.background].mods].forEach(m => {
            Object.keys(m || {}).forEach(k => { total[k] = (total[k] || 0) + m[k]; });
        });
        return total;
    },

    /**
     * Combine permanent attributes with bonuses from equipped items.
     * @param {HeroState} [hero]
     * @returns {Record<string, number>}
     */
    attrs(hero = Game.state.hero) {
        /** @type {Record<string, number>} Effective attribute scores. */
        const total = Object.assign({}, hero.attrs);
        Object.values(hero.equipment).forEach(id => {
            /** Item equipped in the current slot, if any. */
            const item = id && DATA.items[id];
            if (item && item.bonus) Object.keys(item.bonus).forEach(k => { total[k] += item.bonus[k]; });
        });
        return total;
    },

    /**
     * Calculate maximum health from effective constitution, level, and class.
     * @param {HeroState} [hero]
     * @returns {number}
     */
    maxHp(hero = Game.state.hero) {
        return 12 + Hero.attrs(hero).con * 2 + hero.level * 5 + DATA.classes[hero.cls].hp;
    },
    /**
     * Calculate starting combat energy from class, effective intelligence, and passives.
     * @param {HeroState} [hero]
     * @returns {number}
     */
    maxEnergy(hero = Game.state.hero) {
        return DATA.classes[hero.cls].energy + Hero.mods(hero).energy + Math.floor(Hero.attrs(hero).int / 4);
    },
    /**
     * Combine passive armour and armour granted by equipment.
     * @param {HeroState} [hero]
     * @returns {number}
     */
    armor(hero = Game.state.hero) {
        /** @type {number} Armour accumulated across equipment slots. */
        let armor = Hero.mods(hero).armor;
        Object.values(hero.equipment).forEach(id => {
            /** Item equipped in the current slot, if any. */
            const item = id && DATA.items[id];
            if (item && item.armor) armor += item.armor;
        });
        return armor;
    },
    /**
     * Calculate base critical-hit probability.
     * @param {HeroState} [hero]
     * @returns {number}
     */
    critChance(hero = Game.state.hero) {
        return 0.05 + Hero.attrs(hero).dex * 0.004 + Hero.mods(hero).crit;
    },
    /**
     * Read the hero's weapon or the unarmed damage profile.
     * @param {HeroState} [hero]
     * @returns {Pick<Item, 'id' | 'name' | 'damage' | 'scale' | 'icon'>}
     */
    weapon(hero = Game.state.hero) {
        /** Weapon in the hero's equipped weapon slot, if any. */
        const item = hero.equipment.weapon && DATA.items[hero.equipment.weapon];
        return item || { id: 'fists', name: '赤手空拳', damage: [1, 3], scale: 'str', icon: '👊' };
    },
    /**
     * Read the cumulative experience required for a level.
     * @param {number} level
     * @returns {number}
     */
    xpForLevel(level) { return DATA.LEVEL_XP[level - 1]; },
    /**
     * Read the next level threshold, or null once at the level cap.
     * @param {HeroState} [hero]
     * @returns {number | null}
     */
    xpToNext(hero = Game.state.hero) {
        return hero.level >= DATA.MAX_LEVEL ? null : DATA.LEVEL_XP[hero.level];
    },

    /**
     * Restore health up to the current maximum.
     * @param {number} amount
     * @returns {number} Actual health restored.
     */
    heal(amount) {
        /** @type {HeroState} Hero receiving healing. */
        const hero = Game.state.hero;
        /** @type {number} Health before healing. */
        const before = hero.hp;
        hero.hp = Util.clamp(hero.hp + amount, 0, Hero.maxHp());
        return hero.hp - before;
    },

    /**
     * Apply experience and level up at each crossed threshold.
     * @param {number} amount
     * @returns {number} Experience after passive modifiers.
     */
    addXp(amount) {
        /** @type {HeroState} Hero receiving experience. */
        const hero = Game.state.hero;
        /** @type {number} Award after the passive experience modifier. */
        const gained = Math.round(amount * (1 + Hero.mods().xpMult));
        if (hero.level >= DATA.MAX_LEVEL) return gained;
        hero.xp += gained;
        while (hero.level < DATA.MAX_LEVEL && hero.xp >= DATA.LEVEL_XP[hero.level]) {
            /** @type {number} Maximum health at the old level. */
            const hpBefore = Hero.maxHp();
            hero.level += 1;
            hero.points += DATA.POINTS_PER_LEVEL;
            hero.hp = Math.min(Hero.maxHp(), hero.hp + (Hero.maxHp() - hpBefore) + Math.round(Hero.maxHp() * 0.25));
            Game.log(`你升到了 ${hero.level} 级！还有 ${hero.points} 点属性点可以分配。`, 'good');
            Bus.emit('levelup', hero.level);
        }
        if (hero.level >= 5) Achievements.unlock('veteran');
        return gained;
    },

    /**
     * Spend one unassigned point on a permanent attribute.
     * @param {string} attr
     * @returns {boolean}
     */
    spendPoint(attr) {
        /** @type {HeroState} Hero whose attributes are being changed. */
        const hero = Game.state.hero;
        if (hero.points <= 0 || !(attr in hero.attrs)) return false;
        /** @type {number} Maximum health before spending the point. */
        const hpBefore = Hero.maxHp();
        hero.attrs[attr] += 1;
        hero.points -= 1;
        hero.hp += Hero.maxHp() - hpBefore;
        return true;
    },

    /**
     * Check equipment requirements against the hero's effective attributes.
     * @param {Item} item
     * @param {HeroState} [hero]
     * @returns {{ok: boolean, missing: string[]}}
     */
    meetsRequirements(item, hero = Game.state.hero) {
        /** @type {Record<string, number>} Effective attribute scores. */
        const attrs = Hero.attrs(hero);
        /** @type {string[]} IDs of the attributes below the item's requirements. */
        const missing = Object.keys(item.req || {}).filter(k => attrs[k] < item.req[k]);
        return { ok: missing.length === 0, missing: missing.map(k => `${DATA.STATS[k].short} ${item.req[k]}`) };
    },

    /**
     * Equip a carried item and return the replaced item to the bag.
     * @param {string} id
     * @returns {ActionResult & {slot?: string, previous?: string | null}}
     */
    equip(id) {
        /** @type {HeroState} Hero whose gear changes. */
        const hero = Game.state.hero;
        /** @type {Item} Candidate item from the catalog. */
        const item = DATA.items[id];
        /** @type {string | undefined} Target equipment slot, if the item can be worn. */
        const slot = item && (item.type === 'weapon' ? 'weapon' : item.slot);
        if (!slot || !(slot in hero.equipment)) return { ok: false, reason: '无法装备这件物品。' };
        if (Bag.count(id) < 1) return { ok: false, reason: '你没有这件物品。' };
        /** Requirement check for the candidate gear. */
        const req = Hero.meetsRequirements(item);
        if (!req.ok) return { ok: false, reason: `装备${item.name}需要满足以下属性要求：${req.missing.join('、')}。` };
        /** @type {string | null} Previously equipped item ID. */
        const previous = hero.equipment[slot];
        Bag.remove(id, 1);
        if (previous) Bag.add(previous, 1);
        hero.equipment[slot] = id;
        hero.hp = Math.min(hero.hp, Hero.maxHp());
        return { ok: true, slot, previous };
    },

    /**
     * Return the equipped item from one slot to the bag.
     * @param {string} slot
     * @returns {boolean}
     */
    unequip(slot) {
        /** @type {HeroState} Hero whose gear changes. */
        const hero = Game.state.hero;
        /** @type {string | null} Equipped item ID. */
        const id = hero.equipment[slot];
        if (!id) return false;
        Bag.add(id, 1);
        hero.equipment[slot] = null;
        hero.hp = Math.min(hero.hp, Hero.maxHp());
        return true;
    },

    /**
     * Use a healing consumable outside combat.
     * @param {string} id
     * @returns {ActionResult & {healed?: number}}
     */
    useItem(id) {
        /** @type {Item} Candidate consumable from the catalog. */
        const item = DATA.items[id];
        if (!item || item.type !== 'consumable') return { ok: false, reason: '无法使用这件物品。' };
        if (Bag.count(id) < 1) return { ok: false, reason: '你没有这件物品。' };
        /** Effects provided by the chosen consumable. */
        const effect = item.effect;
        if (!effect.heal || item.combatOnly) return { ok: false, reason: `${item.name}只能在战斗中使用。` };
        if (Game.state.hero.hp >= Hero.maxHp()) return { ok: false, reason: '你的生命已满。' };
        Bag.remove(id, 1);
        /** @type {number} Actual health restored. */
        const healed = Hero.heal(effect.heal);
        Game.log(`你使用了${item.name}，恢复了 ${healed} 点生命。`, 'good');
        return { ok: true, healed };
    }
};

/* ---------------------------------------------------------------------------
   Rewards (shared by quests, events and combat)
   --------------------------------------------------------------------------- */

/** Shared experience, currency, item, reputation, and health effects. */
const Rewards = {
    /**
     * Apply reward effects and return human-readable summaries.
     * @param {Reward} [reward]
     * @param {{goldBonus?: boolean}} [options]
     * @returns {string[]}
     */
    grant(reward = {}, { goldBonus = false } = {}) {
        /** @type {HeroState} Hero receiving the reward. */
        const hero = Game.state.hero;
        /** @type {string[]} Display lines for effects that were applied. */
        const lines = [];
        if (reward.xp) {
            /** @type {number} Experience after passive modifiers. */
            const xp = Hero.addXp(reward.xp);
            lines.push(`+${xp} 经验`);
        }
        if (reward.gold) {
            /** @type {number} Rolled gold amount before any passive bonus. */
            let gold = Util.range(reward.gold);
            if (goldBonus && gold > 0) gold = Math.round(gold * (1 + Hero.mods().goldMult));
            if (gold !== 0) {
                hero.gold = Math.max(0, hero.gold + gold);
                lines.push(gold > 0 ? `+${gold} 金币` : `${gold} 金币`);
                Achievements.check();
            }
        }
        (reward.items || []).forEach(entry => {
            /** Item ID and fixed or rolled stack size, normalized from either reward format. */
            const [id, qty] = Array.isArray(entry) ? entry : [entry.item, entry.qty];
            if (entry.chance !== undefined && !Util.chance(entry.chance)) return;
            /** @type {number} Rolled quantity, defaulting to one. */
            const amount = Util.range(qty || 1);
            if (amount > 0) {
                Bag.add(id, amount);
                lines.push(`${DATA.items[id].name}${amount > 1 ? ' ×' + amount : ''}`);
            }
        });
        (reward.removeItems || []).forEach(({ item, qty }) => {
            if (Bag.remove(item, qty || 1)) lines.push(`消耗：${DATA.items[item].name}`);
        });
        Object.keys(reward.rep || {}).forEach(f => {
            /** @type {number | null} Actual change in standing. */
            const delta = Rep.change(f, reward.rep[f]);
            if (delta) lines.push(`${DATA.FACTIONS[f].name}声望 ${delta > 0 ? '+' : ''}${delta}`);
        });
        if (reward.hp) {
            if (reward.hp > 0) {
                /** @type {number} Actual health restored. */
                const healed = Hero.heal(reward.hp);
                if (healed) lines.push(`+${healed} 生命`);
            } else {
                /** @type {number} Nonlethal health loss. */
                const hurt = Math.min(-reward.hp, hero.hp - 1);
                hero.hp -= hurt;
                if (hurt) lines.push(`-${hurt} 生命`);
            }
        }
        return lines;
    }
};

/* ---------------------------------------------------------------------------
   Quests
   --------------------------------------------------------------------------- */

/** Quest availability, objective tracking, and branching turn-ins. */
export const Quests = {
    /**
     * Read an existing quest progress entry.
     * @param {string} id
     * @returns {QuestEntry | null}
     */
    entry(id) { return Game.state.quests[id] || null; },
    /**
     * Read the quest state without requiring a progress entry.
     * @param {string} id
     * @returns {QuestState | 'unstarted'}
     */
    status(id) {
        /** @type {QuestEntry | null} Progress entry for the requested quest. */
        const e = Quests.entry(id);
        return e ? e.state : 'unstarted';
    },
    /**
     * Check whether the quest is still tracking objectives.
     * @param {string} id
     * @returns {boolean}
     */
    isActive(id) { return Quests.status(id) === 'active'; },
    /**
     * Check whether the quest is in progress or ready to turn in.
     * @param {string} id
     * @returns {boolean}
     */
    isOpen(id) { return ['active', 'ready'].includes(Quests.status(id)); },
    /**
     * Check whether the quest has been turned in.
     * @param {string} id
     * @returns {boolean}
     */
    isCompleted(id) { return Quests.status(id) === 'completed'; },

    /**
     * Check whether all prerequisites have been completed.
     * @param {string} id
     * @returns {boolean}
     */
    unlocked(id) {
        /** @type {Quest} Quest whose prerequisites are being checked. */
        const q = DATA.quests[id];
        return (q.requires || []).every(r => Quests.isCompleted(r));
    },
    /**
     * List available new quests given by an NPC.
     * @param {string} npcId
     * @returns {Quest[]}
     */
    offeredBy(npcId) {
        return Object.values(DATA.quests).filter(q => q.giver === npcId && Quests.status(q.id) === 'unstarted' && Quests.unlocked(q.id));
    },
    /**
     * List quests ready to turn in to an NPC.
     * @param {string} npcId
     * @returns {Quest[]}
     */
    readyAt(npcId) {
        return Object.values(DATA.quests).filter(q => q.turnIn === npcId && Quests.status(q.id) === 'ready');
    },
    /**
     * List unfinished quests that will be turned in to an NPC.
     * @param {string} npcId
     * @returns {Quest[]}
     */
    activeAt(npcId) {
        return Object.values(DATA.quests).filter(q => q.turnIn === npcId && Quests.status(q.id) === 'active');
    },

    /**
     * Start tracking a quest and check any objectives already satisfied.
     * @param {string} id
     * @returns {boolean}
     */
    start(id) {
        /** @type {Quest} Candidate quest definition. */
        const q = DATA.quests[id];
        if (!q || Quests.status(id) !== 'unstarted') return false;
        Game.state.quests[id] = { state: 'active', progress: q.objectives.map(() => 0), choice: null };
        Game.log(`新任务：${q.title}`, 'quest');
        Bus.emit('toast', { msg: `已接取任务：${q.title}`, type: 'quest' });
        Bus.emit('sfx', 'quest');
        Quests.refresh();
        return true;
    },

    /**
     * Read objective progress, capping it at completion.
     * @param {string} id
     * @param {number} index
     * @returns {number}
     */
    objectiveProgress(id, index) {
        /** @type {Quest} Quest containing the objective. */
        const q = DATA.quests[id];
        /** @type {QuestObjective} Objective whose progress is requested. */
        const obj = q.objectives[index];
        /** @type {QuestEntry | null} Saved counters for the quest. */
        const entry = Quests.entry(id);
        if (!entry) return 0;
        if (obj.type === 'collect') return Math.min(Bag.count(obj.item), obj.count);
        return Math.min(entry.progress[index] || 0, obj.count || 1);
    },
    /**
     * Read the target count, defaulting single-step objectives to one.
     * @param {QuestObjective} obj
     * @returns {number}
     */
    objectiveNeeded(obj) { return obj.count || 1; },
    /**
     * Check an objective against its target count.
     * @param {string} id
     * @param {number} index
     * @returns {boolean}
     */
    objectiveDone(id, index) {
        return Quests.objectiveProgress(id, index) >= Quests.objectiveNeeded(DATA.quests[id].objectives[index]);
    },

    /** Re-evaluate every open quest: moves quests between "active" and "ready". */
    refresh() {
        Object.keys(Game.state.quests).forEach(id => {
            /** @type {QuestEntry} Progress entry being reconciled. */
            const entry = Game.state.quests[id];
            if (entry.state === 'completed') return;
            /** @type {Quest} Definition of the open quest. */
            const q = DATA.quests[id];
            /** @type {boolean} Whether all objectives currently meet their targets. */
            const done = q.objectives.every((o, i) => Quests.objectiveDone(id, i));
            if (done && entry.state === 'active') {
                entry.state = 'ready';
                Game.log(`已达成《${q.title}》的目标。去找${DATA.npcs[q.turnIn].name}交付任务。`, 'quest');
                Bus.emit('toast', { msg: `目标已达成：${q.title}`, type: 'quest' });
                Bus.emit('sfx', 'quest');
            } else if (!done && entry.state === 'ready') {
                entry.state = 'active';
            }
        });
        Bus.emit('update');
    },

    /**
     * Advance each matching objective once, then reconcile quest states.
     * @param {string} type
     * @param {(objective: QuestObjective) => boolean} matcher
     * @returns {boolean} Whether any objective counter changed.
     */
    advance(type, matcher) {
        /** @type {boolean} Whether the event advanced at least one objective. */
        let changed = false;
        Object.keys(Game.state.quests).forEach(id => {
            /** @type {QuestEntry} Progress entry for the current quest. */
            const entry = Game.state.quests[id];
            if (entry.state !== 'active') return;
            DATA.quests[id].objectives.forEach((obj, i) => {
                if (obj.type !== type || !matcher(obj)) return;
                /** @type {number} Target count for the matching objective. */
                const need = Quests.objectiveNeeded(obj);
                if ((entry.progress[i] || 0) >= need) return;
                entry.progress[i] = (entry.progress[i] || 0) + 1;
                changed = true;
                Bus.emit('toast', { msg: `${DATA.quests[id].title}：${obj.text}（${Math.min(entry.progress[i], need)}/${need}）`, type: 'quest' });
            });
        });
        Quests.refresh();
        return changed;
    },
    /**
     * Record an enemy defeat for relevant kill objectives.
     * @param {string} enemyId
     */
    onKill(enemyId) {
        Quests.advance('kill', obj => [].concat(obj.target).includes(enemyId));
    },
    /**
     * Record local exploration for relevant objectives.
     * @param {string} loc
     */
    onExplore(loc) { Quests.advance('explore', obj => obj.location === loc); },
    /**
     * Record crafting a recipe for relevant objectives.
     * @param {string} recipe
     */
    onCraft(recipe) { Quests.advance('craft', obj => obj.recipe === recipe); },
    /**
     * Record speaking to an NPC for relevant objectives.
     * @param {string} npc
     */
    onTalk(npc) { Quests.advance('talk', obj => obj.npc === npc); },

    /**
     * Check the attribute gate on a quest outcome.
     * @param {GatedChoice} choice
     * @returns {ActionResult}
     */
    choiceAvailable(choice) {
        if (!choice.requires) return { ok: true };
        /** Attribute and minimum required for this outcome. */
        const r = choice.requires;
        if (r.stat && Hero.attrs()[r.stat] < r.min) return { ok: false, reason: `需要${DATA.STATS[r.stat].name}达到 ${r.min}` };
        return { ok: true };
    },

    /**
     * Turn in a ready quest and award its configured outcome.
     * @param {string} id
     * @param {string} [choiceId] Required when the quest branches.
     */
    turnIn(id, choiceId) {
        /** @type {Quest} Quest definition used for the turn-in. */
        const q = DATA.quests[id];
        /** @type {QuestEntry | null} Campaign progress entry. */
        const entry = Quests.entry(id);
        if (!q || !entry || entry.state !== 'ready') return null;
        /** Chosen quest outcome, if the quest branches. */
        let choice = null;
        if (q.choices) {
            choice = q.choices.find(c => c.id === choiceId);
            if (!choice || !Quests.choiceAvailable(choice).ok) return null;
        }
        q.objectives.forEach(obj => {
            if (obj.type === 'collect' && obj.consume) Bag.remove(obj.item, obj.count);
        });
        if (choice && choice.consume) Bag.remove('oakvale_seal', 1);
        entry.state = 'completed';
        entry.choice = choiceId || null;
        /** @type {string[]} Summaries of the awarded effects. */
        const lines = Rewards.grant(choice ? choice.reward : q.reward);
        if (q.reward && choice) lines.push(...Rewards.grant(q.reward));
        Game.meta.quests += 1;
        Game.log(`任务完成：${q.title}`, 'quest');
        Bus.emit('sfx', 'success');
        if (choice && choice.ending) {
            Game.state.world.ending = choice.ending;
            Achievements.unlock('hero');
        }
        Achievements.check();
        Quests.refresh();
        Game.requestAutosave();
        return { quest: q, choice, lines };
    },

    /** @returns {number} Quests turned in for the current campaign. */
    completedCount() { return Object.values(Game.state.quests).filter(e => e.state === 'completed').length; }
};

/* ---------------------------------------------------------------------------
   Combat
   --------------------------------------------------------------------------- */

/** Turn-based fights and the combat beats played back by the interface. */
export const Combat = {
    /** @type {Fight | null} The current encounter, if any. */
    active: null,

    /**
     * Convert an armour rating to a damage multiplier.
     * @param {number} armor
     * @returns {number}
     */
    armorFactor(armor) { return 100 / (100 + armor * 6); },
    /**
     * Apply armour to damage, with a minimum of one.
     * @param {number} damage
     * @param {number} armor
     * @returns {number}
     */
    reduce(damage, armor) { return Math.max(1, Math.round(damage * Combat.armorFactor(armor))); },

    /**
     * Initialize a fight at the current difficulty.
     * @param {string} enemyId
     * @param {{source?: string | null, ambush?: boolean}} [options]
     * @returns {Fight}
     */
    start(enemyId, { source = null, ambush = false } = {}) {
        /** @type {Enemy} Enemy definition for the encounter. */
        const def = DATA.enemies[enemyId];
        /** Active difficulty's enemy stat multipliers. */
        const diff = DATA.DIFFICULTY[Game.settings.difficulty];
        /** @type {number} Enemy health at the current difficulty. */
        const maxHp = Math.round(def.hp * diff.enemyHealth);
        Combat.active = {
            enemyId, def, source, ambush,
            enemy: { hp: maxHp, maxHp, statuses: [], enraged: false, stunImmune: 0 },
            player: { statuses: [], defending: false, stunImmune: 0 },
            energy: Hero.maxEnergy(), maxEnergy: Hero.maxEnergy(),
            round: 1, over: null, actions: 0
        };
        Game.log(def.intro, 'combat');
        Bus.emit('sfx', 'attack');
        return Combat.active;
    },

    /**
     * Capture combat values at one beat for playback by the controller.
     * @param {Partial<CombatBeat>} partial
     * @returns {CombatBeat}
     */
    snapshot(partial) {
        /** Active encounter at the moment of the beat. */
        const c = Combat.active;
        return Object.assign({
            kind: 'info', text: '', amount: 0, target: null, crit: false,
            playerHp: Game.state.hero.hp, enemyHp: c.enemy.hp,
            energy: c.energy,
            playerStatuses: c.player.statuses.map(s => s.id),
            enemyStatuses: c.enemy.statuses.map(s => s.id)
        }, partial);
    },

    /**
     * Apply or refresh a status. A stun cannot repeat on the very next turn.
     * @param {CombatSide} side
     * @param {CombatStatus} status
     * @returns {boolean} Whether the status was applied.
     */
    addStatus(side, status) {
        /** Current fight and its status lists. */
        const c = Combat.active;
        /** Combatant receiving the status. */
        const target = side === 'enemy' ? c.enemy : c.player;
        if (status.id === 'stun' && target.stunImmune > 0) return false;
        /** @type {CombatStatus | undefined} Current instance of the same status. */
        const existing = target.statuses.find(s => s.id === status.id);
        if (existing) {
            existing.turns = Math.max(existing.turns, status.turns);
            existing.dmg = Math.max(existing.dmg || 0, status.dmg || 0);
        } else {
            target.statuses.push({ id: status.id, turns: status.turns, dmg: status.dmg || 0 });
        }
        return true;
    },

    /**
     * Apply damage-over-time statuses, age them, and remove expired ones.
     * @param {CombatSide} side
     * @returns {CombatBeat[]}
     */
    tickStatuses(side) {
        /** Current fight and its status lists. */
        const c = Combat.active;
        /** @type {CombatStatus[]} Statuses on the combatant taking the turn. */
        const list = side === 'player' ? c.player.statuses : c.enemy.statuses;
        /** @type {CombatBeat[]} Playback beats for damage-over-time effects. */
        const beats = [];
        list.forEach(s => {
            /** Rules and display metadata for the ticking status. */
            const info = DATA.STATUSES[s.id];
            if (!info.dot) return;
            if (side === 'player') {
                /** @type {number} Damage capped at the player's remaining health. */
                const hurt = Math.min(s.dmg, Math.max(0, Game.state.hero.hp));
                Game.state.hero.hp -= hurt;
                beats.push(Combat.snapshot({ kind: 'dot', target: 'player', amount: hurt, text: `你因${info.name}受到 ${hurt} 点伤害。` }));
            } else {
                c.enemy.hp = Math.max(0, c.enemy.hp - s.dmg);
                beats.push(Combat.snapshot({ kind: 'dot', target: 'enemy', amount: s.dmg, text: `${c.def.name}因${info.name}受到 ${s.dmg} 点伤害。` }));
            }
        });
        list.forEach(s => { if (DATA.STATUSES[s.id].dot) s.turns -= 1; });
        /** @type {CombatStatus[]} Effects that should remain after this tick. */
        const keep = list.filter(s => s.turns > 0 || s.id === 'stun');
        list.length = 0;
        keep.forEach(s => list.push(s));
        return beats;
    },

    /**
     * Record victory or defeat when either side has no health remaining.
     * @param {CombatBeat[]} beats
     * @returns {boolean} Whether the encounter has ended.
     */
    checkOver(beats) {
        /** Encounter being checked for a terminal outcome. */
        const c = Combat.active;
        if (c.over) return true;
        if (c.enemy.hp <= 0) {
            c.over = 'victory';
            beats.push(Combat.snapshot({ kind: 'end', text: `${c.def.name}倒下了！` }));
            return true;
        }
        if (Game.state.hero.hp <= 0) {
            Game.state.hero.hp = 0;
            c.over = 'defeat';
            beats.push(Combat.snapshot({ kind: 'end', text: '你倒在地上，眼前渐渐暗了下去……' }));
            return true;
        }
        return false;
    },

    /**
     * Choose the verb used to narrate attacks with a weapon.
     * @param {Pick<Item, 'id'>} weapon
     * @returns {string}
     */
    weaponVerb(weapon) {
        /** @type {string} Equipment ID used to identify the weapon family. */
        const id = weapon.id;
        if (/bow/.test(id)) return '射击';
        if (/dagger/.test(id)) return '用匕首刺向';
        if (/staff/.test(id)) return '挥杖击向';
        if (/axe/.test(id)) return '抡斧劈向';
        if (/sword|blade/.test(id)) return '挥剑斩向';
        return '攻击';
    },

    /**
     * Roll weapon damage before armour, including scaling and rage.
     * @param {number} [multiplier=1]
     * @returns {number}
     */
    rawWeaponDamage(multiplier = 1) {
        /** Equipped or unarmed damage profile. */
        const weapon = Hero.weapon();
        /** @type {Record<string, number>} Effective attributes for weapon scaling. */
        const attrs = Hero.attrs();
        /** @type {number} Weapon roll plus the scaling attribute's contribution. */
        const base = Util.randInt(weapon.damage[0], weapon.damage[1]) + Math.floor(attrs[weapon.scale] / 4);
        return base * multiplier * Combat.rageMultiplier();
    },

    /** @returns {number} Damage multiplier at the hero's current health. */
    rageMultiplier() {
        /** @type {HeroState} Hero whose current health determines rage. */
        const hero = Game.state.hero;
        /** @type {number} Passive bonus applied below the rage threshold. */
        const rage = Hero.mods().rage;
        return rage && hero.hp / Hero.maxHp() < 0.4 ? 1 + rage : 1;
    },

    /** @returns {number} Hit probability for a basic attack against the current foe. */
    hitChance() {
        return Util.clamp(0.8 + (Hero.attrs().dex - Combat.active.def.dex) * 0.015, 0.55, 0.97);
    },

    /**
     * Apply final enemy damage and capture its playback beat.
     * @param {number} damage
     * @param {{crit?: boolean, label?: string}} [options]
     * @returns {CombatBeat}
     */
    dealToEnemy(damage, { crit = false, label = '' } = {}) {
        /** Fight containing the enemy that takes damage. */
        const c = Combat.active;
        c.enemy.hp = Math.max(0, c.enemy.hp - damage);
        return Combat.snapshot({ kind: crit ? 'crit' : 'hit', target: 'enemy', amount: damage, crit, text: label });
    },

    /**
     * Resolve the player's action and return its playback beats or rejection.
     * @param {'attack' | 'ability' | 'defend' | 'item' | 'flee'} kind
     * @param {string} [arg] Item ID for an item action.
     * @returns {ActionResult & {beats: CombatBeat[]}}
     */
    playerAction(kind, arg) {
        /** Encounter before the player's action is applied. */
        const c = Combat.active;
        if (!c || c.over) return { ok: false, beats: [] };
        /** @type {HeroState} Hero taking the action. */
        const hero = Game.state.hero;
        /** @type {CombatBeat[]} Beats to play back for this action. */
        const beats = [];
        /** Weapon profile used to narrate a basic attack. */
        const weapon = Hero.weapon();
        /** Class definition providing the hero's ability. */
        const cls = DATA.classes[hero.cls];
        c.actions += 1;

        if (kind === 'attack') {
            if (!Util.chance(Combat.hitChance())) {
                beats.push(Combat.snapshot({ kind: 'miss', target: 'enemy', text: `你${Combat.weaponVerb(weapon)}${c.def.name}，但没有命中。` }));
            } else {
                /** @type {boolean} Whether the attack landed a critical hit. */
                const crit = Util.chance(Hero.critChance());
                /** @type {number} Final damage after the critical multiplier and armour. */
                const dmg = Combat.reduce(Combat.rawWeaponDamage() * (crit ? 1.75 : 1), c.def.armor);
                beats.push(Combat.dealToEnemy(dmg, { crit, label: `你${Combat.weaponVerb(weapon)}${c.def.name}，造成 ${dmg} 点伤害${crit ? '（暴击）！' : '。'}` }));
            }
        } else if (kind === 'ability') {
            /** Ability available to the hero's class. */
            const ability = cls.ability;
            if (c.energy < ability.cost) return { ok: false, beats: [], reason: `需要 ${ability.cost} 点能量。` };
            c.energy -= ability.cost;
            Combat.useAbility(ability.id, beats);
        } else if (kind === 'defend') {
            c.player.defending = true;
            c.energy = Math.min(c.maxEnergy, c.energy + 3);
            beats.push(Combat.snapshot({ kind: 'guard', text: '你摆出防御姿态，趁机喘了口气。（能量 +3）' }));
        } else if (kind === 'item') {
            /** @type {ActionResult} Whether the selected item could be used. */
            const result = Combat.useItem(arg, beats);
            if (!result.ok) return { ok: false, beats: [], reason: result.reason };
            if (c.over) return { ok: true, beats };
        } else if (kind === 'flee') {
            if (c.def.boss) return { ok: false, beats: [], reason: '这场战斗无法逃离！' };
            /** @type {number} Escape probability against the current enemy. */
            const chance = Util.clamp(0.45 + (Hero.attrs().dex - c.def.dex) * 0.03, 0.2, 0.85);
            if (Util.chance(chance)) {
                c.over = 'fled';
                beats.push(Combat.snapshot({ kind: 'end', text: '你甩开敌人，逃进了荒野。' }));
                return { ok: true, beats };
            }
            beats.push(Combat.snapshot({ kind: 'info', text: '你试图逃跑，却被敌人截住了！' }));
        } else {
            return { ok: false, beats: [] };
        }
        Combat.checkOver(beats);
        return { ok: true, beats };
    },

    /**
     * Resolve the chosen class ability and append its playback beats.
     * @param {string} id
     * @param {CombatBeat[]} beats
     */
    useAbility(id, beats) {
        /** Encounter being changed by the ability. */
        const c = Combat.active;
        /** @type {Record<string, number>} Effective attributes for ability scaling. */
        const attrs = Hero.attrs();
        /** @type {string} Display name of the class ability. */
        const name = DATA.classes[Game.state.hero.cls].ability.name;
        if (id === 'shield_bash') {
            /** @type {number} Shield Bash damage after armour. */
            const dmg = Combat.reduce(Combat.rawWeaponDamage(1.2), c.def.armor);
            beats.push(Combat.dealToEnemy(dmg, { label: `你使出${name}，猛撞${c.def.name}，造成 ${dmg} 点伤害。` }));
            if (c.enemy.hp > 0) {
                /** @type {boolean} Whether the foe could be stunned. */
                const stunned = Combat.addStatus('enemy', { id: 'stun', turns: 1 });
                beats.push(Combat.snapshot({ kind: 'status', target: 'enemy', statusId: stunned ? 'stun' : undefined, text: stunned ? `${c.def.name}陷入眩晕！` : `${c.def.name}抵抗了眩晕。` }));
            }
        } else if (id === 'aimed_shot') {
            /** @type {boolean} Critical roll with Aimed Shot's bonus. */
            const crit = Util.chance(Util.clamp(Hero.critChance() + 0.25, 0, 0.9));
            /** @type {number} Aimed Shot damage after armour. */
            const dmg = Combat.reduce(Combat.rawWeaponDamage(1.7) * (crit ? 1.75 : 1), c.def.armor);
            beats.push(Combat.dealToEnemy(dmg, { crit, label: `你使出${name}，命中${c.def.name}，造成 ${dmg} 点伤害${crit ? '（暴击）！' : '。'}` }));
        } else if (id === 'firebolt') {
            /** @type {boolean} Whether Firebolt landed a critical hit. */
            const crit = Util.chance(Hero.critChance());
            /** @type {number} Firebolt damage, which bypasses armour. */
            const dmg = Math.round((Util.randInt(8, 12) + Math.floor(attrs.int / 3)) * (crit ? 1.75 : 1) * Combat.rageMultiplier());
            beats.push(Combat.dealToEnemy(dmg, { crit, label: `你射出${name}，火焰吞没${c.def.name}，造成 ${dmg} 点伤害${crit ? '（暴击）！' : '。'}` }));
            if (c.enemy.hp > 0) {
                Combat.addStatus('enemy', { id: 'burn', turns: 3, dmg: 3 });
                beats.push(Combat.snapshot({ kind: 'status', target: 'enemy', statusId: 'burn', text: `${c.def.name}燃烧起来了！` }));
            }
        } else if (id === 'backstab') {
            /** @type {boolean} Whether the target is vulnerable to the stun bonus. */
            const stunned = c.enemy.statuses.some(s => s.id === 'stun');
            /** @type {boolean} Critical roll with any applicable stun bonus. */
            const crit = Util.chance(Hero.critChance() + (stunned ? 0.3 : 0));
            /** @type {number} Backstab damage after armour. */
            const dmg = Combat.reduce(Combat.rawWeaponDamage(1.9) * (crit ? 1.75 : 1) * (stunned ? 1.25 : 1), c.def.armor);
            beats.push(Combat.dealToEnemy(dmg, { crit, label: `你绕到${c.def.name}身后使出${name}，造成 ${dmg} 点伤害${crit ? '（暴击）！' : '。'}` }));
            if (c.enemy.hp > 0) {
                Combat.addStatus('enemy', { id: 'bleed', turns: 3, dmg: 3 });
                beats.push(Combat.snapshot({ kind: 'status', target: 'enemy', statusId: 'bleed', text: `${c.def.name}开始流血！` }));
            }
        }
    },

    /** @returns {Array<{item: Item, qty: number}>} Carried consumables shown during combat. */
    usableItems() {
        return Bag.list().filter(e => e.item.type === 'consumable');
    },

    /**
     * Spend a consumable and append the beats for its combat effects.
     * @param {string} id
     * @param {CombatBeat[]} beats
     * @returns {ActionResult}
     */
    useItem(id, beats) {
        /** Encounter in which the item would be used. */
        const c = Combat.active;
        /** @type {Item} Candidate consumable from the catalog. */
        const item = DATA.items[id];
        if (!item || item.type !== 'consumable' || Bag.count(id) < 1) return { ok: false, reason: '无法使用这件物品。' };
        /** Effects provided by the chosen consumable. */
        const effect = item.effect;
        if (effect.escape && c.def.boss) return { ok: false, reason: '烟雾瞒不过这个敌人！' };
        if (effect.heal && !effect.damage && !effect.energy && Game.state.hero.hp >= Hero.maxHp()) return { ok: false, reason: '你的生命已满。' };
        Bag.remove(id, 1);
        if (effect.escape) {
            c.over = 'fled';
            beats.push(Combat.snapshot({ kind: 'end', text: '你掷出一枚烟雾弹，消失在烟幕中。' }));
            return { ok: true };
        }
        if (effect.damage) {
            /** @type {number} Rolled damage from the consumable. */
            const dmg = Util.range(effect.damage);
            beats.push(Combat.dealToEnemy(dmg, { label: `你掷出${item.name}，造成 ${dmg} 点伤害。` }));
            if (effect.status && c.enemy.hp > 0) {
                Combat.addStatus('enemy', { id: effect.status, turns: 3, dmg: effect.status === 'burn' ? 3 : 2 });
                beats.push(Combat.snapshot({ kind: 'status', target: 'enemy', statusId: effect.status, text: `${c.def.name}进入${DATA.STATUSES[effect.status].name}状态！` }));
            }
        }
        if (effect.heal) {
            /** @type {number} Actual health restored by the consumable. */
            const healed = Hero.heal(effect.heal);
            beats.push(Combat.snapshot({ kind: 'heal', target: 'player', amount: healed, text: `你使用了${item.name}，恢复了 ${healed} 点生命。` }));
        }
        if (effect.energy) {
            c.energy = Math.min(c.maxEnergy, c.energy + effect.energy);
            beats.push(Combat.snapshot({ kind: 'energy', text: `你使用了${item.name}，恢复了 ${effect.energy} 点能量。` }));
        }
        return { ok: true };
    },

    /** @returns {CombatBeat[]} Status and attack beats for the enemy phase. */
    enemyTurn() {
        /** Encounter at the start of the enemy's turn. */
        const c = Combat.active;
        /** @type {CombatBeat[]} Beats to play back for the enemy phase. */
        const beats = [];
        if (!c || c.over) return beats;
        /** @type {HeroState} Hero targeted by the enemy. */
        const hero = Game.state.hero;
        if (c.enemy.stunImmune > 0) c.enemy.stunImmune -= 1;
        beats.push(...Combat.tickStatuses('enemy'));
        if (Combat.checkOver(beats)) return beats;

        /** @type {CombatStatus | undefined} Stun that would prevent this enemy turn. */
        const stun = c.enemy.statuses.find(s => s.id === 'stun');
        if (stun) {
            c.enemy.statuses = c.enemy.statuses.filter(s => s.id !== 'stun');
            c.enemy.stunImmune = 1;
            beats.push(Combat.snapshot({ kind: 'status', target: 'enemy', statusId: 'stun', text: `${c.def.name}陷入眩晕，无法在本回合行动。` }));
            c.player.defending = false;
            return beats;
        }

        /** @type {Enemy} Enemy stats and special rules. */
        const def = c.def;
        if (def.enrage && !c.enemy.enraged && c.enemy.hp / c.enemy.maxHp < def.enrage.below) {
            c.enemy.enraged = true;
            beats.push(Combat.snapshot({ kind: 'info', text: def.enrage.text }));
        }

        /** Active difficulty's enemy stat multipliers. */
        const diff = DATA.DIFFICULTY[Game.settings.difficulty];
        /** First enemy ability whose chance roll passed, if any. */
        const ability = (def.abilities || []).find(a => Util.chance(a.chance));
        /** @type {boolean} Whether the hero guarded during the prior action. */
        const defending = c.player.defending;
        /** @type {number} Enemy hit probability after applying the guard penalty. */
        const hitChance = Util.clamp(0.8 + (def.dex - Hero.attrs().dex) * 0.015 - (defending ? 0.2 : 0), 0.45, 0.92);
        /** @type {string} Attack name used in the miss narration. */
        const attackName = ability ? ability.name : '攻击';

        if (!Util.chance(hitChance)) {
            beats.push(Combat.snapshot({ kind: 'miss', target: 'player', text: `${def.name}的${attackName}没有击中你。` }));
        } else {
            /** @type {number} Enemy damage before armour and guard reductions. */
            let raw = Util.randInt(def.damage[0], def.damage[1]) * (ability ? ability.mult : 1) * diff.enemyDamage;
            if (c.enemy.enraged) raw *= def.enrage.mult;
            if (Game.world && World.isNight() && World.region() === 'wild') raw *= 1.1;
            /** @type {number} Effective hero armour against this attack. */
            const armor = def.spectral ? Hero.armor() * 0.5 : Hero.armor();
            /** @type {number} Damage after armour, before the optional guard reduction. */
            let dmg = Combat.reduce(raw, armor);
            if (defending) dmg = Math.max(1, Math.round(dmg * 0.5));
            hero.hp = Math.max(0, hero.hp - dmg);
            /** @type {string} Enemy-hit narration for the playback beat. */
            const text = ability
                ? `${def.name}使出${ability.name}，对你造成 ${dmg} 点伤害${defending ? '（已防御）' : ''}。`
                : `${def.name}击中了你，造成 ${dmg} 点伤害${defending ? '（已防御）' : ''}。`;
            beats.push(Combat.snapshot({ kind: 'hit', target: 'player', amount: dmg, text }));
            if (hero.hp > 0 && ability && ability.status) {
                /** @type {boolean} Whether guarding blocked a stun. */
                const resisted = ability.status.id === 'stun' && defending;
                if (resisted) {
                    beats.push(Combat.snapshot({ kind: 'info', text: '你稳稳防住了这一击，没有陷入眩晕。' }));
                } else if (Combat.addStatus('player', ability.status)) {
                    beats.push(Combat.snapshot({ kind: 'status', target: 'player', statusId: ability.status.id, text: `你进入${DATA.STATUSES[ability.status.id].name}状态！` }));
                }
            }
        }
        c.player.defending = false;
        Combat.checkOver(beats);
        return beats;
    },

    /**
     * Regenerate energy and resolve statuses before the next player action.
     * @returns {{beats: CombatBeat[], canAct: boolean}}
     */
    startPlayerTurn() {
        /** Encounter at the start of the player's next turn. */
        const c = Combat.active;
        /** @type {CombatBeat[]} Beats to play back before the player acts. */
        const beats = [];
        if (!c || c.over) return { beats, canAct: false };
        c.round += 1;
        c.energy = Math.min(c.maxEnergy, c.energy + 2);
        if (c.player.stunImmune > 0) c.player.stunImmune -= 1;
        beats.push(...Combat.tickStatuses('player'));
        if (Combat.checkOver(beats)) return { beats, canAct: false };
        /** @type {CombatStatus | undefined} Stun that would prevent this player turn. */
        const stun = c.player.statuses.find(s => s.id === 'stun');
        if (stun) {
            c.player.statuses = c.player.statuses.filter(s => s.id !== 'stun');
            c.player.stunImmune = 1;
            beats.push(Combat.snapshot({ kind: 'status', target: 'player', statusId: 'stun', text: '你陷入眩晕，本回合无法行动！' }));
            return { beats, canAct: false };
        }
        return { beats, canAct: true };
    },

    /**
     * Resolve the outcome, apply rewards or defeat consequences, and leave combat.
     * @returns {CombatSummary}
     */
    finish() {
        /** Finished encounter used to resolve the outcome. */
        const c = Combat.active;
        /** @type {HeroState} Hero receiving rewards or defeat consequences. */
        const hero = Game.state.hero;
        /** @type {CombatSummary} Result details for the combat summary. */
        const summary = { result: c.over, enemy: c.def, xp: 0, gold: 0, loot: [], lines: [] };
        if (c.over === 'victory') {
            /** @type {RunStats} Counters for the current campaign. */
            const stats = Game.state.stats;
            stats.kills[c.enemyId] = (stats.kills[c.enemyId] || 0) + 1;
            stats.totalKills += 1;
            Game.meta.kills += 1;
            summary.xp = Hero.addXp(c.def.xp);
            /** @type {number} Rolled enemy gold before the hero's passive bonus. */
            const goldRoll = Util.range(c.def.gold);
            summary.gold = Math.round(goldRoll * (1 + Hero.mods().goldMult));
            hero.gold += summary.gold;
            (c.def.loot || []).forEach(entry => {
                if (entry.requiresQuest && !Quests.isActive(entry.requiresQuest)) return;
                if (!Util.chance(entry.chance)) return;
                /** @type {number} Rolled loot quantity. */
                const qty = Util.range(entry.qty || 1);
                Bag.add(entry.item, qty);
                summary.loot.push({ id: entry.item, qty });
            });
            if (c.def.boss) Game.state.world.flags[`defeated:${c.enemyId}`] = true;
            Game.log(`战斗胜利！你击败了${c.def.name}，获得 ${summary.xp} 点经验、${summary.gold} 枚金币。`, 'good');
            summary.loot.forEach(l => Game.log(`战利品：${DATA.items[l.id].name}${l.qty > 1 ? ' ×' + l.qty : ''}`, 'good'));
            World.advance(30);
            Achievements.unlock('first_blood');
            if (stats.totalKills >= 25) Achievements.unlock('slayer');
            Quests.onKill(c.enemyId);
            Achievements.check();
        } else if (c.over === 'defeat') {
            summary.respawn = World.respawn();
        } else if (c.over === 'fled') {
            Game.log(`你从${c.def.name}面前逃走了。`, 'info');
            World.advance(15);
        }
        Combat.active = null;
        Quests.refresh();
        Game.requestAutosave();
        return summary;
    }
};

/* ---------------------------------------------------------------------------
   Economy
   --------------------------------------------------------------------------- */

/** Shop prices, discounts, and transactions. */
export const Economy = {
    /**
     * Calculate the discount from passive bonuses, charisma, and shop reputation.
     * @param {string} shopId
     * @returns {number}
     */
    discount(shopId) {
        /** Shop whose faction may reduce prices. */
        const shop = DATA.shops[shopId];
        /** @type {number} Standing with the shop's faction. */
        const rep = shop && shop.faction ? Rep.value(shop.faction) : 0;
        /** @type {number} Discount for the applicable reputation tier. */
        const repBonus = rep >= 60 ? 0.15 : rep >= 25 ? 0.1 : 0;
        /** @type {number} Discount earned from charisma above ten. */
        const chaBonus = Math.max(0, Hero.attrs().cha - 10) * 0.01;
        return Math.min(0.25, Hero.mods().discount + chaBonus + repBonus);
    },
    /**
     * Calculate the price to buy one item.
     * @param {string} itemId
     * @param {string} shopId
     * @returns {number}
     */
    buyPrice(itemId, shopId) {
        return Math.max(1, Math.ceil(DATA.items[itemId].value * (1 - Economy.discount(shopId))));
    },
    /**
     * Calculate the price paid to the hero for selling one item.
     * @param {string} itemId
     * @param {string} shopId
     * @returns {number}
     */
    sellPrice(itemId, shopId) {
        return Math.max(1, Math.floor(DATA.items[itemId].value * (0.4 + Economy.discount(shopId) * 0.5)));
    },
    /**
     * Check whether an item can be sold at any shop.
     * @param {string} itemId
     * @returns {boolean}
     */
    sellable(itemId) {
        /** @type {Item} Candidate item from the catalog. */
        const item = DATA.items[itemId];
        return item.value > 0 && item.type !== 'quest';
    },
    /**
     * Buy one unit from shop stock if the hero can afford it.
     * @param {string} shopId
     * @param {string} itemId
     * @returns {ActionResult & {price?: number}}
     */
    buy(shopId, itemId) {
        /** @type {HeroState} Hero paying for the item. */
        const hero = Game.state.hero;
        if (!DATA.shops[shopId].stock.includes(itemId)) return { ok: false, reason: '这件物品不出售。' };
        /** @type {number} Price after applicable discounts. */
        const price = Economy.buyPrice(itemId, shopId);
        if (hero.gold < price) return { ok: false, reason: '金币不足。' };
        hero.gold -= price;
        Bag.add(itemId, 1);
        Game.log(`你花了 ${price} 枚金币购买${DATA.items[itemId].name}。`, 'info');
        Bus.emit('sfx', 'coin');
        Quests.refresh();
        Game.requestAutosave();
        return { ok: true, price };
    },
    /**
     * Sell one eligible unit from the hero's bag.
     * @param {string} shopId
     * @param {string} itemId
     * @returns {ActionResult & {price?: number}}
     */
    sell(shopId, itemId) {
        /** @type {HeroState} Hero receiving the gold. */
        const hero = Game.state.hero;
        if (!Economy.sellable(itemId) || Bag.count(itemId) < 1) return { ok: false, reason: '无法出售这件物品。' };
        /** @type {number} Gold received for the item. */
        const price = Economy.sellPrice(itemId, shopId);
        Bag.remove(itemId, 1);
        hero.gold += price;
        Game.log(`你卖出了${DATA.items[itemId].name}，得到 ${price} 枚金币。`, 'info');
        Bus.emit('sfx', 'coin');
        Achievements.check();
        Quests.refresh();
        Game.requestAutosave();
        return { ok: true, price };
    }
};

/* ---------------------------------------------------------------------------
   Crafting
   --------------------------------------------------------------------------- */

/** Crafting station checks, ingredients, and recipe execution. */
export const Crafting = {
    /** @returns {string[]} Crafting station IDs available at the current location. */
    stationsHere() { return DATA.locations[Game.state.world.location].stations || []; },
    /**
     * Report every recipe ingredient the hero does not have enough of.
     * @param {string} recipeId
     * @returns {Array<{id: string, need: number, have: number}>}
     */
    missing(recipeId) {
        /** Recipe whose ingredients are being checked. */
        const recipe = DATA.recipes[recipeId];
        return Object.keys(recipe.materials)
            .filter(id => Bag.count(id) < recipe.materials[id])
            .map(id => ({ id, need: recipe.materials[id], have: Bag.count(id) }));
    },
    /**
     * Check whether the hero can make a recipe at the current location.
     * @param {string} recipeId
     * @returns {ActionResult}
     */
    status(recipeId) {
        /** Recipe whose requirements are being checked. */
        const recipe = DATA.recipes[recipeId];
        if (!Crafting.stationsHere().includes(recipe.station)) return { ok: false, reason: `需要使用${DATA.STATIONS[recipe.station].name}` };
        if (Crafting.missing(recipeId).length) return { ok: false, reason: '材料不足' };
        return { ok: true };
    },
    /**
     * Consume ingredients, produce the item, and record the crafting action.
     * @param {string} recipeId
     * @returns {ActionResult & {item?: Item}}
     */
    craft(recipeId) {
        /** Recipe being crafted. */
        const recipe = DATA.recipes[recipeId];
        /** @type {ActionResult} Recipe availability before spending materials. */
        const status = Crafting.status(recipeId);
        if (!status.ok) return status;
        Object.keys(recipe.materials).forEach(id => Bag.remove(id, recipe.materials[id]));
        Bag.add(recipe.result, 1);
        Game.state.stats.crafted += 1;
        Game.log(`你制作了${DATA.items[recipe.result].name}。`, 'good');
        Bus.emit('sfx', 'success');
        World.advance(45);
        Achievements.unlock('crafter');
        Quests.onCraft(recipeId);
        Game.requestAutosave();
        return { ok: true, item: DATA.items[recipe.result] };
    }
};

/* ---------------------------------------------------------------------------
   World: time, travel, exploration, resting
   --------------------------------------------------------------------------- */

/** Simulated time, journeys, location events, and recovery. */
export const World = {
    /**
     * Describe the simulated clock without consulting real-world dates.
     * @param {GameState} [state]
     * @returns {{day: number, hour: number, minute: number, period: string}}
     */
    clock(state = Game.state) {
        /** @type {number} Simulated minutes elapsed since day one began. */
        const t = state.world.time;
        /** @type {number} One-based simulated day. */
        const day = Math.floor(t / 1440) + 1;
        /** @type {number} Hour on the simulated 24-hour clock. */
        const hour = Math.floor((t % 1440) / 60);
        /** @type {number} Minute within the current hour. */
        const minute = t % 60;
        /** @type {string} Period label for the current hour. */
        let period = '夜晚';
        if (hour >= 5 && hour < 8) period = '黎明';
        else if (hour >= 8 && hour < 12) period = '上午';
        else if (hour >= 12 && hour < 17) period = '下午';
        else if (hour >= 17 && hour < 21) period = '傍晚';
        return { day, hour, minute, period };
    },
    /** @returns {boolean} Whether the simulated clock is in the night period. */
    isNight() {
        /** @type {number} Current simulated hour. */
        const h = World.clock().hour;
        return h >= 21 || h < 5;
    },
    /** @returns {Location} Definition of the hero's current location. */
    location() { return DATA.locations[Game.state.world.location]; },
    /** @returns {string} Region of the hero's current location. */
    region() { return World.location().region; },
    /**
     * Advance the simulated clock and notify the interface.
     * @param {number} minutes
     */
    advance(minutes) {
        Game.state.world.time += minutes;
        Bus.emit('update');
    },

    /**
     * Calculate travel time between two map locations.
     * @param {string} from
     * @param {string} to
     * @returns {number}
     */
    travelHours(from, to) {
        if (from === to) return 0;
        /** @type {Location} Starting location. */
        const a = DATA.locations[from];
        /** @type {Location} Destination. */
        const b = DATA.locations[to];
        if (a.region === 'city' && b.region === 'city') return 1;
        if (a.region === 'city') return b.distance;
        if (b.region === 'city') return a.distance;
        return 2 + Math.abs(a.distance - b.distance);
    },

    /**
     * Roll an enemy from a location's encounter table.
     * @param {string} locId
     * @returns {string | null}
     */
    ambushEnemy(locId) {
        /** Weighted local enemy IDs, where encounters are available. */
        const pool = DATA.locations[locId].enemyPool;
        return pool ? Util.weightedPick(pool, e => e[1])[0] : null;
    },

    /**
     * Calculate the chance of an ambush while arriving at a location.
     * @param {string} locId
     * @returns {number}
     */
    ambushChance(locId) {
        if (DATA.locations[locId].region !== 'wild') return 0;
        return 0.3 + (World.isNight() ? 0.15 : 0);
    },

    /**
     * Move the hero, advance time, and determine any arrival ambush.
     * @param {string} destId
     * @returns {ActionResult & {hours?: number, first?: boolean, ambush?: string | null}}
     */
    travel(destId) {
        /** @type {WorldState} Campaign travel state. */
        const world = Game.state.world;
        if (destId === world.location) return { ok: false, reason: '你已经在这里了。' };
        /** @type {number} Duration of the journey. */
        const hours = World.travelHours(world.location, destId);
        World.advance(hours * 60);
        world.location = destId;
        /** @type {boolean} Whether this marks the first visit to the destination. */
        const first = !world.visited[destId];
        world.visited[destId] = true;
        Game.log(`你花了 ${hours} 小时抵达${DATA.locations[destId].name}。`, 'info');
        if (first && Object.keys(world.visited).length >= DATA.LOCATION_ORDER.length) Achievements.unlock('explorer');
        /** @type {string | null} Encounter rolled for the destination. */
        const ambush = Util.chance(World.ambushChance(destId)) ? World.ambushEnemy(destId) : null;
        Quests.refresh();
        Game.requestAutosave();
        return { ok: true, hours, first, ambush };
    },

    /**
     * Check whether a quest-gated location action is visible and available.
     * @param {WorldAction} action
     * @returns {ActionResult & {hidden?: boolean}}
     */
    questRequirementMet(action) {
        if (!action.requiresQuest) return { ok: true };
        if (Game.state.world.flags[`defeated:${action.enemy}`]) return { ok: false, hidden: true, reason: '路上空无一物。原先在这里的东西已经不见了。' };
        if (Quests.status(action.requiresQuest) === 'active') return { ok: true };
        return { ok: false, reason: action.lockedHint };
    },

    /**
     * Select events allowed by the pool, quest requirements, and repeat limits.
     * @param {Location} loc
     * @param {string[]} [poolIds]
     * @returns {ExplorationEvent[]}
     */
    eligibleEvents(loc, poolIds) {
        /** @type {Record<string, number>} Campaign occurrence counters by event ID. */
        const flags = Game.state.world.eventCounts;
        return (loc.events || []).filter(ev => {
            if (poolIds && !poolIds.includes(ev.id)) return false;
            if (!poolIds && ev.id === 'dice_game') return false;
            if (ev.requiresQuest && !Quests.isActive(ev.requiresQuest)) return false;
            if (ev.max && (flags[ev.id] || 0) >= ev.max) return false;
            return true;
        });
    },

    /**
     * Draw an exploration event and resolve it immediately if it has no choices.
     * @param {WorldAction} [action]
     * @returns {{event: ExplorationEvent, resolved: EventResolution | null}}
     */
    explore(action = {}) {
        /** @type {WorldState} Campaign state containing exploration counters. */
        const world = Game.state.world;
        /** @type {Location} Location being explored. */
        const loc = World.location();
        /** @type {ExplorationEvent[]} Events currently eligible for the action. */
        const events = World.eligibleEvents(loc, action.eventPool);
        /** Selected exploration event. */
        const event = Util.weightedPick(events, e => e.weight || 1);
        world.eventCounts[event.id] = (world.eventCounts[event.id] || 0) + 1;
        world.exploreCounts[loc.id] = (world.exploreCounts[loc.id] || 0) + 1;
        World.advance((action.hours || 1) * 60);
        Game.log(`${event.title}：${event.text}`, 'event');
        /** @type {{event: ExplorationEvent, resolved: EventResolution | null}} Event and any immediate resolution. */
        const result = { event, resolved: null };
        if (!event.choices) result.resolved = World.resolveEvent(event);
        Quests.onExplore(loc.id);
        Game.requestAutosave();
        return result;
    },

    /**
     * Check all requirements for an exploration choice.
     * @param {GatedChoice} choice
     * @returns {ActionResult}
     */
    choiceAvailable(choice) {
        /** Attribute, inventory, and currency requirements of the choice. */
        const r = choice.requires;
        if (!r) return { ok: true };
        if (r.stat && Hero.attrs()[r.stat] < r.min) return { ok: false, reason: `需要${DATA.STATS[r.stat].name}达到 ${r.min}` };
        if (r.item && Bag.count(r.item) < (r.qty || 1)) return { ok: false, reason: `需要${DATA.items[r.item].name}` };
        if (r.gold && Game.state.hero.gold < r.gold) return { ok: false, reason: `需要 ${r.gold} 枚金币` };
        return { ok: true };
    },

    /**
     * Apply the outcome of an exploration event or its selected choice.
     * @param {ExplorationEvent} event
     * @param {number} [choiceIndex]
     * @returns {EventResolution | null}
     */
    resolveEvent(event, choiceIndex) {
        /** @type {string} Narration, possibly replaced by the selected outcome. */
        let text = event.text;
        /** Rewards and optional encounter for the resolved outcome. */
        let effects = event.effects || {};
        if (event.choices) {
            /** Choice the player selected. */
            const choice = event.choices[choiceIndex];
            if (!choice || !World.choiceAvailable(choice).ok) return null;
            if (choice.roll) {
                /** @type {boolean} Result of the choice's chance roll. */
                const win = Util.chance(choice.roll.chance);
                /** Outcome corresponding to the chance roll. */
                const outcome = win ? choice.roll.win : choice.roll.lose;
                text = outcome.text;
                effects = outcome.effects;
            } else {
                text = choice.text;
                effects = choice.effects || {};
            }
        }
        /** @type {string | null} Enemy ID for any resulting encounter. */
        const fight = effects.fight || null;
        /** @type {string[]} Summaries of effects applied to the hero. */
        const lines = Rewards.grant(Object.assign({}, effects, { fight: undefined }), { goldBonus: true });
        Quests.refresh();
        Achievements.check();
        return { text, lines, fight };
    },

    /**
     * Roll local gathering yields and determine whether the hero was ambushed.
     * @returns {{found: string[], ambush: string | null}}
     */
    forage() {
        /** @type {Location} Location being foraged. */
        const loc = World.location();
        /** Gathering table for that location. */
        const cfg = loc.forage;
        World.advance(120);
        /** @type {string[]} Display names and quantities of gathered items. */
        const found = [];
        cfg.items.forEach(entry => {
            if (!Util.chance(entry.chance)) return;
            /** @type {number} Quantity gathered for this item. */
            const qty = Util.range(entry.qty);
            Bag.add(entry.item, qty);
            found.push(`${DATA.items[entry.item].name}${qty > 1 ? ' ×' + qty : ''}`);
        });
        Quests.refresh();
        Game.log(found.length ? `你采集到了${found.join('、')}。` : '你找了好几个小时，一无所获。', found.length ? 'good' : 'info');
        /** @type {string | null} Encounter rolled while foraging. */
        const ambush = Util.chance(cfg.ambush + (World.isNight() ? 0.1 : 0)) ? World.ambushEnemy(loc.id) : null;
        Game.requestAutosave();
        return { found, ambush };
    },

    /** @returns {number} Tavern room price after any reputation discount. */
    restCost() {
        /** Tavern definition with the rest action. */
        const loc = DATA.locations.tavern;
        /** Rest action that sets the base price. */
        const action = loc.actions.find(a => a.type === 'rest');
        return Rep.value('common_folk') >= 25 ? Math.ceil(action.cost / 2) : action.cost;
    },

    /**
     * Pay for a full rest at the tavern and advance the clock.
     * @returns {ActionResult & {cost?: number, healed?: number}}
     */
    rest() {
        /** @type {HeroState} Hero paying for the room. */
        const hero = Game.state.hero;
        /** @type {number} Gold required to rest at the tavern. */
        const cost = World.restCost();
        if (hero.gold < cost) return { ok: false, reason: `租一张床需要 ${cost} 枚金币。` };
        hero.gold -= cost;
        World.advance(8 * 60);
        /** @type {number} Actual health restored by the rest. */
        const healed = Hero.heal(Hero.maxHp());
        Game.log(`你在蛇杯酒馆睡了个好觉，恢复了 ${healed} 点生命。`, 'good');
        Game.requestAutosave();
        return { ok: true, cost, healed };
    },

    /**
     * Camp in the current location to recover some health, risking an ambush.
     * @param {WorldAction} action
     * @returns {{healed: number, ambush: string | null}}
     */
    camp(action) {
        /** @type {number} Base healing from camping. */
        const heal = Math.round(Hero.maxHp() * 0.4);
        /** @type {number} Ambush probability before camping advances the clock. */
        const chance = World.isNight() ? 0.4 : 0.25;
        /** @type {string | null} Encounter rolled while camping. */
        const ambush = Util.chance(chance) ? World.ambushEnemy(Game.state.world.location) : null;
        World.advance((action.hours || 6) * 60);
        /** @type {number} Actual health restored. */
        const healed = Hero.heal(heal);
        Game.log(`你扎营过夜，恢复了 ${healed} 点生命。`, 'good');
        Game.requestAutosave();
        return { healed, ambush };
    },

    /**
     * Wake the defeated hero at the tavern with a gold penalty.
     * @returns {{lost: number}}
     */
    respawn() {
        /** @type {HeroState} Hero recovering from defeat. */
        const hero = Game.state.hero;
        /** @type {WorldState} Campaign state receiving defeat consequences. */
        const world = Game.state.world;
        /** @type {number} Gold lost on defeat. */
        const lost = Math.floor(hero.gold * 0.15);
        hero.gold -= lost;
        hero.hp = Math.max(1, Math.round(Hero.maxHp() * 0.6));
        world.location = 'tavern';
        world.visited.tavern = true;
        world.deaths += 1;
        World.advance(10 * 60);
        Game.log(`你在蛇杯酒馆醒来，头隐隐作痛。玛尔塔说，是好心的路人把你抬来的。你损失了 ${lost} 枚金币。`, 'bad');
        return { lost };
    }
};

/* ---------------------------------------------------------------------------
   Achievements
   --------------------------------------------------------------------------- */

/** Achievement awards for the current campaign and lifetime profile. */
export const Achievements = {
    /**
     * Award and announce an achievement once per campaign.
     * @param {string} id
     */
    unlock(id) {
        if (!Game.state || Game.state.achievements[id]) return;
        Game.state.achievements[id] = true;
        Game.meta.achievements[id] = true;
        /** Display metadata for the unlocked achievement. */
        const a = DATA.achievements[id];
        Bus.emit('toast', { msg: `已解锁成就：${a.name}`, type: 'achievement' });
        Game.log(`已解锁成就：${a.name}`, 'quest');
        Bus.emit('sfx', 'success');
    },
    /** Check achievements based on current gold and completed quests. */
    check() {
        /** @type {GameState | null} Campaign state, if a game is active. */
        const s = Game.state;
        if (!s) return;
        if (s.hero.gold >= 500) Achievements.unlock('rich');
        if (Quests.completedCount() >= 5) Achievements.unlock('quester');
    },
    /** @returns {number} Known achievements unlocked across all campaigns. */
    count() { return Object.keys(DATA.achievements).filter(id => Game.meta.achievements[id]).length; }
};

/* ---------------------------------------------------------------------------
   Game: lifecycle, save/load
   --------------------------------------------------------------------------- */

/** Campaign lifecycle, event log, and save scheduling. */
export const Game = {
    /** @type {GameState | null} Active campaign. */
    state: null,
    /** @type {Settings} Player preferences. */
    settings: Store.loadSettings(),
    /** @type {Meta} Lifetime counters and achievement flags. */
    meta: Store.loadMeta(),
    /** @type {WorldState | null} World state bound to the active campaign. */
    world: null,
    /** @type {number | null} Pending autosave timer. */
    autosaveTimer: null,

    /**
     * Record a timestamped entry in the bounded campaign log.
     * @param {string} msg
     * @param {string} [type='info']
     */
    log(msg, type = 'info') {
        if (!Game.state) return;
        /** @type {LogEntry} New entry stamped with the world clock. */
        const entry = { t: Game.state.world.time, msg, type };
        Game.state.log.push(entry);
        if (Game.state.log.length > 60) Game.state.log.shift();
        Bus.emit('log', entry);
    },

    /**
     * Start a campaign with initial equipment, the lead quest, and an autosave.
     * @param {CharacterChoice} choice
     * @returns {GameState}
     */
    newGame({ name, race, cls, background }) {
        /** @type {HeroState} Newly created hero. */
        const hero = Hero.create({ name, race, cls, background });
        Game.state = {
            version: 1,
            playSeconds: 0,
            hero,
            world: {
                time: DATA.START_TIME, location: 'market', visited: { market: true },
                exploreCounts: {}, eventCounts: {}, flags: {}, ending: null, deaths: 0
            },
            quests: {},
            stats: { kills: {}, totalKills: 0, crafted: 0 },
            achievements: {},
            log: []
        };
        Game.world = Game.state.world;
        hero.hp = Hero.maxHp();
        /** Selected class providing starting equipment and supplies. */
        const cls_ = DATA.classes[cls];
        /** Selected background providing additional starting supplies. */
        const bg = DATA.backgrounds[background];
        ['weapon', 'head', 'chest'].forEach(slot => {
            if (cls_.start[slot]) hero.equipment[slot] = cls_.start[slot];
        });
        cls_.start.items.concat(bg.items).forEach(([id, qty]) => Bag.add(id, qty));
        Game.log(`${name}（${DATA.races[race].name}·${cls_.name}）来到了埃瑟尔加德。`, 'event');
        Quests.start('m1');
        Game.saveSlot('auto');
        return Game.state;
    },

    /**
     * Reconcile data IDs and fields in a loaded v1 campaign.
     * @param {GameState} state
     * @returns {GameState}
     */
    sanitize(state) {
        if (!state || !state.hero || !state.world) throw new Error('Corrupt save');
        /** @type {HeroState} Loaded hero state to reconcile. */
        const h = state.hero;
        if (!DATA.races[h.race] || !DATA.classes[h.cls] || !DATA.backgrounds[h.background]) throw new Error('Unknown character data');
        if (!DATA.locations[state.world.location]) state.world.location = 'market';
        Object.keys(h.inventory).forEach(id => { if (!DATA.items[id] || !(h.inventory[id] > 0)) delete h.inventory[id]; });
        Object.keys(h.equipment).forEach(slot => { if (h.equipment[slot] && !DATA.items[h.equipment[slot]]) h.equipment[slot] = null; });
        Object.keys(state.quests).forEach(id => { if (!DATA.quests[id]) delete state.quests[id]; });
        state.log = state.log || [];
        state.stats = Object.assign({ kills: {}, totalKills: 0, crafted: 0 }, state.stats);
        state.achievements = state.achievements || {};
        state.world = Object.assign({ visited: {}, exploreCounts: {}, eventCounts: {}, flags: {}, ending: null, deaths: 0 }, state.world);
        h.hp = Util.clamp(Math.round(h.hp) || 1, 1, 9999);
        return state;
    },

    /**
     * Read and activate a valid v1 campaign without changing the slot on disk.
     * @param {string} slot
     * @param {number} [expectedSavedAt] Required save timestamp when resuming a reload.
     * @returns {boolean}
     */
    loadSlot(slot, expectedSavedAt) {
        /** @type {SaveRecord | null} Freshly parsed record for this load. */
        const record = Store.readSlot(slot);
        if (!record || (expectedSavedAt !== undefined && record.savedAt !== expectedSavedAt)) return false;
        try {
            Game.state = Game.sanitize(record.state);
        } catch (e) {
            console.warn('Could not load save:', e.message);
            return false;
        }
        Game.world = Game.state.world;
        Game.state.hero.hp = Math.min(Game.state.hero.hp, Hero.maxHp());
        Combat.active = null;
        Quests.refresh();
        return true;
    },

    /**
     * Persist the current campaign and lifetime data outside combat.
     * @param {string} slot
     * @returns {number | null} Timestamp of the saved record, or null if saving failed.
     */
    saveSlot(slot) {
        if (!Game.state || Combat.active) return null;
        try {
            /** The record written to the requested slot. */
            const record = Store.writeSlot(slot, Game.state);
            Store.saveMeta(Game.meta);
            Bus.emit('saved', slot);
            return record.savedAt;
        } catch (e) {
            console.warn('Save failed:', e.message);
            Bus.emit('toast', { msg: '保存失败。浏览器存储可能已满或被禁用。', type: 'error' });
            return null;
        }
    },

    /** Schedule an autosave, coalescing repeated requests within the delay. */
    requestAutosave() {
        if (!Game.settings.autoSave || !Game.state) return;
        clearTimeout(Game.autosaveTimer);
        Game.autosaveTimer = setTimeout(() => Game.saveSlot('auto'), 300);
    },

    /** Count one second of play and periodically persist the lifetime timer. */
    tick() {
        if (!Game.state) return;
        Game.state.playSeconds += 1;
        Game.meta.playSeconds += 1;
        if (Game.meta.playSeconds % 30 === 0) Store.saveMeta(Game.meta);
    }
};
