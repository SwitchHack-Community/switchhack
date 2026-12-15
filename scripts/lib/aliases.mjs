/**
 * Shared vocabulary for the community matchers.
 *
 * Reddit classification and the pulse interpreter must agree on what a post is
 * about. Keeping the aliases in one place means a new short name only has to be
 * taught once, and the same post cannot match a game in one step and miss it in
 * the next.
 */

/** Short names the subreddits actually use. Keyed by game slug. */
export const GAME_ALIASES = {
  "mario-kart-world": ["mk world", "mkw", "mkworld"],
  "donkey-kong-bananza": ["bananza", "dk bananza"],
  "pokemon-legends-z-a": ["legends z a", "legends za", "pokemon za", "pla za"],
  "pokemon-pokopia": ["pokopia"],
  "kirby-air-riders": ["kirby air riders", "air riders"],
  "splatoon-raiders": ["splatoon raiders"],
  "elden-ring-tarnished-edition": ["elden ring"],
  "cyberpunk-2077-ultimate": ["cyberpunk"],
  "hogwarts-legacy": ["hogwarts"],
  "street-fighter-6": ["street fighter", "sf6"],
  "split-fiction": ["split fiction"],
  "civilization-vii": ["civilization", "civ 7", "civ vii", "civ7"],
  minecraft: ["minecraft", "bedrock"],
  "the-legend-of-zelda-ocarina-of-time": ["ocarina", "oot"],
  "the-legend-of-zelda-tears-of-the-kingdom-nintendo-switch-2-edition": ["tears of the kingdom", "totk"],
  "the-legend-of-zelda-breath-of-the-wild": ["breath of the wild", "botw"],
  "animal-crossing-new-horizons-nintendo-switch-2-edition": ["animal crossing", "acnh"],
  "hollow-knight-silksong-nintendo-switch-2-edition": ["silksong"],
  "hyrule-warriors-age-of-imprisonment": ["hyrule warriors", "age of imprisonment"],
  "xenoblade-chronicles-3-nintendo-switch-2-edition": ["xenoblade"],
  "star-fox": ["star fox", "starfox"],
  "metroid-prime-4-beyond": ["metroid prime", "metroid"],
  "super-mario-bros-wonder": ["mario wonder"],
  "super-smash-bros-ultimate": ["smash"],
  "nintendo-switch-2-welcome-tour": ["welcome tour"],
  "mario-tennis-fever": ["mario tennis"],
  "yoshi-and-the-mysterious-book": ["yoshi"],
  "seedsow-lullaby": ["seedsow", "seedswap"],
};

/** Scene tools the subreddits talk about that may deserve a Scene entry. */
export const TRACKED_TOOL_HINTS = [
  "kanso",
  "brerun",
  "nx2-flow",
  "nx2-relink",
  "n launcher",
  "seedsow",
  "bedrop",
  "kaihelper",
  "kaivesper",
  "kaiclear",
  "kaimods",
  "trishula",
  "toronja",
  "chromium nx",
  "melonds nx2",
  "eden nx2",
  "switch2homebrew",
  "oboromi",
  "nx2-over-civ7",
  "s2 launcher",
];
