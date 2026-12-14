/** WithIcons SVG derivatives: transparent raster art and a monochrome text-cell version. */
const sources = {
  knight: {
    image: new URL("./icons/shield.png", import.meta.url),
    cells: "⠀⣠⣴⣦⣄⠀\n⠀⣿⣿⣿⣿⠀\n⠀⠈⠻⠟⠃⠀",
  },
  ranger: {
    image: new URL("./icons/crosshair.png", import.meta.url),
    cells: "⠀⢀⣠⣦⡀⠀\n⠠⣾⠰⠆⣿⠆\n⠀⠈⠛⠟⠁⠀",
  },
  arcanist: {
    image: new URL("./icons/wand.png", import.meta.url),
    cells: "⠀⠀⣤⣀⣄⡀\n⠀⣠⣾⡦⠋⠀\n⠀⠻⠋⠀⠀⠀",
  },
  rogue: {
    image: new URL("./icons/swords.png", import.meta.url),
    cells: "⠀⣤⡀⢀⣤⠄\n⠀⢈⣵⢟⣉⠀\n⠐⠞⠋⠘⠻⠂",
  },
  settlement: {
    image: new URL("./icons/map-pin.png", import.meta.url),
    cells: "⠀⢠⣴⣦⣄⠀\n⠀⢿⣧⣼⡿⠀\n⠀⠈⠻⠟⠁⠀",
  },
  wild: {
    image: new URL("./icons/trees.png", import.meta.url),
    cells: "⠀⣰⡄⢀⡀⠀\n⠠⣿⣿⣿⣿⠆\n⠠⠼⠦⠴⠧⠄",
  },
  inventory: {
    image: new URL("./icons/backpack.png", import.meta.url),
    cells: "⠀⠀⣰⣆⠀⠀\n⠀⣼⣿⣿⣷⠀\n⠀⠻⠷⠾⠟⠀",
  },
};

/** @param {string} key Panel or character class represented by the emblem. */
export function emblem(key) {
  return Object.hasOwn(sources, key) ? sources[key] : undefined;
}

