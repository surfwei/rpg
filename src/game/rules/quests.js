import { DATA } from "./gamedata.js";

/** @typedef {import('./types.js').ActionResult} ActionResult */
/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').GatedChoice} GatedChoice */
/** @typedef {import('./types.js').HeroState} HeroState */
/** @typedef {import('./types.js').Meta} Meta */
/** @typedef {import('./types.js').Quest} Quest */
/** @typedef {import('./types.js').QuestEntry} QuestEntry */
/** @typedef {import('./types.js').QuestObjective} QuestObjective */
/** @typedef {import('./types.js').QuestState} QuestState */

/**
 * Read current progress from the bag for collection and the saved counter otherwise.
 * @param {QuestEntry | null} entry
 * @param {QuestObjective} objective
 * @param {number} index
 * @param {HeroState['inventory']} inventory
 */
function progressFor(entry, objective, index, inventory) {
  if (!entry) return 0;
  if (objective.type === "collect")
    return Math.min(inventory[objective.item] || 0, objective.count);
  return Math.min(entry.progress[index] || 0, objective.count || 1);
}

/** @param {GameState['quests']} quests */
export function countCompletedQuests(quests) {
  let total = 0;
  for (const id of Object.keys(quests)) {
    if (quests[id].state === "completed") total += 1;
  }
  return total;
}

/**
 * Quest availability and progress for a campaign supplied by the caller.
 * @param {{state: GameState, meta: Meta}} game
 * @param {{emit: (name: string, payload?: *) => void, log: (text: string, type?: string) => void, requestAutosave: () => void}} effects
 * @param {{Bag: ReturnType<typeof import('./character.js').createCharacterRules>['Bag'], Hero: ReturnType<typeof import('./character.js').createCharacterRules>['Hero'], Rewards: ReturnType<typeof import('./character.js').createCharacterRules>['Rewards'], Achievements: ReturnType<typeof import('./character.js').createCharacterRules>['Achievements']}} systems
 */
