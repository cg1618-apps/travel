/**
 * What a 景點, a 用餐 and a 住宿 show, and what any entry is called. 交通's fields
 * follow its 類型 instead (`legTypes.js`). The server's list of which field
 * belongs to which kind is `app/services/domain/entry_types.py`.
 */

export const PLACE_FIELDS = {
  spot: ['companions'],
  meal: ['companions'],
  lodging: ['room_type', 'room_number', 'companions', 'price'],
}

export const PLACE_FIELD_LABELS = {
  room_type: '房型',
  room_number: '房號',
  companions: '同行',
  price: '價錢',
}

/** The kinds with a 內容, above 備註. */
export const HAS_CONTENT = ['spot', 'meal']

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
