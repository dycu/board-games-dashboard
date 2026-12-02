import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Pagination, { pageWindow, usePagination } from '@/components/Pagination'

describe('pageWindow', () => {
  it('lists every page when there are few', () => {
    expect(pageWindow(0, 5)).toEqual([0, 1, 2, 3, 4])
  })

  it('keeps first, last and the current page with its neighbours, gapped by …', () => {
    expect(pageWindow(10, 20)).toEqual([0, '…', 9, 10, 11, '…', 19])
  })

  it('does not strand a gap next to the ends', () => {
    expect(pageWindow(0, 20)).toEqual([0, 1, 2, 3, '…', 19])
    expect(pageWindow(19, 20)).toEqual([0, '…', 16, 17, 18, 19])
  })
})

function Demo({ total = 45, pageSize = 10 }: { total?: number; pageSize?: number }) {
  const [filter, setFilter] = useState('')
  const items = Array.from({ length: total }, (_, i) => `item ${i + 1}`).filter(s => s.includes(filter))
  const paging = usePagination(items, pageSize, filter)
  return (
    <div>
      <input aria-label="filter" value={filter} onChange={e => setFilter(e.target.value)} />
      <ul>{paging.pageItems.map(s => <li key={s}>{s}</li>)}</ul>
      <Pagination pagination={paging} />
    </div>
  )
}

describe('Pagination', () => {
  it('shows one page of items with numbered pages and the range', () => {
    render(<Demo />)
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    expect(screen.getByText('item 1')).toBeInTheDocument()
    expect(screen.queryByText('item 11')).toBeNull()
    expect(screen.getByText('1–10 of 45')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page 5' })).toBeInTheDocument()
  })

  it('moves with Next, Previous and a page number, disabling the ends', async () => {
    render(<Demo />)
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('item 11')).toBeInTheDocument()
    expect(screen.getByText('11–20 of 45')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Page 5' }))
    expect(screen.getByText('item 45')).toBeInTheDocument()
    expect(screen.getByText('41–45 of 45')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(screen.getByText('31–40 of 45')).toBeInTheDocument()
  })

  it('goes back to the first page when the filter changes', async () => {
    render(<Demo />)
    await userEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(screen.getByText('21–30 of 45')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('filter'), 'item 1')
    expect(screen.getByText(/^1–10 of /)).toBeInTheDocument()
  })

  it('renders nothing when everything fits on one page', () => {
    render(<Demo total={8} />)
    expect(screen.queryByRole('navigation')).toBeNull()
  })
})
