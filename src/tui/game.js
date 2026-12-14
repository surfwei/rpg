import { DATA } from "../game/rules/gamedata.js";
import {
  Achievements,
  Bus,
  Combat,
  Game,
  Hero,
  Store,
  Util,
  World,
  campaign,
} from "../game/rules/system.js";
import { createAdventure } from "./adventure.js";
import { createCampaignPanels } from "./campaign-panels.js";
import { locationIcons } from "./icons.js";
import {
  attributeRows,
  attributeTable,
  attributeText,
  clockText,
  row,
  screen,
} from "./presentation.js";
import { createSaveMenu, saveSummary } from "./saves.js";
import { createStudyMenu } from "./study.js";

/** @typedef {import('../game/rules/types.js').CharacterChoice} CharacterChoice */
/** @typedef {import('../game/rules/types.js').Settings} Settings */
/** @typedef {import('./presentation.js').Command} Command */
/** @typedef {import('./presentation.js').Navigation} Navigation */
/** @typedef {import('./presentation.js').Panel} Panel */
/** @typedef {import('./presentation.js').Prompt} Prompt */
/** @typedef {import('./presentation.js').Row} Row */
/** @typedef {import('./presentation.js').Screen} Screen */
/** @typedef {import('./presentation.js').ScreenBuilder} ScreenBuilder */
/** @typedef {import('./presentation.js').View} View */

/** The same campaign name as the browser game. */
const title = "中世纪冒险";

/** Character names suggested during creation. */
const randomNames = [
  "奥尔德温",
  "布伦娜",
  "塞德里克",
  "达拉",
  "艾拉",
  "芬尼安",
  "格温",
  "哈德里安",
  "伊索尔德",
  "约伦",
  "凯斯特尔",
  "莱拉",
  "马雷克",
  "内莎",
  "奥斯里克",
  "佩特拉",
  "罗温",
  "西格丽德",
  "塔姆辛",
  "乌尔里克",
  "维斯珀",
  "伍尔夫",
  "雅拉",
];

/** @type {Set<(message: string) => void>} Presenters with mounted renderers listening to rules notices. */
const noticeListeners = new Set();
Bus.on("toast", ({ msg }) => {
  for (const listener of noticeListeners) listener(msg);
});

/**
 * Present the shared campaign as data and commands; terminal rendering is external.
 * Install terminal storage before importing this module to initialize its rules.
 * @param {{quit: Command}} options Callback used only after the player confirms exit.
 */
