import { createStore } from "zustand/vanilla";

/** @typedef {import('../rules/types.js').GameState} GameState */
/** @typedef {import('../rules/types.js').Settings} Settings */
/** @typedef {import('../rules/types.js').Meta} Meta */
/** @typedef {import('../rules/types.js').Fight} Fight */
/**
 * @typedef {object} CampaignSnapshot
 * @property {GameState | null} state
 * @property {Settings} settings
 * @property {Meta} meta
 * @property {Fight | null} fight
 * @property {number} revision Use this for consumers of nested campaign data.
 */

/**
 * Own the active campaign, encounter, and player profile. Actions publish one
 * outer snapshot while keeping the live records used between combat playback
 * beats in place. The snapshot and its revision are observable; nested values
 * are live records, not historical snapshots.
 * @param {Settings} settings
 * @param {Meta} meta
 */
export function createCampaign(settings, meta) {
  const store = createStore(
    () =>
      /** @type {CampaignSnapshot} */ ({
        state: null,
        settings,
        meta,
        fight: null,
        revision: 0,
      }),
  );
  /** @type {CampaignSnapshot | null} */
  let current = null;

  /** @returns {CampaignSnapshot} */
  function getState() {
    return current ?? store.getState();
  }

  /**
   * Apply a transition; nested rules participate in the same publication.
   * @template T
   * @param {() => T} operation
   * @returns {T}
   */
  function transact(operation) {
    if (current) return operation();
    const previous = store.getState();
    const next = { ...previous, revision: previous.revision + 1 };
    let result;
    current = next;
    try {
      result = operation();
    } finally {
      current = null;
    }
    store.setState(next, true);
    return result;
  }

  /** @param {Partial<Omit<CampaignSnapshot, 'revision'>>} values */
  function replace(values) {
    transact(() => {
      Object.assign(getState(), values);
    });
  }

  return { getState, subscribe: store.subscribe, replace, transact };
}
