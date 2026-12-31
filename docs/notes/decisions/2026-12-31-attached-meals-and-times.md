# A meal inside another entry, 彈性時間, and a UTC offset for each time

**An attached meal is a `trip_leg` row naming its entry**, as a 備案 does, so it
keeps every field, its own 備案 and its own packing list. Rejected: a text field
"meals" on each entry, which has no time or place; and leaving the meal in the
day with a visual link, which a drag would break.

**It has no day of its own.** Its entry's day is its day, so the two cannot
disagree and a drag moves one row. That is also what lets 單程 and 來回, which
have no days, hold meals.

**Deleting the entry keeps the meals on a 多日 trip and deletes them elsewhere.**
A meal has a day to fall back to on the first and nowhere on the others. The
dialog says which.

**彈性時間 replaces the time.** 未定時間 is "not decided yet" and 彈性時間 is
"deliberately open"; "about 12:00, flexible" would be a third thing to order by.

**The offset is stored beside each time, as minutes, null for Taiwan.** A
timestamp with a zone keeps the instant and forgets the clock it was written on,
and a flight has two clocks. Rejected: one zone per trip, which a flight breaks,
and named zones, which need a picker of hundreds and the rules of daylight
saving to say what an offset says outright.

**The packing list stays limited to one entry.** Its date comes from the entry,
and two entries would give it two.
