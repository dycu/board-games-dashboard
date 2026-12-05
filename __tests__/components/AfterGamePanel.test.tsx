import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AfterGamePanel, { AfterGameBanner } from '@/components/AfterGamePanel'
import { OpponentsProvider } from '@/components/OpponentsProvider'
import { ReviewGame } from '@/lib/afterGame'

const game: ReviewGame = {
  id: 'yucata:77', platform: 'yucata', gameName: 'Oracle of Delphi - 12 Zeus Tiles - Beginner Map',
  gameType: 'Oracle of Delphi', gameUrl: 'https://www.yucata.de/en/game/77', players: ['Bob'],
}

let posts: { url: string; body: any }[]

beforeEach(() => {
  posts = []
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PUT') posts.push({ url, body: JSON.parse(String(init.body)) })
    if (url === '/api/ranking' && init?.method === 'POST') {
      return { ok: true, json: async () => ({ ok: true, result: { before: { rank: 34, score: 7.4, tier: 'great', band: { index: 4, count: 6, size: 3 } }, after: { rank: 27, score: 7.9, tier: 'great', band: { index: 3, count: 6, size: 2 } }, total: 296 } }) }
    }
    if (url === '/api/opponents') return { ok: true, json: async () => ({ byPlatform: { yucata: { Bob: { tags: ['slow'], responseSamples: [3600, 7200, 5400, 10800] } }, bga: { Zed: { tags: ['friend'], responseSamples: [] } } } }) }
    if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
    return { ok: true, json: async () => ({ notes: {} }) }
  }) as unknown as typeof fetch
})

