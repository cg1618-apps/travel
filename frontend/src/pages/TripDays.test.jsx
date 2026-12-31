/** A 多日 trip's page, rendered for real against a stubbed `fetch`. */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import Trip from './Trip'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const at = (day, clock) => `2026-12-${day}T${clock}:00+08:00`
const entry = (id, day_id, position, fields) => ({
  id, trip_id: 1, backup_of_id: null, day_id, position, section: null,
  from_place: null, to_place: null, place: null, companions: null, room_type: null,
  room_number: null, transport_type: null, direction: null, ride_type: null, service: null,
  service_number: null, seat: null, price: null, ticket_type: null, booked: false, paid: false,
  collected: false, booking_code: null, notes: null, content: null, links: [], packing_list_id: null,
  packing_list_name: null, has_booked: false, has_paid: false, has_collected: false,
  has_booking_code: false, departs_at: null, arrives_at: null, departs_utc_offset: null,
  arrives_utc_offset: null, flexible_time: false, attached_to_id: null, location: null,
  meal_type: null, backups: [], meals: [], ...fields,
})
const TRIP = {
  id: 1, name: '東京', notes: null, links: [], kind: 'free', usage: 'unused', auto_saved_at: null,
  archive_note: null, done: false, ready: false, ticket_status: 'not_bought',
  shape: 'multi_day', start_date: '2026-12-20', outbound_title: null, outbound_notes: null,
  return_title: null, return_notes: null, created_at: '2026-09-01T00:00:00Z',
  days: [
    { id: 11, position: 0, date: '2026-12-20', title: '抵達', notes: null },
    { id: 12, position: 1, date: '2026-12-21', title: null, notes: null },
    { id: 13, position: 2, date: '2026-12-22', title: null, notes: null },
  ],
  legs: [
    entry(1, 11, 0, { entry_type: 'transport', from_place: '成田', to_place: '上野',
      transport_type: 'walk', departs_at: at(20, '09:00'), arrives_at: at(20, '10:00') }),
    entry(2, 11, 1, { entry_type: 'spot', place: '博物館', companions: '小明' }),
    entry(3, 11, 2, { entry_type: 'lodging', place: '旅館', room_type: '雙人房', room_number: '808',
      price: 3000, booking_code: 'ABC', departs_at: at(20, '18:00'), arrives_at: at(22, '11:00') }),
  ],
}

let container
let root
let calls

async function render() {
  calls = []
  vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
    if (options.method) calls.push([options.method, url, options.body && JSON.parse(options.body)])
    const body = url === '/api/label-options' ? [] : TRIP
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/trips/1']}>
          <Routes>
            <Route path="/trips/:tripId" element={<Trip />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await vi.waitFor(() => expect(container.querySelector('article')).not.toBeNull())
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

const day = (number) => container.querySelector(`section[aria-label="Day ${number}"]`)
const cards = (number) => [...day(number).querySelectorAll('ul > li')]
const press = (element) => act(async () => element.click())
const named = (scope, text) =>
  [...scope.querySelectorAll('button')].find((button) => button.textContent.trim() === text)
const setValue = (element, value) =>
  act(async () => {
    const select = element instanceof HTMLSelectElement
    const proto = select ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(element, value)
    element.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }))
  })
async function choose(scope, label) {
  await press(scope.querySelector('[aria-haspopup="menu"]'))
  await act(async () => document.dispatchEvent(new Event('pointerdown')))
  await press([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === label))
}
const key = (element, name) =>
  act(async () => element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })))
const handle = (card) => card.querySelector('button[aria-label^="排序"]')

it('shows each day with its entries in order, times without the date', async () => {
  await render()
  expect(day(1).textContent).toContain('Day 1 · Sun 12/20')
  expect(cards(1).map((card) => card.querySelector('h3').textContent)).toEqual(['成田→上野', '博物館', '旅館'])
  expect(cards(1)[2].textContent).toContain('18:00 – 12/22 11:00')
  for (const text of ['雙人房', '808', 'NT$3000', 'ABC']) {
    expect(cards(1)[2].textContent.replace(',', '')).toContain(text)
  }
  expect(cards(1)[1].textContent).not.toContain('房型')
})

it('repeats a sleep on its later nights only', async () => {
  await render()
  expect(day(2).textContent).toContain('住宿：旅館（第 2 晚）')
  expect(day(3).textContent).not.toContain('住宿：旅館')
})

