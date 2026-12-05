import { render, screen, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GameCard, { GameRow, GameCardCompact, GameItemProps } from '@/components/GameCard'
import { Game } from '@/lib/types'

const NOW = Date.parse('2026-06-26T10:00:00Z')

const game: Game = {
  id: 'bga:1',
  platform: 'bga',
  gameName: 'Wingspan',
  myTurn: true,
  lastMoveAt: new Date('2026-06-24T10:00:00Z'),
  lastMoveAgo: '2 days ago',
  urgent: true,
  gameUrl: 'https://boardgamearena.com/table/1',
  platformUrl: 'https://boardgamearena.com',
  players: ['alice', 'bob'],
}

const props = (over: Partial<GameItemProps> = {}): GameItemProps =>
  ({ game, priority: null, onCyclePriority: () => {}, onOpen: () => {}, opponentSlowDays: 5, deadlineSoonHours: 24, now: NOW, backlogLists: [], gameTags: [], ...over })

describe('GameCard', () => {
  it('shows game name, platform badge and time', () => {
    render(<GameCard {...props()} />)
    expect(screen.getByText('Wingspan')).toBeInTheDocument()
    expect(screen.getByText('BGA')).toBeInTheDocument()
    expect(screen.getByText(/2 days ago/)).toBeInTheDocument()
  })

  it('has no "Your turn" label — the section heading says it', () => {
    render(<GameCard {...props()} />)
    expect(screen.queryByText('Your turn')).toBeNull()
  })

  it('shows no backlog badge when the title is not tracked there', () => {
    render(<GameCard {...props()} />)
    expect(screen.queryByText(/🔖/)).toBeNull()
  })

  it('shows a muted entry point (not dots) when no moves have landed today, still able to open the history popup', async () => {
    global.fetch = jest.fn(async () => ({ json: async () => ({ days: { '2026-06-20': { me: 2 } } }) })) as unknown as typeof fetch
    const { container } = render(<GameCard {...props({ game: { ...game, moveCountToday: undefined } })} />)
    expect(container.querySelector('[title*="moves today"], [title*="move today"]')).toBeNull()
    const trigger = screen.getByRole('button', { name: /Move history for Wingspan/ })
    expect(trigger).toHaveAttribute('title', 'Move history')
    await userEvent.click(trigger)
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument()
  })

  it('groups dots in fives and keeps the exact count in the title, with no cap', () => {
    const { container } = render(<GameCard {...props({ game: { ...game, moveCountToday: 23 } })} />)
    const badge = container.querySelector('[title="23 moves today"]')
    expect(badge).not.toBeNull()
    expect(badge!.querySelectorAll('span[class*="rounded-full"]')).toHaveLength(23)
  })

  it('pops in only the dots that are new since the last render', () => {
    const { container, rerender } = render(<GameCard {...props({ game: { ...game, moveCountToday: 3 } })} />)
    expect(container.querySelector('[title="3 moves today"]')!.querySelectorAll('.dot-pop')).toHaveLength(3)

    rerender(<GameCard {...props({ game: { ...game, moveCountToday: 5 } })} />)
    expect(container.querySelector('[title="5 moves today"]')!.querySelectorAll('.dot-pop')).toHaveLength(2)
  })

  it('opens the table\'s move history popup when the dots are clicked', async () => {
    global.fetch = jest.fn(async () => ({ json: async () => ({ days: { '2026-06-25': { me: 2 } } }) })) as unknown as typeof fetch
    render(<GameCard {...props({ game: { ...game, moveCountToday: 3 } })} />)
    await userEvent.click(screen.getByRole('button', { name: /Move history for Wingspan/ }))
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/table-moves?id=bga%3A1')
  })

  it('shows the backlog list on its badge when the title is tracked there', () => {
    render(<GameCard {...props({ backlogLists: ['gm'] })} />)
    expect(screen.getByText('🔖 GM')).toBeInTheDocument()
  })

  it('collapses more than one backlog list into a "+N" count on the badge, revealing the full list on hover', async () => {
    render(<GameCard {...props({ backlogLists: ['gm', 'favorite'] })} />)
    expect(screen.getByText('🔖 GM +1')).toBeInTheDocument()
    await userEvent.hover(screen.getByRole('button', { name: 'In your backlog: GM, Favorite' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('GM, Favorite')
  })

  it('shows this title\'s own tags on a badge', () => {
    render(<GameCard {...props({ gameTags: ['live'] })} />)
    expect(screen.getByText('🏷 live')).toBeInTheDocument()
  })

  it('collapses more than one tag into a "+N" count on the badge, revealing the full list on hover', async () => {
    render(<GameCard {...props({ gameTags: ['live', 'heavy'] })} />)
    expect(screen.getByText('🏷 live +1')).toBeInTheDocument()
    await userEvent.hover(screen.getByRole('button', { name: 'Tagged: live, heavy' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('live, heavy')
  })

  it('shows no tag badge when the title has no tags', () => {
    render(<GameCard {...props({ gameTags: [] })} />)
    expect(screen.queryByText(/🏷/)).toBeNull()
  })

  it('shows the time left when the deadline is under a day away', () => {
    render(<GameCard {...props({ game: { ...game, deadlineAt: '2026-06-26T15:00:00Z' } })} />)
    expect(screen.getByText(/5h left/)).toBeInTheDocument()
  })

  it('does not show a deadline days away', () => {
    render(<GameCard {...props({ game: { ...game, deadlineAt: '2026-06-30T10:00:00Z' } })} />)
    expect(screen.queryByText(/left/)).toBeNull()
  })

  it('honors a configured deadlineSoonHours threshold instead of the 24h default', () => {
    // 5h away: shows by default, but not once the threshold is lowered below it
    const deadlineAt = '2026-06-26T15:00:00Z'
    render(<GameCard {...props({ game: { ...game, deadlineAt }, deadlineSoonHours: 4 })} />)
    expect(screen.queryByText(/left/)).toBeNull()
  })

  it('flags a deadline that a raised threshold now covers', () => {
    // 2 days (48h) away: hidden by default, but shown once the threshold covers it
    const deadlineAt = '2026-06-28T10:00:00Z'
    render(<GameCard {...props({ game: { ...game, deadlineAt }, deadlineSoonHours: 72 })} />)
    expect(screen.getByText(/left/)).toBeInTheDocument()
  })

  it('calls onCyclePriority when the priority icon is clicked, showing the neutral glyph first', async () => {
    const onCyclePriority = jest.fn()
    render(<GameCard {...props({ onCyclePriority })} />)
    const button = screen.getByRole('button', { name: /pin to the top/i })
    expect(button).toHaveTextContent('☆')
    await userEvent.click(button)
    expect(onCyclePriority).toHaveBeenCalledWith('bga:1')
  })

  it('shows the pin glyph once pinned, with a label describing the next click', () => {
    render(<GameCard {...props({ priority: 'pinned' })} />)
    const button = screen.getByRole('button', { name: /pinned.*sink/i })
    expect(button).toHaveTextContent('★')
  })

  it('shows the sink glyph once sunk, with a label describing the next click', () => {
    render(<GameCard {...props({ priority: 'sunk' })} />)
    const button = screen.getByRole('button', { name: /sunk.*clear/i })
    expect(button).toHaveTextContent('▼')
  })

  it('makes the whole card a link to the game, and calls onOpen so the dashboard can hide it', async () => {
    const onOpen = jest.fn()
    render(<GameCard {...props({ onOpen })} />)
    const link = screen.getByRole('link', { name: 'Open Wingspan' })
    expect(link).toHaveAttribute('href', game.gameUrl)
    link.addEventListener('click', e => e.preventDefault()) // jsdom can't navigate
    await userEvent.click(link)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('shows a note and saves an edited one', async () => {
    const onSaveNote = jest.fn()
    render(<GameCard {...props({ note: 'build mines', onSaveNote })} />)
    await userEvent.click(screen.getByText(/build mines/))
    const input = screen.getByRole('textbox', { name: /note for wingspan/i })
    await userEvent.clear(input)
    await userEvent.type(input, 'go for trains{Control>}{Enter}{/Control}')
    expect(onSaveNote).toHaveBeenCalledWith('bga:1', 'go for trains')
  })

  // Wherever a note is edited it is the same window as the banner's Edit ›, with
  // the same things in it: ordering lines by dragging, markers, + Line
  describe('the note editor window', () => {
    it('opens as a dialog with the lines, their markers and handles, not a small field', async () => {
      render(<GameCard {...props({ note: '🎯 first\nsecond', onSaveNote: jest.fn() })} />)
      await userEvent.click(screen.getByText(/first/))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getAllByRole('textbox')).toHaveLength(2)
      expect(screen.getByRole('button', { name: 'Mark line 1: goal' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Drag line 2 to move it' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '+ Line' })).toBeInTheDocument()
    })

    it('saves the order and the markers set in it', async () => {
      const onSaveNote = jest.fn()
      render(<GameCard {...props({ note: 'first\nsecond', onSaveNote })} />)
      await userEvent.click(screen.getByText(/first/))
      fireEvent.keyDown(screen.getAllByRole('textbox')[1], { key: 'ArrowUp', altKey: true })
      await userEvent.click(screen.getByRole('button', { name: 'Mark line 1: none' }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(onSaveNote).toHaveBeenCalledWith('bga:1', '🎯 second\nfirst')
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('closes without writing the note again when nothing changed', async () => {
      const onSaveNote = jest.fn()
      render(<GameCard {...props({ note: 'build mines', onSaveNote })} />)
      await userEvent.click(screen.getByText(/build mines/))
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onSaveNote).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('saves on Escape and on a click outside, like the banner\'s editor', async () => {
      const onSaveNote = jest.fn()
      render(<GameCard {...props({ note: 'build mines', onSaveNote })} />)
      await userEvent.click(screen.getByText(/build mines/))
      await userEvent.type(screen.getByRole('textbox'), ' fast')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onSaveNote).toHaveBeenCalledWith('bga:1', 'build mines fast')
    })

    it('✕ in its corner closes it without saving what was typed', async () => {
      const onSaveNote = jest.fn()
      render(<GameCard {...props({ note: 'build mines', onSaveNote })} />)
      await userEvent.click(screen.getByText(/build mines/))
      await userEvent.type(screen.getByRole('textbox'), ' fast')
      await userEvent.click(screen.getByRole('button', { name: 'Close without saving' }))
      expect(onSaveNote).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('has Delete for an existing note, and none when there is no note yet', async () => {
      const onSaveNote = jest.fn()
      const { unmount } = render(<GameCard {...props({ note: 'build mines', onSaveNote })} />)
      await userEvent.click(screen.getByText(/build mines/))
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /delete the note/i }))
      expect(onSaveNote).toHaveBeenCalledWith('bga:1', '')
      unmount()
      render(<GameCard {...props({ onSaveNote })} />)
      await userEvent.click(screen.getByRole('button', { name: /add a note/i }))
      expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /delete the note/i })).toBeNull()
    })

    it('is the same window from a row\'s pencil', async () => {
      render(<GameRow {...props({ game: { ...game, myTurn: false, currentPlayer: 'alice' }, note: 'ask alice\nthen bob', onSaveNote: jest.fn() })} />)
      await userEvent.click(screen.getByRole('button', { name: /edit the note/i }))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Mark line 2: none' })).toBeInTheDocument()
    })
  })

  // The note is shown on the game page itself now (game-notes-banner
  // userscript), so the dashboard no longer stops on a popup first.
  it('opens a game that has a note straight away, without a popup', async () => {
    const onOpen = jest.fn()
    render(<GameCard {...props({ note: 'go for trains', onOpen })} />)
    const link = screen.getByRole('link', { name: 'Open Wingspan' })
    let navigated = false
    link.addEventListener('click', e => { navigated = !e.defaultPrevented; e.preventDefault() })
    await userEvent.click(link)
    expect(navigated).toBe(true)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('lets a long list of player names wrap instead of cutting it off', () => {
    const long = { ...game, players: ['A Very Long Player Name That Would Otherwise Overflow', 'Another Quite Long One Too'] }
    render(<GameCard {...props({ game: long })} />)
    const line = screen.getByText(/A Very Long Player Name/)
    expect(line.closest('div')).not.toHaveClass('truncate')
  })
})

describe('GameRow', () => {
  const waiting: Game = { ...game, myTurn: false, currentPlayer: 'alice', lastMoveAt: new Date('2026-06-15T10:00:00Z'), lastMoveAgo: '11 days ago' }

  it('shows who is up and marks a slow opponent', () => {
    render(<GameRow {...props({ game: waiting })} />)
    expect(screen.getByRole('link', { name: 'alice' })).toBeInTheDocument()
    expect(screen.getByText(/⏱ 11 days ago/)).toBeInTheDocument()
  })

  it('lists every player, not just the one currently up', () => {
    render(<GameRow {...props({ game: waiting })} />)
    const aliceLink = screen.getByRole('link', { name: 'alice' })
    expect(aliceLink).toHaveClass('font-semibold')
    expect(screen.getByRole('link', { name: 'bob' })).toBeInTheDocument()
  })

  it('shows an avatar for every player at the table, not just the one currently up', () => {
    const withAvatars = { ...waiting, playerAvatars: { alice: 'https://example.com/alice.jpg', bob: 'https://example.com/bob.jpg' } }
    const { container } = render(<GameRow {...props({ game: withAvatars })} />)
    const images = container.querySelectorAll('img')
    expect(images).toHaveLength(2)
  })

  it('still lists every player when no one is resolved as currently up, with none highlighted', () => {
    const ambiguous = { ...waiting, currentPlayer: undefined }
    render(<GameRow {...props({ game: ambiguous })} />)
    expect(screen.getByRole('link', { name: 'alice' })).not.toHaveClass('font-semibold')
    expect(screen.getByRole('link', { name: 'bob' })).toBeInTheDocument()
  })

  it('adds a note from the pencil button', async () => {
    const onSaveNote = jest.fn()
    render(<GameRow {...props({ game: waiting, onSaveNote })} />)
    await userEvent.click(screen.getByRole('button', { name: /add a note/i }))
    await userEvent.type(screen.getByRole('textbox'), 'ask alice{Control>}{Enter}{/Control}')
    expect(onSaveNote).toHaveBeenCalledWith('bga:1', 'ask alice')
  })

  // The row hides the full note text and its delete button below `md`, so
  // without its own compact delete button, removing a note here meant
  // opening the keyboard just to clear and blur the editor
  it('deletes an existing note directly, without opening the editor first', async () => {
    const onSaveNote = jest.fn()
    render(<GameRow {...props({ game: waiting, note: 'ask alice', onSaveNote })} />)
    await userEvent.click(screen.getByRole('button', { name: /delete the note/i }))
    expect(onSaveNote).toHaveBeenCalledWith('bga:1', '')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  // Below `md` the text beside the name is hidden, so a note written on the
  // game's own page looked missing on a phone: it has its own line instead
  it('shows the note text on its own line for narrow screens, not just a ✎', () => {
    render(<GameRow {...props({ game: waiting, note: 'ask alice' })} />)
    const texts = screen.getAllByText('ask alice')
    expect(texts.some(el => el.className.includes('md:hidden'))).toBe(true)
  })

  it('still opens the editor from the pencil button when a note already exists', async () => {
    const onSaveNote = jest.fn()
    render(<GameRow {...props({ game: waiting, note: 'ask alice', onSaveNote })} />)
    await userEvent.click(screen.getByRole('button', { name: /edit the note/i }))
    expect(screen.getByRole('textbox')).toHaveValue('ask alice')
  })

  // This row is already packed with shrink-0 icons — a wide "+ label" text
  // pill here overflowed into the timestamp next to it. A small icon, same
  // size as the row's other compact affordances, doesn't.
  it('shows the table-label affordance as a small icon, not the wide "+ label" text pill', () => {
    render(<GameRow {...props({ game: waiting, onSaveTableLabel: jest.fn() })} />)
    const button = screen.getByRole('button', { name: /add a table label/i })
    expect(button).toHaveTextContent('🏷')
    expect(button).not.toHaveTextContent('label')
  })

  it('truncates a long table label instead of letting it push other row content around', () => {
    render(<GameRow {...props({ game: waiting, tableLabel: 'A very long table label indeed', onSaveTableLabel: jest.fn() })} />)
    expect(screen.getByRole('button', { name: 'A very long table label indeed' }).className).toContain('truncate')
  })

  // On narrow screens this zone (name + label icon) can be squeezed below its
  // children's combined natural width by the row's other shrink-0 siblings
  // (timestamp, progress bar, note, icon buttons). Without overflow-hidden here,
  // the overflow bleeds visibly into the next sibling instead of just clipping.
  it('clips its name/label zone instead of letting squeezed content bleed into the next row element', () => {
    render(<GameRow {...props({ game: waiting, onSaveTableLabel: jest.fn() })} />)
    const nameZone = screen.getByText(waiting.gameName).parentElement?.parentElement
    expect(nameZone?.className).toContain('overflow-hidden')
  })

  // A row crowded with every icon (progress bar, note, history, sink, pin)
  // could still squeeze the name down past legibility on a narrow phone
  // even with overflow-hidden — wrapping those controls to their own line
  // keeps the name readable instead of shrinking it to a sliver of a letter.
  it('gives the name zone a width floor and lets the row wrap instead of squeezing it away', () => {
    render(<GameRow {...props({ game: waiting })} />)
    const row = screen.getByText(waiting.gameName).closest('.relative.flex')
    expect(row?.className).toContain('flex-wrap')
    const nameZone = screen.getByText(waiting.gameName).parentElement?.parentElement
    expect(nameZone?.className).toMatch(/min-w-\[\d+px\]/)
  })

  // Neither means anything before a lobby has actually started — no turns
  // taken yet to estimate progress from, and no round played yet to leave
  // a note about.
  it('hides the progress bar and the note editor for a pending (not-yet-started) lobby', () => {
    const pending: Game = { ...waiting, pending: true, progress: { percent: 100, turnsSoFar: 1, estimatedTotalTurns: 1, sampleCount: 1, samples: [1], sameSizeOnly: false, sameSizeSampleCount: 0, totalSampleCount: 1 } }
    render(<GameRow {...props({ game: pending, onSaveNote: jest.fn() })} />)
    expect(screen.queryByText('100%')).toBeNull()
    expect(screen.queryByRole('button', { name: /add a note/i })).toBeNull()
  })

  it('lets a long list of player names wrap instead of cutting it off, waiting for a turn', () => {
    const long = { ...waiting, players: ['A Very Long Player Name That Would Otherwise Overflow', 'bob'] }
    render(<GameRow {...props({ game: long })} />)
    const line = screen.getByText(/A Very Long Player Name/)
    expect(line.closest('div')).not.toHaveClass('truncate')
  })

  it('lets a long list of player names wrap instead of cutting it off, in a pending lobby', () => {
    const pendingLong: Game = { ...waiting, pending: true, players: ['A Very Long Player Name That Would Otherwise Overflow', 'bob'] }
    render(<GameRow {...props({ game: pendingLong })} />)
    const line = screen.getByText(/A Very Long Player Name/)
    expect(line.closest('div')).not.toHaveClass('truncate')
  })
})

describe('note deletion', () => {
  it('deletes a note with the small ✕ button', async () => {
    const onSaveNote = jest.fn()
    render(<GameCard {...props({ note: 'build mines', onSaveNote })} />)
    await userEvent.click(screen.getByRole('button', { name: /delete the note/i }))
    expect(onSaveNote).toHaveBeenCalledWith('bga:1', '')
  })
})

describe('table label', () => {
  it('renders nothing when no onSaveTableLabel is given — not a GMed title', () => {
    render(<GameCard {...props({ tableLabel: 'Group A' })} />)
    expect(screen.queryByText('Group A')).toBeNull()
  })

  it('shows an "add" affordance when GMed but unlabeled yet', () => {
    render(<GameCard {...props({ onSaveTableLabel: jest.fn() })} />)
    expect(screen.getByRole('button', { name: /add a table label/i })).toBeInTheDocument()
  })

  it('shows the label itself once set', () => {
    render(<GameCard {...props({ tableLabel: 'Group A', onSaveTableLabel: jest.fn() })} />)
    expect(screen.getByText('Group A')).toBeInTheDocument()
  })

  it('saves a new label on Enter', async () => {
    const onSaveTableLabel = jest.fn()
    render(<GameCard {...props({ onSaveTableLabel })} />)
    await userEvent.click(screen.getByRole('button', { name: /add a table label/i }))
    await userEvent.type(screen.getByLabelText('Table label for Wingspan'), 'with Janek{Enter}')
    expect(onSaveTableLabel).toHaveBeenCalledWith('bga:1', 'with Janek')
  })

  it('stays independent of the round-planning note — setting one does not touch the other', async () => {
    const onSaveNote = jest.fn()
    const onSaveTableLabel = jest.fn()
    render(<GameCard {...props({ note: 'build mines', onSaveNote, tableLabel: 'Group A', onSaveTableLabel })} />)
    await userEvent.click(screen.getByText('Group A'))
    await userEvent.clear(screen.getByLabelText('Table label for Wingspan'))
    await userEvent.type(screen.getByLabelText('Table label for Wingspan'), 'Group B{Enter}')
    expect(onSaveTableLabel).toHaveBeenCalledWith('bga:1', 'Group B')
    expect(onSaveNote).not.toHaveBeenCalled()
    expect(screen.getByText(/build mines/)).toBeInTheDocument()
  })
})

describe('progress bar', () => {
  const withProgress = { ...game, progress: { percent: 42, turnsSoFar: 21, estimatedTotalTurns: 50, sampleCount: 3, samples: [45, 50, 55], sameSizeOnly: false } }

  it('shows the percent when progress data is available', () => {
    render(<GameCard {...props({ game: withProgress })} />)
    expect(screen.getByText('42%')).toBeInTheDocument()
  })

  it('does not render anything when there is no progress estimate', () => {
    render(<GameCard {...props()} />)
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it('reveals the basis actually used on hover, as a single line per choice', async () => {
    render(<GameCard {...props({ game: withProgress })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('Turn 21 of an estimated 50')
    // the pool actually used (3 games of this type, not same-size) is named, not the unused one
    expect(tooltip).toHaveTextContent('3 games of this type')
    expect(tooltip).not.toHaveTextContent(/with the same player count/)
    expect(screen.getByText(/3 games of this type/)).toHaveClass('text-amber-400') // the weaker fallback, so amber
    // and the method actually used (a real turn count, not time) is named, not "time-based"
    expect(tooltip).toHaveTextContent('Turn-based estimate')
    expect(tooltip).not.toHaveTextContent(/time-based estimate/i)
    expect(screen.getByText(/turn-based estimate/i)).toHaveClass('text-green-400') // the stronger basis, so green
  })

  it('names the same-player-count pool, not "games of this type", when the estimate was restricted to it', async () => {
    const sameSizeProgress = { percent: 42, turnsSoFar: 21, estimatedTotalTurns: 50, sampleCount: 2, samples: [45, 55], sameSizeOnly: true, sameSizeSampleCount: 2, totalSampleCount: 5 }
    render(<GameCard {...props({ game: { ...game, progress: sameSizeProgress } })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('2 with the same player count')
    expect(tooltip).not.toHaveTextContent(/games of this type/)
    expect(screen.getByText(/2 with the same player count/)).toHaveClass('text-green-400') // same player count is the stronger match, so green
  })

  it('shows the projected time left on hover, when an eta is available', async () => {
    const withEta = { ...withProgress.progress, etaSeconds: 3 * 86400 + 3600 }
    render(<GameCard {...props({ game: { ...game, progress: withEta } })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).toHaveTextContent('~3 days left')
  })

  it('says "any time now" instead of "0 days left" once the eta has elapsed', async () => {
    const dueNow = { ...withProgress.progress, etaSeconds: 0 }
    render(<GameCard {...props({ game: { ...game, progress: dueNow } })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).toHaveTextContent('any time now')
  })

  it('does not show a time-left line when there is no eta', async () => {
    render(<GameCard {...props({ game: withProgress })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).not.toHaveTextContent(/left/)
  })

  it('flags a low sample count with a "~" on the percent and a warning in the tooltip', async () => {
    const thin = { ...withProgress.progress, sampleCount: 2, samples: [45, 55] }
    render(<GameCard {...props({ game: { ...game, progress: thin } })} />)
    expect(screen.getByText('~42%')).toBeInTheDocument()
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).toHaveTextContent('only 2 games to compare against')
  })

  it('does not flag a sample count at the low-sample threshold', () => {
    const justEnough = { ...withProgress.progress, sampleCount: 3, samples: [40, 45, 55] }
    render(<GameCard {...props({ game: { ...game, progress: justEnough } })} />)
    expect(screen.getByText('42%')).toBeInTheDocument()
    expect(screen.queryByText('~42%')).toBeNull()
  })

  it('notes a moderate sample size in the tooltip without the "~" or the amber warning', async () => {
    const moderate = { ...withProgress.progress, sampleCount: 6, samples: [40, 45, 50, 52, 55, 58] }
    render(<GameCard {...props({ game: { ...game, progress: moderate } })} />)
    expect(screen.queryByText('~42%')).toBeNull()
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('6 games to compare against — moderate sample')
    expect(tooltip).not.toHaveTextContent(/⚠/)
  })

  it('shows neither the "~" nor a sample-size note once the sample is solid', async () => {
    const solid = { ...withProgress.progress, sampleCount: 12, samples: Array(12).fill(45) }
    render(<GameCard {...props({ game: { ...game, progress: solid } })} />)
    expect(screen.queryByText('~42%')).toBeNull()
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).not.toHaveTextContent(/compare against/)
  })

  it('renders the compact form on a row', () => {
    render(<GameRow {...props({ game: { ...withProgress, myTurn: false } })} />)
    expect(screen.getByText('42%')).toBeInTheDocument()
  })

  it('says "Move" instead of "Turn" for 18xx, since that\'s an action-log count, not a turn', async () => {
    const eighteenxxGame = { ...withProgress, platform: 'eighteenxx' as const }
    render(<GameCard {...props({ game: eighteenxxGame })} />)
    const bar = screen.getByLabelText(/move 21 of an estimated 50/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).toHaveTextContent(/^Move 21/)
  })

  it('says the total is exact, not estimated, for a platform that reports it directly (choochoo)', async () => {
    const exactProgress = { percent: 83, turnsSoFar: 5, estimatedTotalTurns: 6, sampleCount: 0, samples: [], sameSizeOnly: false, exact: true }
    const choochooGame = { ...game, platform: 'choochoo' as const, progress: exactProgress }
    render(<GameCard {...props({ game: choochooGame })} />)
    const bar = screen.getByLabelText(/turn 5 of 6/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Turn 5 of 6 (reported by the game itself)')
  })

  it('clearly labels a time-based estimate as such, and does not say "turn"/"move"', async () => {
    const timeBasedProgress = { percent: 33, turnsSoFar: 86400, estimatedTotalTurns: 3 * 86400, sampleCount: 2, samples: [2 * 86400, 4 * 86400], sameSizeOnly: false, timeBased: true }
    const bgaGame = { ...game, progress: timeBasedProgress }
    render(<GameCard {...props({ game: bgaGame })} />)
    const bar = screen.getByLabelText(/time-based estimate/i)
    await userEvent.hover(bar)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent(/1 day in.*typically takes about 3 days/i)
    expect(tooltip).toHaveTextContent(/time-based estimate/i)
    expect(screen.getByText(/time-based estimate/i)).toHaveClass('text-amber-400') // the weaker fallback, so amber
    expect(tooltip).not.toHaveTextContent(/turn \d/i)
    expect(tooltip).not.toHaveTextContent(/turn-based estimate/i)
  })

  it("shows the game's real turn count alongside a time-based estimate, when known", async () => {
    const timeBasedProgress = {
      percent: 33, turnsSoFar: 86400, estimatedTotalTurns: 3 * 86400, sampleCount: 2, samples: [2 * 86400, 4 * 86400], sameSizeOnly: false, timeBased: true,
      actualTurnsSoFar: 12,
    }
    const bgaGame = { ...game, progress: timeBasedProgress }
    render(<GameCard {...props({ game: bgaGame })} />)
    const bar = screen.getByLabelText(/time-based estimate/i)
    await userEvent.hover(bar)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent(/turn 12/i)
    expect(screen.getByLabelText(/turn 12 so far/i)).toBeInTheDocument()
  })

  it('fades a time-based bar to tell it apart from a real turn/move count', () => {
    const timeBasedProgress = { percent: 33, turnsSoFar: 86400, estimatedTotalTurns: 3 * 86400, sampleCount: 2, samples: [2 * 86400, 4 * 86400], sameSizeOnly: false, timeBased: true }
    const bgaGame = { ...game, progress: timeBasedProgress }
    render(<GameCard {...props({ game: bgaGame })} />)
    const bar = screen.getByLabelText(/time-based estimate/i)
    expect(bar.firstElementChild).toHaveClass('opacity-60')
  })

  it('is a real button, not a span, so a tap wins over the card-link underneath it', () => {
    render(<GameCard {...props({ game: withProgress })} />)
    expect(screen.getByLabelText(/turn 21 of an estimated 50/i).tagName).toBe('BUTTON')
  })

  it('does not open the game when the bar itself is clicked', async () => {
    const onOpen = jest.fn()
    render(<GameCard {...props({ game: withProgress, onOpen })} />)
    await userEvent.click(screen.getByLabelText(/turn 21 of an estimated 50/i))
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('toggles the tooltip open and closed on tap/click, instead of requiring a long press', () => {
    // A bare click, not userEvent.click — that also simulates the pointer
    // hovering in first, which is exactly the real-mouse case this test
    // isn't after (covered separately below); this one is the touch-tap path.
    render(<GameCard {...props({ game: withProgress })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.click(bar)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    fireEvent.click(bar)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('ignores a touch tap\'s own synthetic mouse-enter, so the tap and its toggle do not fight each other', () => {
    render(<GameCard {...props({ game: withProgress })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    // Real touch devices fire a synthetic mouseenter-equivalent right before
    // the click; simulate that explicitly via a non-mouse pointerType, which
    // the component is meant to ignore (only a real mouse hover counts).
    fireEvent.pointerEnter(bar, { pointerType: 'touch' })
    fireEvent.click(bar)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
  })

  it('shows the tooltip on real mouse hover, independent of the tap toggle', async () => {
    render(<GameCard {...props({ game: withProgress })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    await userEvent.hover(bar)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    await userEvent.unhover(bar)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('gives the bar a bigger tap target than its visible size, via padding offset by a matching negative margin', () => {
    render(<GameCard {...props({ game: withProgress })} />)
    const bar = screen.getByLabelText(/turn 21 of an estimated 50/i)
    expect(bar).toHaveClass('p-1.5', '-m-1.5')
  })

  it('shows a quiet warning instead of a bar when the last read failed', () => {
    const errored = { ...game, progressError: 'timed out waiting for the game state' }
    render(<GameCard {...props({ game: errored })} />)
    expect(screen.getByText('⚠')).toBeInTheDocument()
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it('reveals the failure reason on hover', async () => {
    const errored = { ...game, progressError: 'timed out waiting for the game state' }
    render(<GameCard {...props({ game: errored })} />)
    await userEvent.hover(screen.getByText('⚠'))
    expect(screen.getByRole('tooltip')).toHaveTextContent('timed out waiting for the game state')
  })

  it('shows nothing at all when there is neither an estimate nor an error (the common case)', () => {
    render(<GameCard {...props()} />)
    expect(screen.queryByText('⚠')).toBeNull()
    expect(screen.queryByText(/%/)).toBeNull()
  })
})

describe('GameCardCompact', () => {
  it("shows the note's text, not just an edit icon — there's room for it in a card, unlike GameRow", () => {
    render(<GameCardCompact {...props({ note: 'remember to bid low' })} rank={2} />)
    expect(screen.getByText(/remember to bid low/)).toBeInTheDocument()
  })

  it('lets long player names wrap instead of cutting them off', () => {
    const long = { ...game, players: ['A Very Long Player Name That Would Otherwise Overflow'] }
    render(<GameCardCompact {...props({ game: long })} rank={2} />)
    const line = screen.getByText(/A Very Long Player Name/)
    expect(line.closest('div')).not.toHaveClass('truncate')
  })

  it('labels the rank badge for screen readers', () => {
    render(<GameCardCompact {...props()} rank={5} />)
    expect(screen.getByLabelText('#5')).toBeInTheDocument()
  })
})

describe('history link', () => {
  it('links a card and a row to the game history page, with the BGA game id', () => {
    const withKey = { ...game, gameKey: '1248' }
    const { unmount } = render(<GameCard {...props({ game: withKey })} />)
    expect(screen.getByRole('link', { name: /your history of wingspan/i })).toHaveAttribute('href', '/history/game?platform=bga&name=Wingspan&key=1248')
    unmount()
    render(<GameRow {...props({ game: { ...withKey, myTurn: false } })} />)
    expect(screen.getByRole('link', { name: /your history of wingspan/i })).toBeInTheDocument()
  })
})
