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
};
