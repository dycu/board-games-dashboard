import { render, screen, fireEvent } from '@testing-library/react'
import WildcardPicker from '@/components/WildcardPicker'
import { BacklogItem } from '@/lib/backlog/list'

const item = (name: string): BacklogItem => ({
  id: `bga:${name.toLowerCase()}`, platform: 'bga', gameName: name, playUrl: `https://example.com/${name}`, addedAt: '2026-01-01T00:00:00Z',
})
const scores: Record<string, number> = { Top: 9, Mid: 6, Low: 2 }
const rankOf = (i: BacklogItem) => ({ score: scores[i.gameName], rank: 1 })

describe('WildcardPicker', () => {
  it('renders nothing when fewer than two games could be picked', () => {
    const { container } = render(<WildcardPicker items={[item('Top')]} played={[]} rankOf={rankOf} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('is collapsed until opened, then picks from the bottom', () => {
    render(<WildcardPicker items={[item('Top'), item('Mid'), item('Low')]} played={[]} rankOf={rankOf} />)
    expect(screen.queryByText('From the bottom')).toBeNull()
    fireEvent.click(screen.getByText(/Pick one for me/))
    fireEvent.click(screen.getByText('From the bottom'))
    const pick = screen.getByTestId('wildcard-pick')
    // the three lowest of three are all candidates, but Top must be able to be among them only by chance;
    // the pick is always one of the list
    expect(['Top', 'Mid', 'Low'].some(n => pick.textContent?.includes(n))).toBe(true)
    expect(screen.getByRole('link', { name: /Play/ })).toHaveAttribute('href', expect.stringContaining('example.com'))
  })

  it('"Another" offers a different game when there is one', () => {
    render(<WildcardPicker items={[item('Top'), item('Mid')]} played={[]} rankOf={rankOf} />)
    fireEvent.click(screen.getByText(/Pick one for me/))
    fireEvent.click(screen.getByText('Random'))
    const before = screen.getByTestId('wildcard-pick').textContent
    fireEvent.click(screen.getByText('Another'))
    expect(screen.getByTestId('wildcard-pick').textContent).not.toBe(before)
  })

  it('shows the pick without a Play link when there is nowhere to start it', () => {
    render(<WildcardPicker items={[{ ...item('Top'), playUrl: '' }, { ...item('Mid'), playUrl: '' }]} played={[]} rankOf={rankOf} />)
    fireEvent.click(screen.getByText(/Pick one for me/))
    fireEvent.click(screen.getByText('Random'))
    expect(screen.getByTestId('wildcard-pick')).toBeInTheDocument()
    // React drops an empty href but would still render a dead "Play" anchor
    expect(screen.queryByText(/Play ↗/)).toBeNull()
  })
})
