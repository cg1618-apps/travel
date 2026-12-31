# CLAUDE.md — travel

**The generic rules are not in this file.** Git workflow, branch and pull
request discipline, concurrent sessions, the machine-wide test lock, the
credentials rule, worktrees and documentation discipline live in
`cg1618-apps/platform`'s `CLAUDE.md`, one directory up. Claude Code loads it
first and this file second, so everything there applies here unless this says
otherwise.

## What this application is

**travel** is trip preparation, and the record of how to get places. What it is meant to
hold, in the owner's words:

- a **packing list** and a **buying list**;
- **rules** — the things learned the hard way and not to be relearned;
- **transportation information**, both general and for the trip currently
  planned.

**This is deliberately the smallest of the four applications**, media included.
That makes it the best candidate to take through the deploy pipeline first: the
smallest surface on which to prove the platform's app contract end to end.

## Status

**Packing lists, transport and trips are built, day-by-day plans with spots,
meals and sleeps included; the owner's Google Sheet can
be loaded once with `scripts/import_sheet.py`, and the whole database is backed
up to the Travel sheet and restored from it (`docs/sheet-backup.md`); there is
still no buying list and no rules.** Under the features is the skeleton — the app runs locally, builds
as a container, and answers a health probe that compares the revision the
database is stamped with against the head the running code ships.

`0001_baseline` is deliberately empty, so the from-zero proof existed before
the first column did rather than being added once the chain was already long.
`p1acking0001` is the first revision that proof actually checks.

**Revision ids are mnemonics, not sequence numbers** — `p1acking0001`, the way
the media tracker names its own. Only `0001_baseline` is numbered, and it came
from the skeleton rather than from a choice.

It is `status: live` in the platform's `apps.yml`, so the tunnel routes
`travel.cg1618.com` to this app. That is a statement about the hostname being
routed, not about anything interesting answering on it.

Whether the DNS record exists, and whether Cloudflare is actually enforcing
Access today, are the platform's to know and are recorded there. Only a probe
from the open internet answers the second one, which is what the platform's
`bin/check-exposure` is for. Asserting either here is how the previous version
of this line went stale: an app file holding a platform fact it has no way to
keep true.

A feature starts with design, not implementation — brainstorm into
`docs/superpowers/specs/`, and only then plan.

## The contract this app owes the platform

Four things, none of which names a framework:

1. **A container listening on port 8002**, publishing nothing to the host.
2. **A health path** that answers 200 only when the app can actually serve —
   not a route that returns 200 with the database down. It is `/api/health`
   here, declared as such in the platform's `apps.yml`; moving it means
   changing both. (`food` and `art` use `/health`; the path is per-app, not a
   platform-wide convention.)
3. **`DATABASE_URL` read from the environment.**
4. **A `main` branch that is production**, moving only by pull request.

The platform's `docs/registry.md` and `docs/shared-stack.md` hold the detail,
including the network alias (`travel-app`) the tunnel routes to.

## Stack

**FastAPI + PostgreSQL on the backend, React + Vite on the frontend** — the
same shape as the media tracker, deliberately. Four months of patterns exist to
copy from, and the platform's app contract is enforced by `apps.yml` and the
deploy pipeline rather than by every app being different.

The cost is known and accepted: a build step, a second port in development, and
a `frontend_dist/` that goes stale if you forget to rebuild. The media
tracker's `CLAUDE.md` documents each of those.

Migrations: Alembic. `entrypoint.sh` runs `alembic upgrade head` on every
container start, and the app ships `deploy/migrations` with `current`, `added`
and `downgrade` — the hook the platform's deploy pipeline calls to roll a
migration back, because reading a version table and reversing a migration are
specific to the tool an app uses and cannot be generic.

## Who can see it

**Nobody but you, today.** `exposure: cloudflare-access` in the platform's
registry: Cloudflare authenticates before a request reaches the box, so there
is no login page, no session, no password and no auth code in this app. One
user, one person's data.

**But sharing is expected**, and the shape is already known: a single trip's
information sent to the people going on it. That is why this app is *not* on
the platform's never-public list — for `journal`, `health` and `money` public
is never correct; here it is a change the app is meant to want.

Three things make that change cheap, and all three are free now and expensive
later:

1. **Anything shareable lives under `/s/...`** from the first route. Opening one
   trip to the world is then an Access policy that exempts that prefix, not a
   redesign — because Access is all-or-nothing per path.
2. **Shareable entities carry a visibility field from the first migration** —
   `private` / `unlisted` / `public`, everything `private`. The column is
   trivial to add later; retrofitting the *checks* at every read path is not.
3. **A password on a shared thing is a share token, not an account.** There is
   never a second identity here, so the model is "this trip has a secret link,
   optionally with a passphrase" — a field on the object, never a users table.

**The dangerous moment is the flip**, if it ever comes: moving from
`cloudflare-access` to `public` moves the gate from Cloudflare into this
codebase. The visibility checks have to work *before* that lands, and be tested
for refusal with fixtures that make refusal possible — a check over an empty set
passes without ever firing.

## Commands

```bash
venv/Scripts/python.exe -m pytest tests/ -q      # tests
venv/Scripts/ruff.exe check .                    # lint
cd frontend && npm run build                     # writes frontend_dist/ for uvicorn
cd frontend && npm run lint                       # oxlint
cd frontend && npm test                          # vitest, once
alembic upgrade head
alembic revision --autogenerate -m "describe change"

.\dev.ps1   # shared Postgres (cg1618-dev-db, database "travel") +
            # uvicorn --reload on :8002 + vite on :5175, one window
dev.cmd     # the same thing from cmd.exe or a double-click
```

**Ports are box-wide**, allocated in the platform's `apps.yml`: uvicorn binds
the app's registry port, and Vite binds `5173 + (port - 8000)`. `travel` is
uvicorn `8002`, Vite `5175` — `media`'s `8000`/`5173` on the same laptop must
stay undisturbed, which is why `dev.ps1` refuses to start rather than picking
a free port when 8002 is already held.

**One PostgreSQL container, one database per app, and the platform owns it.**
`travel` has no `docker-compose.yml` of its own in development — it runs its
`travel` database inside `cg1618-dev-db`, described by the platform's
`docker-compose.dev-db.yml`. `dev.ps1` brings that project up; it never creates
or owns the server.

It used to be `anime_site_postgres_db` inside **media's** compose project, and
the misleading name was the smaller half of that: a `docker compose down` in
any media tree removed the database `travel` was using. A compose project of
its own is what makes that impossible.
