/**
 * Duplicate games: one rule, used by the server (which refuses them) and the web app (which
 * warns while you type). Two games are the same if they're linked to the same Steam app, or
 * their titles match once case, spacing, punctuation, accents and ™/®/© are ignored
 * ("DARK SOULS™ III" = "Dark Souls III", "God of War Ragnarök" = "god of war ragnarok").
 */

/** A title reduced to what matters for comparing: lowercase letters and digits only. */
export function titleKey(title: string) {
  const key = title
    .replace(/[™®©]/g, '') // before NFKD, which would turn ™ into "TM"
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // accents
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '') // spaces, punctuation, symbols (letters of any script stay)
  return key || title.trim().toLowerCase() // a title made only of symbols still compares
}

type Existing = { id: number; title: string; steamAppId: number | null }

export type Duplicate<G extends Existing> = { game: G; reason: 'steam' | 'title' }

/**
 * The existing game that `candidate` would duplicate, or null. Checks only the fields given,
 * so an edit can check just what it changes. `ignoreId` skips the game being edited.
 */
export function findDuplicate<G extends Existing>(
  games: readonly G[],
  candidate: { title?: string; steamAppId?: number | null },
  ignoreId?: number,
): Duplicate<G> | null {
  const others = games.filter((game) => game.id !== ignoreId)
  const { steamAppId } = candidate
  if (steamAppId != null) {
    const game = others.find((otherGame) => otherGame.steamAppId === steamAppId)
    if (game) return { game, reason: 'steam' }
  }
  if (candidate.title?.trim()) {
    const key = titleKey(candidate.title)
    const game = others.find((otherGame) => titleKey(otherGame.title) === key)
    if (game) return { game, reason: 'title' }
  }
  return null
}

/** A sentence explaining the duplicate, for error messages. */
export function duplicateMessage({ game, reason }: Duplicate<Existing>) {
  return reason === 'steam'
    ? `This Steam game is already in your backlog as "${game.title}".`
    : `"${game.title}" is already in your backlog. If it's a different game, make the title unique (e.g. add the year).`
}
