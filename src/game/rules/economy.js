import { DATA } from "./gamedata.js";

/** @typedef {import('./types.js').ActionResult} ActionResult */
/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').HeroState} HeroState */
/** @typedef {import('./types.js').Item} Item */

/** @param {number} standing @param {number} charisma @param {number} passive */
function shopDiscount(standing, charisma, passive) {
  const repBonus = standing >= 60 ? 0.15 : standing >= 25 ? 0.1 : 0;
  const chaBonus = Math.max(0, charisma - 10) * 0.01;
  return Math.min(0.25, passive + chaBonus + repBonus);
}

/** @param {Record<string, number>} materials @param {HeroState['inventory']} inventory */
function missingMaterials(materials, inventory) {
  const missing = [];
  for (const id of Object.keys(materials)) {
    const need = materials[id];
    const have = inventory[id] || 0;
    if (have < need) missing.push({ id, need, have });
  }
  return missing;
}

/**
 * Trade and crafting backed by the same inventory and world rules.
 * @param {{state: GameState}} game
 * @param {{emit: (name: string, payload?: *) => void, log: (text: string, type?: string) => void, requestAutosave: () => void}} effects
 * @param {{Bag: ReturnType<typeof import('./character.js').createCharacterRules>['Bag'], Hero: ReturnType<typeof import('./character.js').createCharacterRules>['Hero'], Rep: ReturnType<typeof import('./character.js').createCharacterRules>['Rep'], Achievements: ReturnType<typeof import('./character.js').createCharacterRules>['Achievements'], Quests: ReturnType<typeof import('./quests.js').createQuestRules>, World: ReturnType<typeof import('./world.js').createWorldRules>}} systems
 */
export function createEconomyRules(game, effects, systems) {
  const { Bag, Hero, Rep, Achievements, Quests, World } = systems;

  /** Shop prices, discounts, and transactions. */
  const Economy = {
    /**
     * Calculate the discount from passive bonuses, charisma, and shop reputation.
     * @param {string} shopId
     * @returns {number}
     */
    discount(shopId) {
      const shop = DATA.shops[shopId];
      const standing = shop && shop.faction ? Rep.value(shop.faction) : 0;
      return shopDiscount(standing, Hero.attrs().cha, Hero.mods().discount);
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
      return Math.max(
        1,
        Math.floor(DATA.items[itemId].value * (0.4 + Economy.discount(shopId) * 0.5)),
      );
    },
    /**
     * Check whether an item can be sold at any shop.
     * @param {string} itemId
     * @returns {boolean}
     */
    sellable(itemId) {
      /** @type {Item} Candidate item from the catalog. */
      const item = DATA.items[itemId];
      return item.value > 0 && item.type !== "quest";
    },
    /**
     * Buy one unit from shop stock if the hero can afford it.
     * @param {string} shopId
     * @param {string} itemId
     * @returns {ActionResult & {price?: number}}
     */
    buy(shopId, itemId) {
      /** @type {HeroState} Hero paying for the item. */
      const hero = game.state.hero;
      if (!DATA.shops[shopId].stock.includes(itemId))
        return { ok: false, reason: "这件物品不出售。" };
      /** @type {number} Price after applicable discounts. */
      const price = Economy.buyPrice(itemId, shopId);
      if (hero.gold < price) return { ok: false, reason: "金币不足。" };
      hero.gold -= price;
      Bag.add(itemId, 1);
      effects.log(`你花了 ${price} 枚金币购买${DATA.items[itemId].name}。`, "info");
      effects.emit("sfx", "coin");
      Quests.refresh();
      effects.requestAutosave();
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
      const hero = game.state.hero;
      if (!Economy.sellable(itemId) || Bag.count(itemId) < 1)
        return { ok: false, reason: "无法出售这件物品。" };
      /** @type {number} Gold received for the item. */
      const price = Economy.sellPrice(itemId, shopId);
      Bag.remove(itemId, 1);
      hero.gold += price;
      effects.log(`你卖出了${DATA.items[itemId].name}，得到 ${price} 枚金币。`, "info");
      effects.emit("sfx", "coin");
      Achievements.check();
      Quests.refresh();
      effects.requestAutosave();
      return { ok: true, price };
    },
  };

  /** Crafting station checks, ingredients, and recipe execution. */
  const Crafting = {
    /** @returns {string[]} Crafting station IDs available at the current location. */
    stationsHere() {
      return DATA.locations[game.state.world.location].stations || [];
    },
    /**
     * Report every recipe ingredient the hero does not have enough of.
     * @param {string} recipeId
     * @returns {Array<{id: string, need: number, have: number}>}
     */
    missing(recipeId) {
      return missingMaterials(DATA.recipes[recipeId].materials, game.state.hero.inventory);
    },
    /**
     * Check whether the hero can make a recipe at the current location.
     * @param {string} recipeId
     * @returns {ActionResult}
     */
    status(recipeId) {
      /** Recipe whose requirements are being checked. */
      const recipe = DATA.recipes[recipeId];
      if (!Crafting.stationsHere().includes(recipe.station))
        return { ok: false, reason: `需要使用${DATA.STATIONS[recipe.station].name}` };
      const inventory = game.state.hero.inventory;
      for (const id of Object.keys(recipe.materials)) {
        if ((inventory[id] || 0) < recipe.materials[id]) return { ok: false, reason: "材料不足" };
      }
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
      Object.keys(recipe.materials).forEach((id) => Bag.remove(id, recipe.materials[id]));
      Bag.add(recipe.result, 1);
      game.state.stats.crafted += 1;
      effects.log(`你制作了${DATA.items[recipe.result].name}。`, "good");
      effects.emit("sfx", "success");
      World.advance(45);
      Achievements.unlock("crafter");
      Quests.onCraft(recipeId);
      effects.requestAutosave();
      return { ok: true, item: DATA.items[recipe.result] };
    },
  };

  return { Economy, Crafting };
}
