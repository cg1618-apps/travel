/** The dashboard's rows, rendered for real against a stubbed `fetch`. */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import Dashboard from './Dashboard'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const list = (id, name, departure_at, settled_count, item_count) => ({
  id, name, departure_at, settled_count, item_count, kind: 'free', usage: 'in_use', leg: null,
})
const trip = (id, name, start_date, dates) => ({
  id, name, start_date, shape: 'multi_day', kind: 'free', usage: 'in_use', legs: [], done: true,
  ticket_status: 'not_needed', days: dates.map((date, position) => ({ id: id * 10 + position, date, position })),
})
const shelves = (free) => ({ free, auto_saved: [], saved: [], templates: [], evict_next: [] })
const RESPONSES = {
  '/api/packing-lists': shelves([
    list(1, '今天的', '2026-12-31', 23, 30),
    list(2, '之後的', '2027-01-03', 5, 5),
  ]),
  '/api/trips': shelves([
    trip(3, '進行中的', '2026-12-30', ['2026-12-30', '2026-12-31']),
    trip(4, '還沒的', '2027-01-16', ['2027-01-16', '2027-01-17']),
  ]),
}

let container
let root

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T04:00:00Z') })
  vi.stubGlobal('fetch', vi.fn((url) =>
    Promise.resolve(new Response(JSON.stringify(RESPONSES[url]), { status: 200 }))))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await vi.waitFor(() => expect(container.querySelector('li')).not.toBeNull())
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const row = (name) => [...container.querySelectorAll('li')].find((li) => li.textContent.includes(name))

it("colours the background of today's list and of a trip under way, and no other", () => {
  const coloured = ['今天的', '之後的', '進行中的', '還沒的'].map((name) =>
    row(name).classList.contains('bg-today'))
  expect(coloured).toEqual([true, false, true, false])
})

it('says the date and how far off it is', () => {
  expect(row('今天的').textContent).toContain('12/31 Thu · 今天')
  expect(row('之後的').textContent).toContain('2027/01/03 Sun · 3 天後')
  expect(row('進行中的').textContent).toContain('12/30 – 12/31 · 第 2 天')
  expect(row('還沒的').textContent).toContain('01/16 – 01/17 · 16 天後')
})

it('shows an unfinished list in red, and a finished one as 處理完成', () => {
  expect(row('今天的').querySelector('.text-danger').textContent).toBe('已處理 23 / 30')
  expect(row('之後的').querySelector('.text-danger')).toBeNull()
  expect(row('之後的').textContent).toContain('處理完成')
})
