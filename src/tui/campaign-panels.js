import { DATA } from "../game/rules/gamedata.js";
import { Bag, Crafting, Economy, Game, Hero, Quests, Rep, World } from "../game/rules/system.js";
import { objectiveLines } from "./adventure.js";
import { itemIcon, stationIcons } from "./icons.js";
import { attributeRows, attributeTable, clockText, itemText, row, screen } from "./presentation.js";

/** @typedef {import('./presentation.js').Fact} Fact */
/** @typedef {import('./presentation.js').MarkedText} MarkedText */
/** @typedef {import('./presentation.js').Navigation} Navigation */
/** @typedef {import('./presentation.js').Panel} Panel */
/** @typedef {import('./presentation.js').Row} Row */

/** @satisfies {Record<string, {label: string, types: string[] | null, icon: import('./presentation.js').StatusIcon}>} */
const categories = {
  all: { label: "全部", types: null, icon: "backpack" },
  gear: { label: "装备", types: ["weapon", "armor", "trinket"], icon: "armor" },
  consumable: { label: "消耗品", types: ["consumable"], icon: "alchemy" },
  materials: { label: "材料", types: ["material", "junk"], icon: "layers" },
  quest: { label: "任务物品", types: ["quest"], icon: "scroll" },
};

/** @satisfies {Record<keyof typeof DATA.STATS | keyof typeof DATA.EQUIPMENT_SLOTS, import('./presentation.js').StatusIcon>} */
const heroFactIcons = {
  str: "strength",
  dex: "dexterity",
  con: "constitution",
  int: "intelligence",
  cha: "charisma",
  weapon: "weapon",
  head: "head",
  chest: "chest",
  trinket: "trinket",
};

/** @type {import('./presentation.js').Table} Quantities and actions have fixed columns in the backpack. */
const bagTable = {
  label: "物品",
  columns: [
    { label: "数量", width: 7, numeric: true },
    { label: "操作", width: 12 },
  ],
  maxWidth: 38,
};

/** @type {import('./presentation.js').Table} Equipped item and available action. */
const equipmentTable = {
  label: "部位 · 当前装备",
  columns: [{ label: "操作", width: 12 }],
  maxWidth: 36,
};

/** @returns {string[]} Current hero identity, vital resources and combat statistics. */
function heroLines() {
  /** Hero and weapon profile used in the sheet and sidebar. */
  const hero = Game.state.hero;
  const weapon = Hero.weapon();
  /** Next cumulative experience threshold, or null at the level cap. */
  const next = Hero.xpToNext();
  return [
    hero.name,
    `${hero.level} 级${DATA.races[hero.race].name}${DATA.classes[hero.cls].name}`,
    `生命 ${hero.hp}/${Hero.maxHp()} · 金币 ${hero.gold}`,
    next ? `经验 ${hero.xp}/${next}` : "已达到最高等级",
    `护甲 ${Hero.armor()} · 能量上限 ${Hero.maxEnergy()}`,
    `${weapon.name} ${weapon.damage.join("–")} · 暴击 ${Math.round(Hero.critChance() * 100)}%`,
  ];
}

/** @param {'active' | 'completed'} tab @returns {string[]} Quest IDs in main-story-first order. */
function questsIn(tab) {
  /** Registered quests for the current campaign. */
  const ids = Object.keys(Game.state.quests);
  return ids
    .filter(tab === "active" ? Quests.isOpen : Quests.isCompleted)
    .sort(
      (a, b) => Number(DATA.quests[b].type === "main") - Number(DATA.quests[a].type === "main"),
    );
}

/** @param {string} id @returns {string} Recipient and destination for handing in the quest. */
function turnInText(id) {
  /** The NPC who accepts the task and their location. */
  const npc = DATA.npcs[DATA.quests[id].turnIn];
  return `${npc.name}（${DATA.locations[npc.location].name}）`;
}

/** @param {Record<string, boolean>} flags @returns {Row[]} Locked and earned achievements. */
function achievementRows(flags) {
  return Object.entries(DATA.achievements).map(([id, achievement]) =>
    row(`${flags[id] ? "✓" : "○"} ${achievement.name}`, undefined, achievement.text),
  );
}

