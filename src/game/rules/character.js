import { DATA } from "./gamedata.js";
import { countCompletedQuests } from "./quests.js";

/** @typedef {import('./types.js').ActionResult} ActionResult */
/** @typedef {import('./types.js').CharacterChoice} CharacterChoice */
/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').HeroState} HeroState */
/** @typedef {import('./types.js').Item} Item */
/** @typedef {import('./types.js').Meta} Meta */
/** @typedef {import('./types.js').Reward} Reward */

const HeroStats = {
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
    if (!r || !c || !b) throw new Error("Invalid character choices");
    /** @type {Record<string, number>} The permanent attributes before any equipment bonuses. */
    const attrs = {};
    Object.keys(DATA.STATS).forEach((k) => {
      attrs[k] = DATA.BASE_ATTRIBUTE + (r.stats[k] || 0) + (c.stats[k] || 0) + (b.stats[k] || 0);
    });
    /** @type {HeroState} Initial hero save state. */
    const hero = {
      name,
      race,
      cls,
      background,
      level: 1,
      xp: 0,
      points: 0,
      gold: b.gold,
      attrs,
      hp: 1,
      inventory: {},
      equipment: { weapon: null, head: null, chest: null, trinket: null },
      rep: { the_crown: 0, merchants_guild: 0, common_folk: 0 },
    };
    return hero;
  },

  /**
   * Combine the passive bonuses from race and background.
   * @param {HeroState} hero
   * @returns {Record<string, number>}
   */
  mods(hero) {
    /** @type {Record<string, number>} Passive modifiers by effect. */
    const total = { armor: 0, crit: 0, xpMult: 0, goldMult: 0, discount: 0, energy: 0, rage: 0 };
    [DATA.races[hero.race].mods, DATA.backgrounds[hero.background].mods].forEach((m) => {
      Object.keys(m || {}).forEach((k) => {
        total[k] = (total[k] || 0) + m[k];
      });
    });
    return total;
  },

  /**
   * Combine permanent attributes with bonuses from equipped items.
   * @param {HeroState} hero
   * @returns {Record<string, number>}
   */
  attrs(hero) {
    /** @type {Record<string, number>} Effective attribute scores. */
    const total = Object.assign({}, hero.attrs);
    Object.values(hero.equipment).forEach((id) => {
      /** Item equipped in the current slot, if any. */
      const item = id && DATA.items[id];
      if (item && item.bonus)
        Object.keys(item.bonus).forEach((k) => {
          total[k] += item.bonus[k];
        });
    });
    return total;
  },

  /**
   * Calculate maximum health from effective constitution, level, and class.
   * @param {HeroState} hero
   * @returns {number}
   */
  maxHp(hero) {
    return 12 + HeroStats.attrs(hero).con * 2 + hero.level * 5 + DATA.classes[hero.cls].hp;
  },
  /**
   * Calculate starting combat energy from class, effective intelligence, and passives.
   * @param {HeroState} hero
   * @returns {number}
   */
  maxEnergy(hero) {
    return (
      DATA.classes[hero.cls].energy +
      HeroStats.mods(hero).energy +
      Math.floor(HeroStats.attrs(hero).int / 4)
    );
  },
  /**
   * Combine passive armour and armour granted by equipment.
   * @param {HeroState} hero
   * @returns {number}
   */
  armor(hero) {
    /** @type {number} Armour accumulated across equipment slots. */
    let armor = HeroStats.mods(hero).armor;
    Object.values(hero.equipment).forEach((id) => {
      /** Item equipped in the current slot, if any. */
      const item = id && DATA.items[id];
      if (item && item.armor) armor += item.armor;
    });
    return armor;
  },
  /**
   * Calculate base critical-hit probability.
   * @param {HeroState} hero
   * @returns {number}
   */
  critChance(hero) {
    return 0.05 + HeroStats.attrs(hero).dex * 0.004 + HeroStats.mods(hero).crit;
  },
  /**
   * Read the hero's weapon or the unarmed damage profile.
   * @param {HeroState} hero
   * @returns {Pick<Item, 'id' | 'name' | 'damage' | 'scale' | 'icon'>}
   */
  weapon(hero) {
    /** Weapon in the hero's equipped weapon slot, if any. */
    const item = hero.equipment.weapon && DATA.items[hero.equipment.weapon];
    return item || { id: "fists", name: "赤手空拳", damage: [1, 3], scale: "str", icon: "👊" };
  },
  /**
   * Read the cumulative experience required for a level.
   * @param {number} level
   * @returns {number}
   */
  xpForLevel(level) {
    return DATA.LEVEL_XP[level - 1];
  },
  /**
   * Read the next level threshold, or null once at the level cap.
   * @param {HeroState} hero
   * @returns {number | null}
   */
  xpToNext(hero) {
    return hero.level >= DATA.MAX_LEVEL ? null : DATA.LEVEL_XP[hero.level];
  },
};

