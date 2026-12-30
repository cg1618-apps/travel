# 多日 trips: a day-by-day plan

A trip today records how to get from A to B (單程) and optionally back (來回).
This adds a third type, **多日**: Day 1, Day 2, Day 3, each a mixed, ordered
list of transport, spots and places to sleep.

    Day 1  transport 1, spot 1, transport 2, spot 2, spot 3, transport 3, ..., sleep 1
    Day 2  transport 5, spot 6, transport 6, sleep 2
    Day 3  transport 7, spot 7, transport 8

單程 and 來回 trips behave exactly as they do now.

## Decisions

**One trip system, not a second one.** A plan's transport needs everything a
trip entry has (per-type fields, ticks, booking code, backups, packing list),
and the plan needs what a trip has (範本, 保存, 自動保存, copying, dashboard,
sheet backup). Rejected: separate plan tables and pages, which would repeat all
of it, and across which "one entry per packing list" could not be a constraint.

**Days are the structure.** Rejected: one long list with day headings derived
from times (an untimed entry would have no day), and a 停留 section between
去程 and 回程 (it cannot say which day).

**Spots and sleeps are rows of `trip_leg`**, told apart by `entry_type`.
Rejected: a table per kind, since one order and one backup rule would then span
three tables.

**Spots and sleeps exist only in 多日.** A 單程 or 來回 trip that wants one is
turned into 多日.

## Data model

One migration, `t7rip0000007`, on `t6rip0000006`.

**`trip`**

- `shape`: `one_way` / `round_trip` / `multi_day`, CHECK-constrained, default
  `one_way`. It **replaces** `round_trip`, backfilled from it; two booleans
  could store a trip that is both.
- `start_date`: date, null unless `multi_day`, required when it is (CHECK).

**`trip_day`** (new): `id`, `trip_id` (CASCADE, indexed), `position` (0-based,
contiguous), `title`, `notes`, timestamps. A day's date is not stored: it is
`start_date + position`.

**`trip_leg`**

| Column | Meaning |
| --- | --- |
| `entry_type` | `transport` / `spot` / `lodging`; default `transport`, which every existing row becomes. Fixed once created. |
| `day_id` | FK `trip_day`, CASCADE. Set on every entry of a 多日 trip, null otherwise. |
| `position` | Order in the day. Set exactly when `day_id` is (CHECK). |
| `place` | 地點, for a spot or sleep. |
| `companions` | 同行, plain text, for a spot or sleep. |
| `room_type`, `room_number` | 房型 and 房號, for a sleep. |

- `from_place`, `to_place` and `transport_type` become nullable. A CHECK
  requires all three on transport with `place` null, and the reverse on a spot
  or sleep. Another keeps the two room columns null except on a sleep, and
  `companions` null on transport.
- `departs_at` / `arrives_at` are the start and end of a spot or sleep. No new
  time columns, so the existing CHECK and every reader of times still apply.
- A sleep reuses `price` and `booking_code`. A CHECK keeps both null on a spot.
- The four `has_*` switches are false on a spot or sleep, except
  `has_booking_code`, which is always true on a sleep.
- The backup CHECK also requires `day_id` null: a backup sits under its entry.
- An entry in a day has a null `section`.

**Downgrade** deletes spots and sleeps, then drops the days: a 多日 trip becomes
單程 with only its transport, still in time order. Day titles, remarks and the
order are lost, so a dump is taken before running it on a database worth keeping.

## Rules

### Entry kinds

- **景點**: time, 地點 (required), 同行, 備註.
- **住宿**: time, 地點 (required), 房型, 房號, 同行, 價錢, 訂房代碼, 備註. The price and
  code are optional; the code is tap-to-copy, as 訂票代碼 is.
- **交通**: as today, with the `LEG_TYPES` rules.
- All three can have 備案 and link a packing list. A backup has its entry's
  `entry_type`; any other is a 422. 設為主要 works as today, and `day_id` and
  `position` join the columns that stay with the entry.
- Start and end are each optional. The server fills an empty end from the start
  for transport only, as today.
- Spots and sleeps have no ticks, so they never affect `ready` or `done`.

### Times and days

- An entry's start, or its end when it has no start, falls on its day's Taipei
  date. An instant on another date is a 422.
- An end may fall on a later day: a hotel check-out, a night train.
- **Anything that changes a day's date moves its entries' times by the same
  number of days**, backups included, in the same transaction: changing
  `start_date`, and adding, deleting or reordering days. Clock times survive.
- Moving an entry to another day does the same to that entry and its backups.
- A plan has 1 to 60 days. The last remaining day cannot be deleted. Deleting a
  day deletes its entries, after the page confirms and says how many.

### Order within a day

- An entry's time is its start, else its end. **Timed entries always read in
  time order.** Equal times may be in either order.
