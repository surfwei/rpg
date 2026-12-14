import { DATA } from "./gamedata.js";
import { campaignClock } from "./clock.js";

/** @typedef {import('./types.js').ActionResult} ActionResult */
/** @typedef {import('./types.js').EventResolution} EventResolution */
/** @typedef {import('./types.js').ExplorationEvent} ExplorationEvent */
/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').GatedChoice} GatedChoice */
/** @typedef {import('./types.js').HeroState} HeroState */
/** @typedef {import('./types.js').Location} Location */
/** @typedef {import('./types.js').WorldAction} WorldAction */
/** @typedef {import('./types.js').WorldState} WorldState */

/**
 * Calculate travel time between two map locations.
 * @param {string} from
 * @param {string} to
 */
function travelHours(from, to) {
  if (from === to) return 0;
  const a = DATA.locations[from];
  const b = DATA.locations[to];
  if (a.region === "city" && b.region === "city") return 1;
  if (a.region === "city") return b.distance;
  if (b.region === "city") return a.distance;
  return 2 + Math.abs(a.distance - b.distance);
}

/**
 * Travel, exploration, time and recovery rules for one campaign.
 * @param {{state: GameState}} game
 * @param {{emit: (name: string, payload?: *) => void, log: (text: string, type?: string) => void, requestAutosave: () => void}} effects
 * @param {{Bag: ReturnType<typeof import('./character.js').createCharacterRules>['Bag'], Hero: ReturnType<typeof import('./character.js').createCharacterRules>['Hero'], Rep: ReturnType<typeof import('./character.js').createCharacterRules>['Rep'], Rewards: ReturnType<typeof import('./character.js').createCharacterRules>['Rewards'], Achievements: ReturnType<typeof import('./character.js').createCharacterRules>['Achievements'], Quests: ReturnType<typeof import('./quests.js').createQuestRules>, rolls: ReturnType<typeof import('./numbers.js').createRolls>}} systems
 */
