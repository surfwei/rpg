import { DATA } from "../game/rules/gamedata.js";
import { Combat, Game, Hero, Quests, Util, World } from "../game/rules/system.js";
import { rewardText, row, screen } from "./presentation.js";

/** @typedef {import('../game/rules/types.js').CombatBeat} CombatBeat */
/** @typedef {import('../game/rules/types.js').CombatStatus} CombatStatus */
/** @typedef {import('../game/rules/types.js').EventResolution} EventResolution */
/** @typedef {import('../game/rules/types.js').ExplorationEvent} ExplorationEvent */
/** @typedef {ReturnType<typeof World.location>['actions'][number]} LocationAction */
/** @typedef {import('./presentation.js').Command} Command */
/** @typedef {import('./presentation.js').Navigation} Navigation */
/** @typedef {import('./presentation.js').Panel} Panel */
/** @typedef {import('./presentation.js').Row} Row */

/** @param {string} id @returns {string[]} Current objective progress in authored order. */
export function objectiveLines(id) {
  return DATA.quests[id].objectives.map((objective, index) => {
    /** Required and achieved objective counts. */
    const need = Quests.objectiveNeeded(objective);
    const have = Quests.objectiveProgress(id, index);
    return `${have >= need ? "✓" : "□"} ${objective.text}${need > 1 ? `（${have}/${need}）` : ""}`;
  });
}

/** @param {string} id @returns {{icon: 'questOffer' | 'questReady', label: string} | undefined} Quest badge and hint for the person. */
function questMarker(id) {
  if (Quests.readyAt(id).length) return { icon: "questReady", label: "可交付任务" };
  if (Quests.offeredBy(id).length) return { icon: "questOffer", label: "有任务可接" };
  /** Whether an open quest requires speaking to this NPC. */
  const awaited = Object.keys(Game.state.quests).some(
    (questId) =>
      Quests.isActive(questId) &&
      DATA.quests[questId].objectives.some(
        (objective, index) =>
          objective.type === "talk" &&
          objective.npc === id &&
          !Quests.objectiveDone(questId, index),
      ),
  );
  return awaited ? { icon: "questOffer", label: "正在等你" } : undefined;
}

/** @param {CombatStatus[]} statuses @returns {string} Active statuses and their remaining turns. */
function statusText(statuses) {
  return (
    statuses.map(({ id, turns }) => `${DATA.STATUSES[id].name}（${turns}）`).join("、") || "无"
  );
}

/**
 * Own terminal scene transitions, dialogue branches and complete battle turns.
 * @param {Navigation} nav
 * @param {{craft: Command, shop: (id: string) => void, leave: Command}} commands
 */