/**
 * Character, inventory, rewards and reputation rules for one campaign.
 * @param {{state: GameState, meta: Meta}} game
 * @param {{emit: (name: string, payload?: *) => void, log: (text: string, type?: string) => void}} effects
 * @param {ReturnType<typeof import('./numbers.js').createRolls>} rolls
 */
export function createCharacterRules(game, effects, rolls) {
  /** Standing with each of the world's factions. */
  const Rep = {
    /**
     * Change standing within the reputation bounds and log the applied difference.
     * @param {string} faction
     * @param {number} amount
     * @returns {number | null} Applied change or null for an unknown faction.
     */
    change(faction, amount) {
      /** @type {Record<string, number>} Current faction standings. */
      const rep = game.state.hero.rep;
      if (!(faction in rep)) return null;
      /** @type {number} Starting standing. */
      const before = rep[faction];
      rep[faction] = rolls.clamp(before + amount, -100, 100);
      /** @type {number} Actual change after applying reputation bounds. */
      const delta = rep[faction] - before;
      if (delta !== 0) {
        /** @type {string} Display prefix for a gain. */
        const sign = delta > 0 ? "+" : "";
        effects.log(
          `${DATA.FACTIONS[faction].name}声望 ${sign}${delta}。`,
          delta > 0 ? "good" : "bad",
        );
      }
      return delta;
    },
    /**
     * Read a faction's current standing.
     * @param {string} faction
     * @returns {number}
     */
    value(faction) {
      return game.state.hero.rep[faction] || 0;
    },
    /**
     * Describe which tier a numeric standing belongs to.
     * @param {number} value
     * @returns {string}
     */
    title(value) {
      if (value <= -50) return "憎恨";
      if (value <= -15) return "不信任";
      if (value < 15) return "中立";
      if (value < 40) return "尊重";
      if (value < 70) return "敬重";
      return "崇敬";
    },
  };

  /* ---------------------------------------------------------------------------
       Inventory
       --------------------------------------------------------------------------- */

  /** Carried item stacks, excluding currently equipped items. */
  const Bag = {
    /**
     * Add to the stack for an item.
     * @param {string} id
     * @param {number} [qty=1]
     */
    add(id, qty = 1) {
      if (!DATA.items[id]) throw new Error(`Unknown item: ${id}`);
      /** @type {Record<string, number>} Stacks by item ID. */
      const inv = game.state.hero.inventory;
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
      const inv = game.state.hero.inventory;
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
    count(id) {
      return game.state.hero.inventory[id] || 0;
    },
    /** @type {Record<string, number>} Sort rank for inventory display groups. */
    typeOrder: { weapon: 0, armor: 1, trinket: 2, consumable: 3, material: 4, junk: 5, quest: 6 },
    /** @returns {Array<{item: Item, qty: number}>} Known stacks sorted by type and name. */
    list() {
      return Object.entries(game.state.hero.inventory)
        .map(([id, qty]) => ({ item: DATA.items[id], qty }))
        .filter((entry) => entry.item)
        .sort(
          (a, b) =>
            Bag.typeOrder[a.item.type] - Bag.typeOrder[b.item.type] ||
            a.item.name.localeCompare(b.item.name),
        );
    },
  };

  /** Character creation, effective stats, and equipment management. */
  const Hero = {
    create: HeroStats.create,
    mods(hero = game.state.hero) {
      return HeroStats.mods(hero);
    },
    attrs(hero = game.state.hero) {
      return HeroStats.attrs(hero);
    },
    maxHp(hero = game.state.hero) {
      return HeroStats.maxHp(hero);
    },
    maxEnergy(hero = game.state.hero) {
      return HeroStats.maxEnergy(hero);
    },
    armor(hero = game.state.hero) {
      return HeroStats.armor(hero);
    },
    critChance(hero = game.state.hero) {
      return HeroStats.critChance(hero);
    },
    weapon(hero = game.state.hero) {
      return HeroStats.weapon(hero);
    },
    xpForLevel(level) {
      return HeroStats.xpForLevel(level);
    },
    xpToNext(hero = game.state.hero) {
      return HeroStats.xpToNext(hero);
    },

    /**
     * Restore health up to the current maximum.
     * @param {number} amount
     * @returns {number} Actual health restored.
     */
    heal(amount) {
      /** @type {HeroState} Hero receiving healing. */
      const hero = game.state.hero;
      /** @type {number} Health before healing. */
      const before = hero.hp;
      hero.hp = rolls.clamp(hero.hp + amount, 0, Hero.maxHp());
      return hero.hp - before;
    },

    /**
     * Apply experience and level up at each crossed threshold.
     * @param {number} amount
     * @returns {number} Experience after passive modifiers.
     */
    addXp(amount) {
      /** @type {HeroState} Hero receiving experience. */
      const hero = game.state.hero;
      /** @type {number} Award after the passive experience modifier. */
      const gained = Math.round(amount * (1 + Hero.mods().xpMult));
      if (hero.level >= DATA.MAX_LEVEL) return gained;
      hero.xp += gained;
      while (hero.level < DATA.MAX_LEVEL && hero.xp >= DATA.LEVEL_XP[hero.level]) {
        /** @type {number} Maximum health at the old level. */
        const hpBefore = Hero.maxHp();
        hero.level += 1;
        hero.points += DATA.POINTS_PER_LEVEL;
        hero.hp = Math.min(
          Hero.maxHp(),
          hero.hp + (Hero.maxHp() - hpBefore) + Math.round(Hero.maxHp() * 0.25),
        );
        effects.log(`你升到了 ${hero.level} 级！还有 ${hero.points} 点属性点可以分配。`, "good");
        effects.emit("levelup", hero.level);
      }
      if (hero.level >= 5) Achievements.unlock("veteran");
      return gained;
    },

    /**
     * Spend one unassigned point on a permanent attribute.
     * @param {string} attr
     * @returns {boolean}
     */
    spendPoint(attr) {
      /** @type {HeroState} Hero whose attributes are being changed. */
      const hero = game.state.hero;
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
    meetsRequirements(item, hero = game.state.hero) {
      /** @type {Record<string, number>} Effective attribute scores. */
      const attrs = Hero.attrs(hero);
      /** @type {string[]} IDs of the attributes below the item's requirements. */
      const missing = Object.keys(item.req || {}).filter((k) => attrs[k] < item.req[k]);
      return {
        ok: missing.length === 0,
        missing: missing.map((k) => `${DATA.STATS[k].short} ${item.req[k]}`),
      };
    },

    /**
     * Equip a carried item and return the replaced item to the bag.
     * @param {string} id
     * @returns {ActionResult & {slot?: string, previous?: string | null}}
     */
    equip(id) {
      /** @type {HeroState} Hero whose gear changes. */
      const hero = game.state.hero;
      /** @type {Item} Candidate item from the catalog. */
      const item = DATA.items[id];
      /** @type {string | undefined} Target equipment slot, if the item can be worn. */
      const slot = item && (item.type === "weapon" ? "weapon" : item.slot);
      if (!slot || !(slot in hero.equipment)) return { ok: false, reason: "无法装备这件物品。" };
      if (Bag.count(id) < 1) return { ok: false, reason: "你没有这件物品。" };
      /** Requirement check for the candidate gear. */
      const req = Hero.meetsRequirements(item);
      if (!req.ok)
        return {
          ok: false,
          reason: `装备${item.name}需要满足以下属性要求：${req.missing.join("、")}。`,
        };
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
      const hero = game.state.hero;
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
      if (!item || item.type !== "consumable") return { ok: false, reason: "无法使用这件物品。" };
      if (Bag.count(id) < 1) return { ok: false, reason: "你没有这件物品。" };
      /** Effects provided by the chosen consumable. */
      const effect = item.effect;
      if (!effect.heal || item.combatOnly)
        return { ok: false, reason: `${item.name}只能在战斗中使用。` };
      if (game.state.hero.hp >= Hero.maxHp()) return { ok: false, reason: "你的生命已满。" };
      Bag.remove(id, 1);
      /** @type {number} Actual health restored. */
      const healed = Hero.heal(effect.heal);
      effects.log(`你使用了${item.name}，恢复了 ${healed} 点生命。`, "good");
      return { ok: true, healed };
    },
  };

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
      const hero = game.state.hero;
      /** @type {string[]} Display lines for effects that were applied. */
      const lines = [];
      if (reward.xp) {
        /** @type {number} Experience after passive modifiers. */
        const xp = Hero.addXp(reward.xp);
        lines.push(`+${xp} 经验`);
      }
      if (reward.gold) {
        /** @type {number} Rolled gold amount before any passive bonus. */
        let gold = rolls.range(reward.gold);
        if (goldBonus && gold > 0) gold = Math.round(gold * (1 + Hero.mods().goldMult));
        if (gold !== 0) {
          hero.gold = Math.max(0, hero.gold + gold);
          lines.push(gold > 0 ? `+${gold} 金币` : `${gold} 金币`);
          Achievements.check();
        }
      }
      (reward.items || []).forEach((entry) => {
        /** Item ID and fixed or rolled stack size, normalized from either reward format. */
        const [id, qty] = Array.isArray(entry) ? entry : [entry.item, entry.qty];
        if (entry.chance !== undefined && !rolls.chance(entry.chance)) return;
        /** @type {number} Rolled quantity, defaulting to one. */
        const amount = rolls.range(qty || 1);
        if (amount > 0) {
          Bag.add(id, amount);
          lines.push(`${DATA.items[id].name}${amount > 1 ? " ×" + amount : ""}`);
        }
      });
      (reward.removeItems || []).forEach(({ item, qty }) => {
        if (Bag.remove(item, qty || 1)) lines.push(`消耗：${DATA.items[item].name}`);
      });
      Object.keys(reward.rep || {}).forEach((f) => {
        /** @type {number | null} Actual change in standing. */
        const delta = Rep.change(f, reward.rep[f]);
        if (delta) lines.push(`${DATA.FACTIONS[f].name}声望 ${delta > 0 ? "+" : ""}${delta}`);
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
    },
  };

  /** Achievement awards for the current campaign and lifetime profile. */
  const Achievements = {
    /**
     * Award and announce an achievement once per campaign.
     * @param {string} id
     */
    unlock(id) {
      if (!game.state || game.state.achievements[id]) return;
      game.state.achievements[id] = true;
      game.meta.achievements[id] = true;
      /** Display metadata for the unlocked achievement. */
      const a = DATA.achievements[id];
      effects.emit("toast", { msg: `已解锁成就：${a.name}`, type: "achievement" });
      effects.log(`已解锁成就：${a.name}`, "quest");
      effects.emit("sfx", "success");
    },
    /** Check achievements based on current gold and completed quests. */
    check() {
      /** @type {GameState | null} Campaign state, if a game is active. */
      const s = game.state;
      if (!s) return;
      if (s.hero.gold >= 500) Achievements.unlock("rich");
      if (countCompletedQuests(s.quests) >= 5) Achievements.unlock("quester");
    },
    /** @returns {number} Known achievements unlocked across all campaigns. */
    count() {
      return Object.keys(DATA.achievements).filter((id) => game.meta.achievements[id]).length;
    },
  };

  return { Rep, Bag, Hero, Rewards, Achievements };
}
