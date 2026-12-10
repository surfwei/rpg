/* =============================================================================
   Medieval Quest - game content
   Every race, class, background, location, NPC, item, enemy, quest and recipe
   lives here as plain data. The rules that act on it are in system.js.
   ============================================================================= */
/** Content tables for a complete campaign, keyed by their stable gameplay IDs. */
export const DATA = {};

/* ---------------------------------------------------------------------------
   Core tables
   --------------------------------------------------------------------------- */

/** Display names, abbreviations, and explanations for the hero's attributes. */
DATA.STATS = {
  str: { name: "力量", short: "力量", hint: "影响近战伤害及穿戴重甲的能力。" },
  dex: { name: "敏捷", short: "敏捷", hint: "影响弓与匕首的伤害、命中、闪避和暴击。" },
  con: { name: "体质", short: "体质", hint: "影响生命上限。" },
  int: { name: "智力", short: "智力", hint: "提高法杖与法术的伤害，以及能量上限。" },
  cha: { name: "魅力", short: "魅力", hint: "能获得更优惠的价格，也更容易说服别人。" },
};

/** @type {number[]} Cumulative XP thresholds, indexed by level minus one. */
DATA.LEVEL_XP = [0, 80, 200, 380, 600, 880, 1220, 1620, 2100, 2700];
/** Maximum character level supported by the progression table. */
DATA.MAX_LEVEL = DATA.LEVEL_XP.length;
/** Attribute points awarded each time the hero levels up. */
DATA.POINTS_PER_LEVEL = 2;
/** Starting value before race, class, and background modifiers. */
DATA.BASE_ATTRIBUTE = 8;
/** Starting time in minutes since the beginning of day one. */
DATA.START_TIME = 8 * 60; // Day 1, 08:00 (minutes since the start of day 1)

/** Display metadata for the slots that can hold equipped items. */
DATA.EQUIPMENT_SLOTS = {
  weapon: { name: "武器", icon: "⚔️" },
  head: { name: "头部", icon: "⛑️" },
  chest: { name: "躯干", icon: "🛡️" },
  trinket: { name: "饰品", icon: "💍" },
};

/** Enemy health and damage multipliers for each difficulty. */
DATA.DIFFICULTY = {
  easy: {
    name: "轻松",
    enemyDamage: 0.75,
    enemyHealth: 0.85,
    hint: "敌人造成的伤害较低，适合轻松体验剧情。",
  },
  normal: { name: "冒险者", enemyDamage: 1, enemyHealth: 1, hint: "标准游戏体验。" },
  hard: { name: "老兵", enemyDamage: 1.25, enemyHealth: 1.15, hint: "敌人伤害更高，也更难打倒。" },
};

/** Display names and icons for factions tracked by the reputation system. */
DATA.FACTIONS = {
  the_crown: {
    name: "王室",
    icon: "👑",
    description: "以年幼继承人的名义治理埃瑟尔加德的摄政当局。",
  },
  merchants_guild: {
    name: "商人公会",
    icon: "⚖️",
    description: "这群商人让商路畅通、货摊不空、钱柜满当。朋友买东西更便宜。",
  },
  common_folk: {
    name: "平民",
    icon: "🌾",
    description: "农夫、士兵和城里的百姓。他们记得谁曾伸出援手。",
  },
};

/* ---------------------------------------------------------------------------
   Character creation: races, classes, backgrounds
   --------------------------------------------------------------------------- */

/** Playable races and their starting attribute and passive modifiers. */
DATA.races = {
  human: {
    id: "human",
    name: "人类",
    icon: "🧑",
    description: "王国的居民善于适应、雄心勃勃，学起东西比其他种族都快。",
    stats: { str: 1, dex: 1, con: 1, int: 1, cha: 1 },
    trait: { name: "善于学习", text: "获得的经验提高 10%。" },
    mods: { xpMult: 0.1 },
  },
  elf: {
    id: "elf",
    name: "精灵",
    icon: "🧝",
    description: "来自古老森林的优雅旅人，目光敏锐，从不放过一点细节。",
    stats: { dex: 3, int: 1, cha: 1 },
    trait: { name: "敏锐目光", text: "暴击率 +6%。" },
    mods: { crit: 0.06 },
  },
  dwarf: {
    id: "dwarf",
    name: "矮人",
    icon: "🧔",
    description: "敦实的山民。据说他们的骨头比他们开凿的山还要古老。",
    stats: { con: 3, str: 2 },
    trait: { name: "岩石血脉", text: "护甲恒定 +2。" },
    mods: { armor: 2 },
  },
  orc: {
    id: "orc",
    name: "兽人",
    icon: "💪",
    description: "来自北方部族的战士，力量令人生畏，重视荣誉也让他们赢得敬重。",
    stats: { str: 4, con: 2, int: -1 },
    trait: { name: "嗜血狂怒", text: "生命低于 40% 时，造成的伤害提高 25%。" },
    mods: { rage: 0.25 },
  },
};

/** Playable classes, their combat abilities, and their starting equipment. */
DATA.classes = {
  knight: {
    id: "knight",
    name: "骑士",
    icon: "🛡️",
    description: "披甲上阵，寸步不让。骑士靠站稳脚跟、以重击压倒敌人取胜。",
    stats: { str: 4, con: 3, dex: 1 },
    hp: 8,
    energy: 10,
    primary: "str",
    ability: {
      id: "shield_bash",
      name: "盾击",
      icon: "🛡️",
      cost: 4,
      text: "必定命中，造成 120% 武器伤害，并使敌人眩晕一回合。",
    },
    start: { weapon: "arming_sword", chest: "padded_gambeson", items: [["healing_potion", 1]] },
  },
  ranger: {
    id: "ranger",
    name: "游侠",
    icon: "🏹",
    description: "荒野中的猎手，擅长远距离出击，箭无虚发。",
    stats: { dex: 4, con: 2, str: 1, int: 1 },
    hp: 4,
    energy: 10,
    primary: "dex",
    ability: {
      id: "aimed_shot",
      name: "瞄准射击",
      icon: "🎯",
      cost: 4,
      text: "沉着瞄准，必定命中，造成 170% 武器伤害，且大幅提高暴击率。",
    },
    start: {
      weapon: "hunting_bow",
      head: "leather_cap",
      items: [
        ["healing_potion", 1],
        ["bread", 2],
      ],
    },
  },
  arcanist: {
    id: "arcanist",
    name: "奥术师",
    icon: "🔮",
    description: "研习禁忌之火与低语咒文的学者。体魄脆弱，法术却能无视护甲。",
    stats: { int: 5, cha: 1, con: 1, dex: 1 },
    hp: 0,
    energy: 14,
    primary: "int",
    ability: {
      id: "firebolt",
      name: "火焰箭",
      icon: "🔥",
      cost: 5,
      text: "掷出无视护甲的火焰，并点燃目标。",
    },
    start: {
      weapon: "oak_staff",
      chest: "scholars_robe",
      items: [
        ["energy_tonic", 1],
        ["healing_potion", 1],
      ],
    },
  },
  rogue: {
    id: "rogue",
    name: "潜行者",
    icon: "🗡️",
    description: "靠速度、机智和旁人看不到的破绽谋生的扒手兼决斗者。",
    stats: { dex: 4, cha: 2, str: 1, int: 1 },
    hp: 2,
    energy: 10,
    primary: "dex",
    ability: {
      id: "backstab",
      name: "背刺",
      icon: "🩸",
      cost: 4,
      text: "造成 190% 武器伤害并使目标流血。对眩晕的敌人更致命。",
    },
    start: {
      weapon: "plain_dagger",
      chest: "dark_leathers",
      items: [
        ["healing_potion", 1],
        ["smoke_bomb", 1],
      ],
    },
  },
};

/** Playable backgrounds, their modifiers, and their starting supplies. */
DATA.backgrounds = {
  soldier: {
    id: "soldier",
    name: "沙场老兵",
    icon: "🎖️",
    description: "凛冬之战中，你曾持长矛为王室效力，也练就了一身挨打的本事。",
    stats: { str: 1, con: 2 },
    gold: 30,
    perk: { name: "久经操练", text: "护甲恒定 +1。" },
    mods: { armor: 1 },
    items: [["bread", 2]],
  },
  scholar: {
    id: "scholar",
    name: "游学学者",
    icon: "📜",
    description: "你曾在东方的大图书馆求学，后来在好奇心的驱使下踏上旅途。",
    stats: { int: 2, cha: 1 },
    gold: 40,
    perk: { name: "底蕴深厚", text: "能量上限 +3。" },
    mods: { energy: 3 },
    items: [["energy_tonic", 1]],
  },
  outlaw: {
    id: "outlaw",
    name: "改过的亡命徒",
    icon: "🪙",
    description: "你曾跟一伙路匪混过，到现在还知道谁的口袋最好下手。",
    stats: { dex: 2, cha: 1 },
    gold: 25,
    perk: { name: "手脚轻巧", text: "战利品中的金币 +30%，暴击率 +3%。" },
    mods: { goldMult: 0.3, crit: 0.03 },
    items: [["smoke_bomb", 1]],
  },
  merchant: {
    id: "merchant",
    name: "商人继承人",
    icon: "💰",
    description: "你伴着账簿和商队长大。家产没了，讨价还价的本事倒还在。",
    stats: { cha: 2, int: 1 },
    gold: 90,
    perk: { name: "巧舌如簧", text: "在所有商店享受 10% 的价格优惠。" },
    mods: { discount: 0.1 },
    items: [["healing_potion", 1]],
  },
};

/* ---------------------------------------------------------------------------
   Items
   --------------------------------------------------------------------------- */

/**
 * @typedef {object} Item
 * @property {string} id Stable inventory and save key.
 * @property {string} name
 * @property {string} type
 * @property {string} icon
 * @property {string} desc
 * @property {string} rarity
 * @property {number} value
 * @property {string} [image]
 * @property {string} [slot]
 * @property {string} [scale] Attribute used to roll weapon damage.
 * @property {[number, number]} [damage]
 * @property {number} [armor]
 * @property {Record<string, number>} [req]
 * @property {Record<string, number>} [bonus]
 * @property {{heal?: number, energy?: number, damage?: [number, number], status?: string, escape?: boolean}} [effect]
 * @property {boolean} [combatOnly]
 */