export function createAdventure(nav, { craft, shop, leave }) {
  /**
   * Enter a battle and keep its recent beats separate from the campaign chronicle.
   * @param {string} enemyId
   * @param {string} source
   * @param {boolean} [ambush]
   */
  function beginCombat(enemyId, source, ambush = false) {
    /** The shared rules own all combat resources and damage calculations. */
    const fight = Combat.start(enemyId, { source, ambush });
    /** @type {string[]} Chronological battle transcript, bounded to keep the log readable. */
    const transcript = [fight.def.intro];
    if (ambush) transcript.push("你遭到了伏击！");
    transcript.push("第 1 回合：轮到你了。");

    /** @param {CombatBeat[]} beats Record the rules' messages without recomputing outcomes. */
    function record(beats) {
      for (const beat of beats) transcript.push(beat.text);
      if (transcript.length > 60) transcript.splice(0, transcript.length - 60);
    }

    /**
     * Apply the player's move and take enemy turns until the player can act or battle ends.
     * @param {'attack' | 'ability' | 'defend' | 'item' | 'flee'} kind
     * @param {string} [itemId]
     */
    function act(kind, itemId) {
      /** Outcome and narration from the submitted player action. */
      const result = Combat.playerAction(kind, itemId);
      if (!result.ok) {
        nav.tell(result.reason ?? "无法执行这个行动。");
        return;
      }
      if (kind === "item") nav.close();
      record(result.beats);
      while (!fight.over) {
        record(Combat.enemyTurn());
        if (fight.over) break;
        /** A status may prevent the hero from taking the next turn. */
        const start = Combat.startPlayerTurn();
        record(start.beats);
        if (start.canAct) break;
      }
      if (!fight.over) {
        transcript.push(`第 ${fight.round} 回合：轮到你了。`);
        return;
      }
      /** Rewards or consequences already applied to the campaign. */
      const summary = Combat.finish();
      /** Combat result heading and reward/consequence lines. */
      let title, lines;
      if (summary.result === "victory") {
        title = "胜利！";
        lines = [
          `你击败了${summary.enemy.name}。`,
          `+${summary.xp} 经验值 · +${summary.gold} 金币`,
          ...summary.loot.map(({ id, qty }) => `战利品：${DATA.items[id].name} ×${qty}`),
        ];
      } else if (summary.result === "defeat") {
        title = "你倒下了";
        lines = [
          `你失去知觉，随后在${DATA.locations.tavern.name}醒来。`,
          `-${summary.respawn.lost} 金币`,
        ];
      } else {
        title = "逃离战斗";
        lines = [`你成功逃离了${summary.enemy.name}。`];
      }
      nav.replace(() => ({
        key: "combat-result",
        panels: [
          {
            id: "combat-result",
            title,
            lines,
            rows: [row(summary.result === "defeat" ? "重新站起来" : "继续", nav.close)],
          },
          { id: "combat-log", title: "战斗记录", lines: transcript.slice().reverse() },
        ],
      }));
    }

    /** Show usable consumables without spending a turn until one is selected. */
    function items() {
      nav.open(() => {
        /** Combat consumables currently carried by the hero. */
        const rows = Combat.usableItems().map(({ item, qty }) => {
          /** Smoke cannot hide the hero from a boss. */
          const blocked = !!(item.effect.escape && fight.def.boss);
          return row(
            `${item.name} ×${qty}`,
            () => act("item", item.id),
            blocked ? "无法逃离首领战" : item.desc,
            blocked,
          );
        });
        return screen(
          "combat-items",
          "使用道具",
          [...rows, row("取消", nav.close)],
          rows.length ? undefined : ["没有可用的道具。"],
          nav.close,
        );
      });
    }

    nav.open(() => {
      /** Hero and class ability governing available battle actions. */
      const hero = Game.state.hero;
      const ability = DATA.classes[hero.cls].ability;
      /** Player resource cap used in the life meter. */
      const maxHp = Hero.maxHp();
      /** @type {Panel} Combat resources and the five player moves. */
      const battle = {
        id: "combat",
        title: `${fight.def.boss ? "首领战" : "战斗"}：${fight.def.name}`,
        lines: [
          `第 ${fight.round} 回合 · ${hero.name}的行动`,
          `${hero.name} · 状态：${statusText(fight.player.statuses)}`,
          `${fight.def.name} · 状态：${statusText(fight.enemy.statuses)}`,
          ...transcript.slice(-3),
        ],
        facts: [
          [
            "我方生命",
            `${Math.max(0, hero.hp)}/${maxHp}`,
            { ratio: hero.hp / maxHp, kind: "health" },
          ],
          [
            "敌方生命",
            `${Math.max(0, fight.enemy.hp)}/${fight.enemy.maxHp}`,
            { ratio: fight.enemy.hp / fight.enemy.maxHp, kind: "health" },
          ],
          [
            "能量",
            `${fight.energy}/${fight.maxEnergy}`,
            { ratio: fight.energy / fight.maxEnergy, kind: "energy" },
          ],
        ],
        rows: [
          row("攻击", () => act("attack"), `使用${Hero.weapon().name}进行普通攻击`),
          row(
            ability.name,
            () => act("ability"),
            `${ability.cost} 点能量 · ${ability.text}`,
            fight.energy < ability.cost,
          ),
          row("防御", () => act("defend"), "受到的伤害减半 · 恢复 3 点能量"),
          row("道具", items, "使用背包中的消耗品"),
          row(
            "逃跑",
            () => act("flee"),
            fight.def.boss ? "无法逃离首领战" : "尝试逃离敌人",
            !!fight.def.boss,
          ),
        ],
      };
      return {
        key: "combat",
        panels: [
          battle,
          { id: "combat-log", title: "战斗记录", lines: transcript.slice().reverse() },
        ],
      };
    });
  }

  /**
   * Show an event outcome and begin any encounter after acknowledgment.
   * @param {string} title
   * @param {EventResolution} result
   * @param {boolean} [ambush]
   */
  function outcome(title, { text, lines, fight }, ambush = false) {
    nav.open(() =>
      screen(
        "event-result",
        title,
        [
          row(fight ? "拔出武器" : "继续", () => {
            nav.close();
            if (fight) beginCombat(fight, "event", ambush);
          }),
        ],
        [text, ...lines],
      ),
    );
  }

  /**
   * Present unresolved exploration choices and apply exactly one of them.
   * @param {ExplorationEvent} event
   */
  function chooseEvent(event) {
    nav.open(() =>
      screen(
        `event-${event.id}`,
        event.title,
        event.choices.map((choice, index) => {
          /** Requirement status for this outcome. */
          const available = World.choiceAvailable(choice);
          return row(
            choice.label,
            () => {
              /** The rules apply one outcome, including any chance roll. */
              const resolved = World.resolveEvent(event, index);
              if (!resolved) return;
              Game.log(resolved.text, "event");
              Game.requestAutosave();
              nav.close();
              outcome(event.title, resolved);
            },
            available.reason,
            !available.ok,
          );
        }),
        [event.text],
      ),
    );
  }

  /** @param {string} id The ending awarded by a quest choice. */
  function ending(id) {
    /** Authored epilogue associated with the ending ID. */
    const story = DATA.ENDINGS[id];
    nav.clear();
    nav.open(() =>
      screen(
        "ending",
        `尾声 · ${story.title}`,
        [row("继续探索", nav.close), row("返回标题画面", leave)],
        [story.text, `${Game.state.hero.name}，感谢你游玩。你仍可自由探索这个王国。`],
      ),
    );
  }

  /** @param {string} npcId Talk to a local resident and follow their quest branches. */
  function talk(npcId) {
    /** The speaker and their current greeting. */
    const npc = DATA.npcs[npcId];
    let greeting = Util.pick(npc.greeting);
    Quests.onTalk(npcId);
    Game.requestAutosave();

    /** @param {string} id The conversation's selected quest. @param {'offer' | 'progress' | 'turnin'} mode */
    function discuss(id, mode) {
      /** Quest being offered, discussed or handed in. */
      const quest = DATA.quests[id];
      /** @param {string} [choiceId] Branch selected for a ready quest. */
      function complete(choiceId) {
        /** The chosen narrative and rewards returned by the rules. */
        const result = Quests.turnIn(id, choiceId);
        if (!result) return nav.tell("暂时无法完成这个任务。");
        greeting = Util.pick(npc.greeting);
        /** @type {Command} Complete the conversation or enter the epilogue. */
        const done = result.choice?.ending ? () => ending(result.choice.ending) : nav.close;
        nav.replace(() =>
          screen(
            `quest-result-${id}`,
            `任务完成：${quest.title}`,
            [row("继续", done)],
            [result.choice?.text ?? "干得好。", ...result.lines],
            done,
          ),
        );
      }

      nav.open(() => {
        /** @type {Row[]} Actions available in the chosen conversation branch. */
        let rows;
        /** @type {string[]} Authored speech and quest details. */
        let lines;
        if (mode === "offer") {
          rows = [
            row("接受任务", () => {
              if (!Quests.start(id)) return nav.tell("暂时无法接受这个任务。");
              Game.requestAutosave();
              greeting = `“很好，办妥了再回来。”《${quest.title}》已记入你的任务日志。`;
              nav.close();
            }),
            row("暂不接受", nav.close),
          ];
          lines = [
            quest.offer,
            ...quest.objectives.map(
              (objective) =>
                `○ ${objective.text}${objective.count > 1 ? `（${objective.count}）` : ""}`,
            ),
            `奖励：${quest.choices ? "取决于你的选择" : rewardText(quest.reward)}`,
          ];
          if (quest.minLevel > Game.state.hero.level)
            lines.push(`建议达到 ${quest.minLevel} 级，你目前是 ${Game.state.hero.level} 级。`);
        } else if (mode === "progress") {
          rows = [row("返回", nav.close)];
          lines = [quest.summary, ...objectiveLines(id)];
        } else {
          lines = [quest.complete];
          if (quest.choices) {
            lines.push("选择任务的结局：");
            /** Some branches share a base reward; do not display an empty label. */
            const sharedReward = rewardText(quest.reward);
            if (sharedReward) lines.push(`共同奖励：${sharedReward}`);
            rows = quest.choices.map((choice) => {
              /** Attribute requirements for this ending. */
              const available = Quests.choiceAvailable(choice);
              return row(
                choice.label,
                () => complete(choice.id),
                available.ok ? rewardText(choice.reward) : available.reason,
                !available.ok,
              );
            });
          } else {
            lines.push(`奖励：${rewardText(quest.reward)}`);
            rows = [row("完成任务", () => complete())];
          }
          rows.push(row("暂不提交", nav.close));
        }
        return screen(`quest-${mode}-${id}`, quest.title, rows, lines, nav.close);
      });
    }

    /** Ask for a rumor and allow the player to hear the next one. */
    function rumors() {
      /** Current rumor; its position in the rotation belongs to the campaign. */
      let line = World.nextRumor(npcId);
      Game.requestAutosave();
      nav.open(() =>
        screen(
          `rumors-${npcId}`,
          `打听消息 · ${npc.name}`,
          [
            row("再打听一条消息", () => {
              line = World.nextRumor(npcId);
              Game.requestAutosave();
            }),
            row("返回", nav.close),
          ],
          [line],
          nav.close,
        ),
      );
    }

    nav.open(() =>
      screen(
        `dialogue-${npcId}`,
        npc.name,
        [
          ...Quests.readyAt(npcId).map((quest) =>
            row(
              `? 汇报：${quest.title}`,
              () => discuss(quest.id, "turnin"),
              undefined,
              false,
              quest.id,
            ),
          ),
          ...Quests.offeredBy(npcId).map((quest) =>
            row(`! ${quest.title}`, () => discuss(quest.id, "offer"), undefined, false, quest.id),
          ),
          ...Quests.activeAt(npcId).map((quest) =>
            row(
              `询问：${quest.title}`,
              () => discuss(quest.id, "progress"),
              undefined,
              false,
              quest.id,
            ),
          ),
          ...(npc.shop ? [row("看看商品", () => shop(npc.shop))] : []),
          row("打听消息", rumors),
          row("告辞", nav.close),
        ],
        [npc.title, greeting],
        nav.close,
      ),
    );
  }

  /** Describe and run actions at the current world location. @param {LocationAction} action */
  function perform(action) {
    switch (action.type) {
      case "talk":
        return talk(action.npc);
      case "shop":
        return shop(action.shop);
      case "craft":
        return craft();
      case "rest": {
        /** Price and resulting healing from the shared rest rule. */
        const result = World.rest();
        if (!result.ok) return nav.tell(result.reason);
        return outcome("一夜好眠", {
          text: "一觉醒来，你神清气爽，准备继续上路。",
          lines: [`-${result.cost} 金币`, `+${result.healed} 生命值`],
          fight: null,
        });
      }
      case "explore": {
        /** Drawn event and any immediate outcome. */
        const { event, resolved } = World.explore(action);
        return resolved ? outcome(event.title, resolved) : chooseEvent(event);
      }
      case "fight":
        World.advance((action.hours || 1) * 60);
        return beginCombat(World.ambushEnemy(World.location().id), "hunt");
      case "forage": {
        /** Gathering yields and possible encounter. */
        const { found, ambush } = World.forage();
        return outcome(
          "采集",
          {
            text: found.length
              ? "你在树根、苔藓和溪床间仔细搜寻。"
              : "你搜寻了两个小时，却一无所获。",
            lines: found.map((item) => `找到${item}`),
            fight: ambush,
          },
          !!ambush,
        );
      }
      case "camp": {
        /** Real healing and possible encounter from the campsite. */
        const { healed, ambush } = World.camp(action);
        return outcome(
          "扎营",
          {
            text: ambush
              ? "你刚在篝火旁安顿下来，黑暗中就传来了动静……"
              : "你生起一堆小火。这一夜平安无事。",
            lines: [`+${healed} 生命值`],
            fight: ambush,
          },
          !!ambush,
        );
      }
      case "boss":
        World.advance((action.hours || 1) * 60);
        return beginCombat(action.enemy, "boss");
    }
  }

  /** Offer every destination with the shared travel costs and warnings. */
  function map() {
    nav.open(() => {
      /** Current location and recorded visits. */
      const world = Game.state.world;
      return screen(
        "map",
        "世界地图 · 埃瑟尔加德王国",
        DATA.LOCATION_ORDER.map((id) => {
          /** Destination, current location status and details. */
          const loc = DATA.locations[id];
          const here = id === world.location;
          /** Mark dangerous destinations beside their names, not just in the description. */
          const dangerous = !here && loc.region === "wild";
          const detail = [here ? "当前位置" : `${World.travelHours(world.location, id)} 小时`];
          if (dangerous) detail.push("可能遭遇伏击");
          if (!world.visited[id]) detail.push("未探索");
          detail.push(loc.summary);
          return row(
            dangerous ? `${loc.name} · ⚠ 危险` : loc.name,
            () => {
              /** The shared travel rule chooses whether this trip ends in an ambush. */
              const result = World.travel(id);
              if (!result.ok) return nav.tell(result.reason);
              nav.clear();
              /** Place and time shared by normal travel and an ambush result. */
              const arrival = `你走了 ${result.hours} 小时，抵达${loc.name}。`;
              if (result.ambush)
                outcome(
                  "遭遇伏击！",
                  { text: `${arrival}有东西早就在等着你。`, lines: [], fight: result.ambush },
                  true,
                );
              else nav.tell(arrival);
            },
            detail.join(" · "),
            here,
            id,
          );
        }),
        ["城内相邻地点相距一小时。去荒野可能遭遇伏击，夜里更要当心。"],
        nav.close,
      );
    });
  }

  /** @returns {Panel} The current location and available local actions. */
  function scene() {
    /** Definition of the location currently occupied by the hero. */
    const loc = World.location();
    /** People first, then other actions, in one keyboard-selectable list. */
    const rows = [];
    for (const action of loc.actions) {
      if (action.type !== "talk") continue;
      /** The person's title accompanies their quest badge and hint. */
      const { title } = DATA.npcs[action.npc];
      /** Apply the same badge priority as the web location view. */
      const marker = questMarker(action.npc);
      rows.push({
        label: action.label,
        anchor: action.id,
        icon: marker?.icon,
        detail: marker ? `${title} · ${marker.label}` : title,
        run: () => perform(action),
      });
    }
    /** Locations without people start directly with actions. */
    const actionStart = rows.length;
    if (actionStart > 0) rows[0].heading = "人物";
    for (const action of loc.actions) {
      if (action.type === "talk") continue;
      /** Cost, requirement, or action description. */
      let detail = action.hours ? `${action.hours} 小时` : "";
      /** Whether the rules allow choosing this row. */
      let disabled = false;
      if (action.type === "craft") detail = "工坊";
      else if (action.type === "shop") detail = "买卖物品";
      else if (action.type === "camp") detail += " · 恢复 40% 生命值";
      else if (action.type === "forage") detail = "2 小时 · 搜寻材料";
      else if (action.type === "rest") {
        /** Reputation-adjusted room price. */
        const cost = World.restCost();
        disabled = Game.state.hero.gold < cost;
        detail = `${cost} 金币 · ${detail}${disabled ? " · 金币不足" : ""}`;
      } else if (action.type === "boss") {
        /** Quest gates can disable a boss action or hide a defeated encounter. */
        const available = World.questRequirementMet(action);
        if (available.hidden) continue;
        disabled = !available.ok;
        if (disabled) detail = available.reason;
      } else if (action.type === "explore" && !World.eligibleEvents(loc, action.eventPool).length) {
        disabled = true;
        detail = "目前没有可触发的事件";
      }
      rows.push(row(action.label, () => perform(action), detail, disabled, action.id));
    }
    rows.push({ label: "旅行", run: map, detail: "打开世界地图", icon: "map" });
    rows[actionStart].heading = "你要做什么？";
    /** Narration and any warning specific to this location and time. */
    const lines = [loc.description];
    if (loc.region === "wild")
      lines.push(
        `荒野：敌人随时可能发动袭击。${World.isNight() ? "夜幕已降临，敌人的攻击更猛烈。" : ""}`,
      );
    return {
      id: "scene",
      title: loc.name,
      emblem: loc.region === "wild" ? "wild" : "settlement",
      lines,
      rows,
    };
  }

  return { scene, map };
}