/** @param {Navigation} nav Build campaign side panels and secondary gameplay windows. */
export function createCampaignPanels(nav) {
  /** @type {keyof typeof categories} Persistent category while browsing the backpack. */
  let filter = "all";
  /** @type {'active' | 'completed'} Last-viewed quest journal tab. */
  let journalTab = "active";

  /** Open the backpack with equipment management and category filters. */
  function inventory() {
    nav.open(() => {
      /** Hero and currently selected item category. */
      const hero = Game.state.hero;
      const category = categories[filter];
      /** Carried, but not equipped, items in the selected category. */
      const items = Bag.list().filter(
        ({ item }) => !category.types || category.types.includes(item.type),
      );
      /** @type {Row[]} Item actions, including read-only entries for materials and quest items. */
      const bagRows = items.map(({ item, qty }) => {
        /** Equipment requirements and item properties accompany the item name. */
        const detail = itemText(item);
        /** Match the same item in shops and recipes. */
        const icon = itemIcon(item);
        if (categories.gear.types.includes(item.type)) {
          /** Required attributes that the hero lacks. */
          const availability = Hero.meetsRequirements(item);
          return {
            label: item.name,
            icon,
            cells: [String(qty), availability.ok ? "装备" : "未达要求"],
            detail: availability.ok
              ? detail
              : `尚缺：${availability.missing.join("、")} · ${detail}`,
            disabled: !availability.ok,
            run() {
              /** Previous equipment returns to the bag through the shared rule. */
              const result = Hero.equip(item.id);
              if (!result.ok) return nav.tell(result.reason);
              Game.requestAutosave();
              nav.tell(`已装备${item.name}。`);
            },
          };
        }
        if (item.type === "consumable" && !item.combatOnly && item.effect.heal) {
          return {
            label: item.name,
            icon,
            cells: [String(qty), "使用"],
            detail,
            run() {
              /** Healing and consumption are handled together by the rules. */
              const result = Hero.useItem(item.id);
              if (!result.ok) return nav.tell(result.reason);
              Game.requestAutosave();
              nav.tell(`恢复了 ${result.healed} 点生命值。`);
            },
          };
        }
        return { label: item.name, icon, cells: [String(qty), "—"], detail };
      });
      /** @type {Panel} Bag contents and filter picker. */
      const bag = {
        id: "inventory",
        title: `背包 · ${category.label}`,
        emblem: "inventory",
        table: bagRows.length ? bagTable : undefined,
        lines: [
          `金币 ${hero.gold} · 生命 ${hero.hp}/${Hero.maxHp()}`,
          ...(bagRows.length ? [] : ["这个类别下没有物品。"]),
        ],
        rows: [
          { label: "筛选物品", icon: "filter", run: filters, detail: category.label },
          ...bagRows,
        ],
      };
      /** @type {Panel} Worn items and unequip actions. */
      const equipment = {
        id: "equipment",
        title: "装备",
        table: equipmentTable,
        rows: Object.entries(DATA.EQUIPMENT_SLOTS).map(([slot, info]) => {
          /** Item worn in this equipment slot, if any. */
          const id = hero.equipment[slot];
          if (!id)
            return { label: `${info.name} · 未装备`, icon: heroFactIcons[slot], cells: ["—"] };
          /** Catalog entry displayed and returned to the bag. */
          const item = DATA.items[id];
          return {
            label: `${info.name} · ${item.name}`,
            icon: itemIcon(item),
            cells: ["卸下"],
            detail: itemText(item),
            run() {
              if (Hero.unequip(slot)) {
                Game.requestAutosave();
                nav.tell(`已卸下${item.name}。`);
              }
            },
          };
        }),
      };
      return { key: `inventory-${filter}`, panels: [bag, equipment], back: nav.close };
    });
  }

  /** Select and remember a backpack filter for the current terminal session. */
  function filters() {
    nav.open(() =>
      screen(
        "inventory-filters",
        "背包筛选",
        Object.entries(categories).map(([id, category]) => ({
          label: `${filter === id ? "✓ " : ""}${category.label}`,
          icon: category.icon,
          run() {
            filter = /** @type {keyof typeof categories} */ (id);
            nav.close();
          },
        })),
        undefined,
        nav.close,
      ),
    );
  }

  /** Open permanent attributes, traits, reputation and campaign achievements. */
  function character() {
    nav.open(() => {
      /** Effective attributes and authored traits of the active hero. */
      const hero = Game.state.hero;
      const attrs = Hero.attrs();
      const trait = DATA.races[hero.race].trait;
      const { name: background, perk } = DATA.backgrounds[hero.background];
      const ability = DATA.classes[hero.cls].ability;
      /** @type {Panel} Interactive attribute allocation. */
      const sheet = {
        id: "character",
        title: "角色",
        emblem: hero.cls,
        lines: [
          ...heroLines(),
          hero.points
            ? `${background} · 待分配 ${hero.points} 点（Enter 加 1 点）`
            : `${background} · 无可分配点数`,
        ],
        table: attributeTable,
        rows: attributeRows(
          hero.attrs,
          attrs,
          hero.points > 0
            ? (id) => {
                if (Hero.spendPoint(id)) {
                  Game.requestAutosave();
                  nav.tell(`${DATA.STATS[id].name}提高了 1 点。`);
                }
              }
            : undefined,
        ),
      };
      /** @type {Panel} Noninteractive sheet details that stay available after allocation. */
      const traits = {
        id: "traits",
        title: "特质与声望",
        rows: [
          row(trait.name, undefined, trait.text),
          row(perk.name, undefined, perk.text),
          row(`${ability.name} · ${ability.cost} 点能量`, undefined, ability.text),
          ...Object.entries(DATA.FACTIONS).map(([id, faction]) => {
            /** Current signed standing with this faction. */
            const standing = Rep.value(id);
            return row(
              `${faction.name}：${Rep.title(standing)}（${standing}）`,
              undefined,
              faction.description,
            );
          }),
        ],
      };
      return {
        key: "character",
        panels: [sheet, traits, achievementsPanel(false)],
        back: nav.close,
      };
    });
  }

  /** @param {boolean} lifetime @returns {Panel} Achievements with their associated progress counters. */
  function achievementsPanel(lifetime) {
    /** Progress on the current campaign, or on all campaigns combined. */
    const run = Game.state;
    const flags = lifetime ? Game.meta.achievements : run.achievements;
    const kills = lifetime ? Game.meta.kills : run.stats.totalKills;
    const completed = lifetime ? Game.meta.quests : Quests.completedCount();
    const seconds = lifetime ? Game.meta.playSeconds : run.playSeconds;
    const total = Object.keys(DATA.achievements).length;
    const earned = Object.keys(DATA.achievements).filter((id) => flags[id]).length;
    return {
      id: "achievements",
      title: `${lifetime ? "累计" : "本次旅程"}成就 · ${earned}/${total}`,
      lines: [
        `击败敌人 ${kills} · 完成任务 ${completed}`,
        `游玩时间 ${Math.floor(seconds / 60)} 分钟${lifetime ? "" : ` · 制作物品 ${run.stats.crafted} · 倒下 ${run.world.deaths} 次`}`,
      ],
      rows: achievementRows(flags),
    };
  }

  /** Open lifetime achievements from the title screen. */
  function achievements() {
    nav.open(() => ({ key: "achievements", panels: [achievementsPanel(true)], back: nav.close }));
  }

  /** @param {string} id Open an individual journal entry without losing the selected tab. */
  function journalEntry(id) {
    nav.open(() => {
      /** Authored details and persisted state for this journal entry. */
      const quest = DATA.quests[id];
      const entry = Quests.entry(id);
      /** Completed quests display their outcome, not their consumed-objective counts. */
      const lines = [quest.summary];
      if (entry.state === "completed") {
        /** Authored outcome associated with the saved choice. */
        const choice = quest.choices?.find((candidate) => candidate.id === entry.choice);
        lines.push(choice ? `已完成：${choice.label}` : "已完成");
        if (choice?.text) lines.push(choice.text);
      } else {
        lines.push(
          "任务目标",
          ...objectiveLines(id),
          `${entry.state === "ready" ? "可交付" : "交付对象"}：${turnInText(id)}`,
        );
      }
      return screen(`journal-${id}`, quest.title, [row("返回", nav.close)], lines, nav.close);
    });
  }

  /** Open the active/completed quest journal. */
  function journal() {
    nav.open(() => {
      /** Entries in the current quest journal tab. */
      const ids = questsIn(journalTab);
      /** @type {Row[]} Quest inspection commands. */
      const entries = ids.map((id) => {
        /** Quest description and current state. */
        const quest = DATA.quests[id];
        const status = Quests.status(id);
        return {
          label: `${quest.type === "main" ? "主线" : "支线"}：${quest.title}`,
          icon: status === "ready" ? "questReady" : quest.type === "main" ? "flag" : "scroll",
          run: () => journalEntry(id),
          detail: `${status === "ready" ? "可交付 · " : ""}${quest.summary}`,
        };
      });
      return screen(
        `journal-${journalTab}`,
        `任务日志 · ${journalTab === "active" ? "进行中" : "已完成"}`,
        [
          {
            label: journalTab === "active" ? "查看已完成的任务" : "查看进行中的任务",
            icon: "swap",
            run() {
              journalTab = journalTab === "active" ? "completed" : "active";
              nav.tell("");
            },
          },
          ...entries,
        ],
        ids.length
          ? undefined
          : [journalTab === "active" ? "暂无进行中的任务。" : "尚未完成任何任务。"],
        nav.close,
      );
    });
  }

  /** @returns {Panel} Hero summary for the campaign sidebar. */
  function hero() {
    /** Active hero and current equipment bonuses. */
    const current = Game.state.hero;
    /** Experience threshold, absent at maximum level. */
    const next = Hero.xpToNext();
    /** Resource cap and the experience threshold at the start of this level. */
    const maxHp = Hero.maxHp();
    /** Cumulative XP earned before this level. */
    const xpBase = DATA.LEVEL_XP[current.level - 1];
    /** @type {Fact[]} Right-aligned values and resource meters. */
    const facts = [
      ["生命", `${current.hp}/${maxHp}`, { ratio: current.hp / maxHp, kind: "health" }],
      [
        "经验",
        next ? `${current.xp - xpBase}/${next - xpBase}` : "满级",
        {
          ratio: next ? (current.xp - xpBase) / (next - xpBase) : 1,
          kind: "xp",
        },
      ],
      ["金币", String(current.gold), undefined, "gold"],
      ...Object.entries(Hero.attrs()).map(
        ([id, value]) =>
          /** @type {Fact} */ ([DATA.STATS[id].name, String(value), undefined, heroFactIcons[id]]),
      ),
      ["护甲", String(Hero.armor()), undefined, "armor"],
      ["能量上限", String(Hero.maxEnergy()), undefined, "energy"],
      ["伤害", Hero.weapon().damage.join("–"), undefined, "damage"],
      ["暴击", `${Math.round(Hero.critChance() * 100)}%`, undefined, "crit"],
      ...Object.entries(DATA.EQUIPMENT_SLOTS).map(
        ([slot, info]) =>
          /** @type {Fact} */ ([
            info.name,
            DATA.items[current.equipment[slot]]?.name ?? "未装备",
            undefined,
            heroFactIcons[slot],
          ]),
      ),
    ];
    return {
      id: "hero",
      title: "角色",
      emblem: current.cls,
      lines: [
        current.name,
        `${current.level} 级${DATA.races[current.race].name}${DATA.classes[current.cls].name}`,
      ],
      facts,
      actionHeading: "操作",
      rows: [
        {
          label: current.points ? `分配属性点（${current.points} 点）` : "查看角色",
          run: character,
          icon: "character",
        },
        { label: "打开背包", run: inventory, icon: "backpack" },
      ],
    };
  }

  /** @returns {Panel} Main-story-first quest tracker. */
  function tracker() {
    /** @type {Row[]} Current quest entries with compact objective and hand-in summaries. */
    const rows = questsIn("active").map((id) => {
      /** Authored quest and its current turn-in status. */
      const quest = DATA.quests[id];
      const status = Quests.status(id);
      return {
        label: `${quest.type === "main" ? "主线" : "支线"}：${quest.title}`,
        icon: status === "ready" ? "questReady" : quest.type === "main" ? "flag" : "scroll",
        run: () => journalEntry(id),
        detail:
          status === "ready"
            ? [...objectiveLines(id), `可交付：${turnInText(id)}`].join("\n")
            : objectiveLines(id).join("\n"),
      };
    });
    return {
      id: "quests",
      title: "任务追踪",
      lines: rows.length ? undefined : ["暂无进行中的任务。"],
      rows: [{ label: "打开任务日志", run: journal, icon: "quests" }, ...rows],
    };
  }

  /** @returns {Panel} Full bounded campaign chronicle, newest first. */
  function chronicle() {
    /** Read the saved log without reversing the shared array. */
    const entries = Game.state.log;
    /** @type {Row[]} Chronological log entries displayed in reverse order. */
    const rows = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      /** The event and its timestamp in campaign minutes. */
      const entry = entries[i];
      rows.push(row(entry.msg, undefined, clockText(entry.t), undefined, entry));
    }
    return {
      id: "log",
      title: "冒险纪事",
      rows,
      lines: rows.length ? undefined : ["你的冒险经历会记在这里。"],
    };
  }

  /** Inspect recipes, compare materials and craft at the current station. */
  function craft() {
    nav.open(() => {
      /** Stations available at the current location. */
      const stations = Crafting.stationsHere();
      /** @type {Panel['lines']} Workshop header for the current location. */
      const lines = stations.length
        ? stations.map((id) => ({
            icon: stationIcons[id],
            text: `这里可用的设施：${DATA.STATIONS[id].name}`,
          }))
        : ["这里没有制作设施。请前往大铁匠铺，或找一张炼金台。"];
      return screen(
        "craft",
        `制作 · ${World.location().name}`,
        Object.values(DATA.recipes).map((recipe) => {
          /** Recipe output, current availability and material requirements. */
          const item = DATA.items[recipe.result];
          const available = Crafting.status(recipe.id);
          /** A missing station is already named by the rule's explanation. */
          const station = DATA.STATIONS[recipe.station].name;
          /** @type {MarkedText[]} Keep each material together with its count when wrapping. */
          const requirements = [
            {
              icon: stationIcons[recipe.station],
              text: available.ok
                ? station
                : stations.includes(recipe.station)
                  ? `${station} · ${available.reason}`
                  : available.reason,
            },
            ...Object.entries(recipe.materials).map(([id, qty]) => ({
              icon: itemIcon(DATA.items[id]),
              text: `${DATA.items[id].name} ${Bag.count(id)}/${qty}`,
            })),
          ];
          return {
            label: `制作：${item.name}`,
            icon: itemIcon(item),
            requirements,
            detail: itemText(item),
            disabled: !available.ok,
            run() {
              /** Result after consuming materials and progressing crafting objectives. */
              const result = Crafting.craft(recipe.id);
              nav.tell(result.ok ? `已制作${result.item.name}。` : result.reason);
            },
          };
        }),
        lines,
        nav.close,
      );
    });
  }

  /** @param {string} id Merchant stock and buy/sell actions. */
  function shop(id) {
    /** @type {'buy' | 'sell'} Open each merchant on the purchase tab. */
    let tab = "buy";
    nav.open(() => {
      /** Merchant and reputation-adjusted discount for this visit. */
      const merchant = DATA.shops[id];
      const discount = Math.round(Economy.discount(id) * 100);
      const gold = Game.state.hero.gold;
      /** @type {Row[]} Stock, or eligible carried items for sale. */
      const entries =
        tab === "buy"
          ? merchant.stock.map((itemId) => {
              /** Price and item being offered by the merchant. */
              const item = DATA.items[itemId];
              const price = Economy.buyPrice(itemId, id);
              return {
                label: `购买：${item.name} · ${price} 金币`,
                icon: itemIcon(item),
                detail: `已拥有 ${Bag.count(itemId)} · ${itemText(item)}`,
                disabled: gold < price,
                run() {
                  /** Purchase result and actual price. */
                  const result = Economy.buy(id, itemId);
                  nav.tell(
                    result.ok ? `已购买${item.name}（-${result.price} 金币）` : result.reason,
                  );
                },
              };
            })
          : Bag.list()
              .filter(({ item }) => Economy.sellable(item.id))
              .map(({ item, qty }) => {
                /** Exact price received when selling one unit. */
                const price = Economy.sellPrice(item.id, id);
                return {
                  label: `出售：${item.name} ×${qty} · ${price} 金币`,
                  icon: itemIcon(item),
                  detail: itemText(item),
                  run() {
                    /** Sale result and actual proceeds. */
                    const result = Economy.sell(id, item.id);
                    nav.tell(
                      result.ok ? `已出售${item.name}（+${result.price} 金币）` : result.reason,
                    );
                  },
                };
              });
      /** @type {Panel['lines']} Merchant greeting and current balance. */
      const lines = [
        `${DATA.npcs[merchant.npc].name}：${merchant.quote}`,
        { icon: "gold", text: `金币 ${gold}${discount ? ` · 购买商品可省 ${discount}%` : ""}` },
      ];
      if (!entries.length)
        lines.push(
          tab === "sell"
            ? "没有可出售的物品。任务物品和已穿戴的装备不能出售。"
            : "没有可购买的物品。",
        );
      return screen(
        `shop-${id}-${tab}`,
        `${merchant.title} · ${tab === "buy" ? "购买" : "出售"}`,
        [
          {
            label: tab === "buy" ? "切换到出售" : "切换到购买",
            icon: "swap",
            run() {
              tab = tab === "buy" ? "sell" : "buy";
              nav.tell("");
            },
          },
          ...entries,
        ],
        lines,
        nav.close,
      );
    });
  }

  return { hero, tracker, chronicle, inventory, character, journal, craft, shop, achievements };
}
