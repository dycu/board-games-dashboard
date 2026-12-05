export type Platform =
  | 'bga'
  | 'eighteenxx'
  | 'obg'
  | 'yucata'
  | 'choochoo'
  | 'hansa'
  | 'rally'
  | 'oldkingscrown'
  | 'boardgamers'
  | 'boardtogether'
  | 'tabletapas'

export interface Game {
  id: string              // e.g. "bga:12345"
  platform: Platform
  gameName: string
  gameType?: string       // the game itself, when gameName is a player-set table title
  variant?: string        // the map/scenario of a game that is one title across many (choochoo.games), shown on the card
  myTurn: boolean
  currentPlayer?: string  // whose turn when myTurn is false; omit if unavailable
  // True for a table I've created/joined that hasn't started yet — still
  // waiting for enough players before play can begin, so there's no "turn"
  // to take, just a lobby to remember I'm sitting in (easy to forget about
  // across several platforms — see lib/connectors/oldkingscrown.ts,
  // boardgamers.ts, hansa.ts, eighteenxx.ts). myTurn is always false here.
  // Shown in its own "Waiting to start" section rather than mixed into
  // "Waiting for others" (which means play has started and someone else is
  // mid-turn) — see GameGrid. currentPlayer, where set, carries a
  // human-readable lobby status instead ("2 joined — waiting to start").
  pending?: boolean
  lastMoveAt: Date
  lastMoveAgo: string     // pre-formatted: "3h ago", "2 days ago"
  // When the game started / was created, where the site says (not every site
  // does): startedAt is a real start (BGA's gamestart, BGA-like), createdAt only
  // when the table was created — for a lobby that waited, that is earlier than
  // the start. Both ISO.
  startedAt?: string
  createdAt?: string
  urgent: boolean         // true when lastMoveAt is > 2 days ago
  gameUrl: string
  platformUrl: string
  players: string[]       // other players; empty array if unavailable
  // Small avatar image URL per player name, keyed the same as `players` and
  // `currentPlayer`. BGA only for now (its own CDN, public, no auth needed) —
  // omitted entirely on platforms that don't expose one, and per-player even
  // on BGA when their own avatar code doesn't resolve to a real image.
  playerAvatars?: Record<string, string>
  // Link to a player's own profile page on the platform, same keying —
  // BGA only (needs their numeric id, which only this platform's live
  // data carries; other platforms link by name alone, computed directly
  // from the name in lib/opponents/stats.ts instead of stored per-game).
  playerProfileUrls?: Record<string, string>
  deadlineAt?: string     // ISO; when the active player's time runs out (BGA)
  gameKey?: string        // the site's id for the game itself (BGA game_id), for its full history
  // How far along this game looks. Usually estimated from turns played so far
  // vs. the median of finished games of the same type (BGA, Rally, 18xx — see
  // lib/pace, lib/rallyPace, lib/eighteenxxPace; Hansa computes this inline
  // in lib/connectors/hansa.ts instead, against every finished game on the
  // platform, which that site's API already exposes for free), omitted when
  // there isn't enough history to compare against yet. `exact` marks the
  // rarer case (choochoo.games) where the site reports its own total
  // directly — sampleCount/samples/sameSizeOnly are meaningless then (0/[]/false).
  // `timeBased` marks a fallback estimate (BGA, 18xx) used when there's no
  // readable turn/action-count history for this game type — turnsSoFar and
  // estimatedTotalTurns are then real elapsed seconds and a median real-time
  // duration instead of turns, since the site's own archived move logs are
  // long gone by the time a game is old enough to have no turn samples.
  progress?: {
    percent: number
    turnsSoFar: number
    estimatedTotalTurns: number
    sampleCount: number
    samples: number[]
    sameSizeOnly: boolean
    exact?: boolean
    timeBased?: boolean
    // How big each candidate sample pool actually was, so the UI can show
    // what the estimate's basis was picked from/instead of, not just the
    // one it landed on. Optional: omitted by anything built before this
    // (tests, older cached data) — the UI falls back to sampleCount then.
    sameSizeSampleCount?: number // finished samples with the same player count
    totalSampleCount?: number    // finished samples of this type, any player count
    // Projected time left, from now — this game's own pace since it started,
    // not the sample games' pace. Omitted where the active game's own start
    // time isn't known (e.g. Rally, or a BGA/18xx game tracked before this
    // was added).
    etaSeconds?: number
    // The real turn/action count so far, shown alongside a timeBased estimate
    // when it's known (the fallback to time only means there's no *sample* of
    // other finished games' turn counts to estimate a total from — the
    // running game's own count can still be read). Omitted otherwise,
    // including whenever timeBased is unset (turnsSoFar already is the real
    // count then).
    actualTurnsSoFar?: number
    // Marks an estimate where `timeBased` is true for a different reason
    // than BGA/18xx's fallback above: there, turnsSoFar is elapsed time
    // because the turn/action count ran out, but the game's own real start
    // time still came from the site itself. Here (lib/firstSeenPace — OBG
    // and, later, other platforms with no start/turn signal of their own at
    // all) turnsSoFar is elapsed time because there was never a turn count
    // to begin with, and the "start" it's elapsed from is our own first
    // observation of the game, not a real one — so both ends of the
    // estimate (a too-late start, a sample built from games we watched
    // ourselves) can be off, and the UI calls this out rather than
    // presenting it with the same confidence as a site-reported number.
    selfTimed?: boolean
  }
  // Set instead of `progress` when the last attempt to read this specific
  // game's live state failed — distinguishes "no estimate yet" (nothing
  // shown, normal while samples build up) from "something's actually wrong"
  progressError?: string
  // How many of *my* turns have landed in this game today — see
  // lib/moveCounts. Detected server-side from myTurn flipping true to false
  // between two fetches, not from the dashboard's own open/return flow, so
  // it's exact regardless of how the move was actually made. Omitted (not
  // 0) once the count would be zero, so there's nothing to show.
  moveCountToday?: number
}

