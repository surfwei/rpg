import { DATA } from "./gamedata.js";
import { clamp } from "./numbers.js";

/** @typedef {import('./types.js').ActionResult} ActionResult */
/** @typedef {import('./types.js').CombatBeat} CombatBeat */
/** @typedef {import('./types.js').CombatSide} CombatSide */
/** @typedef {import('./types.js').CombatStatus} CombatStatus */
/** @typedef {import('./types.js').CombatSummary} CombatSummary */
/** @typedef {import('./types.js').Enemy} Enemy */
/** @typedef {import('./types.js').Fight} Fight */
/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').HeroState} HeroState */
/** @typedef {import('./types.js').Item} Item */
/** @typedef {import('./types.js').Meta} Meta */
/** @typedef {import('./types.js').RunStats} RunStats */
/** @typedef {import('./types.js').Settings} Settings */
/** @typedef {import('./types.js').WorldState} WorldState */

/** @param {number} armor */
function armorFactor(armor) {
  return 100 / (100 + armor * 6);
}

/**
 * Apply armor to damage, with a minimum of one.
 * @param {number} damage
 * @param {number} armor
 */
function reduce(damage, armor) {
  return Math.max(1, Math.round(damage * armorFactor(armor)));
}

/** @param {number} playerDex @param {number} foeDex */
function playerHitChance(playerDex, foeDex) {
  return clamp(0.8 + (playerDex - foeDex) * 0.015, 0.55, 0.97);
}

/** @param {number} playerDex @param {number} foeDex @param {boolean} guarding */
function enemyHitChance(playerDex, foeDex, guarding) {
  return clamp(0.8 + (foeDex - playerDex) * 0.015 - (guarding ? 0.2 : 0), 0.45, 0.92);
}

/** @param {number} playerDex @param {number} foeDex */
function fleeChance(playerDex, foeDex) {
  return clamp(0.45 + (playerDex - foeDex) * 0.03, 0.2, 0.85);
}

/**
 * Turn-based encounters against the supplied campaign, with explicit rolls and effects.
 * @param {{state: GameState, settings: Settings, meta: Meta, world: WorldState | null, fight: Fight | null}} game
 * @param {{emit: (name: string, payload?: *) => void, log: (text: string, type?: string) => void, requestAutosave: () => void}} effects
 * @param {{Bag: ReturnType<typeof import('./character.js').createCharacterRules>['Bag'], Hero: ReturnType<typeof import('./character.js').createCharacterRules>['Hero'], Achievements: ReturnType<typeof import('./character.js').createCharacterRules>['Achievements'], Quests: ReturnType<typeof import('./quests.js').createQuestRules>, World: ReturnType<typeof import('./world.js').createWorldRules>, rolls: ReturnType<typeof import('./numbers.js').createRolls>}} systems
 */
