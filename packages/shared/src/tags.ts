/**
 * Genres and platforms are stored as comma-separated text ("Action, Souls-like", "Steam, PS5").
 * That keeps old single values valid and needs no extra tables.
 */
export const MAX_TAGS = 8

export const splitTags = (value: string) => [
  ...new Set(
    value
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
  ),
]

export const joinTags = (tags: string[]) => tags.join(', ')

/** Suggestions for the genre picker. You can still add any genre that isn't listed. */
export const COMMON_GENRES = [
  // Action & combat
  'Action',
  'Action-Adventure',
  'Souls-like',
  'Hack and Slash',
  "Beat 'em up",
  'Fighting',
  'Character Action',
  'Platformer',
  'Metroidvania',
  'Stealth',
  // Shooters
  'Shooter',
  'FPS',
  'Third-person Shooter',
  'Tactical Shooter',
  'Hero Shooter',
  'Looter Shooter',
  'Extraction Shooter',
  'Battle Royale',
  "Shoot 'em up",
  'Bullet Hell',
  // RPG
  'RPG',
  'Action RPG',
  'JRPG',
  'CRPG',
  'Tactical RPG',
  'MMORPG',
  'Dungeon Crawler',
  'Monster Taming',
  // Roguelikes & cards
  'Roguelike',
  'Roguelite',
  'Deckbuilder',
  'Card Game',
  'Auto Battler',
  // World & story
  'Open-world',
  'Sandbox',
  'Survival',
  'Crafting',
  'Adventure',
  'Point & Click',
  'Visual Novel',
  'Interactive Story',
  'Narrative',
  'Walking Simulator',
  'Mystery',
  'Detective',
  'Immersive Sim',
  // Horror
  'Horror',
  'Survival Horror',
  'Psychological Horror',
  // Strategy & sim
  'Strategy',
  'Real-time Strategy',
  'Turn-based Strategy',
  'Grand Strategy',
  '4X',
  'Tower Defense',
  'MOBA',
  'Simulation',
  'City Builder',
  'Colony Sim',
  'Management',
  'Life Sim',
  'Farming Sim',
  'Dating Sim',
  // Other
  'Puzzle',
  'Rhythm',
  'Racing',
  'Sports',
  'Party',
  'Idle',
  'Cozy',
  'Indie',
  'Co-op',
  'Multiplayer',
]

/** Suggestions for the platform picker: stores/launchers and consoles. Anything else can be typed. */
export const COMMON_PLATFORMS = [
  // PC stores & launchers
  'PC',
  'Steam',
  'Epic Games',
  'GOG',
  'Xbox PC / Game Pass',
  'EA App',
  'Ubisoft Connect',
  'Battle.net',
  'Rockstar Launcher',
  'itch.io',
  'Microsoft Store',
  // PlayStation
  'PS5',
  'PS4',
  'PS Vita',
  'PS3',
  // Xbox
  'Xbox Series X|S',
  'Xbox One',
  'Xbox 360',
  // Nintendo
  'Switch 2',
  'Switch',
  '3DS',
  'Wii U',
  // Handheld PCs & other
  'Steam Deck',
  'ROG Ally',
  'Legion Go',
  'Mac',
  'Linux',
  'iOS',
  'Android',
  'Meta Quest',
  'PS VR2',
  'Emulator',
]
