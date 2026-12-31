/**
 * 備案 on a trip's card, rendered for real against a stubbed `fetch`: choosing
 * which option is the main one, what + 新增備案 starts with, and when a backup's
 * places are hidden.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import Trip from './Trip'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const leg = (id, fields = {}) => ({
  id,
  trip_id: 1,
  backup_of_id: null,
  entry_type: 'transport',
  day_id: null,
  position: null,
  from_place: '台北',
  to_place: '東京',
  // 09:30 in Taipei.
  departs_at: '2026-10-01T01:30:00Z',
  arrives_at: '2026-10-01T05:00:00Z',
  transport_type: 'other',
  direction: null,
  ride_type: null,
  section: null,
  service: null,
  service_number: null,
  seat: null,
  price: null,
  ticket_type: null,
  booked: false,
  paid: false,
  collected: false,
  booking_code: null,
  notes: null,
  content: null,
  links: [],
  packing_list_id: null,
  packing_list_name: null,
  has_booked: true,
  has_paid: true,
  has_collected: true,
  has_booking_code: true,
  backups: [], meals: [],
  ...fields,
})

const tripWith = (legs) => ({
  id: 1,
  name: '東京',
  notes: null,
  links: [],
  kind: 'free',
  usage: 'unused',
  auto_saved_at: null,
  archive_note: null,
  done: false,
  ready: false,
  ticket_status: 'not_bought',
  shape: 'one_way',
  start_date: null,
  days: [],
  outbound_title: null,
  outbound_notes: null,
  return_title: null,
  return_notes: null,
  created_at: '2026-09-01T00:00:00Z',
  legs,
})

const json = (body, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

let container
let root

async function render(trip, { promoteStatus = 200 } = {}) {
  const fetchStub = vi.fn((url, options = {}) => {
    if (url.endsWith('/promote')) return json({}, promoteStatus)
    if (options.method === 'POST') return json(leg(99), 201)
    if (url === '/api/label-options') return json([])
    return json(trip)
  })
  vi.stubGlobal('fetch', fetchStub)
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/trips/1']}>
          <Routes>
            <Route path="/trips/:tripId" element={<Trip />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await vi.waitFor(() => expect(container.querySelector('article')).not.toBeNull())
  return fetchStub
}

const backupsSection = () => container.querySelector('section[aria-label="備案"]')
const backupCard = () => backupsSection().querySelector('article')
const buttonNamed = (scope, text) =>
  [...scope.querySelectorAll('button')].find((button) => button.textContent.trim() === text)
const press = (element) => act(async () => element.click())

/** A RowMenu acts only after a gesture of its own, so give it one first. */
async function chooseFromMenu(card, label) {
  await press(card.querySelector('[aria-haspopup="menu"]'))
  await act(async () => {
    document.dispatchEvent(new Event('pointerdown'))
  })
  const item = [...document.querySelectorAll('[role="menuitem"]')].find(
    (candidate) => candidate.textContent === label,
  )
  await press(item)
}

