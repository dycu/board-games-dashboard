import { parseBoardTogetherCatalog, fetchBoardTogetherCatalog } from '@/lib/catalogs/boardtogether'

const sample = JSON.stringify({
  status: 'ok',
  payload: [
    { id: 'bridges', metadata: { name: 'The Bridges of Shangri-La', designer: 'Leo Colovini' }, thumbnailUrl: 'x' },
    { id: 'estates', metadata: { name: 'The Estates' }, thumbnailUrl: 'x' },
  ],
})

describe('parseBoardTogetherCatalog', () => {
  it('maps each catalog entry to its display name and status, linking to the library page of that title', () => {
    expect(parseBoardTogetherCatalog(sample)).toEqual([
      { name: 'The Bridges of Shangri-La', url: 'https://boardtogether.games/library/bridges', status: 'public' },
      { name: 'The Estates', url: 'https://boardtogether.games/library/estates', status: 'public' },
    ])
  })

  it('returns an empty list when the payload is missing', () => {
    expect(parseBoardTogetherCatalog(JSON.stringify({ status: 'ok' }))).toEqual([])
  })

  // Beta access is now something an account can have (confirmed), same as
  // BGA's own alpha/beta games — tagged with status: 'beta' instead of
  // dropped, so lib/newGames can still report it as new/promoted.
  it('tags a beta entry with status "beta" instead of dropping it', () => {
    const withBeta = JSON.stringify({
      status: 'ok',
      payload: [
        { id: 'yinsh', metadata: { name: 'YINSH', beta: true } },
        { id: 'estates', metadata: { name: 'The Estates', beta: false } },
        { id: 'rides', metadata: { name: 'Ride the Rails' } }, // no beta field at all — treated as public
      ],
    })
    expect(parseBoardTogetherCatalog(withBeta)).toEqual([
      { name: 'YINSH', url: 'https://boardtogether.games/library/yinsh', status: 'beta' },
      { name: 'The Estates', url: 'https://boardtogether.games/library/estates', status: 'public' },
      { name: 'Ride the Rails', url: 'https://boardtogether.games/library/rides', status: 'public' },
    ])
  })
})

describe('fetchBoardTogetherCatalog', () => {
  const mockFetch = jest.fn()
  beforeEach(() => {
    global.fetch = mockFetch
    mockFetch.mockReset()
  })

  it('fetches the catalog endpoint and parses it', async () => {
    mockFetch.mockResolvedValue({ ok: true, text: async () => sample })
    const catalog = await fetchBoardTogetherCatalog()
    expect(catalog).toHaveLength(2)
    expect(mockFetch).toHaveBeenCalledWith('https://boardtogether.games/api/v1/catalog', expect.anything())
  })

  it('throws on a failed fetch', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 500 })
    await expect(fetchBoardTogetherCatalog()).rejects.toThrow('HTTP 500')
  })
})