/** Build the item catalog, applying the common defaults to every entry. */
function defineItems() {
  /** @type {Record<string, Item>} Catalog of items by stable ID. */
  const items = {};
  /**
   * Register one item, overriding the common defaults with its own properties.
   * @param {string} id
   * @param {Omit<Item, 'id' | 'rarity' | 'value'> & Partial<Pick<Item, 'rarity' | 'value'>>} data
   */
  const add = (id, data) => {
    items[id] = Object.assign({ id, rarity: "common", value: 0 }, data);
  };

  // Weapons
  add("plain_dagger", {
    name: "普通匕首",
    type: "weapon",
    icon: "🗡️",
    damage: [3, 6],
    scale: "dex",
    value: 20,
    desc: "一把重心匀称的短刀，皮革握柄已经磨损。",
  });
  add("hunting_bow", {
    name: "猎弓",
    type: "weapon",
    icon: "🏹",
    damage: [4, 8],
    scale: "dex",
    value: 70,
    desc: "一张紫杉弓，弓弦用上过蜡的兽筋制成。",
  });
  add("oak_staff", {
    name: "橡木法杖",
    type: "weapon",
    icon: "🪄",
    damage: [3, 6],
    scale: "int",
    value: 40,
    desc: "用风干的橡木制成，握在手中会发出轻微的嗡鸣。",
  });
  add("arming_sword", {
    name: "士兵佩剑",
    type: "weapon",
    image: "images/items/arming-sword.jpg",
    icon: "⚔️",
    damage: [4, 8],
    scale: "str",
    value: 60,
    desc: "朴实可靠的钢剑。战场上的胜利，往往靠的就是这样不起眼的剑。",
  });
  add("iron_sword", {
    name: "铁剑",
    type: "weapon",
    icon: "⚔️",
    damage: [5, 9],
    scale: "str",
    value: 85,
    rarity: "uncommon",
    desc: "在铁砧上锻打而成的一把结实利刃。",
  });
  add("battle_axe", {
    name: "战斧",
    type: "weapon",
    image: "images/items/battle-axe.jpg",
    icon: "🪓",
    damage: [8, 13],
    scale: "str",
    value: 190,
    rarity: "uncommon",
    req: { str: 13 },
    desc: "沉重的单刃斧，一斧下去入肉三分。",
  });
  add("steel_longsword", {
    name: "钢制长剑",
    type: "weapon",
    image: "images/items/steel-longsword.jpg",
    icon: "⚔️",
    damage: [7, 12],
    scale: "str",
    value: 220,
    rarity: "uncommon",
    req: { str: 12 },
    desc: "修长笔直的剑身，配有金色的剑首。",
  });
  add("yew_longbow", {
    name: "紫杉长弓",
    type: "weapon",
    icon: "🏹",
    damage: [6, 11],
    scale: "dex",
    value: 180,
    rarity: "uncommon",
    req: { dex: 12 },
    desc: "有一人高，耐心却抵得过两个人。",
  });
  add("ember_staff", {
    name: "余烬法杖",
    type: "weapon",
    icon: "🔥",
    damage: [5, 9],
    scale: "int",
    value: 200,
    rarity: "uncommon",
    req: { int: 12 },
    desc: "杖头泛着幽光，像藏在灰烬下的炭火。",
  });
  add("sapphire_blade", {
    name: "蓝宝石柄首剑",
    type: "weapon",
    image: "images/items/sapphire-blade.jpg",
    icon: "⚔️",
    damage: [9, 15],
    scale: "str",
    value: 480,
    rarity: "rare",
    req: { str: 11 },
    bonus: { cha: 1 },
    desc: "橡谷领主的传家宝。柄首的蓝宝石触手冰凉。",
  });

  // Armour
  add("leather_cap", {
    name: "皮帽",
    type: "armor",
    slot: "head",
    icon: "🎩",
    armor: 1,
    value: 20,
    desc: "用煮制硬化的皮革做成，缝了两遍。",
  });
  add("steel_sallet", {
    name: "钢制萨莱盔",
    type: "armor",
    slot: "head",
    image: "images/items/steel-sallet.jpg",
    icon: "⛑️",
    armor: 3,
    value: 90,
    rarity: "uncommon",
    desc: "一顶抛光的钢盔，内衬皮革。",
  });
  add("padded_gambeson", {
    name: "绗缝软甲",
    type: "armor",
    slot: "chest",
    icon: "🧥",
    armor: 2,
    value: 35,
    desc: "多层亚麻布缝在一起，能缓冲打击。",
  });
  add("scholars_robe", {
    name: "学者长袍",
    type: "armor",
    slot: "chest",
    icon: "👘",
    armor: 1,
    bonus: { int: 1 },
    value: 40,
    desc: "沾着墨迹的羊毛袍，上面绣着细小的符文。",
  });
  add("dark_leathers", {
    name: "暗色皮衣",
    type: "armor",
    slot: "chest",
    icon: "🥋",
    armor: 2,
    bonus: { dex: 1 },
    value: 55,
    desc: "柔软的深色皮革，穿着行动时悄无声息。",
  });
  add("leather_armor", {
    name: "皮甲",
    type: "armor",
    slot: "chest",
    icon: "🧥",
    armor: 3,
    value: 70,
    desc: "亚麻衫外覆着一层硬化皮片。",
  });
  add("chainmail_hauberk", {
    name: "锁子甲",
    type: "armor",
    slot: "chest",
    icon: "⛓️",
    armor: 5,
    value: 150,
    rarity: "uncommon",
    req: { str: 11 },
    desc: "用几千枚铆接铁环织成，虽沉重，却能挡下刀剑。",
  });
  add("steel_cuirass", {
    name: "钢制胸甲",
    type: "armor",
    slot: "chest",
    image: "images/items/steel-cuirass.jpg",
    icon: "🛡️",
    armor: 8,
    value: 260,
    rarity: "uncommon",
    req: { con: 12 },
    desc: "折锻钢制成的胸甲，配有活动式护肩。",
  });
  add("crimson_cuirass", {
    name: "赤鹰胸甲",
    type: "armor",
    slot: "chest",
    image: "images/items/crimson-cuirass.jpg",
    icon: "🦅",
    armor: 10,
    bonus: { cha: 1 },
    value: 450,
    rarity: "rare",
    req: { con: 12 },
    desc: "王家卫队的仪仗胸甲，绯红罩衣上缀着一只镀金雄鹰。",
  });

  // Trinkets
  add("wolf_tooth_charm", {
    name: "狼牙护符",
    type: "trinket",
    slot: "trinket",
    icon: "🦷",
    bonus: { dex: 1 },
    value: 45,
    rarity: "uncommon",
    desc: "皮绳上挂着一枚狼牙。猎人们信誓旦旦地说，它能让人反应更快。",
  });
  add("bear_claw_amulet", {
    name: "熊爪护符",
    type: "trinket",
    slot: "trinket",
    icon: "🐾",
    bonus: { str: 2 },
    value: 120,
    rarity: "uncommon",
    desc: "雕成熊爪形的骨饰，经许多人摩挲，已十分光滑。",
  });
  add("amulet_of_vigor", {
    name: "活力护符",
    type: "trinket",
    slot: "trinket",
    icon: "❤️",
    bonus: { con: 2 },
    value: 120,
    rarity: "uncommon",
    desc: "一块温热的红石，仿佛随着你的脉搏跳动。",
  });
  add("scholars_pendant", {
    name: "学者吊坠",
    type: "trinket",
    slot: "trinket",
    icon: "🔷",
    bonus: { int: 2 },
    value: 120,
    rarity: "uncommon",
    desc: "一片能使思路更清晰的水晶透镜。",
  });
  add("crown_signet", {
    name: "摄政印戒",
    type: "trinket",
    slot: "trinket",
    icon: "💍",
    bonus: { cha: 2, con: 1 },
    value: 300,
    rarity: "rare",
    desc: "刻有王室雄鹿徽记的戒指。戴上它，许多原本紧闭的门都会为你敞开。",
  });

  // Consumables
  add("bread", {
    name: "面包",
    type: "consumable",
    icon: "🍞",
    effect: { heal: 8 },
    value: 3,
    desc: "粗粮烤成，新鲜又顶饱。恢复 8 点生命。",
  });
  add("ale", {
    name: "一杯麦酒",
    type: "consumable",
    icon: "🍺",
    effect: { heal: 6, energy: 2 },
    value: 4,
    desc: "恢复 6 点生命和 2 点能量。",
  });
  add("hearty_stew", {
    name: "丰盛炖肉",
    type: "consumable",
    icon: "🍲",
    effect: { heal: 25 },
    value: 10,
    desc: "玛尔塔拿手的炖羊肉。恢复 25 点生命。",
  });
  add("healing_potion", {
    name: "治疗药水",
    type: "consumable",
    icon: "🧪",
    effect: { heal: 40 },
    value: 25,
    rarity: "uncommon",
    desc: "能使伤口愈合的红色药剂。恢复 40 点生命。",
  });
  add("greater_healing_potion", {
    name: "强效治疗药水",
    type: "consumable",
    icon: "⚗️",
    effect: { heal: 90 },
    value: 70,
    rarity: "rare",
    desc: "浓稠而泛着微光的药水。恢复 90 点生命。",
  });
  add("energy_tonic", {
    name: "能量补剂",
    type: "consumable",
    icon: "💧",
    effect: { energy: 8 },
    value: 30,
    rarity: "uncommon",
    desc: "一剂苦涩的蓝色补剂。恢复 8 点能量。",
  });
  add("fire_flask", {
    name: "燃烧瓶",
    type: "consumable",
    icon: "🔥",
    effect: { damage: [14, 22], status: "burn" },
    combatOnly: true,
    value: 35,
    rarity: "uncommon",
    desc: "陶瓶里装着树脂和烈酒。造成 14～22 点伤害，并点燃目标。",
  });
  add("venom_flask", {
    name: "毒液瓶",
    type: "consumable",
    icon: "☠️",
    effect: { damage: [8, 12], status: "poison" },
    combatOnly: true,
    value: 40,
    rarity: "uncommon",
    desc: "瓶中装有密封的蜘蛛毒液。造成 8～12 点伤害，并使目标中毒。",
  });
  add("smoke_bomb", {
    name: "烟雾弹",
    type: "consumable",
    icon: "💨",
    effect: { escape: true },
    combatOnly: true,
    value: 40,
    rarity: "uncommon",
    desc: "除了首领战，能让你从任何战斗中顺利脱身。",
  });

  // Materials
  add("iron_ore", {
    name: "铁矿石",
    type: "material",
    icon: "🪨",
    value: 6,
    desc: "锈红的矿块，随时可以送进熔炉。",
  });
  add("leather_strips", {
    name: "皮革条",
    type: "material",
    icon: "🟤",
    value: 5,
    desc: "鞣好的皮革裁成条，可直接缝缀。",
  });
  add("healing_herb", {
    name: "疗伤草药",
    type: "material",
    icon: "🌿",
    value: 6,
    desc: "银色叶片散发着清冽的气味。",
  });
  add("empty_vial", {
    name: "空药瓶",
    type: "material",
    icon: "🫙",
    value: 3,
    desc: "带塞的小玻璃瓶。",
  });
  add("pine_resin", {
    name: "松脂",
    type: "material",
    icon: "🍯",
    value: 4,
    desc: "金黄黏稠，极易燃烧。",
  });
  add("wolf_pelt", {
    name: "狼皮",
    type: "material",
    icon: "🐺",
    value: 12,
    desc: "一张厚实的灰色毛皮。",
  });
  add("venom_sac", {
    name: "毒囊",
    type: "material",
    icon: "🟢",
    value: 15,
    desc: "灌满蜘蛛毒液，鼓胀而沉重。",
  });
  add("bone_dust", {
    name: "墓骨粉",
    type: "material",
    icon: "🦴",
    value: 8,
    desc: "用古老骸骨磨成的灰色细粉。",
  });

  // Trade goods
  add("tarnished_locket", {
    name: "失去光泽的挂坠盒",
    type: "junk",
    icon: "📿",
    value: 30,
    desc: "里面的画像早已褪色，认不出画的是谁。",
  });
  add("silver_buckle", {
    name: "银带扣",
    type: "junk",
    icon: "🔘",
    value: 35,
    desc: "从军官的腰带上割下来的。",
  });
  add("jeweled_goblet", {
    name: "镶宝石的高脚杯",
    type: "junk",
    icon: "🏆",
    value: 60,
    rarity: "uncommon",
    desc: "贵族饮酒用的杯子，虽然磕瘪了一块，依然光彩夺目。",
  });

  // Quest items
  add("dog_tag", {
    name: "士兵铭牌",
    type: "quest",
    icon: "🏷️",
    value: 0,
    desc: "第九连阵亡士兵留下的冲压锡牌。",
  });
  add("bandit_ledger", {
    name: "瓦里克队长的账簿",
    type: "quest",
    icon: "📒",
    value: 0,
    rarity: "uncommon",
    desc: "一本油腻腻的账簿，记着每批赃货和每个买家的名字。",
  });
  add("oakvale_seal", {
    name: "橡谷印玺",
    type: "quest",
    icon: "🔱",
    value: 0,
    rarity: "rare",
    desc: "沉重的青铜印玺上刻着一棵橡树和三颗星。它低低嗡鸣，仿佛其中有一股力量在静候时机。",
  });

  DATA.items = items;
}

