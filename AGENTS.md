# HomeGym

A web app that runs on a computer of the user's own and logs home workouts from a phone or tablet.

## This repository is public

- Nothing about who uses the app goes in it: no names, addresses, host names, home folders, sums of
  equipment, health or habits; in the examples only `example.com` and `laptop.example.ts.net`. The same
  holds for commit messages, authors and pictures.
- `docs/` (specs, plans) and `.claude/` stay on the computer: Git ignores them. If they are there, read
  `docs/superpowers/specs/00-overview.md` first; it wins over every other file. Quote nothing from them here.
- Before a push: `npm run check-push`. `npm run check-push -- --install` makes Git run it by itself.
- Only `main` and `media` are pushed.

## Skills for UI work

Those that help are named in `skills-lock.json`: `ui-sdk`, `shadcn-svelte`, `svelte-core-bestpractices`,
`web-design-guidelines`.

Before using UI SDK read `node_modules/@ui-sdk/svelte/docs/llms.txt`, then only the pages you need.

## Commands

- `npm run dev`: dev server
- `npm run build`, then `npm start`: the built app, on 127.0.0.1:4321 (variables in `.env.example`)
- `npm run check`: types; `npm run lint`: Prettier and ESLint; `npm run format`: fix formatting
- `npm test`: unit tests; `npm run test:e2e`: build and Playwright
- e2e in a container: `PLAYWRIGHT_CHROME=/usr/bin/google-chrome`

## Scripts for the computer that runs it

- `npm run launch` and `npm run stop`: the built app under `scripts/launcher.mjs`, which starts it
  again when it ends. They talk through a local pipe (`scripts/service.mjs`); on Windows the task
  "HomeGym" runs the launcher.
- On Linux a systemd user service `homegym` runs `scripts/start.mjs`; the same commands talk to it
  (`scripts/systemd.mjs`), only from its own folder and with its own `DATA_DIR`. `npm run update` builds
  in `.next-version` while the app runs, then swaps. Texts never call the computer a laptop.
- `npm run address`: the address for the phone, nothing else.
- `npm run restore -- <file.db>` (app stopped), `npm run import-log -- <file.md> [--write]` (app running).
- `npm run update` takes the branch `main` of the repository in `package.json` (or `UPDATE_FROM`),
  `npm run update-media` its branch `media`: one commit without history, with `media/`, `media.sha256`
  and `CREDITS.md`. With a path they take a bundle, or a zip or folder.
- `scripts/setup.ps1`, `update.ps1` and `uninstall.ps1` only call Windows and the `.mjs` scripts; every
  step with logic is in Node, with tests. Over a working build `setup.ps1` builds with
  `update.mjs --rebuild`, so that a failure leaves the old one running.
- `.mjs` in `scripts/` use only Node's own modules, import no `.ts`, print Romanian sentences and exit
  with 1 on failure.
- `.ps1` are for Windows PowerShell 5.1: UTF-8 with BOM, no `??`, `?.`, ternary, `&&` or `||`,
  `npm.cmd` instead of `npm`, no `2>&1`.
- No script deletes a database or `DATA_DIR`, or runs `git clean` or `git reset --hard`: `data-local`,
  with the log, is inside the project folder. A database is replaced only by `replaceDatabase`.
- The exercise videos are in `media/`, which Git ignores; `MEDIA_DIR` in `.env` points there. Only
  `npm run update-media` writes in it: what `media.sha256` confirms. Tests use `tests/e2e/media`.
- `npm test` also runs the `.ps1` files when `PWSH` is the path of a PowerShell 7, and checks them for
  5.1 when `PSSCRIPTANALYZER` is the path of `PSScriptAnalyzer.psd1`.

## Exercise data

- `npm run import-catalog -- <folder>` reads `catalog.js` from the folder and rewrites
  `data/exercises.base.json`, nothing else. Build again to see the change.
- A new exercise also needs its record in `data/exercises.app.json` (without it, the exercise is left
  out) and its Romanian text in `data/exercises.ro.json` (without it, English shows). The command
  names those that miss one, and those whose English text changed since the translation.
- `npm test` fails, with the ids, while the three files disagree.

## Data in the browser

- Never add `src/routes/+layout.server.ts`: while the laptop is away it turns a refresh or a link into
  a full page load, and Chrome's error replaces the app. The root reads `/api/state` in `+layout.ts`.
- The log is written only with `log.writeEntry`, `log.writeSet` and `log.remove`
  (`src/lib/client/log.svelte.ts`), and shown through `log.view`. No other `fetch` for it. The settings
  use `save()`.
- After a change reload data with `refresh()` (`src/lib/client/sync.ts`), never with `refreshAll()`.
- Times come from `now()` (`src/lib/client/clock.ts`), never from `Date.now()`; read it once per action.
- A new page goes into `src/lib/client/routes.ts`, so that it opens while the laptop is away.

## Under the finger

- Whatever has its own sideways or free drag carries `data-own-drag` (`src/lib/client/sideways.ts`):
  from there a finger doesn't change the screen (`page-swipe.ts`). `sideways.test.ts` lists them.
- Fixed elements of a page carry `data-shell`: they stay while the page moves.
- The four screens of the tabs are the `Screen.svelte` beside their `+page.server.ts`; `Screens.svelte`
  shows them from the layout and keeps those beside it mounted. In them use `getScreen()`
  (`screen.svelte.ts`) for the address and for whether it is shown, never `page.url`; ids must
  differ between them.

## Claude

- No test and no step ever sends a real request to Claude. Tests use `tests/fake-claude.mjs`, through
  `fakeClaude()` in `tests/fake-claude.ts`. Without it `CLAUDE_PATH` points to a file that doesn't
  exist, never to nothing: empty, the real program would be found on `PATH`.

## Code

- SvelteKit 3 has no `$lib`. Import with `#lib/….js` (the extension is required: `#lib/utils.js` for
  `utils.ts`, `#lib/components/ui/Wheel.svelte`).
- Import icons one by one, `import CalendarDays from '@lucide/svelte/icons/calendar-days'`, never from
  the `@lucide/svelte` root (it is very slow).
- Must run on Windows 11 and Linux: no native modules at run time, no bash-only npm scripts, build
  paths with `node:path`.
