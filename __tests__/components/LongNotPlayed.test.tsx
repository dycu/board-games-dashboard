import { render, screen, fireEvent } from '@testing-library/react'
import LongNotPlayed from '@/components/LongNotPlayed'
import { LongNotPlayedRow } from '@/lib/backlog/longNotPlayed'

const row = (over: Partial<LongNotPlayedRow> = {}): LongNotPlayedRow => ({
  key: 'bga:carcassonne', platform: 'bga', gameName: 'Carcassonne', tier: 'top',
  lastPlayedAt: new Date(2026, 5, 15), plays: 12, gameUrl: 'https://boardgamearena.com/table?table=1',
  ...over,
})

const handlers = () => ({ onPlay: jest.fn(), onSnooze: jest.fn(), onNever: jest.fn(), onRestore: jest.fn() })

describe('LongNotPlayed', () => {
  it('shows name, tier chip, "last played <date>" and play count per row', () => {
    render(<LongNotPlayed rows={[row()]} hiddenForever={[]} {...handlers()} />)
    expect(screen.getByText('Top picks untouched 30+ days, Great 60+')).toBeInTheDocument()
    expect(screen.getByText('Carcassonne')).toBeInTheDocument()
    expect(screen.getByTitle('Tier: Top picks')).toBeInTheDocument()
    const date = new Date(2026, 5, 15).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    expect(screen.getByText(`last played ${date} · 12 plays`)).toBeInTheDocument()
  })

  it('shows "no history" when lastPlayedAt is null', () => {
    render(<LongNotPlayed rows={[row({ lastPlayedAt: null, plays: 0, gameUrl: null })]} hiddenForever={[]} {...handlers()} />)
    expect(screen.getByText('no history')).toBeInTheDocument()
  })

  it('a played game with no known date shows its plays, not "no history"', () => {
    render(<LongNotPlayed rows={[row({ lastPlayedAt: null, plays: 7 })]} hiddenForever={[]} {...handlers()} />)
    expect(screen.getByText('7 plays · not in recent history')).toBeInTheDocument()
    expect(screen.queryByText('no history')).toBeNull()
  })

  it('+ Play, Not now and Don\'t remind call their handlers with the row', () => {
    const h = handlers()
    const r = row()
    render(<LongNotPlayed rows={[r]} hiddenForever={[]} {...h} />)
    fireEvent.click(screen.getByRole('button', { name: '+ Play' }))
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Don’t remind' }))
    expect(h.onPlay).toHaveBeenCalledWith(r)
    expect(h.onSnooze).toHaveBeenCalledWith(r)
    expect(h.onNever).toHaveBeenCalledWith(r)
  })

  it('Hidden (N) is collapsed and lists hidden games with Restore', () => {
    const h = handlers()
    render(<LongNotPlayed rows={[]} hiddenForever={[{ key: 'bga:azul', name: 'Azul' }]} {...h} />)
    expect(screen.queryByText('Azul')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Hidden \(1\)/ }))
    expect(screen.getByText('Azul')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(h.onRestore).toHaveBeenCalledWith('bga:azul')
  })

  // It is a tab of its own now, so an empty one says so rather than showing a blank panel
  it('says nothing is waiting when there are no rows', () => {
    render(<LongNotPlayed rows={[]} hiddenForever={[]} {...handlers()} />)
    expect(screen.getByText(/Nothing long unplayed/)).toBeInTheDocument()
  })

  it('has no heading or card of its own, since it sits inside the Add games panel', () => {
    render(<LongNotPlayed rows={[row()]} hiddenForever={[]} {...handlers()} />)
    expect(screen.queryByRole('heading')).toBeNull()
  })
})
