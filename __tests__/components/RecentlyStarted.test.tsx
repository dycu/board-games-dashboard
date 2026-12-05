import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecentlyStarted, { startedLabel } from '@/components/RecentlyStarted'
import type { StartedRow } from '@/lib/startedGames/view'

jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
jest.mock('@/components/PlayerHoverCard', () => ({ __esModule: true, default: ({ name }: { name: string }) => <span>{name}</span> }))

const NOW = new Date()
const row = (id: string, over: Partial<StartedRow> = {}): StartedRow => ({
  id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, at: NOW.toISOString(), wasWaiting: false, ...over,
})
const noTags = () => [] as string[]

function show(over: Partial<Parameters<typeof RecentlyStarted>[0]> = {}) {
  return render(<RecentlyStarted rows={[]} anyRecorded tagsOf={noTags} tableLabels={{}} onSaveTableLabel={() => {}} {...over} />)
}

describe('startedLabel', () => {
  const now = new Date(2026, 11, 5, 15, 0)
  it('says today, yesterday, or the date', () => {
    expect(startedLabel(new Date(2026, 11, 5, 9, 30).toISOString(), now)).toMatch(/^today /)
    expect(startedLabel(new Date(2026, 11, 4, 23, 50).toISOString(), now)).toMatch(/^yesterday /)
    expect(startedLabel(new Date(2026, 11, 1, 9, 30).toISOString(), now)).not.toMatch(/today|yesterday/)
  })
})

describe('RecentlyStarted', () => {
  it('explains itself when nothing has been recorded yet', () => {
    show({ anyRecorded: false })
    expect(screen.getByText(/No starts recorded yet/)).toBeInTheDocument()
  })

  it('says so when nothing started in the chosen period', () => {
    show({ rows: [], anyRecorded: true })
    expect(screen.getByText('Nothing started in this period.')).toBeInTheDocument()
  })

  it('lists the started games with when and a link to each, and marks those that were waiting', () => {
    show({ rows: [row('a', { wasWaiting: true }), row('b')] })
    expect(screen.getByRole('link', { name: 'Game a' })).toHaveAttribute('href', expect.stringContaining('/history/game'))
    expect(screen.getAllByText('was waiting')).toHaveLength(1)
    expect(screen.getAllByText(/started today/)).toHaveLength(2)
  })

  it('says created where the site only knows when the table was created', () => {
    show({ rows: [row('a', { created: true })] })
    expect(screen.getByText(/created today/)).toBeInTheDocument()
  })

  it('shows the players with a card each, and the game\'s tags', () => {
    show({ rows: [row('a', { players: ['alice', 'bob'] })], tagsOf: () => ['live'] })
    expect(screen.getByText(/with/)).toBeInTheDocument()
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.getByText('bob')).toBeInTheDocument()
    expect(screen.getByText(/live/)).toBeInTheDocument()
  })

  it('"Were waiting" narrows the list to lobbies that began, and is only offered when there are some', async () => {
    const { rerender } = show({ rows: [row('a')] })
    expect(screen.queryByRole('button', { name: 'Were waiting' })).toBeNull()
    rerender(<RecentlyStarted rows={[row('a', { wasWaiting: true }), row('b')]} anyRecorded tagsOf={noTags} tableLabels={{}} onSaveTableLabel={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Were waiting' }))
    expect(screen.getByText('Game a')).toBeInTheDocument()
    expect(screen.queryByText('Game b')).toBeNull()
  })

  it('lets a game be described with a label of its own, as on the Active tab', async () => {
    const onSaveTableLabel = jest.fn()
    show({ rows: [row('a')], onSaveTableLabel })
    await userEvent.click(screen.getByRole('button', { name: 'Add a table label to Game a' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Table label for Game a' }), 'Friday group{Enter}')
    expect(onSaveTableLabel).toHaveBeenCalledWith('a', 'Friday group')
  })

  it('shows a label that is already set, and can change it', async () => {
    const onSaveTableLabel = jest.fn()
    show({ rows: [row('a')], tableLabels: { a: 'Friday group' }, onSaveTableLabel })
    await userEvent.click(screen.getByRole('button', { name: 'Friday group' }))
    expect(screen.getByRole('textbox', { name: 'Table label for Game a' })).toHaveValue('Friday group')
  })

  it('pages a long list', async () => {
    show({ rows: Array.from({ length: 25 }, (_, i) => row(`g${i}`)) })
    expect(screen.getAllByRole('link', { name: /^Game g/ })).toHaveLength(20)
  })
})
