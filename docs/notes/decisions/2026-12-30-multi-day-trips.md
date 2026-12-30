# A multi-day plan is a third shape of trip, made of days

The owner wanted a complete plan: day 1 is transport, spot, transport, spot,
spot, sleep; day 2 goes on. A one-way or round trip records only A to B and
perhaps back.

**A shape of the trip, not a second system.** The plan needs what trips already
have: transport entries with their types, ticks and codes, 備案, packing-list
links, templates, copying with a date shift, 自動保存 and the sheet backup. A
separate system would repeat all of it, and `uq_trip_leg_packing_list_id`
could not hold across two.

**Days are rows, and a day's date is not stored.** It is the trip's
`start_date` plus the day's position, so days cannot have gaps, repeat or
disagree with their order. Rejected: grouping entries by their date, which
gives an untimed entry and an empty day nowhere to be; and a 停留 section
between 去程 and 回程, which holds spots but not days.

**Spots and sleeps are `trip_leg` rows with an `entry_type`.** They share the
order, times, 備案 and packing-list link with transport. Rejected: a table per
kind, where one ordered list would span three tables.

**One `shape` column, not `multi_day` beside `round_trip`.** Two booleans allow
a trip that is both.

**A position for every entry, checked against time.** Sorting by time alone
cannot put an untimed entry between two timed ones. A position alone would let
the day read out of order.

**The downgrade deletes the spots and sleeps** and turns a 多日 trip into a
one-way one. The old schema has nowhere to put them.