- **An untimed entry sits wherever it is put**, between two timed ones included.
- A new entry goes at the end, or after the entry named by `after_id`.
- When a timed entry is added, retimed, moved in or promoted, it keeps the
  requested or current place if that is in time order. Otherwise it goes
  directly before the first later timed entry, or at the end if there is none.
  So untimed entries stay with whatever they followed.
- Clearing a time leaves the entry where it is.
- An order that puts two timed entries out of time order is refused.

### Dates the rest of the app reads

- A 多日 trip starts at `start_date`, for the dashboard, calendar and copy
  anchor. It ends at the later of its last day's end and its latest entry time.
- A packing list linked to an untimed entry in a day takes that day's date.

### Changing shape

| From → to | What happens |
| --- | --- |
| 單程 / 來回 → 多日 | `start_date` is the earliest entry's Taipei day; the request must supply one if no entry has a time. Days run to the last entry's day, untimed entries go at the end of Day 1. Refused past 60 days, or while a 去程 or 回程 title or remark has text, since it would be hidden. |
| 多日 → 單程 / 來回 | Refused while any spot or sleep exists or any day has a title or remark. Otherwise days are dropped, entries keep their times, and on 來回 all go to 去程. |
| 單程 ↔ 來回 | As today. |

### Copying

Days, titles, remarks, order, `entry_type`, `place`, `companions`, `room_type`
and `price` carry. **`room_number` and `booking_code` reset**, as `seat` does. A copy of a 多日
trip always needs `start_date`, and everything moves by the difference from the
source's. `unlinked_from` also names spots and sleeps.

## API

- `TripCreate` and `TripUpdate` take `shape`; `TripUpdate` also takes
  `start_date`. `round_trip` leaves the API. Creating a blank 多日 trip takes
  `start_date` (required) and `day_count` (default 1).
- `TripResponse` gains `shape`, `start_date` and `days` (`id`, `position`,
  `date`, `title`, `notes`). `legs` stays flat, in day then position order, each
  with `entry_type`, `day_id` and `position`.
- `POST /api/trips/{id}/days`: add a day, at the end or after `after_id`.
- `PUT /api/trips/{id}/days/order`: every day once.
- `PATCH` and `DELETE /api/trip-days/{id}`.
- `PUT /api/trip-days/{id}/order`: every entry of the day once.
- `POST /api/trips/{id}/legs` takes `entry_type`, `day_id` and `after_id`.
  `day_id` is required on a 多日 trip and refused on any other.
- `PATCH /api/trip-legs/{id}` takes `day_id` to move an entry.

Orders use `check_order` and `apply_order` from `domain/ordering.py`. Placement,
date shifting and shape changes go in a new `app/services/domain/trip_days.py`.
Refusals are 422s.

## Screens

**行程 index.** Creating a trip offers 單程 / 來回 / 多日; 多日 asks for a start
date and number of days. A 多日 card shows one line per day (`Day 1 09/24 ·
title · 6 項`) instead of one per entry.

**A 多日 trip.** The 單程 / 來回 control gains 多日. The header shows the start
date, editable. Below it, one section per day:

- Heading `Day 1 · Thu 09/24`, with title, remark, and a ⋯ menu: 上移, 下移, 在
  後面新增一天, 刪除這天.
- Entries as cards. Spot and sleep cards show only their own fields.
- Each card has a drag handle, for within the day. Dropping a timed entry out of
  time order puts it back and says why.
- Each card's ⋯ adds 在下面新增 and 移到 Day N.
- `+ 交通`, `+ 景點` and `+ 住宿` at the end of the day.
- Times are entered as a clock time. The end also has a day choice (當天, 隔天,
  or a later day).
- A sleep whose end is two or more days later shows a read-only line
  `住宿：<地點>（第 2 晚）` at the end of each following night's day, so a
  multi-night stay is entered once.

`+ 新增一天` follows the last day.

## Sheet backup

- `Trip Day` is a new restore tab between `Trip` and `Trip Leg`.
- The readable tab of a 多日 trip has one block per day: heading, remark, then
  its entries in order, backups under each. Its columns are the current ones
  plus 同行, 房型 and 房號; a spot or sleep has its 地點 in the first column and
  景點 or 住宿 under 類型.

## Tests

Each rule above gets a failing test first. In particular:

- Migration: a round trip and a one-way trip survive up and down; the downgrade
  deletes only spots and sleeps.
- Order: a time inserted between timed entries with untimed ones around it; an
  edit that keeps its place; one that does not; a refused order next to an
  accepted one from the same fixture.
- Dates: reordering, deleting and adding a day move times and backups; a
  check-out on a later day keeps its gap.
- Shape changes: each refusal, with the allowed case from the same fixture.
- Backup and restore of a 多日 trip gives back the same rows.
- Existing 單程 and 來回 tests change only where they name `round_trip`.

## Not included

Ticks on spots and sleeps; price or booking code on spots; maps or addresses; dragging
between days; filtering by 同行; sharing.
