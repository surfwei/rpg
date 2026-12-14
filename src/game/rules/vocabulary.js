/** @typedef {{kind: 'attack' | 'ability' | 'defend', word: string, choices: string[]}} WordCard */

/** Each Chinese prompt has a single English spelling in the campaign lexicon. */
export const meanings = {
  village: "村庄",
  kingdom: "王国",
  castle: "城堡",
  tower: "高塔",
  bridge: "桥梁",
  gate: "大门",
  market: "集市",
  tavern: "酒馆",
  temple: "神庙",
  dungeon: "地牢",
  garden: "花园",
  harbor: "港口",
  forest: "森林",
  valley: "山谷",
  mountain: "山峰",
  river: "河流",
  lake: "湖泊",
  cave: "洞穴",
  island: "岛屿",
  meadow: "草地",
  waterfall: "瀑布",
  desert: "沙漠",
  swamp: "沼泽",
  cliff: "悬崖",
  knight: "骑士",
  merchant: "商人",
  soldier: "士兵",
  farmer: "农夫",
  hunter: "猎人",
  wizard: "巫师",
  thief: "小偷",
  queen: "女王",
  prince: "王子",
  servant: "仆人",
  scholar: "学者",
  stranger: "陌生人",
  wolf: "狼",
  horse: "马",
  dragon: "龙",
  spider: "蜘蛛",
  snake: "蛇",
  fox: "狐狸",
  eagle: "鹰",
  rabbit: "兔子",
  deer: "鹿",
  bear: "熊",
  raven: "渡鸦",
  owl: "猫头鹰",
  lantern: "提灯",
  candle: "蜡烛",
  rope: "绳索",
  coin: "硬币",
  crown: "王冠",
  treasure: "宝藏",
  key: "钥匙",
  map: "地图",
  bottle: "瓶子",
  bread: "面包",
  honey: "蜂蜜",
  herb: "草药",
  journey: "旅程",
  courage: "勇气",
  danger: "危险",
  victory: "胜利",
  freedom: "自由",
  peace: "和平",
  wisdom: "智慧",
  secret: "秘密",
  promise: "承诺",
  reward: "奖赏",
  shadow: "影子",
  dream: "梦境",
};

/** @type {WordCard['kind'][]} Stable positions for combat shortcuts. */
const actions = ["attack", "ability", "defend"];

/**
 * Pick by rank among unselected indices. At most 11 exclusions, even for a
 * large book; the original word list stays in import order for browsing.
 * @param {ReturnType<typeof import('./numbers.js').createRolls>} rolls
 * @param {number} size
 * @param {number[]} used Sorted indices already drawn from this book.
 */
function draw(rolls, size, used) {
  /** Convert a rank into an index, skipping reserved words. */
  let index = rolls.randInt(0, size - used.length - 1);
  /** Insertion point in the sorted exclusion list. */
  let position = 0;
  while (position < used.length && used[position] <= index) {
    position++;
    index++;
  }
  used.splice(position, 0, index);
  return index;
}

/**
 * Deal three different prompts. Use disjoint options for books with at least
 * twelve words; smaller books can reuse distractors between questions.
 * @param {ReturnType<typeof import('./numbers.js').createRolls>} rolls
 * @param {string[]} words
 * @param {Record<string,string>} entries
 * @param {number[]} priority Distinct reserved prompt indices in action order, mistake first.
 * @returns {WordCard[]}
 */
export function dealBoard(rolls, words, entries, priority) {
  /** Draw needs sorted exclusions, but the original order controls which action costs energy. */
  const used = priority.toSorted((a, b) => a - b);
  /** All three prompts must be unique even when the book has just four words. */
  const prompts = actions.map((_, index) => priority[index] ?? draw(rolls, words.length, used));
  return actions.map((kind, index) => {
    /** With fewer than six words some distractors must also be other prompts. */
    const excluded =
      words.length >= 12 ? used : words.length >= 6 ? used.slice() : [prompts[index]];
    /** Each answer appears exactly once among the choices. */
    const word = words[prompts[index]];
    /** Draw distractors before inserting the answer in a uniform random slot. */
    const choices = [];
    while (choices.length < 3) choices.push(entries[words[draw(rolls, words.length, excluded)]]);
    choices.splice(rolls.randInt(0, 3), 0, entries[word]);
    return { kind, word, choices };
  });
}
