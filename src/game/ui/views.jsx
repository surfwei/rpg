/* React views for character creation, exploration and the game's utility screens. */
import React, { useState, useSyncExternalStore } from "react";
import { Button, Checkbox, Select, SelectItem, TextInput } from "@carbon/react";
import {
  Backpack,
  BookOpen,
  Hammer,
  Map as MapIcon,
  Menu,
  Save,
  User,
  Volume,
  VolumeOff,
} from "@withicons/react";
import { useSetState } from "ahooks";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn.js";
import { DATA } from "../rules/gamedata.js";
import { audio } from "../audio.js";
import {
  Bag,
  Crafting,
  Economy,
  Game,
  Hero,
  Quests,
  Rep,
  Store,
  Util,
  World,
} from "../rules/system.js";

/** URLs that have finished loading at least once. */
export const ImageCache = new Set();

/** App controls use WithIcons while adventure art and item glyphs keep their game identity. */
const controlIcons = {
  map: MapIcon,
  bag: Backpack,
  craft: Hammer,
  journal: BookOpen,
  hero: User,
  save: Save,
  menu: Menu,
  sound: Volume,
  muted: VolumeOff,
};

/** Keep a successfully loaded location image visible on return visits. */
function SceneImage({ src, ...props }) {
  const [loaded, setLoaded] = useState(() => ImageCache.has(src));
  return (
    <img
      {...props}
      src={src}
      className={`scene-img absolute inset-0 size-full object-cover ${loaded ? "loaded opacity-100" : "opacity-0"}`}
      onLoad={() => {
        ImageCache.add(src);
        setLoaded(true);
      }}
      onError={() => setLoaded(true)}
    />
  );
}

/** Render the requested HUD icon without exposing its decoration to assistive technology. */
function HudIcon({ name }) {
  const Icon = controlIcons[name];
  return (
    <span className="ui-icon flex flex-none" aria-hidden="true">
      <Icon size={18} />
    </span>
  );
}

/* ---------------------------------------------------------------------------
   Small builders
   --------------------------------------------------------------------------- */

