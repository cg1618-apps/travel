# 多日 trips: implementation plan

**Spec:** `docs/superpowers/specs/2026-12-30-multi-day-trips-design.md`. It holds
the rules; this holds the build order, the files and the traps.

**Shape of the work:** one branch, `feat/multi-day-trips`, one PR into `dev`.
`round_trip` leaves the API in Task 2, so backend and frontend cannot land
apart. Each task is one or more commits and leaves the checks green.

## Constraints on every task

- Failing test first. A refusal test asserts the allowed case on the same
  fixture.
- The matching page in `docs/` changes in the same commit as the behaviour.
- Domain functions never raise `HTTPException`; routers turn refusals into 422.
- 單程 and 來回 behaviour does not change. Their tests are edited only where they
  name `round_trip`.
- Nothing in git mentions AI.

Checks: `venv/Scripts/python.exe -m pytest <files> -q`,
`venv/Scripts/ruff.exe check .`, and in `frontend/`: `npm test`, `npm run lint`,
`npm run build`.

---

### Task 1: Migration and models

**Files:** create `alembic/versions/t7rip0000007_multi_day_trips.py`; modify
`app/constants.py`, `app/models/trip.py`, `app/models/__init__.py`,
`app/services/sheet_backup/tabs.py`,
`tests/api/test_migrations_build_the_schema.py`,
`tests/unit/test_sheet_backup_tabs.py`, `docs/data-model.md`.

