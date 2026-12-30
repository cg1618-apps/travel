# Documentation for travel

Start here. Every page describes the system **as it is**, in the present tense —
never how it got here. The record of how things changed lives in git history and
in `notes/`.

| Page | What it holds |
| --- | --- |
| `notes/decisions/` | Why things are the way they are, including rejected alternatives: one file per decision, `YYYY-MM-DD-<topic>.md`. The one place that is allowed to talk about the past. |
| `deployment-selfhost.md` | What a release does to the box, and what your options are when one fails. `bin/rollback` names this page when it freezes. |
| `api.md` | Every HTTP endpoint, the shared conventions, and the two-step refusal that guards 自動保存. |
| `frontend.md` | How the React app is laid out, the visual language it shares with the media tracker, and the mobile-first rules a new screen follows. |
| `frontend-multi-day.md` | How a 多日 trip is shown and edited: days, 景點 and 住宿, clock times, dragging. |
| `business-rules.md` | Kinds, usage and what fills 自動保存, the order the shelves are in, what a copy carries, when an item is due, and how the common options behave. |
| `data-model.md` | Every table, what each column means, and which rules the database itself enforces. |
| `testing.md` | How the tests are laid out, what each fixture gives you, and what a refusal test has to set up before it can fail. |
| `sheet-import.md` | How the owner's Google Sheet export is loaded into an empty database, what each tab becomes, and what is skipped or refused. |
| `sheet-backup.md` | How the whole database is copied to the Travel sheet and restored from it, what the readable tabs show, and what a restore refuses. |
| `logging.md` | What a log line looks like, why uvicorn's loggers are taken over, and why an inbound `X-Request-ID` is validated even though this app is gated. travel's half of a platform contract. |
| `to-do-next.md` | Decided work nobody has started, in the order it is to be built. An item is closed by deleting it in the change that builds it. |
| `open-items.md` | Known defects and unmade decisions nobody is working on. Everything in it is open; an item is closed by deleting it in the change that fixes it. |
| `superpowers/` | Where a spec and a plan live **while a task is in progress**, and nowhere else. Both are deleted when that task ends, with anything durable moved into a real page first — so the directory is absent between tasks, which is its normal state. |

Packing lists, transport and trips (single, round and day by day) are built, the owner's sheet can be loaded with `scripts/import_sheet.py`, and everything is backed up to the Travel sheet and restorable from it. There is still no buying list and no rules. Under the feature sits the skeleton:
config read once from the environment, a `/api/health` endpoint that checks
the database's Alembic revision against the code's, the Alembic chain, a
React/Vite frontend uvicorn serves once built, a production container and
compose file, and `dev.ps1` for local development. Commands and ports are in
`CLAUDE.md`, not repeated here. Pages appear as the application does, so this
table grows with it.
