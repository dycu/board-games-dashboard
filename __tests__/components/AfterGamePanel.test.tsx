import { render, screen, waitFor } from '@testing-library/react'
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
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: /^\+\+/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByText(/7\.9/)).toBeInTheDocument())
    const reaction = posts.find(p => p.url === '/api/ranking')!
    expect(reaction.body).toEqual({ action: 'reaction', ref: 'yucata:77', key: 'yucata:oracle of delphi', reaction: '++' })
    expect(screen.getByText(/place 4 → 3 of 6/)).toBeInTheDocument()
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

  it('shows where the game stands now, with the games just above and below it in its tier', async () => {
    const base = global.fetch as jest.Mock
    const tiers = { 'yucata:oracle of delphi': 'great', 'bga:sail': 'great', 'bga:brass': 'great', 'bga:azul': 'great', 'bga:catan': 'good' }
    const duels = [
      { a: 'bga:sail', b: 'bga:brass', winner: 'bga:sail' }, { a: 'bga:brass', b: 'yucata:oracle of delphi', winner: 'bga:brass' },
      { a: 'yucata:oracle of delphi', b: 'bga:azul', winner: 'yucata:oracle of delphi' }, { a: 'bga:sail', b: 'bga:azul', winner: 'bga:sail' },
    ]
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ tiers, duels, reactions: {} }) }
      return base(url, init)
    }) as unknown as typeof fetch
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    const standing = await screen.findByTestId('standing')
    expect(standing).toHaveTextContent('Sail · BGA')
    expect(standing).toHaveTextContent('Brass · BGA')
    expect(standing).toHaveTextContent('Azul · BGA')
    expect(standing).not.toHaveTextContent('Catan') // lower tier, not a neighbour
    expect(standing).toHaveTextContent(/place \d+ of \d+ in its tier/)
    expect(standing.querySelector('[aria-current="true"]')).toHaveTextContent('Oracle of Delphi')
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
    render(<AfterGameBanner game={game} remaining={1} onOpen={noop} onDismiss={noop} onDismissAll={noop} onStopAsking={noop} />)
    const bar = screen.getByRole('status')
    expect(bar.className).toMatch(/\bfixed\b/)
    expect(bar.className).toMatch(/\bleft-0\b/)
    expect(bar.getAttribute('style')).toContain('top')
    // above the Active page's sticky toolbar (z-30), below the detail panel (z-40)
    expect(bar.className).toContain('z-[35]')
  })

  it('offers Dismiss all only when several are waiting, and Stop asking always', async () => {
    const onAll = jest.fn(), onStop = jest.fn()
    const { rerender } = render(<AfterGameBanner game={game} remaining={1} onOpen={noop} onDismiss={noop} onDismissAll={onAll} onStopAsking={onStop} />)
    expect(screen.queryByRole('button', { name: /Dismiss all/ })).toBeNull()
    rerender(<AfterGameBanner game={game} remaining={3} onOpen={noop} onDismiss={noop} onDismissAll={onAll} onStopAsking={onStop} />)
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss all 3' }))
    await userEvent.click(screen.getByRole('button', { name: 'Stop asking' }))
    expect(onAll).toHaveBeenCalled()
    expect(onStop).toHaveBeenCalled()
  })
})
