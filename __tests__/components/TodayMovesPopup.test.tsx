import { useRef } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TodayMovesPopup from '@/components/TodayMovesPopup'
import { Game } from '@/lib/types'

function game(id: string, overrides: Partial<Game> = {}): Game {
  return {
    id, platform: 'bga', gameName: id, myTurn: true,
    lastMoveAt: new Date(), lastMoveAgo: '', urgent: false,
    gameUrl: `https://example.com/${id}`, platformUrl: '', players: [],
    ...overrides,
  }
}

function Harness({ games, finishedTodayCount, onClose, tableLabels }: { games: Game[]; finishedTodayCount?: number; onClose: () => void; tableLabels?: Record<string, string> }) {
  const anchorRef = useRef<HTMLButtonElement>(null)
  return (
    <div>
      <button ref={anchorRef}>trigger</button>
      <TodayMovesPopup games={games} finishedTodayCount={finishedTodayCount} tableLabels={tableLabels} anchorRef={anchorRef} onClose={onClose} />
    </div>
  )
}

describe('TodayMovesPopup', () => {
  it('lists only games with moves today, busiest first', () => {
    render(<Harness games={[
      game('1', { gameName: 'Quiet Game', moveCountToday: 2 }),
      game('2', { gameName: 'No Moves', moveCountToday: 0 }),
      game('3', { gameName: 'Busy Game', moveCountToday: 9 }),
    ]} onClose={() => {}} />)
    const links = screen.getAllByRole('link')
    expect(links.map(l => l.textContent)).toEqual(['BGABusy Game9', 'BGAQuiet Game2'])
  })

  it('shows the table label and map so same-titled tables can be told apart', () => {
    render(<Harness
      games={[
        game('1', { gameName: 'Azul', moveCountToday: 4 }),
        game('2', { gameName: 'Azul', moveCountToday: 2 }),
        game('3', { gameName: 'Table Title', variant: 'Rust Belt', moveCountToday: 1 }),
      ]}
      tableLabels={{ '1': 'with Anna' }}
      onClose={() => {}}
    />)
    const rows = screen.getAllByRole('link').map(l => l.textContent)
    expect(rows[0]).toContain('with Anna')
    expect(rows[1]).not.toContain('with Anna')
    expect(rows[2]).toContain('Rust Belt')
  })

  it('does not show title tags such as "heavy", only the label that tells tables apart', () => {
    render(<Harness
      games={[game('1', { gameName: 'Azul', moveCountToday: 4 })]}
      tableLabels={{ '1': 'with Anna' }}
      onClose={() => {}}
    />)
    const row = screen.getByRole('link').textContent ?? ''
    expect(row).toContain('with Anna')
    expect(row).not.toContain('🏷')
  })

  it('says so when nothing moved today', () => {
    render(<Harness games={[game('1', { moveCountToday: 0 })]} onClose={() => {}} />)
    expect(screen.getByText(/No moves yet today/)).toBeInTheDocument()
  })

  it('links each game to its own gameUrl, opening BGA in the same tab', () => {
    render(<Harness games={[
      game('1', { gameName: 'BGA Game', platform: 'bga', moveCountToday: 1, gameUrl: 'https://bga.example/1' }),
      game('2', { gameName: 'Rally Game', platform: 'rally', moveCountToday: 1, gameUrl: 'https://rally.example/2' }),
    ]} onClose={() => {}} />)
    const bga = screen.getByRole('link', { name: /BGA Game/ })
    expect(bga).toHaveAttribute('href', 'https://bga.example/1')
    expect(bga).toHaveAttribute('target', '_self')
    const rally = screen.getByRole('link', { name: /Rally Game/ })
    expect(rally).toHaveAttribute('target', '_blank')
  })

  it('closes on its own close button', async () => {
    const onClose = jest.fn()
    render(<Harness games={[game('1', { moveCountToday: 3 })]} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("shows games finished today separately from each active game's own count", () => {
    render(<Harness games={[game('1', { gameName: 'Still Going', moveCountToday: 2 })]} finishedTodayCount={5} onClose={() => {}} />)
    expect(screen.getByText('Games finished today')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('does not say "no moves" when only finished games moved today', () => {
    render(<Harness games={[]} finishedTodayCount={3} onClose={() => {}} />)
    expect(screen.queryByText(/No moves yet today/)).not.toBeInTheDocument()
  })
})