defineItems();

/* ---------------------------------------------------------------------------
   Recipes
   --------------------------------------------------------------------------- */

/** Display metadata for crafting station types. */
DATA.STATIONS = {
  forge: { name: "锻炉", icon: "🔨" },
  alchemy: { name: "炼金台", icon: "⚗️" },
};

/** Crafting recipes with their station, ingredients, and output item IDs. */
DATA.recipes = {
  iron_sword: {
    id: "iron_sword",
    result: "iron_sword",
    station: "forge",
    materials: { iron_ore: 4, leather_strips: 2 },
  },
  leather_armor: {
    id: "leather_armor",
    result: "leather_armor",
    station: "forge",
    materials: { leather_strips: 6, wolf_pelt: 2 },
  },
  steel_cuirass: {
    id: "steel_cuirass",
    result: "steel_cuirass",
    station: "forge",
    materials: { iron_ore: 12, leather_strips: 4 },
  },
  healing_potion: {
    id: "healing_potion",
    result: "healing_potion",
    station: "alchemy",
    materials: { healing_herb: 3, empty_vial: 1 },
  },
  greater_healing_potion: {
    id: "greater_healing_potion",
    result: "greater_healing_potion",
    station: "alchemy",
    materials: { healing_herb: 5, healing_potion: 1 },
  },
  fire_flask: {
    id: "fire_flask",
    result: "fire_flask",
    station: "alchemy",
    materials: { empty_vial: 1, pine_resin: 3 },
  },
  venom_flask: {
    id: "venom_flask",
    result: "venom_flask",
    station: "alchemy",
    materials: { empty_vial: 1, venom_sac: 1 },
  },
  smoke_bomb: {
    id: "smoke_bomb",
    result: "smoke_bomb",
    station: "alchemy",
    materials: { pine_resin: 2, bone_dust: 1 },
  },
};

/* ---------------------------------------------------------------------------
   Enemies
   --------------------------------------------------------------------------- */

/** Enemy definitions, including combat stats, abilities, and loot tables. */
DATA.enemies = {
  wolf: {
    id: "wolf",
    name: "灰狼",
    icon: "🐺",
    hp: 42,
    damage: [4, 8],
    armor: 0,
    dex: 12,
    xp: 24,
    gold: [0, 2],
    intro: "一头灰狼从灌木丛中悄悄钻出，龇起了牙。",
    abilities: [
      { name: "凶狠撕咬", chance: 0.25, mult: 1.2, status: { id: "bleed", turns: 3, dmg: 2 } },
    ],
    loot: [
      { item: "wolf_pelt", chance: 0.7 },
      { item: "wolf_tooth_charm", chance: 0.05 },
    ],
  },
  dire_wolf: {
    id: "dire_wolf",
    name: "恐狼",
    icon: "🐺",
    hp: 72,
    damage: [6, 10],
    armor: 1,
    dex: 11,
    xp: 48,
    gold: [0, 4],
    intro: "一头小马般大的狼悄步踏入林间空地，双眼透着琥珀色的光。",
    abilities: [
      { name: "裂肉之咬", chance: 0.3, mult: 1.3, status: { id: "bleed", turns: 3, dmg: 3 } },
    ],
    loot: [
      { item: "wolf_pelt", chance: 1, qty: [1, 2] },
      { item: "wolf_tooth_charm", chance: 0.15 },
    ],
  },
  giant_spider: {
    id: "giant_spider",
    name: "巨型蜘蛛",
    icon: "🕷️",
    hp: 54,
    damage: [5, 9],
    armor: 0,
    dex: 13,
    xp: 40,
    gold: [0, 0],
    intro: "一个庞然大物顺着蛛丝从枝头垂下，八只眼睛闪闪发亮。",
    abilities: [
      { name: "毒牙撕咬", chance: 0.4, mult: 1, status: { id: "poison", turns: 3, dmg: 3 } },
    ],
    loot: [
      { item: "venom_sac", chance: 0.65 },
      { item: "empty_vial", chance: 0.2 },
    ],
  },
  cutthroat: {
    id: "cutthroat",
    name: "匪徒刀手",
    icon: "🔪",
    hp: 62,
    damage: [6, 10],
    armor: 2,
    dex: 10,
    xp: 40,
    gold: [6, 16],
    intro: "“朋友，要钱还是要命？”匪徒冷笑着抽出一把带缺口的刀。",
    abilities: [{ name: "下三滥手段", chance: 0.2, mult: 0.8, status: { id: "stun", turns: 1 } }],
    loot: [
      { item: "silver_buckle", chance: 0.12 },
      { item: "healing_potion", chance: 0.12 },
      { item: "leather_strips", chance: 0.3 },
    ],
  },
  bandit_archer: {
    id: "bandit_archer",
    name: "匪帮弓箭手",
    icon: "🏹",
    hp: 48,
    damage: [6, 11],
    armor: 1,
    dex: 14,
    xp: 40,
    gold: [6, 16],
    intro: "一支箭噗地扎进你脚边的土里。弓箭手伸手去摸下一支。",
    abilities: [
      { name: "钉刺射击", chance: 0.25, mult: 1.1, status: { id: "bleed", turns: 2, dmg: 2 } },
    ],
    loot: [
      { item: "leather_strips", chance: 0.4 },
      { item: "healing_potion", chance: 0.1 },
    ],
  },
  bandit_captain: {
    id: "bandit_captain",
    name: "瓦里克队长",
    icon: "🏴",
    hp: 150,
    damage: [10, 16],
    armor: 5,
    dex: 10,
    xp: 200,
    gold: [60, 90],
    boss: true,
    intro: "瓦里克队长从椅子上站起来。他身材魁梧，满身伤疤，手里还握着一把砍刀。“你就该待在城里。”",
    abilities: [
      { name: "蛮力劈砍", chance: 0.3, mult: 1.5 },
      { name: "锁喉拳", chance: 0.15, mult: 0.7, status: { id: "stun", turns: 1 } },
    ],
    enrage: { below: 0.5, mult: 1.25, text: "瓦里克怒吼一声，不顾一切地猛攻起来！" },
    loot: [
      { item: "bandit_ledger", chance: 1, requiresQuest: "m3" },
      { item: "steel_longsword", chance: 0.35 },
      { item: "jeweled_goblet", chance: 0.6 },
      { item: "greater_healing_potion", chance: 0.5 },
    ],
  },
  skeleton: {
    id: "skeleton",
    name: "不安的骷髅",
    icon: "💀",
    hp: 58,
    damage: [5, 10],
    armor: 3,
    dex: 7,
    xp: 36,
    gold: [0, 6],
    intro: "骨头咯啦作响，一具穿着锈蚀锁甲的骷髅摇摇晃晃地站了起来。",
    abilities: [
      { name: "锈刃斩击", chance: 0.25, mult: 1.2, status: { id: "bleed", turns: 2, dmg: 2 } },
    ],
    loot: [
      { item: "bone_dust", chance: 0.6, qty: [1, 2] },
      { item: "iron_ore", chance: 0.35 },
      { item: "tarnished_locket", chance: 0.1 },
    ],
  },
  ghost: {
    id: "ghost",
    name: "哀嚎幽魂",
    icon: "👻",
    hp: 46,
    damage: [5, 9],
    armor: 0,
    dex: 12,
    xp: 38,
    gold: [0, 0],
    spectral: true,
    intro: "空气骤然冷得刺骨。惨白的身影穿过断墙，张口发出无声的尖叫。",
    abilities: [{ name: "恐惧尖嚎", chance: 0.3, mult: 0.6, status: { id: "stun", turns: 1 } }],
    loot: [
      { item: "bone_dust", chance: 0.5 },
      { item: "tarnished_locket", chance: 0.18 },
    ],
  },
  barrow_knight: {
    id: "barrow_knight",
    name: "古墓骑士",
    icon: "🗿",
    hp: 200,
    damage: [11, 17],
    armor: 7,
    dex: 9,
    xp: 300,
    gold: [80, 120],
    boss: true,
    intro:
      "墓室深处，一个披甲的身影从石榻起身。头盔内空空如也，它却转过头来望着你。“谁也……不能……拿走印玺。”",
    abilities: [
      { name: "墓地重击", chance: 0.3, mult: 1.6 },
      { name: "盾牌猛击", chance: 0.2, mult: 0.8, status: { id: "stun", turns: 1 } },
    ],
    enrage: { below: 0.4, mult: 1.2, text: "冰冷的蓝焰在骑士的头盔里熊熊燃起！" },
    loot: [
      { item: "oakvale_seal", chance: 1, requiresQuest: "m4" },
      { item: "sapphire_blade", chance: 0.4 },
      { item: "greater_healing_potion", chance: 0.6 },
      { item: "bone_dust", chance: 1, qty: [2, 3] },
    ],
  },
  deserter: {
    id: "deserter",
    name: "王军逃兵",
    icon: "🏃",
    hp: 68,
    damage: [6, 11],
    armor: 3,
    dex: 9,
    xp: 44,
    gold: [8, 20],
    intro: "一名士兵穿着破烂的罩衣，举剑从雾中踉跄而出。“我死也不回去！”",
    abilities: [{ name: "拼死一击", chance: 0.25, mult: 1.4 }],
    loot: [
      { item: "silver_buckle", chance: 0.2 },
      { item: "bread", chance: 0.4 },
      { item: "healing_potion", chance: 0.12 },
    ],
  },
  carrion_crows: {
    id: "carrion_crows",
    name: "食腐鸦群",
    icon: "🐦",
    hp: 34,
    damage: [3, 6],
    armor: 0,
    dex: 16,
    xp: 20,
    gold: [0, 0],
    intro: "乌鸦像一团黑云从尸骸上腾起，尖叫着朝你扑来。",
    abilities: [
      { name: "疯狂啄击", chance: 0.3, mult: 1.5, status: { id: "bleed", turns: 2, dmg: 1 } },
    ],
    loot: [{ item: "silver_buckle", chance: 0.1 }],
  },
  marauder: {
    id: "marauder",
    name: "战场掠夺者",
    icon: "⚔️",
    hp: 92,
    damage: [8, 13],
    armor: 4,
    dex: 9,
    xp: 60,
    gold: [12, 28],
    intro: "一个穿着赃甲的拾荒者从尸体旁直起身，提起钉头锤。“谁先捡到归谁。”",
    abilities: [{ name: "碎颅重击", chance: 0.25, mult: 1.5, status: { id: "stun", turns: 1 } }],
    loot: [
      { item: "jeweled_goblet", chance: 0.12 },
      { item: "chainmail_hauberk", chance: 0.06 },
      { item: "healing_potion", chance: 0.2 },
    ],
  },
};

