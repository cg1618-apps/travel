# Data model

Last verified: 2026-12-31

**What this is for.** Every table this application ships, what each column
means, and which rules the database itself enforces. The vocabularies the
enumerated columns draw on live in `app/constants.py` and are not repeated
here; why the shape is what it is lives in `notes/decisions/`.

The authority is `alembic/versions/`. If a row here and a migration disagree,
the migration wins and this page is wrong.

## Table of contents

- [`packing_list`](#packing_list) — a named set of things to pack
- [`packing_item`](#packing_item) — one line on a list
- [`label_option`](#label_option) — remembered values for the free-text fields
- [`transport_route`](#transport_route) — getting from one place to another
- [`transport_option`](#transport_option) — one way of doing a route
- [`transport_departure`](#transport_departure) — one scheduled time of an option
- [`transport_note`](#transport_note) — a titled note on a route
- [`transport_note_link`](#transport_note_link) — one link on a note
- [`trip`](#trip) — a named group of journeys
- [`trip_day`](#trip_day) — one day of a multi-day trip
- [`trip_leg`](#trip_leg) — one entry (一段) of a trip, and the list packed for it
- [`packing_list_link`, `trip_link`, `trip_leg_link`](#packing_list_link-trip_link-trip_leg_link) — one link under a 備註
- [`note`](#note) — a 筆記: a titled note, in a group
- [`note_link`](#note_link) — one link on a 筆記

## The shape

```mermaid
flowchart TD
    L["packing_list"] -->|list_id, ON DELETE CASCADE| I["packing_item"]
    L -.->|pair_id, same value on both| L
    O["label_option"] -.->|suggests values for<br/>category, bag, location and ticket_type| I
    R["transport_route"] -->|route_id, ON DELETE CASCADE| T["transport_option"]
    T -->|option_id, ON DELETE CASCADE| D["transport_departure"]
    R -->|route_id, ON DELETE CASCADE| N["transport_note"]
    N -->|note_id, ON DELETE CASCADE| K["transport_note_link"]
    P["trip"] -->|trip_id, ON DELETE CASCADE| G["trip_leg"]
    P -->|trip_id, ON DELETE CASCADE| Y["trip_day"]
    Y -->|day_id, ON DELETE CASCADE| G
    G -->|packing_list_id, ON DELETE SET NULL, unique| L
    L -->|list_id, ON DELETE CASCADE| LL["packing_list_link"]
    P -->|trip_id, ON DELETE CASCADE| PL["trip_link"]
    G -->|leg_id, ON DELETE CASCADE| GL["trip_leg_link"]
    M["note"] -->|note_id, ON DELETE CASCADE| J["note_link"]
```

Solid edges are foreign keys; the two dotted ones are not. A round-trip pair is
two `packing_list` rows sharing a `pair_id` value, and the free-text `category`,
`bag`, `location` and `ticket_type` fields are values that `label_option` merely
suggests. Neither is enforced, and both are deliberate — see
`notes/decisions/2026-09-19-round-trip-is-two-lists.md` and
`notes/decisions/2026-09-19-closed-vocabularies-are-check-constraints.md`.
`trip_leg` to `packing_list` is a real foreign key, `ON DELETE SET NULL`.

A list's date comes from the leg that links it, when one does: the link is
`trip_leg.packing_list_id`, unique, so a list belongs to at most one leg. The
list's own `departure_at` is used only while no leg with a `departs_at` links
it. See `business-rules.md`.

## `packing_list`

A list is one entity; `kind` and `usage` decide which shelf it is on —
範本, 保存 or 一般, and a 一般 list whose `usage` is `past` is 自動保存.
Exactly one shelf per list, and the four check constraints below make every
other combination unstorable. The rules are in `business-rules.md`, "Kinds,
usage and 自動保存"; `trip` carries the same three columns and the same
constraints.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `name` | text | no | | |
| `departure_at` | date | **yes** | | What makes packing timing mean anything. Null is normal — the list still works, nothing is ever "due now". Ignored while a trip leg links the list; reads go through the effective date. |
| `kind` | text | no | `free` | `template` (範本), `saved` (保存) or `free` (一般). |
| `usage` | text | yes | `unused` for a free row | 狀態: `in_use`, `upcoming`, `unused` or `past`. Set exactly when `kind` is `free`. |
| `auto_saved_at` | timestamptz | yes | | When the row entered 自動保存; orders that queue. Set exactly when `usage` is `past`. |
| `leg` | text | yes | | `outbound` or `return`, or null for a list that is neither. |
| `pair_id` | text | yes | | Shared by the two lists of a round trip, which then take one 自動保存 slot. Indexed. |
| `notes` | text | yes | | 備註, the planning remark. |
| `archive_note` | text | yes | | 保存備註 — the remark written afterwards, separate from `notes`. Kept whatever the kind. |
| `visibility` | text | no | `private` | `private`, `unlisted`, `public`. **Nothing reads this yet.** |
| `created_at` | timestamptz | no | `now()` | Orders every index shelf but 自動保存, newest first (then highest `id`), 一般 after its departure date. Reads carry it; the leg picker shows its Taipei date and orders by it too. |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `ck_packing_list_leg` | `leg IS NULL OR leg IN ('outbound', 'return')` — both arms matter: `leg IN (...)` is NULL rather than TRUE for a null column, so a constraint written without the null arm would still permit null, by accident rather than by intent. |
| `ck_packing_list_visibility` | One of the three values. |
| `ck_packing_list_kind` | `kind IN ('template', 'saved', 'free')`. |
| `ck_packing_list_usage` | `usage IS NULL OR usage IN ('in_use', 'upcoming', 'unused', 'past')`. |
| `ck_packing_list_usage_iff_free` | `(kind = 'free') = (usage IS NOT NULL)` — a 一般 row always has a 狀態, and nothing else has one. |
| `ck_packing_list_auto_saved_at_iff_past` | `COALESCE(usage = 'past', false) = (auto_saved_at IS NOT NULL)` — the `COALESCE` matters: for a null `usage` the comparison is NULL, which a check constraint would let through. |

**`usage`'s default is the ORM's, not the database's.** It is `unused` when the
row being inserted is `free` and null otherwise, so a constructor that names
only `kind=template` need not also pass `usage=None` — and a new free row given
an explicit `usage=None` is filled the same way. A raw `INSERT` gets no default,
and an `UPDATE` setting `usage` to null on a free row is refused by
`ck_{table}_usage_iff_free`.

## `packing_item`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `list_id` | integer | no | | FK to `packing_list.id`, `ON DELETE CASCADE`. Indexed. |
| `name` | text | no | | |
| `detail` | text | yes | | A variant (家鑰匙 under 鑰匙) or a description (long c-c beside bed). Items sharing a name are grouped on screen; each is packed on its own. |
| `category` | text | yes | | Free text. `label_option` suggests; it does not constrain. |
| `bag` | text | yes | | Free text, same. |
| `location` | text | yes | | Where the item is taken from or bought. Free text, same. |
| `need` | text | yes | | `need`, `bring` or `buy`. Null means the question does not apply. |
| `quantity` | integer | **yes** | | How many to pack. Null means the question does not apply. |
| `quantity_packed` | integer | **yes** | | How many are in the bag. Null means nobody has counted, which is not `0`. May exceed `quantity`; over-packing is not an error. |
| `unit` | text | yes | | "pairs", "days' worth". Carries what the number cannot. |
| `status` | text | no | `not_packed` | `not_packed`, `packed`, `no_need`. |
| `timing` | text | no | `whenever` | `whenever`, `night_before`, `day_of`, `just_before`. |
| `needs_double_check` | boolean | no | `false` | This one needs verifying. |
| `double_checked` | boolean | no | `false` | Whether that verification happened. Meaningless unless the flag above is set. |
| `notes` | text | yes | | |
| `position` | integer | no | `0` | Order within its own list, and with it the order of the groups: a group (the items sharing a `category`) has no row of its own and sits where its items sit. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Quantity is a target and a count**, which is what forces the number to be
numeric: "3 of 5 packed" cannot be computed from free text. The count never
sets `status` — see `business-rules.md`.

**Double-check is two columns, not a fourth `status` value.** The state worth
knowing is *packed and still unverified*: the passport is in the bag and nobody
has looked at the expiry date. One mutually-exclusive field cannot say that.

**Constraints**

| Name | What it enforces |
| --- | --- |
| `ck_packing_item_status` | One of the three statuses. |
| `ck_packing_item_timing` | One of the four timings. |
| `ck_packing_item_need` | `need IS NULL OR need IN ('need', 'bring', 'buy')` — the null arm is explicit for the same reason as `ck_packing_list_leg`. |
| `fk_packing_item_packing_list` | `ON DELETE CASCADE`. At the database level, not only through the ORM relationship — a `DELETE` run by hand from `psql` must not leave orphans either. |

## `label_option`

A suggestion, not a reference. Items store their `category`, `bag` and `location`,
and trip legs their `ticket_type`, as text; these rows exist so a value need not be typed twice, and so a typo can be
pruned.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `kind` | text | no | | `category`, `bag`, `location` or `ticket_type`. Indexed. |
| `value` | text | no | | |
| `position` | integer | no | `0` | Display order within a kind. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `ck_label_option_kind` | `category`, `bag`, `location` or `ticket_type`. |
| `uq_label_option_kind_value` | Unique on the **pair**, so "day bag" can be both a category and a bag — they are different facts. |

Deleting an option leaves the items using it untouched; renaming one rewrites
them. See `business-rules.md`.

## `transport_route`

Getting from one place to another. The places are free text.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `from_place` | text | no | | |
| `to_place` | text | no | | |
| `group_name` | text | yes | | The route's group: routes sharing a value stay adjacent in `position`, null being a group of its own (`business-rules.md`, "Groups"). Stripped; blank is stored as null. |
| `notes` | text | yes | | 備註, one text value. Not the same thing as the route's notes in `transport_note`, which the API calls `note_entries`. |
| `position` | integer | no | `0` | Display order among routes, and with it the order of the groups. Set as a whole by `PUT /api/transport-routes/order`. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

## `transport_option`

One way of doing a route — a bus line, a train service.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `route_id` | integer | no | | FK to `transport_route.id`, `ON DELETE CASCADE`. Indexed. |
| `mode` | text | no | | The line or service name. |
| `advance_ticket` | boolean | no | `false` | A ticket has to be bought ahead. |
| `route_map_url` | text | yes | | |
| `timetable_url` | text | yes | | |
| `live_url` | text | yes | | |
| `direction` | text | yes | | |
| `line_from` | text | yes | | The line's own terminal. |
| `line_to` | text | yes | | The line's other terminal. |
| `board_at` | text | yes | | Where you actually get on. A bus from 台中 to 鹿港 is boarded at 彰化, which is why both pairs exist. |
| `alight_at` | text | yes | | Where you actually get off. |
| `price` | integer | yes | | |
| `duration` | text | yes | | Text, because the values are ranges such as `2h-2h30m`. |
| `headway` | text | yes | | Text, for the same reason. |
| `notes` | text | yes | | |
| `position` | integer | no | `0` | Order within its own route. Set as a whole by `PUT /api/transport-routes/{id}/order`. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `fk_transport_option_transport_route` | `ON DELETE CASCADE`, at the database level. |

## `transport_departure`

One scheduled time. The sheet's 早 / 中 / 下午 / 晚 columns are not stored; they
are computed from `time`, so they cannot drift from it.
The relationship orders departures by `day_type` (alphabetically, so `holiday`
before `weekday`), then `time`.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `option_id` | integer | no | | FK to `transport_option.id`, `ON DELETE CASCADE`. Indexed. |
| `day_type` | text | no | | `weekday` or `holiday`. Public holidays are not modelled. |
| `time` | time | no | | |
| `irregular` | boolean | no | `false` | The sheet's `*`: not every day has this departure. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `ck_transport_departure_day_type` | One of the two day types. |
| `uq_transport_departure_option_day_time` | Unique on (`option_id`, `day_type`, `time`). The API checks first for a readable `409`; this is what holds under a race. |
| `fk_transport_departure_transport_option` | `ON DELETE CASCADE`, at the database level. |

## `transport_note`

A note on a route, shown below its 備註: a title, a description and links. At
least a title or a link is required; the API enforces that (`business-rules.md`),
the table does not. The relationship on the route is `note_entries`, because
`notes` is already the 備註 column.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `route_id` | integer | no | | FK to `transport_route.id`, `ON DELETE CASCADE`. Indexed. |
| `title` | text | yes | | Stripped; a blank one is stored as null. |
| `description` | text | yes | | |
| `position` | integer | no | `0` | Order within its own route; a new note goes last. Set as a whole by `PUT /api/transport-routes/{id}/note-order`. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `fk_transport_note_transport_route` | `ON DELETE CASCADE`, at the database level. |

## `transport_note_link`

One URL on a note, with an optional title. A row per link, not an array or a
text column — see `notes/decisions/2026-11-04-route-note-links-are-rows.md`. The API reads and writes a note's links
as one ordered list, and replaces the rows wholesale on change.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `note_id` | integer | no | | FK to `transport_note.id`, `ON DELETE CASCADE`. Indexed. |
| `url` | text | no | | Stripped, never blank. Not validated as a URL. |
| `title` | text | yes | | What the link is shown as. Stripped; blank is stored as null. |
| `position` | integer | no | `0` | Order within its note, 0..n-1. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `fk_transport_note_link_transport_note` | `ON DELETE CASCADE`, at the database level. |

## `trip`

A named group of journeys, such as a round trip. Only a multi-day trip holds a date of its own;
they belong to its legs. `kind`, `usage` and `auto_saved_at` are the same
columns, with the same constraints, as on `packing_list`.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `name` | text | no | | |
| `notes` | text | yes | | The trip's overall 備註, one-way or round trip. |
| `kind` | text | no | `free` | `template` (範本), `saved` (保存) or `free` (一般). |
| `usage` | text | yes | `unused` for a free row | 狀態: `in_use`, `upcoming`, `unused` or `past`. Set exactly when `kind` is `free`. |
| `auto_saved_at` | timestamptz | yes | | When the row entered 自動保存; orders that queue. Set exactly when `usage` is `past`. |
| `archive_note` | text | yes | | 保存備註 — the remark written afterwards, separate from `notes`. Kept whatever the kind. |
| `done` | boolean | no | `false` | 已準備完成 — the owner's mark that the trip is ready. Settable only while the trip is ready, and cleared by any write that makes it not ready (`business-rules.md`, "Readiness"). Independent of `kind` and `usage`. A copy starts `false`. |
| `ticket_status` | text | no | `not_bought` | 未買票 `not_bought`, 無需買票 `not_needed` or 已買票 `bought`. Only `not_bought` keeps the trip from ready. A copy starts `not_bought`. |
| `shape` | text | no | `one_way` | 單程 `one_way`, 來回 `round_trip` or 多日 `multi_day`. A round trip's legs are in two sections (`trip_leg.section`); a multi-day trip's are on days (`trip_leg.day_id`). |
| `start_date` | date | yes | | Day 1's date, a Taipei calendar day. Set exactly on a multi-day trip. |
| `outbound_title` | text | yes | | 去程's title. Round trips only; leaving that shape clears all four. |
| `outbound_notes` | text | yes | | 去程's remark. |
| `return_title` | text | yes | | 回程's title. |
| `return_notes` | text | yes | | 回程's remark. |
| `visibility` | text | no | `private` | `private`, `unlisted`, `public`. A single trip is the thing expected to be shared. **Nothing reads this yet**, as with `packing_list.visibility`. |
| `created_at` | timestamptz | no | `now()` | Orders every index shelf but 自動保存, newest first (then highest `id`), 一般 after its start, as on `packing_list`. Reads carry it. |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `ck_trip_visibility` | One of the three values. |
| `ck_trip_ticket_status` | `ticket_status IN ('not_bought', 'not_needed', 'bought')`. |
| `ck_trip_shape` | One of the three shapes. |
| `ck_trip_start_date_iff_multi_day` | `(shape = 'multi_day') = (start_date IS NOT NULL)`. |
| `ck_trip_kind` | `kind IN ('template', 'saved', 'free')`. |
| `ck_trip_usage` | `usage IS NULL OR usage IN ('in_use', 'upcoming', 'unused', 'past')`. |
| `ck_trip_usage_iff_free` | `(kind = 'free') = (usage IS NOT NULL)` — a 一般 row always has a 狀態, and nothing else has one. |
| `ck_trip_auto_saved_at_iff_past` | `COALESCE(usage = 'past', false) = (auto_saved_at IS NOT NULL)` — the `COALESCE` matters: for a null `usage` the comparison is NULL, which a check constraint would let through. |

## `trip_day`

One day of a 多日 trip. **Its date is not stored**: it is the trip's
`start_date` plus `position`, so the days of a trip are always consecutive and
none can disagree with the trip.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | | |
| `trip_id` | integer | no | | FK to `trip.id`, `ON DELETE CASCADE` (`fk_trip_day_trip`). Indexed. |
| `position` | integer | no | | 0-based and contiguous, because the date depends on it. |
| `title` | text | yes | | |
| `notes` | text | yes | | The day's 備註. |
| `created_at`, `updated_at` | timestamptz | no | `now()` | |

## `trip_leg`

One entry (一段) of a trip — the sheet's This time row. The table and the API
keep the name leg. Times are timestamps with a zone, entered and shown in the UTC
offset stored beside each, Taiwan's when that is null, and both are optional. The zone is read through `zoneinfo`, which
needs the operating system's zone database; Windows has none, so `tzdata` is a
runtime dependency. The relationship orders legs by
`departs_at`, untimed ones last, then by `id`.

**A row with `backup_of_id` set is a 備案**, a backup of another entry. It is
the same shape in the same table, so it is edited through the same endpoints,
and `Trip.legs` leaves it out: everything that reads a trip's entries gets the
entries alone. A backup is reached through `TripLeg.backups`.

**A row with `attached_to_id` set is a meal attached to another entry.** `Trip.legs`
leaves it out too; it is reached through `TripLeg.meals`.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `trip_id` | integer | no | | FK to `trip.id`, `ON DELETE CASCADE`. Indexed. |
| `backup_of_id` | integer | yes | | FK to `trip_leg.id`, `ON DELETE CASCADE`. Indexed. Set on a 備案; one level only, which the API enforces. |
| `attached_to_id` | integer | yes | | FK to `trip_leg.id`, `ON DELETE CASCADE`, deferred: a meal can be older than the entry it is attached to, and a restore inserts by `id`. Indexed. Meals only. |
| `entry_type` | text | no | `transport` | 交通 `transport`, 景點 `spot`, 用餐 `meal` or 住宿 `lodging`. Fixed once created, which the API enforces. Which fields each has is `app/services/domain/entry_types.py`. |
| `day_id` | integer | yes | | FK to `trip_day.id`, `ON DELETE CASCADE`. Indexed. Set on every entry of a multi-day trip, null on any other trip, on a backup and on an attached meal. |
| `position` | integer | yes | | The entry's place in its day. Set exactly when `day_id` is. |
| `place` | text | yes | | 地點, where a spot or a sleep is; on a meal, its 標題. |
| `meal_type` | text | yes | | 類型: `breakfast`, `lunch`, `afternoon_tea`, `dinner`, `late_night`, `snack` or `other`. Meals only. |
| `location` | text | yes | | 地點 of a meal. Meals only. |
| `companions` | text | yes | | 同行, free text. Not on transport. |
| `content` | text | yes | | 內容. Spots and meals only. |
| `room_type`, `room_number` | text | yes | | 房型 and 房號. Sleeps only. |
| `from_place` | text | yes | | Required on transport and null on any other kind. |
| `to_place` | text | yes | | Required on transport and null on any other kind. |
| `departs_at` | timestamptz | yes | | |
| `arrives_at` | timestamptz | yes | | Never before `departs_at`. Set to `departs_at` by the API when only the departure is given. |
| `departs_utc_offset`, `arrives_utc_offset` | integer | yes | | The clock each time is written on, in minutes from UTC. Null is Taiwan's, +480. |
| `flexible_time` | boolean | no | `false` | 彈性時間: deliberately without a time. |
| `transport_type` | text | yes | | 高鐵 `hsr`, 火車 `train`, 捷運 `metro`, 公車 `bus`, 客運 `coach`, 開車 `car`, 腳踏車 `bike`, 走路 `walk`, 飛機 `flight`, 船 `ship`, 其他 `other`. Decides the fields shown and the labels carried (`LEG_TYPES`, `business-rules.md`). Required on transport and null on any other kind. |
| `direction` | text | yes | | 方向, free text. |
| `ride_type` | text | yes | | 乘車類型 for `car` (`hail`, `own_car`, `car_rental`), 類型 for `bike` (`own_bike`, `youbike`, `moovo`, `bike_rental`). The CHECK is over the union; the API refuses a value that is not the entry's type's. |
| `section` | text | yes | | 去程 `outbound` or 回程 `return` on a round trip; null on a one-way trip. |
| `service` | text | yes | | For example 火車 - 自強. |
| `service_number` | text | yes | | Text: an identifier, not a quantity. |
| `seat` | text | yes | | |
| `price` | integer | yes | | |
| `ticket_type` | text | yes | | Remembered as a `ticket_type` label option. |
| `booked` | boolean | no | `false` | The three steps are recorded separately: paying without having collected the ticket is a real state. |
| `paid` | boolean | no | `false` | |
| `collected` | boolean | no | `false` | |
| `booking_code` | text | yes | | Text, so a leading zero survives. |
| `has_booked` | boolean | no | `true` | Whether the entry shows 已訂票 at all. Fixed on for `hsr`, fixed off where the type has no such label, the entry's own choice otherwise; the API enforces it. `true` because `other`, the default type, has every one on. |
| `has_paid` | boolean | no | `true` | The same, for 已付款. |
| `has_collected` | boolean | no | `true` | The same, for 已取票. |
| `has_booking_code` | boolean | no | `true` | The same, for the booking code (訂票代碼, or 訂單編號 on a car or bike). Not a label: it never counts towards readiness. |
| `notes` | text | yes | | |
| `packing_list_id` | integer | yes | | FK to `packing_list.id`, `ON DELETE SET NULL`. Unique. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

The link lives on the leg rather than on the list or the trip because a leg is
the thing with a departure, and a trip-level link could not say which of a
pair's two lists belongs to which journey.

**Constraints**

| Name | What it enforces |
| --- | --- |
| `ck_trip_leg_arrives_not_before_departs` | `departs_at IS NULL OR arrives_at IS NULL OR arrives_at >= departs_at`. |
| `ck_trip_leg_transport_type` | One of the eleven types. |
| `ck_trip_leg_ride_type` | Null, or one of the seven ride types. |
| `ck_trip_leg_section` | Null, `outbound` or `return`. |
| `ck_trip_leg_backup_has_no_section_or_list` | `backup_of_id IS NULL OR (section IS NULL AND packing_list_id IS NULL)`. |
| `ck_trip_leg_entry_type` | One of the four kinds. |
| `ck_trip_leg_places_fit_entry_type` | Transport has `from_place`, `to_place` and `transport_type` and no `place` or `companions`; any other kind has a `place` and none of the other three. |
| `ck_trip_leg_room_only_on_lodging` | `entry_type = 'lodging' OR (room_type IS NULL AND room_number IS NULL)`. |
| `ck_trip_leg_spot_has_no_booking` | `entry_type NOT IN ('spot', 'meal') OR (price IS NULL AND booking_code IS NULL)`. |
| `ck_trip_leg_content_only_on_spot_or_meal` | `entry_type IN ('spot', 'meal') OR content IS NULL`. |
| `ck_trip_leg_position_iff_day` | `(day_id IS NULL) = (position IS NULL)`. |
| `ck_trip_leg_day_has_no_section` | `day_id IS NULL OR section IS NULL`. |
| `ck_trip_leg_backup_has_no_day` | `backup_of_id IS NULL OR day_id IS NULL`. |
| `ck_trip_leg_meal_type` | Null, or one of the seven. |
| `ck_trip_leg_meal_fields_only_on_meal` | `entry_type = 'meal' OR (meal_type IS NULL AND location IS NULL)`. |
| `ck_trip_leg_attached_is_a_placeless_meal` | An attached row is a meal with no `backup_of_id`, `day_id` or `section`. |
| `ck_trip_leg_flexible_has_no_time` | `NOT flexible_time OR (departs_at IS NULL AND arrives_at IS NULL)`. |
| `ck_trip_leg_utc_offsets` | Each null, or from UTC-12 to UTC+14. |
| `fk_trip_leg_day` | `ON DELETE CASCADE`: deleting a day deletes what is on it. |
| `uq_trip_leg_packing_list_id` | A list is linked from at most one leg. The API checks first for a readable `409`; this holds under a race. |
| `fk_trip_leg_trip` | `ON DELETE CASCADE`, at the database level. |
| `fk_trip_leg_backup_of` | `ON DELETE CASCADE`: a backup means nothing without its entry. |
| `fk_trip_leg_packing_list` | `ON DELETE SET NULL`: deleting a list must not delete a booking. |

## `packing_list_link`, `trip_link`, `trip_leg_link`

One URL under a 備註, with an optional title: on a list, a trip, or an entry or
backup. Three tables with one shape (`LinkMixin` in `app/models/link.py`), read and
written as `note_link` is.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `list_id`, `trip_id` or `leg_id` | integer | no | | FK to the owner, `ON DELETE CASCADE`. Indexed. |
| `url` | text | no | | Stripped; never blank. |
| `title` | text | yes | | What the link is shown as. Stripped; blank is stored as null. |
| `position` | integer | no | `0` | Order under its owner. |
| `created_at`, `updated_at` | timestamptz | no | `now()` | |

## `note`

A 筆記: a title, a description and links, kept in groups. A route note's shape
without the route, and with a required title.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `group_name` | text | yes | | The note's group: notes sharing a value stay adjacent in `position`, null being a group of its own (`business-rules.md`, "Groups"). Stripped; blank is stored as null. |
| `title` | text | no | | Stripped; the API refuses a blank one. |
| `description` | text | yes | | Multi-line. |
| `position` | integer | no | `0` | Order among all notes, and with it the order of the groups. Set as a whole by `PUT /api/notes/order`. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

## `note_link`

One URL on a 筆記, with an optional title, as `transport_note_link` is on a route
note. The API reads and writes a note's links as one ordered list, and replaces
the rows wholesale on change.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | integer | no | `serial` | |
| `note_id` | integer | no | | FK to `note.id`, `ON DELETE CASCADE`. Indexed. |
| `url` | text | no | | Stripped; never blank. |
| `title` | text | yes | | What the link is shown as. Stripped; blank is stored as null. |
| `position` | integer | no | `0` | Order within its note. |
| `created_at` | timestamptz | no | `now()` | |
| `updated_at` | timestamptz | no | `now()` | |

**Constraints**

| Name | What it enforces |
| --- | --- |
| `fk_note_link_note` | `ON DELETE CASCADE`, at the database level. |