export function createWorldRules(game, effects, systems) {
  const { Bag, Hero, Rep, Rewards, Achievements, Quests, rolls } = systems;

  /** Simulated time, journeys, location events, and recovery. */
  const World = {
    /**
     * Describe the simulated clock without consulting real-world dates.
     * @param {GameState} [state]
     * @returns {{day: number, hour: number, minute: number, period: string}}
     */
    clock(state = game.state) {
      return campaignClock(state.world.time);
    },
    /**
     * Return the next rumor, retaining a campaign's position in each NPC's rotation.
     * @param {string} npcId
     * @returns {string}
     */
    nextRumor(npcId) {
      const key = `rumor:${npcId}`;
      const flags = game.state.world.flags;
      const index = Number(flags[key] || 0);
      const rumors = DATA.npcs[npcId].rumors;
      flags[key] = index + 1;
      return rumors[index % rumors.length];
    },
    /** @returns {boolean} Whether the simulated clock is in the night period. */
    isNight() {
      /** @type {number} Current simulated hour. */
      const h = World.clock().hour;
      return h >= 21 || h < 5;
    },
    /** @returns {Location} Definition of the hero's current location. */
    location() {
      return DATA.locations[game.state.world.location];
    },
    /** @returns {string} Region of the hero's current location. */
    region() {
      return World.location().region;
    },
    /**
     * Advance the simulated clock and notify the interface.
     * @param {number} minutes
     */
    advance(minutes) {
      game.state.world.time += minutes;
      effects.emit("update");
    },

    /**
     * Calculate travel time between two map locations.
     * @param {string} from
     * @param {string} to
     * @returns {number}
     */
    travelHours,
    /**
     * Roll an enemy from a location's encounter table.
     * @param {string} locId
     * @returns {string | null}
     */
    ambushEnemy(locId) {
      /** Weighted local enemy IDs, where encounters are available. */
      const pool = DATA.locations[locId].enemyPool;
      return pool ? rolls.weightedPick(pool, (e) => e[1])[0] : null;
    },

    /**
     * Calculate the chance of an ambush while arriving at a location.
     * @param {string} locId
     * @returns {number}
     */
    ambushChance(locId) {
      if (DATA.locations[locId].region !== "wild") return 0;
      return 0.3 + (World.isNight() ? 0.15 : 0);
    },

    /**
     * Move the hero, advance time, and determine any arrival ambush.
     * @param {string} destId
     * @returns {ActionResult & {hours?: number, first?: boolean, ambush?: string | null}}
     */
    travel(destId) {
      /** @type {WorldState} Campaign travel state. */
      const world = game.state.world;
      if (destId === world.location) return { ok: false, reason: "你已经在这里了。" };
      /** @type {number} Duration of the journey. */
      const hours = World.travelHours(world.location, destId);
      World.advance(hours * 60);
      world.location = destId;
      /** @type {boolean} Whether this marks the first visit to the destination. */
      const first = !world.visited[destId];
      world.visited[destId] = true;
      effects.log(`你花了 ${hours} 小时抵达${DATA.locations[destId].name}。`, "info");
      if (first && Object.keys(world.visited).length >= DATA.LOCATION_ORDER.length)
        Achievements.unlock("explorer");
      /** @type {string | null} Encounter rolled for the destination. */
      const ambush = rolls.chance(World.ambushChance(destId)) ? World.ambushEnemy(destId) : null;
      Quests.refresh();
      effects.requestAutosave();
      return { ok: true, hours, first, ambush };
    },

    /**
     * Check whether a quest-gated location action is visible and available.
     * @param {WorldAction} action
     * @returns {ActionResult & {hidden?: boolean}}
     */
    questRequirementMet(action) {
      if (!action.requiresQuest) return { ok: true };
      if (game.state.world.flags[`defeated:${action.enemy}`])
        return { ok: false, hidden: true, reason: "路上空无一物。原先在这里的东西已经不见了。" };
      if (Quests.status(action.requiresQuest) === "active") return { ok: true };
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
      const flags = game.state.world.eventCounts;
      return (loc.events || []).filter((ev) => {
        if (poolIds && !poolIds.includes(ev.id)) return false;
        if (!poolIds && ev.id === "dice_game") return false;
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
      const world = game.state.world;
      /** @type {Location} Location being explored. */
      const loc = World.location();
      /** @type {ExplorationEvent[]} Events currently eligible for the action. */
      const events = World.eligibleEvents(loc, action.eventPool);
      /** Selected exploration event. */
      const event = rolls.weightedPick(events, (e) => e.weight || 1);
      world.eventCounts[event.id] = (world.eventCounts[event.id] || 0) + 1;
      world.exploreCounts[loc.id] = (world.exploreCounts[loc.id] || 0) + 1;
      World.advance((action.hours || 1) * 60);
      effects.log(`${event.title}：${event.text}`, "event");
      /** @type {{event: ExplorationEvent, resolved: EventResolution | null}} Event and any immediate resolution. */
      const result = { event, resolved: null };
      if (!event.choices) result.resolved = World.resolveEvent(event);
      Quests.onExplore(loc.id);
      effects.requestAutosave();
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
      if (r.stat && Hero.attrs()[r.stat] < r.min)
        return { ok: false, reason: `需要${DATA.STATS[r.stat].name}达到 ${r.min}` };
      if (r.item && Bag.count(r.item) < (r.qty || 1))
        return { ok: false, reason: `需要${DATA.items[r.item].name}` };
      if (r.gold && game.state.hero.gold < r.gold)
        return { ok: false, reason: `需要 ${r.gold} 枚金币` };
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
          const win = rolls.chance(choice.roll.chance);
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
      const lines = Rewards.grant(Object.assign({}, effects, { fight: undefined }), {
        goldBonus: true,
      });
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
      cfg.items.forEach((entry) => {
        if (!rolls.chance(entry.chance)) return;
        /** @type {number} Quantity gathered for this item. */
        const qty = rolls.range(entry.qty);
        Bag.add(entry.item, qty);
        found.push(`${DATA.items[entry.item].name}${qty > 1 ? " ×" + qty : ""}`);
      });
      Quests.refresh();
      effects.log(
        found.length ? `你采集到了${found.join("、")}。` : "你找了好几个小时，一无所获。",
        found.length ? "good" : "info",
      );
      /** @type {string | null} Encounter rolled while foraging. */
      const ambush = rolls.chance(cfg.ambush + (World.isNight() ? 0.1 : 0))
        ? World.ambushEnemy(loc.id)
        : null;
      effects.requestAutosave();
      return { found, ambush };
    },

    /** @returns {number} Tavern room price after any reputation discount. */
    restCost() {
      /** Tavern definition with the rest action. */
      const loc = DATA.locations.tavern;
      /** Rest action that sets the base price. */
      const action = loc.actions.find((a) => a.type === "rest");
      return Rep.value("common_folk") >= 25 ? Math.ceil(action.cost / 2) : action.cost;
    },

    /**
     * Pay for a full rest at the tavern and advance the clock.
     * @returns {ActionResult & {cost?: number, healed?: number}}
     */
    rest() {
      /** @type {HeroState} Hero paying for the room. */
      const hero = game.state.hero;
      /** @type {number} Gold required to rest at the tavern. */
      const cost = World.restCost();
      if (hero.gold < cost) return { ok: false, reason: `租一张床需要 ${cost} 枚金币。` };
      hero.gold -= cost;
      World.advance(8 * 60);
      /** @type {number} Actual health restored by the rest. */
      const healed = Hero.heal(Hero.maxHp());
      effects.log(`你在蛇杯酒馆睡了个好觉，恢复了 ${healed} 点生命。`, "good");
      effects.requestAutosave();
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
      const ambush = rolls.chance(chance) ? World.ambushEnemy(game.state.world.location) : null;
      World.advance((action.hours || 6) * 60);
      /** @type {number} Actual health restored. */
      const healed = Hero.heal(heal);
      effects.log(`你扎营过夜，恢复了 ${healed} 点生命。`, "good");
      effects.requestAutosave();
      return { healed, ambush };
    },

    /**
     * Wake the defeated hero at the tavern with a gold penalty.
     * @returns {{lost: number}}
     */
    respawn() {
      /** @type {HeroState} Hero recovering from defeat. */
      const hero = game.state.hero;
      /** @type {WorldState} Campaign state receiving defeat consequences. */
      const world = game.state.world;
      /** @type {number} Gold lost on defeat. */
      const lost = Math.floor(hero.gold * 0.15);
      hero.gold -= lost;
      hero.hp = Math.max(1, Math.round(Hero.maxHp() * 0.6));
      world.location = "tavern";
      world.visited.tavern = true;
      world.deaths += 1;
      World.advance(10 * 60);
      effects.log(
        `你在蛇杯酒馆醒来，头隐隐作痛。玛尔塔说，是好心的路人把你抬来的。你损失了 ${lost} 枚金币。`,
        "bad",
      );
      return { lost };
    },
  };

  return World;
}