describe('AfterGamePanel', () => {
  it('shows the game itself, not the table title, as the heading', () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Oracle of Delphi' })).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
  })

  it('saves the rating against the game itself and shows how its position moved', async () => {
    const onDone = jest.fn()
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={onDone} />)
    await userEvent.click(screen.getByRole('button', { name: /^\+\+/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByText(/7\.9/)).toBeInTheDocument())
    const reaction = posts.find(p => p.url === '/api/ranking')!
    expect(reaction.body).toEqual({ action: 'reaction', ref: 'yucata:77', key: 'yucata:oracle of delphi', reaction: '++' })
    expect(screen.getByText(/place 4 → 3 of 6/)).toBeInTheDocument()
    // A nudge moves the game: the panel stays open to show where to, until Done
    expect(onDone).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('offers = (as expected) first, before − + ++', () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    const buttons = within(screen.getByRole('group', { name: 'Rating' })).getAllByRole('button')
    expect(buttons).toHaveLength(4)
    expect(buttons.map(b => b.querySelector('span')!.textContent)).toEqual(['=', '−', '+', '++'])
    expect(buttons[0]).toHaveTextContent('as expected')
  })

  it('saves = (as expected) like any rating, then closes at once: nothing moved to show', async () => {
    const onDone = jest.fn()
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={onDone} />)
    await userEvent.click(screen.getByRole('button', { name: /^= as expected/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(posts.find(p => p.url === '/api/ranking')!.body).toEqual({ action: 'reaction', ref: 'yucata:77', key: 'yucata:oracle of delphi', reaction: '=' })
  })

  it('a failed = save stays open with the error', async () => {
    const onDone = jest.fn()
    const ok = global.fetch as jest.Mock
    global.fetch = jest.fn(async (url: string, init?: RequestInit) =>
      url === '/api/ranking' && init?.method === 'POST'
        ? { ok: false, status: 500, json: async () => ({ error: 'KV down' }) }
        : ok(url, init)) as unknown as typeof fetch
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={onDone} />)
    await userEvent.click(screen.getByRole('button', { name: /^= as expected/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/KV down/)).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('after saving a nudge, offers duels to place it', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: /^\+ higher/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('link', { name: /A few duels will place it/ })).toBeInTheDocument()
  })

  // A nudge alone only says higher or lower; a few quick duels with the tier's games
  // put the game where it belongs, without leaving the panel
  describe('quick placing after a nudge', () => {
    const KEY = 'yucata:oracle of delphi'
    const others = ['bga:alpha', 'bga:bravo', 'bga:charlie', 'bga:delta', 'bga:echo']
    let tiers: Record<string, string>
    let duels: { a: string; b: string; winner: string | null }[]

    beforeEach(() => {
      tiers = Object.fromEntries([KEY, ...others].map(k => [k, 'great']))
      // the others have met each other, so they have ratings; the game itself has no duels yet
      duels = []
      for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) duels.push({ a: others[i], b: others[j], winner: others[i] })
      const base = global.fetch as jest.Mock
      global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
        // a copy each time, as a response from the server is
        if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ tiers: { ...tiers }, duels: [...duels], reactions: {} }) }
        if (url === '/api/ranking' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body))
          if (body.action === 'duel') { posts.push({ url, body }); duels.push({ a: body.a, b: body.b, winner: body.winner }); return { ok: true, json: async () => ({ ok: true }) } }
        }
        return base(url, init)
      }) as unknown as typeof fetch
    })

    const nudgeUp = async () => {
      await userEvent.click(screen.getByRole('button', { name: /^\+ higher/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    }
    const duelPosts = () => posts.filter(p => p.body.action === 'duel').map(p => p.body)

    it('offers duels with the tier\'s games once the nudge is saved, naming how many', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await nudgeUp()
      const quick = await screen.findByTestId('quick-place')
      // six games in the tier: about four duels settle one
      expect(quick).toHaveTextContent('Place it · duel 1 of 4')
      expect(within(quick).getByRole('button', { name: 'Oracle of Delphi' })).toBeInTheDocument()
      expect(within(quick).getByRole('button', { name: 'About equal' })).toBeInTheDocument()
    })

    it('records each answer as an ordinary duel and goes on to the next, until the game is placed', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await nudgeUp()
      for (let n = 1; n <= 4; n++) {
        const quick = await screen.findByText(`Place it · duel ${n} of 4`)
        await userEvent.click(within(quick.closest('[data-testid="quick-place"]') as HTMLElement).getByRole('button', { name: 'Oracle of Delphi' }))
        await waitFor(() => expect(duelPosts()).toHaveLength(n))
      }
      expect(await screen.findByText('Placed')).toBeInTheDocument()
      expect(duelPosts().every(d => d.a === KEY && d.b !== KEY && d.winner === KEY)).toBe(true)
      expect(new Set(duelPosts().map(d => d.b)).size).toBe(4) // a new opponent each time
    })

    it('"About equal" records a tie', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await nudgeUp()
      await userEvent.click(await screen.findByRole('button', { name: 'About equal' }))
      await waitFor(() => expect(duelPosts()).toHaveLength(1))
      expect(duelPosts()[0].winner).toBeNull()
    })

    it('"Stop here" ends it, and says the Rank tab will ask for the rest', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await nudgeUp()
      await userEvent.click(await screen.findByRole('button', { name: 'Stop here' }))
      expect(screen.getByText('Placed')).toBeInTheDocument()
      expect(screen.getByText(/Rank tab will ask for the rest/)).toBeInTheDocument()
      expect(duelPosts()).toHaveLength(0)
    })

    it('is not offered for = (as expected), which moves nothing', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await userEvent.click(screen.getByRole('button', { name: /^= as expected/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(posts.some(p => p.body.action === 'reaction')).toBe(true))
      expect(screen.queryByTestId('quick-place')).toBeNull()
    })

    it('is not offered when the game has nobody to be compared with', async () => {
      tiers = { [KEY]: 'great' }
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await nudgeUp()
      await screen.findByText(/7\.9/)
      expect(screen.queryByTestId('quick-place')).toBeNull()
    })

    it('shows the error and stays on the same duel when an answer cannot be saved', async () => {
      const ok = global.fetch as jest.Mock
      global.fetch = jest.fn(async (url: string, init?: RequestInit) =>
        url === '/api/ranking' && init?.method === 'POST' && JSON.parse(String(init.body)).action === 'duel'
          ? { ok: false, status: 500, json: async () => ({ error: 'KV down' }) }
          : ok(url, init)) as unknown as typeof fetch
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      await nudgeUp()
      await userEvent.click(await screen.findByRole('button', { name: 'Oracle of Delphi' }))
      expect(await screen.findByText(/KV down/)).toBeInTheDocument()
      expect(screen.getByText('Place it · duel 1 of 4')).toBeInTheDocument()
    })
  })

  it('shows the nudge already given after this play', async () => {
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ reactions: { 'yucata:77': '+' } }) }
      return base(url, init)
    }) as unknown as typeof fetch
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^\+ higher/ })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('shows how long you usually wait for each player, with their tags', async () => {
    render(<OpponentsProvider><AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} /></OpponentsProvider>)
    expect(await screen.findByText(/You usually wait/)).toBeInTheDocument()
    expect(screen.getByText(/last 4 moves/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Waits after your last 4 moves/ })).toBeInTheDocument()
    expect(screen.getByText(/slow/)).toBeInTheDocument()
  })

  it('offers the tags made for people on other platforms too', async () => {
    render(<OpponentsProvider><AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} /></OpponentsProvider>)
    expect(await screen.findByTitle('Add the "friend" tag')).toBeInTheDocument()
  })

  it('draws the wait chart with a time scale, and has no explainer under the rating buttons', async () => {
    render(<OpponentsProvider><AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} /></OpponentsProvider>)
    expect(await screen.findByText(/typical/)).toBeInTheDocument()
    expect(screen.getByText('3h')).toBeInTheDocument() // the axis top for waits up to 3 hours
    expect(screen.queryByText(/small nudge/)).toBeNull()
  })

  describe('where it stands now: the places around it', () => {
    // Alpha beats everyone and Zulu loses to everyone; Oracle and M1..M6 are level, so they share one place
    const names = ['bga:alpha', 'yucata:oracle of delphi', 'bga:m1', 'bga:m2', 'bga:m3', 'bga:m4', 'bga:m5', 'bga:m6', 'bga:zulu']
    const tiers = Object.fromEntries(names.map(k => [k, 'great']))
    const duels: { a: string; b: string; winner: string }[] = []
    for (let r = 0; r < 6; r++) for (const k of names.slice(1)) duels.push({ a: 'bga:alpha', b: k, winner: 'bga:alpha' })
    for (let r = 0; r < 6; r++) for (const k of names.slice(0, -1)) duels.push({ a: k, b: 'bga:zulu', winner: k })
    const middle = names.slice(1, -1)
    for (let r = 0; r < 2; r++) for (let i = 0; i < middle.length; i++) for (let j = i + 1; j < middle.length; j++) {
      duels.push({ a: middle[i], b: middle[j], winner: middle[i] }); duels.push({ a: middle[j], b: middle[i], winner: middle[j] })
    }
    beforeEach(() => {
      const base = global.fetch as jest.Mock
      global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ tiers, duels, reactions: {} }) }
        return base(url, init)
      }) as unknown as typeof fetch
    })

    it('shows the place above and below, the game itself, and who it shares its place with', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      const standing = await screen.findByTestId('standing')
      expect(within(standing).getByTestId('place-above')).toHaveTextContent('Place above (place 1): Alpha · BGA')
      expect(within(standing).getByTestId('place-below')).toHaveTextContent('Place below (place 3): Zulu · BGA')
      expect(standing.querySelector('[aria-current="true"]')).toHaveTextContent('Oracle of Delphi')
      const same = within(standing).getByTestId('place-same')
      expect(same).toHaveTextContent('Shares its place with')
      expect(same).toHaveTextContent('+3 more') // six others, three shown
      expect(standing).toHaveTextContent('place 2 of 3 in its tier')
    })

    it('a place of one game shows just that game, with no list to open', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      const above = await screen.findByTestId('place-above')
      expect(above).not.toHaveTextContent('more')
      expect(within(above).queryByRole('button')).toBeNull()
    })

    it('opens every game of a place in a popup, which closes without closing the panel', async () => {
      const onClose = jest.fn()
      render(<AfterGamePanel game={game} onClose={onClose} onDone={() => {}} />)
      await userEvent.click(await screen.findByRole('button', { name: 'Show all 6 games in your place' }))
      const popup = await screen.findByRole('dialog', { name: /Your place 2 of 3 in Great/ })
      expect(within(popup).getAllByRole('listitem').map(li => li.textContent)).toEqual(
        ['M1 · BGA', 'M2 · BGA', 'M3 · BGA', 'M4 · BGA', 'M5 · BGA', 'M6 · BGA'], // alphabetical: no order inside a place
      )
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('dialog', { name: /Your place 2 of 3/ })).toBeNull()
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByTestId('standing')).toBeInTheDocument()
    })

    it('says so when the game is in the best place of its tier', async () => {
      const base = global.fetch as jest.Mock
      // the tests above cover the middle; here Oracle is made the clear winner
      const best = [...duels.filter(d => d.a !== 'yucata:oracle of delphi' && d.b !== 'yucata:oracle of delphi')]
      for (let r = 0; r < 8; r++) for (const k of names.filter(n => n !== 'yucata:oracle of delphi')) best.push({ a: 'yucata:oracle of delphi', b: k, winner: 'yucata:oracle of delphi' })
      global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ tiers, duels: best, reactions: {} }) }
        return base(url, init)
      }) as unknown as typeof fetch
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      expect(await screen.findByText('best place of its tier')).toBeInTheDocument()
    })
  })

  it('has no note field: notes are for judging the next move of a running game', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await screen.findByRole('button', { name: 'Save' })
    expect(screen.queryByLabelText('Note')).toBeNull()
    expect(screen.queryByPlaceholderText(/optional, e\.g\./)).toBeNull()
  })

  it('says a game with no tier is not ranked yet', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText(/Not ranked yet/)).toBeInTheDocument()
  })

  it('Skip closes it without saving a rating', async () => {
    const onClose = jest.fn()
    render(<AfterGamePanel game={game} onClose={onClose} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onClose).toHaveBeenCalled()
    expect(posts.find(p => p.url === '/api/ranking')).toBeUndefined()
  })
})