/** Display metadata and damage-over-time flags for combat statuses. */
DATA.STATUSES = {
  bleed: { name: "流血", icon: "🩸", dot: true },
  poison: { name: "中毒", icon: "☠️", dot: true },
  burn: { name: "燃烧", icon: "🔥", dot: true },
  stun: { name: "眩晕", icon: "💫", dot: false },
};

/* ---------------------------------------------------------------------------
   NPCs
   --------------------------------------------------------------------------- */

/** NPC profiles, greetings, and dialogue topics. */
DATA.npcs = {
  aldric: {
    id: "aldric",
    name: "奥德里克·韦恩宰相",
    title: "摄政当局的代言人",
    location: "throne_room",
    portrait: "images/portraits/aldric.jpg",
    icon: "👑",
    greeting: [
      "宰相头也不抬，目光仍停在地图上。“啊，冒险者。来得好。时间不多了。”",
      "“有话直说。我的耐心不多，盟友更少。”奥德里克戴着铁手套，十指在面前搭成尖塔。",
    ],
    rumors: [
      "老国王已逝，继承人才九岁。摄政当局靠笔墨、铁腕和没完没了的祈祷维系着王国。",
      "橡谷印玺曾是橡谷领主的信印。谁拿到它，谁就能声索领地和旗号；还有人私下说，连北境各要塞都会向持印者效忠。",
      "霜牙山麓的匪徒越来越大胆。他们偷的不是粮食，而是秘密。",
    ],
  },
  marta: {
    id: "marta",
    name: "玛尔塔·霍利斯",
    title: "蛇杯酒馆老板娘",
    location: "tavern",
    portrait: null,
    icon: "🍺",
    shop: "tavern",
    greeting: [
      "“坐，快坐！你看着像是走了很远的路。炖肉还热着，麦酒也就兑了一半水。”",
      "玛尔塔把手在围裙上擦了擦。“旅人，想来点什么？”",
    ],
    rumors: [
      "“狼最近老从北边的农场叼走羊。天一擦黑，整片林子都在嚎。”",
      "“听说铁匠铺的哈兰以前是个骑士。别去问他，不然他会用那种眼神瞪你。”",
      "“塞拉斯·奎尔什么都卖。别问他货是哪来的。人人都问，他从来不说。”",
      "“多恩军士每晚都坐在战场上跟死人说话。我总在路边放一碗炖肉，第二天一早准剩个空碗。”",
    ],
  },
  silas: {
    id: "silas",
    name: "塞拉斯·奎尔",
    title: "商人与销赃人",
    location: "market",
    portrait: "images/portraits/silas.jpg",
    icon: "💰",
    shop: "silas",
    greeting: [
      "“欢迎，欢迎，朋友！凡是买得到的，我这儿都有。买不到的，给我点辛苦钱，我也能弄来。”",
      "塞拉斯咧嘴一笑，拍了拍鼓鼓的钱袋。“生意不错，咱们再添一笔吧。”",
    ],
    rumors: [
      "“商人公会肯为平安的商路出大价钱。可商路不会自己变太平。”",
      "“好炼金师拿一把草药、一个瓶子，就能变出一个月的工钱。我这儿有个蒸馏器，你可以用。”",
      "“听说过橡谷印玺吗？我随口就能报出十几个贵族家族，他们为那小玩意儿，给金子也行，流血也行。”",
    ],
  },
  harlan: {
    id: "harlan",
    name: "铁手哈兰",
    title: "铁匠大师",
    location: "forge",
    portrait: "images/portraits/harlan.jpg",
    icon: "🔨",
    shop: "harlan",
    greeting: [
      "老铁匠手上的锤子没停。“想要好看的，就花钱买。想要好用的，就给我带矿石来。”",
      "“小心火星。”哈兰闷声说着，把剑胚插进淬火桶，蒸汽嘶地冒了出来。",
    ],
    rumors: [
      "“刀好不好，得看挥刀的胳膊。拿铁矿来，我教你怎么把矿石变成钢。”",
      "“我以前给第九连打过兵器。都是好小伙子。可大多没能从悲恸原回来。”",
      "“不管古墓骑士守的是什么，都不值得再添一堆白骨。”",
    ],
  },
  dorn: {
    id: "dorn",
    name: "多恩军士",
    title: "第九连最后一人",
    location: "battlefield",
    portrait: "images/portraits/dorn.jpg",
    icon: "🎖️",
    greeting: [
      "老兵望着远处的泥地。“他们还在那儿呢，等着有人带他们回家。”",
      "“小声些，朋友。”多恩低语道，“这片土地什么都听得见。”",
    ],
    rumors: [
      "“我们守了这道山脊三天。王室的援军始终没来。有人说，他们根本没派援军。”",
      "“逃兵躲在雾里。逃跑这事我不怪他们，可他们欺负那些刚失去亲人的人，这我绝不饶恕。”",
      "“乌鸦知道尸体在哪儿。跟着它们，就能找到拾荒者漏掉的东西。”",
    ],
  },
  wren: {
    id: "wren",
    name: "隐士雷恩",
    title: "林木守护者",
    location: "whispering_woods",
    portrait: null,
    icon: "🌿",
    shop: "wren",
    greeting: [
      "一个老妇人从树根与苔藓编成的小屋里探出头来。“你走路太响。树不在意，狼可在意。”",
      "“草药、小瓶、暖烘烘的火。”雷恩咯咯笑道，“旅人要什么我这儿都有，只怕你一样也不配。”",
    ],
    rumors: [
      "“蜘蛛是初霜那会儿来的。林子深处有什么东西把它们赶了出来。”",
      "“疗伤草药长在溪床边。趁黄昏前去采，天一黑狼就醒了。”",
      "“东边的废墟从前叫橡谷。那里的死人睡得可不安生。”",
    ],
  },
};

/* ---------------------------------------------------------------------------
   Shops
   --------------------------------------------------------------------------- */