export function createQuestRules(game, effects, systems) {
  const { Bag, Hero, Rewards, Achievements } = systems;

  /** Quest availability, objective tracking, and branching turn-ins. */
  const Quests = {
    /**
     * Read an existing quest progress entry.
     * @param {string} id
     * @returns {QuestEntry | null}
     */
    entry(id) {
      return game.state.quests[id] || null;
    },
    /**
     * Read the quest state without requiring a progress entry.
     * @param {string} id
     * @returns {QuestState | 'unstarted'}
     */
    status(id) {
      /** @type {QuestEntry | null} Progress entry for the requested quest. */
      const e = Quests.entry(id);
      return e ? e.state : "unstarted";
    },
    /**
     * Check whether the quest is still tracking objectives.
     * @param {string} id
     * @returns {boolean}
     */
    isActive(id) {
      return Quests.status(id) === "active";
    },
    /**
     * Check whether the quest is in progress or ready to turn in.
     * @param {string} id
     * @returns {boolean}
     */
    isOpen(id) {
      return ["active", "ready"].includes(Quests.status(id));
    },
    /**
     * Check whether the quest has been turned in.
     * @param {string} id
     * @returns {boolean}
     */
    isCompleted(id) {
      return Quests.status(id) === "completed";
    },

    /**
     * Check whether all prerequisites have been completed.
     * @param {string} id
     * @returns {boolean}
     */
    unlocked(id) {
      /** @type {Quest} Quest whose prerequisites are being checked. */
      const q = DATA.quests[id];
      return (q.requires || []).every((r) => Quests.isCompleted(r));
    },
    /**
     * List available new quests given by an NPC.
     * @param {string} npcId
     * @returns {Quest[]}
     */
    offeredBy(npcId) {
      return Object.values(DATA.quests).filter(
        (q) => q.giver === npcId && Quests.status(q.id) === "unstarted" && Quests.unlocked(q.id),
      );
    },
    /**
     * List quests ready to turn in to an NPC.
     * @param {string} npcId
     * @returns {Quest[]}
     */
    readyAt(npcId) {
      return Object.values(DATA.quests).filter(
        (q) => q.turnIn === npcId && Quests.status(q.id) === "ready",
      );
    },
    /**
     * List unfinished quests that will be turned in to an NPC.
     * @param {string} npcId
     * @returns {Quest[]}
     */
    activeAt(npcId) {
      return Object.values(DATA.quests).filter(
        (q) => q.turnIn === npcId && Quests.status(q.id) === "active",
      );
    },

    /**
     * Start tracking a quest and check any objectives already satisfied.
     * @param {string} id
     * @returns {boolean}
     */
    start(id) {
      /** @type {Quest} Candidate quest definition. */
      const q = DATA.quests[id];
      if (!q || Quests.status(id) !== "unstarted") return false;
      game.state.quests[id] = {
        state: "active",
        progress: q.objectives.map(() => 0),
        choice: null,
      };
      effects.log(`新任务：${q.title}`, "quest");
      effects.emit("toast", { msg: `已接取任务：${q.title}`, type: "quest" });
      effects.emit("sfx", "quest");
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
      const objective = DATA.quests[id].objectives[index];
      return progressFor(Quests.entry(id), objective, index, game.state.hero.inventory);
    },
    /**
     * Read the target count, defaulting single-step objectives to one.
     * @param {QuestObjective} obj
     * @returns {number}
     */
    objectiveNeeded(obj) {
      return obj.count || 1;
    },
    /**
     * Check an objective against its target count.
     * @param {string} id
     * @param {number} index
     * @returns {boolean}
     */
    objectiveDone(id, index) {
      return (
        Quests.objectiveProgress(id, index) >=
        Quests.objectiveNeeded(DATA.quests[id].objectives[index])
      );
    },

    /** Re-evaluate every open quest: moves quests between "active" and "ready". */
    refresh() {
      Object.keys(game.state.quests).forEach((id) => {
        /** @type {QuestEntry} Progress entry being reconciled. */
        const entry = game.state.quests[id];
        if (entry.state === "completed") return;
        /** @type {Quest} Definition of the open quest. */
        const q = DATA.quests[id];
        /** @type {boolean} Whether all objectives currently meet their targets. */
        const done = q.objectives.every((o, i) => Quests.objectiveDone(id, i));
        if (done && entry.state === "active") {
          entry.state = "ready";
          effects.log(
            `已达成《${q.title}》的目标。去找${DATA.npcs[q.turnIn].name}交付任务。`,
            "quest",
          );
          effects.emit("toast", { msg: `目标已达成：${q.title}`, type: "quest" });
          effects.emit("sfx", "quest");
        } else if (!done && entry.state === "ready") {
          entry.state = "active";
        }
      });
      effects.emit("update");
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
      Object.keys(game.state.quests).forEach((id) => {
        /** @type {QuestEntry} Progress entry for the current quest. */
        const entry = game.state.quests[id];
        if (entry.state !== "active") return;
        DATA.quests[id].objectives.forEach((obj, i) => {
          if (obj.type !== type || !matcher(obj)) return;
          /** @type {number} Target count for the matching objective. */
          const need = Quests.objectiveNeeded(obj);
          if ((entry.progress[i] || 0) >= need) return;
          entry.progress[i] = (entry.progress[i] || 0) + 1;
          changed = true;
          effects.emit("toast", {
            msg: `${DATA.quests[id].title}：${obj.text}（${Math.min(entry.progress[i], need)}/${need}）`,
            type: "quest",
          });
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
      Quests.advance("kill", (obj) => [].concat(obj.target).includes(enemyId));
    },
    /**
     * Record local exploration for relevant objectives.
     * @param {string} loc
     */
    onExplore(loc) {
      Quests.advance("explore", (obj) => obj.location === loc);
    },
    /**
     * Record crafting a recipe for relevant objectives.
     * @param {string} recipe
     */
    onCraft(recipe) {
      Quests.advance("craft", (obj) => obj.recipe === recipe);
    },
    /**
     * Record speaking to an NPC for relevant objectives.
     * @param {string} npc
     */
    onTalk(npc) {
      Quests.advance("talk", (obj) => obj.npc === npc);
    },

    /**
     * Check the attribute gate on a quest outcome.
     * @param {GatedChoice} choice
     * @returns {ActionResult}
     */
    choiceAvailable(choice) {
      if (!choice.requires) return { ok: true };
      /** Attribute and minimum required for this outcome. */
      const r = choice.requires;
      if (r.stat && Hero.attrs()[r.stat] < r.min)
        return { ok: false, reason: `需要${DATA.STATS[r.stat].name}达到 ${r.min}` };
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
      if (!q || !entry || entry.state !== "ready") return null;
      /** Chosen quest outcome, if the quest branches. */
      let choice = null;
      if (q.choices) {
        choice = q.choices.find((c) => c.id === choiceId);
        if (!choice || !Quests.choiceAvailable(choice).ok) return null;
      }
      q.objectives.forEach((obj) => {
        if (obj.type === "collect" && obj.consume) Bag.remove(obj.item, obj.count);
      });
      if (choice && choice.consume) Bag.remove("oakvale_seal", 1);
      entry.state = "completed";
      entry.choice = choiceId || null;
      /** @type {string[]} Summaries of the awarded effects. */
      const lines = Rewards.grant(choice ? choice.reward : q.reward);
      if (q.reward && choice) lines.push(...Rewards.grant(q.reward));
      game.meta.quests += 1;
      effects.log(`任务完成：${q.title}`, "quest");
      effects.emit("sfx", "success");
      if (choice && choice.ending) {
        game.state.world.ending = choice.ending;
        Achievements.unlock("hero");
      }
      Achievements.check();
      Quests.refresh();
      effects.requestAutosave();
      return { quest: q, choice, lines };
    },

    /** @returns {number} Quests turned in for the current campaign. */
    completedCount() {
      return countCompletedQuests(game.state.quests);
    },
  };

  return Quests;
}