const setValue = (element, value) =>
  act(async () => {
    const proto = element instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(element, value)
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('choosing the main option', () => {
  const withBackup = () =>
    tripWith([leg(1, { backups: [leg(2, { backup_of_id: 1, from_place: '松山' })] })])

  it('promotes the backup from its menu', async () => {
    const fetchStub = await render(withBackup())
    await chooseFromMenu(backupCard(), '設為主要')
    await vi.waitFor(() =>
      expect(fetchStub).toHaveBeenCalledWith(
        '/api/trip-legs/2/promote',
        expect.objectContaining({ method: 'POST' }),
      ),
    )
  })

  it('offers it on a backup and not on the entry that is already the main one', async () => {
    await render(withBackup())
    await chooseMenuOpen(container.querySelector('article'))
    expect(menuLabels()).not.toContain('設為主要')
    expect(menuLabels()).toContain('刪除這段')
  })

  it('says so when the promotion fails', async () => {
    await render(withBackup(), { promoteStatus: 500 })
    await chooseFromMenu(backupCard(), '設為主要')
    await vi.waitFor(() =>
      expect(backupCard().querySelector('[role="alert"]').textContent).toBe('發生錯誤'),
    )
  })
})

async function chooseMenuOpen(card) {
  await press(card.querySelector('[aria-haspopup="menu"]'))
}

const menuLabels = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)

describe('+ 新增備案', () => {
  it("starts from the entry's places and both its times", async () => {
    await render(tripWith([leg(1)]))
    await press(buttonNamed(backupsSection(), '+ 新增備案'))
    await setValue(backupsSection().querySelector('select[aria-label="類型"]'), 'other')

    expect(backupsSection().querySelector('input[aria-label="起點"]').value).toBe('台北')
    expect(backupsSection().querySelector('input[aria-label="終點"]').value).toBe('東京')
    const value = (label) => backupsSection().querySelector(`input[aria-label="${label}"]`).value
    expect(['出發日期', '出發時間', '抵達日期', '抵達時間'].map(value)).toEqual([
      '2026-10-01', '09:30', '2026-10-01', '13:00',
    ])
  })

  it('leaves + 新增一段 empty', async () => {
    await render(tripWith([leg(1)]))
    await press(buttonNamed(container, '+ 新增一段'))
    // The form's select is the one that opens on 選擇類型; each card has its own.
    const select = [...container.querySelectorAll('select[aria-label="類型"]')].find((candidate) =>
      candidate.querySelector('option[disabled]'),
    )
    await setValue(select, 'other')
    const form = select.parentElement

    expect(form.querySelector('input[aria-label="起點"]').value).toBe('')
    expect(form.querySelector('input[aria-label="出發時間"]').value).toBe('')
  })

  it("reads the entry's places as they are when opened, again after a cancel", async () => {
    await render(tripWith([leg(1)]))
    await press(buttonNamed(backupsSection(), '+ 新增備案'))
    await setValue(backupsSection().querySelector('select[aria-label="類型"]'), 'other')
    await setValue(backupsSection().querySelector('input[aria-label="起點"]'), '改掉')
    await press(buttonNamed(backupsSection(), '取消'))

    await press(buttonNamed(backupsSection(), '+ 新增備案'))
    await setValue(backupsSection().querySelector('select[aria-label="類型"]'), 'other')
    expect(backupsSection().querySelector('input[aria-label="起點"]').value).toBe('台北')
  })
})

describe("a backup's places", () => {
  const heading = () => backupCard().querySelector('h3')
  const pencil = () => backupCard().querySelector('button[aria-label="編輯起點終點"]')

  it('are hidden when both match the entry, and open with ✎', async () => {
    await render(tripWith([leg(1, { backups: [leg(2, { backup_of_id: 1 })] })]))
    expect(heading()).toBeNull()

    await press(pencil())
    expect(heading().textContent).toContain('台北')
    expect(heading().textContent).toContain('東京')

    await press(pencil())
    expect(heading()).toBeNull()
  })

  it.each([
    ['起點', { from_place: '松山' }],
    ['終點', { to_place: '羽田' }],
  ])('show, with no ✎, when the %s differs', async (_, places) => {
    await render(tripWith([leg(1, { backups: [leg(2, { backup_of_id: 1, ...places })] })]))
    expect(heading()).not.toBeNull()
    expect(pencil()).toBeNull()
  })

  it("stay on the entry's own card, which has nothing to match", async () => {
    await render(tripWith([leg(1, { backups: [leg(2, { backup_of_id: 1 })] })]))
    expect(container.querySelector('article h3').textContent).toContain('台北')
  })
})

const dialog = () => document.querySelector('[role="dialog"]')
const radio = (text) =>
  [...container.querySelectorAll('[role="radio"]')].find((button) => button.textContent === text)
const patches = (fetchStub) =>
  fetchStub.mock.calls
    .filter(([, options]) => options?.method === 'PATCH')
    .map(([url, options]) => [url, JSON.parse(options.body)])

describe('changing the shape', () => {
  it('asks first even when nothing can be lost, and does nothing on 取消', async () => {
    const fetchStub = await render(tripWith([leg(1)]))
    await press(radio('來回'))
    expect(dialog().textContent).toContain('從單程改成來回')
    expect(dialog().querySelector('.text-danger')).toBeNull()
    await press(buttonNamed(dialog(), '取消'))
    expect(patches(fetchStub)).toEqual([])

    await press(radio('多日'))
    await press(buttonNamed(dialog(), '改成多日'))
    expect(patches(fetchStub)).toEqual([['/api/trips/1', { shape: 'multi_day', shape_confirmed: true }]])
  })

  it('warns in red from 來回 to 單程, with nothing in 回程', async () => {
    await render({ ...tripWith([leg(1, { section: 'outbound' })]), shape: 'round_trip' })
    await press(radio('單程'))
    expect(dialog().querySelector('.text-danger').textContent).toContain('刪除')
  })

  it('asks a trip with no times for its first day', async () => {
    const fetchStub = await render(tripWith([leg(1, { departs_at: null, arrives_at: null })]))
    await press(radio('多日'))
    expect(buttonNamed(dialog(), '改成多日').disabled).toBe(true)
    await setValue(dialog().querySelector('input[type="date"]'), '2026-10-01')
    await press(buttonNamed(dialog(), '改成多日'))
    expect(patches(fetchStub)[0][1].start_date).toBe('2026-10-01')
  })
})

describe('the dates of an entry', () => {
  const field = (label) => container.querySelector(`input[aria-label="${label}"]`)
  const edit = () => press(container.querySelector('button[aria-label="編輯時間"]'))

  it('gives an empty end the date the start is given', async () => {
    await render(tripWith([leg(1, { departs_at: null, arrives_at: null })]))
    await edit()
    await setValue(field('出發日期'), '2026-10-03')
    expect(field('抵達日期').value).toBe('2026-10-03')
    await press(buttonNamed(container, '儲存'))
    expect(container.querySelector('article [role="alert"]').textContent).toBe('出發要有日期和時間')
  })

  it('offers to move a set end by the same number of days, and moves it only then', async () => {
    const fetchStub = await render(tripWith([leg(1, { arrives_at: '2026-10-02T01:00:00Z' })]))
    await edit()
    await setValue(field('出發日期'), '2026-10-05')
    expect(field('抵達日期').value).toBe('2026-10-02')
    // Changed again before answering: the distance is still the first one.
    await setValue(field('出發日期'), '2026-10-08')
    expect(container.querySelector('[role="status"]').textContent).toContain('10/09')
    await press(buttonNamed(container, '一起移'))
    expect(field('抵達日期').value).toBe('2026-10-09')
    await press(buttonNamed(container, '儲存'))
    expect(patches(fetchStub)[0][1]).toMatchObject({
      departs_at: '2026-10-08T09:30:00+08:00', arrives_at: '2026-10-09T09:00:00+08:00',
    })
  })
})

describe('the 24-hour picker', () => {
  it('lists 00 to 23 and 00 to 59 once each, and sets the time', async () => {
    await render(tripWith([leg(1)]))
    await press(container.querySelector('button[aria-label="編輯時間"]'))
    const input = container.querySelector('input[aria-label="出發時間"]')
    await press(input)
    const column = (part) => [
      ...container.querySelectorAll(`[aria-label="出發時間：${part}"] [role="option"]`),
    ]
    expect([column('時')[0].textContent, column('時').length]).toEqual(['00', 24])
    expect([column('分')[0].textContent, column('分').length]).toEqual(['00', 60])
    await press(column('時')[18])
    await press(column('分')[5])
    expect(input.value).toBe('18:05')
    expect(column('時')).toEqual([])
  })
})

it('saves links under 備註 and shows them by their title', async () => {
  const links = [{ url: 'https://example.invalid/map', title: '地圖' }]
  const fetchStub = await render({ ...tripWith([leg(1, { links })]) })
  expect(container.querySelector('article a[title="https://example.invalid/map"]').textContent).toBe('地圖')
  await press(buttonNamed(container, '+ 連結'))
  await setValue(container.querySelector('input[aria-label="連結 1"]'), 'https://example.invalid/t')
  await press(buttonNamed(container, '儲存'))
  expect(patches(fetchStub)).toEqual([
    ['/api/trips/1', { links: [{ url: 'https://example.invalid/t', title: null }] }],
  ])
})

it('shows what is not done yet in red', async () => {
  await render(tripWith([leg(1)]))
  expect(radio('未買票').className).toContain('text-danger')
  expect(buttonNamed(container, '未訂票').className).toContain('text-danger')
})

it('lists 去程 and 回程 in 目錄, by title when there is one', async () => {
  const legs = [leg(1, { section: 'outbound' })]
  await render({ ...tripWith(legs), shape: 'round_trip', outbound_title: '去東京' })
  const rows = [...container.querySelectorAll('nav[aria-label="目錄"] button')]
  expect(rows.map((row) => row.textContent)).toEqual(['去東京10/01', '回程'])
  const scrolled = vi.fn()
  container.querySelector('section[aria-label="回程"]').scrollIntoView = scrolled
  await press(rows[1])
  expect(scrolled).toHaveBeenCalled()
})

it('attaches a meal on a 單程 trip, with nowhere to detach it to, and says a delete takes it', async () => {
  const meal = leg(9, {
    entry_type: 'meal', place: '鐵路便當', attached_to_id: 1, from_place: null, to_place: null,
    transport_type: null, departs_at: null, arrives_at: null,
  })
  await render(tripWith([leg(1, { meals: [meal] })]))
  const box = container.querySelector('section[aria-label="附加用餐"]')
  expect(box.textContent).toContain('鐵路便當')
  expect(box.textContent).toContain('+ 附加用餐')
  await chooseMenuOpen(box)
  expect(menuLabels()).toEqual(['刪除這個用餐'])
  await chooseMenuOpen(box) // closes it again
  await chooseFromMenu(box.parentElement, '刪除這段')
  expect(document.querySelector('[role="dialog"], [role="alertdialog"], dialog').textContent)
    .toContain('附加的用餐也會一起刪除。')
})
