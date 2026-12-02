import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TierBadge from '@/components/TierBadge'

describe('TierBadge', () => {
  it('shows the tier as a plain badge', () => {
    render(<TierBadge tier="top" />)
    expect(screen.getByText('Top')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('is a select that changes the tier when given a handler', async () => {
    const onChange = jest.fn()
    render(<TierBadge tier="good" gameName="Azul" onChange={onChange} />)
    const select = screen.getByRole('combobox', { name: 'Tier of Azul' })
    expect(select).toHaveValue('good')
    await userEvent.selectOptions(select, 'Top picks')
    expect(onChange).toHaveBeenCalledWith('top')
  })
})