export function createCombatRules(game, effects, systems) {
  const { Bag, Hero, Achievements, Quests, World, Study, rolls } = systems;

  /** Turn-based fights and the combat beats played back by the interface. */
  const Combat = {
    get active() {
      return game.fight;
    },
    set active(fight) {
      game.fight = fight;
    },
    armorFactor,
    reduce,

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
      const diff = DATA.DIFFICULTY[game.settings.difficulty];
      /** @type {number} Enemy health at the current difficulty. */
      const maxHp = Math.round(def.hp * diff.enemyHealth);
      const energy = Hero.maxEnergy();
      Combat.active = {
        enemyId,
        def,
        source,
        ambush,
        enemy: { hp: maxHp, maxHp, statuses: [], enraged: false, stunImmune: 0 },
        player: { statuses: [], defending: false, stunImmune: 0 },
        energy,
        maxEnergy: energy,
        round: 1,
        board: Study.board(rolls),
        over: null,
        actions: 0,
      };
      effects.log(def.intro, "combat");
      effects.emit("sfx", "attack");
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
      return Object.assign(
        {
          kind: "info",
          text: "",
          amount: 0,
          target: null,
          crit: false,
          playerHp: game.state.hero.hp,
          enemyHp: c.enemy.hp,
          energy: c.energy,
          playerStatuses: c.player.statuses.map((s) => s.id),
          enemyStatuses: c.enemy.statuses.map((s) => s.id),
        },
        partial,
      );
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
      const target = side === "enemy" ? c.enemy : c.player;
      if (status.id === "stun" && target.stunImmune > 0) return false;
      /** @type {CombatStatus | undefined} Current instance of the same status. */
      const existing = target.statuses.find((s) => s.id === status.id);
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
      const list = side === "player" ? c.player.statuses : c.enemy.statuses;
      /** @type {CombatBeat[]} Playback beats for damage-over-time effects. */
      const beats = [];
      list.forEach((s) => {
        /** Rules and display metadata for the ticking status. */
        const info = DATA.STATUSES[s.id];
        if (!info.dot) return;
        if (side === "player") {
          /** @type {number} Damage capped at the player's remaining health. */
          const hurt = Math.min(s.dmg, Math.max(0, game.state.hero.hp));
          game.state.hero.hp -= hurt;
          beats.push(
            Combat.snapshot({
              kind: "dot",
              target: "player",
              amount: hurt,
              text: `你因${info.name}受到 ${hurt} 点伤害。`,
            }),
          );
        } else {
          c.enemy.hp = Math.max(0, c.enemy.hp - s.dmg);
          beats.push(
            Combat.snapshot({
              kind: "dot",
              target: "enemy",
              amount: s.dmg,
              text: `${c.def.name}因${info.name}受到 ${s.dmg} 点伤害。`,
            }),
          );
        }
      });
      list.forEach((s) => {
        if (DATA.STATUSES[s.id].dot) s.turns -= 1;
      });
      /** @type {CombatStatus[]} Effects that should remain after this tick. */
      const keep = list.filter((s) => s.turns > 0 || s.id === "stun");
      list.length = 0;
      keep.forEach((s) => list.push(s));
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
        c.over = "victory";
        beats.push(Combat.snapshot({ kind: "end", text: `${c.def.name}倒下了！` }));
        return true;
      }
      if (game.state.hero.hp <= 0) {
        game.state.hero.hp = 0;
        c.over = "defeat";
        beats.push(Combat.snapshot({ kind: "end", text: "你倒在地上，眼前渐渐暗了下去……" }));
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
      if (/bow/.test(id)) return "射击";
      if (/dagger/.test(id)) return "用匕首刺向";
      if (/staff/.test(id)) return "挥杖击向";
      if (/axe/.test(id)) return "抡斧劈向";
      if (/sword|blade/.test(id)) return "挥剑斩向";
      return "攻击";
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
      const base =
        rolls.randInt(weapon.damage[0], weapon.damage[1]) + Math.floor(attrs[weapon.scale] / 4);
      return base * multiplier * Combat.rageMultiplier();
    },

    /** @returns {number} Damage multiplier at the hero's current health. */
    rageMultiplier() {
      /** @type {HeroState} Hero whose current health determines rage. */
      const hero = game.state.hero;
      /** @type {number} Passive bonus applied below the rage threshold. */
      const rage = Hero.mods().rage;
      return rage && hero.hp / Hero.maxHp() < 0.4 ? 1 + rage : 1;
    },

    /** @returns {number} Hit probability for a basic attack against the current foe. */
    hitChance() {
      return playerHitChance(Hero.attrs().dex, Combat.active.def.dex);
    },

    /**
     * Apply final enemy damage and capture its playback beat.
     * @param {number} damage
     * @param {{crit?: boolean, label?: string}} [options]
     * @returns {CombatBeat}
     */
    dealToEnemy(damage, { crit = false, label = "" } = {}) {
      /** Fight containing the enemy that takes damage. */
      const c = Combat.active;
      c.enemy.hp = Math.max(0, c.enemy.hp - damage);
      return Combat.snapshot({
        kind: crit ? "crit" : "hit",
        target: "enemy",
        amount: damage,
        crit,
        text: label,
      });
    },

    /**
     * Resolve the player's action and return its playback beats or rejection.
     * @param {'answer' | 'item' | 'flee'} action
     * @param {string | {card: import('./vocabulary.js').WordCard, choice: string}} [arg] Item ID or answer.
     * @returns {ActionResult & {beats: CombatBeat[]}}
     */
    playerAction(action, arg) {
      /** An empty board means this turn has already been spent. */
      const c = Combat.active;
      if (!c || c.over || !c.board.length) return { ok: false, beats: [] };
      /** @type {CombatBeat[]} Beats to play back for this action. */
      const beats = [];
      /** Only a current card can authorize an attack, class ability or guard. */
      const card = action === "answer" && typeof arg === "object" ? arg?.card : null;
      /** Class ability shared by validation and execution. */
      const ability = DATA.classes[game.state.hero.cls].ability;
      if (action === "answer") {
        if (!c.board.includes(card) || !card.choices.includes(arg.choice))
          return { ok: false, beats, reason: "请选择本回合的单词和词义。" };
        if (card.kind === "ability" && c.energy < ability.cost)
          return { ok: false, beats, reason: `需要 ${ability.cost} 点能量。` };
        /** Correct meaning is revealed only after a valid submission. */
        const meaning = Study.answer(card.word, arg.choice);
        if (arg.choice !== meaning) {
          beats.push(
            Combat.snapshot({
              text: `答错了！${card.word} · ${meaning}。本回合未出手，已记入营地错词。`,
            }),
          );
          c.actions += 1;
          c.board.length = 0;
          return { ok: true, beats };
        }
        beats.push(Combat.snapshot({ text: `答对了！${card.word} · ${meaning}` }));
      }

      if (card?.kind === "attack") {
        /** Weapon profile used to narrate a basic attack. */
        const weapon = Hero.weapon();
        if (!rolls.chance(Combat.hitChance())) {
          beats.push(
            Combat.snapshot({
              kind: "miss",
              target: "enemy",
              text: `你${Combat.weaponVerb(weapon)}${c.def.name}，但没有命中。`,
            }),
          );
        } else {
          /** @type {boolean} Whether the attack landed a critical hit. */
          const crit = rolls.chance(Hero.critChance());
          /** @type {number} Final damage after the critical multiplier and armour. */
          const dmg = Combat.reduce(Combat.rawWeaponDamage() * (crit ? 1.75 : 1), c.def.armor);
          beats.push(
            Combat.dealToEnemy(dmg, {
              crit,
              label: `你${Combat.weaponVerb(weapon)}${c.def.name}，造成 ${dmg} 点伤害${crit ? "（暴击）！" : "。"}`,
            }),
          );
        }
      } else if (card?.kind === "ability") {
        c.energy -= ability.cost;
        Combat.useAbility(ability.id, beats);
      } else if (card?.kind === "defend") {
        c.player.defending = true;
        c.energy = Math.min(c.maxEnergy, c.energy + 3);
        beats.push(
          Combat.snapshot({ kind: "guard", text: "你摆出防御姿态，趁机喘了口气。（能量 +3）" }),
        );
      } else if (action === "item" && typeof arg === "string") {
        /** @type {ActionResult} Whether the selected item could be used. */
        const result = Combat.useItem(arg, beats);
        if (!result.ok) return { ok: false, beats: [], reason: result.reason };
      } else if (action === "flee") {
        if (c.def.boss) return { ok: false, beats: [], reason: "这场战斗无法逃离！" };
        /** @type {number} Escape probability against the current enemy. */
        const chance = fleeChance(Hero.attrs().dex, c.def.dex);
        if (rolls.chance(chance)) {
          c.over = "fled";
          beats.push(Combat.snapshot({ kind: "end", text: "你甩开敌人，逃进了荒野。" }));
        } else {
          beats.push(Combat.snapshot({ kind: "info", text: "你试图逃跑，却被敌人截住了！" }));
        }
      } else {
        return { ok: false, beats: [] };
      }
      c.actions += 1;
      c.board.length = 0;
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
      const name = DATA.classes[game.state.hero.cls].ability.name;
      if (id === "shield_bash") {
        /** @type {number} Shield Bash damage after armour. */
        const dmg = Combat.reduce(Combat.rawWeaponDamage(1.2), c.def.armor);
        beats.push(
          Combat.dealToEnemy(dmg, {
            label: `你使出${name}，猛撞${c.def.name}，造成 ${dmg} 点伤害。`,
          }),
        );
        if (c.enemy.hp > 0) {
          /** @type {boolean} Whether the foe could be stunned. */
          const stunned = Combat.addStatus("enemy", { id: "stun", turns: 1 });
          beats.push(
            Combat.snapshot({
              kind: "status",
              target: "enemy",
              statusId: stunned ? "stun" : undefined,
              text: stunned ? `${c.def.name}陷入眩晕！` : `${c.def.name}抵抗了眩晕。`,
            }),
          );
        }
      } else if (id === "aimed_shot") {
        /** @type {boolean} Critical roll with Aimed Shot's bonus. */
        const crit = rolls.chance(rolls.clamp(Hero.critChance() + 0.25, 0, 0.9));
        /** @type {number} Aimed Shot damage after armour. */
        const dmg = Combat.reduce(Combat.rawWeaponDamage(1.7) * (crit ? 1.75 : 1), c.def.armor);
        beats.push(
          Combat.dealToEnemy(dmg, {
            crit,
            label: `你使出${name}，命中${c.def.name}，造成 ${dmg} 点伤害${crit ? "（暴击）！" : "。"}`,
          }),
        );
      } else if (id === "firebolt") {
        /** @type {boolean} Whether Firebolt landed a critical hit. */
        const crit = rolls.chance(Hero.critChance());
        /** @type {number} Firebolt damage, which bypasses armour. */
        const dmg = Math.round(
          (rolls.randInt(8, 12) + Math.floor(attrs.int / 3)) *
            (crit ? 1.75 : 1) *
            Combat.rageMultiplier(),
        );
        beats.push(
          Combat.dealToEnemy(dmg, {
            crit,
            label: `你射出${name}，火焰吞没${c.def.name}，造成 ${dmg} 点伤害${crit ? "（暴击）！" : "。"}`,
          }),
        );
        if (c.enemy.hp > 0) {
          Combat.addStatus("enemy", { id: "burn", turns: 3, dmg: 3 });
          beats.push(
            Combat.snapshot({
              kind: "status",
              target: "enemy",
              statusId: "burn",
              text: `${c.def.name}燃烧起来了！`,
            }),
          );
        }
      } else if (id === "backstab") {
        /** @type {boolean} Whether the target is vulnerable to the stun bonus. */
        const stunned = c.enemy.statuses.some((s) => s.id === "stun");
        /** @type {boolean} Critical roll with any applicable stun bonus. */
        const crit = rolls.chance(Hero.critChance() + (stunned ? 0.3 : 0));
        /** @type {number} Backstab damage after armour. */
        const dmg = Combat.reduce(
          Combat.rawWeaponDamage(1.9) * (crit ? 1.75 : 1) * (stunned ? 1.25 : 1),
          c.def.armor,
        );
        beats.push(
          Combat.dealToEnemy(dmg, {
            crit,
            label: `你绕到${c.def.name}身后使出${name}，造成 ${dmg} 点伤害${crit ? "（暴击）！" : "。"}`,
          }),
        );
        if (c.enemy.hp > 0) {
          Combat.addStatus("enemy", { id: "bleed", turns: 3, dmg: 3 });
          beats.push(
            Combat.snapshot({
              kind: "status",
              target: "enemy",
              statusId: "bleed",
              text: `${c.def.name}开始流血！`,
            }),
          );
        }
      }
    },

    /** @returns {Array<{item: Item, qty: number}>} Carried consumables shown during combat. */
    usableItems() {
      return Bag.list().filter((e) => e.item.type === "consumable");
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
      if (!item || item.type !== "consumable" || Bag.count(id) < 1)
        return { ok: false, reason: "无法使用这件物品。" };
      /** Effects provided by the chosen consumable. */
      const effect = item.effect;
      if (effect.escape && c.def.boss) return { ok: false, reason: "烟雾瞒不过这个敌人！" };
      if (effect.heal && !effect.damage && !effect.energy && game.state.hero.hp >= Hero.maxHp())
        return { ok: false, reason: "你的生命已满。" };
      Bag.remove(id, 1);
      if (effect.escape) {
        c.over = "fled";
        beats.push(Combat.snapshot({ kind: "end", text: "你掷出一枚烟雾弹，消失在烟幕中。" }));
        return { ok: true };
      }
      if (effect.damage) {
        /** @type {number} Rolled damage from the consumable. */
        const dmg = rolls.range(effect.damage);
        beats.push(Combat.dealToEnemy(dmg, { label: `你掷出${item.name}，造成 ${dmg} 点伤害。` }));
        if (effect.status && c.enemy.hp > 0) {
          Combat.addStatus("enemy", {
            id: effect.status,
            turns: 3,
            dmg: effect.status === "burn" ? 3 : 2,
          });
          beats.push(
            Combat.snapshot({
              kind: "status",
              target: "enemy",
              statusId: effect.status,
              text: `${c.def.name}进入${DATA.STATUSES[effect.status].name}状态！`,
            }),
          );
        }
      }
      if (effect.heal) {
        /** @type {number} Actual health restored by the consumable. */
        const healed = Hero.heal(effect.heal);
        beats.push(
          Combat.snapshot({
            kind: "heal",
            target: "player",
            amount: healed,
            text: `你使用了${item.name}，恢复了 ${healed} 点生命。`,
          }),
        );
      }
      if (effect.energy) {
        c.energy = Math.min(c.maxEnergy, c.energy + effect.energy);
        beats.push(
          Combat.snapshot({
            kind: "energy",
            text: `你使用了${item.name}，恢复了 ${effect.energy} 点能量。`,
          }),
        );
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
      const hero = game.state.hero;
      if (c.enemy.stunImmune > 0) c.enemy.stunImmune -= 1;
      beats.push(...Combat.tickStatuses("enemy"));
      if (Combat.checkOver(beats)) return beats;

      /** @type {CombatStatus | undefined} Stun that would prevent this enemy turn. */
      const stun = c.enemy.statuses.find((s) => s.id === "stun");
      if (stun) {
        c.enemy.statuses = c.enemy.statuses.filter((s) => s.id !== "stun");
        c.enemy.stunImmune = 1;
        beats.push(
          Combat.snapshot({
            kind: "status",
            target: "enemy",
            statusId: "stun",
            text: `${c.def.name}陷入眩晕，无法在本回合行动。`,
          }),
        );
        c.player.defending = false;
        return beats;
      }

      /** @type {Enemy} Enemy stats and special rules. */
      const def = c.def;
      if (def.enrage && !c.enemy.enraged && c.enemy.hp / c.enemy.maxHp < def.enrage.below) {
        c.enemy.enraged = true;
        beats.push(Combat.snapshot({ kind: "info", text: def.enrage.text }));
      }

      /** Active difficulty's enemy stat multipliers. */
      const diff = DATA.DIFFICULTY[game.settings.difficulty];
      /** First enemy ability whose chance roll passed, if any. */
      const ability = (def.abilities || []).find((a) => rolls.chance(a.chance));
      /** @type {boolean} Whether the hero guarded during the prior action. */
      const defending = c.player.defending;
      /** @type {number} Enemy hit probability after applying the guard penalty. */
      const hitChance = enemyHitChance(Hero.attrs().dex, def.dex, defending);
      /** @type {string} Attack name used in the miss narration. */
      const attackName = ability ? ability.name : "攻击";

      if (!rolls.chance(hitChance)) {
        beats.push(
          Combat.snapshot({
            kind: "miss",
            target: "player",
            text: `${def.name}的${attackName}没有击中你。`,
          }),
        );
      } else {
        /** @type {number} Enemy damage before armour and guard reductions. */
        let raw =
          rolls.randInt(def.damage[0], def.damage[1]) *
          (ability ? ability.mult : 1) *
          diff.enemyDamage;
        if (c.enemy.enraged) raw *= def.enrage.mult;
        if (game.world && World.isNight() && World.region() === "wild") raw *= 1.1;
        /** @type {number} Effective hero armour against this attack. */
        const armor = def.spectral ? Hero.armor() * 0.5 : Hero.armor();
        /** @type {number} Damage after armour, before the optional guard reduction. */
        let dmg = Combat.reduce(raw, armor);
        if (defending) dmg = Math.max(1, Math.round(dmg * 0.5));
        hero.hp = Math.max(0, hero.hp - dmg);
        /** @type {string} Enemy-hit narration for the playback beat. */
        const text = ability
          ? `${def.name}使出${ability.name}，对你造成 ${dmg} 点伤害${defending ? "（已防御）" : ""}。`
          : `${def.name}击中了你，造成 ${dmg} 点伤害${defending ? "（已防御）" : ""}。`;
        beats.push(Combat.snapshot({ kind: "hit", target: "player", amount: dmg, text }));
        if (hero.hp > 0 && ability && ability.status) {
          /** @type {boolean} Whether guarding blocked a stun. */
          const resisted = ability.status.id === "stun" && defending;
          if (resisted) {
            beats.push(
              Combat.snapshot({ kind: "info", text: "你稳稳防住了这一击，没有陷入眩晕。" }),
            );
          } else if (Combat.addStatus("player", ability.status)) {
            beats.push(
              Combat.snapshot({
                kind: "status",
                target: "player",
                statusId: ability.status.id,
                text: `你进入${DATA.STATUSES[ability.status.id].name}状态！`,
              }),
            );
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
      beats.push(...Combat.tickStatuses("player"));
      if (Combat.checkOver(beats)) return { beats, canAct: false };
      /** @type {CombatStatus | undefined} Stun that would prevent this player turn. */
      const stun = c.player.statuses.find((s) => s.id === "stun");
      if (stun) {
        c.player.statuses = c.player.statuses.filter((s) => s.id !== "stun");
        c.player.stunImmune = 1;
        beats.push(
          Combat.snapshot({
            kind: "status",
            target: "player",
            statusId: "stun",
            text: "你陷入眩晕，本回合无法行动！",
          }),
        );
        return { beats, canAct: false };
      }
      c.board = Study.board(rolls);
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
      const hero = game.state.hero;
      /** @type {CombatSummary} Result details for the combat summary. */
      const summary = { result: c.over, enemy: c.def, xp: 0, gold: 0, loot: [], lines: [] };
      if (c.over === "victory") {
        /** @type {RunStats} Counters for the current campaign. */
        const stats = game.state.stats;
        stats.kills[c.enemyId] = (stats.kills[c.enemyId] || 0) + 1;
        stats.totalKills += 1;
        game.meta.kills += 1;
        summary.xp = Hero.addXp(c.def.xp);
        /** @type {number} Rolled enemy gold before the hero's passive bonus. */
        const goldRoll = rolls.range(c.def.gold);
        summary.gold = Math.round(goldRoll * (1 + Hero.mods().goldMult));
        hero.gold += summary.gold;
        (c.def.loot || []).forEach((entry) => {
          if (entry.requiresQuest && !Quests.isActive(entry.requiresQuest)) return;
          if (!rolls.chance(entry.chance)) return;
          /** @type {number} Rolled loot quantity. */
          const qty = rolls.range(entry.qty || 1);
          Bag.add(entry.item, qty);
          summary.loot.push({ id: entry.item, qty });
        });
        if (c.def.boss) game.state.world.flags[`defeated:${c.enemyId}`] = true;
        effects.log(
          `战斗胜利！你击败了${c.def.name}，获得 ${summary.xp} 点经验、${summary.gold} 枚金币。`,
          "good",
        );
        summary.loot.forEach((l) =>
          effects.log(`战利品：${DATA.items[l.id].name}${l.qty > 1 ? " ×" + l.qty : ""}`, "good"),
        );
        World.advance(30);
        Achievements.unlock("first_blood");
        if (stats.totalKills >= 25) Achievements.unlock("slayer");
        Quests.onKill(c.enemyId);
        Achievements.check();
      } else if (c.over === "defeat") {
        summary.respawn = World.respawn();
      } else if (c.over === "fled") {
        effects.log(`你从${c.def.name}面前逃走了。`, "info");
        World.advance(15);
      }
      Combat.active = null;
      Quests.refresh();
      effects.requestAutosave();
      return summary;
    },
  };

  return Combat;
}