export interface UserPrefs {
  pins: string[]
  sunk: string[]          // always sorted to the end of their section (e.g. solo games you don't want cluttering the top)
  sort: 'longest-wait' | 'most-recent' | 'platform' | 'game-name' | 'closest-to-end' | 'most-moves-today' | 'least-moves-today'
  filter: {
    turnStatus: 'all' | 'my-turn' | 'waiting'
    platforms: Platform[] | null  // empty/missing = show all; null = none selected (hidden)
  }
  disabledPlatforms: Platform[]  // skipped entirely during fetch
  eighteenxxSessionCookie?: string
  opponentSlowDays: number       // waiting games older than this show urgency indicator (default 5)
  deadlineSoonHours: number      // my-turn games with a deadline under this show the red "time's running out" indicator (default 24)
  oldkingscrownGameIds?: string[] // manually tracked game ids — no account system to discover them automatically
  backlogPlatforms?: Platform[]   // sites shown by default when adding games to the backlog
  // BGA's session cookie + numeric player id. Tried before logging in with
  // username/password, so it also works while BGA is throttling or blocking
  // automated logins. Re-saved here automatically after every successful
  // login, so it's usually a self-refreshing cache rather than something you
  // maintain by hand — pasting one manually (from an already-logged-in
  // browser) is only needed to bootstrap it, or when login is stuck.
  bgaSessionCookie?: string
  bgaPlayerId?: string
  theme?: 'light' | 'dark'  // undefined/missing follows the OS/browser (prefers-color-scheme) — see app/layout.tsx's inline script
  refreshIntervalSeconds?: number // auto-refresh dropdown choice (0/30/60/300 — undefined/missing defaults to off, i.e. 0)
  // Last-selected timeframe in the History page's "Summary" card. A literal
  // copy of lib/summary.ts's PeriodPreset rather than an import of it — that
  // module imports from this file, and importing back would cycle.
  summaryPeriod?: 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'all' | 'custom' // undefined/missing defaults to '7d'
  summaryCustomFrom?: string // YYYY-MM-DD; only meaningful when summaryPeriod is 'custom'
  summaryCustomTo?: string
  historyPlatformFilter?: Platform[] | null // History page's own platform chips — same convention as filter.platforms: empty/missing = show all, null = none selected (hidden)
  historyListTab?: 'finished' | 'started' // History page: which list the right column shows — undefined picks by period (started for Today/Yesterday)
  historyBacklogFilter?: boolean // History page: only games whose title is Favorite or GM in the backlog — undefined/false = show all
  // 'classic' (undefined/missing too) is today's two-section layout (a
  // multi-column "Your turn" grid, a separate "Waiting for others" row
  // list). 'priority' is the experimental alternative: a highlighted strip
  // of the most urgent your-turn games, then everything else — remaining
  // your-turn games and waiting games alike — as one continuously numbered
  // grid, so reading order is never ambiguous. See components/GameGrid.tsx.
  yourTurnLayout?: 'classic' | 'priority'
  maxGames?: number // most games I want running at once; undefined/missing = no limit set
  // What "keeping up" means when suggesting maxGames: a typical wait on me of
  // at most medianHours, with at most `waiting` games waiting on me at once.
  // undefined/missing = DEFAULT_CAPACITY_TARGETS
  capacityTargets?: { medianHours: number; waiting: number }
}

export const DEFAULT_CAPACITY_TARGETS = { medianHours: 2, waiting: 5 }

export const DEFAULT_BACKLOG_PLATFORMS: Platform[] = ['bga', 'yucata']

export const DEFAULT_PREFS: UserPrefs = {
  pins: [],
  sunk: [],
  sort: 'longest-wait',
  filter: { turnStatus: 'all', platforms: [] },
  disabledPlatforms: [],
  opponentSlowDays: 5,
  deadlineSoonHours: 24,
}