/** Shop inventories and the factions that influence their prices. */
DATA.shops = {
  silas: {
    id: "silas",
    title: "塞拉斯·奎尔的摊位",
    npc: "silas",
    faction: "merchants_guild",
    quote: "“在这儿花出去的每枚金币都花得值。大多时候吧。”",
    stock: [
      "healing_potion",
      "greater_healing_potion",
      "energy_tonic",
      "fire_flask",
      "smoke_bomb",
      "bread",
      "empty_vial",
      "healing_herb",
      "leather_strips",
      "leather_cap",
      "leather_armor",
      "bear_claw_amulet",
      "amulet_of_vigor",
      "scholars_pendant",
    ],
  },
  harlan: {
    id: "harlan",
    title: "哈兰的铁匠铺",
    npc: "harlan",
    faction: "merchants_guild",
    quote: "“好钢可不便宜。办葬礼也不便宜。”",
    stock: [
      "plain_dagger",
      "hunting_bow",
      "oak_staff",
      "arming_sword",
      "battle_axe",
      "steel_longsword",
      "yew_longbow",
      "ember_staff",
      "chainmail_hauberk",
      "steel_sallet",
      "steel_cuirass",
      "iron_ore",
    ],
  },
  tavern: {
    id: "tavern",
    title: "玛尔塔的厨房",
    npc: "marta",
    faction: "common_folk",
    quote: "“趁热吃。死掉的英雄可不会给小费。”",
    stock: ["bread", "ale", "hearty_stew", "healing_herb"],
  },
  wren: {
    id: "wren",
    title: "雷恩的小屋",
    npc: "wren",
    faction: "common_folk",
    quote: "“想要什么就拿。林子出货，我来收钱。”",
    stock: ["healing_herb", "empty_vial", "pine_resin", "healing_potion", "bread"],
  },
};

/* ---------------------------------------------------------------------------
   Locations
   region: 'city' places are one hour apart; wild places are 'distance' hours from the city.
   --------------------------------------------------------------------------- */

