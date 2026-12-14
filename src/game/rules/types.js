import { DATA } from "./gamedata.js";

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
 * @property {Record<string, boolean | number>} flags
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
 * @property {string[]} [missedWords] Legacy v1 only; migrated to the built-in wordbook on load.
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
 * @property {import('./vocabulary.js').WordCard[]} board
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

export {};