describe('AfterGameBanner', () => {
  const noop = () => {}

  it('floats under the top menu over the page, like the note banner, so it pushes nothing', () => {
    render(<AfterGameBanner game={game} remaining={1} onOpen={noop} onDismiss={noop} onDismissAll={noop} />)
    const bar = screen.getByRole('status')
    expect(bar.className).toMatch(/\bfixed\b/)
    expect(bar.className).toMatch(/\bleft-0\b/)
    expect(bar.getAttribute('style')).toContain('top')
    // above the Active page's sticky toolbar (z-30), below the detail panel (z-40)
    expect(bar.className).toContain('z-[35]')
  })

  it('opens the finished game in a new tab to check its end state, and keeps Rate it for afterwards', async () => {
    const onOpen = jest.fn()
    const onDismiss = jest.fn()
    render(<AfterGameBanner game={game} remaining={1} onOpen={onOpen} onDismiss={onDismiss} onDismissAll={noop} />)
    const link = screen.getByRole('link', { name: /finished/ })
    expect(link).toHaveAttribute('href', game.gameUrl)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    // following the link neither rates nor dismisses: the banner is still there to come back to
    link.addEventListener('click', e => e.preventDefault())
    await userEvent.click(link)
    expect(onOpen).not.toHaveBeenCalled()
    expect(onDismiss).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Rate it' }))
    expect(onOpen).toHaveBeenCalled()
  })

  it('offers Dismiss all only when several are waiting, and never Stop asking', async () => {
    const onAll = jest.fn()
    const { rerender } = render(<AfterGameBanner game={game} remaining={1} onOpen={noop} onDismiss={noop} onDismissAll={onAll} />)
    expect(screen.queryByRole('button', { name: /Dismiss all/ })).toBeNull()
    rerender(<AfterGameBanner game={game} remaining={3} onOpen={noop} onDismiss={noop} onDismissAll={onAll} />)
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss all 3' }))
    expect(screen.queryByRole('button', { name: /Stop asking/ })).toBeNull()
    expect(onAll).toHaveBeenCalled()
  })
})