it('moves an untimed entry, and refuses to put a timed one out of order', async () => {
  await render()
  await key(handle(cards(1)[1]), 'ArrowUp')
  expect(calls).toEqual([['PUT', '/api/trip-days/11/order', { ids: [2, 1, 3] }]])
  calls.length = 0
  // 成田 09:00 goes below the untimed 博物館, which is allowed...
  await key(handle(cards(1)[0]), 'ArrowDown')
  expect(calls).toHaveLength(1)
})

it('says why a drop out of time order is put back', async () => {
  TRIP.legs[1].departs_at = at(20, '12:00')
  try {
    await render()
    await key(handle(cards(1)[1]), 'ArrowUp')
    expect(calls).toEqual([])
    expect(day(1).querySelector('[role="alert"]').textContent).toContain('時間先後')
  } finally {
    TRIP.legs[1].departs_at = null
  }
})

it('adds a spot below an entry, with a clock time on that day', async () => {
  await render()
  await choose(cards(1)[0], '在下面新增')
  await press(named(cards(1)[0], '+ 景點'))
  await setValue(cards(1)[0].querySelector('input[aria-label="地點"]'), '拉麵')
  await setValue(cards(1)[0].querySelector('input[aria-label="開始時間"]'), '12:30')
  await press(named(cards(1)[0], '新增'))
  const [method, url, body] = calls[0]
  expect([method, url]).toEqual(['POST', '/api/trips/1/legs'])
  expect(body).toMatchObject({
    entry_type: 'spot', place: '拉麵', day_id: 11, after_id: 1,
    departs_at: '2026-12-20T12:30:00+08:00', arrives_at: null,
  })
})

it('adds a sleep that ends the next day', async () => {
  await render()
  await press(named(day(2), '+ 住宿'))
  const form = day(2)
  await setValue(form.querySelector('input[aria-label="地點"]'), '民宿')
  await setValue(form.querySelector('select[aria-label="退房日"]'), '2026-12-22')
  await setValue(form.querySelector('input[aria-label="退房時間"]'), '11:00')
  await press(named(form, '新增'))
  expect(calls[0][2]).toMatchObject({
    entry_type: 'lodging', day_id: 12, departs_at: null, arrives_at: '2026-12-22T11:00:00+08:00',
  })
})

it('moves an entry to another day', async () => {
  await render()
  await choose(cards(1)[1], '移到別天')
  await setValue(cards(1)[1].querySelector('select[aria-label^="把"]'), '13')
  expect(calls).toEqual([['PATCH', '/api/trip-legs/2', { day_id: 13 }]])
})

it('reorders and adds days from a day\'s menu', async () => {
  await render()
  await choose(day(1), '下移')
  expect(calls[0]).toEqual(['PUT', '/api/trips/1/days/order', { ids: [12, 11, 13] }])
  await choose(day(2), '在後面新增一天')
  expect(calls[1]).toEqual(['POST', '/api/trips/1/days', { after_id: 12 }])
})

it('starts a new entry at the end of what comes before it', async () => {
  await render()
  await press(named(day(1), '+ 用餐'))
  // The sleep ends on another day, so it counts from its check-in.
  expect(day(1).querySelector('input[aria-label="開始時間"]').value).toBe('18:00')
  await press(named(day(1), '取消'))
  await choose(cards(1)[1], '在下面新增')
  await press(named(cards(1)[1], '+ 用餐'))
  await setValue(cards(1)[1].querySelector('input[aria-label="標題"]'), '一蘭')
  await press(named(cards(1)[1], '新增'))
  expect(calls[0][2]).toMatchObject({
    entry_type: 'meal', place: '一蘭', after_id: 2, departs_at: at(20, '10:00'),
  })
})

it('confirms before the first day moves everything', async () => {
  await render()
  const input = container.querySelector('input[type="date"]')
  await setValue(input, '2026-12-23')
  await key(input, 'Enter')
  expect(calls).toEqual([])
  const dialog = document.querySelector('[role="dialog"]')
  expect(dialog.textContent).toContain('延後 3 天')
  await press(named(dialog, '一起移動'))
  expect(calls).toEqual([['PATCH', '/api/trips/1', { start_date: '2026-12-23' }]])
})

it('warns in red when leaving 多日', async () => {
  await render()
  await press([...container.querySelectorAll('[role="radio"]')].find((b) => b.textContent === '來回'))
  expect(document.querySelector('[role="dialog"] .text-danger').textContent).toContain('景點、用餐和住宿')
})

