# 多日 trips on screen

How `/trips/:tripId` shows a trip whose `shape` is `multi_day`. The header,
packing-list links, 備案 and everything about a 交通 card are as on any trip:
see 行程 detail in `frontend.md`. The rules themselves (order, date shifts, what
a change of shape refuses) are the server's, in `business-rules.md`.

## The header

**出發日期**, only on a 多日 trip, is Day 1's date. It moves every entry's
times, so Enter or blur asks first, saying by how many days.

## A day (`components/trip/DaySection.jsx`)

- **Heading:** `Day 1 · Thu 09/24` (`dayHeading`), a title and a remark.
- **⋯:** 上移, 下移, 在後面新增一天, and 刪除這天, which asks first and says how many
  entries go with it. The last remaining day has no 刪除這天. **+ 新增一天** under
  the last day adds one at the end.
- **Entries** are 交通 (`LegCard`), 景點, 用餐 and 住宿 (`PlaceCard`) in one list, in the
  order they were put in.
- **Dragging** is by the ⠿ grip, within the day. A timed entry may pass an
  untimed one but not another timed one: such a drop is put back without a
  request (`keepsTimeOrder`) and says 有時間的項目要依時間先後排列。
- **An entry's ⋯** adds 在下面新增, which asks for the kind and then opens its form,
  and 移到別天, a select of the other days. Its times move with it.
- **+ 交通, + 景點, + 用餐, + 住宿** at the end of the day. The server places a timed entry
  by its time.
- **A new entry's start opens at the end of what comes before it** (`nextStart`):
  the day's last end, or from 在下面新增 the last at or above that entry. An entry
  that ends on a later day counts from its start. On a day with no times, the
  check-out of an earlier sleep counts. With nothing to go by it is empty.
- **住宿：旅館（第 2 晚）** closes each later day a sleep still covers. A stay is
  entered once, on the day it starts; the day it ends has no line
  (`laterNights`).

## Times

The day gives the date, so an entry's start is a clock time, and its end is a
clock time and a day: 當天, 隔天, or a date up to two weeks on
(`components/trip/Times.jsx`). They are called 出發 / 抵達 on 交通, 開始 / 結束 on
景點 and 用餐, and 入住 / 退房 on 住宿. Read back they leave the date out:
`18:00 – 隔天 11:00` (`formatDayTimes`); only 交通 adds how long it takes.

An arrival equal to the departure is what the server fills in when none was
given, so the editor opens it empty.

## 景點, 用餐 and 住宿 cards

A 地點, which cannot be emptied, then the times and the fields:

| Kind | Fields |
| --- | --- |
| 景點, 用餐 | 同行, 內容, 備註, 連結 |
| 住宿 | 訂房代碼 (tap to copy), 房型, 房號, 同行, 價錢, 備註, 連結 |

None has ticks. Their 備案 are the same kind as the entry, and an entry's
備案 form opens with its start and end.

## The index, the dashboard and the calendar

A 多日 card on `/trips` has a line per day: `Day 1 09/24 · 抵達 · 6 項`
(`daySummary`). + 新增行程 asks for 單程 / 來回 / 多日, and for 多日 a 出發日期 and
the number of days, 1 to 60. A copy keeps its template's shape.

A 多日 trip covers all its days whether or not anything has a time, and longer
when an entry ends after the last one (`tripSpan`). That is the range on the
dashboard and the days shaded on the calendar. It starts at Day 1 00:00 and
ends no earlier than the end of its last day, Taipei time (`tripStart`,
`tripEnd`).

The helpers are in `lib/days.js` and `lib/entryTypes.js`.
