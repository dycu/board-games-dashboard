import { render, screen } from '@testing-library/react'
import NoteLines from '@/components/NoteLines'
import GameCard, { GameItemProps } from '@/components/GameCard'
import type { Game } from '@/lib/types'

const bars = (container: HTMLElement) => container.querySelectorAll('[aria-hidden="true"].w-px')

describe('NoteLines', () => {
  it('sets the lines of a note apart with a thin bar between each', () => {
    const { container } = render(<p><NoteLines note={'🎯 goal\nnext\nremark'} /></p>)
    expect(bars(container)).toHaveLength(2)
    expect(container).toHaveTextContent('🎯 goalnextremark')
    expect(screen.getByText('next')).toBeInTheDocument()
  })

  it('is just the text for a note of one line', () => {
    const { container } = render(<p><NoteLines note="only this" /></p>)
    expect(bars(container)).toHaveLength(0)
    expect(container).toHaveTextContent('only this')
  })

  it('leaves out empty lines and the spaces around the rest', () => {
    const { container } = render(<p><NoteLines note={'  one  \n\n  two  '} /></p>)
    expect(bars(container)).toHaveLength(1)
    expect(screen.getByText('one')).toBeInTheDocument()
    expect(screen.getByText('two')).toBeInTheDocument()
  })
})

describe('a card\'s note', () => {
  const game: Game = {
    id: 'bga:1', platform: 'bga', gameName: 'Wingspan', myTurn: true, lastMoveAt: new Date(), lastMoveAgo: '1h ago',
    urgent: false, gameUrl: 'https://x/1', platformUrl: 'https://x', players: [],
  }
  const props = (over: Partial<GameItemProps>): GameItemProps => ({
    game, priority: 'none' as GameItemProps['priority'], onCyclePriority: () => {}, onOpen: () => {}, opponentSlowDays: 3,
    deadlineSoonHours: 24, now: Date.now(), backlogLists: [], gameTags: [], ...over,
  })

  it('shows its lines with bars between them, the same as on the game page', () => {
    const { container } = render(<GameCard {...props({ note: 'first\nsecond', onSaveNote: () => {} })} />)
    expect(bars(container)).toHaveLength(1)
  })
})