/** Locations and their travel, exploration, encounter, and gathering rules. */
DATA.locations = {
  market: {
    id: "market",
    name: "埃瑟尔加德集市",
    region: "city",
    distance: 0,
    icon: "🏘️",
    image: "images/scenes/market.jpg",
    summary: "阳光、货摊、吆喝声，这里是首都最热闹的地方。",
    description:
      "帆布棚在风里啪啪作响，下方行人如潮。商贩高声叫价，孩子在货箱之间钻来钻去，不知哪儿还有个吟游诗人把一首歌唱得不成样子。越过屋顶，王宫的白色尖塔在阳光下闪耀。",
    stations: ["alchemy"],
    npcs: ["silas"],
    actions: [
      { id: "talk_silas", type: "talk", npc: "silas", label: "与塞拉斯·奎尔交谈" },
      { id: "shop_silas", type: "shop", shop: "silas", label: "逛逛塞拉斯的摊位" },
      { id: "stalls", type: "explore", label: "在各个摊位间闲逛", icon: "🧺", hours: 1 },
      { id: "alchemy", type: "craft", label: "使用炼金台" },
    ],
    events: [
      {
        id: "market_coin",
        weight: 3,
        title: "掉落的钱袋",
        text: "车轮下半掩着一只钱袋，似乎没人来找。",
        effects: { gold: [6, 18] },
      },
      {
        id: "market_gossip",
        weight: 3,
        title: "无意听来的闲话",
        text: "两个鱼贩为税金吵得不可开交。你从骂声中听出几条有用的消息：摄政不信任任何人，铁匠铺正在招工，天黑后去北方的商路不太平。",
        effects: { xp: 8 },
      },
      {
        id: "market_herbs",
        weight: 2,
        title: "草药商的礼物",
        text: "一位好心的草药商往你手里塞了一把叶子。“路上用吧。看你这样子，多半用得着。”",
        effects: { items: [{ item: "healing_herb", qty: [1, 2] }] },
      },
      {
        id: "market_thief",
        weight: 2,
        title: "眼疾手快的小偷",
        text: "一个穿补丁斗篷的男孩撞了你一下。你下意识把手伸向腰间，正好扣住他的手腕。",
        choices: [
          {
            label: "警告他一番，再放他走",
            text: "男孩眨眨眼，拔腿就跑。旁边一位妇人朝你笑了笑。",
            effects: { rep: { common_folk: 4 }, xp: 10 },
          },
          {
            label: "把他押给卫兵",
            text: "卫兵给了你几枚金币作为谢礼，顺带教训了你一通，说这是城民应尽的义务。",
            effects: { gold: [8, 14], rep: { the_crown: 4 } },
          },
          {
            label: "哄他说出内情",
            requires: { stat: "cha", min: 11 },
            text: "你从他嘴里套出了消息：一个藏身处、一伙扒手。他领你找到一处藏赃点，求你千万别说出去。",
            effects: { gold: [15, 30], items: [{ item: "silver_buckle", chance: 0.5 }], xp: 14 },
          },
        ],
      },
      {
        id: "market_pickpocket",
        weight: 1,
        title: "巧手扒贼",
        text: "人群挤过来，等他们散开时，你的钱袋已经轻了几分。",
        effects: { gold: -8 },
      },
      {
        id: "market_trader",
        weight: 2,
        title: "慷慨的商人",
        text: "一场纠纷中，你公道的处置让商队领队十分高兴。他送了你一份小礼物。",
        effects: { gold: [10, 20], rep: { merchants_guild: 5 } },
      },
    ],
  },

  tavern: {
    id: "tavern",
    name: "蛇杯酒馆",
    region: "city",
    distance: 0,
    icon: "🍺",
    image: "images/scenes/tavern.jpg",
    summary: "烟气缭绕的酒馆里，每个旅人都有故事可讲，真假各半。",
    description:
      "酒馆的横梁压得很低，烟木、洒落的麦酒和烤肉的气味混在一起。大石砌成的壁炉里火烧得正旺。水手、士兵和无赖挤在同一张桌子旁，谁也没有正眼瞧门口的陌生人。",
    npcs: ["marta"],
    actions: [
      { id: "talk_marta", type: "talk", npc: "marta", label: "与玛尔塔·霍利斯交谈" },
      { id: "rest", type: "rest", label: "租床过夜", cost: 10, hours: 8 },
      { id: "shop_marta", type: "shop", shop: "tavern", label: "点餐和酒水" },
      {
        id: "dice",
        type: "explore",
        label: "加入骰局",
        icon: "🎲",
        hours: 1,
        eventPool: ["dice_game"],
      },
    ],
    events: [
      {
        id: "dice_game",
        weight: 1,
        title: "骰桌",
        text: "一个头发花白的码头工人摇着皮杯。“两颗骰子，朋友。猜大还是猜小？猜对了，庄家赔你双倍。”",
        choices: [
          {
            label: "下注 10 枚金币",
            requires: { gold: 10 },
            roll: {
              chance: 0.48,
              win: {
                text: "骰子哗啦作响，点数正合你意！码头工人骂了一声，把钱赔给你。",
                effects: { gold: 10 },
              },
              lose: {
                text: "骰子背叛了你。码头工人咧嘴一笑，露出缺了牙的豁口，把你的金币全扫走了。",
                effects: { gold: -10 },
              },
            },
          },
          {
            label: "下注 30 枚金币",
            requires: { gold: 30 },
            roll: {
              chance: 0.48,
              win: {
                text: "这一把赢得漂亮！满桌的人都在叹气，也有几个酒客为你鼓掌。",
                effects: { gold: 30, xp: 5 },
              },
              lose: {
                text: "这把糟透了。码头工人拍拍你的肩膀。“下回运气会好的。”",
                effects: { gold: -30 },
              },
            },
          },
          { label: "转身离开", text: "你把掷骰子的乐趣留给那些喜欢输钱的人。", effects: {} },
        ],
      },
    ],
  },

  throne_room: {
    id: "throne_room",
    name: "王宫",
    region: "city",
    distance: 0,
    icon: "🏰",
    image: "images/scenes/throne-room.jpg",
    summary: "彩绘玻璃、绯红地毯，以及无人端坐的王座。",
    description:
      "阳光从高耸的彩绘玻璃窗透进来，洒在一道绯红长毯上。金色王座空空如也。身披绯红罩衣的卫兵像雕像一样沿墙肃立，静得让人喘不过气。",
    npcs: ["aldric"],
    actions: [
      { id: "talk_aldric", type: "talk", npc: "aldric", label: "觐见奥德里克宰相" },
      { id: "library", type: "explore", label: "在王家图书馆研读", icon: "📚", hours: 2 },
    ],
    events: [
      {
        id: "library_lore",
        weight: 3,
        max: 3,
        title: "凛冬之战",
        text: "一本积灰的编年史记载着凛冬之战：橡谷沦陷，第九连拼死坚守，以及摄政当局掌权。你一直读到烛火将熄。",
        effects: { xp: 20 },
      },
      {
        id: "library_seal",
        weight: 2,
        max: 2,
        title: "橡谷领主",
        text: "一本绿皮装订的族谱。橡谷领主曾持有一枚青铜印玺，既能打开王家宝库，也能让人名正言顺地声索北境领地。它与最后一任领主一同消失了。",
        effects: { xp: 20 },
      },
      {
        id: "library_notes",
        weight: 2,
        max: 2,
        title: "炼金师的笔记",
        text: "厚重的典籍中夹着一页字迹潦草的炼金手记。你抄下了有用的部分。",
        effects: { xp: 15, items: [{ item: "energy_tonic", qty: 1 }] },
      },
      {
        id: "library_quiet",
        weight: 2,
        title: "安静的午后",
        text: "你对着老地图和更古老的故事，平静地度过了一个小时。什么事都没发生，真叫人松一口气。",
        effects: { hp: 5 },
      },
    ],
  },

  forge: {
    id: "forge",
    name: "大铁匠铺",
    region: "city",
    distance: 0,
    icon: "🔨",
    image: "images/scenes/forge.jpg",
    summary: "熔炉在咆哮，铁锤敲击钢铁，铿锵作响。",
    description:
      "刚跨过门槛，热浪便扑面而来。墙边的架子上摆满剑、斧和头盔；锤声每响一回，铁砧上便迸出一阵火星。铁匠大师片刻也不停歇。",
    stations: ["forge"],
    npcs: ["harlan"],
    actions: [
      { id: "talk_harlan", type: "talk", npc: "harlan", label: "与铁手哈兰交谈" },
      { id: "shop_harlan", type: "shop", shop: "harlan", label: "看看哈兰的货物" },
      { id: "forge", type: "craft", label: "使用锻炉" },
    ],
    events: [],
  },

  whispering_woods: {
    id: "whispering_woods",
    name: "低语森林",
    region: "wild",
    distance: 3,
    icon: "🌲",
    image: "images/scenes/whispering-woods.jpg",
    summary: "古木之间，几束微光垂落。有东西在暗处窥伺，你仿佛听见了它的动静。",
    description:
      "金绿的光从树冠间斜斜照下来。苔藓吞没了脚步声，风像在说一些听不真切的话。兽爪印横过小路，并非每一枚都小。",
    stations: ["alchemy"],
    npcs: ["wren"],
    enemyPool: [
      ["wolf", 5],
      ["giant_spider", 3],
      ["dire_wolf", 1],
    ],
    actions: [
      { id: "talk_wren", type: "talk", npc: "wren", label: "拜访隐士雷恩" },
      { id: "forage", type: "forage", label: "采集草药", icon: "🌿", hours: 2 },
      { id: "hunt", type: "fight", label: "在灌木丛中狩猎", icon: "⚔️", hours: 1 },
      { id: "wander", type: "explore", label: "沿隐秘的小径探索", icon: "🧭", hours: 2 },
      { id: "alchemy", type: "craft", label: "使用雷恩的炼锅" },
      { id: "camp", type: "camp", label: "扎营", hours: 6 },
    ],
    forage: {
      items: [
        { item: "healing_herb", qty: [1, 3], chance: 1 },
        { item: "pine_resin", qty: [1, 2], chance: 0.5 },
      ],
      ambush: 0.1,
    },
    events: [
      {
        id: "woods_cart",
        weight: 3,
        title: "翻倒的马车",
        text: "木刺和碎箱横在路上。马车被利爪撕成了碎片，你在残骸中找到几件完好的货物。",
        effects: { gold: [4, 12], items: [{ item: "leather_strips", qty: [1, 2] }] },
      },
      {
        id: "woods_shrine",
        weight: 2,
        title: "长满苔藓的神龛",
        text: "小小的石龛缠满常春藤，散发着一丝暖意。你低声祈祷，伤痛渐渐减轻。",
        effects: { hp: 15, xp: 8 },
      },
      {
        id: "woods_wolves",
        weight: 3,
        title: "黑暗中的眼睛",
        text: "灌木丛里突然没了声息。随后传来一声低吼。有什么东西已经认定你是它的食物。",
        effects: { fight: "wolf" },
      },
      {
        id: "woods_spider",
        weight: 2,
        title: "横在路上的蛛网",
        text: "你迎面撞上一根黏糊糊的蛛丝。头顶有什么东西动了起来。",
        effects: { fight: "giant_spider" },
      },
      {
        id: "woods_hunter",
        weight: 2,
        title: "死去的猎人",
        text: "一名猎人倒在树下，已经死去多时。他的挎包还是满的。",
        effects: {
          items: [
            { item: "healing_potion", chance: 0.6 },
            { item: "iron_ore", qty: [1, 2], chance: 0.8 },
          ],
          gold: [5, 15],
        },
      },
      {
        id: "woods_traveler",
        weight: 2,
        max: 3,
        title: "受伤的旅人",
        text: "一位朝圣者坐在路旁，捂着流血的腿。“求你了，”他低声说，“我被抢了，什么都没剩下。”",
        choices: [
          {
            label: "给他一瓶治疗药水",
            requires: { item: "healing_potion" },
            effects: {
              removeItems: [{ item: "healing_potion", qty: 1 }],
              rep: { common_folk: 8 },
              xp: 30,
              gold: [10, 20],
            },
            text: "他感激得掉下泪来，不顾你推辞，把偷偷留下的几枚金币塞到你手里。",
          },
          {
            label: "用草药为他包扎伤口",
            requires: { item: "healing_herb" },
            effects: {
              removeItems: [{ item: "healing_herb", qty: 1 }],
              rep: { common_folk: 5 },
              xp: 18,
            },
            text: "你尽力为他处理了伤口。他道过谢，一瘸一拐地朝城里走去。",
          },
          {
            label: "拿走他的靴子，然后离开",
            text: "这么做很残忍，却也实用。他在你身后骂个不停，你心里稍稍有些沉重。",
            effects: { gold: [4, 10], rep: { common_folk: -10 } },
          },
          { label: "继续赶路", text: "你装作没看见他。森林默默审视着你。", effects: {} },
        ],
      },
    ],
  },

  ruined_keep: {
    id: "ruined_keep",
    name: "橡谷废墟",
    region: "wild",
    distance: 4,
    icon: "🏚️",
    image: "images/scenes/ruined-keep.jpg",
    summary: "破碎的要塞下，有一座本该永远封闭的墓室。",
    description:
      "橡谷要塞矗立在暗沉的橙色天幕下。塔楼开裂，庭院里野草丛生。风穿过空荡荡的窗口，像在叹息。旧礼拜堂下的古墓里，有什么冰冷的东西动了起来。",
    npcs: [],
    enemyPool: [
      ["skeleton", 5],
      ["ghost", 3],
    ],
    actions: [
      { id: "search", type: "explore", label: "搜查废墟", icon: "🔍", hours: 2 },
      { id: "hunt", type: "fight", label: "迎战亡灵", icon: "⚔️", hours: 1 },
      {
        id: "barrow",
        type: "boss",
        enemy: "barrow_knight",
        label: "下到古墓深处",
        icon: "💀",
        hours: 1,
        requiresQuest: "m4",
        lockedHint: "奥德里克宰相的任务《橡谷印玺》会告诉你地下有什么在等着。",
      },
      { id: "camp", type: "camp", label: "扎营", hours: 6 },
    ],
    events: [
      {
        id: "keep_rubble",
        weight: 3,
        title: "倒塌的石墙",
        text: "你看见断梁下有什么在发亮：原来是一捧金币，几百年前从一只坏掉的钱柜里洒了出来。",
        effects: { gold: [10, 28] },
      },
      {
        id: "keep_forge",
        weight: 2,
        title: "旧军械库",
        text: "破败的军械库里还留着一些好金属。你能拿多少就拿多少。",
        effects: { items: [{ item: "iron_ore", qty: [2, 4] }] },
      },
      {
        id: "keep_skeleton",
        weight: 3,
        title: "脚下的白骨",
        text: "院子里一堆骨头动了动，接着站了起来。",
        effects: { fight: "skeleton" },
      },
      {
        id: "keep_ghost",
        weight: 2,
        title: "寒意逼人",
        text: "空气骤冷，你呼出的气凝成白雾。一团苍白的影子飘过拱门。",
        effects: { fight: "ghost" },
      },
      {
        id: "keep_chapel",
        weight: 2,
        title: "破败的礼拜堂",
        text: "开裂的祭坛上还摆着几件信徒留下的小物件。这里依稀留着一丝安宁。",
        effects: { hp: 12, items: [{ item: "tarnished_locket", chance: 0.5 }], xp: 10 },
      },
      {
        id: "keep_inscription",
        weight: 2,
        max: 2,
        title: "刻下的铭文",
        text: "大壁炉上刻着几行字：“橡树之下，是印玺。印玺之下，是骑士。骑士之下，是真相。”你把这些话记在心里。",
        effects: { xp: 25 },
      },
    ],
  },

  bandit_camp: {
    id: "bandit_camp",
    name: "霜牙匪营",
    region: "wild",
    distance: 5,
    icon: "⛺",
    image: "images/scenes/bandit-camp.jpg",
    summary: "群山之下，炊烟、帐篷，还有刀刃的寒光。",
    description:
      "霜牙群峰如巨兽獠牙，山脚下的篝火忽明忽暗。破帐篷围着火堆，眼神冷酷的人正在磨刀。防水布下面，一箱箱全是赃物。顷刻间，营中所有人的目光都落在你身上。",
    npcs: [],
    enemyPool: [
      ["cutthroat", 5],
      ["bandit_archer", 4],
    ],
    actions: [
      { id: "scout", type: "explore", label: "侦察营地外围", icon: "🔭", hours: 2 },
      { id: "hunt", type: "fight", label: "伏击巡逻队", icon: "⚔️", hours: 1 },
      {
        id: "captain",
        type: "boss",
        enemy: "bandit_captain",
        label: "突袭队长的帐篷",
        icon: "🏴",
        hours: 1,
        requiresQuest: "m3",
        lockedHint: "奥德里克宰相的任务《队长的账簿》会给你突袭这顶帐篷的理由。",
      },
      { id: "camp", type: "camp", label: "扎营", hours: 6 },
    ],
    events: [
      {
        id: "camp_crate",
        weight: 3,
        title: "无人看守的货箱",
        text: "你溜到补给帐篷后面。几口印着商号标记的箱子里，装了不少原主人拿不回去的东西。",
        effects: { gold: [14, 30], items: [{ item: "leather_strips", qty: [1, 3] }] },
      },
      {
        id: "camp_patrol",
        weight: 3,
        title: "被巡逻队发现",
        text: "“喂！什么人？”刀剑擦着鞘口被拔了出来。",
        effects: { fight: "cutthroat" },
      },
      {
        id: "camp_archer",
        weight: 2,
        title: "岩石间飞来的箭",
        text: "一支箭呼啸着擦过耳畔。有人占了高处。",
        effects: { fight: "bandit_archer" },
      },
      {
        id: "camp_map",
        weight: 2,
        max: 2,
        title: "被盗的地图",
        text: "帐篷里摊着一张斑驳的商路图，上面的记号标出了匪徒下次袭击的地点。",
        effects: { xp: 25, rep: { merchants_guild: 6 } },
      },
      {
        id: "camp_prisoner",
        weight: 2,
        max: 2,
        title: "被绑的俘虏",
        text: "营地边缘，一个衣着邋遢的商人被绑在柱子上，满怀最后一丝希望望着你。",
        choices: [
          {
            label: "割断绳索放了他",
            text: "你解开他的绳子。他感激不已，答应把你的善举告诉公会。",
            effects: { rep: { merchants_guild: 10, common_folk: 4 }, xp: 25, gold: [15, 30] },
          },
          {
            label: "置之不理，这事与你无关",
            text: "你背过身，不再看他哀求的眼神。",
            effects: { rep: { merchants_guild: -3 } },
          },
        ],
      },
    ],
  },

  battlefield: {
    id: "battlefield",
    name: "悲恸原",
    region: "wild",
    distance: 3,
    icon: "⚰️",
    image: "images/scenes/battlefield.jpg",
    summary: "雾气笼罩的战场，第九连曾在此坚守到最后一刻。",
    description:
      "断矛上挂着撕裂的旗帜。凹瘪的头盔和死者倒在同一片泥地里，空气里尽是铁锈与雨水的味道。乌鸦在上空盘旋。第九连倒在这里，尸骨至今无人收殓。",
    npcs: ["dorn"],
    enemyPool: [
      ["deserter", 4],
      ["carrion_crows", 3],
      ["marauder", 3],
    ],
    actions: [
      { id: "talk_dorn", type: "talk", npc: "dorn", label: "与多恩军士交谈" },
      { id: "search", type: "explore", label: "搜寻阵亡者遗物", icon: "🔍", hours: 2 },
      { id: "hunt", type: "fight", label: "挑战拾荒者", icon: "⚔️", hours: 1 },
      { id: "camp", type: "camp", label: "扎营", hours: 6 },
    ],
    events: [
      {
        id: "field_tag",
        weight: 6,
        title: "士兵铭牌",
        requiresQuest: "q_dorn",
        text: "一块带字的锡牌半埋在泥里，泛着暗光。你翻过它，名字仍清晰可辨。",
        effects: { items: [{ item: "dog_tag", qty: 1 }] },
      },
      {
        id: "field_pack",
        weight: 3,
        title: "阵亡士兵的背包",
        text: "一个被遗忘多时的行囊。背带已经烂了，里面的东西却保存完好。",
        effects: {
          gold: [8, 22],
          items: [
            { item: "bread", chance: 0.6 },
            { item: "silver_buckle", chance: 0.3 },
          ],
        },
      },
      {
        id: "field_crows",
        weight: 2,
        title: "乌鸦扑下",
        text: "你打扰了乌鸦进食。它们可不打算放过你。",
        effects: { fight: "carrion_crows" },
      },
      {
        id: "field_deserter",
        weight: 2,
        title: "雾中的身影",
        text: "一个人影踉踉跄跄地从雾中走出，手里握着刀。",
        effects: { fight: "deserter" },
      },
      {
        id: "field_banner",
        weight: 2,
        max: 2,
        title: "破碎的旗帜",
        text: "你扶起第九连的一面倒旗，把它插回泥地。雾气仿佛散开了一瞬，战场也没那么孤寂了。",
        effects: { xp: 15, rep: { common_folk: 4 } },
      },
      {
        id: "field_marauder",
        weight: 2,
        title: "正在翻找的掠夺者",
        text: "一个拾荒者转身看见了你。“自己找具尸体去！”他一边吼，一边伸手去拿钉头锤。",
        effects: { fight: "marauder" },
      },
    ],
  },
};