export interface GamesApiResponse {
  games: Game[]
  errors: { platform: Platform; error: string }[]
  fetchedAt: string
  platforms?: Platform[]  // all queried platforms (including those with 0 games)
}

export interface FinishedGame {
  id: string           // e.g. "eighteenxx:333"
  platform: Platform
  gameName: string
  gameType?: string    // the game itself, when gameName is a player-set table title
  variant?: string     // the map/scenario of a game that is one title across many (choochoo.games), shown on the card
  completedAt: Date
  completedAgo: string // pre-formatted: "3h ago", "2 days ago"
  gameUrl: string
  result?: 'won' | 'lost' | 'draw' | 'coop' | 'solo' // my result, where the site reports it
  rank?: number        // my place, 1 = first
  playerCount?: number
  elo?: number         // my rating for this game after it (BGA, ranked games)
  eloDelta?: number    // change since my previous game of it in the fetched history
  opponents?: { name: string; rank?: number }[] // where the site lists them
  score?: string       // my final score (BGA)
  startedAt?: string   // ISO (BGA)
  gameKey?: string     // the site's id for the game itself (BGA game_id), for its full history
  turns?: number       // the whole game's turn count, when tracked (BGA, Rally, 18xx, Hansa)
}

export interface FinishedGamesApiResponse {
  games: FinishedGame[]
  errors: { platform: Platform; error: string }[]
  fetchedAt: string
}

// A tournament I'm registered in on some platform (currently BGA only — see
// lib/connectors/bgaTournaments.ts). Fetched separately from the main game
// list (its own /api/tournaments + useTournaments), not attached to Game
// itself — the dashboard cross-references the two client-side by
// activeTableIds, the same way backlog list membership is cross-referenced
// rather than stored on Game (see GameGrid's backlogListsOf).
export interface TournamentMatch {
  tableId?: string
  status: string
  opponents: string[]
  result?: 'won' | 'lost' | 'draw'
  tableUrl?: string
}

export interface Tournament {
  id: string                  // e.g. "bga:283997"
  platform: Platform
  name: string
  championshipName?: string   // the overall event this tournament/stage belongs to, if any
  gameName?: string
  status: string               // platform-specific: BGA uses 'register' | 'playing' | 'finished' | ...
  typeLabel: string             // human label, e.g. "Swiss system"
  stage: number
  registeredPlayers?: number
  startDate?: string             // ISO; when the tournament itself starts/started
  endDate?: string               // ISO; finished tournaments only
  finalRank?: number             // my final placement, when the platform reports one
  matches?: TournamentMatch[]    // my matches (finished tournaments carry the full list)
  progress: number | null       // 0..1, how far along the whole tournament is; null if unknown
  encountersTotal: number       // my matches across this tournament
  encountersPlayed: number
  encountersWon: number
  myStatus?: string             // e.g. 'eliminated', 'active' — platform-specific
  tournamentUrl: string          // the platform's own page for this tournament
  // table ids of my current open matches in this tournament (possibly
  // several at once) — each matches the numeric part of a Game.id on the
  // same platform (e.g. "bga:<tableId>")
  activeTableIds?: string[]
}

export interface TournamentsApiResponse {
  tournaments: Tournament[]
  error: string | null
}

// For tight spots like the dashboard's filter chips
export const PLATFORM_SHORT_LABELS: Record<Platform, string> = {
  bga: 'BGA',
  eighteenxx: '18xx',
  obg: 'OBG',
  yucata: 'Yucata',
  choochoo: 'choochoo',
  hansa: 'Hansa',
  rally: 'Rally',
  oldkingscrown: 'OKC',
  boardgamers: 'BGS',
  boardtogether: 'BT',
  tabletapas: 'TblTapas',
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  bga: 'BGA',
  eighteenxx: '18xx.games',
  obg: 'onlineboardgamers',
  yucata: 'Yucata',
  choochoo: 'choochoo.games',
  hansa: 'Hansa Teutonica',
  rally: 'Rally the Troops',
  oldkingscrown: "The Old King's Crown",
  boardgamers: 'Boardgamers.space',
  boardtogether: 'Boardtogether.games',
  tabletapas: 'TableTapas',
}

export const PLATFORM_URLS: Record<Platform, string> = {
  bga: 'https://boardgamearena.com',
  eighteenxx: 'https://18xx.games',
  obg: 'https://www.onlineboardgamers.com',
  yucata: 'https://www.yucata.de',
  choochoo: 'https://www.choochoo.games/',
  hansa: 'https://playhansa.app',
  rally: 'https://rally-the-troops.com',
  oldkingscrown: 'https://oldkingscrown.fly.dev',
  boardgamers: 'https://boardgamers.space/?tab=mine',
  boardtogether: 'https://boardtogether.games/',
  tabletapas: 'https://play.tabletapasgames.com/',
}