/** One-row WithIcons marks; text-cell alternatives preserve transparency without image support. */
export const statusIcons = {
  gold: { image: new URL("./icons/coins.png", import.meta.url), cells: "⠚⣷⣤" },
  health: { image: new URL("./icons/heart.png", import.meta.url), cells: "⠺⣷⠗" },
  character: { image: new URL("./icons/user.png", import.meta.url), cells: "⢠⣿⡄" },
  xp: { image: new URL("./icons/star.png", import.meta.url), cells: "⢰⣶⡆" },
  energy: { image: new URL("./icons/zap.png", import.meta.url), cells: "⠠⡾⠆" },
  map: { image: new URL("./icons/map.png", import.meta.url), cells: "⢶⢷⡶" },
  quests: { image: new URL("./icons/book-open.png", import.meta.url), cells: "⠾⣶⠶" },
  questOffer: {
    image: new URL("./icons/alert-circle.png", import.meta.url),
    cells: "!",
    compact: true,
  },
  questReady: {
    image: new URL("./icons/help-circle.png", import.meta.url),
    cells: "?",
    compact: true,
  },
  backpack: { image: sources.inventory.image, cells: "⢠⣶⡆" },
  strength: { image: new URL("./icons/dumbbell.png", import.meta.url), cells: "⠰⡶⠆" },
  dexterity: { image: new URL("./icons/footprints.png", import.meta.url), cells: "⢰⡾⠇" },
  constitution: { image: new URL("./icons/heart-pulse.png", import.meta.url), cells: "⠐⢿⠂" },
  intelligence: { image: new URL("./icons/brain.png", import.meta.url), cells: "⠰⣶⠆" },
  charisma: { image: new URL("./icons/crown.png", import.meta.url), cells: "⠐⣶⠆" },
  armor: { image: sources.knight.image, cells: "⠐⣿⠂" },
  damage: { image: sources.rogue.image, cells: "⢀⠶⡀" },
  crit: { image: sources.ranger.image, cells: "⠀⢶⠄" },
  weapon: { image: new URL("./icons/axe.png", import.meta.url), cells: "⠀⡿⠂" },
  head: { image: new URL("./icons/hard-hat.png", import.meta.url), cells: "⢠⣶⡄" },
  chest: { image: new URL("./icons/shirt.png", import.meta.url), cells: "⠐⣿⠆" },
  trinket: { image: new URL("./icons/gem.png", import.meta.url), cells: "⠐⠿⠂" },
  wand: { image: sources.arcanist.image, cells: "⢀⡞⠋" },
  woods: { image: sources.wild.image, cells: "⢠⣷⡆" },
  market: { image: new URL("./icons/store.png", import.meta.url), cells: "⢰⣿⡆" },
  beer: { image: new URL("./icons/beer.png", import.meta.url), cells: "⢰⣿⠄" },
  forge: { image: new URL("./icons/hammer.png", import.meta.url), cells: "⢀⡿⠆" },
  ruins: { image: new URL("./icons/landmark.png", import.meta.url), cells: "⢸⠿⡇" },
  camp: { image: new URL("./icons/tent.png", import.meta.url), cells: "⢀⣶⡀" },
  bread: { image: new URL("./icons/bread.png", import.meta.url), cells: "⢰⣶⡆" },
  stew: { image: new URL("./icons/soup.png", import.meta.url), cells: "⠠⣶⠄" },
  herb: { image: new URL("./icons/leaf.png", import.meta.url), cells: "⠠⡾⠃" },
  alchemy: { image: new URL("./icons/flask-conical.png", import.meta.url), cells: "⢀⣿⡀" },
  vial: { image: new URL("./icons/test-tube.png", import.meta.url), cells: "⠀⠜⠂" },
  flame: { image: new URL("./icons/flame.png", import.meta.url), cells: "⠠⣾⠄" },
  skull: { image: new URL("./icons/skull.png", import.meta.url), cells: "⠐⣛⠂" },
  smoke: { image: new URL("./icons/wind.png", import.meta.url), cells: "⠰⢷⠂" },
  ore: { image: new URL("./icons/pickaxe.png", import.meta.url), cells: "⢀⡼⠆" },
  layers: { image: new URL("./icons/layers.png", import.meta.url), cells: "⠰⣛⠆" },
  pelt: { image: new URL("./icons/paw-print.png", import.meta.url), cells: "⠐⣶⠂" },
  drop: { image: new URL("./icons/droplet.png", import.meta.url), cells: "⠠⣿⠄" },
  bone: { image: new URL("./icons/bone.png", import.meta.url), cells: "⠠⡼⠂" },
  swap: { image: new URL("./icons/arrow-left-right.png", import.meta.url), cells: "⠴⠶⠖" },
  filter: { image: new URL("./icons/filter.png", import.meta.url), cells: "⠈⡿⠁" },
  tag: { image: new URL("./icons/tag.png", import.meta.url), cells: "⠸⣿⠆" },
  rest: { image: new URL("./icons/bed.png", import.meta.url), cells: "⢸⣤⡄" },
  explore: { image: new URL("./icons/compass.png", import.meta.url), cells: "⠰⡼⠆" },
  clock: { image: new URL("./icons/clock.png", import.meta.url), cells: "⢰⣛⡆" },
  sun: { image: new URL("./icons/sun.png", import.meta.url), cells: "⠐⠿⠂" },
  moon: { image: new URL("./icons/moon.png", import.meta.url), cells: "⠰⣧⠄" },
  save: { image: new URL("./icons/save.png", import.meta.url), cells: "⢸⣿⡆" },
  load: { image: new URL("./icons/folder-open.png", import.meta.url), cells: "⢰⣷⠄" },
  import: { image: new URL("./icons/file-down.png", import.meta.url), cells: "⠠⣷⠄" },
  export: { image: new URL("./icons/file-up.png", import.meta.url), cells: "⠐⡿⠂" },
  settings: { image: new URL("./icons/settings.png", import.meta.url), cells: "⠰⣛⠆" },
  help: { image: new URL("./icons/info-circle.png", import.meta.url), cells: "⢰⣝⡆" },
  home: { image: new URL("./icons/home.png", import.meta.url), cells: "⠰⣶⠆" },
  quit: { image: new URL("./icons/log-out.png", import.meta.url), cells: "⢸⡷⠆" },
  play: { image: new URL("./icons/play.png", import.meta.url), cells: "⠀⡷⠀" },
  newHero: { image: new URL("./icons/user-plus.png", import.meta.url), cells: "⢠⣧⠂" },
  trophy: { image: new URL("./icons/trophy.png", import.meta.url), cells: "⠈⣷⠁" },
  library: { image: new URL("./icons/library.png", import.meta.url), cells: "⢸⣷⡄" },
  study: { image: new URL("./icons/book-open-text.png", import.meta.url), cells: "⠸⣶⠇" },
  review: { image: new URL("./icons/list-checks.png", import.meta.url), cells: "⠨⠶⠆" },
  progress: { image: new URL("./icons/chart-bar.png", import.meta.url), cells: "⢀⣴⡇" },
  sliders: { image: new URL("./icons/sliders.png", import.meta.url), cells: "⠰⢾⠆" },
  scroll: { image: new URL("./icons/scroll-text.png", import.meta.url), cells: "⢈⣿⡁" },
  flag: { image: new URL("./icons/flag.png", import.meta.url), cells: "⢸⠿⠂" },
};