it('has 內容 on a spot and not on a sleep', async () => {
  await render()
  const labels = (card) => [...card.querySelectorAll('dt')].map((dt) => dt.textContent)
  expect(labels(cards(1)[1]).slice(-4)).toEqual(['內容', '同行', '備註', '連結'])
  expect(labels(cards(1)[2])).not.toContain('內容')
})

describe('attached meals', () => {
  const breakfast = entry(9, null, null, {
    entry_type: 'meal', place: '早餐吧', meal_type: 'breakfast', location: '二樓', attached_to_id: 3,
    departs_at: at(21, '08:00'),
  })
  const loose = entry(8, 12, 0, { entry_type: 'meal', place: '一蘭', flexible_time: true })
  beforeEach(() => {
    TRIP.legs[2].meals = [breakfast]
    TRIP.legs.push(loose)
  })
  afterEach(() => {
    TRIP.legs[2].meals = []
    TRIP.legs.pop()
  })
  const attached = (card) => card.querySelector('section[aria-label="附加用餐"]')

  it('shows one inside its entry, on its own day, and takes it out again', async () => {
    await render()
    const box = attached(cards(1)[2])
    expect(box.textContent).toContain('隔天 08:00')
    expect([...box.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(
      ['類型', '地點', '內容', '同行', '備註', '連結'])
    await choose(box, '取消附加')
    expect(calls).toEqual([['PATCH', '/api/trip-legs/9', { attached_to_id: null }]])
  })

  it('adds one to an entry, without asking for 同行', async () => {
    await render()
    const box = attached(cards(1)[2])
    await press(named(box, '+ 附加用餐'))
    expect(box.querySelector('input[aria-label="同行"]')).toBeNull()
    await setValue(box.querySelector('input[aria-label="標題"]'), '宵夜攤')
    await setValue(box.querySelector('select[aria-label="類型"]:not(li *)') ?? [...box.querySelectorAll('select[aria-label="類型"]')].at(-1), 'late_night')
    await press(named(box, '新增'))
    const [method, url, body] = calls[0]
    expect([method, url]).toEqual(['POST', '/api/trips/1/legs'])
    expect(body).toMatchObject({ entry_type: 'meal', place: '宵夜攤', meal_type: 'late_night', attached_to_id: 3 })
    expect(body).not.toHaveProperty('day_id')
  })

  it('attaches a meal of the day from its ⋯, a sleep of the night before included', async () => {
    TRIP.legs[2].arrives_at = at(21, '11:00')
    try {
      await render()
      expect(cards(2)[0].textContent).toContain('彈性時間')
      await choose(cards(2)[0], '附加到其他項目')
      const select = cards(2)[0].querySelector('select[aria-label="把「一蘭」附加到"]')
      expect([...select.options].map((option) => option.textContent)).toEqual(['附加到哪個項目', '旅館'])
      await setValue(select, '3')
      expect(calls).toEqual([['PATCH', '/api/trip-legs/8', { attached_to_id: 3 }]])
    } finally {
      TRIP.legs[2].arrives_at = at(22, '11:00')
    }
  })
})

it('saves 彈性時間 in place of a time, and a time in another UTC offset', async () => {
  await render()
  const card = cards(1)[0]
  await press(card.querySelector('button[aria-label="編輯時間"]'))
  await setValue(card.querySelector('select[aria-label="出發時區"]'), '540')
  await press(named(card, '儲存'))
  expect(calls[0][2]).toMatchObject({
    departs_at: '2026-12-20T09:00:00+09:00', departs_utc_offset: 540,
    arrives_at: at(20, '10:00'), arrives_utc_offset: null, flexible_time: false,
  })
  await press(card.querySelector('button[aria-label="編輯時間"]'))
  await press([...card.querySelectorAll('label')].find((l) => l.textContent === '彈性時間').querySelector('input'))
  expect(card.querySelector('input[aria-label="出發時間"]')).toBeNull()
  await press(named(card, '儲存'))
  expect(calls[1][2]).toMatchObject({ flexible_time: true, departs_at: null, arrives_at: null })
})

it('lists each whole title in 目錄 with its day number', async () => {
  await render()
  const first = container.querySelector('nav[aria-label="目錄"] li')
  expect(first.textContent).toBe('抵達Day 1 · Sun 12/20')
  expect(first.querySelector('.truncate')).toBeNull()
})
