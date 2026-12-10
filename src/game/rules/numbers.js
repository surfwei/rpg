/** @typedef {import('./types.js').Amount} Amount */

/**
 * Restrict a number to the given inclusive bounds.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Campaign rolls use the supplied random stream in encounter order.
 * @param {() => number} rand Sample the unit interval, excluding 1.
 */
export function createRolls(rand) {
  const rolls = {
    /** Sample the unit interval, excluding 1. */
    rand,
    /**
     * Roll a uniformly distributed integer between two inclusive bounds.
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    randInt(min, max) {
      return Math.floor(rolls.rand() * (max - min + 1)) + min;
    },
    /**
     * Roll an inclusive range or pass through a fixed amount.
     * @param {Amount} value
     * @returns {number}
     */
    range(value) {
      return Array.isArray(value) ? rolls.randInt(value[0], value[1]) : value;
    },
    /**
     * Pick an entry uniformly without copying or rearranging the list.
     * @template T
     * @param {readonly T[]} list
     * @returns {T | undefined}
     */
    pick(list) {
      return list[Math.floor(rolls.rand() * list.length)];
    },
    /**
     * Restrict a number to the given inclusive bounds.
     * @param {number} value
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    clamp(value, min, max) {
      return Math.max(min, Math.min(max, value));
    },
    /**
     * Test a probability against one random draw.
     * @param {number} p
     * @returns {boolean}
     */
    chance(p) {
      return rolls.rand() < p;
    },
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
      let roll = rolls.rand() * total;
      for (/** @type {T} */ const entry of entries) {
        roll -= weightOf(entry);
        if (roll <= 0) return entry;
      }
      return entries[entries.length - 1];
    },
  };
  return rolls;
}
