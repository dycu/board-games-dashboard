import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NotePromptPopup from '@/components/NotePromptPopup'
import { Game } from '@/lib/types'

const game: Game = {
  id: 'yucata:1',
  platform: 'yucata',
  gameName: 'Navegador',
  myTurn: false,
  lastMoveAt: new Date('2026-06-24T10:00:00Z'),
  lastMoveAgo: 'just now',
  urgent: false,
  gameUrl: 'https://yucata.de/table/1',
  platformUrl: 'https://yucata.de',
  players: ['bob'],
}

const props = (over: Partial<Parameters<typeof NotePromptPopup>[0]> = {}) =>
  ({ game, onSave: () => {}, ...over })

async function expand() {
  await userEvent.click(screen.getByRole('button', { name: /^(Edit the note on|Add a note to) Navegador/ }))
}

// jsdom has no PointerEvent, so a pointer event made by fireEvent loses its position
// (clientY): a MouseEvent stands in for it
beforeAll(() => {
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEventPolyfill extends MouseEvent {
      pointerId: number
      constructor(type: string, init: MouseEventInit & { pointerId?: number } = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 1
      }
    }
    ;(window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventPolyfill
  }
})

beforeEach(() => localStorage.clear())

describe('NotePromptPopup', () => {
  it('starts collapsed, as a chip naming the game', () => {
    render(<NotePromptPopup {...props()} />)
    expect(screen.getByRole('button', { name: /Note for Navegador/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the game name and the existing note on the collapsed chip itself, so it can be judged still fine without expanding', () => {
    render(<NotePromptPopup {...props({ note: 'take the north pass' })} />)
    const chip = screen.getByRole('button', { name: /Note for Navegador/ })
    expect(chip).toHaveTextContent('Navegador')
    expect(chip).toHaveTextContent('take the north pass')
    expect(chip).not.toHaveTextContent('Note for Navegador?')
  })

  it('expands to an empty, focused input when there is no existing note', async () => {
    render(<NotePromptPopup {...props()} />)
    await expand()
    const input = screen.getByRole('textbox', { name: /note for navegador/i })
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
  })

  it('pre-fills the existing note once expanded', async () => {
    render(<NotePromptPopup {...props({ note: 'take the north pass' })} />)
    await expand()
    expect(screen.getByRole('textbox')).toHaveValue('take the north pass')
  })

  // Plain .focus() alone leaves the cursor at the start of the existing
  // text (a browser default), so typing right away — especially with no
  // mouse click into the field to reposition it, e.g. right after Enter
  // opened this same popup — inserted before the note instead of
  // continuing it.
  it('places the cursor at the end of an existing note once expanded, not the start', async () => {
    render(<NotePromptPopup {...props({ note: 'take the north pass' })} />)
    await expand()
    const input = screen.getByRole('textbox') as HTMLTextAreaElement
    expect(input.selectionStart).toBe(input.value.length)
    expect(input.selectionEnd).toBe(input.value.length)
  })

  it('has the same buttons as the game-page banner: Edit ›, a bin and ✕; the banner itself and ✕ dismiss it', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'take the north pass', onSave })} />)
    expect(screen.getByRole('button', { name: 'Edit the note on Navegador' })).toHaveTextContent('Edit ›')
    expect(screen.getByRole('button', { name: 'Delete the note on Navegador' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Note for Navegador — dismiss/ }))
    expect(onSave).toHaveBeenCalledWith('take the north pass')
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss note prompt' }))
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('deletes the note straight from the banner with the bin', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'take the north pass', onSave })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete the note on Navegador' }))
    expect(onSave).toHaveBeenCalledWith('')
  })

  it('offers "Add a note ›" and no bin when there is no note', () => {
    render(<NotePromptPopup {...props()} />)
    expect(screen.getByRole('button', { name: 'Add a note to Navegador' })).toHaveTextContent('Add a note ›')
    expect(screen.queryByRole('button', { name: /Delete the note/ })).toBeNull()
  })

  it('saves what was typed on Ctrl+Enter', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave })} />)
    await expand()
    await userEvent.type(screen.getByRole('textbox'), 'go for trains{Control>}{Enter}{/Control}')
    expect(onSave).toHaveBeenCalledWith('go for trains')
  })

  it('adds a line on Enter instead of saving, each line its own field', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave })} />)
    await expand()
    await userEvent.type(screen.getAllByRole('textbox')[0], 'go for trains{Enter}')
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    await userEvent.type(screen.getAllByRole('textbox')[1], 'then castles')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith('go for trains\nthen castles')
  })

  it('splits a line at the cursor on Enter', async () => {
    render(<NotePromptPopup {...props({ note: 'goalnext' })} />)
    await expand()
    const input = screen.getByRole('textbox') as HTMLInputElement
    input.setSelectionRange(4, 4)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((screen.getAllByRole('textbox') as HTMLInputElement[]).map(i => i.value)).toEqual(['goal', 'next'])
  })

  it('removes a line with its ✕ while editing, leaving the others', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'goal\nnext step\nremark', onSave })} />)
    await expand()
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 2' }))
    expect((screen.getAllByRole('textbox') as HTMLInputElement[]).map(i => i.value)).toEqual(['goal', 'remark'])
    expect(onSave).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith('goal\nremark')
  })

  it('removes an empty line with Backspace', async () => {
    render(<NotePromptPopup {...props({ note: 'goal' })} />)
    await expand()
    await userEvent.click(screen.getByRole('button', { name: '+ Line' }))
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    await userEvent.keyboard('{Backspace}')
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
  })

  describe('markers and order', () => {
    const values = () => (screen.getAllByRole('textbox') as HTMLInputElement[]).map(i => i.value)

    it('marks a line with a tap: goal, watch out, next step, then none', async () => {
      const onSave = jest.fn()
      render(<NotePromptPopup {...props({ note: 'advance roman roads', onSave })} />)
      await expand()
      const mark = () => screen.getByRole('button', { name: /^Mark line 1/ })
      expect(mark()).toHaveAccessibleName('Mark line 1: none')
      await userEvent.click(mark())
      expect(mark()).toHaveAccessibleName('Mark line 1: goal')
      await userEvent.click(mark())
      expect(mark()).toHaveAccessibleName('Mark line 1: watch out')
      await userEvent.click(mark())
      expect(mark()).toHaveAccessibleName('Mark line 1: next step')
      await userEvent.click(mark())
      expect(mark()).toHaveAccessibleName('Mark line 1: none')
    })

    it('keeps the marker out of the field and saves it as the emoji at the start of the line', async () => {
      const onSave = jest.fn()
      render(<NotePromptPopup {...props({ note: '🎯 advance roman roads', onSave })} />)
      await expand()
      expect(values()).toEqual(['advance roman roads'])
      expect(screen.getByRole('button', { name: 'Mark line 1: goal' })).toHaveTextContent('🎯')
      await userEvent.type(screen.getByRole('textbox'), ' fast')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(onSave).toHaveBeenCalledWith('🎯 advance roman roads fast')
    })

    it('puts the marker on the line, not on a new one made by Enter', async () => {
      render(<NotePromptPopup {...props({ note: '🎯 goalnext' })} />)
      await expand()
      const input = screen.getByRole('textbox') as HTMLInputElement
      input.setSelectionRange(4, 4)
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(values()).toEqual(['goal', 'next'])
      expect(screen.getByRole('button', { name: 'Mark line 1: goal' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Mark line 2: none' })).toBeInTheDocument()
    })

    it('Backspace in an empty line clears its marker first, then removes the line', async () => {
      render(<NotePromptPopup {...props({ note: 'one\n🎯 ' })} />)
      await expand()
      const second = screen.getAllByRole('textbox')[1]
      fireEvent.keyDown(second, { key: 'Backspace' })
      expect(screen.getByRole('button', { name: 'Mark line 2: none' })).toBeInTheDocument()
      expect(screen.getAllByRole('textbox')).toHaveLength(2)
      fireEvent.keyDown(screen.getAllByRole('textbox')[1], { key: 'Backspace' })
      expect(screen.getAllByRole('textbox')).toHaveLength(1)
    })

    it('drops a line that is only a marker on save', async () => {
      const onSave = jest.fn()
      render(<NotePromptPopup {...props({ note: 'goal', onSave })} />)
      await expand()
      await userEvent.click(screen.getByRole('button', { name: '+ Line' }))
      await userEvent.click(screen.getByRole('button', { name: /^Mark line 2/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(onSave).toHaveBeenCalledWith('goal')
    })

    it('moves a line with Alt+↑ / Alt+↓, keeping its marker, and saves that order', async () => {
      const onSave = jest.fn()
      render(<NotePromptPopup {...props({ note: 'first\nsecond\n🎯 third', onSave })} />)
      await expand()
      fireEvent.keyDown(screen.getAllByRole('textbox')[2], { key: 'ArrowUp', altKey: true })
      expect(values()).toEqual(['first', 'third', 'second'])
      fireEvent.keyDown(screen.getAllByRole('textbox')[1], { key: 'ArrowUp', altKey: true })
      expect(values()).toEqual(['third', 'first', 'second'])
      expect(screen.getByRole('button', { name: 'Mark line 1: goal' })).toBeInTheDocument()
      fireEvent.keyDown(screen.getAllByRole('textbox')[0], { key: 'ArrowUp', altKey: true }) // already first: nothing
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(onSave).toHaveBeenCalledWith('🎯 third\nfirst\nsecond')
    })

    // jsdom has no layout: the rows' positions are given, one 30px row each
    function layOut() {
      const rows = (screen.getAllByRole('textbox') as HTMLInputElement[]).map(i => i.parentElement as HTMLElement)
      rows.forEach((el, i) => { el.getBoundingClientRect = () => ({ top: i * 30, height: 30, bottom: i * 30 + 30 } as DOMRect) })
    }

    it('drags a line by its handle to a new place', async () => {
      const onSave = jest.fn()
      render(<NotePromptPopup {...props({ note: 'first\nsecond\nthird', onSave })} />)
      await expand()
      layOut()
      const handle = screen.getByRole('button', { name: 'Drag line 3 to move it' })
      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 75 })
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 5 }) // above the first line's middle
      fireEvent.pointerUp(handle, { pointerId: 1 })
      expect(values()).toEqual(['third', 'first', 'second'])
    })

    it('leaves the order alone when a line is dropped where it was', async () => {
      render(<NotePromptPopup {...props({ note: 'first\nsecond\nthird' })} />)
      await expand()
      layOut()
      const handle = screen.getByRole('button', { name: 'Drag line 2 to move it' })
      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 45 })
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 46 })
      fireEvent.pointerUp(handle, { pointerId: 1 })
      expect(values()).toEqual(['first', 'second', 'third'])
    })

    it('offers no handle on a single line', async () => {
      render(<NotePromptPopup {...props({ note: 'only' })} />)
      await expand()
      expect(screen.queryByRole('button', { name: /^Drag line/ })).toBeNull()
    })
  })

  it('offers no ✕ on a single line, and drops empty lines on save', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'goal', onSave })} />)
    await expand()
    expect(screen.queryByRole('button', { name: /Remove line/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '+ Line' }))
    await userEvent.click(screen.getByRole('button', { name: '+ Line' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith('goal')
  })

  it('shows a several-line note as separate lines on the banner, with no ✕ to remove them there', () => {
    render(<NotePromptPopup {...props({ note: 'goal\nnext step\nremark' })} />)
    expect(screen.getByText('goal')).toBeInTheDocument()
    expect(screen.getByText('next step')).toBeInTheDocument()
    expect(screen.getByText('remark')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull()
  })

  it('saves via the Save button without requiring Enter', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave })} />)
    await expand()
    await userEvent.type(screen.getByRole('textbox'), 'go for trains')
    await userEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(onSave).toHaveBeenCalledWith('go for trains')
  })

  it('saves whatever is in the field on Escape and on an outside click', async () => {
    const onSave = jest.fn()
    const { unmount } = render(<NotePromptPopup {...props({ onSave })} />)
    await expand()
    await userEvent.type(screen.getByRole('textbox'), 'go for trains')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onSave).toHaveBeenCalledWith('go for trains')
    unmount()

    const onSave2 = jest.fn()
    render(<NotePromptPopup {...props({ onSave: onSave2 })} />)
    await expand()
    await userEvent.type(screen.getByRole('textbox'), 'go for trains')
    fireEvent.pointerDown(document.body)
    expect(onSave2).toHaveBeenCalledWith('go for trains')
  })

  it('does not save or close when clicking inside the panel itself', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave })} />)
    await expand()
    fireEvent.pointerDown(screen.getByRole('dialog'))
    expect(onSave).not.toHaveBeenCalled()
  })

  // Delete removes the note and closes; Clear only empties the field to
  // write a new one. Same two buttons as the editor in the game-page note
  // banner (game-notes-banner userscript).
  it('Delete removes the note and closes the editor, without needing the text cleared first', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'take the north pass', onSave })} />)
    await expand()
    await userEvent.click(screen.getByRole('button', { name: /delete the note/i }))
    expect(onSave).toHaveBeenCalledWith('')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Clear empties the field but keeps the editor open and focused, saving nothing', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'take the north pass', onSave })} />)
    await expand()
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(screen.getByRole('textbox')).toHaveFocus()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
    await userEvent.type(screen.getByRole('textbox'), 'new plan{Control>}{Enter}{/Control}')
    expect(onSave).toHaveBeenCalledWith('new plan')
  })

  it('offers no Clear button while the field is already empty', async () => {
    render(<NotePromptPopup {...props()} />)
    await expand()
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
  })

  it('offers no delete button when there is no existing note to delete', async () => {
    render(<NotePromptPopup {...props()} />)
    await expand()
    expect(screen.queryByRole('button', { name: /delete the note/i })).toBeNull()
  })

  it('expands on Enter from anywhere on the page, not just a click on the chip', () => {
    render(<NotePromptPopup {...props()} />)
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  // Moving focus into the textarea as a side effect of this same keydown
  // (above) makes the browser apply the key's own default action — insert
  // a newline — to wherever focus just landed, not to whatever was
  // focused when the key was actually pressed, unless that default action
  // is prevented outright.
  it('prevents the opening Enter\'s own default action, so it can\'t leak a newline into the textarea it just focused', () => {
    render(<NotePromptPopup {...props()} />)
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('does not expand on Enter while a text field elsewhere is focused — that keypress is theirs', () => {
    render(
      <>
        <input aria-label="elsewhere" />
        <NotePromptPopup {...props()} />
      </>,
    )
    screen.getByLabelText('elsewhere').focus()
    fireEvent.keyDown(screen.getByLabelText('elsewhere'), { key: 'Enter' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('dismisses the collapsed chip outright with its own close button, saving the draft unchanged', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'take the north pass', onSave })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss note prompt' }))
    expect(onSave).toHaveBeenCalledWith('take the north pass')
  })

  it('fades itself away if left collapsed and ignored for a while', () => {
    jest.useFakeTimers()
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave, shownAt: Date.now() })} />)
    jest.advanceTimersByTime(20_000)
    expect(onSave).toHaveBeenCalledWith('')
    jest.useRealTimers()
  })

  it('does not auto-dismiss once expanded — typing never races the clock', async () => {
    jest.useFakeTimers({ advanceTimers: true })
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave, shownAt: Date.now() })} />)
    await expand()
    jest.advanceTimersByTime(20_000)
    expect(onSave).not.toHaveBeenCalled()
    jest.useRealTimers()
  })

  it('does not auto-dismiss at all when shownAt is unknown', () => {
    jest.useFakeTimers()
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave })} />)
    jest.advanceTimersByTime(60_000)
    expect(onSave).not.toHaveBeenCalled()
    jest.useRealTimers()
  })

  // A plain setTimeout from mount would have been throttled for the whole
  // time the tab sat backgrounded (a game opened in a new tab), or reset to
  // zero by a same-tab navigation and back (BGA) — shownAt instead comes
  // from outside the component (lib/dismissal.ts's persisted movedSeenAt),
  // so the dismiss is already overdue the moment this re-mounts, however
  // long it's actually been.
  it('dismisses immediately on mount if shownAt is a leftover from long ago', () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave, shownAt: Date.now() - 45 * 60_000 })} />)
    expect(onSave).toHaveBeenCalledWith('')
  })

  it('still shows a move confirmed a few minutes ago, when the tab was in the background or a platform was slow', () => {
    jest.useFakeTimers()
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave, shownAt: Date.now() - 5 * 60_000 })} />)
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Note for/ })).toBeInTheDocument()
    jest.advanceTimersByTime(20_000)
    expect(onSave).toHaveBeenCalledWith('')
    jest.useRealTimers()
  })

  // The fetch that confirmed the move started shownAt ago, but the chip only appears when it
  // finishes: a slow fetch used to leave it no time at all, so it just flashed
  it('gives a chip that appears after a slow fetch its full time on screen', () => {
    jest.useFakeTimers()
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ onSave, shownAt: Date.now() - 40_000 })} />)
    expect(onSave).not.toHaveBeenCalled()
    jest.advanceTimersByTime(19_000)
    expect(onSave).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1_000)
    expect(onSave).toHaveBeenCalledWith('')
    jest.useRealTimers()
  })

  it('does not restart that clock when the page re-mounts (same-tab navigation and back)', () => {
    jest.useFakeTimers()
    const onSave = jest.fn()
    const shownAt = Date.now() - 40_000
    const first = render(<NotePromptPopup {...props({ onSave, shownAt })} />)
    jest.advanceTimersByTime(12_000)
    first.unmount()
    render(<NotePromptPopup {...props({ onSave, shownAt })} />)
    jest.advanceTimersByTime(7_000)
    expect(onSave).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1_000)
    expect(onSave).toHaveBeenCalledWith('')
    jest.useRealTimers()
  })

  it('catches up the moment the tab regains visibility, instead of waiting for an unthrottled timer', () => {
    jest.useFakeTimers()
    const onSave = jest.fn()
    const shownAt = Date.now()
    render(<NotePromptPopup {...props({ onSave, shownAt })} />)

    // Simulates the tab sitting backgrounded well past the window without
    // its timer ever actually firing (throttled), then regaining focus
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
    jest.setSystemTime(shownAt + 5 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))

    expect(onSave).toHaveBeenCalledWith('')
    jest.useRealTimers()
  })

  // Same editor as the note banner on game pages (game-notes-banner userscript):
  // ✕ in the corner closes without saving, deleting is a labelled button.
  it('closes the editor without saving with the ✕ in its corner, back to the banner', async () => {
    const onSave = jest.fn()
    render(<NotePromptPopup {...props({ note: 'take the north pass', onSave })} />)
    await expand()
    await userEvent.type(screen.getByRole('textbox'), ' and abandon this')
    await userEvent.click(screen.getByRole('button', { name: 'Close without saving' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onSave).not.toHaveBeenCalled()
    // back to the collapsed banner, still showing the unchanged note
    expect(screen.getByRole('button', { name: /Note for Navegador/ })).toHaveTextContent('take the north pass')
    await expand()
    expect(screen.getByRole('textbox')).toHaveValue('take the north pass')
  })

  it('labels the delete button "Delete" rather than a bare ✕', async () => {
    render(<NotePromptPopup {...props({ note: 'take the north pass' })} />)
    await expand()
    expect(screen.getByRole('button', { name: /delete the note/i })).toHaveTextContent('Delete')
  })
})