/** @type {string[]} Location IDs in world-map display order. */
DATA.LOCATION_ORDER = [
  "market",
  "tavern",
  "throne_room",
  "forge",
  "whispering_woods",
  "battlefield",
  "ruined_keep",
  "bandit_camp",
];

/* ---------------------------------------------------------------------------
   Quests
   --------------------------------------------------------------------------- */

/** Quest definitions, objectives, prerequisites, and available outcomes. */
DATA.quests = {
  m1: {
    id: "m1",
    type: "main",
    title: "王室召见",
    giver: null,
    turnIn: "aldric",
    autoStart: true,
    summary: "前往王宫向奥德里克宰相报到。",
    offer: "",
    objectives: [{ type: "talk", npc: "aldric", text: "在王宫与奥德里克宰相交谈" }],
    complete:
      "奥德里克端详了你好一会儿。“你来了，很好。要是知道我接下来想托付你什么，多数人宁可不理会王室的召见。冒险者，王国如今岌岌可危。我需要一个不受任何贵族家族牵制的人。”",
    reward: { xp: 40, gold: 30 },
  },
  s_wolves: {
    id: "s_wolves",
    type: "side",
    title: "林中狼患",
    giver: "marta",
    turnIn: "marta",
    summary: "替玛尔塔去低语森林猎杀三头狼。",
    offer:
      "“狼群跑到北边的农场闹事了，”玛尔塔一边刷着酒杯一边说，“已经有三个牧羊人不肯再出门。去低语森林消灭几头狼，我不会亏待你。”",
    objectives: [
      { type: "kill", target: ["wolf", "dire_wolf"], count: 3, text: "在低语森林猎杀狼群" },
    ],
    complete: "“这下农夫们今晚能睡个好觉了。拿着，再吃点东西。你看起来像是刚和熊打过一架。”",
    reward: { xp: 70, gold: 40, items: [["hearty_stew", 2]], rep: { common_folk: 8 } },
  },
  s_blade: {
    id: "s_blade",
    type: "side",
    title: "亲手铸剑",
    giver: "harlan",
    turnIn: "harlan",
    summary: "在大铁匠铺锻造一把铁剑。哈兰和塞拉斯那里可以买到铁矿石和皮革条。",
    offer:
      "哈兰终于放下锤子。“你握这把剑的样子，就像握着别人的东西。去买矿石，我让你用我的锻炉。等你亲手打出一把铁剑，就再也信不过店里现成的剑了。”",
    objectives: [{ type: "craft", recipe: "iron_sword", count: 1, text: "在大铁匠铺锻造铁剑" }],
    complete:
      "哈兰用拇指抹过剑刃，哼了一声，点了点头。“剑茎有点歪，不过能用。我见过干了五年的学徒还不如你。接着练。”",
    reward: { xp: 70, gold: 25, items: [["wolf_tooth_charm", 1]], rep: { merchants_guild: 6 } },
  },
  s_herbs: {
    id: "s_herbs",
    type: "side",
    title: "炉边草药",
    giver: "marta",
    turnIn: "marta",
    minLevel: 1,
    requires: [],
    summary: "从低语森林采来四株疗伤草药交给玛尔塔。",
    offer:
      "“药师的学徒这周已经来讨过两次草药了。”玛尔塔叹了口气。“替我到林子里采四株疗伤草药，我给你几瓶好药水带走。”",
    objectives: [
      { type: "collect", item: "healing_herb", count: 4, consume: true, text: "采集疗伤草药" },
    ],
    complete: "玛尔塔把草药塞进围裙口袋。“愿你平安。说好的药水，给你。别一次全喝光了。”",
    reward: {
      xp: 60,
      gold: 20,
      items: [
        ["healing_potion", 2],
        ["energy_tonic", 1],
      ],
      rep: { common_folk: 6 },
    },
  },
  m2: {
    id: "m2",
    type: "main",
    title: "橡谷之下的骸骨",
    giver: "aldric",
    turnIn: "aldric",
    requires: ["m1"],
    minLevel: 2,
    summary: "搜查橡谷废墟，消灭四具不安的骷髅。",
    offer:
      "“橡谷在凛冬之战中沦陷了，领主的印玺也从此下落不明。我想知道传闻是不是真的：死人在那里复苏，还有什么东西守着废墟。去橡谷搜一搜。遇到不安分的亡灵就消灭它们，然后回来告诉我你看见了什么。”",
    objectives: [
      { type: "explore", location: "ruined_keep", count: 2, text: "搜查橡谷废墟" },
      { type: "kill", target: "skeleton", count: 4, text: "消灭不安的骷髅" },
    ],
    complete:
      "“原来传闻是真的。不管橡谷沉睡着什么，守护它的都是那些领主麾下的亡灵。这差事不好办，但你做得不错。拿着吧，你下一站会用得上。”",
    reward: { xp: 130, gold: 60, items: [["steel_sallet", 1]], rep: { the_crown: 8 } },
  },
  s_cart: {
    id: "s_cart",
    type: "side",
    title: "塞拉斯失踪的货车",
    giver: "silas",
    turnIn: "silas",
    requires: ["m1"],
    minLevel: 2,
    summary: "在低语森林找到塞拉斯丢失的货车，并击杀两只巨型蜘蛛。",
    offer:
      "“三天前，我在北边的路上丢了一辆货车。”塞拉斯把帽子拧来拧去。“丝绸、香料，还有一只非常昂贵的八音盒。车夫尖叫着跑回来，嘴里只会喊蜘蛛。帮我找到货车，干掉盘踞在那儿的东西，报酬一定让你满意。”",
    objectives: [
      { type: "explore", location: "whispering_woods", count: 2, text: "在低语森林搜寻货车" },
      { type: "kill", target: "giant_spider", count: 2, text: "击杀盘踞在路上的蜘蛛" },
    ],
    complete: "塞拉斯激动得差点落泪。“我的八音盒！还用油布包着呢！朋友，你是商界的英雄。”",
    reward: { xp: 110, gold: 90, items: [["bear_claw_amulet", 1]], rep: { merchants_guild: 12 } },
  },
  q_dorn: {
    id: "q_dorn",
    type: "side",
    title: "多恩最后的请求",
    giver: "dorn",
    turnIn: "dorn",
    minLevel: 3,
    summary: "在悲恸原找到三块士兵铭牌，交给多恩军士。",
    offer:
      "“能埋的，我都埋了。”多恩低声说。“第九连的人也有家。有等他们回去的父亲，也有等着家书的女儿，可信再也没寄到。帮我找回三块铭牌，至少能让他们留下名字。”",
    objectives: [
      {
        type: "collect",
        item: "dog_tag",
        count: 3,
        consume: true,
        text: "找回士兵铭牌（搜寻阵亡者遗物）",
      },
    ],
    complete:
      "多恩用颤抖的手接过三块铭牌。“名字，只剩名字。可我们能留下来的，也只有这些名字了。”他看着你。“死者身上剩下的东西，你打算怎么处置？”",
    choices: [
      {
        id: "bury",
        label: "安葬死者，把遗物还给家属",
        text: "你帮多恩一直挖到日落。你的手上还沾着泥，但战场终于安静下来。",
        reward: {
          xp: 110,
          gold: 20,
          rep: { common_folk: 20, the_crown: 5 },
          items: [["amulet_of_vigor", 1]],
        },
      },
      {
        id: "sell",
        label: "把贵重物品据为己有",
        text: "多恩一言不发。他的沉默比任何咒骂都难受。你带走了阵亡者随身的物品。",
        reward: { xp: 80, gold: 140, rep: { common_folk: -12 }, items: [["jeweled_goblet", 1]] },
      },
    ],
    reward: {},
  },
  s_deserters: {
    id: "s_deserters",
    type: "side",
    title: "雾中恶徒",
    giver: "dorn",
    turnIn: "dorn",
    requires: ["q_dorn"],
    minLevel: 3,
    summary: "在悲恸原击败三名王军逃兵或战场掠夺者。",
    offer:
      "“逃兵和拾荒者专挑丧亲的人下手。”多恩脸色阴沉，“昨天有三个家伙抢走了一个寡妇仅剩的几枚金币。我老了，追不动他们。你还年轻。”",
    objectives: [
      { type: "kill", target: ["deserter", "marauder"], count: 3, text: "击败逃兵和战场掠夺者" },
    ],
    complete: "“干得好。这片土地会记住的。”多恩递给你一个沉甸甸的钱袋。",
    reward: { xp: 120, gold: 110, rep: { common_folk: 8 } },
  },
  m3: {
    id: "m3",
    type: "main",
    title: "队长的账簿",
    giver: "aldric",
    turnIn: "aldric",
    requires: ["m2"],
    minLevel: 4,
    summary: "剿灭匪徒，从霜牙匪营夺取瓦里克队长的账簿。",
    offer:
      "“霜牙山麓那帮匪徒可不是毛贼。”奥德里克说，“瓦里克队长有本账簿，记着每个买家和每批货。我需要它。找到营地，打垮巡逻队，从瓦里克手里夺过账簿。我怀疑上面有某个贵族的名字。”",
    objectives: [
      {
        type: "kill",
        target: ["cutthroat", "bandit_archer"],
        count: 3,
        text: "击败霜牙匪营的匪徒",
      },
      { type: "kill", target: "bandit_captain", count: 1, text: "击败瓦里克队长" },
      {
        type: "collect",
        item: "bandit_ledger",
        count: 1,
        consume: true,
        text: "夺取瓦里克队长的账簿",
      },
    ],
    complete:
      "奥德里克翻着账簿，面色分毫未变，指节却捏得发白。“科尔韦恩领主。果然是他。他砸钱买通各方，一点一点拼凑橡谷印玺的线索。该结束了。”他朝你点点头。“拿上这副胸甲。王家卫队以前用过。”",
    reward: {
      xp: 220,
      gold: 150,
      items: [["crimson_cuirass", 1]],
      rep: { the_crown: 12, merchants_guild: 8 },
    },
  },
  m4: {
    id: "m4",
    type: "main",
    title: "橡谷印玺",
    giver: "aldric",
    turnIn: "aldric",
    requires: ["m3"],
    minLevel: 5,
    summary: "下到古墓深处，从古墓骑士手中夺取橡谷印玺。",
    offer:
      "“科尔韦恩的人一直在橡谷地下找印玺。它就在古墓深处，由橡谷领主麾下最后一位骑士看守。他死了很久，积怨也积了很久。终结他的守夜，把印玺带给我。还有，冒险者……得提醒你一句，那可不是什么小摆件。”",
    objectives: [
      { type: "kill", target: "barrow_knight", count: 1, text: "击败古墓骑士" },
      { type: "collect", item: "oakvale_seal", count: 1, text: "夺取橡谷印玺" },
    ],
    complete:
      "印玺摆在奥德里克的桌上，轻声嗡鸣。许久，没有一个人开口。“你办到了千军万马都办不到的事，”奥德里克轻声说，“接下来有个决定，我不能替你做。”",
    reward: { xp: 320, gold: 200, items: [["greater_healing_potion", 2]], rep: { the_crown: 10 } },
  },
  m5: {
    id: "m5",
    type: "main",
    title: "印玺的归宿",
    giver: "aldric",
    turnIn: "aldric",
    requires: ["m4"],
    minLevel: 5,
    summary: "决定如何处置橡谷印玺。",
    offer:
      "“印玺暂且由你保管，”奥德里克说，“但我们不能就这么放任它留在世上。王室想要它，公会肯出天价，百姓则盼着谁也得不到它。想清楚该怎么处置，再来告诉我。”",
    objectives: [
      { type: "collect", item: "oakvale_seal", count: 1, text: "带印玺去见奥德里克，决定它的归宿" },
    ],
    complete: "奥德里克望着你。“整个王国都在屏息等待。做出选择吧，也做好承担后果的准备。”",
    choices: [
      {
        id: "crown",
        label: "把印玺交给王室",
        ending: "crown",
        consume: true,
        text: "你把印玺放在奥德里克掌中。摄政当局收紧了控制，北境诸侯纷纷臣服，王国得到了一时的安宁。",
        reward: {
          xp: 400,
          gold: 300,
          items: [["crown_signet", 1]],
          rep: { the_crown: 30, common_folk: -10 },
        },
      },
      {
        id: "guild",
        label: "把印玺卖给塞拉斯和商人公会",
        ending: "guild",
        consume: true,
        text: "塞拉斯的眼睛像金币一样闪闪发亮。公会付了一笔巨款，把印玺送进了一个永远不会有人找到的金库。",
        reward: { xp: 400, gold: 800, rep: { merchants_guild: 30, the_crown: -15 } },
      },
      {
        id: "people",
        label: "摧毁印玺，不让任何人凭它称霸",
        ending: "people",
        consume: true,
        text: "你用哈兰的锤子砸碎了印玺。烟雾中，残存的力量如一声叹息，飘散开来。从今往后，再也没人能凭它声索北境。",
        reward: {
          xp: 400,
          gold: 150,
          items: [["greater_healing_potion", 2]],
          rep: { common_folk: 35, the_crown: -15, merchants_guild: -8 },
        },
      },
      {
        id: "share",
        label: "说服奥德里克，让平民也分享印玺的权力",
        ending: "balance",
        requires: { stat: "cha", min: 13 },
        consume: true,
        text: "奥德里克听完，很久没开口，最后点了点头。“那就成立议会吧。王室、公会和平民一起议事。”这份和平并不牢靠，却货真价实。",
        reward: {
          xp: 450,
          gold: 300,
          items: [["crown_signet", 1]],
          rep: { the_crown: 15, merchants_guild: 15, common_folk: 15 },
        },
      },
    ],
    reward: {},
  },
};

