/**
 * Genres are stored in the `genre` text column as a comma-separated list ("Action, Souls-like").
 * That keeps old single-genre values valid and needs no extra table.
 */
export const MAX_GENRES = 8

export const splitGenres = (value: string) => [
  ...new Set(
    value
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean),
  ),
]

export const joinGenres = (genres: string[]) => genres.join(', ')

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