- [ ] Before upgrading the development database: dump `travel` to
  `C:\Users\q601513\`, and list the dump in the platform's `CLAUDE.local.md`.
- [ ] Constants: `TripShape` (`one_way`, `round_trip`, `multi_day`) and
  `EntryType` (`transport`, `spot`, `lodging`). `Leg` is untouched: packing lists
  share it.
- [ ] Tests from `t6rip0000006` upward with rows in place: a one-way and a round
  trip get the right `shape`; downgrade restores `round_trip`; a 多日 trip
  downgrades to one-way with its transport, without its spots and sleeps or
  their backups.
- [ ] Tests for each CHECK, one accepted and one refused row each.
- [ ] Upgrade order: add `shape`, backfill, drop `round_trip`; add `start_date`;
  create `trip_day`; add the `trip_leg` columns with `entry_type` defaulting to
  `transport`; relax `from_place`, `to_place`, `transport_type`; add the CHECKs
  last. Downgrade reverses this and deletes spots and sleeps **before** putting
  NOT NULL back.
- [ ] Models: `TripDay`; `Trip.days` ordered by `position`; `TripDay.date`
  computed from the trip. `Trip.legs` keeps its filter on `backup_of_id` and
  orders by day position, then `position`, then today's order, so nothing
  changes for trips without days.
- [ ] Restore tab `Trip Day` between `Trip` and `Trip Leg`.

### Task 2: `shape` replaces `round_trip`

**Files:** `app/schemas/trip.py`, `app/routers/trip.py`,
`app/services/domain/trip.py`, `app/services/sheet_backup/readable.py`,
`frontend/src/lib/labels.js`, `frontend/src/pages/Trip.jsx`, every test naming
`round_trip`, `docs/api.md`, `docs/business-rules.md`.

- [ ] A pure rename in behaviour: `apply_round_trip` becomes `apply_shape`, for
  the two existing shapes. `multi_day` is refused until Task 5.
- [ ] `ROUND_TRIP_LABELS` becomes `SHAPE_LABELS`; `RoundTripToggle` becomes
  `ShapeToggle`.

### Task 3: Spots and sleeps as entries

**Files:** create `app/services/domain/entry_types.py`; modify
`app/schemas/trip.py`, `app/routers/trip.py`, `app/services/domain/leg_types.py`,
`app/services/domain/trip.py`; create `tests/api/test_trip_spots_and_sleeps.py`.

- [ ] `entry_types.py` says which fields each kind has and requires. Create and
  update are judged against it: a missing `place`, a `room_type` on a spot, a
  `from_place` on a sleep and a changed `entry_type` are all 422.
- [ ] `leg_types` looks up `LEG_TYPES[transport_type]`, which is null on a spot
  or sleep. `enabled_labels` returns nothing and `shows` false for those, so
  readiness and the sheet do not crash.
- [ ] `fill_arrival` runs for transport only.
- [ ] A backup takes its entry's `entry_type`. `_STAYS_WITH_THE_ROW` gains
  `day_id` and `position`.

### Task 4: Days, order and dates

**Files:** create `app/services/domain/trip_days.py`,
`tests/unit/test_trip_day_order.py`, `tests/api/test_trip_days.py`; modify the
router, schemas and `docs/api.md`.

- [ ] Pure functions first, with unit tests: `entry_time(leg)`,
  `placed(entries, entry, wanted_index)` returning the new order, and
  `order_refusal(entries)`. Cases: inserted between timed entries with untimed
  ones on both sides; equal times; an edit that keeps its place; one that does
  not; a cleared time; later than everything.
- [ ] `shift_entries(entries, days)` moves both times of entries **and their
  backups**.
- [ ] Endpoints as the spec lists them. Adding, deleting and reordering days all
  end in one function that renumbers positions and shifts each day's entries by
  the change in its date.
- [ ] `start_date` in `PATCH /api/trips/{id}` shifts everything.
- [ ] Refusals: a time on another date, `day_id` from another trip, `day_id` on a
  trip without days, none on one with them, deleting the last day, a 61st day.
- [ ] Promoting a backup re-places the entry, since its time changed.

### Task 5: Creating, converting and copying

**Files:** `app/services/domain/trip.py`, `app/services/domain/trip_days.py`,
router, schemas; extend `tests/api/test_trip_copy.py`; create
`tests/api/test_trip_shape.py`.

- [ ] Create a blank 多日 trip from `start_date` and `day_count`.
- [ ] Both conversions, each refusal beside its allowed case.
- [ ] Copy: create the days first and map old day ids to new ones; anchor on
  `start_date`; reset `room_number` and `booking_code`. `needs_start_date` is
  always true for 多日. `UnlinkedLeg` gains `place`, with `from_place` and
  `to_place` nullable.

### Task 6: What else reads a trip's dates

**Files:** `app/services/domain/dashboard.py`, `app/models/packing_list.py`,
`app/services/sheet_backup/readable.py`, `frontend/src/lib/trips.js`,
`frontend/src/lib/kinds.js`, `frontend/src/lib/calendar.js`, their tests,
`docs/sheet-backup.md`.

- [ ] Start and end of a 多日 trip, in Python and JavaScript. The dashboard rule
  is written in both, so the pinned cases change together.
- [ ] A list linked to an untimed entry takes its day's date, and
  `departure_source` says `trip_leg`.
- [ ] Readable tab: a block per day, with the added columns. Backup and restore
  of a 多日 trip returns the same rows.

### Task 7: Frontend pieces

**Files:** create `frontend/src/lib/entryTypes.js`, `frontend/src/lib/days.js`,
with tests; modify `labels.js`, `endpoints.js`; split
`frontend/src/pages/Trip.jsx`.

- [ ] `Trip.jsx` is 1,344 lines. Move `LegCard`, `AddLeg` and their helpers to
  `frontend/src/components/trip/` first, as a commit that changes no behaviour.
- [ ] `days.js`: clock plus day to instant and back, end-day choices, whether a
  drop keeps time order, and which later days show `（第 n 晚）`.
- [ ] `EntryCard` renders transport through the existing card, and spots and
  sleeps with their own fields. 訂房代碼 reuses `BookingCode`, 價錢 `PriceCell`.

### Task 8: The 多日 page and the index

**Files:** create `frontend/src/components/trip/DaySection.jsx` and its test;
modify `Trip.jsx`, `Trips.jsx`, `CreateFromTemplate.jsx`, `Dashboard.jsx`,
`docs/frontend.md`.

- [ ] Day sections, ⋯ menus, drag within a day with `Sortable`, 在下面新增, 移到
  Day N, the three add buttons, + 新增一天, and the start date in the header.
- [ ] Refusals are shown on the page: a drop out of order, a conversion, a time.
- [ ] The create form offers the three shapes; 多日 index cards show a line per day.
- [ ] Component tests: a refused drop restores the order; a spot between two timed
  entries sends the right order; the later-night line appears.
- [ ] Run the app and build the owner's own three-day example at phone and desktop
  width.

### Task 9: Finish

- [ ] Decision files: days as structure, spots and sleeps in `trip_leg`, `shape`
  over two booleans.
- [ ] Update `CLAUDE.md`'s status and `docs/README.md`. Delete the spec and this
  plan in the same commit.
- [ ] Tests for touched files and neighbours, all fast checks, one Alembic head.
- [ ] PR into `dev`, merged on green. The release into `main` is separate, needs
  the owner to merge it, and **will need approval after the merge** because it
  carries a migration.