/** Story epilogues by branching ending ID. */
DATA.ENDINGS = {
  crown: {
    title: "摄政之治",
    text: "印玺锁进了王家宝库，北境领主一个接一个地屈膝。秩序终于重归王国，只是有人私下说，代价是自由。卫兵听不见时，吟游诗人会轻声唱起你的故事。",
  },
  guild: {
    title: "白银财富",
    text: "公会付的钱足够你几辈子挥霍，印玺则消失在一个从未被发现的金库里。商路更安全了，集市更富庶了，再没有哪个贵族家族敢与你作对。",
  },
  people: {
    title: "铁锤与印玺",
    text: "印玺化成了碎末，北境所有野心家的领地声索也随之落空。百姓在蛇杯酒馆举杯祝酒。哈兰把一块弯曲的青铜碎片挂在锻炉上方，却不肯说为什么。",
  },
  balance: {
    title: "三方席位",
    text: "王室、公会与平民组成议会，在王宫里共同治理。议事吵吵嚷嚷、进展缓慢，却前所未有。几个世纪后，史家还会为你的选择争论不休。这份身后名，已经再好不过了。",
  },
};

/* ---------------------------------------------------------------------------
   Achievements
   --------------------------------------------------------------------------- */

/** Display metadata for each achievement tracked in saves and lifetime stats. */
DATA.achievements = {
  first_blood: { name: "初战告捷", icon: "🩸", text: "赢得第一场战斗。" },
  slayer: { name: "猎魔人", icon: "💀", text: "击败 25 个敌人。" },
  rich: { name: "巨龙宝藏", icon: "💰", text: "同时持有 500 枚金币。" },
  veteran: { name: "身经百战", icon: "⭐", text: "达到 5 级。" },
  quester: { name: "信守承诺", icon: "📜", text: "完成 5 项任务。" },
  crafter: { name: "出师", icon: "🔨", text: "制作一件物品。" },
  explorer: { name: "制图师", icon: "🧭", text: "到访所有地点。" },
  hero: { name: "埃瑟尔加德的英雄", icon: "🏆", text: "完成主线故事。" },
};

/* ---------------------------------------------------------------------------
   Story text
   --------------------------------------------------------------------------- */

/** @type {string[]} Introductory story pages in reading order. */
DATA.prologue = [
  "埃瑟尔加德王国的秋天来得格外早。老国王已逝，继承人还是个九岁的孩子。以他名义执政的摄政当局，如今连自己的影子都怕。",
  "三天前的夜里，一名身穿王家绯红制服的信使在路边酒馆找到你，把一封密信塞进你手里。信上只写着：“王室需要一个不受它掌控的人。来王宫。”",
  "此刻，首都的城门耸立在你面前，在晨光中泛着金色。城内某处，一位宰相守着秘密，正等你到来；城墙之外，还有一枚足以让两个王国不惜开战的印玺。",
];