/** @typedef {keyof typeof statusIcons} Mark */

/** @satisfies {Record<keyof typeof import('../game/rules/gamedata.js').DATA.locations, Mark>} */
export const locationIcons = {
  market: "market",
  tavern: "beer",
  throne_room: "charisma",
  forge: "forge",
  whispering_woods: "woods",
  battlefield: "damage",
  ruined_keep: "ruins",
  bandit_camp: "camp",
};

/** @satisfies {Record<keyof typeof import('../game/rules/gamedata.js').DATA.STATIONS, Mark>} */
export const stationIcons = { forge: "forge", alchemy: "alchemy" };

/** @type {Record<string, Mark>} Distinct silhouettes within an item category, keyed by save ID. */
const itemMarks = {
  hunting_bow: "crit",
  yew_longbow: "crit",
  oak_staff: "wand",
  ember_staff: "wand",
  battle_axe: "weapon",
  chainmail_hauberk: "layers",
  steel_cuirass: "armor",
  crimson_cuirass: "armor",
  bread: "bread",
  ale: "beer",
  hearty_stew: "stew",
  energy_tonic: "energy",
  fire_flask: "flame",
  venom_flask: "skull",
  smoke_bomb: "smoke",
  iron_ore: "ore",
  leather_strips: "layers",
  healing_herb: "herb",
  empty_vial: "vial",
  pine_resin: "drop",
  wolf_pelt: "pelt",
  venom_sac: "skull",
  bone_dust: "bone",
  jeweled_goblet: "trophy",
  dog_tag: "tag",
  oakvale_seal: "charisma",
};

/** @type {Record<string, Mark>} Shared defaults for items without a more specific mark. */
const categoryMarks = {
  weapon: "damage",
  trinket: "trinket",
  consumable: "alchemy",
  material: "layers",
  junk: "tag",
  quest: "scroll",
};

/** @param {import('../game/rules/types.js').Item} item @returns {Mark} Same mark in every list. */
export function itemIcon(item) {
  if (itemMarks[item.id]) return itemMarks[item.id];
  if (item.type === "armor") return item.slot === "head" ? "head" : "chest";
  return categoryMarks[item.type];
}
