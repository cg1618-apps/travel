/**
 * What a 景點, a 用餐 and a 住宿 show, and what any entry is called. 交通's fields
 * follow its 類型 instead (`legTypes.js`). The server's list of which field
 * belongs to which kind is `app/services/domain/entry_types.py`.
 */

export const PLACE_FIELDS = {
  spot: ['content', 'companions'],
  meal: ['meal_type', 'location', 'content', 'companions'],
  lodging: ['room_type', 'room_number', 'companions', 'price'],
}

/** The ones the form that adds an entry asks for. The rest are for the card. */
export const NEW_PLACE_FIELDS = {
  spot: [],
  meal: ['meal_type', 'location'],
  lodging: ['room_type', 'room_number', 'price'],
}

/** What each kind's name, `place`, is called. */
export const NAME_LABELS = { spot: '地點', meal: '標題', lodging: '地點' }

export const PLACE_FIELD_LABELS = {
  meal_type: '類型',
  location: '地點',
  content: '內容',
  room_type: '房型',
  room_number: '房號',
  companions: '同行',
  price: '價錢',
}

/** What the start and the end are called on each kind. */
export const TIME_LABELS = {
  transport: ['出發', '抵達'],
  spot: ['開始', '結束'],
  meal: ['開始', '結束'],
  lodging: ['入住', '退房'],
}

/** 台北 → 台中, or where anything else is. */
export const entryName = (entry) => entry.place ?? `${entry.from_place} → ${entry.to_place}`

/** Why the server would not take an entry's times. */
export function timesRefused(entryType) {
  const [start, end] = TIME_LABELS[entryType]
  return `${end}時間不能早於${start}時間`
}

/** What becomes of an entry's meals when it is deleted; nothing when it has none. */
export function mealsAfterDelete(leg, day) {
  if (!leg.meals?.length) return ''
  return day ? '附加的用餐會留在行程裡。' : '附加的用餐也會一起刪除。'
}
