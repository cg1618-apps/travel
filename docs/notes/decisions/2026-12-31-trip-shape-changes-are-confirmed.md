# A change of a trip's shape converts and asks, instead of refusing

The first rule refused any change that would lose something, naming what to
delete first. That made a round trip with two titles impossible to turn into days
without retyping them, which is the change most worth making.

**Now the change moves what it can and deletes the rest after a yes.** 去程 and
回程 become days with their titles and remarks. 交通 is kept in every direction,
because every shape has room for it. The server still refuses a change that
deletes until `shape_confirmed` is sent, so a client that does not ask cannot lose
data by accident.

**回程 keeps its real date.** Rejected: always making it Day 2, which would move
its times away from the ticket's.

**The page asks every time, and is red by direction, not by content.** The owner
asked for one predictable question rather than one that depends on what the trip
holds.