/** Reusable game-view fragments and presentation-only formatting. */
export const View = {
  /** Display an amount with a decorative coin and accessible unit. */
  gold(n) {
    return (
      <span className="gold">
        {n}
        <span className="coin" aria-hidden="true">
          ●
        </span>
        <span className="sr-only"> 枚金币</span>
      </span>
    );
  },

  /** Render an item's image or emblem with its rarity styling. */
  itemIcon(item, cls = "") {
    if (item.image)
      return (
        <span className={`item-icon has-img ${cls} rarity-${item.rarity}`}>
          <img src={item.image} alt="" loading="lazy" width="48" height="48" />
        </span>
      );
    return (
      <span className={`item-icon ${cls} rarity-${item.rarity}`} aria-hidden="true">
        {item.icon}
      </span>
    );
  },

  /** Format weapon damage, armour, bonuses and requirements. */
  statLine(item) {
    /** Stat segments joined only after the applicable values are known. */
    const parts = [];
    if (item.type === "weapon")
      parts.push(
        `伤害 ${item.damage[0]}–${item.damage[1]}`,
        `受${DATA.STATS[item.scale].short}加成`,
      );
    if (item.armor) parts.push(`护甲 ${item.armor}`);
    if (item.bonus)
      parts.push(
        Object.keys(item.bonus)
          .map((k) => `+${item.bonus[k]} ${DATA.STATS[k].short}`)
          .join("、"),
      );
    if (item.req)
      parts.push(
        "需求：" +
          Object.keys(item.req)
            .map((k) => `${DATA.STATS[k].short} ${item.req[k]}`)
            .join("、"),
      );
    return parts.join(" · ");
  },

  /** Build a labeled resource bar with a percentage fill. */
  bar(label, value, max, cls) {
    /** Fill width constrained to the available space. */
    const pct = max > 0 ? Math.round(Util.clamp(value / max, 0, 1) * 100) : 0;
    return (
      <div
        className={`bar ${cls}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin="0"
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <div className="bar-fill" style={{ width: `${pct}%` }}></div>
        <span className="bar-text">
          {label} {value}/{max}
        </span>
      </div>
    );
  },

  /** Format the in-game time and day independently of the device clock. */
  clockText() {
    /** World-clock day, hour, minute and named period. */
    const c = World.clock();
    return `第 ${c.day} 天 · ${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")} · ${c.period}`;
  },

  /** Render explanatory content for an empty panel. */
  emptyState(icon, title, text) {
    return (
      <div className="empty-state text-center py-22px px-12px">
        <div className="empty-icon opacity-70 mb-6px" aria-hidden="true">
          {icon}
        </div>
        <h3 className="text-size-base mb-4px">{title}</h3>
        <p>{text}</p>
      </div>
    );
  },

  /** Show the progress and completion state of a quest objective. */
  objectiveLine(questId, index) {
    /** Objective definition for the relevant quest and step. */
    const obj = DATA.quests[questId].objectives[index];
    /** Amount needed to complete this objective. */
    const need = Quests.objectiveNeeded(obj);
    /** Progress currently recorded for the hero. */
    const have = Quests.objectiveProgress(questId, index);
    /** Whether the objective's progress meets its target. */
    const done = have >= need;
    /** Counter shown only for multi-unit objectives. */
    const progress =
      need > 1 ? (
        <>
          {" "}
          <span className="obj-count">
            {have}/{need}
          </span>
        </>
      ) : (
        ""
      );
    return (
      <li key={index} className={done ? "done" : ""}>
        <span className="check" aria-hidden="true">
          {done ? "✔" : "○"}
        </span>
        <span>
          {obj.text}
          {progress}
          <span className="sr-only">{done ? "（已完成）" : ""}</span>
        </span>
      </li>
    );
  },

  /** Format a compact summary of XP, gold and item rewards. */
  rewardLine(reward) {
    /** Reward segments for the values actually present. */
    const parts = [];
    if (reward.xp) parts.push(`${reward.xp} 经验值`);
    if (reward.gold) parts.push(`${reward.gold} 金币`);
    (reward.items || []).forEach(([id, qty]) =>
      parts.push(`${DATA.items[id].name}${qty > 1 ? " ×" + qty : ""}`),
    );
    return parts.join(" · ");
  },
};

/* ---------------------------------------------------------------------------
   Game screen builders
   --------------------------------------------------------------------------- */

/**
 * Render the settings form using Carbon controls with local, immediately reflected edits.
 * @param {{onSetting: (key: string, value: number | string | boolean) => void}} props Settings persistence callback.
 * @returns {import('react').ReactElement} The settings form.
 */
function SettingsForm({ onSetting }) {
  /** A snapshot for the lifetime of this settings dialog. */
  const [settings, setSettings] = useSetState(() => ({ ...Game.settings }));
  /** The display preference applies immediately across both game pages. */
  const appearance = useSyncExternalStore(window.mqAppearance.subscribe, window.mqAppearance.get);
  /** Update the field before handing the new value to the controller for persistence. */
  const change = (key, value) => {
    setSettings({ [key]: value });
    onSetting(key, value);
  };
  const volume = (id, key, label, outputId) => (
    <div className="field grid gap-6px">
      <label htmlFor={id}>
        {label}
        <output id={outputId} htmlFor={id}>
          {Math.round(settings[key] * 100)}%
        </output>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={settings[key]}
        onChange={(event) => change(key, Number(event.currentTarget.value))}
      />
    </div>
  );
  const check = (id, key, labelText) => (
    <div className="field check flex items-center gap-10px">
      <Checkbox
        id={id}
        labelText={labelText}
        checked={settings[key]}
        onChange={(event) => change(key, event.currentTarget.checked)}
      />
    </div>
  );
  return (
    <form
      className="grid gap-16px"
      data-form="settings"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="field grid gap-6px">
        <Select
          id="set-color-scheme"
          labelText="外观"
          value={appearance}
          onChange={(event) => window.mqAppearance.set(event.currentTarget.value)}
        >
          <SelectItem value="system" text="跟随系统" />
          <SelectItem value="light" text="浅色" />
          <SelectItem value="dark" text="深色" />
        </Select>
      </div>
      {volume("set-music", "musicVolume", "音乐音量", "out-music")}
      {volume("set-sfx", "sfxVolume", "音效音量", "out-sfx")}
      <div className="field grid gap-6px">
        <Select
          id="set-diff"
          labelText="难度"
          value={settings.difficulty}
          aria-describedby="diff-hint"
          onChange={(event) => change("difficulty", event.currentTarget.value)}
        >
          {Object.entries(DATA.DIFFICULTY).map(([value, { name }]) => (
            <SelectItem key={value} value={value} text={name} />
          ))}
        </Select>
        <small className="muted" id="diff-hint">
          {DATA.DIFFICULTY[settings.difficulty].hint} 难度变更将在下一场战斗生效。
        </small>
      </div>
      {check("set-auto", "autoSave", "在重要事件后自动保存")}
      {check("set-motion", "reduceMotion", "减少动画效果")}
      <hr />
      <Button type="button" kind="danger" className="btn btn-danger" data-action="erase-data">
        清除战役存档和游戏设置
      </Button>
    </form>
  );
}

/** Build each game region from the current rules and controller state. */
export const Screens = {
  /** Build the play HUD, utility controls and sound toggle. */
  topbar() {
    /** Hero supplying gold and unspent points to the HUD. */
    const hero = Game.state.hero;
    /** Extra indication when an attribute point can be spent. */
    const unspent =
      hero.points > 0 ? (
        <span
          className="badge absolute -top-7px -right-7px min-w-20px h-20px py-0 px-5px rounded-10px font-bold grid place-items-center"
          aria-hidden="true"
        >
          {hero.points}
        </span>
      ) : (
        ""
      );
    /** Build a HUD control with its shortcut and accessible name. */
    const btn = (action, icon, label, key) => (
      <button
        className="top-btn relative inline-flex items-center justify-center gap-6px py-6px px-12px cursor-pointer text-ink-soft"
        data-action={action}
        aria-label={`${label}${key ? "（" + key + "）" : ""}`}
        title={`${label}${key ? "（" + key + "）" : ""}`}
      >
        <HudIcon name={icon} />
        <span className="top-btn-label">{label}</span>
      </button>
    );
    return (
      <>
        <div
          className="brand font-title text-gold-bright font-bold whitespace-nowrap"
          aria-hidden="true"
        >
          <span className="text-gold mr-4px">⚜</span> 中世纪冒险
        </div>
        <div className="hud-chips flex gap-8px flex-wrap">
          <div className="hud-chip py-4px px-12px rounded-999px whitespace-nowrap" title="金币">
            <span aria-hidden="true">🪙</span> <b>{hero.gold}</b>
            <span className="sr-only"> 枚金币</span>
          </div>
          <div
            className="hud-chip hud-time py-4px px-12px rounded-999px whitespace-nowrap"
            title="当前时间"
          >
            <span aria-hidden="true">🕒</span> {View.clockText()}
          </div>
        </div>
        <div className="top-actions flex gap-6px ml-auto flex-wrap justify-end">
          {btn("open-map", "map", "地图", "M")}
          {btn("open-inventory", "bag", "背包", "I")}
          {btn("open-craft", "craft", "制作", "K")}
          {btn("open-journal", "journal", "任务日志", "J")}
          <button
            className="top-btn relative inline-flex items-center justify-center gap-6px py-6px px-12px cursor-pointer text-ink-soft"
            data-action="open-character"
            aria-label={`角色（C）${hero.points ? `，有 ${hero.points} 点属性点可分配` : ""}`}
            title="角色（C）"
          >
            <HudIcon name="hero" />
            <span className="top-btn-label">角色</span>
            {unspent}
          </button>
          {btn("open-save", "save", "保存", "S")}
          <button
            className="top-btn relative inline-flex items-center justify-center gap-6px py-6px px-12px cursor-pointer text-ink-soft"
            data-action="toggle-mute"
            aria-label="静音"
            aria-pressed={audio.muted}
            title="切换静音"
          >
            <HudIcon name={audio.muted ? "muted" : "sound"} />
          </button>
          {btn("open-menu", "menu", "菜单", "")}
        </div>
      </>
    );
  },

  /** Render the hero's quick-reference stats and equipment. */
  heroPanel() {
    /** Current hero, including base attributes and equipped item IDs. */
    const hero = Game.state.hero;
    /** Effective attributes with gear bonuses included. */
    const attrs = Hero.attrs();
    /** Ancestry and class definitions for the hero identity card. */
    const race = DATA.races[hero.race],
      cls = DATA.classes[hero.cls];
    /** XP threshold for the next level, if one exists. */
    const next = Hero.xpToNext();
    /** XP at the current level to display progress within this level. */
    const xpFloor = Hero.xpForLevel(hero.level);
    /** Active weapon used for the damage preview. */
    const weapon = Hero.weapon();
    /** One slot preview for each equipment position. */
    const slots = Object.keys(DATA.EQUIPMENT_SLOTS).map((slot) => {
      /** Item ID occupying this equipment position, if any. */
      const id = hero.equipment[slot];
      /** Item definition and display metadata for the occupied slot. */
      const item = id && DATA.items[id];
      return (
        <div
          key={slot}
          className="mini-slot flex-1 aspect-square grid place-items-center overflow-hidden"
          title={item ? item.name : DATA.EQUIPMENT_SLOTS[slot].name + "（未装备）"}
        >
          {item ? (
            View.itemIcon(item, "sm")
          ) : (
            <span className="slot-empty opacity-30" aria-hidden="true">
              {DATA.EQUIPMENT_SLOTS[slot].icon}
            </span>
          )}
          <span className="sr-only">
            {DATA.EQUIPMENT_SLOTS[slot].name}：{item ? item.name : "未装备"}
          </span>
        </div>
      );
    });
    /** Attribute abbreviations and gear-adjusted values for the summary. */
    const attrRows = Object.keys(DATA.STATS).map((k) => {
      /** Base and effective points for this attribute. */
      const base = hero.attrs[k],
        total = attrs[k];
      return (
        <li key={k} className="text-center py-6px px-2px">
          <span className="block" title={DATA.STATS[k].name}>
            {DATA.STATS[k].short}
          </span>
          <b className={total > base ? "buffed" : ""}>{total}</b>
        </li>
      );
    });
    return (
      <>
        <div className="flex items-center gap-12px mb-12px">
          <div
            className="medallion flex-none size-54px rounded-50% grid place-items-center"
            aria-hidden="true"
          >
            {cls.icon}
          </div>
          <div className="min-w-0">
            <h2 className="font-title hero-name text-gold-bright truncate">{hero.name}</h2>
            <p className="hero-sub text-ink-soft">
              {hero.level} 级{race.name}
              {cls.name}
            </p>
          </div>
        </div>
        {View.bar("生命值", hero.hp, Hero.maxHp(), "bar-hp")}
        {next ? (
          View.bar("经验值", hero.xp - xpFloor, next - xpFloor, "bar-xp")
        ) : (
          <div className="max-level text-center text-gold my-6px mx-0">已达到最高等级</div>
        )}
        <ul className="attr-list grid gap-4px my-12px mx-0" aria-label="属性">
          {attrRows}
        </ul>
        <dl className="derived grid gap-6px my-8px mx-0">
          <div className="text-center py-6px px-4px">
            <dt className="text-muted uppercase">护甲</dt>
            <dd className="text-gold-bright">{Hero.armor()}</dd>
          </div>
          <div className="text-center py-6px px-4px">
            <dt className="text-muted uppercase">武器伤害</dt>
            <dd className="text-gold-bright">
              {weapon.damage[0]}–{weapon.damage[1]}
            </dd>
          </div>
          <div className="text-center py-6px px-4px">
            <dt className="text-muted uppercase">暴击率</dt>
            <dd className="text-gold-bright">{Math.round(Hero.critChance() * 100)}%</dd>
          </div>
        </dl>
        <div className="flex gap-8px my-12px mx-0" aria-label="装备">
          {slots}
        </div>
        {hero.points > 0 ? (
          <Button
            type="button"
            kind="primary"
            size="md"
            className="btn btn-gold btn-block"
            data-action="open-character"
          >
            ★ 分配属性点（{hero.points} 点）
          </Button>
        ) : (
          ""
        )}
      </>
    );
  },

  /** Show open quests, prioritizing the main story. */
  questTracker() {
    /** Quests that remain active or ready to hand in. */
    const open = Object.keys(Game.state.quests).filter((id) => Quests.isOpen(id));
    open.sort(
      (a, b) => (DATA.quests[a].type === "main" ? 0 : 1) - (DATA.quests[b].type === "main" ? 0 : 1),
    );
    if (!open.length)
      return View.emptyState(
        "📜",
        "暂无进行中的任务",
        "和埃瑟尔加德的居民交谈，看看谁需要你的帮助。",
      );
    return open.map((id) => {
      /** Definition for the tracked quest. */
      const q = DATA.quests[id];
      /** Whether to show a turn-in prompt instead of objective progress. */
      const ready = Quests.status(id) === "ready";
      return (
        <article className={`tracker-quest py-10px px-12px mb-8px ${q.type}`} key={id}>
          <h4 className="mb-6px">
            <span className={`tag tag-${q.type}`}>{q.type === "main" ? "主线" : "支线"}</span>{" "}
            {q.title}
          </h4>
          {ready ? (
            <p className="ready-note text-green font-semibold">
              可以向{DATA.npcs[q.turnIn].name}交付任务。
            </p>
          ) : (
            <ul className="objectives">{q.objectives.map((o, i) => View.objectiveLine(id, i))}</ul>
          )}
        </article>
      );
    });
  },

  /** Show the newest chronicle entries in reverse time order. */
  chronicle() {
    /** Recent log entries selected without mutating game history. */
    const entries = Game.state.log.slice(-14).reverse();
    if (!entries.length)
      return View.emptyState("🕯️", "冒险纪事尚未落笔", "你的冒险经历会记在这里。");
    return (
      <ol className="log-list">
        {entries.map((e, index) => {
          /** One-based day for the game's elapsed-minute timestamp. */
          const day = Math.floor(e.t / 1440) + 1;
          /** Zero-padded hour within the game day. */
          const hh = String(Math.floor((e.t % 1440) / 60)).padStart(2, "0");
          /** Zero-padded minute within the hour. */
          const mm = String(e.t % 60).padStart(2, "0");
          return (
            <li key={index} className={`py-5px px-0 log-${e.type}`}>
              <time className="mr-4px">
                第 {day} 天 {hh}:{mm}
              </time>{" "}
              {e.msg}
            </li>
          );
        })}
      </ol>
    );
  },

  /** Determine the most relevant quest marker for an NPC. */
  npcMarker(npcId) {
    if (Quests.readyAt(npcId).length) return { mark: "?", label: "可交付任务", cls: "ready" };
    if (Quests.offeredBy(npcId).length) return { mark: "!", label: "有任务可接", cls: "offer" };
    /** Whether an active quest still requires speaking to this NPC. */
    const awaited = Object.keys(Game.state.quests).some(
      (id) =>
        Quests.isActive(id) &&
        DATA.quests[id].objectives.some(
          (o, i) => o.type === "talk" && o.npc === npcId && !Quests.objectiveDone(id, i),
        ),
    );
    if (awaited) return { mark: "!", label: "正在等你", cls: "offer" };
    return null;
  },

  /** Describe an action's visible costs or purpose. */
  actionMeta(action) {
    if (action.type === "rest") return `${World.restCost()} 金币 · ${action.hours} 小时`;
    if (action.type === "camp") return `${action.hours} 小时 · 恢复 40% 生命值`;
    if (action.type === "craft") return "工坊";
    if (action.type === "shop") return "买卖物品";
    if (action.hours) return `${action.hours} 小时`;
    return "";
  },

  /** Build the current location's art, people, actions and travel shortcut. */
  scene() {
    /** World state points to the active location. */
    const world = Game.state.world;
    /** Display and action configuration for this location. */
    const loc = DATA.locations[world.location];
    /** Whether night changes presentation and encounter danger. */
    const night = World.isNight();
    /** Talk controls for NPCs available at this location. */
    const npcCards = (loc.npcs || []).map((id) => {
      /** The NPC represented by this card. */
      const npc = DATA.npcs[id];
      /** Quest marker and accessible hint for the NPC. */
      const marker = Screens.npcMarker(id);
      /** Portrait asset or decorative NPC emblem. */
      const portrait = npc.portrait ? (
        <img className="size-full object-cover" src={npc.portrait} alt="" width="64" height="64" />
      ) : (
        <span className="npc-emoji" aria-hidden="true">
          {npc.icon}
        </span>
      );
      return (
        <button
          key={id}
          className="npc-card relative flex items-center gap-12px py-8px pr-14px pl-8px cursor-pointer text-left min-w-240px"
          data-action="talk"
          data-npc={id}
          aria-label={`与${npc.name}交谈${marker ? "（" + marker.label + "）" : ""}`}
        >
          <span className="npc-portrait size-56px rounded-50% overflow-hidden grid place-items-center flex-none">
            {portrait}
          </span>
          <span className="npc-text flex flex-col">
            <b>{npc.name}</b>
            <small>{npc.title}</small>
          </span>
          {marker ? (
            <span className={`npc-marker ${marker.cls}`} aria-hidden="true">
              {marker.mark}
            </span>
          ) : (
            ""
          )}
        </button>
      );
    });

    /** Local actions other than NPC conversation. */
    const actions = loc.actions
      .filter((a) => a.type !== "talk")
      .map((a) => {
        /** Availability, explanatory hint and glyph for this action. */
        let disabled = false,
          hint = Screens.actionMeta(a),
          icon = a.icon;
        /** Default glyphs for action types without a custom icon. */
        const defaults = {
          shop: "🛒",
          rest: "🛏️",
          camp: "⛺",
          forage: "🌿",
          fight: "⚔️",
          explore: "🧭",
          boss: "💀",
        };
        if (a.type === "craft") icon = DATA.STATIONS[a.id === "forge" ? "forge" : "alchemy"].icon;
        icon = icon || defaults[a.type] || "⚡";
        if (a.type === "boss") {
          /** Quest gate controlling visibility or availability of this fight. */
          const req = World.questRequirementMet(a);
          if (req.hidden) return null;
          if (!req.ok) {
            disabled = true;
            hint = req.reason;
          }
        }
        if (a.type === "rest" && Game.state.hero.gold < World.restCost()) {
          hint = `${World.restCost()} 金币（金币不足）`;
          disabled = true;
        }
        return (
          <button
            key={a.id}
            className={`action-btn flex items-center gap-12px py-12px px-14px cursor-pointer text-left disabled:cursor-not-allowed ${a.type === "boss" ? "danger" : ""}`}
            data-action="location-action"
            data-id={a.id}
            disabled={disabled}
          >
            <span className="action-icon w-36px text-center flex-none" aria-hidden="true">
              {icon}
            </span>
            <span className="action-text flex flex-col min-w-0">
              <b>{a.label}</b>
              <small>{hint}</small>
            </span>
          </button>
        );
      });

    /** Wilderness warning that includes time-of-day danger. */
    const wildNote =
      loc.region === "wild" ? (
        <p className="scene-warning mt-12px py-8px px-12px" role="note">
          ⚠ 荒野：敌人随时可能发动袭击。{night ? "夜幕已降临，敌人在黑暗中攻击更猛烈。" : ""}
        </p>
      ) : (
        ""
      );

    return (
      <>
        <div className="scene-hero relative overflow-hidden">
          <div className="skeleton absolute inset-0" aria-hidden="true"></div>
          <SceneImage key={loc.image} src={loc.image} alt="" />
          <div className={`scene-shade absolute inset-0 ${night ? "night" : ""}`}></div>
          <div className="scene-title absolute inset-x-24px bottom-16px">
            <span className="scene-kicker uppercase">
              {loc.region === "city" ? "埃瑟尔加德" : "荒野"} · {World.clock().period}
            </span>
            <h1 className="font-title" tabIndex={-1} data-focus-fallback="">
              {loc.icon} {loc.name}
            </h1>
          </div>
        </div>
        <p className="scene-desc mt-18px max-w-78ch">{loc.description}</p>
        {wildNote}
        {npcCards.length > 0 && (
          <>
            <h3 className="section-label">人物</h3>
            <div className="flex gap-10px flex-wrap">{npcCards}</div>
          </>
        )}
        <h3 className="section-label">你要做什么？</h3>
        <div className="action-grid grid grid-cols-minmax-250px gap-10px">
          {actions}
          {loc.actions.some((action) => action.type === "camp") && (
            <button
              className="action-btn flex items-center gap-12px py-12px px-14px cursor-pointer text-left"
              data-action="camp-review"
            >
              <span
                className="action-icon w-36px grid place-items-center flex-none"
                aria-hidden="true"
              >
                <BookOpen size={24} />
              </span>
              <span className="action-text flex flex-col min-w-0">
                <b>营地复习</b>
                <small>拼写错词 · 不消耗时间</small>
              </span>
            </button>
          )}
          <button
            className="action-btn travel flex items-center gap-12px py-12px px-14px cursor-pointer text-left disabled:cursor-not-allowed"
            data-action="open-map"
          >
            <span className="action-icon w-36px text-center flex-none" aria-hidden="true">
              🗺️
            </span>
            <span className="action-text flex flex-col min-w-0">
              <b>旅行</b>
              <small>打开世界地图</small>
            </span>
          </button>
        </div>
      </>
    );
  },

  /* ---- Character creation ---- */

  /** Render the accessible progression through character creation. */
  creationSteps(step) {
    /** Labels in the wizard's progression order. */
    const names = ["名字与种族", "职业", "出身", "确认"];
    return (
      <ol className="steps flex gap-6px mb-18px" aria-label="创建进度">
        {names.map((n, i) => (
          <li
            key={n}
            className={`flex-1 flex items-center gap-8px py-6px px-10px ${i + 1 === step ? "current" : ""} ${i + 1 < step ? "done" : ""}`}
            aria-current={i + 1 === step ? "step" : undefined}
          >
            <span className="step-num size-22px rounded-50% grid place-items-center font-bold flex-none">
              {i + 1}
            </span>
            <span className="step-name">{n}</span>
          </li>
        ))}
      </ol>
    );
  },

  /** Calculate the draft hero's attributes, resources and starting gear. */
  previewAttrs(choice) {
    /** Race, class and background selected in the draft. */
    const r = DATA.races[choice.race],
      c = DATA.classes[choice.cls],
      b = DATA.backgrounds[choice.background];
    /** Starting attributes after ancestry, class and background are applied. */
    const attrs = {};
    Object.keys(DATA.STATS).forEach((k) => {
      attrs[k] = DATA.BASE_ATTRIBUTE + (r.stats[k] || 0) + (c.stats[k] || 0) + (b.stats[k] || 0);
    });
    /** Maximum health for the draft hero. */
    const hp = 12 + attrs.con * 2 + 5 + c.hp;
    /** Combine ancestry and background modifiers. */
    const mods = { armor: 0, energy: 0 };
    [r.mods, b.mods].forEach((m) =>
      Object.keys(m || {}).forEach((k) => {
        mods[k] = (mods[k] || 0) + m[k];
      }),
    );
    /** Weapon issued by the selected class. */
    const weapon = DATA.items[c.start.weapon];
    /** Armour from starting gear and passive modifiers. */
    const startArmor =
      ["head", "chest"].reduce(
        (sum, s) => sum + (c.start[s] ? DATA.items[c.start[s]].armor || 0 : 0),
        0,
      ) + mods.armor;
    return {
      attrs,
      hp,
      energy: c.energy + (mods.energy || 0) + Math.floor(attrs.int / 4),
      armor: startArmor,
      weapon,
      gold: b.gold,
    };
  },

  /** Render a keyboard-selectable character creation option. */
  optionCard(group, id, icon, name, desc, extra, selected) {
    return (
      <button
        key={id}
        type="button"
        className={`option-card flex gap-12px p-12px cursor-pointer text-left items-start ${selected ? "selected" : ""}`}
        role="radio"
        tabIndex={selected ? 0 : -1}
        aria-checked={selected}
        data-action={`pick-${group}`}
        data-id={id}
        data-focus-key={`${group}-${id}`}
      >
        <span className="option-icon w-42px text-center flex-none" aria-hidden="true">
          {icon}
        </span>
        <span className="option-body flex flex-col gap-4px min-w-0">
          <b className="font-title">{name}</b>
          <span>{desc}</span>
          {extra ? <em className="not-italic">{extra}</em> : ""}
        </span>
      </button>
    );
  },

  /** Build the active creation step. @param {(name: string) => void} onName Handle a typed character name. */
  creationStep(step, choice, error, onName) {
    /** Content for the active creation step. */
    let body;
    if (step === 1) {
      body = (
        <>
          <div className="form-row mb-8px">
            <label htmlFor="hero-name">英雄名字</label>
            <div className="flex gap-8px">
              <TextInput
                id="hero-name"
                type="text"
                maxLength={20}
                autoComplete="off"
                spellCheck={false}
                placeholder="例如：艾拉·风语"
                value={choice.name}
                onChange={(event) => onName(event.currentTarget.value)}
                data-autofocus=""
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "name-error" : undefined}
                labelText=""
                hideLabel
              />
              <Button
                kind="ghost"
                size="md"
                type="button"
                className="btn btn-ghost"
                data-action="random-name"
              >
                🎲 随机取名
              </Button>
            </div>
            <p id="name-error" className="form-error mt-4px" role="alert">
              {error ? error : ""}
            </p>
          </div>
          <h3 className="section-label">选择你的种族</h3>
          <div className="option-grid grid gap-10px" role="radiogroup" aria-label="种族">
            {Object.values(DATA.races).map((r) =>
              Screens.optionCard(
                "race",
                r.id,
                r.icon,
                r.name,
                r.description,
                `${Object.keys(r.stats)
                  .map((k) => `${r.stats[k] > 0 ? "+" : ""}${r.stats[k]} ${DATA.STATS[k].short}`)
                  .join("、")} · ${r.trait.name}：${r.trait.text}`,
                choice.race === r.id,
              ),
            )}
          </div>
        </>
      );
    } else if (step === 2) {
      body = (
        <>
          <h3 className="section-label">选择你的职业</h3>
          <div className="option-grid grid gap-10px" role="radiogroup" aria-label="职业">
            {Object.values(DATA.classes).map((c) =>
              Screens.optionCard(
                "cls",
                c.id,
                c.icon,
                c.name,
                c.description,
                `${c.ability.name}（${c.ability.cost} 点能量）：${c.ability.text}`,
                choice.cls === c.id,
              ),
            )}
          </div>
        </>
      );
    } else if (step === 3) {
      body = (
        <>
          <h3 className="section-label">选择你的出身</h3>
          <div className="option-grid grid gap-10px" role="radiogroup" aria-label="出身">
            {Object.values(DATA.backgrounds).map((b) =>
              Screens.optionCard(
                "background",
                b.id,
                b.icon,
                b.name,
                b.description,
                `${b.perk.name}：${b.perk.text} · 初始金币 ${b.gold} 枚`,
                choice.background === b.id,
              ),
            )}
          </div>
        </>
      );
    } else {
      /** Reviewed race, class and background definitions. */
      const r = DATA.races[choice.race],
        c = DATA.classes[choice.cls],
        b = DATA.backgrounds[choice.background];
      /** Calculated preview of reviewed attributes and equipment. */
      const p = Screens.previewAttrs(choice);
      body = (
        <>
          <div className="review-card flex gap-16px items-center p-16px">
            <div
              className="medallion big flex-none size-72px rounded-50% grid place-items-center"
              aria-hidden="true"
            >
              {c.icon}
            </div>
            <div>
              <h3 className="font-title">{choice.name}</h3>
              <p>
                {r.name}
                {c.name} · {b.name}
              </p>
              <p className="muted">
                {r.trait.name}：{r.trait.text}
                <br />
                {b.perk.name}：{b.perk.text}
                <br />
                {c.ability.name}：{c.ability.text}
              </p>
            </div>
          </div>
          <p className="muted mt-12px">
            初始装备：{p.weapon.name}
            {c.start.chest ? "、" + DATA.items[c.start.chest].name : ""}
            {c.start.head ? "、" + DATA.items[c.start.head].name : ""} · 初始金币：{p.gold} 枚
          </p>
        </>
      );
    }
    return body;
  },

  /** Render the live summary alongside the creation choices. */
  creationPreview(choice) {
    /** Derived attributes and resources for the current draft. */
    const p = Screens.previewAttrs(choice);
    /** Attribute values with labels for wide and narrow layouts. */
    const rows = Object.keys(DATA.STATS).map((k) => (
      <li key={k} className="flex justify-between py-4px px-0">
        <span>
          <span className="long">{DATA.STATS[k].name}</span>
          <span className="short hidden">{DATA.STATS[k].short}</span>
        </span>
        <b>{p.attrs[k]}</b>
      </li>
    ));
    return (
      <>
        <h3 className="section-label">你的英雄</h3>
        <div className="preview-head flex items-center gap-10px mb-10px">
          <span
            className="medallion flex-none size-54px rounded-50% grid place-items-center"
            aria-hidden="true"
          >
            {DATA.classes[choice.cls].icon}
          </span>
          <div>
            <b>{choice.name || "无名英雄"}</b>
            <small className="block">
              {DATA.races[choice.race].name}
              {DATA.classes[choice.cls].name}
            </small>
          </div>
        </div>
        <ul className="preview-attrs">{rows}</ul>
        <dl className="derived grid gap-6px my-8px mx-0">
          <div className="text-center py-6px px-4px">
            <dt className="text-muted uppercase">生命值</dt>
            <dd className="text-gold-bright">{p.hp}</dd>
          </div>
          <div className="text-center py-6px px-4px">
            <dt className="text-muted uppercase">能量</dt>
            <dd className="text-gold-bright">{p.energy}</dd>
          </div>
          <div className="text-center py-6px px-4px">
            <dt className="text-muted uppercase">护甲</dt>
            <dd className="text-gold-bright">{p.armor}</dd>
          </div>
        </dl>
        <p className="muted small">每升一级，可自由分配 {DATA.POINTS_PER_LEVEL} 点属性点。</p>
      </>
    );
  },

  /* ---- Inventory and character ---- */

  /** Show equipped gear and the selected backpack category. */
  inventory(filter = "all") {
    /** Hero whose equipment, inventory and currency are displayed. */
    const hero = Game.state.hero;
    /** Equipment rows for each wearable slot. */
    const slots = Object.keys(DATA.EQUIPMENT_SLOTS).map((slot) => {
      /** Item ID currently worn in this position. */
      const id = hero.equipment[slot];
      /** Item displayed in the current equipment row, if present. */
      const item = id && DATA.items[id];
      return (
        <li className={`equip-slot p-10px ${item ? "" : "empty"}`}>
          <span className="slot-name block uppercase tracking-widest mb-6px">
            {DATA.EQUIPMENT_SLOTS[slot].icon} {DATA.EQUIPMENT_SLOTS[slot].name}
          </span>
          {item ? (
            <div className="equip-item flex flex-wrap gap-10px items-center">
              {View.itemIcon(item)}
              <span className="item-info flex flex-col min-w-0 flex-1 gap-px">
                <b className={`rarity-text-${item.rarity}`}>{item.name}</b>
                <small>{View.statLine(item)}</small>
              </span>
              <Button
                type="button"
                kind="secondary"
                size="sm"
                className="btn btn-small"
                data-action="unequip"
                data-slot={slot}
                data-focus-key={`unequip-${slot}`}
              >
                卸下
              </Button>
            </div>
          ) : (
            <span className="muted">未装备</span>
          )}
        </li>
      );
    });

    /** Match an item to the selected backpack category. */
    const groups = {
      /** Include items of every category. */
      all: () => true,
      /** Include weapon, armour and trinket items. */
      gear: (i) => ["weapon", "armor", "trinket"].includes(i.type),
      /** Include consumable items. */
      consumable: (i) => i.type === "consumable",
      /** Include crafting materials and miscellaneous loot. */
      materials: (i) => i.type === "material" || i.type === "junk",
      /** Include quest items. */
      quest: (i) => i.type === "quest",
    };
    /** Visible labels for the filter controls. */
    const filterNames = {
      all: "全部",
      gear: "装备",
      consumable: "消耗品",
      materials: "材料",
      quest: "任务物品",
    };
    /** Backpack entries eligible for the current category. */
    const entries = Bag.list().filter((e) => groups[filter](e.item));
    /** Filter controls and their pressed states. */
    const tabs = Object.keys(filterNames).map((f) => (
      <button
        key={f}
        className={`chip py-4px px-12px rounded-999px cursor-pointer ${f === filter ? "active" : ""}`}
        data-action="inv-filter"
        data-filter={f}
        aria-pressed={f === filter}
      >
        {filterNames[f]}
      </button>
    ));

    /** Backpack rows with quantity, gear stats and permitted actions. */
    const rows = entries.map(({ item, qty }) => {
      /** Available interaction controls for this item. */
      let buttons = null;
      if (item.type === "weapon" || item.type === "armor" || item.type === "trinket") {
        /** Hero attribute requirements for equipping this item. */
        const req = Hero.meetsRequirements(item);
        buttons = (
          <Button
            type="button"
            kind="secondary"
            size="sm"
            className="btn btn-small"
            data-action="equip"
            data-id={item.id}
            data-focus-key={`equip-${item.id}`}
            title={req.ok ? undefined : `需求：${req.missing.join("、")}`}
          >
            装备{req.ok ? "" : `（${req.missing.join("、")}）`}
          </Button>
        );
      } else if (item.type === "consumable" && !item.combatOnly && item.effect.heal) {
        buttons = (
          <Button
            type="button"
            kind="secondary"
            size="sm"
            className="btn btn-small"
            data-action="use-item"
            data-id={item.id}
            data-focus-key={`use-${item.id}`}
          >
            使用
          </Button>
        );
      }
      return (
        <li className="bag-row flex gap-12px items-center py-10px px-12px" key={item.id}>
          {View.itemIcon(item)}
          <span className="item-info flex flex-col min-w-0 flex-1 gap-px">
            <b className={`rarity-text-${item.rarity}`}>
              {item.name}
              {qty > 1 ? (
                <>
                  {" "}
                  <span className="qty font-normal">×{qty}</span>
                </>
              ) : (
                ""
              )}
            </b>
            <small>{View.statLine(item) || item.desc}</small>
            {View.statLine(item) ? <small className="muted">{item.desc}</small> : ""}
          </span>
          <span className="row-actions flex items-center gap-10px flex-none">{buttons}</span>
        </li>
      );
    });

    return (
      <div className="inventory-layout grid gap-22px">
        <section aria-labelledby="equip-h">
          <h3 id="equip-h" className="section-label">
            装备
          </h3>
          <ul className="grid gap-8px">{slots}</ul>
          <dl className="derived tight grid gap-6px my-8px mx-0">
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">护甲</dt>
              <dd className="text-gold-bright">{Hero.armor()}</dd>
            </div>
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">武器伤害</dt>
              <dd className="text-gold-bright">
                {Hero.weapon().damage[0]}–{Hero.weapon().damage[1]}
              </dd>
            </div>
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">金币</dt>
              <dd className="text-gold-bright">{hero.gold}</dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="bag-h">
          <h3 id="bag-h" className="section-label">
            背包
          </h3>
          <div className="flex gap-6px flex-wrap mb-12px" role="group" aria-label="筛选物品">
            {tabs}
          </div>
          {rows.length ? (
            <ul className="grid gap-8px">{rows}</ul>
          ) : (
            View.emptyState(
              "🎒",
              "没有物品",
              filter === "all"
                ? "你的背包是空的。去找商人买点东西，或出门探索吧。"
                : "这个类别下没有物品。",
            )
          )}
        </section>
      </div>
    );
  },

  /** Render the character sheet, reputation and lifetime achievements. */
  character() {
    /** Hero whose character sheet is displayed. */
    const hero = Game.state.hero;
    /** Effective attributes after bonuses. */
    const attrs = Hero.attrs();
    /** Race, class and background used for identity and traits. */
    const race = DATA.races[hero.race],
      cls = DATA.classes[hero.cls],
      bg = DATA.backgrounds[hero.background];
    /** XP required to reach the next level, if one remains. */
    const next = Hero.xpToNext();
    /** Attribute controls enabled only when points are available. */
    const rows = Object.keys(DATA.STATS).map((k) => (
      <li key={k} className="attr-row flex items-center gap-12px py-8px px-12px">
        <span className="attr-name flex-1 flex flex-col">
          <b>{DATA.STATS[k].name}</b>
          <small>{DATA.STATS[k].hint}</small>
        </span>
        <span className="attr-value min-w-34px text-right">
          {attrs[k]}
          {attrs[k] > hero.attrs[k] ? (
            <small className="buffed">（装备 +{attrs[k] - hero.attrs[k]}）</small>
          ) : (
            ""
          )}
        </span>
        <button
          className="icon-btn plus font-bold"
          data-action="spend-point"
          data-attr={k}
          data-focus-key={`plus-${k}`}
          aria-label={`提高${DATA.STATS[k].name}`}
          disabled={hero.points <= 0}
        >
          +
        </button>
      </li>
    ));
    /** Faction standing summaries and their indicators. */
    const rep = Object.keys(DATA.FACTIONS).map((f) => {
      /** Current signed reputation with this faction. */
      const v = Rep.value(f);
      /** Convert the signed range into a percentage across the meter. */
      const pct = (v + 100) / 2;
      return (
        <li key={f} className="rep-row grid gap-4px">
          <span>
            <b>
              {DATA.FACTIONS[f].icon} {DATA.FACTIONS[f].name}
            </b>
            <small className="block">{DATA.FACTIONS[f].description}</small>
          </span>
          <span
            className="rep-meter relative block h-8px rounded-4px overflow-hidden"
            role="img"
            aria-label={`${Rep.title(v)}，${v}`}
          >
            <span
              className={`rep-fill absolute left-0 inset-y-0 ${v < 0 ? "neg" : "pos"}`}
              style={{ width: `${pct}%` }}
            ></span>
            <span className="rep-mid absolute left-50% inset-y-0 w-px"></span>
          </span>
          <b className="rep-title">
            {Rep.title(v)}（{v}）
          </b>
        </li>
      );
    });
    /** Achievement rows shown regardless of completion. */
    const achievements = Object.keys(DATA.achievements).map((id) => {
      /** The achievement's title, icon and criterion. */
      const a = DATA.achievements[id];
      /** Whether the achievement is already unlocked. */
      const got = Game.state.achievements[id];
      return (
        <li
          key={id}
          className={`ach flex gap-10px items-center py-8px px-10px ${got ? "got" : ""}`}
        >
          <span className="ach-icon" aria-hidden="true">
            {got ? a.icon : "🔒"}
          </span>
          <span className="ach-text flex flex-col">
            <b>{a.name}</b>
            <small>{a.text}</small>
          </span>
          <span className="sr-only">{got ? "已解锁" : "未解锁"}</span>
        </li>
      );
    });
    /** Journey counters shown in the chronicle summary. */
    const s = Game.state.stats;
    /** Whole minutes spent on this hero's journey. */
    const mins = Math.floor(Game.state.playSeconds / 60);
    return (
      <div className="char-layout grid grid-cols-2 gap-24px">
        <section>
          <div className="flex items-center gap-12px mb-12px">
            <div
              className="medallion big flex-none size-72px rounded-50% grid place-items-center"
              aria-hidden="true"
            >
              {cls.icon}
            </div>
            <div className="min-w-0">
              <h3 className="font-title">{hero.name}</h3>
              <p>
                {hero.level} 级{race.name}
                {cls.name}
              </p>
              <p className="muted">{bg.name}</p>
            </div>
          </div>
          {next ? (
            View.bar("经验值", hero.xp, next, "bar-xp")
          ) : (
            <div className="max-level text-center text-gold my-6px mx-0">已达到最高等级</div>
          )}
          {View.bar("生命值", hero.hp, Hero.maxHp(), "bar-hp")}
          <h3 className="section-label">
            属性{" "}
            {hero.points ? (
              <span className="points-badge py-px px-10px rounded-999px normal-case font-bold">
                {hero.points} 点可分配
              </span>
            ) : (
              ""
            )}
          </h3>
          <ul className="grid gap-6px">{rows}</ul>
          <h3 className="section-label">特质</h3>
          <ul className="trait-list">
            <li className="py-6px px-0">
              <b>{race.trait.name}</b> {race.trait.text}
            </li>
            <li className="py-6px px-0">
              <b>{bg.perk.name}</b> {bg.perk.text}
            </li>
            <li className="py-6px px-0">
              <b>{cls.ability.name}</b> {cls.ability.text}
            </li>
          </ul>
        </section>
        <section>
          <h3 className="section-label">声望</h3>
          <ul className="grid gap-10px">{rep}</ul>
          <h3 className="section-label">
            成就（{Object.keys(Game.state.achievements).length}/
            {Object.keys(DATA.achievements).length}）
          </h3>
          <ul className="grid grid-cols-minmax-190px gap-6px">{achievements}</ul>
          <h3 className="section-label">冒险纪事</h3>
          <dl className="derived tight grid gap-6px my-8px mx-0">
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">击败敌人</dt>
              <dd className="text-gold-bright">{s.totalKills}</dd>
            </div>
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">制作物品</dt>
              <dd className="text-gold-bright">{s.crafted}</dd>
            </div>
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">完成任务</dt>
              <dd className="text-gold-bright">{Quests.completedCount()}</dd>
            </div>
            <div className="text-center py-6px px-4px">
              <dt className="text-muted uppercase">游玩时间</dt>
              <dd className="text-gold-bright">{mins} 分钟</dd>
            </div>
          </dl>
        </section>
      </div>
    );
  },

  /** Render active or completed quests for the chosen tab. */
  journal(tab = "active") {
    /** Quest IDs eligible for this side of the journal. */
    const ids = Object.keys(Game.state.quests).filter((id) =>
      tab === "active" ? Quests.isOpen(id) : Quests.isCompleted(id),
    );
    ids.sort(
      (a, b) => (DATA.quests[a].type === "main" ? 0 : 1) - (DATA.quests[b].type === "main" ? 0 : 1),
    );
    /** Tab controls labeled and linked to the current quest panel. */
    const tabs = [
      ["active", "进行中"],
      ["completed", "已完成"],
    ].map(([k, n]) => (
      <button
        key={k}
        className={`tab py-8px px-18px cursor-pointer font-medium ${k === tab ? "active" : ""}`}
        id={`journal-tab-${k}`}
        role="tab"
        tabIndex={k === tab ? 0 : -1}
        aria-controls="journal-tabpanel"
        aria-selected={k === tab}
        data-action="journal-tab"
        data-tab={k}
      >
        {n}
      </button>
    ));
    /** Summaries and objectives for the current journal tab. */
    const cards = ids.map((id) => {
      /** Authored text, requirements and objectives for this quest. */
      const q = DATA.quests[id];
      /** Persisted progress and completion state for this quest. */
      const entry = Quests.entry(id);
      /** Whether to show the completed outcome rather than objectives. */
      const done = entry.state === "completed";
      /** Ending label chosen during a completed hand-in, if applicable. */
      const choice =
        done && entry.choice && q.choices ? q.choices.find((c) => c.id === entry.choice) : null;
      /** NPC who can accept the completed objectives. */
      const turnIn = DATA.npcs[q.turnIn];
      /** Location name used to direct the hero to the hand-in. */
      const where = DATA.locations[turnIn.location].name;
      return (
        <article key={id} className={`quest-card py-14px px-16px ${q.type}`}>
          <header className="flex justify-between items-center gap-10px mb-6px">
            <h3 className="font-title">{q.title}</h3>
            <span className={`tag tag-${q.type}`}>
              {q.type === "main" ? "主线任务" : "支线任务"}
            </span>
          </header>
          <p className="quest-summary mb-8px">{q.summary}</p>
          {done ? (
            <p className="muted">已完成{choice ? "：" + choice.label : ""}。</p>
          ) : (
            <>
              <ul className="objectives">
                {q.objectives.map((o, i) => View.objectiveLine(id, i))}
              </ul>
              <p className="muted small">
                {entry.state === "ready" ? (
                  <>
                    <b className="ready-note text-green font-semibold">可交付</b>
                    {" · "}
                  </>
                ) : (
                  ""
                )}
                交付对象：{turnIn.name}（{where}）。
              </p>
            </>
          )}
        </article>
      );
    });
    return (
      <>
        <div className="tabs flex gap-4px mb-14px" role="tablist" aria-label="任务状态">
          {tabs}
        </div>
        <div
          className="grid gap-12px"
          id="journal-tabpanel"
          role="tabpanel"
          aria-labelledby={`journal-tab-${tab}`}
        >
          {cards.length
            ? cards
            : View.emptyState(
                tab === "active" ? "📜" : "🏅",
                tab === "active" ? "暂无进行中的任务" : "尚未完成任何任务",
                tab === "active"
                  ? "和埃瑟尔加德的居民交谈，看看谁需要你的帮助。"
                  : "完成的任务会记录在这里。",
              )}
        </div>
      </>
    );
  },

  /** Render the realm map and each destination's travel cost and status. */
  map() {
    /** World location and prior visits for the destination list. */
    const world = Game.state.world;
    /** Destination actions listed in world-map order. */
    const cards = DATA.LOCATION_ORDER.map((id) => {
      /** Destination being described by this card. */
      const loc = DATA.locations[id];
      /** Whether the hero is already at this location. */
      const here = id === world.location;
      /** Estimated travel duration from the hero's current location. */
      const hours = World.travelHours(world.location, id);
      /** Whether the hero has previously visited the destination. */
      const visited = world.visited[id];
      return (
        <li key={id}>
          <button
            className={`dest-card w-full flex gap-12px items-center py-10px px-12px text-left ${here ? "here cursor-default" : "cursor-pointer"}`}
            data-action="travel"
            data-id={id}
            data-focus-key={`travel-${id}`}
            disabled={here}
            aria-current={here ? "location" : undefined}
          >
            <span className="dest-icon w-34px text-center flex-none" aria-hidden="true">
              {loc.icon}
            </span>
            <span className="dest-text flex-1 flex flex-col min-w-0">
              <b>{loc.name}</b>
              <small>{loc.summary}</small>
            </span>
            <span className="dest-meta flex flex-col items-end gap-2px whitespace-nowrap">
              {here ? "当前位置" : `${hours} 小时`}
              {loc.region === "wild" && !here ? <span className="danger-tag">⚠ 危险</span> : ""}
              {!visited ? <span className="new-tag">未探索</span> : ""}
            </span>
          </button>
        </li>
      );
    });
    return (
      <div className="map-layout grid gap-20px">
        <figure className="map-figure overflow-hidden sticky top-0">
          <img
            className="w-full h-auto"
            src="images/scenes/world-map.jpg"
            alt="埃瑟尔加德王国的手绘地图，标有埃瑟尔加德城、大铁匠铺、低语森林、霜牙群峰和蛇河。"
            width="1600"
            height="873"
          />
          <figcaption className="py-6px px-10px text-center tracking-widest">
            埃瑟尔加德王国
          </figcaption>
        </figure>
        <section>
          <h3 className="section-label">目的地</h3>
          <p className="muted small">
            在城内走动需要一小时。前往荒野要走好几个小时，抵达时可能遭遇伏击
            {World.isNight() ? "，夜里更要当心" : ""}。
          </p>
          <ul className="grid gap-8px mt-10px">{cards}</ul>
        </section>
      </div>
    );
  },

  /** Render the merchant, applicable discount, balance and active stock list. */
  shop(shopId, tab = "buy") {
    /** Shop configuration for the selected merchant. */
    const shop = DATA.shops[shopId];
    /** NPC represented in the shop header. */
    const npc = DATA.npcs[shop.npc];
    /** Hero whose gold constrains purchases. */
    const hero = Game.state.hero;
    /** Percentage discount earned through reputation. */
    const disc = Math.round(Economy.discount(shopId) * 100);
    /** Buy and Sell controls associated with the active panel. */
    const tabs = [
      ["buy", "购买"],
      ["sell", "出售"],
    ].map(([k, n]) => (
      <button
        key={k}
        className={`tab py-8px px-18px cursor-pointer font-medium ${k === tab ? "active" : ""}`}
        id={`shop-tab-${k}`}
        role="tab"
        tabIndex={k === tab ? 0 : -1}
        aria-controls="shop-tabpanel"
        aria-selected={k === tab}
        data-action="shop-tab"
        data-tab={k}
      >
        {n}
      </button>
    ));
    /** The buyable or sellable inventory rows for this tab. */
    let rows;
    if (tab === "buy") {
      rows = shop.stock.map((id) => {
        /** Item available in the merchant's stock. */
        const item = DATA.items[id];
        /** Purchase cost with the merchant's current discount. */
        const price = Economy.buyPrice(id, shopId);
        /** Whether the hero has enough gold to buy this item. */
        const afford = hero.gold >= price;
        return (
          <li className="shop-row flex gap-12px items-center py-10px px-12px" key={id}>
            {View.itemIcon(item)}
            <span className="item-info flex flex-col min-w-0 flex-1 gap-px">
              <b className={`rarity-text-${item.rarity}`}>{item.name}</b>
              <small>{View.statLine(item) || item.desc}</small>
              {View.statLine(item) ? <small className="muted">{item.desc}</small> : ""}
              {Bag.count(id) ? <small className="owned">已拥有 {Bag.count(id)} 件</small> : ""}
            </span>
            <span className="row-actions flex items-center gap-10px flex-none">
              <span className={`price ${afford ? "" : "poor"}`}>{View.gold(price)}</span>
              <Button
                type="button"
                kind="primary"
                size="sm"
                className="btn btn-small btn-gold"
                data-action="buy"
                data-id={id}
                data-focus-key={`buy-${id}`}
                disabled={!afford}
                aria-label={`购买${item.name}，价格 ${price} 枚金币`}
              >
                购买
              </Button>
            </span>
          </li>
        );
      });
    } else {
      /** Backpack entries the merchant may buy from the hero. */
      const sellable = Bag.list().filter((e) => Economy.sellable(e.item.id));
      rows = sellable.map(({ item, qty }) => {
        /** Amount the merchant will pay for this item. */
        const price = Economy.sellPrice(item.id, shopId);
        return (
          <li className="shop-row flex gap-12px items-center py-10px px-12px" key={item.id}>
            {View.itemIcon(item)}
            <span className="item-info flex flex-col min-w-0 flex-1 gap-px">
              <b className={`rarity-text-${item.rarity}`}>
                {item.name}
                {qty > 1 ? (
                  <>
                    {" "}
                    <span className="qty font-normal">×{qty}</span>
                  </>
                ) : (
                  ""
                )}
              </b>
              <small>{View.statLine(item) || item.desc}</small>
            </span>
            <span className="row-actions flex items-center gap-10px flex-none">
              <span className="price">{View.gold(price)}</span>
              <Button
                type="button"
                kind="secondary"
                size="sm"
                className="btn btn-small"
                data-action="sell"
                data-id={item.id}
                data-focus-key={`sell-${item.id}`}
                aria-label={`出售${item.name}，可得 ${price} 枚金币`}
              >
                出售
              </Button>
            </span>
          </li>
        );
      });
      if (!rows.length)
        rows = (
          <li>
            {View.emptyState(
              "💼",
              "没有可出售的物品",
              "任务物品和已穿戴的装备无法出售。通过探索和战斗可获得战利品。",
            )}
          </li>
        );
    }
    return (
      <>
        <div className="shop-head flex gap-14px items-center mb-14px p-12px">
          {npc.portrait ? (
            <img
              className="shop-portrait size-72px rounded-50% object-cover flex-none"
              src={npc.portrait}
              alt=""
              width="72"
              height="72"
            />
          ) : (
            <span
              className="medallion big flex-none size-72px rounded-50% grid place-items-center"
              aria-hidden="true"
            >
              {npc.icon}
            </span>
          )}
          <div className="shop-quote flex-1">
            <b>{npc.name}</b>
            <p className="italic">{shop.quote}</p>
            {disc ? <small className="buffed">凭你的声望，购买商品可省 {disc}%。</small> : ""}
          </div>
          <div className="shop-gold" aria-live="polite">
            {View.gold(hero.gold)}
          </div>
        </div>
        <div className="tabs flex gap-4px mb-14px" role="tablist" aria-label="买卖选项">
          {tabs}
        </div>
        <div id="shop-tabpanel" role="tabpanel" aria-labelledby={`shop-tab-${tab}`}>
          <ul className="grid gap-8px max-h-52vh overflow-y-auto pr-4px">{rows}</ul>
        </div>
      </>
    );
  },

  /** Render recipes, station availability and remaining ingredient requirements. */
  craft() {
    /** Crafting stations accessible at the current location. */
    const stations = Crafting.stationsHere();
    /** Availability message listing stations or directing the player to one. */
    const header = stations.length ? (
      <p className="station-note py-10px px-14px mb-12px">
        这里可用的设施：
        {stations.map((s) => `${DATA.STATIONS[s].icon} ${DATA.STATIONS[s].name}`).join("、")}。
      </p>
    ) : (
      <p className="station-note warn py-10px px-14px mb-12px">
        这里没有制作设施。请前往{DATA.locations.forge.name}，或找一张炼金台。
      </p>
    );
    /** Recipes and their current item and eligibility details. */
    const rows = Object.values(DATA.recipes).map((r) => {
      /** Item produced by this recipe. */
      const item = DATA.items[r.result];
      /** Whether crafting is possible and what requirement is missing. */
      const status = Crafting.status(r.id);
      /** Material progress indicators for this recipe. */
      const mats = Object.keys(r.materials).map((id) => {
        /** Quantity owned and required for the current material. */
        const have = Bag.count(id),
          need = r.materials[id];
        return (
          <span
            key={id}
            className={`mat py-px px-8px rounded-999px ${have >= need ? "ok" : "low"}`}
          >
            {DATA.items[id].icon} {DATA.items[id].name} {have}/{need}
          </span>
        );
      });
      return (
        <li key={r.id} className="recipe flex gap-12px items-center py-10px px-12px">
          {View.itemIcon(item)}
          <span className="item-info flex flex-col min-w-0 flex-1 gap-px">
            <b className={`rarity-text-${item.rarity}`}>{item.name}</b>
            <small>{View.statLine(item) || item.desc}</small>
            <span className="flex flex-wrap gap-6px my-4px mx-0">{mats}</span>
            <small className="muted">
              {DATA.STATIONS[r.station].icon} {DATA.STATIONS[r.station].name}
            </small>
          </span>
          <span className="row-actions flex items-center gap-10px flex-none">
            <Button
              type="button"
              kind="primary"
              size="sm"
              className="btn btn-small btn-gold max-w-150px"
              data-action="craft"
              data-id={r.id}
              data-focus-key={`craft-${r.id}`}
              disabled={!status.ok}
            >
              {status.ok ? "制作" : status.reason}
            </Button>
          </span>
        </li>
      );
    });
    return (
      <>
        {header}
        <ul className="grid gap-8px">{rows}</ul>
      </>
    );
  },

  /**
   * Present save or load actions alongside portable JSON exchange for each slot.
   * @param {"save" | "load"} mode
   * @param {(mode: "save" | "load", slot: string, file: File) => void} onImport
   */
  saveSlots(mode, onImport) {
    /** @type {import('../rules/types.js').SlotRecord[]} Autosave appears only in the load picker. */
    const slots = Store.listSlots().filter(({ slot }) => mode === "load" || slot !== "auto");
    return (
      <>
        <p className="muted mb-12px">
          可在浏览器与终端之间交换 JSON
          战役存档。导入后可手动读取；自动存档仍会随游戏进度更新。词库和学习数据不随战役存档导入或导出。
        </p>
        <input
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            // Reset the picker so the same file can be chosen again.
            /** @type {HTMLInputElement} The native picker associated with this manager. */
            const input = event.currentTarget;
            /** @type {File | undefined} User-selected file, if the picker wasn't cancelled. */
            const file = input.files?.[0];
            input.value = "";
            if (file && input.dataset.slot) onImport(mode, input.dataset.slot, file);
          }}
        />
        <ul className="grid gap-10px">
          {slots.map(({ slot, record }) => {
            /** @type {string} Distinguish the autosave from numbered manual slots. */
            const label = slot === "auto" ? "自动存档" : `存档 ${slot}`;
            /** @type {boolean} A corrupt slot may still be deleted or replaced. */
            const occupied = record !== null || Store.hasSlot(slot);
            /** @type {import('../rules/types.js').SaveRecord["summary"] | undefined} Display metadata. */
            const summary = record?.summary;
            return (
              <li
                key={slot}
                className={`slot ${occupied ? "" : "empty "}flex flex-wrap items-center gap-14px py-12px px-14px`}
              >
                {summary && (
                  <span
                    className="medallion flex-none size-54px rounded-50% grid place-items-center"
                    aria-hidden="true"
                  >
                    {DATA.classes[summary.cls]?.icon ?? "?"}
                  </span>
                )}
                <div className="slot-info flex-1 flex flex-col min-w-0">
                  <b>{summary ? `${label}：${summary.name}` : label}</b>
                  {summary ? (
                    <>
                      <small>
                        {summary.level} 级{DATA.races[summary.race]?.name}
                        {DATA.classes[summary.cls]?.name} · 第 {summary.day} 天 ·{" "}
                        {DATA.locations[summary.location]?.name ?? "未知地点"}
                      </small>
                      <small className="muted">
                        {dayjs(record.savedAt).locale("zh-cn").format("YYYY年MMMD日 HH:mm")} ·
                        已游玩 {Math.floor(summary.playSeconds / 60)} 分钟
                      </small>
                    </>
                  ) : (
                    <small>{occupied ? "存档已损坏" : "空"}</small>
                  )}
                </div>
                <div className="slot-actions flex flex-wrap gap-8px max-w-full">
                  {(mode === "save" || record) && (
                    <Button
                      type="button"
                      kind="primary"
                      size="sm"
                      className="btn btn-small btn-gold"
                      data-action={mode === "save" ? "save-slot" : "load-slot"}
                      data-slot={slot}
                      data-focus-key={`slot-${slot}`}
                    >
                      {mode === "save" ? (occupied ? "覆盖" : "保存到此处") : "读取"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    kind="secondary"
                    size="sm"
                    className="btn btn-small"
                    data-action="import-slot"
                    data-slot={slot}
                    data-focus-key={`import-slot-${slot}`}
                    aria-label={`导入 JSON 到${label}`}
                  >
                    导入 JSON
                  </Button>
                  {occupied && (
                    <>
                      <Button
                        type="button"
                        kind="secondary"
                        size="sm"
                        className="btn btn-small"
                        data-action="export-slot"
                        data-slot={slot}
                        aria-label={`导出 JSON：${label}`}
                      >
                        导出 JSON
                      </Button>
                      {slot !== "auto" && (
                        <Button
                          type="button"
                          kind="danger"
                          size="sm"
                          className="btn btn-small btn-danger"
                          data-action="delete-slot"
                          data-slot={slot}
                          aria-label={`删除${label}`}
                        >
                          删除
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </>
    );
  },

  /** Create the interactive settings form and route persisted changes to the controller. */
  settings(onSetting) {
    return <SettingsForm onSetting={onSetting} />;
  },

  /** Present gameplay explanations and keyboard shortcuts. */
  help() {
    return (
      <div className="help">
        <h3 className="section-label">玩法说明</h3>
        <ul className="grid gap-8px">
          <li>
            <b>探索：</b>
            不同地点有不同的行动可选。探索、狩猎和采集都会花费时间，也可能触发战斗或事件。
          </li>
          <li>
            <b>交谈：</b>与头上有 <span className="npc-marker offer inline">!</span>{" "}
            标记的人交谈可以接任务，有 <span className="npc-marker ready inline">?</span>{" "}
            标记的人可以接收已完成的任务。
          </li>
          <li>
            <b>答题回合：</b>
            先从三个英文单词中选一个，再从四个中文词义中选出正确答案。选定词义就结束本回合。答对才能发动单词对应的攻击、职业技能或防御。技能消耗能量，防御使伤害减半并恢复能量。
          </li>
          <li>
            <b>道具与逃跑：</b>
            选词时可直接使用道具或尝试逃跑，无需答题。首领战无法逃跑。
          </li>
          <li>
            <b>词库管理：</b>
            在标题画面或战斗外的菜单中切换或导入词库，查看单词、错词本和学习进度。学习设置可调整错词优先和掌握条件。所有角色共用学习数据，读档不会回退进度。
          </li>
          <li>
            <b>营地复习：</b>
            战斗中答错的单词会记入当前词库的错词本。到可扎营的地点选择「营地复习」，根据中文词义拼写英文单词，按回车提交。拼对就能移除错词。复习不消耗时间，也不会触发伏击。
          </li>
          <li>
            <b>准备：</b>向商人买卖物品，在铁匠铺和炼金台制作物品，并换上更好的装备。到
            {DATA.locations.tavern.name}休息可以恢复生命值。
          </li>
          <li>
            <b>保存：</b>游戏可以自动保存，你也可以手动使用三个存档位。
          </li>
        </ul>
        <h3 className="section-label">键盘快捷键</h3>
        <dl className="keys grid gap-8px">
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>M</kbd>
            </dt>
            <dd>地图</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>I</kbd>
            </dt>
            <dd>背包</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>C</kbd>
            </dt>
            <dd>角色</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>J</kbd>
            </dt>
            <dd>任务日志</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>K</kbd>
            </dt>
            <dd>制作</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>S</kbd>
            </dt>
            <dd>保存</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>1</kbd>–<kbd>3</kbd>
            </dt>
            <dd>选择英文单词；按 4 使用道具，按 5 逃跑</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>P</kbd>
            </dt>
            <dd>朗读战斗中选中的单词，或在词库中聚焦发音按钮后按键重播</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>1</kbd>–<kbd>4</kbd>
            </dt>
            <dd>选择中文词义，立即作答</dd>
          </div>
          <div className="flex gap-10px items-center py-6px px-10px">
            <dt className="min-w-52px">
              <kbd>Esc</kbd>
            </dt>
            <dd>打开菜单、重选单词、收起道具或关闭窗口</dd>
          </div>
        </dl>
      </div>
    );
  },
};