export function createTerminalGame({ quit }) {
  /** @type {Set<Command>} External view observers. */
  const listeners = new Set();
  /** Distinguish each root, window and text prompt even when the same content repeats. */
  let nextFrameId = 0;
  /** Replaced when transitioning to a fresh root. */
  let rootFrame = { id: nextFrameId++ };
  /** @type {{id: number, build: ScreenBuilder}[]} Terminal overlays, active at the end. */
  const windows = [];
  /** @type {Prompt | undefined} Text entry layered above the active screen. */
  let prompt;
  /** Latest actionable feedback for the current screen. */
  let notice = "";
  /** Whether a view refresh is already queued for this turn of the event loop. */
  let queued = false;
  /** @type {Command | undefined} Release the rules subscription when the view unmounts. */
  let unsubscribeCampaign;
  /** @type {ReturnType<typeof setInterval> | undefined} Clock for the mounted terminal session. */
  let clock;
  /** Seconds are only presented in whole minutes, so most clock ticks need no redraw. */
  let quietTick = false;
  /** Prevent repeated Ctrl+C from stacking exit confirmations. */
  let quitPending = false;

  /** Coalesce a local command and its associated rules publications into one refresh. */
  function publish() {
    if (queued || !listeners.size) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      for (const listener of listeners) listener();
    });
  }

  /** Release subscriptions and the playtime clock. */
  function stopTracking() {
    clearInterval(clock);
    clock = undefined;
    unsubscribeCampaign?.();
    unsubscribeCampaign = undefined;
    noticeListeners.delete(nav.tell);
  }

  /** @type {Navigation} Renderer-independent window operations. */
  const nav = {
    /** Open a new window above the current one. */
    open(build) {
      windows.push({ id: nextFrameId++, build });
      prompt = undefined;
      notice = "";
      publish();
    },
    /** Replace the active window without reopening its contents on Back. */
    replace(build) {
      windows.pop();
      nav.open(build);
    },
    /** Close the active window. */
    close() {
      windows.pop();
      prompt = undefined;
      notice = "";
      publish();
    },
    /** Return to the title or active-campaign root. */
    clear() {
      windows.length = 0;
      rootFrame = { id: nextFrameId++ };
      prompt = undefined;
      notice = "";
      publish();
    },
    /** Publish a status or failure without leaving the current screen. */
    tell(message) {
      notice = message;
      publish();
    },
    /** Default to Cancel before accepting a potentially destructive action. */
    confirm(heading, text, label, run) {
      nav.open(() =>
        screen(
          `confirm-${heading}`,
          heading,
          [
            row("取消", nav.close),
            row(label, () => {
              nav.close();
              run();
            }),
          ],
          [text],
          nav.close,
        ),
      );
    },
    /** Set an input prompt; a rejected value stays editable for retry. */
    ask(label, initial, submit) {
      /** @type {Prompt} Keep this record so an action can replace the prompt safely. */
      const input = {
        id: nextFrameId++,
        label,
        initial,
        submit(value) {
          if (prompt !== input) return;
          if (submit(value) !== false && prompt === input) prompt = undefined;
          publish();
        },
        cancel() {
          if (prompt !== input) return;
          prompt = undefined;
          notice = "";
          publish();
        },
      };
      prompt = input;
      notice = "";
      publish();
    },
  };

  /** Secondary campaign panels used from multiple screens. */
  const panels = createCampaignPanels(nav);
  /** Campaign save and transfer actions shared by both menus. */
  const saves = createSaveMenu(nav);
  /** Study preferences and progress are independent of the active campaign. */
  const study = createStudyMenu(nav);
  /** Scene actions and battle windows for the active campaign. */
  const adventure = createAdventure(nav, { craft: panels.craft, shop: panels.shop, leave });

  /** @param {Command} listener @returns {Command} Detach the observer and stop tracking if it was last. */
  function subscribe(listener) {
    listeners.add(listener);
    if (!unsubscribeCampaign) {
      noticeListeners.add(nav.tell);
      unsubscribeCampaign = campaign.subscribe(() => {
        if (!quietTick) publish();
      });
      clock = setInterval(() => {
        if (!Game.state) return;
        quietTick = Game.state.playSeconds % 60 !== 59;
        try {
          Game.tick();
        } catch (error) {
          nav.tell(`保存累计统计失败：${error.message}`);
        } finally {
          quietTick = false;
        }
      }, 1000);
      clock.unref();
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) stopTracking();
    };
  }

  /**
   * Checkpoint a safe campaign first; offer an explicit choice if writing it fails.
   * @param {Command} done
   */
  function checkpoint(done) {
    if (Game.state && Game.settings.autoSave && !Combat.active && Game.saveSlot("auto") === null) {
      nav.confirm("未能保存进度", "无法写入自动存档。继续将丢失未保存的进度。", "仍然离开", done);
      return;
    }
    done();
  }

  /** Return to the title after agreeing to leave and checkpointing if enabled. */
  function leave() {
    nav.confirm(
      "返回标题画面？",
      Game.settings.autoSave ? "当前进度会写入自动存档。" : "自动存档已关闭，未保存的进度会丢失。",
      "返回标题画面",
      () =>
        checkpoint(() => {
          Game.cancelAutosave();
          Game.state = null;
          nav.clear();
        }),
    );
  }

  /** Offer a safe exit from the title, campaign, or an active battle. */
  function requestQuit() {
    if (quitPending) return;
    /** Explain whether this session can checkpoint at the current point. */
    const message = !Game.state
      ? "关闭终端游戏。"
      : Combat.active
        ? "战斗中无法保存。退出会丢失未保存的进度。"
        : Game.settings.autoSave
          ? "当前进度会写入自动存档。"
          : "自动存档已关闭，未保存的进度会丢失。";
    /** Cancel only the exit confirmation; leave the active screen intact. */
    const cancel = () => {
      quitPending = false;
      nav.close();
    };
    quitPending = true;
    nav.open(() =>
      screen(
        "confirm-quit",
        "退出游戏？",
        [
          row("取消", cancel),
          row("退出", () => {
            cancel();
            checkpoint(() => {
              Game.cancelAutosave();
              stopTracking();
              quit();
            });
          }),
        ],
        [message],
        cancel,
      ),
    );
  }

  /** @template {keyof Settings} K @param {K} key @param {Settings[K]} value Persist a gameplay setting. */
  function setSetting(key, value) {
    /** Save before publishing the setting so a failed write never claims success. */
    const next = { ...Game.settings, [key]: value };
    Store.saveSettings(next);
    if (key === "autoSave" && !value) Game.cancelAutosave();
    Game.settings = next;
    nav.tell("已保存设置。");
  }

  /** Open the terminal-relevant settings and the explicit local-data reset. */
  function settings() {
    nav.open(() =>
      screen(
        "settings",
        "设置",
        [
          row(
            `自动存档：${Game.settings.autoSave ? "开启" : "关闭"}`,
            () => setSetting("autoSave", !Game.settings.autoSave),
            "在重要事件后自动保存",
          ),
          ...Object.entries(DATA.DIFFICULTY).map(([id, difficulty]) =>
            row(
              `${id === Game.settings.difficulty ? "✓ " : ""}难度：${difficulty.name}`,
              () => setSetting("difficulty", id),
              difficulty.hint,
            ),
          ),
          row("清除共享存档、终端统计和游戏设置", () =>
            nav.confirm(
              "清除共享存档、终端统计和游戏设置？",
              "将删除共享存档（含本地开发网页版所见存档）、终端累计统计和游戏设置。保留词库、错词本、学习进度和学习设置。浏览器本地存档和已导出的文件不受影响。",
              "确认清除",
              () => {
                Game.cancelAutosave();
                Store.clearAll();
                Game.state = null;
                Game.settings = Store.loadSettings();
                Game.meta = Store.loadMeta();
                nav.clear();
                nav.tell("已清除共享存档、终端统计和游戏设置。词库和学习数据已保留。");
              },
            ),
          ),
        ],
        ["难度变更将在下一场战斗生效。终端版不播放音乐、音效或战斗动画。"],
        nav.close,
      ),
    );
  }

  /** Open instructions that describe the rules and local save locations. */
  function help() {
    nav.open(() =>
      screen(
        "help",
        "玩法说明",
        [row("返回", nav.close)],
        [
          "↑↓ 或 j/k 移动，o 进入或打开，Enter 或 l 同样可用，Esc 或 h 返回。",
          "预习、单词列表、错词本和战斗中，选中单词按 p 发音，再按重播。听发音不消耗回合。",
          "Tab、左右方向键或数字键切栏。PgUp/PgDn 翻页，Home/End 跳到首尾。",
          "",
          "探索、狩猎和采集会耗费时间，可能触发事件或战斗。前往荒野时留意伏击。",
          "带有 ! 标记的人可以提供任务或正在等你；带 ? 的人可以接收已完成的任务。",
          "答题回合：选一个英文单词，再从四个中文释义中选一个。按 Esc 可重选单词，确认释义后立即结算。",
          "答对才会攻击、施放技能或防御。答错会失去这次行动，不扣技能能量，错词留到营地复习。",
          "普通攻击不耗能，职业技能消耗能量，防御可减半伤害并恢复能量。道具和逃跑无需答题，首领战无法逃跑。",
          "能扎营的地点可另选「营地复习」。看中文输入英文，Enter 提交，Esc 退出。拼写正确即可移出错词本。复习不耗时，也不会触发伏击。",
          "标题画面和战斗外的「菜单」都可管理词库。切换词库后，所有角色使用新词库；各词库分别记录进度。",
          "在「学习设置」中可开启错词优先，或设置连续答对几次算掌握。战斗答题和营地复习都计入，答错后重新计数。",
          "「查看全部单词」和「错词本」有多页时，按 Home 回到列表上方，选择翻页或跳至指定页。",
          "终端与本地开发网页版共享词库和学习数据。学习进度自动保存，不随战役存档导入、导出或清除。",
          "旅行前可在蛇杯酒馆休息、向商人买卖物品或前往锻炉与炼金台制作装备和消耗品。",
          "终端与本地开发网页版共用存档。若要与使用浏览器本地存档的网页版交换进度，请导出和导入 JSON 存档。",
        ],
        nav.close,
      ),
    );
  }

  /** Begin the prologue over a freshly initialized campaign. */
  function prologue() {
    /** Zero-based position in the prologue. */
    let page = 0;
    /** Close the prologue and guide the player toward the first task. */
    function done() {
      nav.close();
      nav.tell(
        `第一个任务：选择「旅行」，前往${DATA.locations.throne_room.name}寻找奥德里克宰相。`,
      );
    }
    nav.clear();
    nav.open(() =>
      screen(
        `prologue-${page}`,
        `序章 · 召见（${page + 1}/${DATA.prologue.length}）`,
        [
          row(page === DATA.prologue.length - 1 ? "进入埃瑟尔加德" : "继续", () => {
            page++;
            if (page >= DATA.prologue.length) done();
            else nav.tell("");
          }),
          row("跳过序章", done),
        ],
        [DATA.prologue[page]],
      ),
    );
  }

  /** Start and review a four-step character draft before touching the campaign. */
  function creation() {
    /** @type {CharacterChoice} Current draft, retained when navigating backward. */
    const choice = { name: "", race: "human", cls: "knight", background: "soldier" };
    /** Name each destination before the player advances. */
    const steps = ["名字与种族", "职业", "出身", "确认英雄"];
    /** One-based progress shown in the panel title. */
    let step = 1;

    /**
     * Keep the committed choice separate from the row the player is inspecting.
     * @param {'race' | 'cls' | 'background'} field
     * @param {{id: string, name: string, description: string, stats: Record<string, number>}} option
     * @param {string} detail Comparable benefit shown even on collapsed rows.
     * @returns {Row}
     */
    function optionRow(field, option, detail) {
      return {
        label: option.name,
        detail,
        choice: {
          selected: choice[field] === option.id,
          description: option.description,
          stats: attributeText(option.stats, true),
        },
        /** Commit only on activation, never on a cursor move. */
        run() {
          choice[field] = option.id;
          nav.tell("");
        },
      };
    }

    /** Enter a player name with the browser game's length and character restrictions. */
    function namePrompt() {
      nav.ask("英雄名字（2–20 个字符）", choice.name, (value) => {
        /** Trim and collapse repeated whitespace before validating. */
        const name = value.replace(/\s+/g, " ").trim();
        /** Validation message for a name the campaign cannot accept. */
        let error;
        if (!name) error = "请为你的英雄取个名字。";
        else if (name.length < 2 || name.length > 20) error = "名字需要 2–20 个字符。";
        else if (/[<>&"\p{Cc}]/u.test(name)) error = '名字不能包含 < > & " 或控制字符。';
        if (error) {
          nav.tell(error);
          return false;
        }
        choice.name = name;
        nav.tell("");
      });
    }

    /** Return one step, or discard the draft without writing a save. */
    function back() {
      if (step === 1) nav.close();
      else {
        step--;
        nav.tell("");
      }
    }

    /** Start this campaign only after agreeing to replace the mandatory initial autosave. */
    function begin() {
      saves.overwrite("auto", "创建新英雄会将初始进度写入自动存档；手动存档不会改变。", () => {
        Game.newGame(choice);
        /** Preserve the startup save or first quest announcement through the transition. */
        const startupNotice = notice;
        prologue();
        if (startupNotice) nav.tell(startupNotice);
      });
    }

    nav.open(() => {
      /** @type {Row[]} Draft actions on the current wizard step. */
      let rows;
      /** @type {string[] | undefined} Review the actual draft before starting. */
      let lines;
      /** Current authored race, class, background, and a rule-generated preview. */
      const race = DATA.races[choice.race];
      const cls = DATA.classes[choice.cls];
      const bg = DATA.backgrounds[choice.background];
      const hero = Hero.create(choice);
      hero.equipment.weapon = cls.start.weapon;
      hero.equipment.head = cls.start.head ?? null;
      hero.equipment.chest = cls.start.chest ?? null;
      if (step === 1) {
        rows = [
          row("英雄名字", namePrompt, choice.name || "按 Enter 输入，或在下方随机取名"),
          row("随机取名", () => {
            choice.name = Util.pick(randomNames);
            nav.tell("");
          }),
          ...Object.values(DATA.races).map((option) =>
            optionRow("race", option, `${option.trait.name} · ${option.trait.text}`),
          ),
        ];
        rows[2].heading = "种族与天赋";
      } else if (step === 2) {
        rows = Object.values(DATA.classes).map((option) =>
          optionRow(
            "cls",
            option,
            `${option.ability.name} · ${option.ability.cost} 能量 · ${option.ability.text}`,
          ),
        );
        rows[0].heading = "职业与技能";
      } else if (step === 3) {
        rows = Object.values(DATA.backgrounds).map((option) =>
          optionRow(
            "background",
            option,
            `${option.gold} 金币 · ${option.perk.name} · ${option.perk.text}`,
          ),
        );
        rows[0].heading = "出身与初始资源";
      } else {
        lines = [
          `${choice.name} · ${race.name}${cls.name} · ${bg.name}`,
          `${race.trait.name}：${race.trait.text}`,
          `${bg.perk.name}：${bg.perk.text}`,
          `${cls.ability.name}：${cls.ability.text}`,
          `初始装备：${Object.values(hero.equipment)
            .filter(Boolean)
            .map((id) => DATA.items[id].name)
            .join("、")}`,
        ];
        rows = [row("踏上旅程", begin)];
      }
      if (step < steps.length)
        rows.push(
          row(`下一步：${steps[step]}`, () => {
            if (step === 1 && !choice.name) return namePrompt();
            step++;
            nav.tell("");
          }),
        );
      rows.push(row(step === 1 ? "取消创建" : "上一步", back));
      /** @type {Panel} Live preview calculated with the same hero rules as the campaign. */
      const preview = {
        id: "hero-preview",
        title: "英雄预览",
        emblem: hero.cls,
        lines: [
          choice.name || "无名英雄",
          `${race.name} · ${cls.name} · ${bg.name}`,
          `生命 ${Hero.maxHp(hero)} · 能量 ${Hero.maxEnergy(hero)}`,
          `护甲 ${Hero.armor(hero)} · 金币 ${hero.gold}`,
          `每级可分配 ${DATA.POINTS_PER_LEVEL} 点属性点。`,
        ],
        table: attributeTable,
        rows: attributeRows(hero.attrs, Hero.attrs(hero)),
      };
      return {
        key: `creation-${step}`,
        back,
        panels: [
          {
            id: "creation",
            title: `创建英雄 · ${step}/${steps.length} ${steps[step - 1]}`,
            lines,
            rows,
          },
          preview,
        ],
      };
    });
  }

  /** @param {boolean} [includeSave] @returns {Row[]} Group local slots and exchange actions. */
  function saveRows(includeSave = false) {
    /** @type {Row[]} The title has no active campaign to save. */
    const rows = [
      { label: "读取存档", icon: "load", run: () => saves.open("load") },
      { label: "导入 JSON 存档", icon: "import", run: () => saves.open("import") },
      { label: "导出 JSON 存档", icon: "export", run: () => saves.open("export") },
    ];
    if (includeSave)
      rows.unshift({ label: "保存游戏", icon: "save", run: () => saves.open("save") });
    rows[0].heading = "存档";
    return rows;
  }

  /** @returns {Row[]} Campaign menu commands, accessible from the sidebar or pause. */
  function menuRows() {
    return [
      { label: "世界地图", run: adventure.map, icon: "map" },
      { label: "背包", run: panels.inventory, icon: "backpack" },
      { label: "角色", run: panels.character, icon: "character" },
      { label: "任务日志", run: panels.journal, icon: "quests" },
      { label: "制作", run: panels.craft, icon: "forge" },
      ...saveRows(true),
      ...study.rows(),
      { label: "设置", run: settings, heading: "系统", icon: "settings" },
      { label: "玩法说明", run: help, icon: "help" },
      { label: "返回标题画面", run: leave, icon: "home" },
      { label: "退出游戏", run: requestQuit, icon: "quit" },
    ];
  }

  /** Open the in-game menu without changing world time or campaign state. */
  function pause() {
    nav.open(() =>
      screen(
        "pause",
        "暂停菜单",
        [{ label: "继续游戏", icon: "play", run: nav.close }, ...menuRows()],
        undefined,
        nav.close,
      ),
    );
  }

  /** @returns {Screen} Root panel set when a campaign is active. */
  function campaignView() {
    return {
      key: `campaign-${Game.state.world.location}`,
      back: pause,
      panels: [
        panels.hero(),
        adventure.scene(),
        panels.tracker(),
        panels.chronicle(),
        { id: "menu", title: "菜单", rows: menuRows() },
      ],
    };
  }

  /** @returns {Screen} Title commands with the newest readable save and lifetime totals. */
  function titleView() {
    /** Latest save, if present. */
    const latest = Store.latest();
    return screen(
      "title",
      "标题画面",
      [
        {
          label: "继续游戏",
          icon: "play",
          run: latest ? () => saves.load(latest.slot) : undefined,
          detail: latest ? saveSummary(latest.record) : "还没有存档",
          disabled: !latest,
        },
        { label: "新游戏", run: creation, detail: "创建英雄，开始新的旅程", icon: "newHero" },
        ...saveRows(),
        ...study.rows(),
        { label: "累计成就", run: panels.achievements, heading: "更多", icon: "trophy" },
        { label: "设置", run: settings, icon: "settings" },
        { label: "玩法说明", run: help, icon: "help" },
        { label: "退出游戏", run: requestQuit, icon: "quit" },
      ],
      [
        "埃瑟尔加德王国的命运，由你决定。",
        `累计游玩 ${Math.floor(Game.meta.playSeconds / 60)} 分钟 · 任务 ${Game.meta.quests} · 成就 ${Achievements.count()}/${Object.keys(DATA.achievements).length}`,
      ],
    );
  }

  /** @returns {View} Build the current view without advancing rules or reading terminal input. */
  function getView() {
    /** The active window replaces root panels while open. */
    const active = windows.at(-1);
    /** Current campaign state used for the shared HUD label. */
    const state = Game.state;
    return {
      title,
      status: state
        ? [
            { text: World.location().name, icon: locationIcons[state.world.location] },
            { text: clockText(state.world.time), icon: "clock" },
            { text: World.clock().period, icon: World.isNight() ? "moon" : "sun" },
            { text: `${state.hero.gold} 金币`, icon: "gold" },
          ]
        : [{ text: "埃瑟尔加德传奇" }],
      ...(active ? active.build() : state ? campaignView() : titleView()),
      frame: active ?? rootFrame,
      modal: !!active,
      prompt,
      notice: notice || undefined,
    };
  }

  return { getView, subscribe, requestQuit };
}
