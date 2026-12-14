import { campaignClock } from "../game/rules/clock.js";
import { DATA } from "../game/rules/gamedata.js";
import { phonetic } from "../game/rules/phonetics.js";

/** @typedef {() => void} Command */
/** @typedef {{selected: boolean, description: string, stats: string}} Choice */
/** @typedef {{text: string, icon: StatusIcon}} MarkedText */
/** @typedef {{label: string, heading?: string, anchor?: string | object, icon?: StatusIcon, cells?: string[], detail?: string, requirements?: MarkedText[], choice?: Choice, run?: Command, disabled?: boolean, spokenWord?: string}} Row */
/** @typedef {{label: string, width: number, numeric?: boolean}} TableColumn */
/** @typedef {{label: string, columns: TableColumn[], maxWidth: number}} Table */
/** @typedef {keyof typeof import('./icons.js').statusIcons} StatusIcon */
/** @typedef {[string, string, {ratio: number, kind: 'health' | 'xp' | 'energy'}?, StatusIcon?]} Fact */
/** @typedef {{id: string, title: string, lines?: (string | MarkedText)[], facts?: Fact[], rows?: Row[], table?: Table, actionHeading?: string, emblem?: string}} Panel */
/** @typedef {{panels: Panel[], back?: Command, key?: string}} Screen */
/** @typedef {{id: number, label: string, initial?: string, submit: (value: string) => void, cancel: Command}} Prompt */
/** @typedef {Screen & {frame: {id: number}, title: string, status: Array<{text: string, icon?: StatusIcon}>, prompt?: Prompt, notice?: string, modal?: boolean}} View */
/** @typedef {() => Screen} ScreenBuilder */
/** @typedef {{open: (build: ScreenBuilder) => void, replace: (build: ScreenBuilder) => void, close: Command, clear: Command, tell: (message: string) => void, confirm: (title: string, text: string, label: string, run: Command) => void, ask: (label: string, initial: string, submit: (value: string) => void | false) => void}} Navigation */
/** @typedef {import('../game/rules/types.js').Item} Item */
/** @typedef {import('../game/rules/types.js').Reward} Reward */

/** @param {string} word Pair the spelling and IPA for display only, never for speech or answers. */
export function wordLabel(word) {
  /** Imported words without a known reading keep their original label. */
  const ipa = phonetic(word);
  return ipa ? `${word} ${ipa}` : word;
}

/**
 * Build a selectable row, or a read-only row when no command is supplied.
 * @param {string} label
 * @param {Command} [run]
 * @param {string} [detail]
 * @param {boolean} [disabled]
 * @param {Row['anchor']} [anchor] Stable selection identity if labels can change or repeat.
 * @returns {Row}
 */
export function row(label, run, detail, disabled, anchor) {
  return { label, run, detail, disabled, anchor };
}

/**
 * Build a single-panel terminal overlay.
 * @param {string} key
 * @param {string} title
 * @param {Row[]} rows
 * @param {Panel['lines']} [lines]
 * @param {Command} [back]
 * @returns {Screen}
 */
export function screen(key, title, rows, lines, back) {
  return { key, back, panels: [{ id: key, title, rows, lines }] };
}

/** @param {number} time Simulated minutes since the beginning of the campaign. */
export function clockText(time) {
  /** Time resolved by the shared campaign clock. */
  const { day, hour, minute } = campaignClock(time);
  return `第 ${day} 天 ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** @param {Record<string, number>} stats @param {boolean} [signed] Show a plus on positive modifiers. */
export function attributeText(stats, signed = false) {
  return Object.entries(stats)
    .map(([id, value]) => `${DATA.STATS[id].name} ${signed && value > 0 ? "+" : ""}${value}`)
    .join(" · ");
}

/** @type {Table} The same attribute columns in the campaign and character creation. */
export const attributeTable = {
  label: "属性",
  columns: [
    { label: "基础", width: 7, numeric: true },
    { label: "装备", width: 7, numeric: true },
    { label: "当前", width: 7, numeric: true },
  ],
  maxWidth: 32,
};

/**
 * @param {Record<string, number>} base Permanent attributes.
 * @param {Record<string, number>} current Effective attributes from the shared rules.
 * @param {(id: string) => void} [allocate] Present only when a point can be spent.
 * @returns {Row[]} Attribute values, with an action on the corresponding row.
 */
export function attributeRows(base, current, allocate) {
  return Object.entries(DATA.STATS).map(([id, stat]) => {
    /** Equipment alone accounts for the difference from the permanent value. */
    const bonus = current[id] - base[id];
    return {
      label: stat.name,
      cells: [
        String(base[id]),
        bonus > 0 ? `+${bonus}` : bonus < 0 ? String(bonus) : "—",
        String(current[id]),
      ],
      detail: stat.hint,
      run: allocate ? () => allocate(id) : undefined,
    };
  });
}

/** @param {Item} item @returns {string} Equipment stats, requirements and authored description. */
export function itemText(item) {
  /** Only stats that apply to this item. */
  const parts = [];
  if (item.type === "weapon")
    parts.push(`伤害 ${item.damage.join("–")}（${DATA.STATS[item.scale].name}加成）`);
  if (item.armor) parts.push(`护甲 ${item.armor}`);
  if (item.bonus) parts.push(attributeText(item.bonus, true));
  if (item.req) parts.push(`需求：${attributeText(item.req)}`);
  parts.push(item.desc);
  return parts.join(" · ");
}

/** @param {Reward} [reward] @returns {string} Known rewards without applying any effects. */
export function rewardText(reward) {
  /** Text for each reward that is present. */
  const parts = [];
  if (reward?.xp) parts.push(`${reward.xp} 经验值`);
  if (reward?.gold) parts.push(`${reward.gold} 金币`);
  for (const [id, qty] of reward?.items ?? []) parts.push(`${DATA.items[id].name} ×${qty}`);
  for (const [id, amount] of Object.entries(reward?.rep ?? {}))
    parts.push(`${DATA.FACTIONS[id].name}声望 ${amount > 0 ? "+" : ""}${amount}`);
  return parts.join(" · ");
}
