# Text RPG — starter framework

A data-driven, mostly-text RPG that runs in the browser. Game **content** lives in
JSON files under `content/`; the **engine** in `src/` reads that content and runs it.
You add content by adding files: no code changes needed.

## Running it (Windows)

1. Install **Node.js LTS** from https://nodejs.org and **VS Code** from https://code.visualstudio.com
2. Unzip this folder somewhere, then in VS Code: *File → Open Folder…* → pick `text-rpg`
3. Open the terminal (*Terminal → New Terminal*) and run:
   ```
   npm install
   npm run dev
   ```
4. Open the address it prints (usually http://localhost:5173).

When `npm run dev` is running, saving any content file reloads the game right away.
Your progress is kept in the browser, so you pick up where you left off. Use **New game** to restart.

| Command            | What it does                                              |
|--------------------|-----------------------------------------------------------|
| `npm run dev`      | Play while you edit                                       |
| `npm run validate` | Check all content for typos and broken links between ids  |
| `npm run build`    | Validate, then build a finished game into `dist/`         |
| `npm test`         | Play the game automatically and check nothing broke (about 20 seconds) |

### Tests (`tests/`)

`npm test` runs every `tests/*.test.mjs` file. They load the content and play the real game engine:
- **`quests.test.mjs`** takes every quest, works each goal through whatever content advances it (an encounter, an
  object, an NPC, a location's hook, a fight, a faction stat), and turns it in. Before each step it sets the party up the
  way a real player would have: the items the step needs in hand, the flags, standing and quest states it asks for, the
  zone state, a new game day for once-a-day steps, and the escorted NPC in the party.
- **`encounters.test.mjs`** plays every encounter through where it's found (fights, Story Challenges, scenes) and checks
  nothing is left stuck open.
- **`content.test.mjs`**: every quest can be started and turned in, every quest-starting item can be found, every item
  a quest step needs in hand can be found (so handing it over in the quest test hides nothing), every location can be
  reached.
- **`feats.test.mjs`**: the starfield, feat points, lighting, dimming and resetting, keystone bonuses and procs on the
  sheet, Star-Charts, and companions choosing their own.
- **`talents.test.mjs`**: the talent-point budget, costs, themes and resonance, and old grids converting.
- **`titles.test.mjs`**: titles earned, worn and shown (and the auction house dropping made-up ones), trophies
  dropping, mounting and counting, and the wall's milestones and bonuses.
- **`greenwood.test.mjs`** (the Greenwood and The Wild Hunt) and **`features.test.mjs`** (Story Challenge ease, the
  attribute draughts, Midnight at the King's bed once a game day, no "the" before named creatures in the combat log).

The quest and encounter sweeps keep a **baseline** (`tests/baseline/`): the quests and encounters that worked last time
(all 531 quests and all 3,554 encounters when it was recorded). Anything on that list that stops working fails the
test, by name, with the reason. A quest with several ways to finish fails only when every way is broken. When new
content is added, `npm test -- --update` records it. `npm test -- greenwood` runs only the files whose names contain "greenwood".

## Writing content: names and descriptions

Write reusable things (cards, buffs, items, loot tables, stances, skills, mob types, races, classes) so they still make sense
somewhere else later. Give them descriptive names, and describe what they *are* or *do*, not who uses them or where they
turn up: "An ear-splitting squeal that drives the user into a frenzy", not "The Rat Matriarch's card". The monster, location
or encounter that uses something can say so in its own description. Ids never show in the game, so they can stay as they are.

## Writing content: combat encounters

The threat system's job is fair, challenging fights at any zone and any level. Build combat encounters on it:
- **Use shared mob tables.** A battle names one or more mob tables (`"mobTable": ["rat_pack"]`; two for a mix, like
  `["fey_folk", "living_plants"]`). Its own `"table"` rows are added to them. Mob tables live in `content/mobTables/`
  and are edited like loot tables (**Mob table** in the editor).
- **What goes in a mob table:**
  - **5 or more different monsters, preferably more**: variants on one theme (rats, the restless dead, the Thornfang),
    or a paired mix of two.
  - **Spread across levels**, from the bottom of the game to the top, so the party meets tougher variants as it levels up.
  - **An elite about one in seven**, with at least one low-to-mid-level elite as well as a high one.
  - **About one monster in three with a drop of its own**: an item unique to it (gear for its level, or a trophy that
    says it is only for selling) in a `<monster>_drop` loot table.
- **When a new zone raises the intended party level**, go back over the older themes and add tougher variants that
  match it. Every fight that uses the table gets them at once.
- **A fixed line-up (`"monsters"`) is only for the occasional special encounter** that really needs it, such as a
  scripted quest fight. Mark it `"fixed": true` so the audit skips it.
  - Bosses and challenge battles are exempt.
  - A boss or a named leader can be `"first"`, with a mob table for the rest of the fight.
  - Don't promise an exact number of foes in the text ("Wreckers are…", not "Two wreckers…").
- **`node scripts/audit-encounters.mjs [--list]`** shows which battles still need converting, and each mob table's
  level spread, elites and drops.
- **Every choice needs a trade-off.** When an encounter offers two or more options, none may be better than another on
  every count (the player would learn it and always pick it). Give each option its own upside and downside: a TU cost
  for labour (`"tu": 1` on the choice), a gamble (`"random"` outcomes: a trap, an ambush, a disease, a fine), or a price
  with another faction (reporting a crime angers Nestor; kneeling to the Theocracy displeases the Conclave). "Walk on"
  should be a real choice: the safe one. **`node scripts/audit-choices.mjs [json]`** lists choices another option beats
  on every count.

**Threat does the rest**, as designed. Each monster costs its level from the budget, so a low-level party mostly meets
the low-level variants and a high-level party can afford the tough ones. A hard fight (up to 150% of the party's levels)
can still bring a higher-level kind now and then: that's intended.

## Writing content: monsters (families, roles, actions)

Every monster belongs to a **family** (`content/monsterFamilies/`, "family": "wolves") and has a **role**
("role": brute, tank, skirmisher, assassin, archer, caster, healer, support or swarm). The validator warns about a monster
without them (pets aside).
- **A family is a theme**, not a mob table: Elderwild, Greenwood and starving winter wolves are all Wolves. It lists 3–5
  core **`actions`** (its signature moves) and **`extras`** (what elites, bosses and archetype kits add). A member's deck
  may only use its family's actions and extras, plus its own **`signature`** (named foes). Bosses may use anything.
- **Each family fights its own way**: its actions, behaviors (from its role), damage-type strengths and weaknesses,
  passive traits (procs) and stances. The weakest members carry one or two of its actions, the strongest all of them;
  elites add one or two of their own.
- **Sentient families** (bandits, cults, tribes, guards, fae courts) are built from **archetype kits**: fighter, guardian,
  rogue, archer, caster, healer, shaman, commander, brute. A family swaps in its own flavour (the Conclave's casters throw
  shock and force; the Root Cult's count). The family record keeps its `kits`.
- **Telegraphed attacks**: an action with `"windUp": "raises its club high"` doesn't land when a monster plays it. The log
  warns ("⚠ The Ogre raises its club high…"), and it lands on the monster's next turn, unless the monster is Dazed or
  knocked Prone in between (broken off), or its target gets out of reach (a melee attack finds nothing). Bosses and elites
  use these for their big hits.
- **Death traits**: a proc with `"on": "death"` fires as the creature falls (spores burst, shrapnel flies). Its effects work
  from the fallen creature; `{ "type": "standUp", "fraction": 0.3 }` gets it back up once, and `{ "type": "rout", "chance":
  0.4 }` makes its side (not bosses) lose their nerve and run.
- **Scaling effects**: a `damage` or `heal` effect can add `"perLevel": 0.4` (× the owner's level), so a monster's area
  attack or heal grows with it. Any effect can take `"chance": 0.5` (rolled for each target of an `"enemies"`/`"allies"`
  effect).
- **Bosses** get a signature action, a telegraphed attack and a second phase (an `hpBelow` proc at half HP).
- **Deck size**: one card of each action, and at most 3 actions for a normal monster, 5 for an elite, 6 for a boss. Every
  card is a special move, so a bigger deck means more special moves a round.
- **Race attributes** (`content/races/`) are the members' base values (20 is average), not +/- modifiers. The
  validator warns about one under 2.
- **Balance, step 1, the curve**: `node scripts/balance-monsters.mjs` checks every monster's HP and basic-attack damage
  against the curve for its level, rank and role.
  - Normal monsters: HP 14 + 2.2 × level, damage 1.3 + 0.7 × level a hit.
  - Rank: elite ×2.6 HP and ×1.4 damage; boss ×9 and ×2.
  - Role: brute ×1.3 HP / ×0.9 damage; tank ×1.5 / ×0.7; skirmisher ×0.9 / ×1.1; assassin ×0.75 / ×1.3;
    archer ×0.8 / ×1.1; caster ×0.7 / ×0.7; healer ×0.8 / ×0.6; support ×1 / ×0.8; swarm ×0.6 / ×0.7.
  - It lists monsters under ×0.5 or over ×2 of their target. `--soft` also lists ±25%, `--summary` gives medians by
    rank and role, and `--fix` pulls the far-off ones (not bosses) to ×0.6 or ×1.6.
- **Balance, step 2, fights**: `node scripts/simulate-fights.mjs [runs] [family…]` runs each family on auto-battle
  against a reference party.
  - The party: level-matched average humans with class levels (warrior, cleric, mage), a plain weapon and armour that
    grow with level. No potions, pets or companions.
  - Fights: solo vs 1 normal (medium), 2 normals or 1 elite (hard); party vs 3 normals (medium), 1 elite + 2 normals
    (hard), and each boss alone.
  - Read the rates side by side: a family far below the rest is too strong. After the monster review, the medians
    match the content before it: solo medium 100%, solo hard ~65%, party medium ~95%, party hard ~25%.
  - Bosses: against this party most win (median ~10%). They're built for a stronger or higher-level party.

## Writing content: places

- **Travel distances** (Explores at the departure point before the party can travel on):
  - **Short, 1–3:** places close together, such as two districts of one city, or a lair just off the road.
  - **Medium, 4–6:** regions of one wild zone.
  - **Long, 7–10:** from one zone to another. A zone-to-zone trip runs through a non-explorable gate that belongs to one
    side; put the long distance on the **road side** only. The gate's own side stays short (leaving a city by its gate is
    quick; arriving down the long road is not).
  - Distances only apply where the party can Explore: a connection *from* a non-explorable place has none (and the
    Travel menu doesn't show one there).
- **Encounter variety:** an explorable area should have at least **15 always-on encounters** (no conditions, can happen
  again and again) so it doesn't go stale, and **30+ in all** once conditional ones are added (zone states, events,
  quests). `npm run validate` notes how many areas fall short; **`node scripts/audit-variety.mjs [--all]`** lists them,
  and `--types` breaks each area's always-on encounters down by kind (challenge, fight, gathering, quick interaction,
  NPC, recruit; a follow-on step isn't counted, only the encounter in the area's table).
- **One path at a time:** rarely, if ever, should one reward open several paths at once (only where the story needs
  it). A map or a reward opens one route, e.g. a `random` effect over the routes not yet found.
- **Story encounters are twice as common:** encounters conditional on quests or story progress (quests, flags, records,
  items, reputation, faction and zone states, pets, followers…) should on average have **about 2× the weight** of the
  area's always-available ones. The validator warns outside 1.5–2.5× (`src/engine/encounterKinds.js`). Left out of the
  rule: encounters that change a zone's state (`setZoneState`) or are marked `"pacing": "immediate"` (a zone-wide
  story beat, e.g. the Elderwild's broken truce), which fire almost as soon as they can; and ones conditional only on
  time, weather, moon, season or day.
- **The mix of encounter types** (by weight, relative to the area's usual row; *common* ≈ that weight, *uncommon* ≈
  0.6×, *rare* ≈ 0.3×):
  - **Monster fights** (on the area's mob tables): common in wild areas, rare in civilized ones (towns, city districts).
    Every fight in an area needs its **own pool of monsters**: two fights that roll on the same mob table(s) are really
    one fight. Give each its own table (split a broad table into themed ones, e.g. `mountain_beasts` →
    `highland_grazers`, `snow_stalkers`, `crag_flyers`, `yeti_kin`, `ice_crawlers`; add monsters to fill a new table's
    level spread). A boss `"first"` also makes a fight distinct. The validator warns about always-on fights in one area
    with the same pool.
  - **Gathering spots:** common.
  - **Story challenges:** uncommon. **Hazards and traps** (a bad crossing, a tripwire, thin ice) are a kind of challenge
    and a good choice for wild areas.
  - **Quick interactions** (a short scene with a choice or two): uncommon; common in civilized areas.
  - **NPC encounters** (a shopkeeper, trainer or quest giver, or a scene with a named NPC via `"npc"`): common on roads
    and in cities, uncommon or rare elsewhere.
  - **Camp spots** (wild areas): uncommon, about one per area. Make camp (**1 TU**, half the cost of resting anywhere,
    with a small chance of a night visitor from the area's fights) or a short rest.
  - **Caches** (wild areas): rare. Something hidden, with a small risk in getting it out.
  - **Lore and landmarks:** rarely on their own; normally wrapped into a story challenge or quick interaction so they
    still *do* something.
  - **Recruits:** never always-on; keep them conditional or one-off.
  - **Discoveries:** the fixed rate below.
  - Every encounter should have an effect (loot, XP, a buff, harm, time, reputation…); a pure flavour scene is a rare
    exception. Every choice has a trade-off (walking away is fine as one).
- **Gathering spots are encounters,** not part of an explorable location: a story encounter with a `"gathering"` point
  (see skills.js) and a "Move on" choice, weighted at about 4% of the area's table. The validator refuses "gathering"
  directly on an explorable location. Non-explorable places (a shrine, a
  boat, a ruin) can still have location gathering points, used whenever the party is there.
- **No repeats in a row:** an Explore never rolls the same encounter the last one did (unless it's the only one that can happen there). The last roll is kept in `state.lastExploreRoll`.
- **Discoveries:** a basic discovery turns up about once every 25 Explores in an area (see *How often discoveries come
  up*).

## Non-combat XP

XP from anything but kills is a multiple of a **baseline**, worked out when it's given:
- **Baseline:** the party's average level (living PCs, at least 1):
  - × 1 for a story challenge, encounter, room object or NPC;
  - × 4 for a quest's rewards (`STORY_XP_BASE` and `QUEST_XP_BASE` in `rules.js`).
- **Effect:** `{ "type": "giveXp", "scale": 1.5 }`, where scale is the difficulty:
  - Story: 0.5 simple, 1 normal, 2–3 very difficult.
  - Quests: 0.5 easy, 1 normal, up to 5 for the hardest.
  - The validator warns outside those ranges.
- **Who gets it:** as before, the party shares it (or the acting character takes it all), and XP bonuses like the Human +5% apply on top.
- **Displays:** a quest card shows what a reward would give the party right now ("+32 XP"). Elsewhere it shows the scale ("XP ×1.5").
- **Old content:** the existing fixed amounts were converted (`xp_scale.cjs`) by dividing each by the baseline at its zone's intended level (Greenwood 2, Isaborne 5, Kedric 6, Saltreach 10, Boar's Teeth 14), rounded to the nearest 0.5 and clamped to the ranges above.
- **Fixed amounts:** `"amount"` still works for admin testing, but content should use `"scale"`.

## Admin mode (in-game editor)

Open **☰ Menu → 🛠 Admin mode**. While it's on:
- **✏️ buttons** appear next to things in the game: the current location and encounter,
  icons in the story, and entries in the Inventory and the Archive.
- **🗂 Content** (in the menu) lists *everything* of every type, discovered or not, with search,
  **+ New**, **✏️ Edit**, plus **Go** (teleport to a location) and **▶ Run** (start an encounter) for testing.
- The editor has a **form view** for common fields and a **JSON view** for the whole entry
  (fields the form doesn't know about are kept and can be edited there).
  **Duplicate** makes a copy with a new ID; **Delete** warns you if other content still uses it.
- Saving checks the entry for problems first (e.g. pointing to an encounter that doesn't exist).
  You can still choose **Save anyway** and fix it later.
- **⚙️ Settings** (in the menu) holds game-wide options, saved in `content/game.json`:
  - **Starting location**: where a new game begins (`"startLocation"`). Games in progress stay where they are. The example starts new characters at the
    **Training Ground** (next to the village, 1 Explore away), where rats make the first fights (race Rat, mob type **Vermin**: rats and small rodents, +25% poison resistance, drops tails and scraps, skinnable).
    Seven kinds, costing more threat the tougher they are (threat = level × rank): Rat and Skittering Rat (1), Giant Rat and
    Plague Rat (2; its bite can give **Rat Fever**, −2 CON / −1 STR per stack for 2 battles), Two-headed Rat (3; bites twice per
    Attack), the rare Swollen Rat (3; never flees, and always drops something it swallowed: the `swallowed_goods` table of
    coins, gems and trinkets) and the rare elite Rat Matriarch (level 2 × elite 2 = 4; plays **Shrill Squeal**). A level-0
    character's threat of 1–5 meets mostly 1–3 plain rats; the harder ones show up as the party levels;
    Home stays the village.
  - **Home (respawn location)**: where the party wakes up after being defeated, or after collapsing outside a battle (`"respawnLocation"`), and where companions can join or leave the party.
    "Same as the starting location" removes the setting.

**Where edits go:** with `npm run dev`, saving writes straight into your `content/` files
(new entries go in a new file or an existing one you pick) and the game reloads.
In a built copy with no dev server (`npm run build`, or the online prototype), edits are kept
in that browser only. Use **Export** in the Content view to copy them into your files.

IDs can't be renamed after creating, because other content refers to them. Use Duplicate, then delete the old one.

Admin mode is open to anyone for now. When there's a login, restrict it in `src/admin/session.js`
(`available`), and swap the save adapter in `src/admin/backend.js` for one that talks to your server.

## Content changes with Claude

The in-game AI generator has been removed: content is written with Claude in chat and pushed to the GitHub repository,
which redeploys the public playtest server. (No API key is needed or used by the game.)

## Public playtest server (Cloudflare)

`server/worker.js` is a Cloudflare Worker that serves the **playtest build** (`dist-playtest`: no admin mode, editor or
API key) to anyone, with **player accounts**. Players log in with an email and password, and their characters are saved
to their account, so they can play from any device.

- **💬 Forum** (Menu → 💬 Forum, for anyone logged in; `src/ui/forum.js`, the `/api/forum` routes, tables in
  `server/migrations/0003_forum.sql`). Categories → topics → replies. Starting categories: **Game Updates** (only admins
  start topics there; everyone can reply), **Bug Reports**, **Feedback**, **Gameplay Tips & Questions**, **Off Topic**.
  Every post shows its author's **highest-level PC** (main character or recruited PC, any save; never NPC companions or
  pets), with their **level** and the **title** their party wears (that PC's save first, else the most recently played
  save; only a title actually earned there, checked with `server/title_ids.json`). These are fixed when the post is
  made; the account's email is never shown. Admin posts carry a 🛡️ Admin badge. **Admins** can add categories (and
  delete one with no topics showing), **close** or reopen a topic (closed: no more replies, except from admins),
  **remove** or restore a topic (hidden from players) and remove or restore a single post (players see "removed by an
  admin" in its place). Limits: titles 120 characters, posts 6,000; one post every 15 seconds and 30 an hour per account.
  **Patch notes:** a **daily summary**. Each day's updates go into that day's release in `server/patch_notes.json`
  (`{ release, date: "2026-12-29", title, body }`, numbered 1, 2, 3…, one per day; a test checks it), filled in as the
  day goes; it posts once the day is over (midnight Central time). Releases 1 and 2 (no date) posted at once. The first forum request after the deploy posts each new release in
  Game Updates as "Release N: title", by the built-in **Claude** account (Developer, 🛡️ Admin; made by migration 0004,
  and it can't log in). `forum_releases` remembers what's posted, so each release posts exactly once. Editing a posted
  release's title or body updates its post (once per Worker instance, after a deploy).
  **No spoilers in patch notes:** for new zones and content, give an overview of the zone or content and a quick summary
  of the new features, not story beats, quest names, places, bosses, choices or how things are unlocked in detail.
  Fixes say what was wrong in general terms, without naming hidden encounters, places or rewards.
  The forum works only on the playtest server (not `npm run dev`). It opens over character creation too, so a new
  account can read it before making a character.
- **Accounts:** register, log in, log out, change password (other devices are logged out). Passwords are stored as
  PBKDF2-SHA256 hashes (100,000 rounds, random salt). Sessions are a random token in an HttpOnly, Secure, SameSite=Lax
  cookie (30 days); only its SHA-256 is stored. Requests from other sites are refused. An email is locked out of
  logging in for 15 minutes after 10 failed tries (a network address after 50).
- **Forgotten passwords:** with email set up (`MAIL_FROM`, `APP_URL` and the secret `RESEND_API_KEY`, through Resend,
  which needs a domain you own), "Forgot your password?" emails a one-hour, one-use reset link. Until then players are
  told to ask the admin: anyone whose email is in `ADMIN_EMAILS` (or `ADMIN_EMAIL_HASHES`, SHA-256 hashes, so a public repository doesn't show addresses) has **🛠️ Reset link for a player** in the game menu.
- **📊 Player statistics** (admins only, in the game menu; `GET /api/admin/stats`, checked as admin on every request, read-only):
  - **Totals:** accounts, characters, new accounts (7 and 30 days), active accounts (played in the last 1, 7 and 30 days), accounts that never played, and the highest and average level.
  - **Per account:** email, joined, number of characters, the highest-level character and when it last played.
  - **Breakdowns:** characters by level, by race and by location (top 25), and every character.
  - **⬇️ CSV downloads** of the accounts and characters lists, for keeping records over time.
  - Computed from the saves with SQL `json_extract`, so it stays one request as players grow.
- **Saves:** the same `/api/saves` API as the dev server (`scripts/save-plugin.js`), one set per account, in D1.
  Online, a changed save is sent 15 seconds after the last change, or straight away when the page is hidden or closed
  (fewer database writes). The first time someone logs in on a browser with characters saved from before, they're
  asked whether to import them (the browser copies stay as a backup).
- **The Auction House:** the same `/api/auction` API as `scripts/auction-plugin.js`, run by one Durable Object
  (`AuctionHouse`) so changes happen one at a time on the server's clock. A character id belongs to the account that
  first used it, so nobody can post, bid or collect mail as someone else's character.
- **Without the server** (`npm run dev`, the published preview, tests) there's no log-in: `src/ui/account.js` finds no
  account server and the game starts as before.

- **Admin mode on the live site:** an admin account (`ADMIN_EMAILS` / `ADMIN_EMAIL_HASHES`) gets **🛠 Admin mode** in
  the menu, with the Content browser, editor and Settings. Saving an edit commits it to the GitHub repository
  (`GITHUB_REPO`, `GITHUB_BRANCH`) through `POST /api/admin/content`, which redeploys the site in about 2 minutes; until
  then the admin's own browser shows the edit from a short-lived local copy. The server checks the admin on every save.
  It needs a Worker secret **`GITHUB_TOKEN`**: a GitHub fine-grained personal access token for just this repository,
  with **Contents: Read and write**. Commits made this way say "Admin edit on the playtest server", without anyone's email.

**Files:** `wrangler.toml` (Worker, assets, D1 database `DB`, Durable Object `AUCTION`, settings), `server/migrations/`
(database tables), `.github/workflows/deploy.yml` (every push to `main` builds the playtest, applies database migrations
and deploys).

**Try it locally:** `npx wrangler d1 migrations apply DB --local`, `npm run build:playtest`, then
`npx wrangler dev --var ADMIN_EMAILS:you@example.com` and open http://localhost:8787.

**Free-plan limits (Cloudflare Workers Free):** 100,000 requests a day; D1: 5 million rows read and 100,000 rows
written a day, 500 MB per database. Static files are free and unlimited. The Workers Paid plan ($5 a month) raises these to
millions of requests.

## Skill trainers

**Training is in person.** A PC (or companion) can only train what the NPC would offer the party right now: the NPC
must be present (their `"conditions"`), not hostile, and have unlocked it (`teachesSkills.conditions`; for classes
`"trainsConditions"` and the class's `"conditions"`). PCs left at Home can't train with the party's trainer.

An NPC with **`"teachesSkills"`** (`src/engine/skillTraining.js`; NPC editor → **Teaches skills**) teaches skills:
```json
"teachesSkills": { "skills": ["skinning", "butchering"], "goldPerLevel": 15 }
```
- Talking to them shows **📚 Learn Skills**: each skill they teach, the next level and its cost, with buttons to put in
  **1 TU**, **5 TU** or **All** the character's TU (never more than the level still needs), and a picker for who trains
  when you have companions.
- **Gold:** `goldPerLevel` × the level being learned (default 15: level 1 = 15, level 3 = 45), paid once when a level is started.
- **TU:** **10 × the level** being learned (level 1 = 10, level 2 = 20, level 5 = 50). A character holds only so much TU,
  so each session puts in as much TU as they have, and higher levels take several visits.
- **Only trained levels count.** The level being learned is the one after the character's *trained* level. Levels from
  classes, gear, party talents and potions are **bonus levels** stacked on top: they don't change what training costs
  (a Warrior with Butchering 1 from Field Dressing still learns trained level 1 for 10 TU).
- **No cap:** skills have no maximum level, and any trainer can teach every level.
- **Progress** is saved per character and skill. Any trainer of that skill can carry it on, and it shows on the
  character's **Skills** tab with a progress bar ("Training level 2: 12/20 TU"), even before level 1.
- **Using a skill:** any level, trained or bonus, lets a character use it. A Fishhook Ring alone (Fishing +1) lets
  someone fish.
- **Broad pieces** that add +1 to a whole type of skill use **`"trainedSkillBonuses"`** instead of `"skillBonuses"`
  (on gear, gear modifiers and party talents): those levels count only for skills the character has **trained** at
  least one level in (class levels don't count as trained). The Prospector's Pebble, "of the Craftsman", Master
  Crafters and Bountiful Harvest work this way.

**Greenwood Village's trainers** each have their own encounter (uncommon, weight 4 each, so one turns up now and then):

| Trainer | Teaches |
|---|---|
| Tobin the Huntsman | Skinning, Butchering |
| Ilse the Clothier | Leatherworking, Tailoring |
| Hedda the Herbwife | Foraging, Herbalism, Alchemy |
| Dagny the Smith | Mining, Blacksmithing, Jewelcrafting |
| Osric the Woodwright | Lumberjacking, Carpentry |
| Bess the Innkeeper | Fishing, Cooking |
| Sergeant Holt | Leadership |

**Trainers in Isaborne** (non-explorable venues):

| Trainer | Where | Teaches |
|---|---|---|
| Magister Selwyn Ash | Magisterium Tower | Scribing |
| Adept Halcyon Marr | Magisterium Tower | Essence Collecting, Ley Draining |
| Ottoline Marsh, Antiquarian | The Auction House (Trade District) | Archaeology |

Ishaq the Glassblower (the Cistern Bazaar, the Saltreach) teaches Glassblowing.

## Utility skills: Lockpicking, First Aid, Tracking, Haggling, Stealth, Diplomacy, Pathfinding, Survival, Animal Handling and the Nemeses

Twenty-one skills that aren't gathering or crafting (`src/engine/partySkills.js` holds every number). Levels come from
trainers, skill potions (+1 for 24 hours, `potion_<skill>`) and skill gear (an uncommon +1 piece sold by the skill's
trainers, a rare +2 piece from locked chests).

**Active** (1 TU each; a character needs **at least one level** to use them: from a trainer, a skill potion or skill gear. A skill marked `"untrained": true` would let anyone try at level 0; none is now):

| Skill | What it does |
|---|---|
| 🔓 Lockpicking | Locked chests in the pack (**Use** one, pick who tries) and locks in encounters (`"gathering": [{ "skill": "lockpicking", "level": 6, "table": "chest_loot_uncommon" }]`, one try). Odds: 70% at the lock's level, +5% per level above (max 95%), −12% per level below (min 3%). |
| 🩹 First Aid | A Linen Bandage on each hurt party member (its 3–5 HP +1 per level) and a 10% + 5%-per-level chance per member to clear one debuff. |
| 🐾 Tracking | Pick a creature from the zone's battle encounters (no bosses); 30% + 5% per level (−15% for an elite, 5–90%). Found, its encounter starts with it leading the fight. |

**Passive:**

| Skill | Effect |
|---|---|
| 🤝 Haggling | Shops sell 1% cheaper and buy 1% dearer per level of the party's best (max 50%). |
| 🥷 Stealth | −1% encounter threat per level, summed across the party (max −75%; "stealth" in the threat breakdown). |
| 🕊️ Diplomacy | +3% to reputation gains per level of the party's best (losses unchanged). |
| 🗺️ Pathfinding | +1% per level (party's best) to the chance an Explore finds a Discovery. |
| 🏕️ Survival | Environmental debuffs (buffs with `"environmental": true`: Parched, Frostbitten, Infernal Heat, Windburned, Ash in the Eyes, Spore-Sick, Rift Chill, Soaked) do 3% less per level to that character, who has +2% per level to shrug one off. The leader's Survival cuts the Underdeep's Dark-band threat by 3% a level. |
| 🐕 Animal Handling | The character's pets: +1 to their three primary attributes and +0.5 to the other five per level. |
| ⚔️ <Type> Nemesis | One per mob type (Beast, Humanoid, Vermin, Plant, Fae, Undead, Construct, Ooze, Insect, Aberration, Fiend, Elemental): +1% damage to that type and 1% less damage from it per level. Combatants carry `mobType` and `nemesis`. |

**Locked chests:** Locked Box (common, lock 1), Locked Strongbox (uncommon, 4), Merchant's Lockbox (rare, 8), Noble's
Coffer (epic, 13), Dragon-Hoard Chest (legendary, 19). They roll `chest_loot_<rarity>` 2–4 times (gold, anything of that
rarity or the one below that already turns up in the world, skill potions and gear). They drop from monsters
(`chest_drops_low/mid/high`, global 1.2% by monster level), humanoids (1.5% extra) and the lock encounters ("Carry it
off" to pick later). A lock that holds stays in the pack to try again.

**Lock encounters:** 17 new ones, one or two per zone (`encounters/skill_utility.json`), and Lockpicking options on eight
old ones (the Shoreline wreck chest, the dungeon chest, two Citadel strongboxes, a Steppe toolbox and three Underdeep
caches). Picking a lock sets a scene mark (`{ "type": "sceneMark", "key": "lockOpened", "not": true }` hides "Break it open").

**Trainers** (each also sells the +1 piece and potion for what they teach):

| Trainer | Where | Teaches |
|---|---|---|
| Fen Quickfingers | Isaborne Slums | Lockpicking, Stealth |
| Madam Orsolya Venn | Trade District | Haggling, Diplomacy |
| Grisby the Ratcatcher | Isaborne Sewers | Vermin, Ooze Nemesis |
| Slimeherd Bix | Endless Dungeon (Warrens) | Ooze, Vermin, Aberration Nemesis |
| Shepherd Tamsin | Kedric King's Road | Animal Handling, Pathfinding |
| Old Qadir the Guide | Sunward Road | Survival, Pathfinding |
| Sandsworn Kaleh | Glass Flats | Elemental, Construct Nemesis |
| Wardeness Ilvane | Twilight Glades | Fae, Plant Nemesis, Stealth |
| Scout Maren | The Deepwood | Tracking, Pathfinding |
| Brother Hallam | The Undercroft | Undead Nemesis, Diplomacy |
| Sister Vael the Exorcist | The Ashfields | Fiend, Undead Nemesis |
| Captain Roske | The Ember Coast | Lockpicking, Haggling, Humanoid Nemesis |
| Ashwarden Corrin | The Basalt Steps | Fiend Nemesis, Survival |
| Horsemaster Batu | The Grass Sea | Animal Handling, Survival, Tracking |
| Locust-Watcher Inna | The Thunder Downs | Insect, Elemental Nemesis |
| Bugwife Nell | Glowcap Wilds | Insect Nemesis, First Aid |
| Tobin, Hedda (Greenwood) · Sergeant Aldric, Old Moss (Kedric) · Huntmaster Sigrun (Boar's Teeth) · Ilka Grey, Stonewright Harl (Underdeep) | — | Tracking, Beast Nemesis · First Aid · Humanoid Nemesis · Plant, Fae Nemesis · Beast Nemesis, Tracking · Aberration Nemesis, Stealth · Construct Nemesis |

**Linen Bandages** can be made with Tailoring (`pattern_linen_bandage`, level 1: three nettle fibres make two), sold by
Mara, Aurelie Vance, Hearthmother Ulla, Silkweaver Mira, the Redmane trader, Fennet and Farouz.

## Character screen: where stats come from

On a character's **Summary**, hover over any attribute, combat stat or the HP/MP bar (or click/tap it) to see every
source adding to it: the base (race, or a pet's creature and level gains), class training points and abilities, race
bonuses, each piece of gear, and each active buff or debuff (with stacks), with the total. Derived stats also show the part
that comes from attributes (e.g. Dodge from AGI). The breakdown comes from `src/engine/statSources.js`, which lists the same
sources the game adds up, so it always matches the numbers shown. A socketed gem gets a line of its own ("Uncut Onyx (in Rusty Sword)": the piece
records its own bonuses and each gem's, `_ownBonuses` / `_gemBonuses`). The **Basic attack** line shows the weapon's damage,
the STR multiplier, any flat damage per hit (gems, gear, buffs) and the range that makes ("2–4 slashing damage, +1 per hit
→ 3–5"), before armour and damage types. The **Damage types** table shows that flat bonus as its own row, **⚔️ Weapon hits**: it isn't
the **All** row, which counts for every typed hit (spells' own damage and poisons too), while the flat bonus only adds to
basic attacks and attack cards.

**Monsters and NPCs** get the same tooltips in their stats popup (click them in the sidebar), from `creatureBreakdown`:
the base attributes (their race's, overridden by their own), level gains (×2 for elites, ×5 for bosses), race bonuses,
their own innate bonuses and damage types, their mob type's damage types, and buffs. Outside battle that's their innate
buffs; in battle it's every active buff, plus their stance and any mount. Elite and boss HP/MP multipliers get their own line.

## Behaviors: the battle AI (and auto-battle)

Every creature picks its actions from a ranked list of **behaviors** (`src/engine/combat/behaviors.js`): monsters and
NPCs (`"behaviors"` in their content, editable in the admin editor), escort allies, and the player's characters and pets
on **▶ Auto-battle**. Each turn the list is read top to bottom; the first behavior that comes up (its `"chance"`, default
100%) and finds something to do picks the action. If none does, the **fallback** runs: advance on a random enemy if not in
melee, then an attack card, then a basic attack. Creatures with no list at all also **flee at 20% HP** first. A creature
whose list has no `fleeBelowHp` **never flees**: if nothing it can do reaches anyone, it waits for an opening instead.

```json
"behaviors": [
  { "type": "healAlly", "hp": 60 },
  { "type": "debuffEnemy", "target": "lowestHp", "chance": 60 },
  { "type": "engage", "target": "lowestHpShare" },
  { "type": "specialAttack" }, { "type": "basicAttack" }
]
```

| Group | Behaviors |
|---|---|
| Self-preservation | `fleeBelowHp` (hp %), `escape` (hp %: at or below it, stops fighting, Withdraws from melee, then Flees; followers use it at 50% unless they have their own), `healSelf` (hp %), `avoidMelee` (never advances; Withdraws from melee once a round if it has ranged attacks; never leaves the battle), `stanceWhenHurt` (hp %, stance), `keepStance` (stance, e.g. flyers back into Flying) |

A creature with nothing in reach (a support caster that won't advance, with no usable card in hand) waits for an
opening; one with `fleeBelowHp` leaves the battle only once it is hurt down to that threshold, never at full health.
Slingers, archers and casters meant to hang back need a `"ranged": true` basic attack.
| Choosing an action | `healAlly` (hp %, target), `buffAllies`, `debuffEnemy` (skip targets that already have it), `buffSelf` (a buff card or item on itself, if the buff isn't up), `useDefense` (a `defense` card, optionally only at or below an HP %), `useUtility` (a `utility` card), `useCard` (`card`: one chosen card, whenever it's in hand), `useTag` (tag, target), `specialAttack`, `basicAttack` |
| Choosing a target | `engage` (target, switch): advance on an enemy, optionally leaving a fight for a better target |
| Auto-battle (PCs/pets) | `stopBelowHp` (hp %), `stopAllyDown`, `stopTough` (elite/boss): hand control back to the player (each once per battle) |

**Target rules:** random, lowestHp, highestHp, lowestHpShare (most hurt), weakest / strongest (by level), myTarget
(current melee target), attackers (whoever is fighting it).

**Card tags** are worked out from a card's effects (`src/engine/combat/actionTags.js`): Attack, Melee, Ranged, Advance,
Heal, Buff, Debuff, Control, Support, Self, Spell. A card can add its own with `"tags"`. They show in card tooltips
and in the editor, and `useTag` / `healAlly` / `buffAllies` / `debuffEnemy` find cards (and, for PCs, usable items) by them.

**Your characters:** each PC and pet has a **🧠 Behaviors** tab. Reorder, change the chance, set each behavior's options,
add or remove, or reset to the defaults:
- stop when hurt (30%);
- stop if an ally falls;
- heal itself at 40%;
- engage, then attack cards, then basic attacks.

Companions fight on their template's `"behaviors"` (without the auto-battle stops), else: heal at 40%, engage, attack
cards, basic attacks. The player can't change them. In a fight, **▶ Auto-battle** (on the turn line)
lets the party's behaviors play out the rest of the battle at once, until it ends or a stop behavior says "⏸ Auto-battle
stopped: you are at 28% HP. Your move."

**Content:** every monster and NPC has a list suited to its role:
- mindless undead, fungi and spirits, bosses and elites never flee (no flee behavior);
- healers heal hurt allies and stay out of melee;
- casters and archers avoid melee and pick off the weakest;
- flyers stay airborne and dive on the weakest;
- wolves gang up on the most hurt;
- rogues go for the lowest HP;
- tanks taunt.

Story NPCs and named quest targets have no flee behavior, so a quest can't be lost to a fleeing target. The old
`"ai": { "fleeBelow": 0.25 }` still works (it becomes `fleeBelowHp` 25), but content now uses behaviors.

## Combat

**Choosing actions.** On a character's turn the actions show as two rows of cards (shaped like trading cards):
the **🃏 Hand** (cards drawn from the deck; ones with nothing in reach show dimmed) and the **⚔️ Actions** that are
always there (Attack, Advance, Withdraw, Flee, Dismount, Shift stance, Use Item). Each card shows its AP cost in the corner.
An action that could go several ways (🎯 2 = two targets) opens a chooser of targets, with each target's HP; with
only one possible target it happens at once. Shift stance and Use Item open their own lists the same way.
A card that hits every enemy (or the whole party, or only its user) is played at once with no chooser, since the
target wouldn't matter: e.g. Volley, Firestorm, or Grave Drain while Dark Attuned (unattuned it drains one target, so it
still asks). `needsTarget(def, actor)` in combat/actions.js decides, following the attunement branch the user would get.
A basic action that can't be used right now (Attack with nothing in reach, Advance or Flee in a stance that holds you in
place, Shift with no other stance known…) moves to the **end** of the row, **greyed out**: hover or tap it to see why, e.g. "Out of
reach: the Dusk Owls are flying. Only ranged attacks reach a flyer, until it dives on you." The reasons come from
`whyUnavailable` in `src/engine/combat/actions.js`.

**Stats.** Every creature (the player, NPCs, monsters) has the same stat block:
level, HP, MP and 8 attributes (Strength, Agility, Dexterity, Constitution, Wisdom,
Intelligence, Charisma, Perception). Attribute scale, in 10-wide bands:

| Value | 0–5 | 6–15 | 16–25 | 26–35 | 36–45 | 46–55 | 56–65 | 66–75 | 76–85 | 86–94 | 95+ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Band | Dismal | Poor | **Average** (human 20) | Good | Great | Superb | Exceptional | Heroic | Legendary | Mythic | God-like |

In content:
```json
"level": 1, "mp": 0,
"attributes": { "agility": 24, "perception": 28, "intelligence": 6 },
"attack": { "name": "Bite", "damage": [1, 2] },
"ai": { "fleeBelow": 0.2 }
```
Missing attributes count as 20. **Max HP = Constitution** and **Max MP = Intelligence** for every creature (plus any Max HP / MP bonuses from classes, gear and
buffs); there are no separate HP/MP fields. The player starts at level 0 with all 20s (so 20 HP and 20 MP) and a 1–3 Punch
(override under `"player"` in `game.json`). **Click your character in the sidebar** to open their page (Summary, Equipment and Deck tabs).

**Monster and NPC levels.** A creature's `"attributes"` are its **level-0 base** values. For every level it gains
**+1 to one of its 3 highest base attributes** (its primaries, picked at random among them) and **+1 to a random attribute**
(any of the 8, so sometimes a primary gets both). Set `"primaryAttributes": ["agility", "perception"]` to choose the
primaries yourself. Each monster in a battle rolls its random gains fresh, so two level-5 wolves can differ a little.
The Bestiary and the editor show a fixed sample roll. In admin mode, the editor's **At this level** box previews the result
as you change the level or attributes. The player doesn't use this rule. Tune the gains in `rules.js`
(`LEVEL_PRIMARY_COUNT`, `LEVEL_PRIMARY_GAIN`, `LEVEL_RANDOM_GAIN`).

**Experience and player levels.** Each creature killed in a battle is worth **1 XP + 1 XP per level**
(a level-3 monster gives 4); a creature that **fled** is worth **half** that. A share is the total divided among party members
who didn't die (fled ones count). Members who **fled** get a **half share**, and the other half of their share goes to the
members who **stayed** (split equally); defeated members get nothing. If **nobody** is still standing (the whole party fled or
fell), the battle wasn't won and **no XP** is gained. A solo player gets everything for a win and nothing after fleeing or losing.
After each battle the log shows an **Experience** summary: the total (kills and fled creatures), then one line per party member
("You: +2 XP", "+1 XP (half share: fled)", or "0 XP (defeated)"), or "No experience: the party didn't win the battle".
Total XP to reach a level: **10, 30, 60, 100, 150…** (10 × triangular numbers). Each level gives a **level point**
for training in a class at a trainer NPC (see Classes). Your character page (click them in the sidebar) shows level,
an XP bar and unspent points. Story rewards can give XP with the effect `{ "type": "giveXp", "amount": 5 }`.
Story XP (encounter choices, quest rewards, a story challenge's outcome) is **shared equally** by the living party: PCs
and their pets, like battle XP ("Experience: 10 XP, shared by 2.", then a line each); the Dead get none. Members who
fell in a battle are settled (Dead, or a companion carried home) before the battle's victory rewards, so the fallen get no
share of an encounter's `onVictory` XP or a monster's reward XP either. When one
character is acting (drinking a potion, using a skill, attempting a challenge step) the XP is theirs alone.
Console tip: `game.giveXp(25)`. Tune it in `rules.js` (`XP_PER_KILL`, `XP_PER_KILL_LEVEL`, `FLED_CREATURE_XP`, `FLED_MEMBER_SHARE`, `XP_LEVEL_STEP`, `LEVEL_POINTS_PER_LEVEL`).

| Attribute value | 10 | 20 | 30 | 50 | 100 |
|---|---|---|---|---|---|
| AP per round (AGI & PER) | 5 | 10 | 15 | 25 | 50 |
| Starting AP range (DEX & PER) | 0–5 | 0–10 | 0–15 | 0–25 | 0–50 |
| Physical action cost (DEX) | 113% | 100% | 90% | 75% | 53% |
| Max HP (CON), Max MP (INT) | 10 | 20 | 30 | 50 | 100 |
| Resist physical / magic debuffs (CON / CHA ÷ 200) | 5% | 10% | 15% | 25% | 50% |
| Damage, recovery (STR, STR / WIS) | ×0.75 | ×1 | ×1.25 | ×1.75 | ×3 |
| Dodge (AGI) | −4% | 0% | 4% | 12% | 32% |

AP is fractional. Base action costs: Attack 10, Advance 5, Withdraw 5, Flee 7. Hit chance is 85% minus the target's dodge.

**Turns (Action Points).** At the start of a battle, each creature gets random AP from 0 to its initiative.
The creature with the most AP acts and pays the action's cost. If anyone ends up below 0 AP, the round ends
and everyone gains their AP-per-round. Monsters act automatically; the game waits on your turns.

**Melee targets.** Each creature has at most **one melee target**.
- **Advance** on an enemy makes it your melee target, replacing any previous one.
- **Closed in on:** a creature with **no** melee target that becomes someone's melee target (Advance, or a card like
  Lunge) takes that someone as its own melee target. One that already has a target keeps it. (A mounted rider
  follows its mount instead.)
- A **melee attack** is allowed only against your own melee target, or a creature whose melee target is you.
  Melee attacks are the Basic Attack unarmed or with a melee weapon, cards with `"target": "engaged"`, and items with `"target": "engaged"`.
  So if two wolves advance on you, you can hit both of them, but not a third wolf that hasn't come for you until you advance on it.
- **Ranged attacks hit anyone:** weapons with `"attack": { …, "ranged": true }`, and cards or items with `"target": "enemy"` (the sample Throwing Knife and Fire Bomb). The Short Bow and Leather Sling are ranged weapons.
- **Withdraw** (5 AP): shown whenever a character has a melee target or is someone's melee target. It always works:
  it clears the character's melee target and everyone else's on them, and they stay in the battle. Allowed in challenge
  matches too.
- **Flee (leave battle, 70%)** (7 AP): only with no melee target of one's own (Withdraw first). A roll to get away: 70%,
  minus 10% for each enemy whose melee target the character is, plus any `"fleeChance"` bonus (the Hare's-Foot Charm adds
  10%). On a failure the AP is spent and the character stays. Never in a challenge match.
- **Delay** (3 AP, always available): the next action that isn't another Delay costs 3 AP less, to a minimum of 0. Delays
  add up (two make the next action 6 AP cheaper) and the saving is used up by that next action, whatever it costs. It
  moves AP from now to later, e.g. to let an ally act first. Cards and items in hand show their reduced cost. Behaviors
  (auto-battle) and monsters never Delay. `ACTION_COSTS.delay` and `DELAY_DISCOUNT` in rules.js.
  - Monsters follow the same rules, so a monster that wants to flee may need a turn or two to get away.
- The sidebar shows `⚔→ Wolf A` (your melee target) and `⚔← Wolf A, Wolf B` (who has you as theirs).
- A defeated creature stops being anyone's target.

**Battles in content:** `{ "type": "battle", "monsters": [{ "id": "wolf", "count": 2 }], "onVictory": [...] }`.
Each defeated monster gives its `"rewards"`. The battle is lost only when every character and pet
the player controls is down; then the whole party (the Dead too) wakes up at Home (`respawnLocation`,
default: the start) with half HP. Out of combat you recover HP (and MP) on every Explore or journey.

**Raising the Dead at a Sanctuary:** at any Sanctuary, while anyone is Dead (a party member, a PC or companion left at
Home, or any pet), a **🕯️ Raise the Dead** button brings them all back at full health, **free**.

**The sidebar** shows HP/MP of everyone in the room: you, the monsters in a fight
(with their AP, melee target ⚔→ and who targets them ⚔←), or the NPC you're talking to.

**Tuning:** every number and formula is in `src/engine/combat/rules.js`, with comments:
the attribute scale, AP per round, action costs and DEX speed-up, hit chance, damage, regeneration, defeat. New actions (spells,
skills) go in `src/engine/combat/actions.js`; monster decision-making is `chooseAction` there.
Admin tip: in the browser console, `game.heal()` restores your HP/MP.

## Damage types

All damage has a **supertype** and a **sub-type** (`src/engine/combat/damageTypes.js`):
- **Physical:** slashing, bludgeoning, piercing, poison.
- **Magical:** fire, frost, shock, wind, earth, light, dark, force.

**Where the type comes from:**
- **Basic attacks:** `"attack": { "name": "Slash", "damage": [2, 4], "damageType": "slashing" }`. Fists and attacks with no type are bludgeoning.
  Add `"hits": 2` for several separate attack rolls per Attack action (the Two-headed Rat); each can hit, miss or crit, and it stops once the target falls.
- **Effects:** `{ "type": "damage", "amount": [2, 3], "damageType": "fire" }` in procs, cards, items and buffs. Default: force.
- **Card strikes:** a weapon strike uses the weapon's type unless the card says otherwise (`{ "type": "strike", "damageType": "slashing" }`).
- The log names the type: "Your slash hits the Grey Wolf for 3 slashing damage."

**Four stats per type** (all 0 by default):
| Stat | Effect | Example |
|---|---|---|
| `bonus` | flat extra damage dealt | `+1` → each slashing hit does 1 more |
| `multiplier` | extra damage dealt | `0.1` → +10% |
| `resistance` | share of damage ignored when hit | `0.25` → −25%; negative = vulnerable; no cap (`1` or more still lets 1 through, `−1.5` = ×2.5) |
| `reduction` | flat damage subtracted from each hit taken | `1` |

`damage = round(((base + bonus) × (1 + multiplier)) × (1 − resistance) − reduction)`, at least 1 on a hit.
Resistance has no cap either way, but a hit that lands always does at least 1 damage (an effect whose own amount is 0
still does 0).

**Attribute scaling:** weapon hits (Basic Attacks and card strikes) are × the STR multiplier, 1 + (STR − 20) ÷ 40.
`damage` effects from cards, items and procs are scaled by their source the same way: **magical types × the INT
multiplier** (1 + (INT − 20) ÷ 40; the character sheet's "Spell power") and physical types × the STR multiplier, before
the damage-type step. Damage an effect does to its own bearer (a poison or Hellfire ticking) has no source and isn't scaled.

Stats are written as `"damageTypes"`. A key can be a sub-type, a supertype (`physical`, `magical`: applies to all its sub-types) or `all`:
```json
"damageTypes": { "fire": { "resistance": 0.5 }, "physical": { "reduction": 1 }, "slashing": { "bonus": 1, "multiplier": 0.1 } }
```
- **Where they can go:**
  - in **bonuses** (gear, buffs, class abilities; they stack like other bonuses);
  - on **monsters** and **NPCs**;
  - on **mob types**, which give inherent stats to all their monsters, added to each monster's own.
- **Character sheets and stat popups** show a **Damage types** table of only the non-zero types, with "Show all damage types" to unfold the full table.
- **Item and buff descriptions** list them ("15% Piercing resistance", "Physical damage taken −1").

Samples:
| Where | What |
|---|---|
| Weapons | Rusty Sword and Ember Blade slash; the Throwing Knife pierces; the Ember Blade's procs and the Fire Bomb do fire; the Wand of Sparks does shock |
| Monsters | Wolves bite (piercing), except **Old Greymaw**'s Crushing Jaws (bludgeoning); Greymaw also has −1 physical damage taken |
| NPCs and cards | Bandit daggers pierce, and Ottilie's basket bludgeons; the Hamstring card slashes |
| Mob type | **Beast**: frost resistance 25%, fire vulnerability 25%; the **Scarfaced Wolf** adds 20% slashing resistance |
| Gear | Wooden Shield −1 physical damage taken; Thornweave Vest 15% piercing resistance; Leather Cap 10% bludgeoning resistance; Copper Ring 5% magical resistance |
| Buffs | **Braced** −1 physical damage taken; **Blessed** 50% dark resistance and +1 light damage |
| Classes | Warrior *Sword Training* (+1 slashing every 3 levels); Scout *Sharpshooter* (+5% piercing every 2 levels) |

The Poisoned buff's venom is **poison** damage.

**Wisdom** gives magical resistance: **+0.1% per point above 20** (−0.1% per point below), on top of any other
magical or per-type resistance. So WIS 30 = 1% and WIS 10 = −1%. It shows in the Magical row of the damage-type table.

## Stances

Stances are content (`content/stances/`, **Content → Stances**; the code is in `src/engine/combat/stances.js`).
- Each creature has **one stance at a time** in battle, shown as a chip in the sidebar and explained in its stats popup.
  Getting a different stance, by choice or not, replaces the old one.
- Stances only exist during battle; every fight starts fresh.

**Starting a battle:**
- Everyone starts **Balanced**, unless something gives them an alternate **starting stance** (`"startingStance"`).
  That can be a monster/NPC (innate), equipped gear, or a class ability. If there are several, one is picked at random.
- Everyone knows the basic stances: **Balanced, Offensive and Defensive**.
  More are learned from gear and class abilities (`"stances": [...]`); monsters and NPCs can know extra ones too.

**Changing stance:**
- **🔀 Shift stance** (5 AP, always available) opens a list of the stances you know.
- Effects can **force** a stance on anyone, known or not: `{ "type": "setStance", "stance": "prone", "target": "other" }`.
  This works in cards, procs and items.

| Stance | Effect |
|---|---|
| ⚖️ **Balanced** | Default, no changes |
| 🗡️ **Offensive** | +10% hit, +5% crit, +15% damage; −10% dodge, +1 damage taken per hit |
| 🛡️ **Defensive** | The opposite: −10% hit, −5% crit, −15% damage; +10% dodge, −1 damage taken |
| 🛌 **Prone** | −10 AGI, −10 PER, but +40% dodge against **ranged** attacks |
| 🤸 **Overextended** | −20% dodge, takes 20% more damage, and **20% of its actions fail** (AP, card or charge still spent) |
| 🧘 **Focused** | +20% hit and +50% damage with **magical** attacks; **can't move** (no Advance/Flee). Some spells need it |
| 🪽 **Flying** | Out of melee with creatures on the ground, except the one it targets itself (it swoops on it). Non-flyers can't Advance on it; ranged attacks still reach it |
| 🗿 **Planted** | −2 damage taken per hit (better than Defensive), +10% crit resist; **can't move** |

**What a stance can have:**
- `bonuses`, like gear (penalties are negative numbers);
- optional `procs`;
- `rules`: `noMove`, `failChance`, `flying`, `rangedDodge` and `magicAccuracy`, plus `bad`, which makes monsters shift out of it.

**Cards** can require a stance: `"requiresStance": ["focused"]`. They can also require gear: `"requiresEquipped": ["shield"]` means the user
needs equipped gear with one of those tags (monsters and NPCs count their own `"tags"`). **Shield Bash** needs a shield
(the Wooden Shield and Wooden Buckler have the **Shield** tag), and its **Dazed** lasts 2 rounds. A card that can't be played
still shows in the hand, dimmed, and its tooltip says what it needs.

**Monster behaviour:**
- Monsters shift back to their usual stance after being knocked into a **bad** one.
- A monster that can't move and can't reach anyone shifts out of a no-move stance.
- A monster that knows Flying takes off to reach a flyer.

**Samples:**
| Where | Stance use |
|---|---|
| Grey Wolf Darter | starts Offensive |
| Scarfaced Wolf | starts Defensive |
| Old Greymaw | starts Offensive and knows Planted |
| Pack Alpha | new **Bowl Over** card: knocks its target Prone |
| **Dusk Owl** (new forest monster) | starts **Flying** and uses **Dive** (swoops on a target); a thrown Throwing Knife reaches it anytime |
| Wooden Shield | teaches **Planted** |
| Wand of Sparks | teaches **Focused** and adds **Arc Bolt** spells, which need it |
| Warrior *Battle Ready* (level 4) | starts battles Offensive |
| Scout *Sidestep* (level 3) | 30% when you dodge: the attacker becomes Overextended |

## Critical hits

Basic Attacks and card strikes can be **critical hits**. Four stats (`BASE_CRIT_*` and `critOdds` in `src/engine/combat/rules.js`):

| Stat | Starts at | Effect |
|---|---|---|
| **Crit chance** (`critChance`) | 5% | chance an attack is a critical hit |
| **Crit damage** (`critDamage`) | 200% | a crit does normal damage × this; `0.25` = 225% |
| **Crit resist** (`critResist`) | 0 | subtracted from the attacker's crit damage: `0.5` turns a 200% crit into 150% |
| **Crit avoidance** (`critAvoidance`) | 0 | subtracted from the attacker's crit chance: `0.03` = −3 points |

- A crit never does less than normal damage, and crit chance never goes below 0.
- The crit multiplies the weapon damage before damage-type bonuses and resistances apply.
- The log shows **"Critical hit! Your slash hits…"** in bold orange.
- A new proc trigger, **`crit`**, fires when landing one.
- Effect damage (procs, bombs, poison) can't crit.

**Where they come from:**
- The four stats can go in any **bonuses** block: gear, buffs and class abilities. Monsters and NPCs now have their own **Combat bonuses**,
  with hit chance, dodge, damage and the crit stats.
- Character sheets show "Critical hits: 10% chance · 225% damage", and "Crit defense" when there is any.

**Samples:**
| Where | Crit stats |
|---|---|
| Rusty Sword | +25% crit damage |
| Leather Cap | +2% crit avoidance |
| Wooden Shield | +25% crit resist |
| Keen Eyes (from the Copper Ring) | +5% crit chance |
| Scout *Sharpshooter* | +2% crit chance per stack |
| Grey Wolf Darter | +5% crit chance |
| Pack Alpha | +10% crit chance; its *Taste of Blood* gives it Blood Frenzy when it crits |
| Old Greymaw | 50% crit resist and 5% crit avoidance |

## Luck

**Luck** is a character's chance of **one extra roll** every time a loot table is rolled (0.1 = 10%).
- **Charisma** gives +0.1% per point above 20, and takes 0.1% away per point below 20.
- **Bonuses** add more: `"luck"` in any bonuses block (gear, buffs, class abilities).
- Luck never goes below 0%. So CHA 30 = 1%, CHA 10 with the Lucky Clover (+10%) = 9%, and CHA 10 alone = 0%.
- **Skill loot** (gathering points, Skinning/Butchering…) uses the Luck of the **character using the skill**.
- **All other loot** (monster drops including type, zone and global tables; `rollLoot` effects in encounters and quests) uses the
  **highest Luck among the party's characters**.
- The extra roll only happens if the table is rolled at all: a call whose `chance` fails doesn't get one.
- The log says "🍀 Luck pays off: an extra roll on the loot!".
- Character sheets show Luck when it isn't 0.
- Samples: the **Lucky Clover** (neck, +10% Luck; Mara sells one) and **Blessed** (+5%).

The code is in `src/engine/luck.js`.

## Monster encounters: threat, families, elites and bosses

A battle encounter with a **`table`** builds its fight from the party's **threat level** when it starts (`src/engine/threat.js`):
1. **Threat** = the total level of everyone in the party (you + escorted NPCs) + a random −3…+5 (+ the encounter's optional
   `threatBonus`) + the party's **gear threat**, at least 1. The log shows it ("Threat level 6 (party level 3).").
   Gear (and buffs) can carry a `"threat"` bonus, a drawback for powerful items: `"bonuses": { "threat": 1 }` adds 1 to
   every fight's threat for each living party member wearing it (negative values make the party stealthier). The Ember Blade
   has +1 Threat. It's shown on the item and, when not 0, as a **Threat** row on the Character screen (with its sources).
2. **The first monster:** roll the table (weighted). A monster **costs** its base level (at least 1). Elites cost ×2 and bosses ×5.
   If it costs more than the threat, discard it and roll again among cheaper monsters, then subtract its cost.
   If nothing is cheap enough, the cheapest one still appears, so a fight always has at least one monster.
3. **While threat is left:**
   - With the extra-monster chance (50%, halved after each extra monster), another monster is rolled the same way.
   - Otherwise, a random monster already in the fight gains **1 level** for 1 threat.
     This also happens when no monster on the table is cheap enough.

```json
{ "id": "forest_wolf", "type": "battle", "text": "A low growl comes from the undergrowth.",
  "table": [{ "id": "wolf_pup", "weight": 4 }, { "id": "wolf", "weight": 6 }, { "id": "grey_wolf_darter", "weight": 3 },
            { "id": "scarfaced_wolf", "weight": 3 }, { "id": "pack_alpha", "weight": 1 }] }
```
- `"first": "old_greymaw"` always starts the fight with that monster (e.g. the boss of a lair); it still uses threat.
- The old fixed `"monsters": [{ "id", "count" }]` still works for scripted fights (no scaling).

The numbers are in `threat.js` (`THREAT_RANDOM`, `EXTRA_MONSTER_CHANCE`). With my test runs:
- At party level 0, fights average 1.4 monsters.
- At level 3, 1.9 monsters with about 1.5 level-ups.
- At level 8, 2.9 monsters with about 4.6 level-ups. The Pack Alpha starts showing up around there.

**Families.** Monsters on one table are variations on a theme that share basic attacks and cards, each with its own twist.
The sample wolf family (`content/monsters/wolves.json`):

| Monster | Level | Twist |
|---|---|---|
| Wolf Pup | 1 | Weak, flees at half HP |
| Grey Wolf | 1 | The standard wolf |
| Grey Wolf Darter | 2 | Fast; **Hamstring** card (slows you) |
| Scarfaced Wolf | 2 | Tough; braces when hit; **Savage Maul** |
| ★ **Pack Alpha** (elite) | 3 | **Rallying Howl**; rages after a kill |
| ☠ **Old Greymaw** (boss) | 2 | Has every wolf card; enrages at half HP |

Old Greymaw lives in **Greymaw's Den**, a forest encounter that opens after Wolf Cull and has a +10 threat bonus.
Wolf Cull now counts any beast ("Defeat wolves").

**Ranks** (`"rank"` on a monster; `MONSTER_RANKS` in `rules.js`):
| | HP, MP, XP, level-up attribute gains | Threat cost | Cards | Other |
|---|---|---|---|---|
| ★ **Elite** | ×2 | 2 × level | +1 starting card | may be named (`"unique": true` = one per fight) |
| ☠ **Boss** | ×5 | 5 × level | +2 starting cards, +1 per round | named, at most one per fight |

Elites and bosses are marked everywhere:
- Their icon has a gold double frame with a ★, or a glowing pink frame with a ☠.
- A badge appears next to their name in the sidebar, Bestiary and stats popup.
- Their sidebar card is highlighted, and the battle intro names them ("☠ Boss Old Greymaw, 2 × Grey Wolf attack!").

Bosses and unique monsters use their name without "the".

**New proc trigger `bloodied`:** fires the first time a creature drops to half HP or less in a fight. It's great for boss
phases, e.g. Greymaw's Fury: `{ "on": "bloodied", "chance": 1, "effects": [{ "type": "addBuff", "buff": "greymaw_fury", "target": "self" }] }`.

## Story Challenges

A **Story Challenge** (encounter type `storyChallenge`, engine in `src/engine/storyChallenge.js`) is a run of steps that
succeeds or fails as a whole. Each step is an **attribute check: 5d20 + the attribute, meeting or beating a target number**.
An average character (attribute 20) rolls about 72.

**Names in the combat log:** named creatures never take "the": party members, pets and companions, NPCs, bosses and
monsters marked `"unique"` or `"properName": true` (the Pit champions, bounty marks and other named elites). A generic boss
can opt out with `"properName": false` (the Goblin Warchief, the Bone Warden). `isNamed` in `combat/battle.js`.

**Easing a challenge (`challengeEase`):** a bonus key (bonuses.js) that lowers that character's own targets by its value: the
**Riddler's Knot** trinket (−5; the Huntsman's Lodge, curious trinkets), the **Lorekeeper's Medallion** (−10 and +1 WIS; rare
treasures), **Clear-Head Tea** (the **Clear Head** buff, −5 for 30 minutes; sold at the Lodge, Stiltwick, the Millwheel Inn
and by Mara) and the Bard's **Lore of the Old Songs** (−2 at Bard levels 2 and 4). The step shows each character's eased
chance, and the log shows the eased target (e.g. `vs 75 (80 − 5)`).

| Target | Difficulty | Named value |
|---|---|---|
| 20–50 | Easy | `"easy"` = 35 |
| 51–70 | Average | `"average"` = 60 |
| 71–90 | Difficult | `"difficult"` = 80 |
| 91–110 | Extremely Difficult | `"extreme"` = 100 |
| 111–130 | Heroically Difficult | `"heroic"` = 120 |
| 131–150 | Insanely Difficult | `"insane"` = 140 |

**Goal** (`"goal"`): usually `"successes"` needed before `"failures"` run out (either can be left out), with optional names for
them (`"successLabel": "Hits"`). For chases and races, a **track**: `{ "name": "Distance", "icon": "🏃", "start": 5,
"success": { "atMost": 0 }, "failure": { "atLeast": 10 } }`, moved by step outcomes with `"track": -1`. If the steps run out
first, the challenge fails when it needed successes (or a track win), and succeeds otherwise; `"whenStepsRunOut"` overrides that.
`"shuffle": true` shuffles the steps and `"draw": 4` uses only that many.

**Steps:** `id`, `name`, `label` (the button), `text`, `attribute`, `difficulty` (a number or a name above), and:
- **Who:** `"who": "leader"` (default: the main character), `"choose"` (the player picks a PC), `"highest"` / `"lowest"`
  (the PC with the highest or lowest attribute). `"different": true` must be a PC who didn't do an earlier step
  (or `["step_id", …]`: not whoever did those). If nobody is left, the step fails automatically
  (two STR steps with `"different": true` need two strong party members to pull a door open).
- `"uncounted": true`: a set-up step whose result isn't a success or failure (it can still change later steps).
- `"conditions"`: the step is skipped unless they pass.

**Step outcomes** (`"onSuccess"` / `"onFailure"`), all optional: `"text"`; `"effects"` (on the PC who rolled: buffs, items,
XP…); `"count": 2` (counts as two successes/failures); `"track": -2`; `"nextDifficulty": -15` (next step only);
`"difficulty": 10` (every later step); `"skip": 1` (skip the next steps); `"skipTo": "step_id"`;
`"end": "success" | "failure"` (decides the challenge now); `"next": "encounter_id"` (ends the challenge without its own
outcome and branches into another encounter).

**Step order and branching:** by default the steps run in list order. Any step can say where to go next with
**`"nextStep"`**, and a step outcome or decision option can override it:
- `"chase"`: that step; `"end"`: no more steps (the goal decides, as when steps run out).
- `["spot_runner", "think_route"]`: one of them at random.
- `[{ "step": "within_reach", "if": [{ "type": "track", "atMost": 2 }] }, { "step": ["a", "b"] }]`: the first row whose
  `"if"` passes. Besides every normal condition, `"if"` can test the challenge itself: `track`, `successes`, `failures` and
  `stepsTaken` (with `"atLeast"` / `"atMost"`), and `{ "type": "stepResult", "step": "id", "success": true }`.

A looping challenge ends as if its steps ran out after `goal.maxSteps` steps (default 60). Branching challenges show "Step 5"
in the tracker instead of "Step 5 of 8".

**Decision steps** (`"type": "decision"`) have no roll: the player picks one of the `"options"`. Each option has a `"label"` (its
button) and any outcome fields (`"text"`, `"effects"`, `"track"`, `"nextStep"`, `"end"`…); `"if"` shows it only when its
conditions pass. The tracker lists decisions with 🔀 and the choice made.

**The challenge's outcome:** `"onSuccess"` / `"onFailure"`: `{ "text", "effects", "next" }`.

While a challenge runs, a tracker replaces the action buttons. It shows the goal, every step so far (who rolled, the total
against the target; hover for the dice; and chips summarising what each step's outcome did: buffs, items, XP, easier or
harder steps, skips) and the current step, with each eligible PC's chance. Exploring, travel and resting
wait until it's over. The log keeps the full rolls.

**Example: Target Practice** (Training Ground): hit 4 straw targets before the sandglass runs out. Seven steps: mostly DEX
throws, a WIS "steady your breathing" step that makes the next throw easier, a "retrieve the knives" AGI step anyone can do
(failing it skips the next throw), and a hard double throw that counts as two hits. Winning gives 2 Throwing Knives, a little XP
and **Steady Aim** (+5% hit chance for 3 battles) for the whole party. A fresh character wins about half the time.

**Obstacle Course** (STR, CON, AGI): finish all eight obstacles before falling 3 times (a failure limit and no success
target, so reaching the end wins). A failed rope climb, or failing to catch your breath, makes every later obstacle harder;
catching it makes the next one easier. Winning gives XP and **Warmed Up** (+2 STR, +2 AGI for 2 battles) for the whole party.

**Catch the Banner-Thief** (CON, PER, INT, CHA, AGI, STR): a branching chase with a **track**. Distance starts at 5; you win
at 0 and the thief escapes at 9. **Run him down** (CON) alternates with a random tactic (`"nextStep"` lists six: spot him,
guess his route, rally the recruits, read his feint, herd him into a corner, vault the fence). Once the distance is 2 or
less, each run is followed by a **decision**: **Tackle him!** (one STR roll that wins or loses the whole chase) or **Keep
running** (a harder close-quarters run; failing it lets him break away by 3). Tackling is quicker and riskier, running is
slower and steadier, and they come out about even. Winning gives XP, village reputation and a Healing Draught.

Win rates for a new level-0 character are 50–70% in all three, and they reward different races: elves and halflings do best
at Target Practice, orcs and dwarves at the Obstacle Course.

## Places to visit: non-explorable locations and resident NPCs

**Connections and discovery:** a connection only shows in the Travel menu (and counts for fast travel) once it's
**open**. Tick **Always available** on a connection (`"alwaysAvailable": true`) for routes the player should know from the start:
the way back to where they came from. By default a **sub-location** (a place that can't be explored, with an always-open way
back to its parent: an inn, a shop, a gate) is *not* always available from its parent: it gets a discovery encounter in the
parent's Explore table. Once the party has been inside a sub-location by any route (in through a city gate from outside, say),
the way to it from the parent stays known. (Greenwood Village and the Training Ground → the Guild Hall stay open on purpose.)
Any other connection opens when the player completes a
**discovery encounter** (type `path`, `"to"` the destination) in the departure location's Explore table. That encounter
appears until it has happened once, even if the destination is already known some other way. The discovery itself always
offers **Travel to …** straight away, however far the destination is; later trips need the usual Explores. The validator warns about a
connection that can never open. **Unlocking works both ways:** once the way from A to B is unlocked (its discovery or an `openPath`), the
way back from B to A opens too, if B has a connection back (finding the Slums from the Trade District also opens the Trade
District from the Slums). Tick **One way** (`"oneWay": true`) on a connection that should only open through its own
discovery. An "Always available" way out doesn't reveal the way in, so a hidden back room with a door out stays hidden. In the examples, the Forest (from the Village) and the Watch Tower (from the Training
Ground) need discovering; every way back, the Village ↔ Training Ground link and the Guild Hall are always available.

**Travel:** the **🧭 Travel** menu is always shown under the action buttons. It lists every open destination from here,
each with its icon and either "✓ Ready" or how many more Explores it needs. Click its header to collapse or expand it (the
browser remembers your choice); a long list scrolls.

**Location event hooks** (`"hooks"` on a location; `src/engine/hooks.js`): things that happen when the party enters or
leaves. Each hook has `"on": "enter" | "leave"` and, optionally:
- `"from"` / `"to"`: only when arriving from / leaving for these locations.
- `"conditions"`: any conditions, including **`visited`** (`{ "type": "visited", "location": "training_ground", "count": 1 }`)
  and **`notVisited`**. Visits are counted on every arrival.
- `"once"`: only the first time.
- `"text"`, `"npc"`: a message, shown with that NPC's icon when `"npc"` is set.
- `"effects"`: any effects.
- `"block"` (leave hooks only): the party stays put.

Leave hooks run for Travel and fast travel, not when the party is carried off (defeat, story effects). The Guild Hall has
two: on the first arrival, *"Guild Captain Garrett waves you over (click "Talk" to talk to him)."*; and heading to
Greenwood Village before visiting the Training Ground, he stops you: *"I wouldn't head out until you've spent some time
training first."*

Not every location is somewhere to Explore. A location with **`"explorable": false`** (admin: tick **Not explorable**) is a
place to visit and leave: there's no Explore button, its encounters never happen, and travel from it is immediate (connection
distances only count Explores, which you can't do there).

Any location can list **`"npcs": ["id", …]`**: NPCs who are always there. They appear in the sidebar with a **💬 Talk**
button (shown as "💬 Talking" while you're with them), which opens a scene with them (their quests, class training and shop) without exploring. An NPC's **`"greeting"`** is shown when you talk
to them; `"greetings": [{ "conditions": [...], "text": "…" }]` gives other greetings for other situations (the first whose conditions pass wins; e.g. Clerk Pemberton says Jacari is in until he leaves for the Verge). A hostile NPC attacks instead. A location can reveal another with `"onEnter": [{ "type": "discover", "kind":
"locations", "id": "…" }]`. Loading a save re-applies these, so older saves find new places too.

**Example: the Guild Hall** (`content/locations/guild_hall.json`). It's next to the Training Ground (both ways, distance 0, so
you can walk over at any time), and **Guild Captain Garrett** is there. He offers **Basic Training**: succeed at **any 4
different** Training Ground exercises (Target Practice, the Obstacle Course, the banner chase, a sparring bout, the
archery contest, the Shield Wall, the Wrestling Ring, the Scarecrow Drill, a mock duel, a riding lesson, Holt's
masterclass, and the spear drills when they're around). The reward is a piece of uncommon gear and a piece of common
gear (`uncommon_gear`, `common_gear`), XP enough to reach level 1 (scale 2.5: 10 XP at level 0–1), and it starts
**Choose a Path**: train in any class (a `classLevel` goal), turned in to **Guild Trainer Brenna** (2 Healing Draughts,
15 gold, a little XP). Saves partway through the old four-exercise version keep the exercises they'd done.

**Quest goal `win`:** `{ "type": "win", "encounter": "obstacle_course", "count": 1 }` counts winning a battle encounter
(challenge battles included) or succeeding at a Story Challenge, after the quest is accepted. With **`"encounters": [...]`**
any of a list counts, and **`"distinct": true`** counts each one only once (`state.quests[id].won` keeps which).

**Quest goal `classLevel`:** `{ "type": "classLevel", "class": "warrior", "count": 2 }`: the main character has that class
(or, without "class", any class) at that level. Worked out from the character, so training done before the quest counts.

**Quest goal `factionStat`:** `{ "type": "factionStat", "faction": "necromancer", "stat": "clues", "count": 16 }`: a faction
stat's current value reaches the count. Read live, so what the party already has counts (Deeper Into the Dark's clues).

**On the screen:** each player character's card in the sidebar shows their TU (⏳ 28/30 TU; hover for when the next
one arrives) outside battles. Character creation has **What the attributes do** (and a hover note on each attribute).

## Greenwood Forest extras

- **The Lost Woodcutter:** Marta (in the forest, then the village) asks for help finding Jory. Help her and you get a tracking Story Challenge
  with a choice: follow the stream or climb the ridge. Success starts the escort quest "Lost in the Greenwood" (`startQuest`); turn it in to
  Marta in the village. Failure brings the wolves. It only appears while the quest is `available`.
- **The Mushroom Ring** (`oncePerDay`): leave 3 herbs, a stew or a gem for a random blessing (rarer gifts give better ones, using `addRandomBuff`
  and `takeItemOfType`), step inside for a WIS check (Favor of the Ring or a Fae curse), or trample it and fight the fungi (the new `plant`
  mob type and `fungus` race, weak to fire).
- **The Thornfang Camp:** if the Thornfang Bandits like you (Friendly), a path encounter invites you to the camp, a non-explorable location where
  Nettle the Fence buys loot at 65% and sells shady goods plus rotating contraband. Otherwise the camp is a once-a-day stealth Story Challenge:
  success loots the stash and costs reputation; failure costs less reputation and sets off an ambush.

## Ezroth's Tower and the Mage class

- Exploring the Greenwood Forest can find the path to **Ezroth's Tower** (non-explorable; travel back is always open), where
  **Ezroth the Wizard** lives. He offers three quests in turn, each needing the one before:
  1. **Herbal Supplies:** 6 herbs and 2 honeycomb (12 gold).
  2. **Beast Reagents:** 2 wolf sinew and 5 bone fragments (20 gold).
  3. **A Rare Ingredient:** a roc egg (from the Roc's Nest) and 3 wolf fangs (30 gold, 2 Healing Draughts).
- After the third, he trains the **Mage** class: his `"trainsConditions"` (the Train button only shows once they pass) and the
  class's own `"conditions"` both need that quest done.
- **Mage** (max level 10; +1 INT and +1 INT/WIS/CHA per level): Spellcraft (Firebolt card and +4 MP), Arcane Study (+1 INT
  every 2 levels), Frost Shard (level 2, again every 4), Mana Well (+3 MP at 3, 6, 9), Arcane Discipline (+1 Arcane Mastery
  at 2, 5, 8), Spell Focus (+5% magical damage at 4 and 8), Firestorm (a second Firebolt at 6). The spells cost MP.

## The Thornfangs

- **Bandits** (`content/monsters/bandit.json`, all in the Thornfang Bandits faction):
  Cutthroat, Lookout, Brute, plus **Archer** (a ranged bow attack: it shoots from the back and never closes in),
  **Rogue** (Backstab: ×2.5 damage against someone fighting two or more melee opponents), **Captain** (Elite; Rallying
  Shout buffs an ally), **Cleric** (MP: Mending Prayer heals the most-hurt ally, Battle Blessing buffs one) and **Mage**
  (MP: Firebolt and Frost Shard at range; back to its staff when the mana runs out). They turn up in the Thornfang
  encounters (the cutthroat ambush, Rook's ambush, the camp ambush) and in Thornfang's Cave.
- **Loot:** every Thornfang has `"extraLoot": [{ "table": "thornfang_loot", "chance": 0.35 }]` (a Thornfang Patch; Captains 60%).
  Captains also have a 30% chance of a **Thornfang Map Fragment**.
- **Thornfang Bounty** (Guild Captain Garrett, weekly): turn in 5 patches for 30 gold, +150 Greenwood Village reputation and a little XP.
- **The map:** a Map Fragment can only be used with four in the bag (`use.conditions`: `hasItem` ×4); it takes all four and
  makes a **Thornfang Map**. Using the map opens the path from the Greenwood Forest to **Thornfang's Cave** (8 Explores
  away) with the `openPath` effect. The cave: bandit patrols, a Captain's chamber, and a once-a-day hoard to rob.
- **Peace at Friendly:** the Thornfang faction has `"peacefulAt": "friendly"`. From Friendly up, battle encounters made only
  of Thornfang monsters don't come up (cave patrols and the Captain's chamber, ambushes); the cave offers a friendly
  welcome at the cookfire instead. Battles marked `"provoked": true` still happen: the camp ambush after a failed raid,
  Rook's ambush, and **getting caught stealing in the cave** (the hoard is now a stealth Story Challenge: unnoticed = loot and
  −200 Thornfang reputation; caught = −300 and the gang attacks, Friendly or not). Stealing always costs Thornfang reputation
  (the camp raid: −400 on success, −200 if caught). Any faction can use `peacefulAt` (editor: Factions → "Won't attack the
  party from"), and any battle `provoked` (editor: "Provoked (fights even friends)").
- **Card features:** `"mp": 5` (spells cost MP too; no MP, no card), `"target": "ally"` (you or anyone on your side;
  effects without their own target land on that ally; the monster AI heals the most-hurt ally and blesses unbuffed ones),
  and on a `strike`, `"flanked": { "multiplier": 2.5, "accuracy": 0.1 }`. Max MP is INT (plus any `"mp"` bonus), the same for monsters as for characters, so a spellcaster just needs decent INT.

## The Roc's Nest and Gorgoroth

- **Roc's Nest** (Greenwood Forest, once a day): a Story Challenge. The player picks who climbs (`"who": "choose"`), and the same
  character does every step (`"who": "same"`): Strength climbs, Agility/Perception to stay quiet, Dexterity for balance.
  A failed climb is a fall (the `hurt` effect: damage that can't go below 1 HP); a failed quiet step is noise. Five successes
  reach the nest and roll `roc_nest_spoils`: Roc Egg (common), Gorgoroth's Egg (rare), Rocking Egg (epic) or something shiny
  from the Uncommon gear / Rare treasures tables. Three failures and the **Rocs** (new race, flying beasts) dive to attack.
- **Roc Egg** → **Recipe: Roc Omelette** (cooking 2, sold by Mara sometimes): one egg + 2 herbs makes two omelettes (food:
  heal and Well Fed).
- **The Old Watchman's Cache** (Watch Tower, `watch_tower_cache`): a starter find for new players. Opening it rolls
  `common_gear` three times and sets the flag `watch_tower_cache_opened`, which hides it for good (once per save).
- **Gorgoroth's Egg** only works at the Watch Tower (`"use": { "conditions": [{ "type": "atLocation", "location": "watch_tower" }],
  "blockedText": "…" }`). Breaking it there starts `watch_tower_gorgoroth` (a `startEncounter` effect), then the boss fight with
  **Gorgoroth the Cloud-Terror** (boss, flying; drops two rolls of Rare treasures and a 25% chance of a Rocking Egg).
- **Rocking Egg** `"ripens": { "days": 7 }`: each copy can be used 7 real days after you got it (the inventory counts down);
  then it hatches a **Roc Chick** pet.
- Reusable pieces: item `"ripens"` (src/engine/ripening.js), item `use.conditions` + `use.blockedText`, effects `hurt` and
  `startEncounter`, condition `atLocation`, and Story Challenge `"who": "same"`.

## The Broken Blade (Icy Backstabber's Dagger)

- **Thornfang Rogues** have a 2% chance to drop a **Broken Icy Dagger** (quest item). Using it starts **The Broken Blade**:
  bring it to **Dagny the Smith** (her `completesQuests`), who forges it whole (a **Mended Icy Dagger**) but can't restore its
  magic.
- Dagny then offers **Frost and Steel**: take the mended dagger to "the crazy wizard in the woods", **Ezroth**. He restores
  the enchantment, warns that it's tainted by the Thornfang, and gives the **Icy Backstabber's Dagger** (rare main-hand,
  2–4 frost "Frozen Stab", +8% crit, +1 DEX, 2 Quick Jab cards). Its proc **Thornfang Taint**: on every kill, +1 reputation
  with the Thornfang.
- New proc effect `{ "type": "reputation", "faction", "amount" }` (only for the party's side). `on: "kill"` procs now
  also fire for kills by spells and other card damage, not just weapon hits.

## City Fountain (Isaborne)

`isaborne_city_fountain`: Palace District (weight 3) and Trade District (weight 1). A **Fishing** spot
(`fountain_fishing`: 1–3 gold coins, Goldfish, or nothing). **Toss a coin for good luck** (costs 1 gold, needs a coin):
20% the coin bounces away (**Unlucky**: −5% luck for 3 battles), 30% plunk, 49% **Lucky** (+5% luck for 3 battles),
1% a golden fish catches it and lands in your arms (**Lucky Fish**, rare crafting ingredient).

New effect `{ "type": "random", "outcomes": [{ "weight", "text", "effects": [...] }] }`: one outcome picked by weight,
its text shown and its effects applied. An outcome with `"conditions"` can only be picked while they pass (the
cartographer's map in Charting the Greenwood picks one path you haven't found yet).

## Rings

| Ring | Rarity | Bonuses | Found in |
|---|---|---|---|
| Iron Band | common | +1 STR, +2 HP | common_gear, supply_crate, swallowed_goods |
| Bone Ring | common | +1 CON, +5% poison resistance | common_gear, swallowed_goods |
| Silver Ring of Focus | uncommon | +2 INT, +4 MP | uncommon_gear (so also Thornfang contraband), Mara's wares |
| Shadowed Signet | uncommon | +1 AGI, +2% dodge, +3% crit | uncommon_gear (so also Thornfang contraband) |
| Ring of Embers | rare | +10% fire damage, +15% fire resistance | rare_treasures (global), Mara's wares (rarely) |

## Weapons (loot)

| Weapon | Rarity | Attack | Extras | Found in |
|---|---|---|---|---|
| Pilgrim's Quarterstaff | common | 2–4 bludgeoning, two-handed | Bowl Over card, +2% dodge | common_gear |
| Fisherman's Gaff | common | 1–4 piercing | Hooked: 12% to Hamstring | common_gear |
| Brigand's Flail | uncommon | 2–6 bludgeoning | Power Strike card, +25% crit damage, +1 STR | uncommon_gear |
| Hunter's Recurve | uncommon | 2–5 piercing, ranged, two-handed | 2× Aimed Shot, +3% hit, +1 PER | uncommon_gear |
| Stormcaller Maul | rare | 2–5 bludgeoning | Thunderclap: 20% for 2–4 shock; Ringing Blow: 10% to Daze; +2 STR | rare_treasures (global) |
| Nightshade Stiletto | rare | 1–4 piercing | 2× Backstab, Nightshade: 30% to Poison, +7% crit, +2 DEX | rare_treasures (global) |
| Dawnbreaker | epic | 4–7 slashing, two-handed | Smite + Power Strike, Radiant Edge: 25% for 3–5 light, +5 HP, +2 STR/WIS, 25% dark resistance | rare_treasures (global, half weight) |
| Wyrmbone Longbow | epic | 3–6 piercing, ranged, two-handed | 2× Aimed Shot, Gale Arrow: 20% for 3–5 wind, +8% crit, +25% crit damage, +2 DEX/PER | rare_treasures (global, half weight) |

## City Park (Isaborne)

`isaborne_city_park`: Palace District (weight 4) and Trade District (weight 2). An **Herbalism** spot (`city_park_herbs`):
mostly **Chamomile** (common, 1–3), some Herbs, rarely **Kingsbloom** (rare).

## Herbalism

A gathering skill (taught by Hedda). The Greenwood's herb patch (`forest_herbs`) is a gathering point (`herb_patch`):
per picking at level 1 about 0.9 Herbs, 0.4 **Silverleaf** (common), 0.13 **Bloodmoss** (uncommon) and 0.05
**Moonpetal** (rare); higher levels roll more. Anyone can still take the free "Gather some" (2 Herbs), which ends the visit,
so pick with Herbalism first.

## The Woodland Cemetery (A Ghastly Surprise)

- **A Ghastly Surprise** (Father Komen, once the party is Friendly with Greenwood Village): find the Woodland Cemetery in the
  Greenwood Forest and investigate. Goal: win any fight in the Cemetery (a `progress` goal that every Cemetery battle's
  `onVictory` advances). Rewards 40 gold, 10 XP, 2 Healing Draughts,
  +250 Greenwood Village.
- While the quest is active (or once it's done) exploring the forest can find `forest_path_woodland_cemetery`, opening a
  route of distance 4. The **Woodland Cemetery** is explorable (see "The Greenwood brought up to the zone guide"); there is
  no arrival fight any more. `cemetery_undead` is still started by ringing the fallen chapel bell.
- **Undead** (new mob type): +50% poison and +25% dark resistance, −50% light and −25% fire. Grave Dust and Bone Fragments
  (60%); Essence collecting gives Grave Dust or a rare Spectral Essence. Races: Skeleton, Risen Corpse, Spirit (spirits also
  drop Ectoplasm).

| Monster | Race | Level | Notes |
|---|---|---|---|
| Rattling Skeleton | Skeleton | 1 | Basic melee |
| Skeleton Archer | Skeleton | 2 | Aimed Shot at any target |
| Shambling Corpse | Risen Corpse | 2 | Tough; Festering Touch (25%: Poisoned) |
| Restless Spirit | Spirit | 2 | Very agile; Mournful Wail (dark damage + Dazed) |
| Grave Wight | Risen Corpse | 3, elite | Grave Touch (dark strike + Chilled), Frost Shard; 35% Rare treasures |

## The Trade District

The middle-class business heart of Isaborne. Three more city factions: **Nestor's Bandits** (the underworld; the
Thornfang pay Nestor tribute; tracks **Suspicion** that you're informing to the Guard: at 100 you're a rat and drop to
Hated), the **Merchant's Guild** (trade, licences; better prices with better standing) and the **City Guard**.

Discoverable, non-explorable places: **Adventurers' Guild Hall** (distance 1; Clerk Tess; next door, always open, the **Sword & Stein** tavern with the
**Guild Register**: sign it to make the tavern your **Home**), **Merchant's Guildhall** (Guildmistress Odile), **City Garrison** (Watch Captain
Brannock) and **Krunk's** (Krunk the goblin mogul; found via his barker, who also hands out a free **Prize Ticket**, a new
currency). **Home** is now per character: the effect `{ "type": "setHome", "location"? }` sets `state.home` (else
game.json's respawn/start location); the condition `{ "type": "atHome" }` tests it.

Street encounters (exploring the Trade District): **Market Day** (haggling challenge: a Saffron, +Guild), **Stop, Thief!**
(chase; hand him to the Guard, take a cut, or hear his pitch about Nestor), **The Protection Racket** (fight two of
Nestor's men, pay them off, or walk past), **Cheap Goods, No Questions** (black-market gear, maybe caught by a Guild
inspector; a closer look reveals Thornfang loot; or report him), **Weighted Scales** (expose a cheat, or take his
bribe), **Runaway Cart** (lift it: gold, +Guild), **The Shell Game** (catch the hustler palming the pea; call him out and
fight his minder, or take hush money) and **The Caravan Comes In** (the Thornfang knew the route; if you know the
Chancellor's secret you can tell the Guild).

Nestor's people (`content/monsters/nestors_bandits.json`): Enforcer, Knife-Artist, Bruiser. Killing them: −100 Nestor,
+40 City Guard.

### Trade District: the guilds and the Garrison

- **Adventurers' Guild Hall** (`trade_adventurers_guild`): Clerk Tess, Guildmaster Halvard and rival captain Sigrun
  Ironpetal. Next door (`trade_sword_and_stein`, always open both ways): the **Sword & Stein** tavern, with Big Mags (food
  and drink), the **Guild Register** (Home) and hireable companions Kestrel (scout) and Brother Anselm (cleric).
  - **Contract Board**: three contracts a day from `contract_*` quests, paid out by Tess (gold, XP, +60 Guild rep,
    +1 **Contracts**, a counter stat on the `adventurers_guild` faction, shown with `"counter": true`). Silver and Gold
    contracts need the `guild_rank_silver` / `guild_rank_gold` flags. Daily boards only pick quests whose conditions pass.
  - **Ranks**: Halvard offers **Silver Rank** at 8 contracts (Silver Guild Badge) and **Gold Rank** at 20 (Gold Guild
    Badge). These quests have no goals: accept and hand in. A quest's `goals` may now be an empty list.
  - **Trophy Wall** (`"trophyWall": true`, trophies.js): 36 trophies, each mounted once with the `mountTrophy` effect (takes
    the item, sets `trophy_<item>`, records a brass plate with the leader's name and title in `state.trophyPlates`).
    Looking at the wall lists the plates, the count and the empty hooks by zone (a trophy item's `trophyZone`).
    - **The four hunting trophies** (Pristine Wolf Pelt, Heartwood Core, Lucky Fish, Greymaw's Fang) as before: +150 Guild, 30 gold.
    - **32 boss trophies** (`items/trophies.json`, item type `trophy`, tradeable): a 1-in-8 drop (`extraLoot` chance 0.125,
      tables `trophy_drop_<item>`) from each zone's great bosses: the Pale Hart, Grumblebark, Grimbark, the Briar Queen,
      the Antlered King and the First Huntsman (The Wild Hunt); Old Snapjaw, the Pale King, Saltbones; the Rat King;
      Bloodmane, Brokkar, Ithnar, Verdigrax Ascendant; the Glass Wyrm, Mother of Storms, the Sphinx, Solithra Ascendant;
      the Grey Stag, Old Gnarl, Ommoroth Unbound; the Glacier Drake, Isskara, the Hollow King; Ssarra, Vharzul, the
      Unbound; the Thunderwing, the Sky Leviathan; the Crystal Wyrm, the Lightless Leviathan, the Worm Below.
    - **Rewards by zone:** Greenwood and Isaborne +150 Guild and 30 gold; the Endless Dungeon, Kedric Valley and the
      Saltreach +250 and 100; the Elderwild and the Boar's Teeth +400 and 250; the Hellscar, the Sundered Steppe and the
      Underdeep +600 and 500.
    - **Milestones** (achievements with titles): Trophy Hunter (the four hunting trophies: Giant Slayers), Big-Game
      Hunter (10: talent Big-Game Hunters, +10% gold from bosses), Monster Hunter (20: Monster Hunters, +5% damage
      against bosses), Master of the Hunt (30: Masters of the Hunt, 10% off at the Adventurers' Guild), Keeper of the
      Wall (all 36: the Guildmaster's Medal, a unique trinket, +1 to every attribute).
- **Merchant's Guild**: Guildmistress Odile sells the **Trading License** (60 gold). **Hannelore the Provisioner** (a
  Trade District stall) uses `priceFactions: ["merchants_guild"]` so Guild reputation lowers her prices, sells better
  stock at Friendly/Honored, and buys at 65% instead of 50% from a party holding the licence (`licensedSellRate`).
  - **Black Market Business** (repeatable): find **Silk** in her back room (a black-market shop behind a laundry, a
    Slums discovery) and talk to her. **Shut her down** (+75 Nestor): she lies low for **60 game days** (her room stands
    empty), then comes back, and Odile offers the quest again. Or **persuade her to buy a licence** (a challenge; one try
    a round: if she refuses, shutting her down is what's left): licensed, she stays in business for good (−75 Nestor) and
    the quest isn't offered again.
  - **Timed flags:** `{ "type": "setFlag", "flag": "silk_lying_low", "days": 60 }` unsets itself after that many game
    days (`state.flagExpiry`; `flag` / `notFlag` conditions see it as unset from then, and commit forgets it).
  - **Stolen Trade Goods**: while it's active, Thornfang have a 50% chance to drop a crate (a loot entry with a quest
    condition). Battle and gathering loot now check entry `conditions` against the party.
- **City Garrison**: the `isaborne` zone has `killReputation`: killing humanoids in the city costs −60 City Guard,
  except Nestor's and Thornfang bandits.
  - **Join the Guard** (Brannock, at Guard Friendly): defeat 2 of Nestor's bandits for the **City Guard Tabard** and the
    `guard_enlisted` flag, which reveals the **Patrol Board** (two daily patrols, +100 Guard, +5 Nestor Suspicion).
  - **Wanted Posters** (City Garrison object): one or two bounties a day (`"dailyQuests": { "count": [1, 2] }`), from
    six, all repeatable daily: Nestor's lieutenants **Scar-Eye Vosk** (Slums), **Mother Gristle** (Docks) and **The
    Weasel** (Trade District), plus **Mirelle the Velvet Forger** (Palace District), **Brakka the Sewer King** (the
    Sewers, with two enforcers) and **The Lamplighter** (an arsonist in the Slums). Each lair encounter only appears
    while its bounty is active; Brannock pays them out. Disliked by the Guard or worse, you'll find your own poster.
- **Nestor's storyline begins**: with `nestor_contact` or Friendly with Nestor, the Sparrow leads you from the Slums to
  **The Rusty Crow**, where the **Dice Man** offers **Collect a Debt** (Penwick the cloth-seller: lean on him, talk him
  round, pay it yourself, or report it to the Guard) and **A Quiet Delivery** (hand the package over at the Docks).
- Kill goals can now name a `faction` ("Defeat any of Nestor's bandits").

### Krunk's: Casino, Arena and the Endless Dungeon

Krunk's lobby (`krunks`) has **Pip's Prize Counter**, a shop whose `currency` is `prize_ticket`. It sells potions, Krunk
Bobbleheads, a pattern, rings, the **Lucky Goblin Coin** (+5% luck) and **Krunk's VIP Card** (100 tickets). Doors lead to:

- **Krunk's Casino** (`krunks_casino`). Room-object choices with `"stay": true` stay open, so you can roll again.
  - **Goblin Dice**: bet 5/25/100 gold (lose 62%, double 31%, ×5 plus a ticket 5%, ×20 plus 5 tickets 0.5%).
  - **Wheel of Krunk**: one free spin a day.
  - **Goblin Poker**: 20 gold buy-in; a story challenge (Intelligence, Perception, Charisma) pays 50 gold and 1 ticket.
  - **Velvet Rope**: a VIP Card gets you into the **High-Roller Room**: **Goblin Roulette** (100/500 gold) and
    **Krunk's Private Table** (once a day, 100 gold buy-in, a hard challenge, pays 300 gold and 10 tickets).
- **Krunk's Battle Arena** (`krunks_arena`). Every bout is a challenge battle, so everyone is restored afterwards.
  - **Arena Ladder**: beat the Goblin Champions, the Three Brothers Grim, Madame Mortis's Menagerie, then the Iron Petals
    (with Sigrun Ironpetal) in order, for tickets and gold. You can also bet 50 gold on yourself (2:1 up to 4:1).
    Beaten rungs can be rematched once a day. Beating the Iron Petals makes you **Arena Champion**: the Champion's Sash
    and a VIP Card.
  - **The Iron Petals' Challenge** (Sigrun Ironpetal): only offered once the party has climbed three rungs of the ladder
    (`arena_rank_3`); finishing it unlocks the Iron Petal class.
  - **Theme nights** (`weekday` condition, one a day): Beast Night (Mon), Bone Night (Wed), Goblin Night (Fri), the
    Grand Melee (Sun).
  - **Betting Window**: one bet a night on the Iron Petals vs the Brothers Grim.
  - **Champions' Board**: a leaderboard of your Arena wins against the regulars.
- **The Dungeon Gate** (`krunks_dungeon_gate`): start an **Endless Dungeon** run (`src/engine/dungeon.js`).
  - Floors are explorable locations with `"dungeon": true` (`content/locations/endless_dungeon.json`): Flooded Sewers,
    Forgotten Crypt, Fungal Grotto, Goblin Warrens, Abandoned Beast Pens, and 12 more (below). Each descent picks a different one at random.
  - Explore to find the stairs (the **Stairs Down** object appears), then descend. Each new floor pays tickets
    (1, +1 per 5 floors). Fights get +1 threat per floor below the first.
  - Every 5th floor a guardian holds the stairs (Rat King, Bone Warden, Mycelium Heart, Goblin Warchief, Krunk's Dire
    Wolf, and on the newer floors the Unread Tome, the Rime Warden, the Foreman Engine, the Cistern Mother, the Furnace
    Matriarch, the Gardener's Folly, the Hive Queen, the Mirror Knight, the Host Who Never Left, the Cellar Boss, the Bound
    Tempest and the Thing in the Pool). Beating it sets a **checkpoint** (later runs can start on the floor below) and
    pays 5 tickets; each guardian has a 5% chance at an epic piece of its own (`ed_epic_<theme>`).
  - **17 floor themes**: the five above plus the Drowned Library, Frozen Vault, Clockwork Workshop, Slime Cisterns,
    Salamander Furnace, Overgrown Conservatory, Buzzing Hive, Hall of Mirrors, Haunted Banquet Hall, Smugglers' Cellar,
    Storm Shrine and Black Water Caverns. Each has at least 14 encounters of its own, which only turn up on that theme:
    9 common (weight 4), 4 uncommon (1) and 1 rare (0.25): fights (uncommon and rare ones bigger, with prizes), finds,
    one-step Story Challenges and gambles. Generated by a content script (`gen/dungeon`); the guardians are fitted to
    the monster curve afterwards (`balance-monsters.mjs --fit monsters/endless_dungeon.json`).
  - **On every floor:** the stairs (weight 12, about 19% of explores, as before), chests, the spring, Old Mother Hubb,
    the dart trap, **12 more traps** (`ed_trap_*`, one-step Story Challenges), **5 boons** (`ed_boon_*`: Krunk's Rest Stop,
    a traveller's shrine, a lucky cat, a goblin stew stall, a hype-goblin) and, about 1% of explores, **the Jackpot Chest**
    (`ed_mega_chest`: 25 tickets, 100 gold, rolls on the rare, epic, gem and Krunk's-gear tables).
  - **Story Challenges get harder with depth:** +1 on every check per floor below the first (`dungeonDifficulty`,
    storyChallenge.js), shown in the challenge's opening line.
  - **Krunk's gear** (`items/endless_dungeon_gear.json`): 100 pieces, all "Krunk's …", uncommon to mythical, found only
    as drops in the dungeon: every kill on a dungeon floor has a 1% chance (`extraLoot` → `krunks_dungeon_gear`), each
    rarity 5 times rarer than the one below (625 : 125 : 25 : 5 : 1), and a piece of gear level L only drops from floor
    (L − 1) × 8 + 1 (level ≤ floor ÷ 8, rounded up). Levels run 1–12 (legendary up to 8, mythical up to 4).
  - **Achievements:** *Every Floor a Stranger* (the way down taken from a floor of every theme: records
    `dungeon_floor_<floor>`, set by `descend`) and *Keeper of Every Stair* (every theme's guardian: `dungeon_boss_<floor>`).
  - **Krunk's Rope** ends the run; so does defeat (you wake at Home) or leaving the dungeon floors any other way.
  - **Deepest Delvers**: a leaderboard of your best floor against rival delvers, who creep deeper each real week.

New engine pieces:
- **Effects:** `if` (conditions, then, else), `markToday`, `record`, `heal` (fraction of max HP/MP), and
  `dungeonStart` / `dungeonStairs` / `dungeonDescend` / `dungeonCheckpoint` / `dungeonLeave`.
- **Conditions:** `doneToday` / `notDoneToday` (key), `record` (min/max), `weekday` (days), `inDungeon`, `dungeonFloor`
  (min, max, every, notEvery) and `dungeonStairs` (found).
- **Objects:** an object `leaderboard` (see `src/engine/records.js`). **On the playtest, boards show every account's
  characters** (one entry per saved character: its main character's name and worn title, marked 👤) alongside the
  townsfolk rivals: `GET /api/leaderboard/:record` reads the record from every save (cached 5 minutes per server
  instance); the game asks for each board's record at start and every 5 minutes (`main.js`). The top 10 show, plus the
  party's own row with its true rank when it's further down; the party's live value replaces its saved one. Offline (or
  `npm run dev`) the boards show the party and the townsfolk only.

### The Slums

Isaborne's poor quarter (`isaborne_slums`). Sub-locations are found by exploring (path encounters); all are in
`content/locations/isaborne_slums.json`, with NPCs in `content/npcs/slums.json` and encounters in
`content/encounters/isaborne_slums.json`.

- **The Rusty Crow**: Nestor's legal front. Tibbs the barkeep sells food and drink. The **Back Room Door** lets you into
  the back room (the Dice Man) only once the party has `nestor_contact` (reputation alone isn't enough); the back room
  isn't in the Travel menu until the door has let them through. Contacts come from the Sparrow (the **Stop, Thief!**
  chase in the Trade District: "Hear him out about Nestor") or the Slums **recruitment pitch**.
- **The Pauper's Gate**: Sergeant Holloway, a "Valley road closed" notice (Kedric Valley, a future zone), and a bench
  to watch the traffic (1 TU: smugglers, refugees, a dropped purse).
- **The Encampment** (explorable): refugees under **Hizard** (lizardfolk, a new non-playable race), and Amira the
  Far-Trader's herbs (better stock with Encampment reputation). Hizard's three tests (a Storied Stone, the Waiting Pot,
  a riddle) build the `hizard_tests` record.
- **Mother Brindle's Soup Kitchen**: a sanctuary (free rest). Help serve soup once a day (Rookery and Encampment
  reputation), and listen to the gossip once a day.
- **The Rookery**: the urchins' home, run by **Magpie**. Its path appears once Rookery reputation reaches 150 (be kind
  to pickpockets, help the poor). Feed the Flock quest; daily tips at 500+.
- **The Pit**: bare-knuckle fights for gold and Nestor reputation, ending with Iron-Jaw Hesk. It's `lawless`: the
  Guard's kill rule doesn't apply there (a location option; the Rusty Crow's back room is lawless too).
- **Gutter Row Pawnshop**: Old Sallow buys at 60% and has rotating stock; her Curiosities Shelf holds a clue.
- **Street encounters**: pickpockets, a body in an alley, an eviction, the rat-catcher, stoop dice, a fever house, the
  bridge toll, a shake-down, Nestor's justice, a Guard patrol (if enlisted), being hidden from the Guard (if Disliked),
  a noble's masked agent, Lady Vessaline's charity bread, a missing palace footman, and a locals-vs-refugees brawl.
- New factions: **The Rookery** (`rookery_urchins`) and **The Encampment** (`encampment`).
- **Sindra's Bakery** (an encounter while exploring the Slums): Sindra offers one bake a day, picked at random from ten
  daily quests (`sindra_*`). Bring the ingredients (honeycomb, trout and herbs, a roc egg, raw meat, chamomile,
  silverleaf, bloodmoss, a moonpetal, goldfish or fae dust) for 3 of that day's treat: food that heals and gives a buff.
  While an order is open, a second bakery encounter makes her easier to find again. NPCs can now have
  `"dailyQuests": { "quests": [...], "count": 1 }`, like room-object boards.

**The Necromancer storyline, Act 1.** The faction **The Necromancer** has `"hideReputation": true` and a **Clues** counter,
so it appears on the Reputation screen (Clues only, no reputation bar) at the first clue. Data: `content/quests/necromancer.json`
(category *The Necromancer*), `content/events/necromancer.json`, Gurrin in `content/npcs/greenwood.json` and
`content/locations/forest_hermit.json`.
- **Clues:** each clue is a one-time flag (`clue_*`) adding 1 Clue. The Clues stat's `onGain` effects start the first quest
  at the first clue and count every clue toward the clue goals (a faction stat's `"onGain"` runs once per point gained).
- **Early signs:** the handless body, black candles (examine them for the clue, or snuff them out for a little XP and no
  clue), risen rats, chalk symbols, the soup-kitchen gossip and the bone-handled knife. Hizard explains the symbols after
  his three tests.
- **3 clues:** the Radiant Order (Inquisitor Calder) and the Azure Conclave (Magister Venn) both want your findings. Pick
  one, or keep them to yourself: the choice warns it's harder alone (no ward or lens, no way to lower Dread, nobody
  beside the party against Morcant) but pays more (+150 gold at the end of Act 1, and +500 gold and two rolls on the Rare
  treasures table the first time Morcant dies). The **corpse cart** can be followed to open the **Plague Pits**.
- **4 clues:** the undead raid on Nestor's warehouse, the cold-skinned agitator and the poisoned Encampment well.
- **The quests** (all from and to **Mother Brindle** at the soup kitchen, unless noted):
  1. **The Hand That Moves the Dead:** 8 clues (starts at the first).
  2. **Deeper Into the Dark:** 16 clues in all (the current Clues count, so clues found before taking it count), and find the **Sealed Door** at the bottom of the Plague Pits (its path only
     turns up once this quest is taken).
  3. **The Door That Will Not Open:** find **Gurrin the Hermit** in the Greenwood Forest (a path from the forest to
     **Gurrin's Hut**); turned in to Gurrin.
  4. **Essence of the Dead** (Gurrin): 3 **Essences of Undead**, an occasional drop from any undead creature while the
     quest is on (`undead_remains`, an entry with a quest condition).
  5. **The Bone Key** (Gurrin gives the pattern; turned in to Brindle): a Scribing level 1 recipe, 4 bone fragments and
     3 ley motes. The key is kept. While it's on, Brindle can say where Scribing is taught (Magister Selwyn Ash in the
     Magisterium Tower, or Ezroth the Wizard).
  6. **Behind the Sealed Door:** open the door with the Bone Key and kill the **Plague Pit Abomination** (the key is used
     up). Turning it in ends Act 1 (`necro_act1_done`) with the ally's +500 reputation (or +150 gold alone).
- **The chosen investigator's preparation** (once the door is found, before it's opened): Calder's **A Ward of Light**
  (3 Blessed Water, 2 silver bars, 2 sunpetals) lays **Divine Ward** on the party when the door is opened; Venn's **The
  Resonance Lens** (2 ley crystals, 2 arcane ink, an uncut sapphire) gives **Arcane Resonance**. Each lasts one battle.
  Not finished when the Abomination dies: the quest fails.
- Killing the Abomination starts **the Rites** (`necro_rites_begun`, Dread 0). After that the door has *Something else
  stirs* once a day: a repeat fight without the story.

### The Docks

The harbour district (`isaborne_docks`). Sub-locations are found by exploring; data in
`content/locations/isaborne_docks.json`, `content/npcs/docks.json`, `content/encounters/isaborne_docks.json`.

- **The Long Pier** (explorable): fishing (`pier_fishing`; `deep_water_fishing` from Fishing level 3; new saltwater
  fish), Barnaby Hook (one daily fish order from his `dailyQuests`, and fishing tonic for sale), a daily fishing
  contest, giant crabs and gulls.
- **The Harbourmaster's Office**: Harbourmaster Quill, Customs Inspector Dunmore, and the **Ships in Port** board.
- **The Bazaar of Far Shores**: each day one foreign ship is in port, chosen with the new `dailyPick` condition
  (`{ "key": "ships", "of": 5, "is": 2 }`, the same all day), and only that ship's trader is here:
  - the Saffron Gull (Qasrimar): spices and a Sun-Silk Scarf;
  - the Jade Lantern (Tsurenai): Jade-Leaf Tea and a Curved Blade;
  - the Ironwake (Skaldhaven): mead, herring and a Fur Cloak;
  - the Coral Maiden (the Pearl Isles): a Pearl Ring;
  - the Black Gannet (Port Vey): a cutlass and stolen goods.
- **The Barnacle**: Peg Saltmarsh, Bosun Tarry for hire, a daily shanty contest (first win: the Tarred Bosun's Coat),
  and arm-wrestling.
- **Warehouse Row** (explorable): loading jobs, a Guild inspector, Black Gannet pirates muscling in on Nestor, and a
  Gilded Chamber ship unloading Tsurenai steel. **Warehouse Nine** (Nestor contact needed; lawless) has Bosun Krake and a
  hatch down to the Sea Caves.
- **The Seamen's Mission**: Sister Morwenna's charity: the Brine Choir's front.
- **The Sea Caves** (explorable): drowned, deepspawn, acolytes, rituals and tide pools. A smugglers' tunnel leads to
  the Rusty Crow's back room (its trapdoor stays bolted without `nestor_contact`), and the **Drowned Grotto** is the cult's finale.
- **Street encounters**: unloading ships, a crane accident, a dockers' strike, a press-gang, sailors' tales, a thieving
  monkey, Krunk's escaped beasts, a Tsurenai envoy, a refugee ship from Hizard's homeland, contraband, customs, Mother
  Gristle's knitting lookouts, and Lady Vessaline buying up grain.
- **Outlaws**: monsters with `"outlaw": true` (smugglers, pirates, press-gangs, cultists) can be killed in the city
  without the Guard minding.

**The Brine Choir** (faction `brine_choir`, reputation hidden) worships Thalgorr, the Drowned Father.
- **Omens:** counted like the Necromancer's Clues, from idols in the nets, the walking drowned, a sailor's tale, the
  midnight singing, a missing dockhand, the many-eyed fish, the Mission hymn, Barnaby's legend and Nestor's crate. A
  chalk-marked drowned body is an Omen and a Necromancer clue.
- **The Tide Rises:** the first omen starts this second stat. It starts at 10 and rises 5 a day in real time, and 1 a day
  faster for each of Barnaby's first three quests finished (`"rise": { …, "plusPerFlag": ["brine_progress_1", …] }`).
- **Pushing it back:** breaking up a ritual on the breakwater or in the caves (once a day each) takes −10.
- **Drowned Night:** at 100, the Docks' `onEnter` starts **Drowned Night** (the Tidecaller Horror and the drowned).
  - **The first** drops the tide to 40 (25 if Dunmore raided the drop point). **The second** is a harder fight (threat
    +4, more drowned) and the tide only falls to 55 (40 with Dunmore). **The third** is the Choir's win: no fight, the
    Tide stops, and the event **The Drowned Docks** floods the Docks until the Choir is beaten in the Grotto.
  - The Guard and Guild pay for a won Drowned Night (Guard +200, Guild +150, 60 gold) only once per cycle.
  - Each Drowned Night leaves **The Flooded Docks** (event): 1 game day after a win, 5 after a loss (a `startEvent`
    effect's `"days"`). Guild −100, Isaborne prices ×1.2, the Barnacle's shanty and arm-wrestling and Warehouse Row's
    jobs shut, and the drowned walk the Docks. The Drowned Docks is the same, worse (Guild −300, Guard −100, prices ×1.35).
- **The quests** (category *The Brine Choir*, all turned in to **Barnaby Hook** on the Long Pier):
  1. **Signs from the Deep:** 12 omens (started and counted by the Omens stat's `onGain`, from the first omen).
  2. **Whispers on the Water:** ask four people around the Docks (a choice on each, while their goal is open):
     Harbourmaster Quill (the tides), Peg Saltmarsh at the Barnacle (the Mission's **cellar door**: it only shows from
     then on), Inspector Dunmore (customs reports), and Sister Morwenna at the Seamen's Mission (so the Mission must
     have been found).
  3. **The Door Below the Mission:** get through the cellar door: *Search the Cellar*, 4 Difficult steps, 3 successes
     before 2 setbacks. Success opens the way from the Mission down to the **Sea Caves**. If Morwenna catches the party,
     the Tide rises 2, the door can't be tried again, and **A Kindness for the Sister** starts (repeatable): take a
     widow's letter from a fishwife on the Docks to Morwenna (turned in to her), and she's too busy to watch the door.
  4. **The Song Beneath the Waves:** stop the waking hymn in the **Drowned Grotto** (Morwenna and the Avatar of the
     Drowned Father). Winning stops the tide for good and gives her hymnal, with a note from the Hollow Crown. Turned in to
     Barnaby or Harbourmaster Quill.
- **The way in:** the Sea Caves can't be reached straight from the Docks: through the Mission cellar, the smugglers'
  hatch in Warehouse Nine, the Rusty Crow's back room, or a long tunnel found by exploring the **Sewers** (6 explores
  each way once found).
- **Repeating it:** the storyline is the event `brine_choir_cycle` (secret, one per party, whatever the city's zone
  state). It ends when the last quest is turned in; 40 game days later the whole chain starts over with a new Sister.
- **The Hollow Crown:** with both the Plague Pits and the Grotto done, an encounter on the Docks connects the two plots.

**Nestor's Big Shipment** (the Dice Man, Friendly with Nestor): take Krake's crate past customs (bribe, sneak, or hand
it to Dunmore), then deliver it to the Mission's buyers, smash the idol inside, or take it back to Krake. Taking it back
turns Nestor against the Choir.

### The Shoreline

A long beach north of the harbour wall (`isaborne_shoreline`, explorable), found by exploring the Docks. Data in
`content/locations/isaborne_shoreline.json` and `content/encounters/isaborne_shoreline.json`; NPCs and quests in the docks
files.

- **Gathering:** surf fishing (`shore_surf_fishing`), rock pools (`shore_rock_pools`, Fishing 2+) and beachcombing
  (`shore_beachcombing`, Foraging): Sea Shells, Sea Glass, rare Cobalt Sea Glass, Spiral Conchs, Driftwood and Razor Clams.
  Two more fishing spots are at the sub-locations below, and a storm-wrack encounter is a one-off foraging spot (once a day).
- **Crafting:** Jewelcrafting patterns from Old Wren: the **Sea Glass Pendant** (level 1) and the **Cobalt Tide Charm** (level 3).
- **Sub-locations** (found by exploring the beach; none can be explored):
  - **Wren's Driftwood Hut:** Old Wren, a beachcomber. She buys finds, sells the patterns, and gives one daily order
    (Sea Shells, Sea Glass or a Spiral Conch).
  - **Gull Point Light:** Keeper Annick Fell and deep-water fishing off the point (`gull_point_fishing`, Fishing 3+).
    Her quest is **False Lights**: catch the wreckers at their false lamp on the Drowned Rocks, then beat their captain,
    **Black Lantern Hesper** (boss). Hesper comes back once a day after that.
  - **Smuggler's Cove:** Salt-Eye Jory, Nestor's man, with a rotating stock of black-market wares (hidden while the party
    is Disliked or worse with Nestor's Bandits). Fishing over the old wrecks (`cove_deep_fishing`, Fishing 4+).
- **Monsters:** Shore Crabs, the Kelp Lurker, gulls, Wreckers (outlaws, so no Guard reputation is lost) and **Old
  Snapjaw**, a giant sea turtle (boss, once a day, drops a shell plate).
- **Storyline encounters:**
  - **The Brine Choir:** a chalked cairn to kick down (an Omen, or the Tide −8 once the Tide is rising). At Tide 40+,
    drowned walk out of the surf behind an acolyte; stopping them is Tide −6.
  - **The Necromancer:** bodies with sewn mouths on the tide line (a clue). The **Drowned Host** Rite: its signs (three
    drowned with green stones in their mouths) and the rite in the shallows, while their quests are on; stopping it
    thwarts that Rite (`rite_drowned_thwarted`).
  - **Nestor and the Guard:** a night landing to help with or report, and a customs cutter asking which way the
    smugglers went.
  - **The court:** a Radiant Order blessing of the waters, an Azure Conclave tidal ley survey (a challenge), and a
    Gilded Chamber picnic where a young lord has lost his signet in the sand (a challenge). Helping one raises a
    rival's Suspicion a little.
  - **The Encampment and the Rookery:** refugees gleaning cockles against a noble house's foreshore toll, and Magpie's
    mudlarks.
  - **Barnaby's Last Big Catch:** while the quest is active, an old net-mender points out where the abyssal angler rises,
    a one-off fishing spot.
## The court of Isaborne (Palace District)

King Aldric is ill and the court is hiding it; the Lord Chancellor rules in his name. Three factions vie for control:
**Gilded Chamber** (noble houses, Lord Chancellor Aurelian Vane; contact Master Orrin Vale at the Palace Gates),
**Azure Conclave** (Magisterium, Archmagister Ysolde Marrow; contact Magister Selwyn Ash at the Magisterium Tower) and
**Radiant Order** (Temple of Ozius, High Hierophant Benedikt Hale; contact Prelate Maudra at the Temple Grounds).

**Faction stats** (`src/engine/factionStats.js`): a faction can track extra values on the party besides reputation, listed
in its `"stats"` and shown under its reputation on the Factions screen. Each court faction has **👁️ Suspicion** (0–100):
helping its rivals raises it, it fades 5 a day, a warning shows at 75, and at 100 you're **exposed**: reputation with that
faction drops to Disliked (−1000) if it was higher, and Suspicion resets to 25. Effect
`{ "type": "factionStat", "faction", "stat", "amount" }` (or `"set"`), condition `{ "type": "factionStat", "faction",
"stat", "min"/"max" }`, and effect `{ "type": "setReputation", "faction", "value", "onlyIfHigher"? }`. A stat can also have
`"onGain": [effects]` (run once per point gained) and a rise that speeds up: `"rise": { …, "plusPerFlag": [flags] }`
(+1 a period for each flag set). A change to a rising stat keeps the part of the current period that has already
passed. A Story Challenge can scale with a stat: `"difficultyByStat": { "faction", "stat", "above", "per", "most",
"text" }` (e.g. −2 on every step per clue above 16).

Locations (found by exploring the Palace District, distance 2, not explorable): **Palace Gates** (closed; Captain Hollis
explains the Writ of Audience on your first visit), **Magisterium Tower**, **Temple Grounds**, and **Lady Vessaline's
Salon** (opened by the steward's invitation or by presenting a Gilded Invitation).

**Inside the palace.** The Palace Gates keep Captain Hollis, Master Orrin Vale and the Courtly Favors board. Vale's quest
**A Writ of Audience** (the item; the party gets one, by one of two routes) opens the **Palace Courtyard**:
- **Lady Vessaline vouches:** finishing The Gilded Invitations starts **A Writ of Audience** (Orrin Vale, the Palace Gates):
  pay the Chancellery's 25-gold fee.
- **Honored with a court faction:** that faction's contact offers a one-time patronage quest (Orrin Vale for the Gilded
  Chamber, Magister Selwyn for the Azure Conclave, Prelate Maudra for the Radiant Order). It gives a **Letter of
  Patronage**; show it to Captain Hollis at the Palace Gates for the writ, with no fee.
- Once the party has a writ (flag `writ_granted`), none of the other writ quests is offered. Friendly is no longer
  enough on its own; Captain Hollis explains both routes.

The Courtyard has four rooms off it:
- **The Chancellery:** Lady Corisande, the Gilded Chamber's Secretary of Audiences (secrets and the throne plans).
- **The Royal Infirmary:** Physician-Royal Morcant (accuse him to his face with his casebook) and the King's Medicine.
- **The Royal Crypt:** the Royal Tombs (finding the King's body).
- **The Throne Room:** the Throne Dais (overthrowing a usurper), King Aldric after a Restoration (his summons), and the
  party's own throne when crowned.
Saves already caught up in the court's affairs are given the writ automatically at the gates.

**Using quest items:** an item may *start* a quest from the inventory, but an item that finishes or advances something at
a particular place is used with a button there: a room object that appears while the party carries it (the Watch Tower
parapet, Ithnar's far wall), an NPC choice (Master Vale takes Lost Noble Signets, Grisk takes Arena Beast Collars,
Rocco lends a quiet corner for the Sealed Letter) or an encounter (presenting the Gilded Invitation). The validator warns
about any item whose `use` is limited to one location. An encounter that hands out a quest item checks `lacksItem`, so
only one is carried at a time.

**Quest deliveries** go to a non-explorable location (a `deliver` goal) or to an encounter at an explorable one: a
`progress` goal, plus an encounter there (conditions: the quest active, that goal not done, the item carried) whose
button takes the item and runs `{ "type": "questProgress", "quest", "goal" }`. A Quiet Delivery, Magpie's whistle stone
on the Docks, and Morwenna's letters on the Long Pier and Warehouse Row work this way. The validator warns about a
`deliver` goal at an explorable location.

**NPC choices:** an NPC can have `"choices"` (the same format as a room object's: label, conditions, text, effects,
next, stay), offered when the party talks to them, alongside their quests, shop and training.

Encounters:
- **Herald's Proclamation** (Palace 4): the King "rests", the Chancellor speaks for him, plus one random **city notice**
  (gate closures, visiting envoys, feast days, lectures, curfews, a tournament). Add notices to its `random` effect.
  "Listen to the crowd" shows all three factions' reactions.
- **A Sermon and a Spectacle** (Palace 3, once): side with the preacher (+150 Order, −100 Conclave, +10 Conclave
  Suspicion), the apprentice (the reverse), calm everyone (Charisma challenge: +75 / −50 to both) or walk away.
- **Rocco** (`slums_meet_rocco`, Slums 3): meeting him puts him in the Slums for good. Then the **Dropped Letter**
  (Palace 3) can turn up: pick it up to start **The Dropped Letter** (show it to Rocco). Rocco lays out four follow-ups and
  you take one: **Return to Sender** (Vale: +300 Chamber), **A Pious Duty** (Maudra: +300 Order, +15 Chamber Suspicion),
  **Knowledge for Sale** (Ash: +300 Conclave, 50 gold, +15 Chamber Suspicion) or **Read Between the Lines** (ask Rocco for a quiet corner
  for a Dexterity/Perception reseal challenge, failing adds +30 Chamber Suspicion, then return it to Vale: +200 Chamber).
  The last three reveal the Chancellor's secret: he pays the Thornfang to rob his rivals.
- **Being Followed** (`followed_<faction>`; Palace 2, other districts 1): when a faction's Suspicion is 40+ or you're
  Disliked or worse with it. Catch them (Perception/Agility chase), then fight them in an alley (Suspicion −15, an agent
  battle), expose them publicly (Suspicion −25, that faction −100, its rivals +50) or let them go. Ignoring them or losing
  the chase raises Suspicion.
- **Salon invitation** (Palace 3, once): Lady Vessaline's steward brings a **Gilded Invitation** once you're Honored with
  any court faction, or after the letter is dealt with (Rocco sets it up). Your first evening at the Salon introduces the
  three leaders; spend it with one (+150, +5 Suspicion with the others) or work the whole room (+75 and +10 Suspicion with
  all three). If you've met Rocco you can first ask how she heard of you (Rocco works for her); the evening then goes
  on (`salon_first_evening_rest`) and the party still picks how to spend it.
- **The Gilded Invitation** (Rocco, the Rusty Crow): once the party has exposed a court secret (printed a proof at the
  Criers' Press or handed one to a rival faction: flag `court_secret_exposed`), Rocco offers a Gilded Invitation ("A certain
  lady likes to meet people who make the court sweat"). Present it at the Salon doors in the Palace District to open the
  Salon. Not offered once the steward's invitation has come or the party has been to the Salon.
- **Lady Vessaline's Soirée** (room object in the Salon, after the first evening; `content/objects/salon.json`,
  `content/encounters/salon.json`): once a game week she throws a themed party (2 TU), the theme picked by the week
  (`weeklyPick` condition, key `salon_soiree`, 12 themes), once per week (`weeklyCount`):
  - **Featured court faction** (3): the Gilded Masque (Chamber), an Evening of Wonders (Conclave), a Vespers Supper
    (Order). Sit with the host (+150, Suspicion with the others), mingle, or court a rival (+100 rival, +10 Suspicion
    with the host).
  - **A guest of honor from another zone** (6), introducing its lore and discovering its factions: Fennick Larkspur (Kedric
    Valley), Consul Farah al-Nadir (the Saltreach), Hakon the Guide (the Boar's Teeth), Foreman Bram Hollis (the
    Elderwild), Harbourmistress Dela Crane (the Hellscar), Master Odalric Venn (the Sundered Steppe). Listening gives
    Traveller's Tales; a party that has been there can tell the court about it (Toast of the Salon).
  - **A game** (3): the Masquerade of Roses, a Night of Wagers (cards 10 gold, dice 5 gold), a Contest of Verses.
  - **The flags change the options:** a salon friend (`vessaline_salon_friend`) can slip away with Lady Vessaline
    (Vessaline's Confidant, 8 hours); a party that knows Rocco is hers (`rocco_works_for_vessaline`) finds him in the
    kitchens (gold); a party that leaked the guest list (`salon_list_leaked`) can trade gossip on faction nights and the
    masquerade (rep up, Suspicion up); one that finished the Invitations without leaking can keep a confidence instead.
  - New buffs (`content/buffs/salon.json`): Toast of the Salon, A Courtier's Ear, Behind the Mask, Fortune's Favor, Silver
    Tongue, Traveller's Tales, Vessaline's Confidant.
- **The Grain Question** (Watch Captain Brannock, once the party has heard about her grain buying at the Docks):
  ask about Lady Vessaline everywhere: Orrin Vale, Magister Selwyn, Prelate Maudra, the Dice Man, Mother Brindle, Rocco
  and Brother Anselm (dialogue choices on each). Nobody has any dirt. Report to Brannock: "She's sincere: she serves the
  King and the city" (flag `vessaline_cleared`) or "Nothing yet, keep an eye on her" (`vessaline_watched`). 40 gold,
  2 XP scale, City Guard +150. Clearing her lets her thank the party at the Salon (50 gold, and she makes them a salon
  friend).
- **Courtly Favors** (room object, Palace District): two of six daily favors (two per faction), turned in to that
  faction's contact: 15 gold, 4 XP, +120 with that faction and +5 Suspicion with the other two.

## The Hellscar (Lv 14–22)

The lizardfolk marshes and the moon elves' silver forest across the sea, and between them the Hellscar, an ancient
barrier against the infernal realms, torn open. Plan: the "Hellscar buildout plan" doc. Content: `*/hellscar.json`
(`encounters/hellscar_sea.json` for the voyage), the `hs_` prefix.

**Getting there (the Southern Crossing).** Hizard (Encampment) offers a five-quest chain once the party is Friendly
with the Encampment and level 12+: *Smoke on the Water* (meet the burned ship at the Long Pier), *Hizard's Heavy
Stone* (carry his clan-stone to Elder Sesh at Hollowcliff: he was exiled for stealing the clan's Speaking Stone to buy
his sister's eggs out of a debt), *Charts and Charms* (opens the **South Quay** off the Long Pier; sign on with one of
three ships), *Fitting Out* (Ma Pitch's counter: 250 gold, a Merchants' Guild favour at Honored, or a STR/DEX/PER
challenge for 3 TU) and *The Southern Crossing* (escort Hizard to Saltfang Landing; it sets `hs_rift_open`, which
starts Infernal Pressure rising).
- **The voyage** is an explorable "At Sea" location per ship (`hs_sea_venn` / `hs_sea_halric` / `hs_sea_reed`), entered
  from the South Quay's berths (or Saltfang's Ships North) by a `travel` effect. Saltfang and the Quay are 2 / 3 / 4
  Explores away. Each has 15+ voyage encounters (sea beasts, corsairs, a Covenant fire-ship, a fire-storm, the
  Burning Reef, becalmed, wrecks, whales, castaways, a 25%-chance recruit) plus two of its captain's own.
- **The captains:** Orla Venn (Gull's Wager: fast; takes a cut at sea, Nestor's rep up, City Guard down), Brother
  Halric (Dawnlight: free, Radiant crew and dawn blessings; sails only on Soldays and Moondays), Skipper Tessk
  (Patient Reed: slow, 20 gold; clan songs raise Clan Council standing). Changing ship later costs 50 gold.

**Saltfang Landing** (hub, non-explorable): Harbourmistress Dela Crane (quests), Mags Varro (general store, Cooling
Salve, Fire-Ward Scrolls), Ombra Vell (alchemist), the Ships North, the Harbour Board. Hizard turns in the Crossing here.

**The Ember Coast** (explorable, Lv 13–17): black sand, tidepools, wrecks. Fights on four tables (`hs_coast_imps`,
`hs_coast_shore`, `hs_wreckers`, `hs_hound_packs`), tidepool fishing, wreck archaeology, obsidian and brimstone mining,
three challenges (Steam Field, Sinking Wreck, Ashfall on the Cliffs), an imp's bargain, clan and elf scouts (each
raises the other people's Grudge a little), castaways, a camp and a wrecker's cache. Conditional: the marsh dead wash
ashore (early states), legion raids (the Coast Burns). Discoveries: the **Wreckers' Cove** and the **Lighthouse of Ash**.
- *The False Lights* (Dela, weekly): beat **Captain Brann Ashmaw** (boss, Lv 15; once a game day) in his hulk at the
  Wreckers' Cove; he drops his Spyglass or Hook.
- *The Lighthouse of Ash* (Dela): put out the demon fire in the lamp; then *The True Flame* (Friendly with the Silver
  Court): bring a Moonwell Ember from the elves and light it.

**The two peoples** (stage 3). Explorable: **the Reedmire** (lizardfolk marsh; Reedwalker Nesthold *sanctuary*, the
Egg Pools, the Speaking Stones), **the Blackwater Fens** (the marsh dead; Sunken Eye Lodge, the Drowned Shrine, the
Bone Islands), **the Basalt Steps** (Ironjaw; Ironjaw Warcamp, the Proving Pit, the Obsidian Quarry), **Moonshadow
Wood** (moon elves; the Moonwell *sanctuary*, the Thornward Watch, the Glade of Pale Moths) and **Lunareth** (the elf
city, civilized; Hall of the Silver Moon, Starwright Academy, Night Market, Tomb of the First Binding). The Ember Coast
links to the Reedmire (5) and Moonshadow Wood (8). Each area has 15+ always-on encounters on its own mob tables;
favouring one people in an encounter often nudges the other's Grudge up, helping both nudges Accord.
- **Act 1:** *Ashes on the Tide* (Dela: defend Saltfang from a three-wave raid, from the Harbour Board), *Two Doors*
  (Hizard: deliver his greeting-stone to the Nesthold and Dela's letter to the Hall; whoever is visited first, the
  other's Grudge +5), *The Wound in the World* (meet a clan and an elf scout on the Basalt Steps; count the legion
  together for Accord +5, or side with one). Ends in the **Old Grudges** state.
- **Act 2, six proofs** (each needs its own people's Grudge under 60): *The Speaking Stones* (Hessra: an oath at the
  Stones), *Ironjaw's Due* (Thask: 10 demons, 2 Fiend Horns, the war drums), *What the Dead Remember* (Ossk: 8 undead,
  then the Egg-Keeper's rite), *Moonlit Vigil* (Ithiel: a three-wave night at the Moonwell, at dusk or night),
  *The Starwright's Ledger* (Imrael: 4 Ash Acolytes, then the orrery), *Ashes of Thornward* (Aelith: search the ruins).
  Each ends with a choice: its own people's way (+200 rep, the other people's Grudge +8) or a joint way (+100 rep, own
  Grudge +3, **Accord +5**). Then *The Blood Debt*: lay the Thornward Ledger, the Egg-Keeper's Testimony and the
  Covenant Ash-Mark at the Tomb (Accord +20, both Grudges −20): the Covenant burned Thornward.
- **Grudge amends:** at the Speaking Stones (clans) or the Moonwell (elves), at Grudge 30+: 100 gold and 2 TU, −30.
- **Side lines:** *Hizard's Homecoming* (speak for him before the Council; *The Stolen Stone*: take the Reedwalker
  Speaking-Stone from Brann's hulk and set it on its plinth; *Brother and Sister*: defend the Egg Pools with his sister
  **Ysska**, who joins as a companion), *Too Warm* (Egg-Warden Tsa: 4 Sulphur Spawn and 3 Cooling Salves; a young
  lizardfolk recruit), *What Rises in the Fens* (Ossk: 12 undead, the rite at the Drowned Altar, then **the Fen-King
  Below**, boss Lv 16, once a game day at the King's Pool, weekly quest), *The Reed and the Moon* (keep watch at the
  Glade for Sserin and Lirael; keep their secret or expose them to either people; then *Before Both Courts* at Accord
  25+, Accord +10 and +16 from the hearings), *The Starwright's Lost Chart* (take it back from the Covenant in
  Moonshadow Wood; sets `hs_chart_bonus` for the siege), *The Ironjaw Trials* (three challenge bouts in the Proving
  Pit, then **Grask the Jaw**, boss; +1 clan war band; Armsmaster Grul sells the Ironjaw Maul), *Prisoners of the Feud*
  (Naeryn, Accord 5+: guard the exchange at Thornward from renegades and zealots; Accord +8, +1 war band each), *The
  Moonwell Ember* (for Dela's True Flame). Daily: *Supply Run* (Hessra → the Thornward Watch, Accord +1) and *Ember
  Hunt* (Naeryn: 6 demons).
- **Classes:** **Fenwarden** (Seer Ossk; Friendly with the Clan Council and *What the Dead Remember*) and **Moonblade**
  (Prince Aelith; Friendly with the Silver Court and *Moonlit Vigil*), 5 levels each.
- **Pets:** Silver Moonmoth (the Glade), Ember Salamander Hatchling (the Obsidian Quarry); Fen Frogling comes later.
  **Recruits:** a castaway at sea, a young egg-warden (*Too Warm*), an exiled moon elf on Lunareth's steps.
- **Shops:** Smith Kesh and Armsmaster Grul (clan gear), Quartermaster Ulla, Bonecarver Vess, Wellkeeper Ithiel, and in
  the Night Market Jeweller Selenne, Bowyer Thalor and Silkweaver Mira (Silver Court gear). Consumables: Cooling Salve,
  Moonwell Water, Clan War-Paint, Moonsilk Bandage, Fire-Ward Scroll.
- **The Coast Burns:** entering any Hellscar area with Infernal Pressure at 100 sets the zone to the Coast Burns
  (fires, legion raids, prices ×1.4); once it is pushed under 60, the zone returns to the state its story has reached.

**The Accord** (stage 4). **The Ashfields** (explorable, Lv 16–18): the old battlefield, linked to the Reedmire (5),
Moonshadow Wood (5) and the Basalt Steps (2). Legion columns, hound packs, tempters and brimstone; battlefield salvage,
ashfield blooms, an ash storm, the Ash Pit, rift tremors, deserters, an old standard, a scavenger. Sub-locations: **the
Broken Stone** (the parley stone), **the Field of Old Bones** (lay clan and elf dead to rest together: Accord +3) and,
once the alliance is sworn, **the Allied Camp** (*sanctuary*: Marshals Ssetha and Vaelis, Quartermaster Odd, the
Muster Ground, shared camp fires that give *Under Both Banners*).
- **Act 3:** *Neutral Ground* (8 demons, cleanse the Broken Stone), *The Moot* (needs **Accord 50**; a six-step talking
  challenge, then the Covenant attacks the Moot in three waves), *Unmask the Ash-Tongue* (three clues, then name the
  Ash-Tongue at the Broken Stone; a wrong name costs Accord −15 and 300 standing with the accused's people), *The
  Alliance Sworn* (choose the war leader: Thask, +2 clan war bands and elf Grudge +10; Aelith, +2 elf war bands and clan
  Grudge +10; or both, Accord +10). The zone moves to **the Uneasy Alliance**, and mixed patrols appear in five areas.
- **The Ash-Tongue** is picked once per player when *The Moot* is taken: **Shaman Vreka** (Ossk's deputy at the
  Sunken Eye Lodge), **Counsellor Ithrandel** (the Hall of the Silver Moon) or **Purser Holm** (Saltfang). The clues'
  text (the harbour ledgers on Dela's desk, a Covenant robe and a dying acolyte in the Ashfields) points to the real
  one. The unmasked one leaves for good; the boss **The Ash-Tongue** (Lv 17) drops the Ash-Tongue's Brand.
- **Side and daily:** *The Brimstone Trade* (Dela: take a smugglers' cart on the Ashfields), *Rift Patrol* (Ssetha,
  daily: close 2 small rifts, Pressure −10 or so), *Mixed Watch* (Vaelis, daily: 5 demons; Accord +1, up to 4 a week).
- **Pets:** Reformed Imp (spare a snared imp on the Ashfields), Fen Frogling (the Reedmire).

**The Assault and the Depths** (stages 5–6, Lv 18–22). **The Hellscar** itself (explorable, 18 encounters), with **the
Siege Lines** (War-Surgeon Mael, the trench line), **the Rift Gate** (the assault, the forward camp) and **the Chained
Spire**. Below the Gate: **the Brimstone Galleries** and **the Sea of Cinders** (explorable, 15+ always-on each, Infernal
Heat while there unless wearing fire-proofed gear), with **the Forge of Torments**, **the Isle of Sorrows** and **the
Unbound Throne**.
- *Raise the Host* (Ssetha: buy war bands at the Muster Ground, 150 gold each), *Break the Lines*, then *The Gate*:
  choose how to assault. **Allied** (Accord 70, both Grudges under 90) brings both peoples' war bands as allies;
  **one people** or **alone** (after the first sealing) add waves (alone: five) and pay more. Holding the Gate moves the
  zone to **the Descent** and opens the way down (Pressure −20).
- **The anchors** (*The Anchor of Chains / Flame / Hunger*, any order): find each by exploring the Depths, then either
  **destroy** it (boss: the Chain-Mother, Pyrrhax the Kindling, the Unending Mouth; Pressure −20, boss trophy) or
  **unmake** it (three waves plus a five-step rite; Pressure −40, Accord +5, no trophy).
- *The Second Binding* (Hessra or Seravael): carry two binding-halves to the Throne. Each people that fought with the
  party gives its half (Reedwalker Egg-Stone, Silver Moonstone); a missing half is forged from 5 rift shards at the
  Forge of Torments. The **Unbound** fight grows by mode (allied: one wave; one people: two; alone: three). Then
  choose who speaks the last words: a clan elder, an elf, **both together** (Accord 90: Alliance Helm and +400 with
  each), or the party. The zone goes to **the Sealing** (Pressure 0, `sealings` +1).
- **The cycle:** 60 game days later the zone moves to **the Scar Reopens**: every `hs_c_` quest and flag resets,
  Pressure goes to 30, the rift is open again, and Ssetha offers *The Scar Reopens* (break the lines again).
  Grudge and Accord carry over, so each cycle's mode depends on how they were kept.
- **Gear:** Alliance Plate (Smith Kesh, after the Gate, 3000 standing with both peoples), Heat-Proof Wraps, the Unbound Remnants
  (Crown, Mantle, Grips), the three anchor trophies, rift iron and Hellforged gear from the Siege.
- **Conditional encounters:** every Hellscar area has 30+ encounters in all: extra ones by time of day, weather, the
  moon (full and new), the zone state (the Coast Burns, the alliance, the Sealing, the Scar Reopens), high Pressure, and
  high or low Accord.
- **Keepsakes are crafting materials:** 30 Hellscar monsters drop a part of their own (20% for normals, 50% for elites),
  each naming in its description what it makes. 17 Hellscar patterns (levels 5–7) use them, mostly as optional extras
  that add a gear modifier, bonuses or a charge; the rarest are required parts of a signature piece. Patterns are
  sold in the Hellscar shops (Smith Kesh, Armsmaster Grul, Quartermaster Odd, Bonecarver Vess, Silkweaver Mira,
  Jeweller Selenne, Bowyer Thalor, Ombra Vell, Mags Varro) and drop from the world pattern tables:
  | Pattern (skill, level) | Required keepsake | Optional keepsakes |
  | --- | --- | --- |
  | Rift-Iron Blade (blacksmithing 6) | | Hellblade Shard ×2 (Flaming), Covenant Kris (of Draining), Captain's Rift-Medal (Captain's) |
  | Legion-Breaker Mail (blacksmithing 7) | Colossus Core | Barbed Chain-Link ×3 (Spiked) |
  | Hookchain Flail (blacksmithing 6) | Barbed Chain-Link ×2 | Keeper's Key-Ring (of Draining) |
  | Troll-Knuckle Maul (blacksmithing 6) | Basalt Troll Knuckle ×2 | Bonecaller's Rattle (Brutal) |
  | Steamback Jerkin (leatherworking 6) | Steamback Hide ×2 | Snapjaw Scute ×2 (Reinforced), Brinefire Claw ×2 |
  | Shadowstalker Cloak (leatherworking 7) | Shadow Panther Pelt ×2 | Owlbear Night-Feather (of the Owl) |
  | Serpentskin Boots (leatherworking 6) | Brine Serpent Skin ×2 | Geyser Newt Tail ×2 (of Swiftness) |
  | Ash-Warded Robe (tailoring 6) | | Cinderpriest's Censer (of the Phoenix), Book of Grey Sermons |
  | Silverhorn Mantle (tailoring 7) | Silverhorn Tine | Hexer's Moon-Charm ×2 (of Warding) |
  | Temptress's Choker (jewelcrafting 7) | Temptress's Locket | Gilded Half-Mask (of the Magi) |
  | Moonsilver Band (jewelcrafting 6) | | Drowned Egg-Keeper's Torque (of Fortune), Cooled Magma Pearl ×2 |
  | Wight-Lantern Focus (enchanting 7) | Wight-Lantern | Bonecaller's Rattle |
  | Leviathan-Bone Bow (carpentry 7) | Leviathan Baleen | Brand-Iron Arrowhead ×3 (Keen) |
  | Drakefire Lens (glassblowing 6) | Ember Drake Scale ×2 | Cooled Magma Pearl (Lucent) |
  | Hydra Draught (alchemy 6) | Hydra Fang | Wight-Lantern (+1 charge) |
  | Brimstone Bomb (alchemy 5) | | Covenant Kris (+1 charge) |
  | Scroll of Salt Warding (scribing 6) | Salt-Witch's Fetish | Corsair Mate's Logbook (+1 charge), Sorrowmark's Ledger (+2) |
- **The Ash-Tongue's Shadow** (Marshal Vaelis, after *Unmask the Ash-Tongue* once the Depths are open): break three
  Covenant cells (the Hellscar, the Galleries, the Sea of Cinders) for their cipher pages; then *The Second Tongue*:
  find **Deacon Sorrowmark** (elite, Lv 19) in the Galleries. Fight him, or hear him out and hand him to the clans
  (clan rep +300, elf Grudge +8), the Court (the reverse) or both at a joint court (Accord 60: Accord +8); taken alive,
  he gives up **Sorrowmark's Ledger**. Reward: the Second Tongue's Signet.
- **Achievements:** Across the Southern Sea, Neutral Ground, The Scar Sealed, Two Voices, One People's War, Alone at
  the Gate, Unmaker (3 anchors unmade), Keeper of the Cycle (3 sealings), The Last Page. Records: `hs_sealed_allied`,
  `hs_sealed_one`, `hs_sealed_alone`, `hs_sealed_together`, `hs_anchors_unmade`, `hs_anchors_destroyed`.
- **Rift spill:** while Pressure is 70+ and the rift is open, parties of level 14+ meet Hellscar creatures in four
  older areas (Isaborne Shoreline, the Sea Caves, the Long Pier, the Slums Encampment), each with its own mob table,
  plus a sign of the trouble in the south.
- **Events** (`content/events/hellscar.json`):
  | Event | How it starts | What happens | How it ends |
  | --- | --- | --- | --- |
  | 🌕 The Silver Tide | Every full moon | The Moonwell overflows (Moon-Blessed, once a day), a procession in Lunareth (Silver Court +60), zealots and curious clanfolk in Moonshadow Wood | The moon wanes |
  | 🥚 The Hatching Season | Every Greenreach, after landfall (6 days) | Guard three nests at the Egg Pools (clan rep); all three, the first time: the **Reedwalker Gecko** pet. Egg-thieves in the Reedmire | After 6 days |
  | 🌑 The Night of Long Teeth | Every new moon while the rift is open | Hounds, tempters and day-walking fen dead in six areas; the **Moonless Hunter** (elite, Lv 18; Moonless Pelt) on the Ashfields | The moon returns |
  | 🔥 The Legion Breakout | 3% a day at Pressure 80+ (not in the Sealing; 20-day cooldown) | A column marches on Saltfang or the Nesthold: hold the Barricades (three waves and a captain; Pressure −15) | Held, or after 3 days: Pressure +10 and **Saltfang/Nesthold Burns** (3 days, prices ×1.25, Mags Varro or Quartermaster Ulla gone) |
  | 🎉 The Feast of Two Banners | A Sealing's first 3 days | Feast tables (Two Banners Feasted), the Two-Banner Games (first win: the **Twin Banner**), the toast at the Broken Stone (Accord +5), two recipes at Quartermaster Odd | After 3 days |
  | 🌋 Ashfall | 4% a sunny Emberfield day (30-day cooldown) | Ash in the Eyes (−3 PER), ashfield blooms, brimstone elementals on the coast and the Ashfields; prices ×1.2 | After 3 days |
  | 🏴‍☠️ The Black Corsair Fleet | 2% a day once The False Lights is done (60-day cooldown) | Corsair fights on all three crossings and the coast; **the Black Maw** opens from the Wreckers' Cove, where the **Brine Admiral** (boss, Lv 17; Black Coral, the Admiral's Spyglass) commands | The Admiral beaten, or after 5 days |
  | ⚖️ The Moot of Grievances | Every Leaffall after The Moot (4 days) | Three petitions at the Broken Stone: a fair ruling (a talking challenge: Accord +3, both +50) or one people's (+150 rep, the other's Grudge +5) | After 4 days |
  | 🌍 Rift Tremors | 3% a day in the Descent or the Scar Reopens (20-day cooldown) | Small rifts in the Hellscar and the Ashfields, rift shards in the cracks, rift horrors in the Depths | After 4 days |
  | 🐍 The Running of the Serpents | Every Mistwane, after landfall (5 days) | Serpent harpooning (Brine Serpent Skin), Skipper Tessk's Harpoon Contest at Saltfang; from day 4, **Ssarra, Queen of the Run** (boss, Lv 18; Serpent Queen Scale, the Queen's Fang) off the Ember Coast | After 5 days |
  | 🕯️ The Covenant's Last Rite | Once, about 10 days after the Ash-Tongue dies (not if Sorrowmark was taken alive) | Grey shrines in the Hellscar, the Ashfields and the Fens; from day 3 the **False Tongue** (boss, Lv 18; Grey Tongue Ash) rises from the grey fire at the Broken Stone | All shrines cast down or the False Tongue beaten; otherwise Pressure +15 after 6 days |
  | 🌿 The Greening | Day 50 of a Sealing at Accord 70+ | The Ashfields green (foraging, no legion, hounds or tempters), clan and elf recruits, **Hessk and Lirien**'s shared stall at the Allied Camp | The scar reopens |
  The event bosses' materials are optional extras in the Hellscar patterns (Moonless Pelt: Shadowstalker Cloak; Black Coral: Leviathan-Bone Bow, Moonsilver Band; Serpent Queen Scale: Serpentskin Boots, Steamback Jerkin; Grey Tongue Ash: Wight-Lantern Focus, Ash-Warded Robe).
- **Balance:** all 108 Hellscar monsters sit on the stat curve; the Legion, Covenant and brimstone elites and the
  stage 4–6 bosses carry `curve` overrides (bosses stay tough, about 20–60% for the unaided reference party).
  Hellhounds: Death Ember goes off on 40% of deaths (1–2 +0.12/level fire to the party), Hellfire Breath is lighter, and
  the family sits at `curve` 0.8/0.75 (elites 0.5/0.45), so a pack fight lands near the targets (party hard ≈ 80%).

**Elementals** (race Elemental, and the Scalding Wisp) are mob type **Elemental**, not Fae: no fae dust or fae essences;
immune to poison, −25% earth, 50% shock and wind resistance; Essence Collecting on them finds fire and steam essences and
ley motes (the race's own table). Ordinary wisps stay Fae.

**Fiends** are a new mob type (50% fire resistance, −25% frost and light; brimstone, horns and ichor when butchered),
with the Demon and Riftspawn races. New monster families: imps, hellhounds, the Infernal Legion, tempters, brimstone
elementals, chain fiends, rift horrors, the Ashen Covenant, marsh and Moonwood wildlife, Thornward zealots and the fen
dead, plus new members of lizardfolk, outlaws, crabs, seabirds, crocodiles, salamanders, serpents, deep things,
trolls and drakes (102 monsters, 20 `hs_` mob tables, 9 bosses). New buffs: Hellfire (fire damage over time),
Infernal Heat, Branded, Shackled, Beguiled, Maddened, Infernal Pact, Slippery and others.

**Factions:** the Clan Council and the Silver Court (each with a **Grudge** stat, 0–100, resting at 20; at 60 its next
story quest waits for amends, at 90 its warriors won't fight beside the other people), the Ashen Covenant (hostile),
Saltfang Landing, and the hidden Hellscar Front, which holds **Infernal Pressure** (rises 3 a real day while the rift is
open; 100 burns the coast), **Accord** (trust between the peoples) and the war-band counts. Champion with the Clan
Council unlocks the Lizardfolk race; with the Silver Court, the new Moon Elf race.

## The Sundered Steppe (Lv 14–22) — phase 1

East of the Kedric Valley over the Windgap Pass: grassland under a sky of floating isles (the broken body of the sky-god Aurvan). Zone `sundered_steppe`, level 17; content in `*/steppe.json` (built by scripts kept outside the repo). Phase 1 is the way in, the Chainwrights and their town; the clans, the Drift, the conflict and the Storm come in later phases.

- **Unlock (quest chain only, no level gate) — "The Overdue Caravan":** Caravan Master Odalys (Kedric Caravanserai, Merchants' Guild Friendly) → *Overdue*: 3 Skystone Shards from three one-off wreck sites on the King's Road → *Stones That Float*: show them at the Magisterium Tower, where Master Chainwright **Odalric Venn** buys all three or two (keep one: `st_kept_shard`, for the clans later) → *The Windgap Survey* (in order on the King's Road: a storm challenge, a fixed clan-rider fight, a rockslide — clear by hand for 2 TU or let Venn blast it and fight the roc it wakes) opens King's Road → Windgap Pass (8) → *First Sight of the Isles*: the view at the top of the pass, then find the chained isle on the Eastern Steppe, which opens Tether Town.
- **Locations:** Windgap Pass (explorable; back to the King's Road 2, on to the steppe 4; venue: the Last Milestone, Drover Tam) · Eastern Steppe (explorable hub) · Tether Town (venue: Venn, Quartermaster Hesta Marr, Stablemaster Dorran, the Great Chain) · the Chainhouse (Sanctuary; sign the register for Home) · Windbreak Isle (explorable, by the chain-lift; venue: the Upper Station, Foreman Brannoc). Each explorable area has 15+ always-on encounters: three fight pools, three gathering spots (pass: mining/herbalism; steppe: foraging/herbalism/skystone shards; isle: skystone/ley draining/foraging), hazards with a 🪽 fly-past step, interactions, a camp, a cache and lore.
- **Raise the Chainhouse (Hesta Marr):** *The Lift Yard* (3 steppe lions) → *Timber and Skystone* (10 oak logs, 8 raw skystone; opens the Chainhouse) → *The Chain-Lift* (opens Windbreak Isle). Then daily **Chainwright Contracts**: skystone haul, claim-jumpers, and Drover Tam's supply run.
- **The Chainwrights** (`chainwrights`): faction with the counter stat **Tether** (0–5, starts at 1: Windbreak Isle). Later phases move it.
- **Monsters:** 45 in `monsters/steppe.json`, seven tables (`st_steppe_hunters`, `st_steppe_herds`, `st_pass_beasts`, `st_windgap_brigands`, `st_skystone_scavengers`, `st_sky_beasts`, `st_storm_spirits`), each with one elite and unique crafting drops. New mob type `elemental`; races storm spirit, griffon, great bird, bovine, sky beast.
- **Steppe horse:** Dorran sells a halter (400 gold): a mount for 2 riders that shortens every route on the Steppe by 1 Explore while ridden.

### Sundered Steppe — phase 2: the clans

- **Areas:** the Grass Sea (7 from the Eastern Steppe), the Thunder Downs (5), the Fallen Fields (7; 4 from the Downs), each with 15+ always-on encounters. Venues: the **Khural Stones** (Sanctuary, sacred truce ground; Speaker Altan; the tally-sticks set Home; the Feud Stone), the Horse Fair (Borte: foals, horses, saddles), the Hawk Cliffs (Skyhawk seat), the Lightning Tree (Stormcallers), the Skystone Quarry (Foreman Gull Hask), the Bone Ridge (the Godbone Arch).
- **Moving camps:** Redmane Camp (Grass Sea in spring and summer, Fallen Fields in autumn, Eastern Steppe in winter) and Ashgrass Camp (Fallen Fields in spring, Eastern Steppe in summer, Grass Sea in autumn and winter). Their connections carry `season` conditions, and they close to a party the clan names enemy (Disliked or worse).
- **Clans:** `redmane_clan`, `skyhawk_clan`, `ashgrass_clan`. Clan work raises one clan and costs the other two 0.6 of it each. Each clan's storyline ends with an oath (`st_sworn_<clan>`) that drops the other two by 1500. A clan that names the party enemy sends riders that attack on sight in every steppe area. Clan choice can change: Speaker Altan's **The Exile's Road** (300 gold, a Champion's Torc, and a hard trial before the elders) restores a hostile clan to Neutral. Champion with all three at once is possible only through **Keep the Truce**, the Khural daily that raises all three clans together (+40 each).
- **Storylines:** *The Red Saddle* (break the dun stallion, which becomes a steppe horse; a herd raid; the clan race, which needs a mount; Kasar the Champion), *Wings of the Clan* (the Hawk Cliffs; the stolen roc egg; the falconer's trial; cut an anchor-cable on Windbreak Isle, Tether −1; a Steppe Hawk), *The Burning Way* (the spring burn, which wakes the Grassburner if it goes wrong; the seers' dream; the herd drive; the sacred fire and the Ash Seer's warning). Daily clan work for each clan at Friendly.
- **The Khural** (`steppe_khural`) holds **Feud** (0–100, starts at 40, falls 1 a real day). Raids and insults raise it; truce work, peacemaking encounters and the Khural lower it.
- **Monsters that ride:** a monster with `"rides": "<monster id>"` comes into battle on that creature and starts Mounted; when its mount falls it is thrown and fights on foot (battle.js). New table `st_clan_riders` (horse archer, lancer, outrider, shaman, horse-thief, Clan Champion) on `st_war_horse`. Bosses Kasar the Champion and the Grassburner.
- **Pets:** Steppe Foal (grows into a two-rider steppe horse at pet level 8: `"mount": { "minLevel": 8 }`), Steppe Hawk (the Skyhawk oath), Grass Marmot (guide the Ashgrass herds 10 times). Level-0 recruits: a clanless youth (Grass Sea), a Chainwright apprentice (Eastern Steppe), a Stormcaller novice (Thunder Downs).
- **Condition `riding`:** someone in the party has a living mount with them.

### Sundered Steppe — phase 3: the Drift

- **Floating isles** (drift.js): an isle location has `"drift": { "cycle", "over": { "<ground area>": [days of the cycle] }, "doubleInStates" }`. Each save has its own sky (`state.driftSeed`). The condition `{ "type": "overhead", "isle", "over"? }` is true while it passes over that place, and the effect `skyChart` lists the next N days. Rookery Isle (6-day cycle: Thunder Downs days 1–2, Grass Sea day 4), the Stormglass Reach (9: Fallen Fields 2–3, Thunder Downs 7), the Wandering Isle (15: Eastern Steppe 5, Grass Sea 11). Each has 15+ encounters, a Thunder Feather to find, and venues (the Great Nests, the Singing Spires, the Sky Garden, the Feathered Shrine).
- **Connection conditions** (travel.js): a connection with `"conditions"` is open only while they pass. The way up to an isle needs the isle overhead plus a Skyhook (used up by a leave hook), the updraft's lift, or flying mounts for the whole party. The way down goes only to where the isle is now (any ground area for a flying party). Otherwise the party is Stranded: it waits for the next pass, or uses a **Featherfall Draught** or **Featherfall Cloak** (not used up) to glide down to a random ground area.
- **The updrafts:** on the Thunder Downs, while an isle is overhead, *Ride the Updraft* (a story challenge) carries the party up, or drops it in a random ground area. A flying party can fly straight up instead.
- **The Sky Chart** in Tether Town (3 days ahead; 7 for Honored Skyhawk friends) and the Watchers' Stone at the Khural Stones.
- **The Stormcallers** (`stormcallers`) hold **Convergence** (0–100, starts at 5, rises 1 every real day). Their work costs Chainwright standing at half rate. *The Thunder's Return*: survive the Lightning Tree's strike (the kept shard makes it easier), five Thunder Feathers, cut the lesser chains on the Reach, the Rite of Calling (Convergence +15). Plus a daily Storm Vigil. Shops: Charm-Seller Ulan (Lightning Tree) and Chandler Wix (Tether Town): Skyhooks, Featherfall, stormglass.
- **Isle guardians** (`st_isle_guardians`, elite Herald of Aurvan) wake on the isles from Convergence 25.
- **Griffons:** a Griffon Egg (rare, from Rookery Isle's nests) ripens for 30 game days and hatches a Griffon Chick, which grows into a one-rider flying mount at pet level 10. **Cloudling:** a rare find on the Stormglass Reach in Emberfield and Goldharvest.
- **Zone state rules** (zoneStates.js): a zone's `"stateRules"` pick its state from the party's standings on every commit (first match wins; none = the default state).

### Sundered Steppe — phase 4: the conflict

- **The Iron Sky** (Odalric Venn): Survey the Drift (readings on the three free isles), Skystone for the West, The Second Anchor (hold the anchor-wagon against the Skyhawk with Chainwright guards beside the party, then chain Rookery Isle as it passes: Tether +1, closes Wings of the Clan; a chained isle is always over its anchor, `"drift": { "chained": { "conditions", "over" } }`, with a chain-lift instead of a Skyhook), Lightning in the Chains (closes the Rite of Calling). Chainwright work costs Skyhawk and Stormcaller standing at half rate. Daily: re-grease the chain.
- **Suspicion** (a stat on both the Chainwrights and the Stormcallers): each storyline job for one side adds 25 to the other's. It fades 5 a real day; at 50 that side's storyline waits, unless the party proves its loyalty (a hard challenge at Venn's office or the Lightning Tree).
- **The Vanished Herds** (Speaker Altan; needs Friendly with any clan and Feud 50+): black feathers where herds vanished, Orhun's slip at the Khural, Hask's ledger from the Quarry. Then *Call the Khural*: win over each clan (Neutral or better with all three) for Feud −40 and the United Khural. Or sell the evidence to one clan at the Feud Stone (400 gold, +1500 with that clan, Feud +30).
- **Zone states:** the Open Sky (default), **the Iron Sky** (Tether 3; holds while Tether is 2 or more), **Clan War** (Feud 70; ends below 50), **the United Khural** (the Khural united and Feud 20 or less; ends above 40). Each adds encounters (chain-hum, Skyhawk saboteurs, war raids and battlefields, the Great Hunt, the siege of Tether Town).
- **Events:** the Great Migration (Seedtide, 6 days), the Long Race (Highsun, 3 days: ride it for the Khagan's War Saddle and Feud −10, or bet), Storm Season (Emberfield and Goldharvest: open stormglass, lightning), Starfall of Stones (Reapmoon nights), the Khural Moot (Mistwane, Open Sky or United Khural: speak for a clan, or for peace), Chain-Snap (random while Tether is 2 or more, three times as likely at 3 or more: repair the chain or let it go).
- **Classes** (5 levels, a signature at level 5): Horselord (Redmane, sworn and Honored: Thundering Charge), Falconer (Skyhawk: Stoop), Ash Seer (Ashgrass: The Burning Way), Stormcaller (Honored, and the Rite of Calling done: Call the Thunder), Chainwright (Honored, and The Second Anchor done: Anchor, which pins any enemy and drags a flier down).
- **Crafting:** Skystone Breastplate, Helm and Spear (blacksmithing, Foreman Brannoc), Horn Bow of the Steppe (carpentry) and Clan Felt Coat (tailoring) from Saddler Jochi, Stormglass Pendant and Ring (jewelcrafting) and the Featherfall Draught (alchemy) from Charm-Seller Ulan, the Skyhook (Chandler Wix), and the Khagan's War Saddle (leatherworking, sworn Redmane). (Stormglass is a crafting material, not a new gem colour.)
- **Chainwright crews** (`st_chainwright_crews`, elite Anchor Engine) attack parties the Chainwrights name enemy.
- **Sarnai the Unhorsed** (companion for hire at the Chainhouse): win back Old Thunderhoof (a boss in the Grass Sea who must be beaten, then calmed), then speak for her before a united Khural, and she joins for good.

### Sundered Steppe — phase 5: the Storm

- **The Sky-God arc** (Convergence, a Stormcaller stat shared by the whole Steppe):
  - *Act 1, Distant Thunder* (Speaker Altan): five omens to find on the open steppe.
  - *Act 2, The Two Heads* (Convergence 25+): a rubbing of the Feathered Shrine, read by Elder Bokh. Aurvan had two aspects, and the Carrion Wind did not fall.
  - *Act 3* (Convergence 50+): the three Carrion agents unmasked and fought as bosses at their storyline's seat. Foreman Gull Hask (Venn, the Quarry), War-Captain Orhun (Torva, Redmane Camp), Acolyte Siltha (Yanaq, the Lightning Tree).
  - *Act 4, the Gathering Storm* (Convergence 75+): Aurvan's Heart comes down over the Khural Stones; three Storm Knots (bosses) on Rookery Isle, the Stormglass Reach and the Wandering Isle; then the Eye of the Storm.
- **The Eye of the Storm:** a muster picks the party's allies from its standings: two Chainwright harpooners (Friendly), two Stormcaller shamans (Friendly), and clan riders (one if sworn to a clan, three if the Khural is united); there are 12 fixed battle variants. Then Aurvan's Avatar (level 21, multi-wave) with the Carrion Mother joining in the second wave.
- **Aurvan's fate:**
  - **Slay** with the Godbreaker (Chainwrights Honored), or let the Carrion Mother finish him (anyone; the worst outcome).
  - **Free** with the Rite of Release (Stormcallers Honored and five Thunder Feathers).
  - **Bind** with the Grand Tether (Chainwrights Honored, Tether 3+).
  - Each fate sets Convergence to 0 and holds its zone state for 60 game days: **Fate: Slain** (grey isles, free mining, more restless dead, the Storm-Mother gone), **Fate: Freed** (the free isles fly east with the god, blessed grass, Tether Town's prices up), **Fate: Bound** (Tether 5, stormglass everywhere, and Convergence rises faster).
  - The god returns on a long cycle, and the Avatar and the Carrion Mother are repeatable.
- **Skyfall:** a failure state at Convergence 100, or Tether 4+ during the Storm (a secret event sets `st_skyfall`). The Thunderwing (level 22 world boss) roams every ground area; beating it ends Skyfall and sets Convergence to 50.
- **The Vulture Roost:** a black isle that appears once the Carrion Kin are unmasked. It passes over the Fallen Fields on day 9 of a 12-day cycle, at night only (drift `conditions`). Up top: the Carrion Altar and the Carrion Mother (repeatable boss).
- **Tables:** the Carrion Kin (elite Carrion Matron; new races vulturekin and harpy; Risen Riders on bone horses) and the Steppe Dead (elite the Old Khagan; Barrow Riders).
- **Events:** the Carrion Feast (Convergence 40+) and the Eclipse Drift (Convergence 60+: every isle reachable from the Khural Stones for a day, with a sky-rider's tomb on the Wandering Isle).
- **Rare and conditional bosses:**
  - The Sky Leviathan (the Wandering Isle).
  - Odalric Venn (if the Chainwrights name the party Hated: Tether −2).
  - Storm-Mother Yanaq (if the Stormcallers name the party Hated).
  - Skyhawk and Ashgrass champions (who hunt a party that clan names Hated).
- **Achievements:** Walked on the Sky (every isle), First Across the Line, Three Fates of a God, Thunderhoof Tamed.
- **Older zones:** tougher variants on the Kedric Valley's King's Road: Masked Outrider (15), Masked Warlord (17) and Ogre Warmaster (18).

## The Underdeep (Lv 18–28) — phase 1

A lightless world beneath the Boar's Teeth. Zone `underdeep` (level 21, indoors); content in `*/underdeep.json` (built by scripts kept outside the repo). Phase 1 is Light, the way down, the Chasm Roads and the Glowcap Wilds.

- **Light** (`src/engine/light.js`): a party counter 0–10 in a zone with `"light": { "start", "burn", "darkThreat", "tables": { "dark", "bright" } }`. Every Explore in an explorable place burns `burn` (a location's `lightBurn`, a zone state's `lightBurn` or a running event's `"lightBurn": { "<location>": n }` override it). Bands: **Dark** 0–2 (the `dark` mob table's rows join every threat fight, +15% threat, Dark-only encounters, no trap spotting), **Dim** 3–6, **Bright** 7–10 (the `bright` table joins fights instead, an extra gathering roll, traps can be walked round). Condition `{ "type": "light", "min", "max" }` and `{ "type": "lightBand", "bands": [...] }`; effect `{ "type": "light", "amount" | "set" }`. Bonuses `lightFloor` (Light never below it), `lightSave` (chance an Explore burns none) and `darkThreat` (cut to the Dark band's threat; the leader's). The clock badge shows the Light. A fight can opt out with `"noLightTable": true`.
- **Items:** Deepkin Lamp Oil (+3 Light), Glowcap Torch (+2), and materials (glowcap, tallow-moss, cave saltpeter, shelf fungus, deep iron ore, rift phosphor, lightglass, spore-dust, bloom pollen, blind cave fish).
- **Unlock — "Stairs That Go Down Forever"** (Warden Kira Stonehand, after Greyhelm's Oath: The Sealed Deepgate): *Chalk the Stair* (3 chalked turnings in the Undercroft, carrying Greyhelm Chalk) → *The Lost Expedition's Rope* (the creaking rope; a century-old journal page) → *The First Glowcaps* (bring a glowcap to Runesmith Thora) → *Down the Rope* (a climbing challenge) opens the Undercroft → the Rope's End (8; 2 back up).
- **Places:** the Rope's End (venue, the Iron Ring), **the Chasm Roads** and **the Glowcap Wilds** (discovered from the Roads, 4). Each explorable area has 30 always-on encounters: 15 common (weight 16), 10 uncommon (4), 5 rare (1); conditional ones weigh 18. Hazards get a first "🔆 Go round it" step in Bright light.
- **The Deepkin** (`deepkin`, start −500): deep gnomes, the zone's one faction. **Deep Gnome** race (`unlock`: Deepkin Champion): `darkThreat` 0.5, +1 Mining and Jewelcrafting once trained (a race's `trainedSkillBonuses`/`skillBonuses` now count, skills.js).
- **Monsters:** four tables, `ud_chasm_dwellers`, `ud_glowcap_fauna`, `ud_lightless` (Dark band; elite the Listener) and `ud_gleamseekers` (Bright band; elite the Gleam Warden); races bat, lightless, gleamseeker. Unique drops are crafting materials.

### Underdeep — phase 2: the Deepkin

- **Places:** **the Crystal Warrens** (5 from the Glowcap Wilds; humming crystal, Deepkin mining country) and **the Geode** (the Deepkin city, explorable and civilized: one fight among its 30, `lightBurn` 0). The way to the Geode is found in the Warrens only at Deepkin Neutral (0+; below that its door stays shut, and the connection has a reputation condition). Inside: **the Lantern Market** (Oil-Seller Fennet, Lamp-Elder Wennow, Crystalcutter Vimble, Stonewright Harl, Fishmonger Bree, Pip), **the Hall of Listening** (Elder Ombril, Mother Sorrel, Tamsk) and **the Waystation** (Sanctuary; Keeper Tull; the ledger sets Home at Deepkin Friendly).
- **Deepkin standing:** Neutral opens the Geode; Friendly opens the Waystation as Home, the stonewright (Mining and Jewelcrafting, 40 gold a level), the Glow-beetle and the Lanternwright; Honored opens Vimble's lightglass and geode-heart crystals.
- **The Hive That Dreams** (Elder Ombril): *Missing Foragers* (3 trails in the Wilds) → *The Hummers* (a ring of spore-thralls: cut them free, a fight that marks the party, or lure them out with 4 Light and fight the gleamseekers it draws) → *What the Spores Want* (Mother Sorrel: 4 bloom pollen, 2 thrall-caps; 3 Spore-Wards, then sold) → *The Heart of the Wilds* (boss **the Glowcap Hivemind**, level 22: Mycelial Ward trinket). A secret event (`ud_hive_regrows`) starts the storyline over 20 game days after the Hive burns (`ud_hive_burnings` record).
- **Lanternwright** (5 levels; Deepkin Friendly and *The Lamp That Doesn't Go Out*: 2 lightglass, 3 rift phosphor and a vigil in the Warrens' Dark): Kindle the Lamps (Lamplit and +2 Light), Steady Flame (`lightFloor` +1 at 1/3/5), Glare of the Lamp, Trimmed Wicks (`lightSave` 0.2), Lamp-Ward, signature **Noonday** (Light to 10). Combat effect `partyLight` (procs.js): `{ "amount" }` or `{ "set" }`, the party's Light in a dark zone; Gleamseekers' *Douse the Lamps* takes 2.
- **One-off quests:** The Dropped Lantern (found on the Chasm Roads), Oil for the Dark, A Lamp for Grandmother, The Mushroom Farmer's Blight, Echoes for Sale (an echo-crystal from the Warrens), Crystal Tuning, The Blind Fish Market, Shadows That Follow (a gleamseeker pack that comes in Bright light), The Hummer's Sister.
- **Pets:** Glow-beetle (Wennow, 320 gold at Friendly; a pet template's `lightFloor` keeps the party's Light at 1+ while it is out), Rock-Mole (comes with the tremors, phase 5).
- **Monsters:** `ud_crystal_warrens` (elite Crystal Colossus) and `ud_spore_thralls` (they flee below 25% HP; elite Hive Herald).

### Underdeep — phase 3: across the water

- **Places:** the Ferryman's Jetty (discovered from the Chasm Roads; Old Haskel and Tibbet Quickoar; the crossing needs Deepkin Friendly and 15 gold, by leave hooks), **the Lightless Sea** (explorable, 30 encounters; the Drowned Lighthouse discovered on it), the Far Landing, the Expedition Camp (discovered in the Glowcap Wilds: the leader's journal, the letters, the climbing gear), **Durnhallow** (explorable, 30 encounters; opened by the water-gate) with the Great Forge and the Thane's Hall.
- **Crafting stations** (skills.js): a location's `"craftBonus": { "skills", "level", "masterwork", "conditions" }` adds skill levels and masterwork chance to crafts there while its conditions pass, and a pattern's `"station": "<location>"` can only be made there. The **Great Forge** (while lit, flag `ud_forge_lit`): +2 Blacksmithing, Jewelcrafting and Enchanting, +4% masterwork; forge-only patterns Durnhallow Plate and the Durnhallow Rune-Ring; Deep Iron Bar smelting.
- **The Lost Expedition:** the journal starts *The Leader's Journal* (cross the Sea) → *The Drowned Gate* (the lighthouse's water-gate wheel; opens the Far Landing → Durnhallow) → *Forge-Ghosts* (a dead guard patrol carries the Thane's Seal; take it to the Greyhelm Thane at the Ancestor Shrine) → *The Thane's Oath* at the Great Forge: fight **the Forge-Tyrant** (level 24 boss, *Oathbreaker's Hammer*) or relight the forge (10 deep iron ore, 5 coal, 2 lightglass; Deepkin −300). A secret event starts the oath over 30 game days later (`ud_oath_cycles`).
- **The Two Ferrymen** (side questline): A Cheaper Crossing → Sabotage? → The Smuggler's Skiff (Grisk Underhand) → The Race (ride with Haskel: free crossings; with Tibbet: a gamble for her racing oar, +20% explore; or a partnership: Deepkin +200). Then a repeatable race at the buoys every 10 game days.
- **One-offs:** The Ferryman's Debt, The Leviathan's Tooth (Honored; free crossings), Letters Home, Rope and Iron, Durnhallow's Records (Thora; the rune-ring pattern), The Silent Bell (ring it and fight the dead, or silence it).
- **The Black Tide** (event, random, 2 game days): drowned dwarves and tide-wrack on the Sea, the Leviathan near-certain. Rare boss **the Lightless Leviathan** (26; also a rare Sea encounter). Hidden boss **the Drowned Thane** (27): during the Black Tide at the lighthouse, after Letters Home.
- **Monsters:** `ud_lightless_sea` (elite Mother of Eels), `ud_forge_dead` (elite Forge-Captain), Oil Smugglers (fixed fights).

### Underdeep — phase 4: the quiet places

- **The Bone Orchards** (explorable, 30 encounters; opened from the Far Landing by *A Deepkin Funeral*) and the Gardener's Hollow. **The Gardener's Silence:** *A Deepkin Funeral* (Ombril, Friendly) → *The Pale Trees* (enter the Orchards; a location enter hook) → *Seeds of Bone* (3 bone-seeds: burn them at the Hall brazier, Deepkin +250, or leave them at the Gardener's shed, Deepkin −150 and the Gardener fights alone) → *The Gardener* (boss **the Bone Gardener**, 23, *Garden of Bones*; regrows after 25 game days).
- **Classes:** **Spelunker** (3 levels, Old Rook at the Far Landing, after the Gardener: Rope Swing, Piton Strike, explore and Light bonuses) and **Deepwarden** (5 levels, Warden Ilka Grey in the Hall, Deepkin Honored and *Blind Watch*: Hear the Dark, Blind Strike, Dark-Sense `darkThreat`, signature **Hold the Dark**).
- **The Court of the Mole-King** (side questline): a lost mole-courier (Crystal Warrens) opens **the Burrow Court** → Gifts for the King → The Mite War (fight three skirmishes; sneaking into the nest finds the mites are starving) → The Shiniest Thing: kill **Queen Skitterglass** (boss 23; a new queen hatches after 30 game days) or broker a treaty (only after the sneak). Either way a Gilded Mole pet; the King sells more and buys shiny things.
- **The Singing Geode** (discovered in the Warrens): after *Echoes for Sale*, the pool starts *The Wyrm's Song*: boss **the Crystal Wyrm** (25, *Wyrmsong*), which then stays in the Warrens' rare pool.
- **Hidden bosses:** **the Pale Matriarch** (26): three Explores in a row at Light 9+ in the Crystal Warrens. **The Thing That Follows** (27): five Explores in a row at Light 0 anywhere starts a stalking chain (footsteps, stolen food, then the attack); lighting up breaks it. Condition `{ "type": "lightStreak", "streak": "bright" | "dark", "min", "here"? }` (light.js counts the streaks on each Explore).
- **Recruits:** a Greyhelm volunteer (Chasm Roads, after Letters Home), a freed thrall (Glowcap Wilds, if the party cut the thralls free), a Deepkin exile (Chasm Roads, Honored). **Pets:** Cave Axolotl (a dim pool in the Wilds, once), Gilded Mole.
- **Gear:** three sets (Deepkin Crystalweave, Forge-Dead Ironclad, Lightless Hunter's Leathers; 2- and 3-piece bonuses) and light gear (Lamp-Helm, Wick-Ring, Lightglass Lens, Hushstep Boots) in the `ud_gear` table (caches, bosses, Vimble at Honored). Light goods use existing skills: patterns for lamp oil and flare-bombs (Alchemy), glowcap torches (Carpentry), seal-chalk (Scribing), the lens (Jewelcrafting), the helm and the boots; basic ones from Fennet, the rest from Pattern-Keeper Moll at Close Ally. **The Elder's Lamp** (legendary trinket, `lightFloor` 3) at Deepkin Champion.
- **One-offs:** Blind Watch, Bone-Ash for the Warden, Deep Wine (Vintner Glum), The Gleaming Thief (the thief's ledger in the Warrens, then oil buyers in the Isaborne Sewers), Sealed Vault of the Elders (Close Ally).
- **Monsters:** `ud_bone_orchards` (elite Orchard Warden).

### Underdeep — phase 5: the Worm

- **The Maw** (explorable, 30 encounters; 9 from the Chasm Roads after *The Wardens' Road*, 5 from the Bone Orchards after the Gardener), with the Seal Chamber and the Worm's Throat.
- **Zone states (the Worm cycle):** **Still** → **Stirring** (10 game days after *The Wardens' Road* or after the Worm is driven back; tremor encounters everywhere) → **Quaking** (10 more; wormspawn in every cavern; the Geode only opens to Friendly) → **The Worm Wakes** (5 more; every Explore burns 2 Light, `lightBurn` on the state). Each state's `onEnter` sets the timer to the next one. Renewing a wardseal (Seal Chamber: 1 seal-chalk, 2 Light; `ud_seals_renewed`) resets Stirring's timer, or pushes Quaking back to Stirring. In The Worm Wakes the Throat opens: go in **dark** (Light 0, *Unseen*, the Lightless guard it) or **bright** (Light 10, *Blazing Lamps*: +3 fire and light), and fight **the Worm Below** (28 boss, *Swallow the Light* sets Light to 0). Driving it back resets to Still (`ud_worm_turned`).
- **The Worm Below** (Ombril): The Tremors (3 tremor shards) → The Wardens' Road (a challenge down to the Maw; starts the cycle) → Renew the Seals (a free seal-chalk) → What Sleeps (needs the Gardener felled: a carving of a worm eating the sun) → The Worm Wakes.
- **Pim Tallowmere** (companion, the Waystation): *Map the Dark* (Honored; chart all 8 caverns: an Eyeless Bat) → *The Far Shore Survey* (during the Black Tide) → *The Edge of the Map* (Close Ally; draw the Worm's Throat): she joins.
- **Events:** the Glowcap Bloom (random, 3 days: no Light burns in the Wilds, an event's `lightBurn`), the Lantern Night (Mistwane, 2 days: half-price shops, *Lantern Night Lost*), Sporefall (random; twice as likely if the Hive marked the party), the Shadow Migration (random, Chasm Roads), the Black Tide (phase 3).
- **Rock-Mole:** a cave-in in the Warrens while the deep stirs (once).
- **26 achievements** (`achievements/underdeep.json`) and **9 talents** (Dark-Adjusted, Steady Flame, Lamplighter's Reserve, Sound Sleeper, Ropework, Sporeproof, Gleam-Shy, Deep Lungs, Worm-Wise).
- **Monsters:** `ud_wormspawn` (elite Wormspawn Brood-Father). **Back-fill:** tougher variants in the Boar's Teeth (Undercroft Deep-Ghoul 21, Iron Tusk Warlord 22, Elder Yeti 22, Frost Revenant 23).

## The Tidewrack Isles (Lv 18–28) — phase 1 (`content/*/tidewrack*.json`)

A pirate archipelago across the western sea (zone `tidewrack`, level 22, gear level 6). Built in phases like the Underdeep.

- **The way in, A Chart in Salt:** once the Brine Choir has been beaten (`brine_choir_ever_defeated`), Harbourmaster Quill
  offers **A Chart in Salt** (show the Choir's sealskin chart at the South Quay), Captain Orla Venn asks **The Price of
  Passage** (120 gold), then **The Western Run**: the **Western Berth** at the South Quay sails to **At Sea: The Gull's
  Wager, Western Run** (explorable, 33 sea encounters, 3 Explores to either end). Making port at **Tidewrack Harbour**
  finishes it; after that the berth and the Gull's Wager at the harbour sail either way for 40 gold.
- **Act 1 begins:** **Port of No Crown** (register at the Captains' Hall) and **Asking After the Choir** (three rumours in
  Port Tidewrack) lead into the Lanternfall storyline (phase 2b, below).
- **Places:** **Tidewrack Harbour** (Harbourmaster Doss, Old Hennet), **Port Tidewrack** (explorable, 30 always-on
  encounters), its sub-locations the **Salted Lantern** (sanctuary; Bessa Crane, Sesk, Mags Fennimore; the cellar),
  the **Captains' Hall** (Quartermaster Ysolde Brisk's Free Captains shop by standing; Captain Abel Vane) and the **Rope
  Market** (Cutler Vey's gear, Mother Brack's tonics, Pellam Rook, Ada Marlowe); the **Wrackreef Shallows** (explorable,
  30 always-on) with the **Wreck of the Marigold** (salvage, the sea chest) and the **Smugglers' Hole**.
- **The Free Captains** (`free_captains`): the pirate faction that rules Port Tidewrack.
- **Monsters:** seven families (Corsairs, Port Toughs, Reef Beasts, the Drowned, Wreckers, Sea Beasts, Storm-Wing Beasts),
  40 monsters at Lv 18–25 fitted to the stat curve, and 14 mob tables; about 1 in 3 have a unique crafting drop.
- **One-off quests:** Barnacle Bounty (weekly), The Salted Lantern's Cellar, Pressed into Service (a freed sailor can
  join), The Bird Saw It, Debts in Brine, Tide Pool Tonics (weekly), Letters to the Hellscar (to Saltfang Landing) and
  The Marigold's Manifest.
- **Gear:** 34 zone pieces at gear levels 5–7 (13 at Cutler Vey's, 4 at the Captains' Hall by standing, the zone finds
  table with each rarity about 5× rarer than the one below, and monster drops). New materials: driftwood, sailcloth,
  sharkskin, red coral, seed pearls, brineweed, red anemones and 14 monster parts.
- **Test:** `tests/tidewrack.test.mjs` plays the way in end to end.

## The Tidewrack Isles — crafting and the gear spread (`content/items/tidewrack_crafting*.json`)

- **150 zone gear pieces** at gear levels 5–7: common 26%, uncommon 28%, rare 29%, epic 14%, legendary 3% (eleven boss
  pieces were moved from epic to rare). Sources: **47 crafting patterns (31%)**, shops 26%, the zone finds 27%, quests and
  drops 39% (some overlap). 26 new craftable pieces from the zone's materials (sharkskin, sailcloth, driftwood, salvaged
  iron, crab chitin, coral, kelp silk, wyvern hide, ghostwood, sahuagin scale and the monster parts).
- **Patterns** (levels 5 / 6 / 7 by rarity) are sold by Cutler Vey (blacksmithing, leatherworking), Mother Brack
  (tailoring, jewelcrafting) and Old Hennet (carpentry); rare ones need Free Captains Friendly, except the Keeper's Vigil
  Coat (Brannoc, Keepers Honored) and the merrow patterns (Lir, Coral Throne Honored). They also drop from the zone finds
  (`tw_finds_patterns`, each rarity 5× rarer) and are in the global `patterns_common/uncommon/rare` tables.

## The Tidewrack Isles — phase 6: events, achievements, talents (`content/events/tidewrack.json`, `achievements/tidewrack.json`, `talents/tidewrack.json`)

- **Events:** **Storm Season** (Leaffall and Mistwane: squalls and rogue waves on the crossings, storms on Lanternfall,
  storm wrecks on the Wrackreef), **the Coral Spawning** (Blossomrun, 3 days, after Below the Reef: the spawning and a
  merrow feast in the Coral Throne, prices 10% off), **the Treasure Fleet** (5% a game day after the Captains' Vouch,
  3 days, 20-day cooldown: a treasure-galleon ship fight on the crossings). The Ghost Tide and the Hymn Rises are zone
  states (above).
- **Achievements** (26): exploration (the run west, every isle, owning a ship, 50 crossings, a galleon, the first dive, the
  court, the owned-ship-only places), story (each act's climax, the endings, the Sixth Throne, the rare bosses, the side
  chains) and reputation (Honored with each faction; Champion with all three). Nine unlock **talents**: Sea Legs, Lungs
  of the Deep, Lantern-Bearer, Pirate's Luck, Reef Hunter, Ghostwalker, Godslayer, Old Salt, Hymnbreaker.
- **The Isaborne Docks:** after the Western Run, returning Choir cells (Lv 20–24) on the Long Pier and the deep drowned in
  the Sea Caves (`tw_docks_choir_return`, `tw_docks_drowned_return`).

## The Tidewrack Isles — phase 5: classes, pets, companions, side chains (`content/*/tidewrack_people*.json`, `tidewrack_chains*.json`, `tidewrack_merrow.json`)

- **Classes:** **Corsair** (10; Free Captains Honored; Captain Salt-Annie in the Captains' Hall; Broadside at 10),
  **Reefcaller** (10; Coral Throne Honored; Maru the Singer in the Throne Hall; the **Tidebreath** skill: the party
  breathes water for 5 Explores; Riptide at 10 — named so as not to clash with the Kedric Valley's Tidecaller),
  **Lightkeeper** (5; Lantern Keepers Close Ally; Warden Harrow; Beacon of the Seal at 5), **Harpooner** (3; after the
  Leviathan's Wake; Captain Ishma at Tidewrack Harbour). New cards: Broadside, Pistol Shot, Cutlass Parry, Riptide,
  Healing Wave, Beacon of the Seal, Lantern Flare, Great Harpoon.
- **Pets:** reef otter (aquatic; a Wrackreef encounter, for a mackerel), glass octopus (aquatic; Ink of the Glass Octopus),
  captain's parrot (a caged parrot at Quartermaster Brisk's, Free Captains Friendly), storm gull chick (rare, Lanternfall).
- **Companions:** Ylla the Tidecaller (merrow, aquatic; the Throne Hall's tavern; free at Coral Throne Honored) and Red
  Hessa (the Salted Lantern; only if spared: companion `conditions` now hide a companion from a tavern until they pass;
  free at Free Captains Close Ally). **Recruit:** a merrow exile in the Coral Throne after Whispers in the Kelp.
- **Side chains:** **The Leviathan's Wake** (Ishma, 5: ships' logs from the crossings, harpoon irons, sharks, a ship fight
  with the Leviathan from your own ship, then the beast on the outer reef; rare boss Lv 27, then a rare crossing
  encounter); **The Seventh Chair** (Brisk, 6: back Mireille Dusk or Gorran Teeth, a duel, the smugglers' race, bought
  votes, the rigged vote, the vote: `tw_seventh_chair_settled` unlocks the Black Wind); **The Long Haul** (Factor Odile
  Penn, 5, own ship: rum to the Isaborne Docks, fire-spice from Saltfang Landing, pirate waters; the contract,
  `tw_long_haul_contract`, makes ship trade runs pay 20% more); **Message in a Bottle** (hidden, 5: a rare bottle on
  the Wrackreef, clues on Lanternfall, Gallows Key and in the Coral Throne, Morrow's strongroom in the Shattered Fleet:
  the Compass of the Last Tide). **One-offs:** The Bell Under the Sand, Ink of the Glass Octopus.
- **Places only an owned ship reaches** (`ownShipOnly` ports): **the Skerry of Bones** (the Bone King, rare boss Lv 27,
  daily) and **the Shattered Fleet** (salvage, scavengers, Morrow's strongroom). **Old Ironshell** (rare boss Lv 26) on the
  Wrackreef at low tide.
- **Merrow ships:** the **Merrow Reef-Runner** (buy-only at the Throne Hall's shipyard, 8,000; Coral Throne Close Ally and a
  merrow in the party: condition `partyRace`; built-in bell and crane; merrow crew only), the **merrow crew** (no
  quarters), and **raising wrecks** at the Throne Hall (Coral Throne Honored; 1,000 gold × times raised).
- **Test:** `tests/tidewrack_extras.test.mjs`.

## The Tidewrack Isles — phase 4: Act 3, the Drowned Court (`content/*/tidewrack_court*.json`)

- **The way down:** **The Trench** (Harrow; `tw_dc_begun`) — the **Trench Anchorage** is an `ownShipOnly` port: known
  once its conditions pass (`tw_act3_ready`) without a visit, reachable only by sailing an owned ship (ships.js), never
  by charter or ship errand. Hang the warding lamp on the Keepers' buoy, breathe, and dive to **the Drowned Court**
  (underwater, explorable, 30 always-on; surface: the anchorage).
- **The Five Palaces:** four palace guardians (the Brood of Nerul 26, the Gilded Reef-Golem 27, the Pearl Warden 26,
  the Stormwake Herald 27; win goal `distinct`) → each god offers a bargain (`tw_bargain_<god>`; accepting one breaks any
  other, and costs Keepers standing). **The Drowned Father:** Thalgorr (Lv 29) at his palace, fought with the bargained
  god's help (`tw_bargain_aid_<god>` start buff), with his own bargain, or with none ("unbound": a second wave;
  `tw_dc_unbound_won`). **The Last Light:** at the court's heart (`tw_dc_last_choice`): renew the seals (`tw_end_seals`),
  free the bargained god (`tw_end_freed_<god>`: its **boon**, an ongoing party buff, `tw_boon_<god>`), or break Thalgorr
  (only after the unbound win: `tw_end_broken`; his palace becomes the Ruin, with a daily delve).
- **The cycle:** zone states `seals_renewed`, `freed_<god>` ×5, `thalgorr_broken`; 7 game days into any of them the
  rules move to `court_stirs`, whose `onEnter` resets the act (flag prefixes `tw_dc_`, `tw_end_`, `tw_bargain_`; quests
  `tw_dc_*`; the hymn), removes the boons and counts `lantern_keepers.court_cycles`. It lasts until the next ending.
- **The Hymn Rises:** `lantern_keepers.hymn` rises 15 a day while the court is awake; at 100 a Drowned Night floods Port
  Tidewrack (`hymn_rises`: the drowned-night fight resets it to 30; the charter skiffs stop).
- **Hidden:** **Mosaic of the Fallen Court** (Tobin Marsh; six tiles) opens **the Sixth Throne** (boss Lv 29, daily).
- **Monsters:** Court Servants (5) and the Powers of the Drowned Court (6). **Gear:** 21 (114 in the zone), with three
  legendaries: the Heart of the Deep (Thalgorr), the Crown of the Unnamed (the Sixth Throne), the Keeper's Lamp (Keepers
  Champion). Gear fitting now caps fractions (resistances, multipliers) at 1.5× their spec (`FRAC_CAP`).
- **Test:** `tests/court.test.mjs`.

## The Tidewrack Isles — phase 3b: the Fogbound Reach and the Ghost Tide (`content/*/tidewrack_fog*.json`)

- **End of Act 2:** **Into the Fog** (Harrow; the Keepers' fog-boat from Lanternfall Harbour, `tw_reach_open`; signal
  from the grey light) → **The Grey Light Falls** (hold the lighthouse in a two-wave siege; the light falls anyway:
  `tw_grey_light_fallen`) → **The Pale Admiral** (the ghost flagship opens; a boarding challenge then the boss, Lv 27,
  repeatable daily; drops the grey light's lens and, rarely, the ghostwood galley pattern) → **Rekindle the Grey Light**
  (the lens and 5 lantern oil in the lamp room: `tw_grey_light_rebuilt`, `tw_act3_ready`).
- **Zone state `ghost_tide`** (while the grey light is down): ghost ships on every crossing, the drowned dead in Port
  Tidewrack and on the Wrackreef. It overrides the Coral Throne's state until the light is rekindled.
- **The Fogbound Reach** (explorable, 30 always-on; the Reach Landing is a port once open) with the Grey Light, the Ship
  Graveyard (ghostwood) and the Ghost Flagship. **Vaela's Fleet** (7 monsters). **Ghostwood Galley** (craft-only hull).
- **The Last Watch of Keeper Imre** (side chain, 4 quests): journal pages on Lanternfall, Imre's lantern in the grey light,
  five drowned names, and his shade (reward: Imre's Lantern, epic). **One-offs:** The Fog Has Voices (Keeper Maud) and
  Cargo of the Damned (Hask). **Gear:** 11 more (93 in the zone).

## The Tidewrack Isles — phase 3: the Coral Throne and water-breathing (`src/engine/breath.js`, `content/*/tidewrack_coral*.json`)

- **Breathing** (`breath.js`): a location with `"underwater": true` needs every person in the party to breathe water (the
  way down is shut until they can); `"surface": "<location>"` is the way up, free (0 Explores) once anyone runs out.
  Water-breathing is counted in Explores on each member (`member.breath`): effect `{ "type": "breath", "amount", "party"?,
  "refill"? }` (the **Potion of Water-breathing**: party, 10 Explores; Merrow Kelp Cake +2; the ship's **diving bell**
  encounter, once a day, when a party ship has a bell: `shipHas` condition). With none left a person drowns (12% of max HP
  each Explore). Breathing by nature: races / pet / companion templates with `"aquatic": true`, or gear with
  `"waterBreathing": true` (the **Pearl of the Deep**). Non-aquatic pets without breath stay above and don't fight.
  Underwater fights give both sides `underwater_fighting` (−50% fire). The status bar shows 🫧 Breath.
- **Act 2, The Coral Throne:** **Below the Reef** (Harrow; the Keepers' Pearl to Queen Ondine; opens the Reef Shelf off
  the Wrackreef, `tw_throne_known`) → **The Sahuagin War** (raiders, tidehunters, the Baron's raid) → **Whispers in the
  Kelp** (Chamberlain Vess; three quest-only rumours, the Old Tide Grotto) → **The Old Tide** (choose: Queen Ondine in the
  Throne Hall, `tw_sided_throne`, or Matriarch Seshra in the grotto, `tw_sided_old_tide`) → **The Tide Turns** (defeat
  Seshra at her altar, or Taliesk the Queen's Champion at the border; bosses Lv 27; `tw_tide_turned`).
- **Zone states** (`gen/tw/zone_states.py` keeps them in one place): `guttering_lantern` → `lantern_burns` →
  `sahuagin_war` (Act 2 until the tide turns) → `throne_held` or `old_tide_rules`. Later states keep the calm crossings.
- **The Coral Throne** (`coral_throne`, starts at −500): Lir the Trader's shop by standing (potions at Friendly,
  Tidecaller's Raiment at Honored, the Merrow Pearl Circlet at Close Ally, the Pearl of the Deep at Champion). The
  **merrow** race (aquatic, 20% frost resistance) unlocks at Champion. Mother Brack sells water-breathing potions after
  Tide Pool Tonics.
- **Places:** the Reef Shelf (Drake the Poacher, the knocking cord), **the Coral Throne** (underwater, explorable, 30
  always-on) with the Throne Hall, the Kelp Gardens, the Black Water Border (daily border fight) and the Old Tide Grotto.
- **Monsters:** Sahuagin and the Merrow Court (11 monsters), 10 mob tables. **One-offs:** Kelp and Coral (weekly), The
  Sahuagin Raid, Song of the Whale Road, Pearls Before Pirates (raid the bed or turn on Drake), A Gift for the Queen (a
  music box from the South Quay). **Gear:** 20 more (82 in the zone).
- **Test:** `tests/coral.test.mjs`.

## The Tidewrack Isles — phase 2b: Lights in the Dark (`content/*/tidewrack_act1*.json`, `tidewrack_lanternfall`, `tidewrack_gallows`)

- **Act 1** (category "Lights in the Dark"; Quartermaster Brisk, Keeper-Warden Harrow, Tobin Marsh): **The Guttering Light**
  (carry the Captains' letter to Lanternfall; opens the skiff charters, `tw_lanternfall_open`) → **Fouled Oil** (four
  casks of clean oil, from quest-only Lanternfall encounters) → **What the Light Holds** (the Keepers' Chronicle and the
  Lantern's empty cradle: the five lights are seals; opens Gallows Key, `tw_gallows_open`) → **Singers on Gallows Key**
  (4 cantors, 4 zealots) → **The Tidecantor** (a path to **the Choir's Grotto**; boss Lv 26, repeatable daily from the
  grotto pool) → **Light the Great Lantern** (deliver the heartstone; `tw_great_lantern_lit`). Act 2 opens with **The
  Captains' Vouch** (`tw_captains_vouch`: ship purchases at Hale's Shipyard).
- **Zone states:** `guttering_lantern` (default: squalls on every crossing, wrecker raids on Lanternfall, the Keepers'
  stores shut) and `lantern_burns` (state rule on `tw_great_lantern_lit`: no squalls, the Lantern's beam, Brannoc's shop).
- **The Lantern Keepers** (`lantern_keepers`): Keeper Brannoc's shop by standing (ward scrolls, oil, Keeper's Vigil gear,
  the epic Beacon Staff at Close Ally), the Beacon House (sanctuary).
- **Places:** Lanternfall Harbour and Gallows Harbour (ports, skiff charters 15–20 gold, 2 TU), **Lanternfall** (30
  always-on) with the Beacon House, the Great Lantern, the Gull Rookery and the Wreckers' Cove; **Gallows Key** (30
  always-on) with the Black Market (Marisol the Fence, Hask the Bounty Broker, Tobin Marsh), the Mutineers' Camp, the
  Slaver Hulk and the Choir's Grotto. Tidewrack Harbour gets the Charter Skiffs.
- **Monsters:** families The Choir Cells, Cliff Beasts and Gallows Outlaws (18 monsters, Lv 19–26), 16 mob tables.
- **One-off quests:** Oil for the Lantern (weekly), Wreckers' Lights, Feathers for the Fletcher, Wanted: Red Hessa (kill or
  spare her: `tw_hessa_spared` for her later companion arc), The Black Market Ledger (Free Captains Friendly), The
  Slaver's Hold, Mutiny on the Gannet (side with the crew or the captain).
- **Gear:** 28 more pieces (62 in the zone so far), levels 5–7.

## The Primal Reach — phase 1: the Breach (`content/*/primal_reach_breach*.json`, `tests/breach.test.mjs`)

**The Breach** (`the_breach`) is a game-wide world event in Isaborne: a tear between worlds opens over the Palace
District and elemental terrors of seven elements (fire, frost, shock, wind, earth, light, dark) pour into the city.
- **When:** the same dates for every player (`"schedule"` trigger): the first opens on game day 4 (1 January 2027,
  16:00 UTC), each lasts 40 game days, and the next opens 103–293 game days after the last one closed.
- **Who sees it:** only parties that have finished at least one Isaborne cycle (record `isaborne_cycles` ≥ 1: counted
  each time the city returns to Fragile Peace; old saves already back at Fragile Peace, or that restored the King,
  are given 1 on load). Everyone else has no encounters, no badge and no notice.
- **In the city:** +10% prices city-wide. Breach fights (threat ×1.25) in the Palace District (all seven elements),
  the Trade District (fire, earth, light), the Docks (frost, dark, wind), the Slums (dark, earth, fire) and the
  Shoreline (wind, shock, frost), plus the city under attack (a carriage, the Magisterium's wards, pilgrims, a guard
  line, a burning stall, a collapsed arcade, frozen moorings, a dark warehouse, shadows in the Slums, looters, a storm
  surge) and residue to gather, each for its faction's reputation.
- **Terrors:** seven families (`pr_cinder_terrors` … `pr_umbral_terrors`), six each at levels 8–28 (a level-28 elite
  Reaver), type Elemental, resisting their own element and weak to its opposite. Each has a 20% chance to drop an
  **Orb** of its element; an elite always drops 2.
- **The Rift:** exploring the Palace District while it runs finds **the Breach** (sub-location) and its room object,
  the Rift. Ten Orbs of one element bind that element: the orbs are spent and its **Breach lord** (boss, level 24–26)
  comes through. Win and it's bound (`breach_bound_<el>`); lose and the orbs are gone. Pyrrhax (fire), Vaskra (frost),
  Kelvorath (shock), Siraal (wind), Grundmaw (earth), Aurex (light), Nyssal (dark): each drops 3–5 of its orbs, a hoard
  roll and, 25% of the time, its epic attunement piece (Crown of the Cinder Tyrant, Rimeheart Aegis, Stormheart Lance,
  Mantle of the Howling Sky, Gauntlets of the Mountain, Dawnforged Halo, Eclipse Fang; gear level 7).
- **Closing it:** all seven bound → `breach_stabilized`, record `breaches_closed`, and the Breach ends for that party.
  The first time also sets `reach_opened` (the way into the Primal Reach, later phases). Each new Breach reopens the
  circles (the flags clear on its start) so the lords can be fought again; the way in stays open.

## The Primal Reach — phase 2: the Reach itself (`content/*/primal_reach.json`, `primal_reach_enc.json`, `tests/primal_reach.test.mjs`)

Zone `primal_reach` (level 26, gear level 7). The way in is the Rift (the Breach sub-location in Isaborne's Palace
District), open once the party has first bound all seven elements (`reach_opened`); the way home is always open.
- **Places:** the **Breachhead** (explorable; the Rift's landing) with the **Riftside Camp** (sanctuary: Mother Gessa's
  food, Tobin Harrow's supplies, Silla Vane who buys and sells Reach oddities) and the **Kindred Waystone** (found by
  exploring: Elder Thessaly and Orrun Emberhand). Seven realms in a ring, 4 Explores apart, each found by exploring its
  neighbour: **Emberdeep Caldera** (fire) → **Stormcrown Heights** (shock) → **the Skyshear** (wind) → **the Rimeveil**
  (frost) → **the Umbral Mire** (dark) → **the Rootstone Wilds** (earth) → **the Sunspire Plateau** (light) → back to the
  Breachhead (Emberdeep and the Sunspire are 2 Explores from it, a small shelf, and 4 back). Each realm has two sub-locations found by exploring, each
  with a room object: the Cinder Forge and Salamander Warrens; the Lightning Orchard and Thunderhead Aerie; the Cloudwalk
  and Howling Gap; the Frozen Choir and Glacier Vaults; the Drowned Lanterns and Eclipse Pools; the Geode Groves and
  Burrow-Halls; the Glass Cloister and Mirror Fields.
- **Encounters:** every explorable area has 30+ always-on encounters (15 common at weight 16, 10+ uncommon at 4, 5+ rare
  at 1): four fights on distinct tables, four gathering spots (mining, herbalism, Ley Draining and one more), a hazard
  challenge of the realm's element (ash, lightning, shear winds, killing cold, smothering dark, stonefall, blinding noon;
  failing leaves a debuff for an hour), two more challenges, a camp, a hunting pack, a ley-wraith fight, Kindred
  travellers and other stories; rares are a cache, the realm's Lord (an elite-led fight on its own table) and three big
  finds.
- **The Kindred of the Confluence** (`kindred_confluence`): the Reach's own people, a racial faction, starting at −1000
  (they came through with the terrors). Helping them in encounters earns standing; Orrun Emberhand sells Ward Draughts
  (one per element: 30% resistance for an hour) at Friendly.
- **Monsters (levels 22–29):** per realm an elementals family and a creatures family (5 each, one elite, the elementals
  resisting their element and weak to its opposite, with Essence Collecting tables per element), plus Reach Wildlife,
  Ley-Wraiths (drain magic) and Court Renegades (deserters from the three expeditions). Tables per realm: elementals,
  creatures, mixed, a hunting pack (with scavengers) and the realm's lords.
- **Materials:** a stone and a plant per realm (Obsidian Glass, Storm-Glass, Skystone, Rime-Iron Ore, Nightstone,
  Rootstone, Mirror-Glass; Emberbloom, Stormthistle, Skysilk, Frostcap, Gloomweed, Rootmoss, Sunpetal), Frost, Earth,
  Light and Dark Essences (fire, storm and gale essences reused), creature parts (salamander scales, thunderbird
  feathers, sky-eel hide, rime-wolf pelts, gloom-hound fangs, burrower carapace, sun-lion manes, prism antlers, ley
  residue) and Court Ciphers (sell-only).
- **The Tides** (`pr_tide_<element>`): seven scheduled events, the same for everyone. Every 5 game days one element is
  ascendant in a fixed cycle (fire, shock, wind, frost, dark, earth, light; 35 days round): its realm gets a surge fight
  (threat ×1.3) and crystallised element to gather; the realm of its opposite is calmer.

## The Primal Reach — phase 3: the court chains, the Seven Thrones and the Unbound (`content/*/primal_reach_story*.json`, `tests/primal_story.test.mjs`)

**Three court chains** (7 quests each; first quest from the faction's Isaborne contact once `reach_opened` and Friendly;
each step raises the other two factions' Suspicion):
- **Notice boards:** the Reach's events (the Tides, the Confluence Storm, the Sevenfeast) have `"noticeConditions"`
  (flag `reach_opened`), so a board next door (Isaborne's) only posts them once the party has opened the way in. The
  Tides share a `"noticeGroup"`: the board posts the tide running now with "Next: …", or just the next one, not all
  seven. Both fields work on any event (events.js `eventNotices`).
- **The Ley Harvest** (Azure Conclave): Magister Selwyn Ash → *Through the Tear* (escort Surveyor Pell; opens the
  **Leyward Observatory** at the Breachhead, Magister Corvin Aldane) → *Reading the Lines* (3 ley readings, Breachhead
  and Emberdeep) → *Anchor the First Line* (hold an anchor in Emberdeep) → *Four Anchors* (Stormcrown, Skyshear,
  Rimeveil, Rootstone; `pr_leyweaver_open`) → *The Kindred Blockade* (Warden Oshe in the Mire: bargain at Kindred
  Neutral, pay 300 gold, or force it for −600 Kindred) → *The Stormcrown Price* (Kelvhara: fight or bargain) → *The
  Heart-Well Survey* (opens the Throne of Storms' way, `pr_way_shock`; `pr_chain_conclave`).
- **Ozius's Banner** (Radiant Order): Prelate Maudra → *The Banner Crosses* (escort Bannerbearer Tomas; opens the
  **Bannerhold**, Knight-Captain Seraphine Hale) → *The Seven Fires* (the Sunspire beacon) → *The Pilgrim Road* (3
  pilgrim groups out of the Mire) → *Heretics at the Waystone* (Brother Caddoc: convert the Kindred −500, send him home
  +300 Kindred/−200 Order, or look away; `pr_templar_open`) → *Relight the Dawn* (beacons in 4 realms) → *The Dawn
  Cloister* (defeat Aurelion) → *The Dawn Road* (`pr_way_light`; `pr_chain_order`).
- **Eyes in the Rift** (Gilded Chamber): Master Orrin Vale → *A Tent of Velvet* (opens the **Velvet Tent**, Cassia Moray)
  → *Letters Home* (3 dispatches lifted from couriers) → *The Stolen Lens* (the Conclave's focus or the Order's relic;
  risk of being caught) → *A Sovereign for Sale* (broker a deal with Umbrael; `pr_riftblade_open`) → *Double Agent*
  (offer Aldane or Hale your services: +40 Suspicion there) → *The Knife in the Mire* (defeat Umbrael) → *The Keys of
  the Heart* (`pr_way_dark`; `pr_chain_chamber`).

**The Seven Thrones** (Elder Thessaly, the Kindred Waystone): *The Waystone's Warning* (after any chain's third quest:
bring one essence of each element; `pr_thrones_known`, and each realm's Throne can be found by exploring) → seven Throne
quests in any order (Ignarok 27, Kelvhara 28, Zephyrine 27, Hrimna 28, Umbrael 29, Tholgrum 28, Aurelion 29). Each
Sovereign can be fought (a boss with its court, threat ×1.3, once a day); Kelvhara (pull the Conclave's anchors,
−400 Conclave), Zephyrine (5 gale essences and 2 Orbs of Wind), Tholgrum (3 TU and 10 Rootstone) and Umbrael (a memory:
Umbrael's Mark for a day) can be bargained with instead. Each Throne passed sets `pr_way_<element>`: the Throne's way
into **the Confluence** (explorable, 30+ encounters: Confluence horrors whose element shifts each blow, servants of the
Unbound, strays from every realm, force storms). Sovereigns drop a Sovereign's Heart and, 18% of the time, their epic.
→ *The Heart-Well* (all seven ways open: find the well) → *The Unbound* (boss 31, with a Sovereign's Aid buff for each
bargain kept). Then an ending at the well, one per cycle, only for chains finished: **the Ley Harvest**, **the Radiant
Dawn**, **the Gilded Concession**, or **the Balance** (Kindred Honored). Each costs the losers standing and Suspicion,
and counts `reach_cycles`. The Unbound drops Force Shards and, 12% of the time, one of two legendaries (The Unmaker;
Heart of the Reach).

**Zone states** (`primal_reach`): the Raw Reach (default) → an ending's state (Ley Harvest: anchor hunts and a daily ley
boon; Radiant Dawn: raging fire and dark, a daily blessing, missionaries; Gilded Concession: prices −10%, a toll, a black
market, smugglers; Balance: Sovereigns' gifts, Kindred festivals, the courts resentful) → **the Unbound Stirs** when the
next Breach opens in Isaborne (force storms in the Confluence; the Throne quests, the Heart-Well, the ways and the
bargains start over; the chains' own ways stay open).

## The Primal Reach — phase 4: people, side stories and gear (`content/*/primal_reach_people.json`, `primal_reach_gear*.json`, `tests/primal_people.test.mjs`)

- **Classes:** Leyweaver (10; Magister Aldane; Conclave Honored + Four Anchors; Ley Tap, random attunements, signature
  **Ley Surge**: spend a stack of every attunement for a blast of each element), Banner Templar (10; Knight-Captain Hale;
  Order Honored + Heretics at the Waystone; Dawn Strike, signature **Banner of the Dawn**), Riftblade (5; Cassia Moray;
  Chamber Honored + A Sovereign for Sale; signature **Step Through**), Confluence Adept (5; Elder Thessaly; Kindred
  Honored; signature **Sevenfold Balance**: a stack of every attunement at battle start), Sealwarden (3; Ellandra Vey;
  the hidden chain).
- **Pets:** Ember Salamander (the Salamander Smiths), Thunderbird Chick (return the Aerie's eggs), Ley-Wisp (Aldane at
  Conclave Close Ally), Sun-Hound (Hale at Order Close Ally), Stone-Strider (a mount for two; Dunn of the Burrows at
  Kindred Friendly). **Companions:** Tavi Sevenfold (the Waystone; free at Kindred Honored after the Waystone's
  Warning), Brother Aldous Venn (the Bannerhold; free at Order Honored), "Wren" (the Velvet Tent, once shielded from
  Cassia for 100 gold after Double Agent; free at Chamber Close Ally). **Recruits:** a Breach survivor (Palace District,
  after Lost in the Breach) and a Kindred wanderer (Breachhead, Kindred Friendly).
- **The Kindred race:** seven bloodlines (Ember, Rime, Storm, Gale, Stone, Dawn, Night), unlocked together at Kindred
  Champion: 3% resistance to every element, 12% to the bloodline's own, and a stack of its attunement each battle.
- **Side chains:** *The Salamander Smiths* (Forge-Mother Skarra, the Cinder Forge; 4 quests; the Forge serves the
  Kindred, the Conclave or the party: a daily forging), *The Frozen Choir* (Cantor Vael and Old Hesk; 4+1 quests; sing
  the old song for a daily buff, dig Hearthvale free for a salvage site, or break the Choir), *The Thunderhead Aerie*
  (Skyward Ama; 4 quests; return the eggs for the chick, or sell them to the Chamber), *The First Survey* (Silla Vane;
  5 quests; the Conclave's secret rift sixty years ago: tell the Conclave, the Order or the Chamber).
- **Hidden chain, The Founder's Seal:** a Cracked Seal-Ring (1% from Confluence horrors and servants) → the
  Magisterium Tower's archive → Ellandra's study (a sealed door) → three sealed stones (Rimeveil, Mire, Sunspire) → the
  Founder's Seal under the Confluence → the Warden of the Seal (boss 30) → free Ellandra or take her place (three days
  Sealbound); either way **Ellandra's Seal** (legendary) and the Sealwarden class.
- **Rare bosses:** Old Cinderback (27; find the Slag-Crusted Eggshell in Emberdeep, then bank the Forge Vent with five
  salamander scales), the Rime Wyrm (28; hear the ice sing in the Rimeveil, then break the Vault wall with an Orb of
  Frost), the Chimera of the Confluence (29; after the Unbound first falls, pour an essence of each element into the
  Heart-Well).
- **24 one-off quests**, three during the Breach (Cinders in the Bakery, The Magisterium Bell, Lost in the Breach),
  the rest across the Reach and its camps, five reaching other zones' people (Smith Kesh in the Hellscar, Keeper
  Brannoc in the Tidewrack, Crystalcutter Vimble in the Underdeep, Odalric Venn of the Steppe, the Isaborne contacts).
- **Events:** the Confluence Storm (random, 3 days, after the Unbound first falls: horrors on every road, a rare
  Chimera-spawn) and the Kindred Sevenfeast (Hearthmoon, 3 days at the Waystone: feast, games and bouts).
- **Gear (117 pieces at gear level 6–8):** 84 realm pieces (12 per realm, resisting its element), four sets
  (Leyweaver's Regalia, Dawnbanner Panoply, Riftwalker's Leathers, the Kindred's Sevenfold Raiment), the 7 Breach and
  7 Sovereign epics, three Champion epics (Leymaster's Focus, the Banner of Ozius, the Gilded Charter), the Seventh
  Orb, and three legendaries (The Unmaker, Heart of the Reach, Ellandra's Seal). Sources: realm drop tables
  (`pr_gear_<realm>`, from each realm's elites), `pr_zone_gear` and `pr_zone_patterns`, shops (Tobin, Silla, Orrun,
  Dunn, the faction camps by standing), patterns, and quests. Ward Draught recipes (alchemy) from Orrun.
- **Isaborne tie-in:** while Isaborne is ruled by a court faction (the Gilded Throne, the Azure Regency, the Radiant
  Theocracy), that faction's camp at the Breachhead sells extra supplies.
- **Achievements (29) and talents (10):** the Breach, the realms, each chain, the Thrones, the Unbound, each ending,
  each rare and hidden boss, kill counts, standing; titles *Breachwarden* and *of the Seven Thrones*. Talents: one per
  element, Riftwalker, Ley-Touched, Balanced.

## Ships, Sailing and errand mishaps — Tidewrack phase 2a (`src/engine/ships.js`, `src/engine/mishaps.js`)

- **Content kinds:** `content/ships/` (hulls: `speed`, `durability`, `slots` of deck / hold / below, `crew`, `crewOnly`,
  `sailing`, `guns`, `cargo`, `builtIn`, `price`, `kit`, `conditions`), `content/shipUpgrades/` (`fits`, `tiers`: each with
  `price`, `kit` and effects `speed`, `durability`, `guns`, `cargo`, `nets`, `crane`, `quarters`, `bell`, `luck`, `evasion`;
  a higher tier replaces the lower), `content/shipCrews/` (`perHand`, `quarters`, `quality`, `speed`, `desert`,
  `wrongPort`, `raid`, `risk`, `conditions`). Wages = perHand × hands, kept within **50–250 gold a voyage**.
- **Location fields:** `port` `{ x, y, name, crews, sanctuary?, captors?, conditions?, ownShipOnly? }` (a harbour ships
  can sail to once visited: the Isaborne Docks' South Quay, Saltfang Landing, Tidewrack Harbour), `shipyard`
  `{ port, hulls, upgrades }` (buy or launch hulls, fit upgrades, cheaper repairs), `raisesShips` `{ port, base,
  conditions }` (raising a sunk ship: base × times raised + 1), `voyage: true` (the open sea), `hideout: true`.
- **Owning ships:** Ships stays out of the menu until the party owns a ship (or has someone stranded or held captive at
  sea); before that, a shipyard shows a **⚓ Shipyard** button on the story screen to buy the first one. Menu → ⛵ Ships lists each ship (christened and renamed freely), where she is (she stays at the port
  she last reached), her stats, crew, fittings, repairs (2 gold a point, 25% off at her shipyard) and Set sail. Hulls:
  Sloop (2,000; buy or craft; no crew; the first ship), Cutter (craft only, pattern after 50 crossings), Brigantine
  (6,000; buy or craft; Free Captains Honored), Galleon (15,000; buy or craft; Close Ally), Black Wind Xebec (20,000; buy
  only; Champion and the Seventh Chair). Purchases need the Captains' vouch (`tw_captains_vouch`, Act 2). Upgrade tiers
  cost 800 / 1,600 / 2,600: a sloop with two tier-3 fittings is 12,000 gold in all. Every hull kit and fitting has a
  Carpentry / Tailoring / Blacksmithing pattern at Hale's Shipyard (new sub-location of Port Tidewrack).
- **Sailing** (new passive skill, Sailing Master Teague at Tidewrack Harbour): the hull's captain requirement; in ship
  combat +5% boarding, +4% escape, +5% broadside damage and +3 repair a level; −2% risk on ship errands a level.
- **Voyages:** Set sail pays the crew and moves the party onto **At Sea: Under Your Own Sail** (`tw_open_sea`, 35 encounters):
  the destination and the port of departure are each ⌈distance ÷ speed⌉ Explores away. Press-ganged crews may put in at
  the wrong port, or desert on arrival. `state.shipCrossings` counts crossings.
- **Ship combat** (encounter type `shipBattle`, `"enemy": { name, icon, hull, guns, speed, boards, board, sinkEffects }`):
  each round Broadside / Close and board / Run for it / Patch the hull / Leave it to the captain (auto). Ends with a
  boarding fight (the `board` battle encounter: prize cargo), the enemy sunk (`sinkEffects`), an escape, or the party's
  ship sunk (the party washes ashore at the nearer port). Effects `shipAction`, `shipDamage`, `shipRepair`, `giveShip`;
  conditions `onVoyage`, `ownsShip`, `notOwnsShip`, `shipCrossings`.
- **Ship errands** (errand type `voyage`: a trading, fishing (nets) or salvage (crane) run to a known port and back with
  the PC as captain): 2 × legs + 2 TU of time, crew wages up front, payoff 100–700 gold in value by cargo and distance
  (fish and salvage bring part of it as goods from `tw_fishing_haul` / `tw_salvage_haul`). Risk 18% − 2% a Sailing level +
  crew risk − figurehead luck. A mishap damages her, sinks her (the captain is **stranded**), sees the crew desert (ship
  and captain left at another port) or lets pirates board (the captain may be **kidnapped**).
- **Mishaps** (`mishaps.js`): a stranded PC (`pc.stranded`) waits at the port's sanctuary (or the dock) and is picked up
  there (Party panel or Ships panel). A failed errand through hostile humanoid ground, or a Hated faction's, has a 12%
  chance to end with the PC **captive** (`pc.captive`): a way opens from that place to **The Captors' Hideout**, where
  the `rescue` encounter fights the captors' mob table and frees them into the party.
- **Test:** `tests/ships.test.mjs`.

## Copper smithing and crafting pattern drops

- **Forge** (room object in Dagny's smithy encounter `village_trainer_dagny`; encounters can now list `"objects"`, shown
  while that scene is open, and leaving the object goes back to it): **Smelt copper ore (1 TU, up to 10)** turns up to 10
  Copper Ore into **Copper Bars** (effect `{ "type": "convertItems", "from", "to", "max", "fromCount"?, "toCount"? }`).
  Choices can cost TU: `"tu": 1` (paid by the party leader).
- **Blacksmithing patterns** (copper bars plus wolf pelts / sinew, metal armor):

| Pattern | Rarity | Level | Makes | Needs |
|---|---|---|---|---|
| Copper Chain Coif | common | 1 | head | 3 bars, 1 pelt (opt. sinew: Sturdy) |
| Copper Plate Gauntlets | common | 1 | arms | 3 bars, 1 pelt |
| Copper Chainmail Shirt | uncommon | 2 | chest | 6 bars, 2 pelts, 1 sinew (opt. sinew: Sturdy) |
| Copper Plate Greaves | uncommon | 2 | legs | 5 bars, 1 pelt, 1 sinew |
| Copper Breastplate | epic | 4 | chest | 10 bars, 2 pelts, 2 sinew, 3 bone fragments (opt. 2 sinew: of the Bear) |

- **Pattern loot tables**: `patterns_common`, `patterns_uncommon`, `patterns_rare`, `patterns_epic` hold every crafting
  pattern/recipe of that rarity (all skills; add new ones to the right table). `crafting_patterns` rolls them 8 / 4 / 2 / 1
  and drops from **Humanoids** (mob type `"extraLoot"`, 4% per kill).

## Editor: References

The bottom of every editor lists **References**: the other content that points at this entry and how (e.g. "Herb:
Herb patch · entry 1", "Cleansing the Grove: Father Komen · offers quests"), each linking to that entry's editor. It's
built from the content checker's reference checks (`validate(db, { onRef })`, `src/admin/references.js`), so it knows
what kind each reference is (an item and a quest with the same id aren't mixed up). Delete warns with the same list.

## Room objects

Inanimate things in a place that the party can interact with (content kind `objects`, `content/objects/*.json`; editor:
**Room object**). A location lists them in `"objects": ["job_postings_board"]`. They show in the sidebar like a creature
but with no level or stats, and a **🖐️ Interact** button (clicking the card shows the description). Interacting shows
their `text` (or description), their `choices` (story-style: `label`, `text`, `effects`, `conditions`, `next`; a Leave
button is always added) and a **📜 Quests** button for what they offer:

- `"offersQuests": [...]`: always offered, like an NPC's.
- `"dailyQuests": { "quests": [...], "count": 2 }`: each day `count` of the pool, picked at random. The picks stay the
  same all day and differ between characters (each save has a `seed`). Make those quests `"repeatable": "daily"`.
- Quests from an object are turned in to an NPC whose `completesQuests` lists them. `"conditions"` hides an object.

In the sidebar, NPCs and room objects show small markers: **! Quest(s) Offered** (something to accept), **? Finish
Quest(s)** (a quest ready to turn in to them), **🎓 Trains …** (classes they can train you in now) **📚 Teaches Skills** and **🛒 Wares for Sale** (a shopkeeper with something to sell).

**Job Postings Board** (Guild Hall): two of ten daily guild errands, all turned in to **Guild Captain Garrett**
(`content/quests/guild_errands.json`; 10–20 gold, 3–5 XP, +50 Greenwood Village each):
Pelts for the Quartermaster (3 wolf pelts), Infirmary Herbs (5 herbs), Ore for the Forge (3 copper ore), Vermin Control
(kill 4 vermin), Watch Tower Supply Run (carry a Supply Satchel, usable only at the Watch Tower), Fae Dust for the
Archivist (2 fae dust), Beast Patrol (kill 5 beasts), Restless Dead (kill 4 undead; only once you've visited the
Woodland Cemetery), Resin for the Torches (4 Amber Resin, a new crafting material tapped with Lumberjacking at the
Woodcutters' Camp, or bought from Foreman Ashgrove) and Whetstones for the Woodcutters (carry a Bundle of Whetstones,
usable only at the Woodcutters' Camp; taking the job opens the path there).

**Woodcutters' Camp** (`woodcutters_camp`, Greenwood, found by exploring the forest): Foreman Ashgrove, and a
Lumberjacking gathering point (`woodcutters_timber`: amber resin and living wood).

## The Greenwood brought up to the zone guide

The original Greenwood (level 1) now meets the zone construction guide. None of this needs an unlock.

- **Five explorable areas, 30+ always-on encounters each:** the Greenwood Forest, Greenwood Village, the Training Ground,
  Thornfang's Cave and, newly explorable, the **Woodland Cemetery**. Each list has 15 common (weight 16), 10 uncommon
  (weight 4) and 5 rare (weight 1) encounters; the Cemetery has 18 common. The new ones (86 of them) are in
  `content/encounters/greenwood_fill.json`: wasp nests, footpads, a fae wedding, Grandmother Oak, the village well, Holt's
  masterclass, Fezzin's private stash, the Dead Watch, the Knight's Tomb and more. Rare ones pay 25–50 gold or a rare roll,
  common ones a little gold, a buff or a common item. No two always-on fights in one area roll the same monster table.
- **Story weights:** the conditional quest, state and event encounters in these areas were scaled up to match (about 2× the
  always-on average), and so were the Greenwood zone states' encounter rows (×4).
- **The Woodland Cemetery** has no arrival battle any more (A Ghastly Surprise finishes on the first fight won there). Its room
  objects (the Oldest Graves, and the event and Grey Blight objects) moved to a new non-explorable sub-location, **the Old
  Chapel** (`cemetery_old_chapel`).
- **Five more one-off quests** (`content/quests/greenwood_fill.json`): Timber for the Footbridge (Osric, 4 Ash Logs),
  The Runaway Recruit (Sergeant Holt, find Piers in the Forest), Mara's Late Cart (Mara, a story challenge on the forest
  road), Names for the Nameless (Gurrin, three nameless graves in the Cemetery) and Wolves at the Woodpile (Foreman
  Ashgrove, 3 wolves).
- The Faire wrestling bout no longer narrates in the second person.

## Greenwood: The Wild Hunt (expansion, level 6)

The Greenwood's first expansion (proposal: the "Greenwood expansion proposal" doc). It is aimed at level 6 parties, five
levels above the original Greenwood, and leaves all the level 1 content as it was. Content files: `monsters/wild_hunt.json`,
`encounters/wild_hunt.json`, `quests/wild_hunt.json`, `npcs/wild_hunt.json`, `locations/wild_hunt.json` (plus the Wild Hunt
families in `monsterFamilies/core.json` and tables in `mobTables/core.json`).

**The lead-in, The Hunter's Moon** (no party-level gate: its giver sits in a level 6 zone):
1. **The Huntswarden's Dream:** Old Fenwick (`huntswarden_fenwick`, the Millwheel Inn, Derrick's Mill) sends the party to
   Tobin. Tobin's quest scene (`gw_v_tobin_hunt`, Greenwood Village, `"pacing": "immediate"`) turns it in.
2. **Tracks Too Large** (Tobin): a 2-success story challenge in the Forest (`gw_hunt_tracks_ch`).
3. **Ask the Wizard** (`gw_hunt_ezroth`, from Tobin, turned in to Ezroth; no goals): carries the news to Ezroth, so the chain
   never leaves the quest log. Not offered to saves that already took the next step.
4. **What the Stone Remembers** (Ezroth): a 3-success challenge at the Singing Stone (`gw_hunt_stone_ch`).
5. **The Road Under the Leaves** (Ezroth): find the **Old Hunt Road** (`forest_path_old_hunt_road`), win the waystone vigil
   (`ohr_waystone_vigil`, the Wild Hunt's outriders) and report to **Huntswarden Fenwick** at the **Huntsman's Lodge**. This
   sets `gw_hunt_unlocked`, which opens the expansion's encounters in the old areas; old Fenwick leaves the inn.

**New places:** the **Old Hunt Road** (`old_hunt_road`, explorable, 30 always-on encounters at 16/4/1, no two fights on the
same table, old-growth timber and deep-forest foraging) and the **Huntsman's Lodge** (`huntsmans_lodge`, a sanctuary:
Fenwick teaches Tracking and Animal Handling; Hester Vane sells spears, bows, hides and charms). A Lodge hunter on the Road
(`ohr_lodge_hunter`) can join the party as a recruit.

**In the old areas** (behind `gw_hunt_unlocked`): 6 encounters in the Forest, 5 in the Village, 5 at the Training Ground and
5 in the Woodland Cemetery: stray pale hounds, chalked doors, Company surveyors, Holt's spear lines, antler-crowned dead and
Thornfang barrow-diggers.

**Monsters (levels 5–8, six families):** the Wild Hunt (Pale Hound, Hunt Mastiff, Hunt Outrider, Horn-Caller, elite
Huntsman of the Hunt), Deep-Wood Beasts (Giant Elk, Old-Wood Stag, Black Boar, Deep-Wood Lynx, elite Elk King), Barrow
Dead, Hollowmere Fen creatures, Company Dam Crews and Slate's Grave-Robbers; tables `gw_wild_hunt`, `gw_hunt_hounds`,
`gw_deepwood_beasts`, `gw_barrow_dead`, `gw_barrow_robbers`, `gw_fen_creatures`, `gw_fen_waters`, `gw_dam_crews`. The
Greenwood's existing tables already reach level 8 or more (wolf_pack, boar_sounder, restless_dead, thornfang_gang and the
rest), so the old areas have level 6 foes without any change to what a level 1 party meets.

**Hollowmere (phase 3).** Found from the Old Hunt Road (`ohr_path_hollowmere`). **Hollowmere** (`hollowmere`, explorable,
30 always-on at 16/4/1, fishing and fen herbs; entering sets `gw_seen_hollowmere`) and **Stiltwick** (`stiltwick`, the
Reedfolk's stilt village, a sanctuary: Elder Maudlin Reed teaches Survival and Fishing, Corwen Ash trades; the **Deep Pool**
room object). Surveyor Thatcher of the Company stands at the Woodcutters' Camp once the expansion is open.
- **The Drowning Question** (main storyline, medium to difficult): Strangers at Stiltwick (help three Reedfolk) → Thatcher's
  Survey (a 3-success challenge walking the drainage line) → The Mere-Wife's Price (a 4-success Difficult trial on her
  island, then the hag coven at 1.5× threat) → **Dam or Flood** (`hm_dam_choice`, only while the Greenwood is in the Quiet
  Wood or Regrowing): break the dam with the mere-wife (a 2× threat fight with the dam crews) or tell Stiltwick to move (a
  4-success challenge with Extreme checks). Either way sets `gw_reed_oath`, needed for the finale.
- **Zone states** (new, marked `"expansion": "The Wild Hunt"`): **The Drowned Wood** (dam broken: the fen spreads into the
  Forest, prices +10%) and **The Drained Mere** (dam finished: mudflats and peat crews, the wisps, eel trade and Corwen gone,
  prices −5%). Each returns to the Quiet Wood after 10 game days, or sooner through Maudlin Reed. They can only start from
  the Quiet Wood or Regrowing, and hide nothing a level 1 quest needs.
- **One-offs:** Eel Traps and Will-o'-Wisp Lantern (Corwen; the lantern is the **Wisp Lantern** pet), The Peat-Cutter's Boots
  (Thatcher), The Mere's Song (Hedda in the Village, gathered on Hollowmere while the mere-wife sings; a scene in the Village
  brings her to the party once they've been to Hollowmere) and An Otter's Debt (Maudlin; the **Fen Otter** pet).
- **Rare boss Mother Reedfang:** a rare Hollowmere find gives a **Golden Eel**; thrown into the Deep Pool it calls her.

**The Antler Barrows (phase 4).** A two-stage dungeon off the Old Hunt Road, each stage an explorable area with 15
always-on encounters (7 common, 5 uncommon, 3 rare): **the Barrow Halls** (`barrow_halls`, opened by The Barrow Door's
`openPath`) and **the Kingmound** (`kingmound`, found from the Halls once The Barrow Halls is done), with **the Warden's
Niche** (`kingmound_niche`: Barrow Warden Oswy, the Empty Bier).
- **The Barrow Kings** (main storyline, Gurrin): Diggers by Night (a fight with Slate's diggers in the Woodland Cemetery
  drops the Barrow Map) → The Barrow Door (a challenge on the Old Hunt Road) → The Barrow Halls (Slate's dig, an
  immediate scene: fight Slate (boss, 1.5× threat), take his crew in for Holt (a 3-success Difficult challenge; failing
  it starts the fight) or let them run for a share) → The Kingmound (the King's keeper and riders at 2× threat; gives
  **The Antlered King's Horn** and `gw_hunting_horn`, needed for the finale).
- **Grave Goods** (side chain, Barrow Warden Oswy): three sacks in the Halls, three niches in the Kingmound, and the last
  thief in the Woodland Cemetery (1.5× threat). It unlocks the **Barrow Warden** class (Oswy trains it: Hold the Line,
  +CON/HP, 15% dark resistance, Shield Wall, +10% light damage, a Taunt signature).
- **Antler and Iron** (Dagny, through a scene in the Village): 2 Giant Elk Antlers (the elk's new drop), 3 Barrow Iron (the
  Barrows) and a Heartwood Core make the **Hunter's Long Spear**.
- **One-offs:** Grave Rubbings (Gurrin) and Thieves' Cache (Fenwick), both in the Barrow Halls.
- **Rare boss the Barrow Thane:** a rare find in the Halls gives **the Thane's Signet**; placed on the Empty Bier, it wakes him.

**The finale and the rest (phases 5 and 6).**
- **The Antlered King** (main storyline, Fenwick; needs `gw_reed_oath` and `gw_hunting_horn`): The Waystones (a 7-step
  challenge, 5 successes, Difficult to Extreme) → Ride Before the Hunt (the vanguard at 2× threat) → The Antlered King
  (an 8-step challenge, 6 successes before 3 setbacks, Difficult to Heroic, chaining straight into the boss fight at 1.5×
  threat) → **The Horn's Choice** (`ohr_ak_horn_choice`, immediate): blow the Horn to bind the Hunt (no state change,
  `gw_hunt_bound`) or keep it (`gw_horn_kept`, only from the Quiet Wood or Regrowing) and the Greenwood enters **The
  Hunter's Moon** (new state, `"expansion": "The Wild Hunt"`: night hunts on the Road and in the Forest, the village's
  tithe, prices +5%). The **Last Waystone** at the Lodge binds or calls the Hunt again whenever its master likes.
- **The Lodge's Ledger** (Fenwick): trail-signs on the Road, the lost hunters' last camp in Hollowmere and Corran, a
  huntsman of the Hunt (1.5× threat). It unlocks the **Huntmaster** class (Fenwick trains it: Hunter's Mark, +PER/AGI,
  Old Lodge Lore (−5 Story Challenge difficulty), Snare Trap, hit and crit, and a Run Down signature with another −5).
- **Thorns Against Antlers** (the Thorn Envoy at the Mushroom Circle): thorn-gifts at three rose wards, the Hunt-ward
  (a 3-success challenge) and the duel of courts; Briar Court reputation and a Thornknot Charm.
- **The Ley Wound** (Ezroth): measure three waystones, 3 Ley Crystals, the star's trail, then heal the wound (a 4-success
  challenge) or seal it (storm spirits at 1.5× threat); unlocks the Ley-Sight talent.
- **One-offs:** The Missing Herd (Hester Vane), Marked Doors (Father Komen, through a Village scene), Spear Lines
  (Sergeant Holt, a Training Ground scene), Lost on the Road, Ironjaw's Trail and A Pup Left Behind (the **Hunt Pup**
  pet) (Fenwick) and The Broken Horn (Gurrin).
- **Rare and hidden bosses:** **Old Ironjaw** (Ironjaw's Trail opens his wallow, `ironjaws_wallow`; Truffle Bait used
  there calls him; Hester sells more bait) and the hidden **First Huntsman** (five Broken Rider's Horns, each a once-ever
  rare find on the Road, in Hollowmere, the Barrow Halls, the Kingmound and the Forest, sounded at the Last Waystone).
- **Achievements and talents:** 20 achievements in `achievements/wild_hunt.json` (marked with the expansion) and six
  talents (Hunter's Mark, Fen-Footed, Barrow-Blessed, Ley-Sight, Horn of the Hunt, Legend of the Wild Hunt).

**Events and the hidden quest line (The Wild Hunt).**
- **Three events** (`events/wild_hunt.json`, marked with the expansion):
  - **The Hunt in Full Cry:** a 3% daily chance once the Lodge is open (never once the Hunt is bound, nor during the
    Hunter's Moon), 3 days, 20 days' cooldown, prices +5%: the whole Hunt on the Road (1.5× threat, rich spoils),
    trampled camps, hoofbeats in the Forest by day, barred doors in the Village.
  - **The Flood-Tide:** a wet Seedtide or Blossomrun (like the Wolf Winter's weather trigger), 7 days, for parties who
    have seen Hollowmere, never on a drained mere: the eel run, high water, the old drowned, the mere-wife riding the current.
  - **The Barrow Wake:** five days in Mistwane once the Barrow Door is open: the dead's procession (1.5× threat) and feast
    tables in the Barrow Halls, the King's court and his queens' dance in the Kingmound, lanterns on the Woodland
    Cemetery's graves.
- **The hidden quest line, The Riderless Mare:** the **Bridle of Mist** (`gw_mist_bridle`, `startsQuest`) is a rare drop
  from the Hunt's outriders (2%) and huntsmen (5%), and never drops again once the mare is tamed or while one is carried.
  Having it starts **A Bridle of Mist** (find the riderless grey mare on the Old Hunt Road at night), which starts
  **Gentling the Mist-Mare** (cut three moon-reeds on Hollowmere at night, then a 7-step, 5-success challenge on the Road
  at night). Both complete by themselves (`autoComplete`). The reward is unique: **the Mist-Mare's Bridle** (epic trinket:
  +2 AGI, +3% dodge, +5% Explore counts twice, −3 Story Challenge difficulty), and the achievement The Riderless Mare.

## Late-game Greenwood: the city's storylines reach the forest

Three forest encounters only appear once the party has **discovered all four city districts** (Palace, Docks, Slums
and Trade) **and** the matching city storyline has started:
- **The Body Road** (Necromancer started): a corpse cart leaves the city at dusk.
  - *Follow it* (a stealth Story Challenge): success leads to a bone circle guarded by the dead; failure to the Corpse
    Carter's ambush.
  - *Stop him*: fight the Corpse Carter (a new elite) and two risen corpses.
  - *Let him pass*: risen wanderers turn up in the forest until you put them down.
  - Either fight gives a new Necromancer clue pointing at the crowned skull (the Hollow Crown). Happens once.
- **Tribute Day** (Nestor's Bandits known; Soldays only): the Thornfang's monthly tribute wagon, with one of Nestor's
  enforcers.
  - *Ambush it*: gold and the Tribute Ledger. The ledger starts The Tribute Ledger quest, which can be turned in to
    any of three people, each with its own ending (`turnIns`):
    - **Watch Captain Brannock:** +250 City Guard reputation, 30 gold, and Nestor's Suspicion +20.
    - **The Dice Man** (sells it back to Nestor): 80 gold and Nestor's protection, so the bridge toll, the anarchy
      checkpoint and the Sunward Road smugglers leave the party alone for 4 game days (timer `nestor_protection`), but
      Nestor's Suspicion +15.
    - **Mother Brindle:** a Necromancer clue (`clue_tribute_ledger`): the crowned skull takes a tenth of the tribute.
  - *Escort it*: Nestor and Thornfang reputation up, City Guard down.
  - *Tip off the Guard*: you learn the West Gate captain is in Nestor's pay (flag `west_gate_captain_bought`, for
    later).
- **The Singing Stone** (Brine Choir started, not yet defeated): a cult stone carrying the Drowned Father's hymn up the
  forest stream. It has two versions: a stream below 50 Tide, a salt shrine with a tougher fight at 50+.
  - *Smash it*: Tide −15, an Omen, and it's gone for good.
  - *Study the song* (Story Challenge): learn the counter-verse (flag `brine_song_learned`, plus an Omen). On Drowned
    Night you then face `docks_drowned_night_countersung`, the same battle with a smaller tide of enemies (threat bonus
    1 instead of 3).

New content: monster `corpse_carter`, item `tribute_ledger`, quest `tribute_ledger_report`. Battle encounters can't use
`"first"` without a `"table"`, so a fixed lineup lists its leader in `"monsters"`.

## Forest spirits (Greenwood Forest)

`forest_spirits` is a battle in the Greenwood Forest (common, weight 16) built from the `fey_folk` table. The treants below now come with the Strangling Briars fight (`living_plants`), so no two always-on Forest fights share a table. Its monsters:

| Monster | Race / mob type | Level | Notes |
|---|---|---|---|
| Pixie Trickster | Pixie / Fae | 1 | Starts Flying (only ranged attacks reach it until it Dives); Bewildering Dust (light damage + Dazed); flees at 30% HP |
| Will-o'-Wisp | Wisp / Fae | 2 | Light damage; Searing Glimmer spell (MP) |
| Dryad Thornweaver | Dryad / Fae | 2 | Support: Verdant Renewal heals allies, Entangling Roots (earth damage + Entangled) |
| Sapling Treant | Treant / Plant | 1 | Tough bruiser |
| Elder Treant | Treant / Plant | 4, elite | Bowl Over, Brace; 40% Heartwood Core. Costs 8 threat, so it only joins stronger parties |

- **Fae** is a new mob type: +25% light and wind resistance, −25% dark. 60% chance of Glimmering Fae Dust;
  **Essence collecting** draws dust or a rare Fae Essence. Treants are Plants (fire burns them, poison barely does)
  and always drop Living Wood (sometimes herbs).
- New: cards `bewildering_dust`, `searing_glimmer`, `entangling_roots`, `verdant_renewal`; buff `entangled`;
  items `fae_dust`, `fae_essence`, `living_wood`, `heartwood_core`; loot tables `fae_remnants`, `fae_essences`,
  `treant_remnants`, `heartwood`. Monsters are in `content/monsters/forest_spirits.json`.

## Strangers (random people who can join)

A story encounter with `"stranger": true` rolls a random playable race, gender and name when it starts
(src/engine/strangers.js; narrow it with `"stranger": { "races": ["human", "elf"], "genders": ["female"] }`). Its text and
its choices' labels and text can use `{name}`, `{race}`, `{Race}`, `{they}`, `{them}`, `{their}`, `{theirs}`, `{They}`,
`{Their}` and `{man}` (man / woman / person). Strangers are male or female, or have no gender if their race is `"genderless": true` (they/them, "person"). The effect `{ "type": "recruitStranger", "level": 0 }` makes them a new party
member at that level. The encounters it leads into (a choice's or a challenge's `"next"`, any depth) name the same
stranger: their text, choices and every line logged while that scene lasts, including a Story Challenge's step outcomes
(`state.sceneStranger`, cleared when the scene ends). `a {race}` becomes "an" before a vowel ("an elf"), and `{they}'re`
becomes "he's" / "she's" for a gendered stranger. Names come from the race's own `"names": { "male": [...], "female": [...], "any": [...] }` if it has
them, otherwise a default list; a name already in the party is avoided.

- **Bound Prisoner** (`cave_bound_prisoner`, Thornfang Cave): happens once, only while Disliked or worse with the Thornfangs.
  Untying the prisoner adds them as a level 0 PC.
- **A Green Recruit** (`guild_green_recruit`): Guildmaster Halvard offers it once the party has finished 3 Guild contracts.
  Bring a Rusty Sword and 25 gold, and win a sparring bout at the Training Ground; turn it in to Big Mags at the Sword &
  Stein, where the recruit is waiting (`guild_recruit_waiting`): take them on, or find them another company (+100 Guild rep).
- **Survivor of the Drowned Grotto** (`caves_grotto_survivor`, Sea Caves): once the Weed Curtain has been found, at most once a
  day until rescued. A Story Challenge against the rising water (STR, CHA, PER, CON); failing leaves the party hurt and
  Soaked, and the survivor can be tried for again another day.
- **A Debt at the Encampment** (`encampment_refugee_debt`): Hizard offers it after his three tests and the fever cure. Nestor's
  collectors turn up at the Encampment: pay 80 gold, talk the debt down (needs `nestor_contact`; a CHA/INT/WIS challenge
  that turns into the fight if it fails), or run them off (two enforcers). Hizard then brings the refugee to join.

Any of these can only recruit once. Strangers who follow on from a stranger scene (a choice's `next`, a challenge's `next`)
can still be recruited there. A quest's rewards can start an encounter (`startEncounter`): the turn-in talk closes and it
begins straight away. A `gather` goal for gear counts the pieces in the bag (`rusty_sword#3`) and hands over the plainest.

## Isaborne (the capital)

The Isaborne zone (`content/locations/isaborne.json`, `content/encounters/isaborne.json`). Exploring the Greenwood Forest can find the
road to the **Isaborne West Gate** (3 Explores away), a non-explorable gatehouse with travel always open to the forest and the
**Palace District**. The four districts are explorable and sit in a ring: Palace – Docks – Slums – Trade District – Palace. Each
district's Explore table has two discovery (path) encounters, one for each neighbour (1 Explore away). Palace and Slums, and
Docks and Trade District, are never directly connected. The Palace District always connects back to the West Gate. Note that
Into the Woods (`stayInZone: greenwood`) fails if you take Ottilie to Isaborne.

## Staged encounters (example: the Stray Hound)

An encounter that develops over several visits is a few encounters gated by **flags**: each stage's choices set a flag, and
each stage's `"conditions"` (on the encounter itself) say which flags it needs. Only one stage can turn up at a time.

The Training Ground's **Stray Hound** works this way, and introduces quests:
1. `stray_hound_skittish` (no flags): it's ready to bolt. *Crouch down and hold still* (or toss it a Rat Tail, if you have
   one) sets `stray_hound_met`; *Shoo it away* changes nothing.
2. `stray_hound_wary` (`stray_hound_met`): it watches from a distance. *Offer it a rat tail* (only shown if you have one)
   sets `stray_hound_fed`; *Sit quietly* hints that it's hungry.
3. `stray_hound_friendly` (`stray_hound_fed`): the **Stray Hound** NPC comes up to you and offers the quest **A Hound's
   Trust**: bring it 5 Rat Tails. Handing them in gives the **Hound** pet (race Dog), a little XP, and sets
   `stray_hound_adopted`, which ends all three stages.

## Challenge battles (training bouts, arenas, PvP)

A battle encounter with `"challenge": true` plays like any other fight, but when it ends **everyone is put back exactly as
they were before it started**: HP, MP, buffs and debuffs, and nobody who fell is Dead (companions, pets, escorts and summoned
creatures included). It's meant for training bouts, and later for arena matches against NPC teams and PvP.

- **Still applies:** XP for the opponents defeated, and the encounter's `"onVictory"` or `"onDefeat"` effects (prizes, story).
- **Doesn't apply:** loot, quest kills, kill reputation, skinning remains, gear wear, and being sent Home after a loss.
  Items used during the match stay used.
- **NPC opponents:** any battle encounter can list `"npcs": ["drill_instructor"]` to fight NPCs (alone or with monsters).
- `"onDefeat"` also works on ordinary battles (applied before the party wakes up at Home).
- **The Dead fight too:** party members (and pets) who are Dead are revived at full HP for the match, and are Dead again
  once it's over.
- **Nobody runs:** a match isn't to the death, so leaving the battle is greyed out (Withdraw can still step out of melee),
  and flee behaviors (`fleeBelowHp`, old `"ai": { "fleeBelow" }`) are ignored on both sides.

The example is the Training Ground's **Sparring Match**: the Drill Instructor offers a bout, and accepting it goes to the
`sparring_bout` challenge battle:
```json
{ "id": "sparring_bout", "type": "battle", "challenge": true, "npcs": ["drill_instructor"],
  "onVictory": [{ "type": "text", "text": "…" }], "onDefeat": [{ "type": "text", "text": "…" }] }
```

## Time units and resting

**Each player character has their own time units (TU).** Each earns **1 TU per real-world hour**, up to **24**.
- Time doesn't bank while full; the clock restarts once some are spent.
- A new character starts at 24 (set `"startingTu"` in `game.json` to change it).
- Each character's **⏳ TU** (and when the next one arrives) shows on their page and on the Skills tab.
- Older saves had party-wide TU; it moves onto the player.

**Resting:**
- **💤 Rest** next to Explore rests the whole party: it costs **2 TU from each character** (all must have it) and fully
  heals everyone, escorted NPCs and companions included. A camp spot encounter's "Make camp" is the cheaper rest (1 TU).

**TU are never taken by surprise.** TU will be something players can buy more of, so content must not drain them
without warning:
- An encounter or object choice that costs time says so with `"tu": N` on the choice. The button shows the cost
  ("Make camp · 1 TU"), the leader pays it up front, and the choice is refused when they don't have enough.
  Don't write "(1 TU)" in the label: the button adds it.
- Hazards (rockfalls, mazes, tides, getting lost) cost HP, items, buffs or a fight, never TU.
- The old `spendTu` effect is refused by the validator anywhere in content. (In the Dec 2026 review, 407 choices that
  quietly spent TU got an up-front `"tu"` cost and 56 hidden losses in hazards and outcomes were removed.)
- Each character can also **rest alone** from their character page, using the Rest button by their TU. That heals only them.
- In a location marked **Sanctuary** (a checkbox in the location editor, or `"sanctuary": true`), resting is **free**,
  and a 🛡️ badge shows by the location name. Sanctuaries: the Rusty Flagon (Greenwood), Mother Brindle's Soup Kitchen and
  the Sword & Stein (Isaborne), the Millwheel Inn (Kedric Valley), the Thirsty Jackal (Saltreach) and the Hearth Hall
  (the Boar's Teeth). Each zone's sanctuary also lets the party make it Home: the Guild Register (Flagon's Guild Hall,
  Sword & Stein, Millwheel Inn, Thirsty Jackal) or the Greyhelm's Guest-Bunks in the Hearth Hall (Friendly with the Greyhelm).
- **Every new zone gets** at least one Sanctuary where the party can set a new Home, and 2–5 new pets.
- Rest is greyed out during battles and conversations, or when everyone is already at full health.

TU also pay for **skills** (below). Numbers live in `src/engine/time.js`. Console tip: `game.addTu(5)`.

The TU clock uses the device's clock, so a player could change their clock to earn TU. When the game has a server, move this check there.

## Skills

Skills are content (`content/skills/`, **Content → Skills**). They're used **outside battle** and cost the character's TU
(`"tu"`, default 1).

**Skill level** is the sum of:
- levels **learned**: from skill trainers, or the effect `{ "type": "learnSkill", "skill": "alchemy" }` (story and quest rewards); learning a skill again raises it a level;
- levels from **class abilities**: `"skills": [{ "skill": "foraging", "levels": 1 }]` on an ability, × times received;
- **gear bonuses**: `"skillBonuses": { "foraging": 1 }` on an item. Gear only boosts skills the character already knows.
- **buff bonuses**: `"skillBonuses": { "mining": 1 }` on a buff definition. These count even for a skill the character
  doesn't know, so they can use it while the buff lasts. **Skill potions** work this way: each adds its
  `skill_draught_<skill>` buff (`content/buffs/skill_potions.json`), **+1 to the skill for 24 hours** (real time). Another
  potion of the same kind restarts the timer instead of stacking. Trainers ignore it: they teach the next real level.

`"maxLevel"` caps a skill (0 = unlimited). The character page has a **📘 Skills** tab, grouped by type.

| Type | How it works |
|---|---|
| **Gathering** (Archaeology, Fishing, Foraging, Herbalism, Ley Draining, Lumberjacking, Mining) | Locations and story encounters can be **gathering points**: `"gathering": [{ "skill": "foraging", "table": "forest_forage" }]`. A button (🌿 Foraging · 1 TU) shows when a character knows the skill. Each use rolls the loot table. |
| **Combat gathering** (Butchering, Skinning, Essence Collecting) | After winning a battle, buttons appear for skills that fit what was killed (🔪 Skinning (2) = 2 bodies), until the next Explore, travel or encounter. Each skill can be used once per battle, by anyone in the party who knows it: each one who can (the skill and the TU) gets a button of their own ("Skinning (2) · Fenwick"; gathering adds their odds: "Mining · Fenwick · 70%"). |
| **Crafting** (Alchemy, Blacksmithing, Carpentry, Cooking, Jewelcrafting, Leatherworking, Tailoring) | Made from **recipes** a PC has learned (pattern items, item type **Patterns**: 📖 Learn from the pack uses one up), on the skill's crafting page. |
| **Other** (e.g. **Call of the Wild**, **Resurrection**) | Used from the Skills tab: `"use": { "mp": 0, "chance": 0.5, "chancePerLevel": 0.1, "effects": [...] }`. |
| **Passive** (e.g. **Leadership**) | Always on; nothing to use. Leadership: the first character is free, plus one per Leadership level; beyond that everyone is Disorganized. |

**Gathering details:**
- **Location points** can be used any time the party is there (not mid-encounter). **Encounter points** can be used once per visit.
- Higher levels do better: each level above 1 adds +10% extra-roll chance, and every 3 levels adds a whole roll.
  (In tests, Foraging 4 found about 2.5× what Foraging 1 did.)
- **No minimum skill level.** Each point has a **`level`** (the spot's level, default 1). Each loot roll succeeds
  **70%** of the time at the spot's level, **−20%** per skill level below it and **+5%** per level above (0–100%;
  `gatherOdds` in skills.js). A Fishing 1 character at a level-2 spot finds something on half the rolls; 4 levels
  below, never. The gathering button shows the odds, and so does the errand form.
- Optional per point: `rolls`, `extraRollChance`, `level`, `tu`, `label` and `text`.

**Combat-gathering details:** mob types, races and individual monsters say what each skill finds per creature,
for example `"skillLoot": { "skinning": { "table": "wolf_hides" }, "butchering": { "table": "beast_meat" } }`.
For each skill the monster's own entry wins, then its race's, then its mob type's. (Wolves: skinning comes from the Wolf race,
butchering from the Beast type.)
These rolls use the same level scaling as gathering.

**Crafting** patterns look like this:
```json
"pattern": { "skill": "leatherworking", "level": 1, "result": "leather_cap",
  "components": [{ "item": "wolf_pelt", "count": 2 }],
  "optional":   [{ "item": "wolf_fang", "count": 2, "name": "Fanged", "bonuses": { "attributes": { "strength": 1 } } }],
  "successChance": 0.7 }
```
- **Learning:** a pattern in the pack is a recipe to learn. Its **📖 Learn** button (a picker when several can) teaches it to
  one PC and **uses it up**. Any PC (not a companion or pet) who knows the pattern's skill (level 1+) and doesn't know
  the recipe yet can learn it, even a pattern above their level: they can try it, at worse odds (below). Each PC keeps their own recipes (`pc.recipes`), and can only craft what they know.
  Gem cutting needs no recipe. Patterns in an older save's pack are still there: learn them.
  A pattern's tooltip and details say who already knows it ("📖 Known by: …", every PC of the party's, in it or
  waiting), or "Nobody knows it yet."
- **Skills tab:** a crafting skill shows how many recipes that PC knows and how many could be made with what's in the
  pack. Clicking it (or **🔨 Craft**) opens its **crafting page**: every known recipe with its components, optional extras,
  odds and a Craft button (hover, focus or tap the result to see its full stats), then broken gear the skill repairs.
- **One roll, four outcomes** (`craftOdds` in `src/engine/skills.js`). At the pattern's level, with the default
  `successChance` 0.7:

  | Fail, components **lost** | Fail, components kept | Success | Masterwork (part of the success) |
  |---|---|---|---|
  | 5% | 25% | 69% | 1% |

  Per skill level **above** the pattern: −1% lost, +5% success, +1% masterwork (6 levels above: 100% success, 7% of it
  masterwork). Per level **below** it: +5% lost, −10% success, −1% masterwork (to 0%). The rest is "fail, components
  kept". The TU is spent whatever happens; the crafting page shows all four odds, and a warning on a pattern above the skill.
- **Perks:** class abilities (`perks`), buffs and **worn gear** add to the odds:
  `"craft": { "<skill>" or "all": { "success": 0.05, "masterwork": 0.02, "loss": -0.03, "extra": 0.25 } }`
  (`loss` = the lose-the-components chance; `extra` = one more from the same materials after a success).
- **Optional components** are ticked on the pattern's row and add their `bonuses` and/or `charges` (e.g. a *Honeyed Healing Draught* with 2 charges).
- **More optional kinds:** `"sockets": 1` (or 2) gives every piece made that many extra gem sockets (the variant's
  `extraSockets`, random colours); `"useCost": -1` lowers the AP to use the item in battle (at least 1); `"potency": 0.25`
  makes a potion's heal / restore-MP amounts 25% bigger. `bonuses` take anything gear gives: a tool's `skills`
  (`{ "fishing": 1 }`) or `luck`, a lamp's `lightFloor` / `lightSave`, `spellPower`, `threat`, `initiative`. Nested bonuses
  (skills, damage-type resistances) merge properly; variants an older version saved with them lost are rebuilt on load.
  Also: `"buffDuration": 0.5` (the item's buffs last 50% longer: meals, elixirs), `"extraCount": 1` (one more made:
  bombs, arrows, torches, bandages), `"breakResist": 0.5` (the piece is half as likely to break), `"taintResist": 1`
  (ignores 1 Taint, like a gem's taint reduction) and `"randomModifier": true` (each piece made gets a random modifier
  that fits it, in a place another optional's modifier hasn't taken).
  The crafting screen lists what each optional does, modifiers included.
- **Coverage:** the zone patterns of the Saltreach, the Spice Road, Tidewrack, the Steppe, the Underdeep and the Primal Reach
  have optional items on about 65% of them (1–3 each, from the zone's own materials and monster parts), added by a
  content script (the Primal Reach generator runs it as part of its build). Each material has a theme (fire, frost, storm, light, dark,
  venom, fang, hide, feather, wealth, mind, cloth, metal, wood, herb): on gear it adds a modifier from that theme that fits
  the slot (Sunglass → Flaming on a blade), or else a named variant with a small bonus ("Scale-Backed", +3 HP); on
  consumables, +1 charge ("Salted"). Sell-only items a pattern now uses became crafting materials.
- **Older zones (a sweep):** 38 of the core patterns (`items/skills.json`) got one optional each using the newer effects,
  mostly from items that used to be sell-only (now crafting materials): potency (a Sunbloom Greater Healing Draught,
  Glittering mana tonics), longer buffs (Slow-Cooked chowder, broth and feast with Hollowmere peat; Marrow-Steeped
  Elixir of Strength…), one more made (peat-smoked herring, bog-cotton bandages, pottery-shard caltrops, acid flasks),
  −1 AP (Pressurised Firebottle, Clockwork Smoke Bottle, Demon-Etched Rune of Fire), +1 socket (Signet-Set Silver Ring,
  Bell-Iron Runed Greatsword…), a random enchantment (Frostsilver Blade with a bronze figurine, Archmage's Mantle, Signet
  of the Mountain King), sturdier or taint-proof gear (Collar-Riveted Frostsilver Hauberk, Sealed Sigil of Warding…) and
  tool, light and role bonuses (Old-Boot fishing rod +1 Fishing, Twilit and Candle-Lit lanterns, a Grey-Hearted focus,
  a Goblin-Faced shield +1 threat, the Big-Boss Rallying Horn +2 initiative).
  An optional can instead (or as well) **help the odds**: `"success": 0.1` (+10%), `"masterwork"`, `"loss": -0.02` (less
  likely to lose the components), `"extra"`. One with only odds makes the plain item, no variant. It is used up with the
  rest, and the row shows its effect ("+10% success").
- **Turnips** (from the harvest encounter in the village): food (heal 2–4), or 2 of them in Hunter's Stew or
  Bone-and-Gristle Broth for a "Country" stew with one more serving.
- **Masterwork** only applies to **gear**: every positive stat ×1.5, rounded up (whole numbers to whole numbers, fractions
  to the hundredth): bonuses (attributes, HP, resistances, crit…), attack damage, proc chances and skill bonuses; penalties
  stay as they are. "Masterwork …", one rarity step up, 1.5× the value. Optional components are improved too.
  **Usable items** get **+1 charge** instead ("Healing Draught (+1 charge)", same rarity): the masterwork chance is the
  extra-charge chance. **Other items** have no masterwork (that share is a plain success). A pattern's own
  `"masterwork": { "bonuses": …, "charges": … }` block replaces the default for any item (added, one rarity up); none of the
  current patterns needs one.
- Improved results are **new item variants** (e.g. "Masterwork Fanged Leather Cap"). They're saved with the game, identical
  ones stack, and they work like any item: they can be equipped, sold and so on.

**Other skills:**
- **Call of the Wild** (sample, id `call_companion`; it summons a creature, not a companion or pet): for 2 TU, 50% +10%/level, it calls a normal-rank monster from this location's battle
  encounters to fight for the party for 3 battles. The companion arrives at your skill level, and only monsters up to that level answer.
  - Companions show in the sidebar (🐾 battles left), fight on your side, keep their HP between fights, and heal on Rest.
  - They count toward the party's threat level. If killed, they're gone. One companion at a time.
  - Effect: `{ "type": "summonCompanion", "battles": 3 }`.
- A Resurrection-style ritual will make sense once the party has several characters who can fall.

**Samples:**
- **Skills:** all 17 named skills plus Call of the Wild, Resurrection and Leadership (passive), in `content/skills/core.json`.
- **Gathering points:**
  - Foraging in the **forest** (herbs, honeycomb).
  - Fishing at a new **village pond** encounter.
  - Mining at a new **forest outcrop** encounter.
- **Combat gathering:** beasts give Skinning (pelts) and Butchering (meat, fangs).
- **Patterns:** Healing Draught (Alchemy), Leather Cap (Leatherworking) and Hunter's Stew (Cooking).
- **Mara sells** the patterns, skill potions (Alchemy, Leatherworking, Cooking, Fishing, Mining), and **Forager's Gloves** (+1 Foraging).
  The **Draught of Kinship** (Call of the Wild) is sold only at Friendly.
- **Class rewards:**
  - **Scout** gets *Woodcraft*: Foraging and Skinning at level 1, +1 every 3 levels.
  - **Warrior** gets *Field Dressing*: Butchering at level 2.

The code is in `src/engine/skills.js`.

## Gathering materials and crafting patterns (the profession content)

Every gathering profession has a set of materials (5 common, 4 uncommon, 2 rare, 1 epic each, in
`content/items/materials.json`), and every crafting profession 12 patterns/recipes using them (4 common, 4 uncommon,
3 rare, 1 epic, levels 1–5, in `content/items/skills.json`; results in `gear.json` / `consumables.json`).

**Where the materials come from** (gathering points; "2+" = minimum skill level):
| Skill | Points |
|---|---|
| Foraging | Greenwood (forest forage; deep forest 3+), City Park |
| Herbalism | Forest herb patch, City Park beds, Woodland Cemetery (poisonous and shade herbs) |
| Fishing | Village pond, Long Pier (deep water 3+), Sea Caves tide pools 2+ |
| Lumberjacking | Woodcutters' Camp (old growth 3+), Greenwood deadfall, Woodland Cemetery deadwood 2+ |
| Mining | Forest outcrop, Sea Caves, Thornfang's Cave 2+, Endless Dungeon grotto 3+ |
| Archaeology | Woodland Cemetery, Plague Pits, Ezroth's Tower ruins 2+, Endless Dungeon crypt 3+ |
| Ley Draining | Ezroth's Tower, the forest Mushroom Ring, Magisterium ley well 2+, Endless Dungeon grotto 3+ |
| Butchering | Beasts (fat, marrow, prime cuts, hearts); birds and rocs (fowl, hollow bones, roc wing bones); giant crabs; pack leaders (Alpha Heart); Gorgoroth (Great Roc Wishbone) |
| Skinning | Wolves (coarse fur, matted pelts, thick hide); horses and dogs (rough hide); owls (feathers, plumage); rocs (flight feathers, Shimmering Plume); giant crabs (carapace); rats (giant rat hide); pack leaders (Alpha Pelt); the arena dire wolf (Flawless Dire Pelt) |
| Essence Collecting | Fae (wisp glow, dream essence); undead (bone ash, soul shards, rot); spirits and wights (Wraith Essence); plant creatures (spore and verdant essence); the elder treant and mycelium heart (Heartwood Spirit); deepspawn (brine, deep ichor); the great horrors of the deep (Abyssal Essence) |

Rare and epic materials need the higher-level points or the toughest creatures (an elite or boss can have its own
`"skillLoot"`, which replaces its race's or type's table for that skill).

**Ores and bars:** the Forge smelts tin, iron, silver, gold, mithril and starmetal ore into bars (bronze is copper and
tin together at the anvil).

**Patterns** drop from creatures who'd carry them (each profession has a `patterns_<skill>` table, 6% per kill, 15%
for level 4+ foes):
- Alchemy: Thornfang clerics and mages, goblin hexers, Brine acolytes, Iron Petal healers.
- Blacksmithing: brutes and bruisers, the goblin warchief, Iron Petal shieldmaidens, Iron-Jaw Hesk.
- Carpentry: archers, slingers and lookouts.
- Cooking: sailors, press-gangers, cutthroats.
- Jewelcrafting: informants, watchers, Nestor's knife artist, Madame Mortis, the Rat King.
- Leatherworking: rogues and bounty targets.
- Tailoring: cultists, inquisitors and the Grim brothers.

They're also in the shared pattern tables every humanoid rolls on (4%).

The patterns for the Iron Dagger and Smoked Herring make those existing items craftable. The new results include
potions (mana, antivenom, Ironskin, Fire Ward, Regeneration, a Phoenix Elixir that revives at half HP), meals (each
with a food buff), weapons, shields, armour, jewelry, and tools that raise a skill (Willow Fishing Rod, Woodsman's Axe,
Waxed Fishing Waders, Hunter's Bracers, Herbalist's Silk Gloves). There are twelve new buffs for them in
`content/buffs/core.json`.

**Attribute draughts** (`content/items/attribute_draughts.json`): one rare potion per attribute, +5 to it for one hour
(buffs `draught_<attribute>`): Ogre-Blood (STR), Hare-Foot (AGI), Steady-Hand (DEX), Oak-Heart (CON), Sage-Mind (INT),
Still-Water (WIS), Silver-Tongue (CHA) and Hawk-Eye (PER). Each has a level 4 Alchemy pattern (`pattern_<attribute>_draught`:
two of one herb, one each of two others and a Glass Vial), sold by Ezroth for 120 gold and in the alchemy pattern table.


### Recipe expansion (113 recipes, 16 gathering spots)
- **New recipes** (patterns in `content/items/skills.json`, results in `gear.json` / `consumables.json`), each also in
  `patterns_<rarity>` and `patterns_<skill>` (new: `patterns_glassblowing`): Blacksmithing 13, Leatherworking 13,
  Tailoring 13, Carpentry 13, Jewelcrafting 13, Cooking 12, Alchemy 12, Glassblowing 12, Scribing 12 (including the
  missing Haste, Blink and Meteor scrolls). Totals now: Scribing 44, Blacksmithing 37, Leatherworking 36, Jewelcrafting 31,
  Alchemy 29, Carpentry 29, Cooking 27, Tailoring 25, Glassblowing 21.
- New alchemy buffs: Stoneblood, Eagle Eye, Frost Ward, Shadowed, Bearblood, Heroism. The Cleansing Tonic and the Rune of
  Dispelling use the `dispel` effect; the Restorative Tea cures Exhausted.
- New materials: **Frostbark Log** (lumberjacking, the Boar's Teeth) and **Ice Char** (fishing, the Boar's Teeth).
- **New gathering spots** (encounters with `"gathering"`): Lumberjacking: Frost-split Firs (Tusk Road), Driftwood Tangle
  (Shoreline), Drowned Ironwoods (Blackroot Mire) · Fishing: Meltwater Pool (Shattered Glacier), Mire Channel · Foraging:
  Rooftop Gardens (Isaborne slums), Steam-warmed Hollow (Scalding Basin) · Mining: Roadside Quarry (King's Road),
  Tusk-scarred Seam (Warring Ridges) · Archaeology: Ruined Waystation (King's Road), Half-buried Caravan (Scorchstone
  Badlands) · Ley Draining: Rime-ley Seep (Rimeholl), Sun-charged Glass (Glass Flats) · Herbalism: Alpine Meadow (High
  Snows), Gorge Herb Ledge (Kedra Gorge), Sea-cliff Herbs (Shoreline).
- **Every gathered item has a use or says it doesn't** (23 more recipes): the sea catch (Fried Razor Clams, Prawn Skewers,
  Beach-Grilled Surfperch, Charred Octopus), Mud Carp Stew and Bone-and-Gristle Broth; Sticky Slime Flask, Brine Tonic,
  Ghostward Draught, Glamour Draught, Draught of the Alpha (new buffs Ghostward, Glamoured, Alpha Fury); Rune of the Deep;
  Wisp Lantern; Wishbone Charm and Abyssal Pearl Pendant; Rocbone Longbow and Heartwood Totem; Crab-Claw Gauntlets and
  Snapjaw Shield; Slime-Sealed Boots, Roachshell Buckler, Wyrmling-Scale Bracers and Verdigrax Scale Mail. Barnaby Hook
  pays 60 gold for a Many-Eyed Fish. Items that exist only to be sold (the archaeology relics, the Krunk Bobblehead,
  Caravan Trade Goods) say so in their description.
- **Recipe tooltips:** a pattern's "makes …" names the product as a chip; hovering, focusing or tapping it shows the whole
  item (shop rows, item details). On inventory tiles the tile's own tooltip shows the product under "📐 Makes".

## Elemental Attunement and trinkets

**Attunement buffs:** each magical damage type has one: `attuned_fire`, `attuned_frost`, `attuned_shock`,
`attuned_wind`, `attuned_earth`, `attuned_light`, `attuned_dark` and `attuned_force`.
- They stack to 5 and last until the end of the battle.
- Each stack gives 3% resistance to that type and 4% more damage with it.
- Gain stacks with an ordinary `addBuff`, from trinket procs, class abilities, cards or items.

**Spending stacks:** use the `attuned` effect. If the user has the stacks, they're used up and `then` happens;
otherwise `else` happens (if it's there).
```json
{ "type": "attuned", "element": "shock", "stacks": 1,
  "then": [{ "type": "damage", "amount": [4, 10], "damageType": "shock", "target": "enemies" }],
  "else": [{ "type": "damage", "amount": [4, 10], "damageType": "shock" }] }
```
- It works in cards (where the branches can also strike or advance), in procs and in item uses.
- Card text shows both outcomes, and cards that spend attunement get the **Attunement** tag.
- Effects can now target **`"enemies"`** (every enemy) or **`"allies"`** (the user's whole side) in battle. Cards that
  can hit every enemy get the **Area** tag.

**Trinket slots:** gear with `"slot": "trinket"` goes in one of **2 trinket slots**, which every character and pet
body type has. One trinket per type grants attunement:
| Trinket | Grants |
|---|---|
| Ember Charm | 25% on hit: +1 Fire |
| Rime Shard | 50% when an attack misses you: +1 Frost |
| Storm Bottle | 20% on attack: +1 Shock |
| Gale Feather | 30% each round: +1 Wind |
| Lodestone Charm | 30% when damaged: +1 Earth |
| Dawn Icon | battle start: +2 Light |
| Shadowglass Idol | on a kill: +2 Dark |
| Resonance Prism | 75% on a crit: +1 Force |

**Gear that spends attunement** (rare):
- Arcing Wand → **Arcing Zap** (7 AP: 4–10 shock to one enemy, or to every enemy for 1 Shock).
- Cinder Gauntlets → **Fireburst** (3–6 fire, or 8–14 for 2 Fire).
- Rimeglass Circlet → **Frost Lance** (3–6 frost; 1 Frost: Chilled).
- Stonebound Pauldrons → **Stoneskin** (Braced; 1 Earth: Braced ×3 more and a small heal).
- Sunlit Pendant → **Radiant Mend** (heal one; 1 Light: heal your whole side).
- Resonance Mantle → **Kinetic Blast** (4–8 force; 1 Force: knocked Prone).
- Galestrider Boots: *Tailwind*, 50% on hit, 1 Wind: +4 AP.
- Nightdrinker Ring: *Night Drain*, 35% on hit, 1 Dark: 3–6 dark damage and a 2–3 heal.

**Class abilities:**
- Mage level 5 *Elemental Attunement*: +1 Fire and +1 Frost at the start of every battle.
- Cleric level 4 *Radiant Attunement*: 50% on a kill, +1 Light.

**Where to find them:** the trinkets (`attunement_trinkets`) and the attuned gear (`attuned_gear`) are in Rare
treasures (the global drop). Spellcasting enemies also carry trinkets: Thornfang mages, goblin hexers, Brine cultists
and acolytes, Conclave watchers, wisps and dryads. Morwenna and Madame Mortis carry the attuned gear too.

## More trinkets (unusual effects)

Twelve trinkets with effects you won't find on other gear:
| Trinket | Effect | Pattern |
|---|---|---|
| Last-Breath Locket | First time at half HP in a battle: heal 4–7 and become Braced | – |
| Gambler's Die | Battle start: 2 in 3 Fortune Favours You (+3% hit, +5% crit, +5% luck), else Fortune Spurns You (−3% hit, −3% dodge) | – |
| Duelist's Token | When an attack misses you: +3 AP | – |
| Bloodletter's Fang | On a crit: the target is Hamstrung, you heal 1–2 | – |
| Thornknot Charm | When hit: the attacker takes 1–2 piercing; 20% Entangled | Carpentry 2 |
| Rallying Horn | On a kill: your whole side is Rallied | Carpentry 3 |
| Mirror Shard | 25% when an attack misses you: the attacker is Overextended | – |
| Hare's-Foot Charm | +5% luck, +10% flee chance | Leatherworking 2 |
| Pocket Hourglass | +1 card in your opening hand | Jewelcrafting 3 |
| Shepherd's Bell | Your pets and companions: +3 Max HP, +1 STR, +1 CON | Blacksmithing 2 |
| Prospector's Pebble | +1 to every gathering skill you know | – |
| Wayfarer's Compass | 15% chance an Explore counts twice toward travel distances | Jewelcrafting 2 |

**Where to find them:**
- All twelve are in the `curious_trinkets` table, which Rare treasures (the global drop) includes.
- The patterns drop with the other patterns of their profession.
- The uncraftable ones also drop from fitting foes:
  - Last-Breath Locket: bounty targets.
  - Gambler's Die: Nestor's knife artist and Gutz.
  - Duelist's Token: Iron Petal shieldmaidens and pit novices.
  - Bloodletter's Fang: the pack alpha and the arena dire wolf.
  - Mirror Shard: Conclave watchers and inquisitors.
  - Prospector's Pebble: goblin sneaks and the warchief.

**New mechanics behind them:**
- **New bonus keys** (any `"bonuses"`): `fleeChance` (added to the flee roll), `handSize` (extra opening cards) and
  `exploreBonus` (chance an Explore counts twice toward travel; the party's best counts).
- **Bonus healing** (`"healing"` in any `"bonuses"`; 0.1 = +10%): every heal a character gives (heal cards, potions,
  heal procs and lifesteal) restores that much more HP. It's the healer's stat: a heal cast on someone else uses the
  caster's, and an item used outside battle uses the leader's. It shows on the character sheet ("Bonus healing", with
  where it comes from), in bonus lists ("+10% healing"), in the admin bonus editor, and counts 60 gear points per 100%.
  Sources: class abilities (Cleric: Healer's Calling, +5% at levels 2/4/6/8/10; Paladin: Mercy, +5% at 4 and 8;
  Lamplighter: Steady Light, +5% at 1/3/5; Bard: Soothing Voice, Potionmaker: Healer's Brew, Spiritbinder: Ancestors'
  Mercy, Thornwarden: Green Mending and Cleanser: Clean Wounds, +5% at 2 and 4; Beekeeper: Honey for Wounds, +10%;
  Druid of the Mire: Mire Balm, +5% every 3 levels), gear (Mending Charm, Coral Prayer Beads, Grey Censer, Sunlit Pendant
  and Moonsilver Band +5%; Emerald Pendant, Sunpriest's Circlet and Silverhorn Mantle +8%) and the gear modifier
  **of Mending** (+6%, on neck, ring, trinket, weapon, off-hand, head and chest pieces).
- **Healing absorption** (`"healingAbsorption"` in any `"bonuses"`; 0.1 = +10%, negative to lower it):
  the healing a character RECEIVES. Every heal on them (from anyone: cards, potions, procs, lifesteal) and their natural
  recovery on Explore and travel are raised by it. It adds to the healer's bonus healing rather than multiplying (a +50%
  healer and a +20% target: +70%, so a heal of 10 restores 17; a +50% healer on a −45% Rat Fever patient: +5%), never
  below no healing at all. Full rests and story heals are not affected. Shown on the character sheet ("Healing
  absorption", with sources), in bonus lists ("−15% healing received") and in the admin bonus editor; 50 gear points per 100%.
  - **Lowered by lingering diseases and wounds:** Rat Fever (−15% a stack, up to 3), Root-Sick (−15% a stack, up to 2),
    Mire Rot (−25%), the new **Fen Fever** (−1 CON and −20% a stack, up to 2, for 3 battles; 15% of hits from bog
    corpses, fen risen and mire wights), Withered (−10%) and Poisoned (−5% a stack).
  - **Raised by gear:** Grimbark's Heart (+10%), Oakheart Bark Shield and Alliance Breastplate (+8%), Rootwarden Pauldrons,
    Heartwood Legguards and Gravelmaw's Knuckles (+6%), Bog-Troll Waders and Steamback Jerkin (+5%); the new gear modifier
    **Hale** (+8%, on chest, legs, shoulders, head, neck and ring pieces); and **of Regeneration** now adds +5% too.
- **`"partyBuffs"` on gear:** ongoing buffs that every pet and companion in the party has while the wearer has it
  on. They show as "from a party member's Shepherd's Bell".
- **`oneOf` proc effect:** picks one of several outcomes by weight, safely inside battle (the story `random` effect
  isn't available there): `{ "type": "oneOf", "outcomes": [{ "weight": 2, "text": "…", "effects": [...] }, …] }`.

## One-off quests from existing NPCs

| Quest | Giver | What happens | Reward |
|---|---|---|---|
| Hedda's Midwinter Remedy | Hedda (her trainer encounter) | Leave her Fever Tonic at Marta's door (delivery button in the village), then bring 3 Feverfew, 3 Yarrow and 1 Frostmint | Village rep, Soothing Salve pattern |
| The Smith's Lost Hammer | Dagny | **Nettle's Locked Case** at the Thornfang camp: buy the hammer (80 gold), haggle (Story Challenge, 30 gold) or steal it (Story Challenge; Thornfang rep −250, or −150 if caught) | Village-Forged Longsword |
| Ezroth's Missing Apprentice | Ezroth | One quest, in order: find her in the Greenwood, bewitched by ley magic, and calm her (a fight against her and a dryad); she then joins the party (an escort goal with `"joinLater": true`) to be walked home to the tower. (It used to be two quests; old saves are folded into this one.) | Ezroth teaches Ley Draining, 2 Ley Crystals |
| Bess's Harvest Supper | Bess | Bring a Roast Fowl Feast and 3 Wild Berry Tarts | Well-Seasoned Pot (trinket: +1 Cooking, luck), gold |
| Barnaby's Last Big Catch | Barnaby Hook | Bring one Abyssal Angler | Lucky Fishhook Charm (trinket: +1 Fishing, luck) |
| Letters for the Lost | Sister Morwenna | Deliver 3 mourning letters: the Barnacle, the Long Pier, Warehouse Row. The last is a Brine Choir drop point (an Omen); tell Inspector Dunmore (Tide −5, Guard rep) or keep quiet | Gold |
| Jessamy's Parrot | One-Eyed Jessamy | A rooftop Story Challenge on Warehouse Row to get the ring back. Return it to Jessamy, or to Peg at the Barnacle when her ship isn't in | A roll on the curious trinkets, gold |
| Odile's Audit | Guildmistress Odile | "Inspect the books" buttons at Hannelore's stall, Farouz and Old Sallow. Sallow's third ledger and his 50-gold bribe: report him (Merchant's Guild rep) or take it | Depends on your choice |
| The Gilded Invitations | Lady Vessaline | Deliver invitations to Orrin Vale, Magister Selwyn and Prelate Maudra. Each asks for the guest list: tell (rep up, Suspicion down) or say nothing (Suspicion up) | Gold, flag `vessaline_salon_friend`, then A Writ of Audience |
| Magpie's Spy Network | Magpie | Hide 3 whistle stones (Carpentry 1 pattern, or Hannelore sells them during the quest) at the Pauper's Gate, the Rusty Crow and the Docks | Rookery rep. **Magpie's Message Post** in the Rookery hands you a City Map Fragment every Moonday while there are paths left |
| The Iron Petals' Challenge | Sigrun Ironpetal | **The Iron Petals' Bout** in the Arena: you plus two Iron Petals (battle allies) against three attuned battle-mages (Pyromancer, Stormcaller, Frost Warden), as a practice match | Petal's Oath (trinket: at half HP, your whole side is Braced), 15 tickets |
| Mother Brindle's Missing Bread | Mother Brindle | **The Larder** at the soup kitchen: keep watch three nights (one a day, 2 TU). The thief is the Sparrow: hand him to Holloway (Guard rep, Rookery rep down) or cover for him, which starts **A Cure for the Encampment** (an Antivenom for Hizard: Encampment and Rookery rep) | Bread, rep |

Engine change: a delivery whose effects start an encounter now starts it right away.

## Gear level, material, encumbrance and arcana

Every piece of gear has a **level**, worked out from what it gives (`src/engine/gearLevel.js`): each stat bonus, its attack, procs
(chance × what they do), cards, stances and granted buffs add points. Level = points ÷ (3 × rarity factor), rounded up. The
rarity factor is triangular: Common 1, Uncommon 2, Rare 3, Epic 6, Legendary 10, Mythical 15 (`RARITY_FACTORS`), so a level 1
Uncommon piece gives twice what a level 1 Common one does, and a level 1 Legendary ten times. Starting gear is about level 1–10; mid-to-late game gear should reach 100–300. Level is
information only: it's shown on the gear and sets its encumbrance, with no level needed to equip it. **Bonuses don't weigh:**
level, encumbrance and arcana always come from the plain base item (`baseGear`), so a piece's gear modifiers, socketed gems,
a crafted variant's optional components and a masterwork never raise them; they're the sought-after versions of basic gear.

**Zone gear** sits at about a quarter of the zone's level: round(zone level ÷ 4), at least 1. Greenwood and Isaborne gear is
level 1, Kedric and Saltreach 2, the Elderwild 3, Boar's Teeth, Hellscar and the Steppe 4, the Underdeep 5. Global tables
can hold gear of any level. How often each rarity turns up:
- Common and Uncommon: the usual drops and shop stock.
- Rare: infrequent at shops and drops.
- Epic: very rare zone drops, or uncommonly from bosses (15–20%). Epic gear and patterns can be sold only behind difficult
  tasks (Close Ally or Champion with a faction, a major quest chain), and sparingly.
- Legendary: the hardest fights and tasks in a zone, or extremely rare drops.
In zone and global loot tables each rarity step is about 5× rarer as a random drop than the one below. Each zone's
`*_finds_gear` table is weighted so the whole zone table (shared common/uncommon tables included) follows that; the
global tables (`rare_treasures`, `elemental_sets`, `set_pieces_*`) are tuned together, per kill.
A monster's own "_drop" call for a Rare is `"chance": 0.05`; a boss trophy call for an Epic is `"chance": 0.15`.

**Material** (`"material"` on gear: metal, leather, wood, bone, cloth, or none for jewelry and trinkets):
- Encumbrance = load level × the material's weight (metal 1, leather/wood/bone 0.6, cloth 0.3, none 0.2). The **load level**
  is the level worked out with rarity growing half as fast: +50% per step instead of doubling (Common 1, Uncommon 1.5, Rare
  2.25, Epic 3.375, Legendary ≈5.1, Mythical ≈7.6; `loadRarityFactor`). Rarer gear is still lighter for what it gives, but no
  longer weighs next to nothing.
- Heavy gear is built for defense. On metal, defensive stats (HP, dodge, crit protection, resistances, reduction) count ×0.6
  toward the level and other stats ×1.3; on cloth, defense counts ×1.6 and the rest ×0.8. So plate carries more defense for
  its level and cloth more of everything else. When writing gear, follow the same idea: damage reduction and big
  resistances are common on metal, uncommon on leather and rare on cloth (where they make the piece a higher level).
  Gear modifiers can weight by material too (`"materials": { "metal": 2, "cloth": 0.25 }`): Sturdy is common on metal and
  rare on cloth; Warding, the Owl and Hallowed favour cloth.

**Arcana** = the magical part of a piece's points (magic resistances and damage, MP, INT, spell cards, magical procs) in load levels (rarity at the same gentler rate).

**Limits:** a character's equipped gear can't total more encumbrance than **½ × (STR + CON)**, rounded down, **+1 per character
level** (+1 per level of the passive skill **Weightlifting**, taught by Sergeant Holt) or more arcana than **½ × (CHA + WIS)**,
rounded down, **+1 per character level** (+1 per level of **Arcane Mastery**, taught by Hedda). The limits grow with level as
well as attributes, so over-levelled gear stays out of reach until the character catches up. Equipping something that would go over is refused. Someone already over (after losing STR, say) keeps their gear
and can still swap to something lighter. The character sheet's **Gear load** shows both, with what adds to them.

## Gear modifiers ("Flaming Rusty Sword", "Leather Cap of the Wolf")

A new content kind, `content/gearModifiers/` (admin: **Content → Gear modifiers**, with + New). A modifier is a **prefix** before
a piece's name or a **suffix** after it, each adding something to the piece ("Hallowed Leather Cap of the Owl"). Where they come from:
- **Drops** (battle loot, `rollLoot` effects, gathering and combat gathering): each piece has a small chance of a modifier, then a
  further chance of a second one of the other kind.
- **Shops:** each day, each piece of gear a shop sells has a small chance of a one-off modified copy, listed under
  **✨ Special offers** at its value plus the modifiers' value. It sells out after one.
- **Crafting:** an optional component in a pattern can give a modifier: `"optional": [{ "item": "bone_fragments", "count": 4,
  "modifier": "sturdy" }]` (editor: **Gives gear modifier**). The Leather Cap pattern does this (Sturdy), and the Pristine Wolfskin
  Cloak takes Greymaw's Fang for "of the Wolf".
Quest rewards and ordinary shop stock never get modifiers.

```json
{ "id": "flaming", "name": "Flaming", "icon": "🔥", "position": "prefix", "weight": 1, "slots": ["main_hand"],
  "description": "Flickers with fire: a chance to burn what it hits.",
  "procs": [{ "name": "Flaming", "on": "hit", "chance": 0.15, "effects": [{ "type": "damage", "amount": [1, 3], "damageType": "fire" }] }],
  "value": 15 }
```
- `position`: `prefix` or `suffix` (suffix names start with "of": "of the Wolf"). `weight`: how often it rolls compared with
  others that fit (0 = never). `slots`: only gear of these slot types can get it (blank = any gear).
- Effects: `bonuses` (like gear bonuses, damage types included), `procs`, `buffs` (while equipped) and `value` (extra gold).
- Chances: **Admin → Settings → Gear modifier chance** (drops, default 10%), **Second modifier chance** (default 25%) and **Shop special
  offer chance** (per gear item per shop per day, default 5%), stored in game.json as
  `"gearModifiers": { "chance": 0.1, "secondChance": 0.25, "shopChance": 0.05 }`.
- A piece keeps its modifiers in the save (`state.gear[id].mods`). They show under its name in the inventory, equipment and
  item details. A broken piece loses their effects (and everything else) until it's repaired. Rules: `src/engine/gearModifiers.js`.
- Starter set: prefixes Flaming, Keen (weapons), Sturdy (armor), Nimble, Hallowed; suffixes of the Wolf, of the Bear,
  of the Owl, of Warding, of Frost (weapons).
- More prefixes:
  - **Vampiric** (weapons, rare): 15% on hit, heal 1–2.
  - **Thundering** (weapons): 15% on hit, 1–3 shock damage and +1 Shock Attunement.
  - **Venomous** (weapons): 20% on hit, Poisoned.
  - **Gilded** (rare, uncommon on metal): +5% luck, +60 value.
  - **Spiked** (chest, shoulders, shields; common on metal): attackers take 1 piercing.
  - **Elemental** (rings, necks, trinkets): a random Elemental Attunement at battle start.
- More suffixes:
  - **of the Fox**: +2 DEX, +5% flee.
  - **of the Craftsman** (arms, rings): +1 to every crafting skill you know.
  - **of the Scholar** (head, neck): +10% XP, +2 MP.
  - **of Vigilance** (head, neck): +1 opening card, +2 PER.
  - **of the Phoenix** (chest, back; rare): at half HP, heal 3–5 and Fire Ward.
  - **of the Wanderer** (feet, back): +8% double Explores, +1 AGI.
- Modifiers can carry `"skillBonuses"` (like gear), added to the piece's own.

### Enchanting (`src/engine/enchanting.js`)
A crafting skill whose patterns add a gear modifier to a piece of gear the party owns (in the pack or worn by anyone):
`"pattern": { "skill": "enchanting", "level": 2, "enchant": "of_warding", "components": [ … ] }` (no `"result"`).
- **Skills tab → Enchanting:** each enchantment pattern lists the pieces it fits (the modifier's `slots`, and not already
  on the piece), the components and the odds, with an **Enchant** button.
- **Odds:** the usual crafting odds (lose / keep / success / masterwork, above), with success and masterwork × a penalty
  for the modifiers already on the piece: none ×1, one ×0.4 (a second modifier fails more often than not), two ×0.1,
  three or more ×0.04. The success the penalty takes away becomes "fizzles, the components are used up". A failure never
  harms the piece.
- **Masterwork enchantment:** the modifier goes on with every positive stat ×1.5, rounded up (bonuses, proc chances,
  skill bonuses, value): a variant modifier `<id>~mw` named with a "+" ("Flaming+ Iron Warhammer"), saved with the game
  (`state.craftedModifiers`). It still counts as that modifier (no second Flaming).
- **Trainers** (`teachesSkills` can now have `"conditions"` and `"lockedText"`):
  - **Enchantress Viveka Lorne**, Magisterium Tower (Isaborne), to level 3, after **The Guttering Wards** (bring 4 Ley
    Motes, then re-ink a ward-circle: an easy-to-average Story Challenge; reward: Enchantment: Sturdy).
  - **Runesmith Thora Deepvein**, the Deep Forge (Greyhelm Hold), to level 5, after **Runes in the Old Way** (2 Frostsilver
    Ore and a Rime Crystal, then cut a proving-rune: an average Story Challenge; reward: Enchantment: Fur-Lined).
- **32 enchantments** (`enchant_<modifier>`, in `patterns_<rarity>` and `patterns_enchanting`): level 1 Keen, Sturdy,
  Nimble, of the Wolf, of the Fox, Blessed, Reinforced · 2 Flaming, of Frost, Hallowed, of the Bear, of the Owl, Fur-Lined,
  of Swiftness, Spiked · 3 Venomous, Thundering, Radiant, Brutal, of Thorns, of Warding, Lucent, of the Wanderer ·
  4 Shattering, of Draining, of the Scholar, of Fortune, of the Magi · 5 Vampiric, of Vigilance, of Regeneration, of the
  Phoenix. (Gilded, Elemental and of the Craftsman stay drop-only.)
- **13 new modifiers:** weapons: Shattering (12%: Sundered), Radiant (15%: 1–3 light), Brutal (+1 damage), of Draining
  (15%: restore 1–2 MP) · armour: Reinforced (+2 HP, 5% physical resistance), Fur-Lined (15% frost, and **Warm**:
  modifiers can add `"tags"`), of Thorns (chest, shoulders, shields: 50% when hit, 1–2 piercing back), of Regeneration
  (chest, legs: 50% each round, heal 1–2) · rings/necks/trinkets: of Fortune (+4% luck), of the Magi (+4 MP, +1 INT),
  Lucent (+1 PER, 10% light and dark) · feet: of Swiftness (+1 AGI, +3% dodge, +5% flee) · any: Blessed (+3 HP, +1 WIS).
- **Names with several suffixes** share one "of": "Heavy Axe of Warding and Vigilance", "Lucent Ring of Fortune, the Magi
  and the Wolf".

## Dual wielding

A one-handed weapon in the main hand and a weapon in the off hand (an item in the `off_hand` slot with an `attack`) is
dual wielding (`isDualWielding` and `gearSheet`'s `offhandAttack` in gear.js).
- **Basic Attack** strikes with the main weapon, then the off-hand weapon (`offhandStrike` in combat/actions.js), each
  with its own damage and type ("Ash's off-hand slash hits…"). A two-handed weapon in either hand means no dual wielding.
- **Cards:** a dual wielder counts as carrying the tag `dual_wield`, so cards can need it (`"requiresEquipped":
  ["dual_wield"]`), and a card's `strike` can take `"hand": "off"` to strike with the off-hand weapon. Six cards: Twin
  Strike, Flurry of Blades, Crossing Cut, Parry and Riposte, Off-Hand Feint and Whirlwind of Steel.
- **Twinblade** (5 levels; `content/classes/dual_wield.json`): the dual-wield cards, DEX and AGI, a chance of a second cut,
  and at level 5 Whirlwind of Steel and +0.5 AP per round. Taught by **Vashti Twofangs** at the Sword & Stein after
  **Vashti's Twin Trials** (2 iron bars, 6 Thornfang, a Thornfang captain).
- **Off-hand weapons** (`content/items/dual_wield.json`, tag `offhand_weapon`): Rusty Main-Gauche and Hunting Knife
  (common); Knuckle Dagger, Swordbreaker, Reaping Sickle, Thornfang Shiv (uncommon); Saltreach Khanjar, Greyhelm Hand-Axe,
  Elven Leafblade, Steppe Kopis (rare); Ashfang Dagger (epic); Twinned Moonblade (legendary). They drop from the shared
  gear tables, the zones' finds and rare treasures.
- **The Bone-Handled Knife** (`ritual_bone_knife`) is now an uncommon off-hand blade rather than a quest item (buying it
  from Old Sallow still gives its Necromancer clue). Its proc adds 1 Dread on a kill, but only while the Necromancer's
  Rites are under way (flag `necro_rites_begun`, before `necromancer_defeated`). Procs can now change a faction's stat
  (`factionStat`, party side only).

## Loot rarity rule

Within a loot table, each step up in rarity should be about 5× less likely per item than the step below (common 1,
uncommon 0.2, rare 0.04, epic 0.008, legendary 0.0016, relative to the table's commonest items). `/tmp/rarfix.mjs` checks
every table against that, anchored on the median weight of the table's lowest rarity, and sets any entry more than 5×
off its target to the target. It leaves out shop stock (`*_wares`), quest items, currency, entries with conditions and
items a quest asks the party to gather. The first pass changed 298 weights, almost all downward (rare herbs, ores and
fish in gathering tables, the epic patterns and recipes, boss-hoard legendaries, the new legendaries in rare treasures).

## Gear expansion (104 pieces)

`content/items/gear_expansion.json` (built by `/tmp/gear100/build.py`, descriptions finished by `/tmp/gear100/desc.mjs`), new
sets in `content/itemSets/elemental.json`, new gear buffs in `content/buffs/gear_expansion.json`.
- **Eight elemental sets** (4 pieces each: shoulders, legs, feet and a head, chest or arms piece). Pieces give attunement
  (a proc), spend it (a proc or an attunement card), and the set tiers add (2) resistance and +1 damage of the element, and
  (4) +2 of the set's attribute, 2 stacks of attunement at the start of every battle, and a proc that spends 2 stacks at
  once for double the effect. Each set drops in its zone's finds and from the global `elemental_sets` table (level 8+
  monsters, 0.4% a kill):

| Element | Set | Rarity | Role | Zone |
|---|---|---|---|---|
| 🔥 Fire | Emberheart Regalia | epic | caster | Hellscar |
| ❄️ Frost | Rimewall Harness | rare | tank | Boar's Teeth |
| ⚡ Shock | Stormrunner Leathers | rare | agile | Steppe |
| 🌬️ Wind | Zephyr-Dancer's Garb | rare | agile (AP) | Saltreach |
| 🪨 Earth | Bedrock Bulwark | epic | tank | Kedric |
| ☀️ Light | Dawnkeeper's Vestments | epic | healer | Isaborne |
| 🌑 Dark | Gloamweave Shroud | rare | caster (drain) | Elderwild |
| 💠 Force | Resonant Battleplate | rare | melee | Greenwood |

- **16 attunement singles:** for each element an uncommon giver (into `attunement_trinkets`) and a rare spender (a weapon
  or off-hand with the element's card or a spending proc; into `attuned_gear`), also in the element's zone finds.
- **Padding:** 12 healer pieces (rare to legendary), 8 early caster pieces (common/uncommon, into `common_gear` /
  `uncommon_gear`), 8 legendaries for roles and slots that had none (an agile bow, boots and cloak, two utility pieces,
  melee gauntlets, a caster ring and a tank ring; in `rare_treasures`), and 10 leg, feet, shoulder and back pieces.
- **Rarely used gear features**, 18 pieces: stances and starting stances (Duelist's Parrying Dagger, Berserker's War Paint,
  Meditation Beads); usable gear with charges (Thunderclap Horn, Field Medic's Satchel, Smoke-Bomb Bandolier); gear buffs
  (Sentinel's Monocle, Racing-Heart Locket) and party buffs (Banner of the March, Hearth Lantern); saddles with rider
  bonuses and a second seat; fixed gem sockets (Socketed War-Crown, Jeweller's Test Ring); and procs on bloodied, dodge,
  kill and a battle-start dice roll (Last-Stand Breastplate, Ghoststep Anklet, Reaper's Tally Ring, Gambler's Loaded Dice).
- **Zone finds keep their balance:** the gear from this pass, the free-use pieces and the secondary-stat pieces sit in a
  `<zone>_finds_gear` sub-table (one entry of weight 3 in each zone's finds table; `/tmp/gear100/regroup.py`), so more gear
  doesn't crowd out gold, draughts or Isaborne's map fragments.
- **Totals now:** 716 base gear pieces. Gear that gives attunement: 30 (was 12); that spends it: 33 (was 9), plus the set tiers.

## Free skill uses

Gear, gear sets, talents and class abilities can give a character free uses of a skill every game day: those uses cost
no TU (MP and components are still paid). It's in `src/engine/freeUses.js`.
- **Content:** gear, set tiers and talents take `"freeSkillUses": { "foraging": 1 }`; class abilities take
  `"perks": { "freeUses": { "foraging": 1 } }` (multiplied like other perks when the ability has `"every"`).
- **Which skills:** any skill that costs TU: gathering, combat gathering, crafting (enchanting too) and the "other" skills
  (Call Companion, Resurrection). Errands don't use them.
- **A game day** is the calendar's day (4 real hours). Each character keeps `pc.freeUses = { day, used: { skill: n } }`, reset when the day changes.
- **Using them:** a use is free while any are left. Buttons then show "🎁 Free (N today)" instead of the TU, and the log
  says "free use, N more today". The Skills tab shows "🎁 2 of 3 free uses left today (…)" with the sources.
- **Gear level:** each free use a day is worth 4 points (`FREE_USE_POINTS`).
- **22 pieces of gear**, one per TU-using skill, in the zones' finds tables (`content/items/free_uses.json`; weights 0.4 uncommon / 0.3 rare / 0.15 epic):
  - Greenwood: Forager's Satchel (Foraging), Feller's Gloves (Lumberjacking), Tanner's Thimble Ring (Leatherworking).
  - Isaborne: Lucky Fishing Hat (Fishing), Alembic Goggles (Alchemy), Seamstress's Silver Thimble (Tailoring).
  - Kedric: Herb-Wife's Apron (Herbalism), Butcher's Gauntlets (Butchering), Joiner's Folding Rule (Carpentry).
  - Saltreach: Delver's Trowel Charm (Archaeology), Gemcutter's Loupe (Jewelcrafting), Glassblower's Mask (Glassblowing).
  - Boar's Teeth: Prospector's Headlamp (Mining), Forgehand Gauntlets (Blacksmithing).
  - Elderwild: Ley-Reader's Pendulum (Ley Draining), Scribe's Ink-Stained Cuffs (Scribing), Beastcaller's Bone Whistle (Call Companion).
  - Steppe: Skinner's Hooked Knife (Skinning), Camp Cook's Ladle (Cooking), Reliquary of the Last Breath (Resurrection, epic).
  - Hellscar: Soul-Glass Locket (Essence Collecting), Enchanter's Focus Circlet (Enchanting, epic).
- **4 classes** (5 levels each, signature at level 5; `content/classes/free_uses.json`), each behind a three-goal quest
  from its trainer (`content/quests/free_uses.json`):

| Class | Trainer | Quest | Free uses (by level 5) |
|---|---|---|---|
| 🌿 Wildcrafter | Foreman Ashgrove (woodcutters' camp) | The Wildcrafter's Proof: 6 oak logs, 6 herbs, 5 wolves | Foraging 3, Lumberjacking 3, Herbalism 2 |
| 🔪 Field Dresser | Ilse the Clothier (Greenwood Village) | Ilse's Winter Order: 4 wolf pelts, 4 raw meat, 3 wild boars | Skinning 3, Butchering 3, Essence Collecting 2 |
| 🛠️ Guild Artisan | Guildmistress Odile (Merchant's Guild) | Proof-Pieces for the Guild: copper bracers, oak buckler, padded tunic | Blacksmithing 2, Leatherworking 2, Tailoring 2, Carpentry 2, 1 each of Cooking, Jewelcrafting, Alchemy, Glassblowing, Scribing, Enchanting |
| 🕯️ Wayside Healer | War-Surgeon Mael (Hellscar siege lines) | Wayside Mercy: 4 healing draughts, 6 herbs, 6 ash imps | Resurrection 3, Call Companion 3, Herbalism 1, Alchemy 1 |

  They also train their skills, and add perks (second finds, craft odds) and small bonuses.

## Bonuses to secondary stats

Gear, buffs and abilities can add straight to the stats that are otherwise worked out from attributes (bonus keys in
`bonuses.js`, applied in `derive()`, editor fields under the combat bonuses, gear-level points in `gearLevel.js`):

| Key | Adds to | Example | Gear-level points |
|---|---|---|---|
| `initiative` | starting AP (10 at average DEX/PER) | +1 | 3 per AP |
| `apPerRound` | AP each round (10 at average AGI/PER) | +0.5 | 8 per AP |
| `physicalPower` | weapon/Basic Attack damage multiplier | 0.05 = +5% | 80 per 100% |
| `spellPower` | spell and magical damage multiplier | 0.05 = +5% | 80 per 100% (magic) |
| `physicalResist` | chance to resist physical debuffs | 0.05 = +5% | 60 per 100% (defense) |
| `magicResist` | chance to resist magical debuffs | 0.05 = +5% | 60 per 100% (defense, magic) |
| `hpRegen` | HP per Explore/journey | +1 | 3 each |
| `mpRegen` | MP per Explore/journey (half each battle round) | +1 | 3 each (magic) |

24 pieces use them, three per stat (uncommon, rare and epic), scattered through the zones' finds tables
(`content/items/derived_stats.json`; weights 0.5 / 0.35 / 0.2):

| Stat | Uncommon | Rare | Epic |
|---|---|---|---|
| Starting AP | Harefoot Anklet (Greenwood) | Dawnwatch Hourglass (Saltreach) | Outrider's First-Light Spurs (Steppe) |
| AP per round | Quickstep Garters (Kedric) | Windrunner Boots (Elderwild) | Hastecoil Bracers (Hellscar; +1 Threat) |
| Weapon damage | Woodsman's Wrist-Wrap (Greenwood) | Ironjaw Grip Ring (Boar's Teeth) | Warlord's Bone Mantle (Steppe; −2% dodge) |
| Spell power | Apprentice's Focus Ring (Isaborne) | Moonfern Circlet (Elderwild) | Hellflame Orb (Hellscar; −4 Max HP) |
| Resist physical debuffs | Shepherd's Knot Talisman (Kedric) | Saltbound Torc (Saltreach) | Stoneheart of the Hold (Boar's Teeth) |
| Resist magical debuffs | Rowan Charm (Greenwood) | Warded Signet (Isaborne) | Elven Wardcloak (Elderwild) |
| HP regeneration | Hearthwool Scarf (Kedric) | Oasis-Water Charm (Saltreach) | Steppe Healer's Amulet (Steppe) |
| MP regeneration | Scholar's Quill Pendant (Isaborne) | Lantern-Shrine Prayer Beads (Boar's Teeth) | Soulspring Circlet (Hellscar) |

## Gear sets

Wearing several different pieces of a matching set gives extra bonuses (`src/engine/itemSets.js`).
- **Sets** live in `content/itemSets/*.json` (editor: Content → Gear sets): `{ id, name, icon, description, tiers }`. Each tier is
  `{ "pieces": 2, "bonuses": {…}, "procs": [...], "skillBonuses": {…}, "trainedSkillBonuses": {…}, "actions": [...] }`.
- **Pieces** name their set with the item field `"set"` (editor: the item's **Gear set**).
- **How tiers count:** the different pieces a character wears (two copies of a ring count once; a broken piece doesn't
  count). Every tier reached applies, the lower ones too.
- **Where the tiers apply:** wherever gear bonuses go, that is the character sheet (`gearSheet`), the stat breakdowns (a line
  like "Copper Harness (4) set"), skill levels and the deck. The Swap screen's comparison includes them.
- **In the game:** a piece's details say "Part of a set". Its info popup shows the whole set (tiers and pieces). The
  Equipment tab ends with a **Gear sets** box for each set the character wears, with the tiers they've reached lit up.
- **Checks:** a set needs at least 2 pieces, and no tier can need more pieces than can be worn at once (one per slot type,
  two for rings). The validator checks both, plus the tiers' attributes, skills, cards and procs.
- **24 existing matching groups** became sets: Tanner's Leathers, Copper Harness, Iron Harness, Nettle-Cloth Garb,
  Fur-Lined Winter Gear, Chitin Plating, Boarhide Kit, Fisher's Oilskins, Hunter's Kit, Snow-Wolf Pelts, Pack Leader's Pelts,
  Dire Wolf Hides, Mithril Mail, Iron Tusk Legion Kit, Company Colours, Thornfang Regalia, Wyvernscale, Whitemane Trophies,
  Fenscale, Greyhelm Frostsilver, Heartwood Grove-Guard, Skystone Panoply, Alliance Plate and Remnants of the Unbound.
  - Small sets give one modest tier. The big ones get a second (and Heartwood a third) with a proc: Chitin's Bristling
    Shell, the Iron Tusk Shield Wall (Braced at the start of a battle), Frostsilver Rime, Heartwood's Living Wood, Skystone's
    Skyward Pull, the Alliance Banner and Unbound Flame.
  - **Trade-offs:** some tiers cost something. Copper draws lightning (−10% shock resistance), and the Iron and Frostsilver
    suits weigh on dodge. The Unbound remnants shun the light (−10% light resistance).
- **4 new sets** whose pieces drop only from global tables (`content/items/sets.json`, `content/lootTables/sets.json`):

| Set | Rarity | Pieces | Drops from | Tiers |
|---|---|---|---|---|
| Wayfarer's Kit | uncommon | hood, coat, boots, pack | any monster, 0.6% per kill | (2) +1 PER, +3% explore bonus · (4) +1 AGI, +3% luck, +1 Foraging |
| Gravewarden's Vestments | rare | cowl, robe, gloves, mantle | monsters level 6+, 0.5% (shared) | (2) +4 MP, 10% dark resistance · (4) +2 WIS, +8% healing, Grave Light (15% on hit: 2–3 light), **−4 Max HP** |
| Nightstalker's Garb | rare | mask, jerkin, wraps, soft boots, stiletto | monsters level 6+, 0.5% (shared) | (2) +3% dodge · (3) +2 DEX, +4% crit · (5) +20% crit damage, Open Vein (30% on crit: Bleeding), **−3 Max HP** |
| Stormforged Plate | epic | helm, cuirass, gauntlets, greaves, sabatons | monsters level 14+, 0.3% | (2) +8 Max HP, 15% shock resistance · (3) +2 STR, +2 CON · (5) 1 less physical damage, Storm Answer (20% when hit: 3–5 shock), **−2 AGI, −3% dodge** |

## Gear wear, repair, sockets and gems

**Every piece of gear is unique.** When the party gets a piece of gear it becomes its own piece (id like `ember_blade#3`) with its own sockets, Taint and condition, so gear no longer stacks in the Inventory. Click any item's icon or name (Inventory, Equipment, shops, Skills) to open its info popup.

**Breaking.** After every battle each piece the party is wearing has a 0.5% chance to break (`"breakChance"` on the item changes it). A break raises its **Taint** by 1. Broken gear stays equipped but gives nothing (no bonuses, cards, procs or attack) until repaired. Taint only affects repairs for now.

**Repairing.** Use the item's crafting skill, from the item popup or the skill's crafting page. On the Equipment tab a broken piece has a **🔧 Repair** button whenever a PC in the party knows its repair skill: the PC with the best chance does it, from their own TU. It works on companions' gear too (their pages are otherwise read-only). It costs the skill's TU. The chance is 50% +2% per skill level −1% per Taint −5% per rarity step above Common. A failure costs only the TU, but 1 in 100 failures destroys the piece (its gems go back to the Inventory). The skill is set per item in the editor ("Repaired with"); blank uses the slot: weapons/held → Blacksmithing, armor → Leatherworking, back → Tailoring, neck and rings → Jewelcrafting.

**Sockets.** Uncommon and better pieces roll random sockets: Uncommon 0–2, Rare 1–3, Epic 2–5, Legendary 3–7, Mythical 5–10. An item can instead list fixed `"sockets": ["red", "black"]`. Colors: red, orange, yellow, green, blue, purple, white, black.

**Gems** are items of type `gem` with `"gem": { "color", "bonuses", "weaponDamage", "procChance", "taintReduction" }`. Fitting rules:
- A gem fits its own color.
- A primary gem (red, yellow, blue) also fits the secondary colors it makes (red → orange and purple, and so on).
- White fits any socket except black. Only black fits black.
- Power order: black, then secondary, then primary, then white.

Insert, swap and remove gems from the item popup (not during battle). Each socket lists every gem in the inventory that fits it, with how many you have and what it gives in that piece, and its own Insert (or Swap) button; the list starts open for an empty socket and folded for a filled one. Selling a piece returns its gems.

**Stones.** 24 uncut stones, three tiers of each socket colour (the bold ones are the old ones, ids kept):

| Colour (theme) | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|
| 🔴 Red (STR) | Garnet | **Ruby** | Star Ruby |
| 🟡 Yellow (PER) | Citrine | **Topaz** | Heliodor |
| 🔵 Blue (INT) | Aquamarine | **Sapphire** | Star Sapphire |
| 🟠 Orange (crit) | Amber | **Carnelian** | Fire Opal |
| 🟢 Green (CON, HP) | Peridot | **Emerald** | Tsavorite |
| 🟣 Purple (magic resistance) | **Amethyst** | Tanzanite | Void Amethyst |
| ⚪ White (luck) | **Quartz** | Moonstone | Diamond |
| ⚫ Black (damage per hit) | Obsidian | **Onyx** | Black Diamond |

An uncut stone is weak in a socket (half its theme) and has `"gem": { "color", "tier", "bonuses", "cuts": { "brilliant": "<gem id>", … } }`.

**Cutting** needs a **cut pattern**: `"pattern": { "skill": "jewelcrafting", "level": 4, "cut": "brilliant", "tier": 2, "components": [] }`.
One learned pattern cuts every stone of its tier that way (15 patterns: 5 cuts × Apprentice tier 1 / level 1, Journeyman
tier 2 / level 4, Master tier 3 / level 7). The crafting page shows one row per stone of that tier in the pack (recipe id
`cut:<pattern>:<stone>`; the stone is the component), or "no stones to cut". The usual crafting odds apply, and a
**masterwork** gem has every socket stat ×1.5, rounded up ("Masterwork Brilliant Ruby", one rarity up).

The five cuts, each the stone's theme plus a package:
- **Brilliant** (offence): +weapon damage, +crit damage.
- **Cabochon** (defence): +Max HP, + resistance to the colour's element (red fire, yellow shock, blue frost, orange
  earth, green poison, purple magical, white light, black dark).
- **Step** (precision): +hit chance, +dodge.
- **Rose** (magic): +Max MP, +bonus healing, +proc chance.
- **Trillion** (fortune): half the theme, +Luck, −Taint.

The numbers come from one formula (power = tier 1 / 2 / 3.5 × colour: white 0.75, primary 1, secondary 1.25, black
1.6); the generator is kept outside the repo, and every gem can be edited in the editor. The old cut gems are now cuts:
`ruby` Brilliant, `topaz` Step, `sapphire` Rose, `carnelian` Brilliant, `emerald` Cabochon, `amethyst` Rose,
`clear_quartz` Trillion, `onyx` Brilliant.

**Where they come from:** `gem_finds` (tier 1, a little tier 2; the early zones), `gem_finds_t2` (Kedric Valley, the
Saltreach), `gem_finds_t3` (the Boar's Teeth, the Elderwild finds, the Hellscar caches and hoards). Cut patterns: tier 1
from Mara and Odile Vantreux (who also has tier 2 and a few tier-1 stones), and all tiers in the pattern drop tables by
rarity (`patterns_common` / `uncommon` / `rare`, `patterns_jewelcrafting`).

The code is in `src/engine/gearInstances.js`.

## Races and character creation

**Every creature has a race** (`content/races/`). The race gives:
- **base attributes:** a player character's starting attributes; for monsters, NPCs and companions, the values they
  don't set themselves (their own `"attributes"` override the race's, one by one);
- **cards** (`"deck"`), added to the creature's own cards (a player's are in their deck);
- **bonuses**, like gear bonuses, including `"xpGain"` (0.05 = +5% XP from everything);
- a **mob type** (`"mobType"`): loot, skinning tables and damage weaknesses. A creature's own `"type"` overrides it.

```json
{ "id": "wolf", "name": "Wolf", "icon": "🐺", "mobType": "beast",
  "attributes": { "agility": 24, "perception": 28, "constitution": 10 },
  "deck": [{ "action": "lunge", "count": 2 }] }
```

The examples:

| Race | Playable | Attributes | Card | Bonus |
|---|---|---|---|---|
| Human | ✓ | all 20 | Second Wind | +5% XP |
| Elf | ✓ | AGI 23, DEX 22, PER 24, INT 22, WIS 21; STR 17, CON 16 | Aimed Shot | +3% hit chance |
| Dwarf | ✓ | STR 22, CON 25, WIS 21; AGI 16, CHA 17 | Brace | +25% poison resistance |
| Halfling | ✓ | AGI 24, DEX 23, CHA 22, PER 21; STR 15, CON 18 | Quick Jab | +5% luck |
| Orc | ✓ | STR 25, CON 23; INT 16, WIS 18, CHA 16 | Power Strike | +10% crit damage |
| Wolf, Owl, Horse | | (beasts) | Lunge ×2 / Dive ×3 / — | |

The wolves no longer list Lunge themselves (their race gives it), and bandits and the village NPCs are Human.
Bram is Human and Wren is an Elf. In code, `content.js` `linkRaces` copies each creature's race onto it as underscore
fields (`_raceAttributes`, `_raceDeck`, `_raceBonuses`, `_raceType`), which are never saved back to the content files.

**Character creation.** A new game (first visit, or ☰ Menu → New game) opens a screen to name the character,
choose a **gender** (Male or Female; skipped for a race marked `"genderless": true`) and pick one of the races marked `"playable": true`, each shown with
its attributes, cards and bonuses. The character starts with that race's attributes; its cards and bonuses stay linked
to the race, so editing the race updates them. The character page shows race and gender. Saves from before races
have no race (and keep their attributes).

**Races to earn.** A race that isn't playable can carry `"unlock": { "faction": "gnawbone_tribe", "rank": "champion" }`
(rank defaults to Champion). Once any of the player's characters reaches that rank with that faction, the race is
unlocked for every new character of that player (`raceUnlocks.js`; the list is kept in the character index, so it
follows the account). Characters who already earned it before the rule existed unlock it the next time the game
loads. Creation lists the races still to earn and what earns them. Unlockable: Goblin (Gnawbone Tribe), Gnoll
(Bonegnaw Gnolls), Lizardfolk (the Clan Council) and Moon Elf (the Silver Court).

**Several characters.** Each character is its own game with its own save. The ☰ Menu lists them under
**Characters** (name, level, race, where they are); click one to switch to it (the current one is saved first).
**＋ New game** creates another character (character creation) without touching the others; **✕ Cancel** on the
creation screen goes back. 🗑 deletes a character you're not playing (tap twice).

**Saves are kept on the game server** (`src/engine/saves.js`). While `npm run dev` runs, the dev server is the game
server: `scripts/save-plugin.js` keeps each character as a JSON file in the project's **`saves/`** folder (`index.json`
lists them; `c1.json`, `c2.json`… are the characters), so they're in your Dropbox too and any browser on the same
server sees the same characters. At startup the game loads them all, then sends each change in the background (at
most every ~1 second, and right away when the tab is hidden or closed). If a save can't be sent, a red notice at the
bottom says so; the next change sends it again.
- API (what a real game server will need to answer, plus player accounts): `GET /api/saves` (everything),
  `PUT /api/saves/index`, `PUT`/`POST`/`DELETE /api/saves/slot/<id>`.
- **Several devices, one character.** Each character's save has a **revision** (D1 column `rev`, migration 0002; the dev
  server keeps them in `saves/_revs.meta`). The browser sends each save with the revision it last had (`?rev=N`); if the
  save has moved on since (played on another device), the server refuses it (409 `{ conflict }`) instead of overwriting.
  `GET /api/saves/rev` gives every revision cheaply and `GET /api/saves/slot/<id>` one save.
  - When a tab comes back (shown again, focused, back from the page cache), a **"Syncing your game…"** cover blocks play
    until the server confirms this copy is the latest; if another device saved since, the fresh save is loaded and a note
    says so (`main.js` `keepInSync`, `saves.js` `checkSync`/`resync`, `game.replaceState`).
  - A window left visible but unused checks quietly every 30 seconds; the first click after a longer quiet spell waits for
    a check (and then goes ahead if nothing changed). A refused save also syncs at once.
  - Unsent changes on the stale copy are dropped: the other device's progress wins.
- With no game server (a static build such as the published preview), saves fall back to the browser's localStorage
  (`text-rpg-saves` and `text-rpg-save:<id>`). The first time the server is used, characters saved in that browser
  are copied up to it (the browser copies stay as a backup). `saves/` is in `.gitignore`.

## Party: companions, pets, mounts and fast travel

The party is your main character, any **recruited PCs** (strangers who joined), any **companions** and each PC's chosen
**pet**. Open anyone's page by clicking them in the sidebar (chips at the top switch between party members). The code is
in `src/engine/party.js` and `src/engine/companions.js`.

- **PCs** (the main character and recruited strangers): you control them. Gear, skills, classes, deck and TU are per
  character; the inventory and money are shared. In battle you choose an action for each of them on their turn.
- **Companions** (Bram, Wren, Kestrel, Brother Anselm, Bosun Tarry, Espin) are **NPCs**, not PCs: they travel and fight
  with the party for longer than an escort, but the game runs them. Their Summary, Equipment, Skills, Behaviors and Deck
  tabs can be looked at but not changed (a 🤝 banner says so). They have no TU and no pets, can't lead, don't gather,
  craft or use skills on command, and fight on their own behaviors (auto-battle stops are ignored for them).

**Companions** (`content/companions/`):

```json
{ "id": "bram", "name": "Bram", "icon": "🪓", "level": 1,
  "attributes": { "strength": 26 }, "primaryAttributes": ["strength", "constitution", "dexterity"],
  "classes": { "warrior": 1 }, "skills": { "foraging": 1 }, "home": "rusty_flagon",
  "equipment": ["rusty_sword"], "faction": "greenwood_village", "freeAt": "honored",
  "hire": { "price": 40, "currency": "gold", "days": 3 } }
```

- **Growing:** companions take a full share of XP and level up. Each has three **primary attributes**
  (`"primaryAttributes"`, else its three highest attributes); the editor ticks them like a monster's.
  - **Class trainers:** when the party arrives somewhere an NPC `"trains"` classes, each companion with level points
    rolls once for each class that trainer would teach the party right now (only unlocked classes: the trainer's
    `"trainsConditions"` and the class's own `"conditions"` must pass, and the NPC must be around and not hostile), by how the class's attribute points relate to its primaries:
    **50%** if a fixed `"attribute"` grant is a primary (sure to raise one), **30%** if it only might (a `"from"` list
    holding a primary, or a `"random"` grant), **10%** if it can't. Sure classes roll first, then might, then can't; each
    success trains one level (one point) until the points run out. Each class is rolled **once per level the companion
    gains** (`pc.trainChecks`), so coming back to the same trainer gives no new rolls until it levels up again; a
    companion with no points rolls nothing.
  - **Gear:** a companion gets a random piece of gear on each level up, and a 3% chance after each won battle it fought
    in. The piece fits one of its slots, has a rolled rarity (Common 55, Uncommon 28, Rare 12, Epic 4, Legendary 1,
    falling back to commoner when nothing fits) and a gear level of at most its level + 2; every socket gets a random
    gem that fits, and there's a 35% chance of a modifier (sometimes two). With several slots of that type (rings,
    trinkets) the piece goes in an empty one, else it's weighed against the weakest. It puts the piece on only if it scores higher
    than what's in that slot and stays within its encumbrance and arcana limits; the old piece is thrown away, and so is
    a piece it doesn't want.
  - **Score** = gear level × (1 + 0.25 × rarity step: Common 0 … Legendary 4) + 2 × the piece's bonus to its primary
    attributes + 0.5 × its bonus to other attributes (an empty slot is 0; a broken piece counts half).

- **Hiring:** at a location with `"tavern": { "name": "The Rusty Flagon", "companions": ["bram"] }`, the companions
  for hire stand in the sidebar like NPCs. **💬 Talk** to one to hear their `"greeting"` and see their level, classes,
  attributes, gear and terms, with a **🤝 Hire** (or **Join**, when free) button. The example tavern is **The Rusty Flagon**, a
  non-explorable Sanctuary off the Guild Hall, with Bram and Wren. A hired companion stays for `days` real-time days (default 3), then goes back to
  that tavern for good.
- **Free:** with a `faction`, once the party is `freeAt` (default Honored) or better with it, the companion joins for
  free and stays while that lasts (a contract that runs out while you're that friendly turns into this).
- **Permanent:** the effect `{ "type": "gainCompanion", "companion": "bram" }` (e.g. the end of a quest chain).
- **Every hireable companion has a (very hard) way to join for good** (design rule: Bram is the easy starter, the rest
  take a long grind). Give the companion an **NPC of the same id** with `"offersQuests"`: talking to them at the
  tavern then also shows **📜 Quests**. `"freeHint"` on the template is shown on the hire screen until they join.
  Each chain is three quests: the first needs **Honored** with a faction, the last **Close Ally**, and the last one
  completes by itself (`autoComplete`) when its boss falls, so it works even with them along on a contract.

  | Companion | Faction | 1 (Honored) | 2 | 3 (Close Ally) → joins for good |
  |---|---|---|---|---|
  | Wren (Rusty Flagon) | Greenwood Village | Pale Tracks: the Pale Hart ×3 | The Wolf-King's Pelt: Bloodmane, Hungry Alpha ×5 (Wolf Winter) | The Stag Who Watches: the Grey Stag (Deepwood, dawn, Rootbound stirring) |
  | Kestrel (Sword & Stein) | Adventurers' Guild | Good Company: Black Lantern Hesper, the Brood Mother | Below the Crown: the Pale King of the Sewers ×3 | A Shot Worth Taking: the Glass Wyrm |
  | Brother Anselm (Sword & Stein) | Radiant Order | Alms for the Order: 1,000 gold | The Drowned Bell: the Drowned Bell-Ringer ×2 | The Last Hymn: the Choir's First Voice (Hollow Crown) |
  | Bosun Tarry (the Barnacle) | Merchant's Guild | Settling the Tab: 1,500 gold | Saltbones' Colours: Captain Saltbones ×3 | What Took the Mary Anne: the Abyssal Child (sea caves) |
- **Falling:** a companion who falls is never Dead: it is carried back to its **home** (`"home"`, else its tavern, else
  where it joined), healed, and waits there. At that place it shows in the sidebar (⏳ Waiting to rejoin) with a
  **🤝 Rejoin** button, free (a hired one while its contract runs; the contract keeps ticking). Menu → 👥 Party lists
  companions waiting elsewhere. A **PC** who falls is **Dead**: they
  stay in the party, greyed out and marked Dead in the sidebar, but can't fight or act until revived (the
  `{ "type": "revive", "hp": 0.25 }` effect: the example **Revival Draught** and **Resurrection** skill) or until
  the whole party falls (everyone wakes up at Home, along with any dead pets not in use and dead PCs left at Home). Resting doesn't revive.
- **Pets only:** `{ "type": "revive", "hp": 0.5, "pets": true }` revives only a Dead pet (a Dead PC is never picked).
  The **Pet Refresh** potion (uncommon) uses it: sold by Mara (Greenwood Village), Tolly Brask (Derrick's Mill), Aurelie
  Vance (the Crooked Alembic, Isaborne) and, some days, Old Tamsin (Halward's Well), and a 2% extra drop from every humanoid.
- **Home** (Settings → Home, `respawnLocation`): there, 👥 **Party** lets companions leave the party (they wait at
  Home) and rejoin. Menu → 👥 Party lists everyone anywhere.

**Leadership** is a **passive** skill (skill `"type": "passive"`). The first character is free; each one beyond that
and beyond the party's best Leadership gives every member a stack of the **Disorganized** debuff (−1 to every
attribute per stack): **stacks = ⌊PCs + companions ÷ 2 − 1 − best Leadership⌋** (never below 0): a companion counts as
**half** a member. Pets don't count. Only your starting character begins with Leadership 1 (`game.json`:
`"player": { "skills": { "leadership": 1 } }`); companions' Leadership doesn't help. So with Leadership 1 you can take
two companions (or one more PC) freely. Companions also count **half** toward the party's threat (with pets and allies).

**Pets** (`content/pets/`) are creatures in the party without skills, classes or level points. They gain XP and
levels. Their stats, attack, cards and innate buffs come from a monster at the pet's level; their gear slots come from
a **body type** (`content/bodyTypes/`: `{ "id": "quadruped", "slots": ["head", "neck", "chest", "back"] }`).

```json
{ "id": "pony", "name": "Pony", "monster": "pony", "bodyType": "quadruped", "level": 1,
  "mount": { "capacity": 2, "bonuses": { "accuracy": 0.05 } } }
```

- Gain one with `{ "type": "gainPet", "pet": "pony", "name": "Biscuit" }` (quest rewards, items like the example
  Pony Halter, abilities). Menu → 🐾 Pets lists them. Each character chooses one pet on their page; while that
  character is in the party, the pet is too (and fights, even if its owner is Dead).
- **Mounts** (`"mount"`): the owner starts battles in the **Mounted** stance and moves with the mount: no Advance or
  Flee of their own, they take the mount's melee target and leave when it flees. **Dismount** (5 AP) or a card that
  moves them (Lunge…) puts them in Balanced first. A mount that falls throws its rider. Its `bonuses` apply to the
  rider while mounted.
- **Flying mounts** (`"mount": { "capacity": 1, "flying": true }`): ride and fast-travel like any mount. Encounters
  check them with the condition `{ "type": "flying" }` (someone in the party rides one) or `{ "type": "flying", "all":
  true }` (the fliers' seats carry the whole party). **Hazards** (bridges, crevasses, rockslides, the tide, island
  hopping, the Highest Tor) get a first decision step only the whole flying party sees: **🪽 Fly past it** skips the
  hazard with no reward and no TU (`flown_past`). **Nests, chases and the Dragon's Shadow** get an option for a single
  flier that makes every step 15 easier; the Elderwild eyrie and the Boar's Teeth crevasse have a 🪽 choice.
- **Saddles:** every mount has a **Saddle** slot (gear with `"slot": "saddle"`). A saddle's `bonuses` go to the mount;
  its **`riderBonuses`** go to the rider while Mounted; **`mountCapacity`** adds seats for fast travel. Repaired with
  Leatherworking. Riding Saddle and Pack Saddle (Tolly Brask, Derrick's Mill; the Caravanserai's wares), Cavalry Saddle
  (Lieutenant Corra Vane, King's Guard), Strider Saddle (Rakim, Halward's Well), Elven Riding Saddle (Lithiel, Alithar),
  Lancer's Saddle (rare, in Thornfang stashes).
- **Fast travel** (🐎 button): when the mounts' total capacity covers every PC and escorted NPC, the party can ride
  straight to any discovered place it can reach, for **1 TU from each PC per 5 Explores** the trip would normally take
  (shortest route, rounded up; Explores already made here count).

Save data: `state.companions` (companions, `npc: true`, and recruited PCs), `state.party.members` (who's in the
party), `state.pets`, and each character's `petId`, `dead` and (a companion away from the party) `waitAt`. Older saves'
companions become NPCs on load: they lose their pets and the lead, and a Dead one is healed.

## Errands: PCs at Home put their time to work

PCs (the main character or recruited PCs; never NPC companions or pets) who aren't in the party wait at Home and can
run **errands** (`src/engine/errands.js`). Menu → 👥 Party, from **anywhere**: each PC at Home has an errand line with
their status, **🧭 Assign an errand**, **↩ Recall**, and their last 12 **errand reports**. Characters join or leave the
party only at a **Sanctuary** (or Home).

- **Resting:** a PC below 30 TU is Resting until they're back to 30. Then they can be sent off.
- **Time, not TU:** an errand doesn't spend TU. It takes as long as the PC would need to earn its cost (travel + work):
  40 minutes a TU, faster with Timebending. One errand costs at most the PC's TU cap (30, plus Timebending).
- **Travel:** errands away from Home cost **1 TU + 1 per 4 levels** of the area to get there. Zones have a **`level`**
  (Greenwood 1, Isaborne 3, Kedric Valley and the Endless Dungeon 6, the Saltreach 9, the Elderwild 12, the Boar's
  Teeth 14, the Hellscar 17); a location's own `level` overrides it (both in the editor).
- **Turning back:** an errand away from Home fails with a chance of 5% + 10% per level the area is above the PC
  (at least 2%, at most 90%). A failed errand brings nothing back.
- **The stash:** everything an errand brings back (items, gold, materials returned from a recall or a failed trip)
  waits at Home in the stash (bottom of the Party page: a bulleted list, A to Z, each item with its icon and its tooltip) until the party presses **📦 Collect** at any Sanctuary.
  Found loot rolls gear modifiers when collected, like any drop. Reputation and training count at once.
- **Recall:** brings a PC back early for their TU (the errand's travel TU, at least 1). The errand ends with no
  effect; anything set aside for it goes to the stash. While on an errand a PC can't join the party.

Long pick lists come in two steps (render.js `twoStep`): Find loot always asks for the zone, then the area. Lists over 20
(gathering points, combat gathering, reputation work, shops to sell at, courier towns: by zone; patterns: by skill; class
trainers: by class) ask for the group first, with its count, then the choice within it; a group of one picks itself.

| Errand | Where | Work |
|---|---|---|
| 📚 Train a skill | a skill trainer the party has met (and who teaches now): pick the skill (with the PC's level), then the trainer if more than one teaches it | TU toward the next trained level (normal cost: 10 × the level), gold paid when sent |
| 🎓 Train a class | a class trainer the party has met, in a class they'd teach the party in person now (the NPC around and not hostile, `"trainsConditions"`, the class's `"conditions"`); only for PCs with level points | 3 TU a level; spends one level point a level (up to the points they have and the class's max level). Attribute gains, new abilities and the class's `onTrain` reactions as normal |
| ⛏️ Gather | a gathering point found (a location, or a story encounter seen before) | one roll per point TU (usually 1), with the normal gathering rules (level, Luck, class perks) |
| 🔪 Hunt for materials | an explorable place the party has been | 1 TU a roll of a combat-gathering skill on a monster that lives there (near the area's level; no bosses) |
| 💰 Hunt for loot | an explorable place the party has been | 1 TU a monster's loot (its own, type, race, zone and global drops) |
| 🪙 Work for gold | Home | 1 gold + 1 per 2 levels, a TU |
| 🤝 Work for reputation | a faction with a repeatable **daily** quest that gives reputation (its giver met) | 10 reputation a TU |
| 🔨 Craft | Home | the pattern's TU a craft, normal odds; the materials are set aside when sent |
| 🔓 Open lockboxes | locked chests (items whose use is a `pickLock`) from the stash and the inventory, set aside when sent; only for PCs with Lockpicking | at Home, 1 TU a lock (the chest's `tu`); one try at each lock with the normal odds (`lockOdds`, the chest's `level`). Opened chests roll their table; the loot and any chests still locked go to the stash |
| 🔧 Repair | Home | broken gear from the inventory (set aside), the normal repair rolls |
| 🐾 Tend the pets | Home | every pet not with the party: 0.1 × its level (at least 1) XP a TU |
| 🏷️ Sell at market | a shop the party has found that buys | the chosen items (all of each; 📦 = from the stash first, then the inventory) at that shop's normal rate; 1 TU per kind of item. The gold goes to the stash |
| 📦 Courier run | a market town found (a non-explorable place with a shop, not Home); the Merchant's Guild must not hate the party | travel back + 2 TU of work: (2 + the area's level) gold and 15 Guild reputation a TU of work |
| 📖 Study | Home | 0.1 × the PC's level (at least 1) XP a TU: very slow |
| 🔭 Scout a zone | a zone the party has been to | 1 TU: reports the zone's weather, state and events running or due. Reveals nothing new |

## Travel distances

Connections between locations have a **distance**: how many times the player must **Explore** at the current
location before they can travel there. Until then, the **Go to** button is greyed out with a counter
(**🔍 2 more**). The count resets when you arrive somewhere new, and every Explore counts, even one that finds nothing.
Arriving somewhere new clears the screen, like Explore.
```json
"connections": [{ "id": "forest", "distance": 2 }]
```
Connections are one-way, so give the destination its own connection back (the content check warns if the two distances differ).
A plain id like `"forest"` (the older format) means distance 0, available right away. In the location editor, each
connection has a Location and a Distance. A **path** encounter that finds a far-off place says how many more Explores
are needed instead of offering to travel there at once. The `travel` effect (story choices) ignores distance.

## Usable items

Any item can have a **Use** ability:
```json
{ "id": "fire_bomb", "type": "consumable", "charges": 1,
  "use": { "when": "battle", "target": "enemy", "cost": 8, "effects": [{ "type": "damage", "amount": [4, 6] }] } }
```
- **when:** `anywhere` (default), `battle` or `outside`. **target:** `self` (default), `enemy` or `engaged` (enemy targets only work in battle).
  **cost:** AP in battle (default 5).
- **effects:** battle effects (`heal`, `damage`, `restoreMp`, `gainAp`, `addBuff`, `removeBuff`, `text`, with `"target"` `self`/`other`)
  or story effects (`giveItem`, `setFlag`, `giveXp`, `rollLoot`…).
- **charges** (default 1): each use spends one; at 0 it can't be used. **consumable** items are destroyed at 0 charges (items of type
  `consumable` are consumable unless `"consumable": false`); others stay, spent. Charges are tracked per copy and stay with an item
  when you equip or unequip it.
- **Attacking with an item:** the use effect `{ "type": "attack", "name": "thrown knife", "damage": [1, 3],
  "damageType": "piercing", "ranged": true, "accuracy": 0.05 }` makes a real attack, like a weapon's: it rolls to
  hit, scales with Strength, can crit, and triggers procs. `ranged` (the default) hits any enemy; `false` follows the
  melee rules. The example **Throwing Knife** (a consumable, 5 gold, used up when thrown) works this way; it replaced
  the equippable Throwing Knives, and older saves turn each old Throwing Knives into 3 Throwing Knife.
- **Where to use them:** in battle, a **🎒 Use Item** card appears among the basic actions whenever the party has something usable; it opens
  a list of items (and targets) with their AP costs. Outside battle, use items from the **Inventory** (Use button). **Gear** with a Use
  ability can only be used **while equipped**: from the Use Item list in battle, or the **Use** button on the Equipment tab.
- Item details show the Use ability and charges ("Use (battle only, on any enemy, 8 AP in battle): 4–6 damage · 1 charge, used up when empty").
- **`"charges": "unlimited"`:** never spent (Iuor's Pocketwatch).
- **`"use": { "tu": 1 }`:** outside battle, using it costs the party leader that many TU.
- **Once a game day:** `"use": { "conditions": [{ "type": "notDoneToday", "key": "<k>" }], "blockedText": "…" }` with
  `"mark": "<k>"` on the recall effect (the cooldown starts on a trip, not on binding).
- **Recall** (the `recall` effect, `src/engine/recall.js`): the whole party, followers included, moves at once. No travel
  time and no leave hooks; a maze (Lost) is left behind, and quests that must stay in a zone fail as usual. Never mid-encounter,
  and an item that couldn't go anywhere (already there, nothing bound…) is refused, not spent.

  | `"to"` | Where | Item |
  |---|---|---|
  | `home` | the party's Home | **Potion of Recall** (uncommon, 40 g: Aurelie Vance, Old Mother Hubb, Hearthmother Ulla; and 1 in 50 humanoid enemies drop one: the humanoid mob type's `extraLoot`) |
  | `home`, in battle | escapes the fight to Home; everyone gets **Exhausted** (−2 STR/AGI/DEX/CON, 2 h). Not vs a boss or in a challenge (the scroll isn't spent) | **Scroll of Homecoming** (uncommon, 60 g, 6 AP: Aurelie, Hubb, Ulla) |
  | `bound` (`key`, `bindText`) | first use binds to the place (`state.boundPlaces`), later uses go back; the Equipment tab shows where | **Iuor's Pocketwatch** (rare trinket, curious trinkets; once a game day, 1 TU) |
  | `sanctuary` | the last Sanctuary visited (`state.lastSanctuary`) | **Waystone Shard** (uncommon, 25 g: Aurelie, Hannelore, Tibbs) |
  | `previous` | the place before this one (`state.prevLocation`) | **Hourglass of the Last Step** (rare trinket, curious trinkets; once a game day, 1 TU) |
  | `entrance` | out of a maze (back where the party came in) or an Endless Dungeon run (to the exit, ending it) | **Rope of Retreat** (common, 12 g: Hubb, Hannelore, Hakon, Tamsin) |
  | `waypoints` (`tu`) | a menu of the party's waypoints (`state.waypoints`, up to 3) | **Wayfinding Compass** (epic trinket, rare treasures; once a game day, 1 TU a trip) |
  | `place` (`location`) | a fixed place | **Way-Runes** (rare, 3 charges, 1 TU each, 200 g) |

  Nothing binds or sets a waypoint inside a dungeon or at a temporary event place (a place with no roads of its own).
- **Waypoint Needles** (`{ "type": "setWaypoint" }`): mark where the party is as a waypoint; with three set, a menu asks
  which to replace (or gives the needle back). They drop from the global `waypoint_needles` table (3% a kill), which is
  only rolled while someone in the party wears a Wayfinding Compass: global tables can have `"conditions"` (here the new
  `{ "type": "equipped", "item" }` condition).
- **Way-Runes:** one for each faction with a home, sold by a faction NPC there once the party is a **Close Ally** (shop item
  `conditions`): Greenwood Village (Mara), the Adventurers' Guild (Halvard), the Azure Conclave (Halcyon Marr), the Radiant
  Order (Prelate Maudra), the City Guard (Ulrike Stahl), the King's Guard (Lieutenant Corra), the Gilded Chamber
  (Corisande), the Merchants' Guild (Odile), Nestor's bandits (Tibbs), the Rookery (Magpie), the Thornfang (Nettle), the
  Encampment (Amira), the Well Council (Tamsin), the Saltreach Company (Brennic Vane), the Lamplighters (Ilyas), the
  Hissing Tide (Vashe), the Cinder Court (Ignar), the Iron Tusk (Grell), the Hollow Eye (Kett), the Gnawbone (Nettlebite),
  the Pale Lanterns (Muro) and the Greyhelm (Ulla). Not the nomads (Sirocco Clans), the Qasrimari consulate or the hidden
  factions.
Rules are in `src/engine/itemUse.js`.

## Loot

**In the log:** a line about getting an item (loot, a reward, a purchase: "Ash receives Rusty Sword") shows the item's
name as a chip: hover, focus or tap it for the full tooltip. Dropped gear becomes a piece a moment later (rolling any
modifiers and sockets); the line remembers which piece (`icon.pieces`), so its tooltip shows that piece while the party
still has it, else the plain item.

**Loot tables** (`content/lootTables/`, admin-only, hidden from players) are weighted lists. Each roll picks one entry:
```json
{ "id": "greenwood_finds", "name": "Greenwood finds", "entries": [
  { "item": "herb", "weight": 5, "count": [1, 3] },
  { "table": "common_gear", "weight": 2 },
  { "nothing": true, "weight": 8 }
] }
```
An entry is an **item** (with an optional count, either a number or `[min, max]`), a roll on a **sub-table**, or **nothing**.
Nothing-entries set the odds of no drop. The editor shows each entry's chance per roll, and the content check catches
sub-tables that loop back on themselves.

**Loot calls** use a table anywhere loot drops: `"table"` (or inline `"entries"`), `"rolls"` (default 1),
`"extraRollChance"` (chance of one additional roll) and `"chance"` (chance it happens at all).
- **Encounters and choices:** `{ "type": "rollLoot", "table": "common_gear", "rolls": 1, "extraRollChance": 0.5 }`.
- **Monsters** drop loot when killed (one that flees drops nothing). Each has:
  - its **built-in loot**: `"loot": { "rolls": 1, "extraRollChance": 0.25, "entries": [...] }`
  - a **mob type** (`"type": "beast"` → `content/mobTypes/`), whose `"loot"` table is rolled with the type's `"chance"` (default 0.5)
  - its **race** (`"race": "wolf"` → `content/races/`), whose `"loot"` table is rolled with the race's `"chance"` (default 0.5),
    as well as the type's. Shared drops go on the type, race-specific ones on the race (wolves: fangs and pelts).
  - the **zone** of the location where it died (`"zone": "greenwood"` on the location → `content/zones/`),
    whose `"loot"` table is rolled with the zone's `"chance"` (default 0.05). The zones' tables:
    - **Greenwood finds** (5%): herbs, potions, common gear, the Lost Locket.
      Using the **Lost Locket** starts **The Lost Locket**: a portrait of Jory inside says it's Marta's. Take it to Marta's
      Cottage (the quest opens the way; Marta is home while it's active), hand it over and turn it in for a roll on
      **Rare treasures**, Greenwood Village +100 and a little XP. Once it's returned (or while one is carried) no more lockets drop.
    - **Isaborne finds** (5%): gold, potions, common gear and the **City Map Fragment**. Using a fragment discovers one
      basic city location you haven't found (one normally found by exploring, with no reputation, quest or other
      condition), reached from a part of the city you already know. Fragments only drop, and can only be used, while
      such places are left.
    - **Endless Dungeon finds** (10%): 1–5 extra prize tickets, or (1 drop in 6) **Portable Stairs**: used in the
      dungeon, they make the Stairs Down appear on the current floor. Not on guardian floors (every 5th), and not once
      the stairs are already found; it isn't used up when it can't unfold.
  - every **global** loot table: any table with `"global": { "chance": 0.01 }` (optional `"rolls"`, `"extraRollChance"`)
    is rolled for every monster killed anywhere in the game. In the loot table editor, fill in **Global drop → Chance per kill**.
    `"minLevel"` / `"maxLevel"` limit it to monsters of those levels (the monster's own level, never the party's), as the
    gear-set tables do.
  - its **extra loot**: `"extraLoot": [{ "table": "pristine_wolf_pelt", "chance": 0.5 }]`, further loot calls each rolled on its own
    (Old Greymaw: a guaranteed trophy in `"loot"` plus a chance at a Pristine Wolf Pelt)
  - the **battle location's extra loot**: a location's `"extraLoot"` (same loot calls) is rolled for every monster killed
    there, whatever it is (the Blackroot Mire's areas: a 2% Dragon Sign)
  - Per-monster overrides: `"typeLootChance"`, `"raceLootChance"`, `"zoneLootChance"`, `"globalLootChance"` (0 = never).
Defaults and the rules are in `src/engine/loot.js`.

Conditions can be grouped: `{ "type": "all", "conditions": [...] }` passes when all of them do (handy inside `"any"`).

## Items and gear

Items have a **type**, which sets their Inventory section: `gear`, `consumable`, `crafting`, `quest` or `misc` (Other, the default).

**Quest items belong to quests** (`src/engine/questItems.js`). An item of type `quest` is linked to the quests that use it:
found automatically (the item in a quest's goals, conditions or "on accept" effects), plus the item's own `"quests": [ids]`,
plus `"startsQuest": id`. A quest item that no quest uses shows under 📦 Other, and the validator warns about it.
- **`startsQuest`**: the quest starts the moment the party has the item (from any source). Pair it with a quest that has
  `"autoComplete": true` and a `progress` goal: every choice that takes the item (`takeItem`) also has a `questProgress`
  for it, so the quest finishes on its own when the item is handed over. No NPC is needed to turn it in.
- **Removal:** when a quest is turned in, its quest items leave the inventory ("…it's no longer needed"), unless a
  repeatable quest uses them (phylactery shards), another linked quest isn't finished yet (the Seal Texts for The Sleeper's
  Hold), the goal says `"keep": true` (the Bone Key still opens the Sealed Door), or the item says `"keepAfterQuest": true`
  (extra Dragon Signs, which Sergeant Aldric buys afterwards).
- On the Inventory screen a quest item's card says which quests it is for ("📜 For …"); hover or tap a quest's name for
  the quest: where it stands, its description, its goals with progress, and who takes the turn-in.
- Tooltips open below their item. One that would be cut off (by the window, or by a scrolling panel such as the log or
  the inventory) is lifted out of the panel and put below or above its item, whichever side of the window has room, and
  kept inside the window; it is placed again after a redraw or a scroll: `src/ui/tipPlacement.js`.
- The validator also flags an Other (`misc`) item that a crafting pattern uses: it should be `crafting`.
- Items that only look like quest items are `misc`: permanent passes (the Trading License, Krunk's VIP card, the Writ of
  Audience, the Undercroft map) and sell-only trophies (Gharrak's Bone Crown, the Drowned Idol).
- Item quests: Property of Krunk's Arena (the collar), The Lost Signet (Orrin Vale, or sell it to
  Old Sallow for 60 gold), An Omen of the Sleeper (repeatable), and one **Evidence** quest per proof that discredits a
  faction (repeatable, since the Restoration cycle brings the proofs back): make it public at the Crier's Press, or take
  it to a rival faction's leaders.
Gear has a **slot** and optional bonuses and a weapon attack:
```json
{ "id": "rusty_sword", "type": "gear", "slot": "main_hand", "attack": { "name": "Slash", "damage": [2, 4] },
  "bonuses": { "attributes": { "strength": 1 }, "hp": 0, "mp": 0 } }
```
Bonuses add to attributes and max HP/MP while equipped. A weapon's `attack` replaces your Basic Attack (main hand wins over off hand).

**Slots:** Head, Neck, Shoulders, Chest, Arms, Main Hand, Off Hand, Legs, Ring ×8, Feet, Back.
A different layout (e.g. a non-humanoid race) goes in `game.json` → `"player": { "slots": ["head", { "type": "ring", "count": 2 }, "tail"] }`.
Extra slots can be granted in play with `{ "type": "addGearSlot", "slot": "ring", "name": "Blessed ring" }`.

**Two-handed weapons:** `"twoHanded": true` on a main-hand weapon (the example **Short Bow**). It needs both hands:
equipping it puts whatever is in the off hand back in the bag, and equipping something in the off hand puts the
two-handed weapon back. While one is held, the Off Hand slot reads "✋ Both hands are on the Short Bow".

**Equipping:** on your character page's **Equipment** tab (click your character in the sidebar), each slot shows what's worn, an **Equip…/Swap…** picker of fitting gear
from your pack, and **Unequip**. Gear items in the Inventory also have an **Equip** button. You can't change gear during a battle.
Equipped items leave the inventory and come back when unequipped.
The Equipment tab and the Inventory show each gear item's full details: rarity, description, slot, bonuses, weapon attack, procs,
buffs it grants and the **special action cards it adds to your deck** ("🃏 Adds to your deck: Power Strike ×2"). Slot names, item types and the rules are in `src/engine/gear.js`.

## Procs

Gear (while equipped) and monsters/NPCs can have **procs**: a chance for a special effect when something happens in battle.
```json
"procs": [{ "name": "Ember Burst", "on": "hit", "chance": 0.2, "effects": [{ "type": "damage", "amount": [2, 3] }] }]
```
- **Triggers (`on`):** `round` (start of each round), `battleStart`, `attack` (hit or miss), `hit`, `miss`, `damaged` (hit by an attack), `dodge` (an attack missed you), `kill`.
- **Effects:** `damage` (default target: the other creature, e.g. whoever hit you for `damaged`), `heal`, `restoreMp`, `gainAp`,
  `addBuff`, `removeBuff` (default target: self) and `text`. `"amount"` is a number or `[min, max]`; `"target"` is `"other"` or `"self"`.
- `"chance"` is 0–1 (blank = always). Procs never trigger other procs.
- The battle log shows "Your Ember Blade's Ember Burst triggers!" with the result. Item summaries and the creature
  stats popup list procs ("20% on hit: Ember Burst (2–3 damage)"). The editor has a Procs list on gear, monsters and NPCs.
New trigger points and effect types go in `src/engine/combat/procs.js`.

## Buffs and debuffs

Buffs are content (`content/buffs/`, **Content → Buffs** in admin mode). Any creature can have any number of them.
```json
{ "id": "poisoned", "name": "Poisoned", "icon": "🤢", "kind": "debuff", "stackLimit": 3,
  "duration": { "type": "rounds", "amount": 3 }, "onExpire": "stack",
  "bonuses": { "attributes": { "agility": -1 } },
  "procs": [{ "name": "Venom", "on": "round", "effects": [{ "type": "damage", "amount": 1, "target": "self" }] }] }
```
- **kind:** `buff` (green border), `neutral` (yellow) or `debuff` (red).
- **debuffType** (debuffs only): `physical` (default) or `magic`. Whenever a debuff is applied, the creature has a
  **CON ÷ 200** (physical) or **CHA ÷ 200** (magic) chance to resist it (20 → 10%; 200+ → immune). Gear and innate buffs can't be resisted.
  The stats sheet shows each creature's resist chances. The divisor is `DEBUFF_RESIST_DIVISOR` in `rules.js`.
- **stackLimit:** default 1; `0` = unlimited. Adding a buff that's already there adds stacks (up to the limit) and restarts its timer.
- **bonuses** (per stack) change stats; **procs** work like gear procs and fire once per trigger. The new **`round`** trigger fires at
  the start of each battle round, and outside battle each time you regenerate (Explore, travel), e.g. for poison or regeneration.
  If round damage drops you to 0 HP outside battle, it counts as a defeat: you wake up at the respawn point with half HP.
- **duration:** `rounds` (also ticks down outside battle each time you regenerate, on Explore and travel), `combats`
  (ticks at the end of each battle), `time` (`amount` = real-time minutes), or `ongoing`.
- **onExpire:** `stack` (lose one stack, timer restarts; the default) or `all`.
- **Giving buffs:** the effect `{ "type": "addBuff", "buff": "blessed", "stacks": 1 }` (and `removeBuff`, which removes all stacks
  unless you give `"stacks"`). It works in story choices (on the player) and inside procs (`"target": "other"` or `"self"`).
  Gear grants **ongoing** buffs while equipped (`"buffs": ["keen_eyes"]`), and monsters/NPCs can have innate `"buffs"`.
  These last as long as their source, whatever the buff's own duration.
- **On screen:** sidebar cards show half-size buff icons with stack counts. Hover for the name and stacks; click or tap for details.
  The creature popup and your character page list every active buff with stacks, time left, effects and how it ends.
- Console tip: `game.addBuff('poisoned', 2)`. The rules are in `src/engine/buffs.js`.

## Tags

Any object (locations, encounters, monsters, NPCs, items, loot tables, mob types, zones, buffs) can have **tags**:
`"tags": ["outdoor", "magic"]`. Tags are content too (`content/tags/`): create them under **Content → Tags** and pick them with
the **Tags** field at the bottom of every editor. The Content list shows each entry's tags.

Conditions can test tags anywhere conditions work (encounter tables, choices, proc conditions):
- `{ "type": "locationTag", "tag": "outdoor" }`: the current location has it (a location also counts its **zone's** tags).
- `{ "type": "creatureTag", "tag": "beast", "target": "self" }`: a creature has it (`"self"` or `"other"` in procs; the player elsewhere).
- `{ "type": "creatureRace", "races": ["skeleton", "risen_corpse"], "target": "other" }`: a creature is one of these races (in procs: a Lore of Ruin hit only against the undead).
  A creature's tags = its own + its buffs' tags (+ for the player: equipped gear's tags and `game.json` `"player": { "tags": [...] }`).
- `{ "type": "equippedTag", "tag": "magic" }`: the player has equipped something with that tag.

**Procs can now have conditions**, e.g. the sample Ember Blade's *Wildfire* only triggers outdoors:
`{ "name": "Wildfire", "on": "hit", "chance": 0.15, "conditions": [{ "type": "locationTag", "tag": "outdoor" }], "effects": [...] }`.

## Classes

Classes are content (`content/classes/`, **Content → Classes**). Players gain **level points** from character levels and spend
them at **trainer NPCs**: give an NPC `"trains": ["warrior", "scout"]`, and whenever you're talking to them in a story encounter
a **🎓 Train** button appears. The trainer screen shows each class with your level, a summary, a **level-by-level** table
(what each level gives and when abilities arrive), and a **Train** button (1 level point per class level).
```json
{ "id": "warrior", "name": "Warrior", "icon": "⚔️", "maxLevel": 0,
  "attributePoints": [{ "attribute": "strength" }, { "from": ["constitution", "strength", "agility"] }],
  "abilities": [
    { "name": "Toughness", "level": 1, "every": 3, "bonuses": { "hp": 2 } },
    { "name": "Rage", "level": 2, "procs": [{ "name": "Rage", "on": "damaged", "chance": 0.1, "effects": [{ "type": "addBuff", "buff": "rage" }] }] },
    { "name": "Thrown Practice", "level": 3, "bonuses": { "accuracy": 0.01 }, "conditions": [{ "type": "equippedTag", "tag": "thrown" }] }
  ] }
```
- **maxLevel:** 0 (or blank) = unlimited.
- **How many levels (design rule):** the more specialized a class, the fewer levels. **Basic** classes are unlimited
  (Warrior, Scout, Mage, Cleric, Rogue): a **signature** ability at level 10, and their "every X levels" abilities
  together give something at **every** level after that. **Light specialization: 7–15 levels** (Paladin and Wizard 9,
  Houndmaster 8, Gravecaller, Shadow and Druid of the Mire 7). **Heavier specialization: 4–8** (the faction and
  regional classes: Duelist, Bard, Wind Rider, Sunblade… 5; Iron Petal, Tidecaller, Cinderborn, Wayfarer 4).
  **Splash** classes (one theme, e.g. the Cleanser's cleansing): **2–5**. Any class of **5+ levels** has a signature
  ability at its **top level**, a reason to take it all the way. New signatures: Warrior **Unbreakable** (at half HP,
  once a battle: a heal, Braced ×2, Battle Fury), Scout **Deadeye Shot**, Mage **Meteor**, Cleric **Miracle**, Shadow
  **Death's Shadow** (crits deal dark damage and Bleed), Druid of the Mire **Heart of the Mire** (enemies Entangled,
  the side Regenerating), Glamourweaver **The Dusk Glamour** (enemies Dusk-Glamoured), Moonblade **Full Moon Dance**.
- **Trainers show only what's unlocked:** an NPC counts as a class trainer (the 🎓 marker, the Train button, the
  people list) only once one of their classes is unlocked (its `"conditions"`, and their `"trainsConditions"`), and
  the trainer screen lists only unlocked classes. A skill teacher shows only once their `"teachesSkills"` conditions
  hold, and a shop only while it has something for sale (`npcServices` in game.js).
- **Rogue** (`rogue`, unlimited): taught by **Vessa Crane**, a former Thornfang turned village bookkeeper (her own
  encounter in Greenwood Village). Her quest **A Light Touch** (after Wolf Cull): while it's active, Thornfang
  toll-takers turn up in the Greenwood Forest; lift 3 purses (a CHA / DEX / AGI challenge; getting caught means a fight
  that doesn't count). Sneak Attack, Nimble Fingers (+1 DEX every 2 levels), Light on Their Feet (+1 AGI and +1% dodge
  every 2), Dirty Fighting, Evasion, Lucky Break (every 4), Cut and Run (Vanish), Opportunist, Ghost in the Crowd, and
  the signature **Vanishing Act** at 10.
- **attributePoints:** what *every* level gives (usually 2 points total). Each grant is a specific `"attribute"`, a random one `"from"`
  a list, or `"random": true` (any), with optional `"points"` (default 1). Random points are rolled when you train and saved.
  Blank = 2 random points.
- **abilities:** received at `"level"`, and again every `"every"` levels if set. **Stat boosts** (`"bonuses"`: hp, mp, attributes,
  accuracy, dodge, damage) add up each time received. Optional `"conditions"` (e.g. `equippedTag`) limit when stat boosts apply.
  **Procs** and ongoing **buffs** (`"buffs": [...]`) apply once you have the ability.
- Your character page's **Summary** tab lists your level in each class, the attribute points it has given you, and each ability (×times) with its effect.

**Perks** (`"perks"` on an ability, `classPerks()` in `src/engine/classes.js`) improve skills and gear outside battle. Numbers add up
per time received:
- `"craft": { "alchemy": { "success": 0.1, "masterwork": 0.02, "loss": -0.03, "extra": 0.25 } }`: craft success, masterwork
  (or extra-charge) chance and the chance of losing the components on a failure, and a chance of one extra item from the
  same materials, per crafting skill (or `"all"`). Gear can carry the same `"craft"` block (while worn).
- `"gather": { "archaeology": { "extraRoll": 0.2 } }`: a chance of a second find when gathering with that skill.
- `"repair": { "chance": 0.15, "noDestroy": true }`: this character's repairs.
- `"partyBreakFactor": 0.5`: the whole party's gear breaks this much as often (the lowest in the party counts).
- `"noTaintOnBreak": true`: this character's own gear gains no Taint when it breaks.
- `"potionPotency": 0.5`: potions this character uses in battle heal or restore MP 50% more.

**Skill classes** grant their skills through abilities (`"skills": [{ "skill": "alchemy", "levels": 1 }]`, every level), so
they are an alternative to a trainer: no skill is needed to start them.

| Class | Trainer and unlock | Skills (level 5) | Highlights |
|---|---|---|---|
| 🧪 Potionmaker | Mistress Aurelie Vance, the Crooked Alembic (Trade District, found by exploring); quest **A Clean Distillate** (gather glowcap lichen in the Sewers, sea lavender on the Shoreline and gravebloom in the Plague Pits, each an encounter found by exploring) | Alchemy 5, Herbalism 2 | +10% Alchemy success, 25% extra brews, +2% extra-charge chance; potions 50% stronger in battle; Volatile Flask cards; a Field Draught in hand each battle; poison resistance |
| 🛡️ Master Armorsmith | Master-Armourer Ulrike Stahl, City Garrison; Friendly with the City Guard | Blacksmithing 5, Leatherworking 2 | +15% repairs that never destroy; party gear breaks half as often; +2% masterwork; Shore Up and Sunder cards; damage reduction; no Taint on their own breaks |
| 📜 Mystic Historian | Ottoline Marsh, Antiquarian, the Auction House; quest **Provenance** (take a sun-disc from the wall niches in the Saltreach's Sun Vaults) | Archaeology 5, Scribing 2 | 20% second finds digging; 25% extra scrolls; Echo of the Fallen and Call the Honoured Dead (a Spectral Guardian) cards; +1–3 force damage against undead, spirits and constructs (the `creatureRace` condition); enemies start Read |

**Support classes:**

| Class | Trainer and unlock | Levels |
|---|---|---|
| 🪕 **Bard** (CHA) | Fennick Larkspur, the Millwheel Inn (Kedric Valley); quest **The Lost Verses**: learn three songs in story challenges (the Woodcutters' Round in the Greenwood Forest, the Reapers' Lament on the King's Road, the Sailor's Farewell on the Isaborne docks), then win a 4-step performance at the inn | 1 Battle Hymn ×2 (party: +1 damage, +5% hit, 3 rounds) · 2 Soothing Refrain ×2 (party heals 2–4) · 3 Song of Swiftness (party +2 AP, +5% dodge), +2 CHA · 4 Anthem of Valor (party +3 STR, +3 CON, +8% crit) · 5 Overture (every battle opens with Battle Hymn), +1 hand size |
| 💧 **Cleanser** (WIS) | Sister Maren Ashby, Mother Brindle's Soup Kitchen (Isaborne slums); quest **The Pits Made Clean**: cleanse three fouled wells in the Plague Pits (story challenges; each success raises a plague ghoul fight) | 1 Purge ×2 (strip an enemy's newest buff) · 2 Cleansing Touch ×2 (cleanse 2 debuffs from the user or an ally, heal 2–3) · 3 Purity: +2 WIS, +1 CHA, +1 CON (better debuff resistance) · 4 Purging Wave (one buff from every enemy, 1–3 light damage each) · 5 Font of Purity (each round, 35%: cleanse one debuff from everyone on the side) |

The **`dispel`** effect (`{ "type": "dispel", "kind": "buff" | "debuff", "count": 1 | "all", "target"? }`, newest first)
never touches gear/race/class-granted buffs or a buff marked `"dispellable": false` (Disorganized).

**New combat stats** (usable in gear, buff and class bonuses): `"accuracy"` (0.02 = +2% hit chance), `"dodge"` (0.02 = attackers −2%)
and `"damage"` (flat extra damage per hit).

## Special actions (cards)

Every creature always has the basic actions (**Attack**, **Advance**, **Withdraw**, **Flee**, **Delay**) plus a **deck of special actions**.
In battle each creature **draws 3** cards at the start and **1 more each new round**; cards in hand are usable (they appear as
buttons with their icon). A used card goes to the **discard** pile, and an empty deck is refilled by shuffling the discard pile.
**Blank cards:** a deck with fewer than 10 cards is topped up to 10 with blanks in battle. Drawing a blank gives nothing (it
goes straight to the discard pile), so a creature with only one or two cards doesn't redraw them every round: a single
card turns up about as often as one card in ten. A creature with no cards at all has no deck.

Special actions are content (`content/actions/`, **Content → Special actions**):
```json
{ "id": "shield_bash", "name": "Shield Bash", "icon": "🛡️", "type": "attack", "cost": 10, "physical": true, "target": "engaged",
  "effects": [{ "type": "strike", "multiplier": 0.8 }, { "type": "addBuff", "buff": "dazed", "target": "other" }] }
```
- **type:** `attack` (red border), `defense` (green) or `utility` (grey). **cost:** AP. **physical:** DEX makes it cheaper.
- **target:** `engaged` (melee: your melee target or an enemy targeting you; the default for attacks), `enemy` (any enemy, i.e. ranged) or `self` (the default otherwise).
- **effects** run in order: `advance` (the target becomes your melee target, as with Advance; the wolves' Lunge uses it), `taunt` (you become the target's melee target, so it turns to fight you; the Warrior's level 5 Taunt card uses it. A target that can't move, or a grounded one when you're flying, ignores it), `strike` (a weapon attack using your Basic Attack's hit chance and damage, with `multiplier`, `accuracy`
  and `bonus`; it triggers on-hit procs), plus the proc effects `damage`, `heal`, `restoreMp`, `gainAp`, `addBuff`, `removeBuff`, `text`.
- **Curses:** the effect `addCards` (`card`, `count`, `into`: `deck` (shuffled in, the default) | `hand` | `discard`; default
  target: the other creature) puts cards into someone's deck for the rest of the battle only. A card with `"curse": true` is
  never chosen by behaviors (auto-battle). The **Curse** card (`curse`: utility, 3 AP, does nothing) is dealt by the
  **Pit Gravecrone** (Plague Pits, elite, with two Shambling Corpses), whose **Crone's Hex** shuffles two into a target's deck.

**Who has which cards:**
- Monsters/NPCs: a fixed `"deck": [{ "action": "lunge", "count": 2 }, ...]`, edited in their editor. Monsters prefer attack cards,
  and play defense cards on themselves when hurt.
- A player character starts with **no cards**. They collect them from **class abilities** (`"actions"`; repeating
  abilities give more copies) and **equipped gear** (`"actions"`). On their character page's **🃏 Deck** tab they choose how many copies of each go in
  their deck. A deck needs at least **10 cards** (or all of them, if they have fewer), with no upper limit. Losing gear or classes
  removes those cards and tops the deck back up to the minimum. The sidebar shows how many cards each creature holds.
Rules and numbers (hand size, draws per round, minimum deck) are in `src/engine/combat/deck.js`.

## Quests

Quests are content (`content/quests/`, **Content → Quests**). The **whole party** takes them on. NPCs link to them:
- `"offersQuests": ["wolf_cull"]` on an NPC: talking to them (a story encounter with `"npc"` set) shows a **📜 Quests** button
  with the quests they offer (marked "new"). The button also opens quests to turn in ("✔ ready") and their quests still in progress.
- `"completesQuests": ["escort_ottilie"]`: the party turns that quest in to this NPC. If **no** NPC lists a quest here, whoever
  offered it completes it. The giver and the NPC who completes it don't have to be the same person.
- A quest's **rewards** line names each item; hovering, focusing or tapping an item reward shows the whole item (description,
  stats, what it does), both at the quest giver and on the **📜 Quests** screen.

```json
{ "id": "wolf_cull", "name": "Wolf Cull", "icon": "🐺", "description": "…",
  "offerText": "\"Put down three of them.\"", "completeText": "\"The village will sleep easier.\"",
  "goals":   [{ "type": "kill", "race": "wolf", "count": 3 }],
  "rewards": [{ "type": "giveXp", "amount": 5 }, { "type": "giveItem", "item": "healing_draught", "count": 2 }] }
```
**Goals** (all must be done, in any order):
| Goal | Fields | Notes |
|---|---|---|
| `kill` | `monster` **or** `mobType` and/or `race`, `count` | Counts enemies defeated after accepting (any battle outcome). `"race": "wolf"` counts only wolves; `"mobType": "beast"` counts any beast (owls too); both together must both match. |
| `gather` | `item`, `count`, `keep` | Counts what's in the inventory now (items found earlier count too). They're handed over on turn-in unless `keep`. |
| `escort` | `npc`, `to` | The NPC joins the party on accept ("🧭 Following" in the sidebar) and fights beside the party (the game controls them, using their attack and deck) until hurt: at **50% HP or less** they stop fighting, withdraw from melee and flee the battle (the `escape` behavior; give the NPC its own `escape` behavior to set a different threshold). One who gets away is safe and still follows the party afterwards; one killed before escaping fails the escort. Their HP carries over between fights; it regenerates on Explore and is fully restored by Rest. On arrival at `to` they leave and the goal is done. |
| `deliver` | `item`, `location`, `count` (optional), `button`, `deliverText`, `effects` (optional) | Carry an item to a place and hand it over. At `location` a **button** appears among the location's actions ("🎒 Drop off the satchel"; default "Deliver the …"), greyed out if the party doesn't have the item. Clicking it takes the item, logs `deliverText` and runs `effects`. Give the item in `onAccept`. Use this for all quest deliveries: players don't think to open the inventory and Use a parcel. |
| `use` | `item`, `location` (optional), `count` | Using the item counts from the inventory, from equipped gear, and in battle. With `location`, only uses there count. The item needs a `use`; hand it over with `onAccept`. |
| `encounter` | `encounter`, `withNpc` (optional), `count` | Counts each time that encounter happens after accepting. With `withNpc`, only while that NPC is in the party (e.g. the escort). |

Any goal can have `"text"` to replace its automatic description.

**Goals in order:** `"inOrder": true` makes each goal count only once every goal above it is done. Into the Woods uses it:
first let Ottilie gather herbs in the forest (an `encounter` goal for `forest_herbs` with `withNpc: ottilie`), then bring
her home (an `escort` goal to the village). Coming home early doesn't finish the escort; she stays with you.

**Staying in a zone:** `"stayInZone": "greenwood"` fails the quest if the party travels to a location outside that zone.

**Other fields:**
- `rewards` are ordinary effects: `giveItem`, `giveXp`, `addBuff`, `rollLoot`, `addGearSlot`, `setFlag`…
- `onAccept` effects run when the quest is taken.
- `conditions` decide when NPCs offer the quest.
- `repeatable` says when it can be taken again after turn-in (editor: the **Repeatable** dropdown):
  absent or `"never"` (once only), `"immediately"` (again straight away), `"daily"` (again the next game day), `"weekly"` (again from next game week, which starts on Solday) or
  `"flag"` (turning it in sets `"repeatFlag"`, and it's offered again once something clears that flag with
  `{ "type": "clearFlag", "flag": "…" }`). Completed repeatable quests say in the quest log when they come back.
- `timeLimit: { "amount": 8, "unit": "explores" }` (unit `minutes`, `hours` or `explores`; minutes by default).
  The quest **fails** if it isn't turned in in time. Quest cards show the time left. Real-time limits never expire mid-battle;
  they're checked when the fight ends.

**Failing:** a quest fails when its time runs out, or, for escorts, when the escorted NPC is killed or the party is defeated
(in battle or by collapsing outside one). Escorts leave, the log says "Quest failed: … (reason)", and it moves to the panel's
**Failed** list. The giver offers it again ("You failed this quest before. Try again?"). Allies take a share of battle XP like any party member.

**Chaining quests:** the `quest` condition, `{ "type": "quest", "quest": "wolf_cull", "status": "done" }`, makes follow-ups possible.
- Status `done` (completed at least once; the default).
- Status `active` (accepted).
- Status `ready` (all goals met).
- Status `failed` (the last attempt failed).
- Status `none` (never accepted).
- Wrap it in `not` for the opposite. The sample "Cleansing the Grove" quest only appears after Wolf Cull.

**📜 Quests** (top bar) appears once the party has accepted a quest. It lists active quests with each goal's progress,
the rewards, and who to turn it in to. **Abandon** discards progress, and escorts leave. Completed quests are listed below.
Quests are grouped into **collapsible sections by zone** (`"zone"` on the quest, required: the zone the work happens
in). The **📍 current zone** comes first, marked "(here)", then the other zones (those with active quests first).
**Daily and weekly quests** get a section per **faction** instead (`"faction"` on the quest: who the work is for, e.g.
City Guard, Adventurers' Guild), all at the **bottom** ("City Guard · daily & weekly"); a daily without a faction is grouped
by its category name. `"category"` is now only the storyline name (The White Hunt, The Dropped Letter…), shown on the
quest's tooltip. Sections with active quests start open, with a counts line ("1 active · 2 done"); the others start
closed. Taps are remembered on that device, and a search opens the sections it finds things in. The All / Active /
Completed / Failed filters apply inside the sections. The log opens on **Active** quests only; **All** or **Completed**
shows the finished ones. The validator requires a known zone, and a known faction when set.
(The zones and factions of the 531 existing quests were filled in from where each quest is offered, turned in and
worked, and from the reputation its dailies pay.)
The story log reports progress ("Wolf Cull: Defeat Wolf 2/3") and "… is ready to turn in to Old Man".

Some of the sample quests:
- Wolf Cull (kill), from the Old Man.
- Warm Cloaks (gather), from Guild Trainer Brenna (at the Guild Hall).
- Into the Woods (escort, 8-Explore time limit): offered by **Ottilie** (a new village encounter) and turned in to the Old Man.
- Cleansing the Grove (progress), from **Father Komen**, the priest at the village shrine. While it's active the
  **Tainted Grove** encounter can turn up in the Greenwood Forest (weight 3, gone once the quest is ready); its
  "Sprinkle the Shrine Water" choice has the effect `{ "type": "questProgress", "quest": "shrine_water" }`, which
  advances the quest's `{ "type": "progress", "text": "…", "count": 3 }` goal. Finishing it lets him train the
  **Cleric** class (Mending Prayer, Smite, Battle Blessing; WIS and mana; `trainsConditions` on the NPC plus the class's own
  `conditions`).

The code is in `src/engine/quests.js`.

## Reputation and factions

**Inventory page:** items are alphabetical within each section (gear pieces by their base item's name, so a "Keen Iron
Dagger" sits with the Iron Daggers). Every item card is the same width (240 px; on phones the full width of the panel)
and as tall as its text needs. Nothing inside a card can widen it: a long name is cut short with "…" (the tooltip has
it) and long text wraps, so the pack never scrolls sideways.

**Reputation page:** factions are grouped by their primary zone (the faction's `zone`): the zone the party is in comes
first (marked "here"), then the zones' order; any without one under "Elsewhere". Alphabetical within each zone. Each zone
folds open and closed from its header (remembered on the device); by default the current zone is open and the rest are
closed, and searching opens every zone with a match. On phones each faction card takes the full width.


Factions are content (`content/factions/`, **Content → Factions**): name, icon, description and `startingReputation`
(default 0). The party has one reputation value per faction, from **−10000 to +11000**:

| Value | Rank | | Value | Rank |
|---|---|---|---|---|
| −10000 | Arch-nemesis | | 1000+ | Friendly |
| −5000 or lower | Enemy | | 3000+ | Honored |
| −3000 or lower | **Hated**: members attack | | 5000+ | Close Ally |
| −1000 or lower | Disliked | | 10000–11000 | Champion (the 1000 past 10000 are a cushion: a small loss doesn't drop the rank; the bar shows it) |
| −999 … 999 | Neutral | | | |

- **Belonging:** NPCs (and monsters) can have `"faction"`. If the party is **Hated or worse** with an NPC's faction, talking to
  them (a story encounter with that `npc`) turns into a fight against that NPC instead. Their stats popup shows their faction and your rank.
- **Gaining and losing:**
  - The effect `{ "type": "reputation", "faction": "greenwood_village", "amount": 250 }` works in quest rewards, story choices,
    `onVictory`, item use and anywhere else effects go.
  - On kill: monsters/NPCs with `"reputation": [{ "faction": "…", "amount": -100 }]` change it each time one is killed
    (whatever the battle outcome). Add `"zones": ["greenwood"]` to count it only for kills in those zones: the wolves give Greenwood Village reputation only in the Greenwood, not when they turn up elsewhere (such as from Krunk's crates at the Isaborne docks).
  - Small encounter gains are at least 5: the 136 encounter choices that gave +1 or +2 now give +5 or +10.
  - The log shows each change and every new rank ("You are now Hated with Thornfang Bandits. Members… will now attack you on sight!").
- **Requirements:** the condition `{ "type": "reputation", "faction": "…", "min": "friendly" }` works on encounters, choices,
  quests, loot and procs, and on classes. `min`/`max` take a number or a rank id
  (`arch_nemesis`, `enemy`, `hated`, `disliked`, `neutral`, `friendly`, `honored`, `close_ally`, `champion`).
  `max` with a rank means "that rank or worse": `"max": "hated"` = −3000 or lower.
  - **Classes** have a new **Training requires** field (`"conditions"`). Trainers show the reason when it isn't met
    ("Requires: Friendly or better with Greenwood Village").
- **🏛️ Reputation** (top bar) lists every faction the party has met a member of (or has reputation with): rank, value, and a
  bar to the next rank.

Samples:
- **Greenwood Village** (the village NPCs): wolves give +25 each and quests give +150 to +300.
  - At **Friendly**, a village feast encounter appears, and Guild Trainer Brenna will train **Scout**.
- **Thornfang Bandits** start Disliked (−2000). **Rook** collects a toll on the forest road:
  - **Pay the toll (5 Gold)**, only shown if the party has 5 Gold: +300 Thornfang reputation.
  - **Tell her to get lost**: −1500. If that leaves the party Hated or worse (it does from the starting −2000), she
    whistles up her friends and attacks at once.
  - **Plead with her**, once per character: *"You are new here... we will let it slide this time."* She lets you go.
  - At **Friendly** or better she just waves you through (a separate, toll-free encounter).

  Once the party is Hated she attacks on sight. Her attacks use her **hostile encounter** (an NPC's `"hostileEncounter"`,
  editor: **When hostile, start**), **Thornfang Ambush**: Rook plus Thornfangs rolled from a threat table (Cutthroats,
  Lookouts and Brutes). Without one, a hostile NPC fights alone. Killing her is −500 bandits and +250 village.

The code is in `src/engine/reputation.js`.

## Currency and shops

**Currencies are items** of type `currency`, which appear in their own Inventory section. The sample is **Gold** (`content/items/currency.json`).
- They drop from loot tables (`{ "item": "gold", "count": [2, 6] }`) and are given or taken with `giveItem` / `takeItem`.
- The main currency (`"currency"` in `game.json`, default `gold`) shows in the Inventory and at shops.
- You can add more currencies (tokens, gems…): a shop can trade in any of them.
- Gold for sentient creatures comes from the mob type **Humanoid**. It rolls the `coin_purse` loot table (80% chance; 2–6 Gold,
  sometimes 8–15). Give a monster or NPC `"type": "humanoid"` and it carries gold. Beasts don't.

**Item value:** items have a `"value"` in the main currency (shown in the Inventory as "worth 10 Gold"). Items with no value, quest
items and currencies can't be sold.

**Shopkeepers** are NPCs with a `shop` (**NPC editor → Shop**):
```json
"shop": { "greeting": "\"Potions, blades…\"", "sellRate": 0.5,
  "items": [ { "item": "healing_draught" }, { "item": "fire_bomb", "stock": 3 },
             { "item": "ember_blade", "price": 100, "stock": 1, "conditions": [{ "type": "reputation", "faction": "greenwood_village", "min": "friendly" }] } ] }
```
- Talking to them shows **🛒 Shop**. The **Buy** tab lists their wares with prices; the **Sell** tab lists the party's sellable items.
- Shop settings:
  - `price` defaults to the item's `value`.
  - `stock` is the total the shop will ever sell (blank = unlimited; it doesn't restock yet).
  - `conditions` hide an item until they're met.
  - `currency` defaults to Gold.
  - `"buys": false` (the editor's "Only sells" box) makes a shop that won't buy.
  - `sellRate` is the share of value paid to the party (default 0.5, rounded down, minimum 1).
- **Sell all useless items:** the Sell tab starts with a button that sells, in one go, every item that's only good for
  its price, at that shop's rate (the button shows the count, the total and the list). An item counts if it's marked
  `"sellOnly": true` (editor: **Only good for selling**) or its description uses the house wording "Of no use but its
  value" (54 items today); gear, consumables, recipes, gems, quest items, currency and usable items never do, and
  `"sellOnly": false` opts an item out. Validation warns if such an item is needed anywhere (a recipe component, a quest
  goal, a `takeItem` or `hasItem`, a shop currency).
  In the **Inventory** these items have their own section (and filter), **🗑️ Junk**, last, whatever their item type.
- **Shop size rule:** a shopkeeper's everyday `items` stay at 6–8 key items (10 at most): staples, things only they sell,
  standing-gated wares. Patterns, then gear, go in their rotating stock, a table of their own (`<npc>_wares`, in
  `lootTables/shop_wares.json`, nesting any rotating table they already had; Mara's is `mara_shop_wares`), so only a few
  are on offer at a time. Applied to 19 shops (Old Tamsin's is `tamsin_wares`); the Primal Reach build applies it to its
  own shops.
- **Rotating stock (today's wares):** `"rotating": { "table": "mara_wares", "rolls": 4 }` (editor: **Today's wares**). The
  `items` list is the everyday stock; on top of that, each day (the player's local calendar day) the shop rolls the loot
  table that many times and sells whatever comes up, that many of each (an entry's `count`), at the item's value. The
  rolls happen on the first visit each day and are saved; the next day brings new wares. Use `nothing` entries to make good
  finds occasional, and entry `"conditions"` (any loot-table entry can have them; they're checked on shop rolls) for wares
  that need, say, Friendly reputation. The shop lists them under **Today's wares**.
- **Mara the Merchant** always has Healing Draughts, Throwing Knives, a Rusty Sword, a Leather Cap and a Wooden Shield.
  Her daily wares (`mara_wares`, 4 rolls) bring about one extra item a day: mostly Fire Bombs, quartz and other
  uncommon goods. Patterns, skill potions, gems and rare items each turn up on about 1 day in 5 to 1 in 8; the Ember
  Blade and Draught of Kinship only at Friendly or better.
- **Skill potions** are one rarity step above their old one, and dearer: Cooking/Fishing/Mining are uncommon (50),
  the crafting skills and Leadership rare (80–100), Resurrection epic (175).
- **Reputation affects prices** with the shopkeeper's faction (`PRICE_BY_RANK` in `src/engine/shop.js`):
  - Disliked +10%, Friendly −5%, Honored −10%, Close Ally −15%, Champion −20%.
  - Hated shopkeepers attack instead.
  - Discounts round down, and markups round up.

Samples:
- **Mara the Merchant**, a new village encounter, sells potions, bombs and starter gear; her Ember Blade only appears at Friendly.
- The **Thornfang Cutthroat** is a humanoid bandit that drops gold. It only ambushes you in the forest while the bandits dislike you.
- Wolf Cull and Pelts for the Guard now also reward Gold.

The code is in `src/engine/shop.js`.

## How the game works

- The player is always at a **location**.
- **Explore** picks a random **encounter** from that location's table (weighted).
  Only encounters whose conditions currently pass can be picked.
- An encounter shows text and offers **choices** (buttons). Choices can have **effects**
  (give an item, set a flag, travel, ...) and can chain into another encounter with `next`.
- Encounter types so far: `story` (narration, NPCs, events), `path` (discover a nearby
  location), `battle` (a **placeholder** until we build combat).
- **Explore** clears the screen, so each encounter starts fresh.
- **Click a creature in the sidebar** for its stats. Player characters open a full page with **Summary**, **Equipment** and **Deck**
  tabs (ready for a party later); monsters and NPCs open a popup.
- **Top bar icons:** 🎒 Inventory (shared by the whole party), 📜 Quests, 🏛️ Reputation and 📚 **Archive**. Each icon
  appears once there's something to show; click it to open that screen in the main window (click again or ✕ to close).
  The **Archive** has tabs for everything encountered (a tab shows up once there's something in it): **Bestiary** (monsters met,
  with how many the party has killed), **Places** (times visited and, for explorable places, times explored), **Cards** (cards your
  characters and pets can use, plus any card seen played in battle, with how many times the party has used each in battle),
  **Classes** (classes your party has trained, plus those offered by trainers you've met, with each character's level in it),
  **Stances** (stances your characters know, plus any seen in battle, foes' included, with their bonuses and rules),
  **Skills** (skills discovered or known, with each character's level). (What each character has eaten is on their
  character sheet's **🍽️ Foods** tab: see Foods below.)
  Counts start when this was added (state `kills`, `explored`, `cardUses`, `foods`); visits were already counted.
- **Foods** (`foods.js`): an item with the `food` tag is a food (Hunter's Stew), and names its **flavors**
  (`"flavors": ["fish", "bread"]`: meat, fish, bread, sweet, greens, dairy, fungus, spicy, ale, drink). Meals that aren't
  items use the effect `{ "type": "eatFood", "food": "village_feast", "name": "Village Feast", "icon": "🍲", "description": "…",
  "flavors": ["meat", "bread"], "party": true }` (`party`: everyone in the party eats; `"opinion": "hated"` makes everyone
  feel the same about it, like Barrow Dust; `food` may also be a food item's id, like the Greyhelm Stout at the Hold's
  drinking contest). About 40 meals and drinks in encounters and room objects use it (feasts, shared pots, taverns,
  toasts); water and potion-like drinks don't count.
  - **Opinions:** a character's first taste rolls 🤢 Hated 10%, 😐 Indifferent 40%, 🙂 Liked 30%, 😍 Favorite 20%, tilted
    by their race's `"foodLeanings": { "likes": [flavors], "dislikes": [flavors] }` (a liked flavor: Favorite +10,
    Liked +5, Indifferent −10, Hated −5; a disliked one: Hated +15, Liked −5, Favorite −10). Dwarves lean to ale and meat
    and away from greens; elves to greens and sweets; lizardfolk to fish and meat; and so on (races/*.json).
  - **Favorite** → 😍 Comfort Food (+3 to every attribute, 1 hour); **Hated** → 🤢 Queasy (−3, 1 hour, can't be resisted).
  - **Acquired taste:** every 10th serving of a food, 50% chance the opinion goes up a step. **Monotony:** a food that is 3
    or more of the last 5 meals has a 25% chance to drop a step each time it's eaten.
  - **Variety** (the last 10 meals): 7+ different (from 8 meals) = 🥗 Varied Diet (+1 every attribute, +4 Max HP);
    3 or fewer (from 6 meals) = 🥣 Monotonous Diet (−1, −4 Max HP). Each lasts a game day (240 min) from the last meal.
  - **Milestones** (different foods tasted, permanent, in `gear.js` and the stat breakdowns): 5 Curious Palate +3 Max HP ·
    10 Adventurous Eater +1 CON · 20 Seasoned Palate +1 WIS · 30 Hearty Stomach +5 Max HP · 45 Well-Travelled Tongue
    +1 STR +1 DEX · 60 Epicure +1 CHA +1 INT · 80 Master of the Table +1 every attribute.
  - Save data: `pc.palate = { foods: { id: { times, opinion } }, recent: [ids], acquired }` per character, plus the
    party's record `state.foods` (achievements). Older saves' opinions (kept by name in `state.foods`) move onto each
    character on load.
  - Water and potion-like drinks are not food: the Waterskin has no `food` tag, and older saves have waterskin drinks
    taken off every palate and `state.foods` on load.
  - **🍽️ Foods tab** on the character sheet (characters, not pets), from their first meal, with a tutorial tip: a palate
    bar with the next milestone and its reward, the variety bar, the best next meal from the pack (`mealSuggestions`:
    an untried food or a favorite not eaten lately first, hated ones last), and every food eaten with the opinion;
    Eat buttons eat from the pack. A food item's tooltip shows who in the party has eaten it and their opinion.
  - **Achievements** (`achievements/foods.json`, goals `palate`, `favoriteFoods`, `acquiredTaste`): Something to Look
    Forward To, Seasoned Palate, An Acquired Taste, Comfort Cooking, Well-Travelled Tongue, Epicure (title) and Master of
    the Table (title).
- The **☰ Menu** holds the rest: 👥 Party and 🐾 Pets (once you have them), admin tools, and New game.

## Folder layout

```
content/              ← game data (this is where you'll spend most of your time)
  game.json           ← title, starting location, intro text
  locations/          ← places
  encounters/         ← things that happen when exploring
  monsters/
  items/
  npcs/
  quests/
  factions/
  skills/
  stances/
public/images/        ← pictures for icons (referenced as "images/...")
src/engine/           ← game rules (no screen code)
  content.js          ← loads content/ into one database
  validate.js         ← checks content for mistakes
  state.js            ← the save file: location, inventory, flags, discoveries
  saves.js            ← characters (save slots) on the game server, or in the browser without one
  game.js             ← actions: explore, choose, travel, new game
  encounters.js       ← encounter types (add new ones here)
  effects.js          ← effect types (add new ones here)
  conditions.js       ← condition types (add new ones here)
  quests.js           ← quest goals, accepting / turning in, progress tracking
  reputation.js       ← factions, reputation ranks, hostility
  threat.js           ← threat level and generated monster encounters
  combat/damageTypes.js ← damage types and their bonus / multiplier / resistance / reduction stats
  combat/stances.js   ← stances: starting stance, Shift, special rules (flying, can't move…)
  shop.js             ← currencies, item values, buying and selling
  luck.js             ← Luck: extra loot rolls
  skills.js           ← skills: gathering, combat gathering, crafting, other (companions)
  gearInstances.js    ← unique gear pieces: breaking, Taint, repair, sockets and gems
  party.js            ← companions, pets, mounts, Home, Leadership, fast travel
  (content.js)        ← also links races onto creatures (linkRaces)
  rng.js              ← randomness
src/ui/render.js      ← draws the screen; menu panels are defined at the top
src/ui/icons.js       ← 50×50 framed icons and their frame colors
src/admin/            ← admin mode: editor, content browser, form fields, save adapters
scripts/admin-plugin.js ← lets the dev server save admin edits into content/
scripts/save-plugin.js  ← the game server's save storage (characters in saves/)
schemas/              ← describe the content format for VS Code autocomplete
```

## Writing content

**Organize files however you like.** The folder decides the kind (`content/items/...` are
items). A file can hold one entry `{ ... }` or a list `[ {...}, {...} ]`, so you can do one
file per monster or one file per region. Subfolders are fine (`content/encounters/forest/wolves.json`).

**Ids** are lowercase with underscores (`dark_forest`) and must be unique within their kind.
Everything links together by id.

**VS Code helps you.** In content files you get autocomplete (press `Ctrl+Space`), hover help,
and red squiggles for missing fields. `npm run validate` catches the rest (an id that doesn't
exist, an unknown effect type, encounters nothing uses). Problems also appear in a banner
at the top of the game while you're running `npm run dev`.

### Icons
Every entry (location, encounter, monster, NPC, item) can have:
- `"image": "images/monsters/wolf.png"`: a file you put in `public/images/monsters/wolf.png`.
  Shown at 50×50, so square images look best. PNG, JPG, WebP and SVG all work.
- `"icon": "🐺"`: an emoji shown until you have an image.

Icons are drawn as SVGs in one shared style; see `docs/icon-style.md`. `node scripts/icons.mjs stats` shows how many are
done and `node scripts/icons.mjs queue` lists what's next (most-seen first). The nightly drawing task takes
`node scripts/icons.mjs queue --random 40`: 40 picked at random from everything still undrawn.

**Portraits** (`content/portraits/core.json`, `src/engine/portraits.js`): three per gender for each playable or
unlockable race (Human, Elf, Dwarf, Halfling, Orc, Goblin, Lizardfolk, Gnoll, Moon Elf, Deep Gnome: 60 in all), each
`{ "id": "elf_female_2", "race": "elf", "gender": "female", "description": "…" }`. A new character, and a stranger who
joins the party, gets one at random for their race and gender (`pc.portrait`); older saves get one when loaded. The
portrait's drawing (`"image"`) shows wherever the character's picture appears; until it is drawn, the race emoji shows.

Frame colors: locations and encounters grey, monsters red, NPCs yellow, items by `"rarity"`:
`common` (white, the default), `uncommon` (green), `rare` (blue), `epic` (purple),
`legendary` (orange), `mythical` (red). Change colors in `src/ui/icons.js` and `src/engine/rarity.js`.

Which icon shows next to encounter text: a `battle` shows the monster, a `story` with
`"npc": "old_man"` shows that NPC, and a `path` shows the destination (unless the encounter
has its own image). Anything else shows the encounter's own image/icon.

### A location
```json
{
  "id": "forest",
  "name": "Forest",
  "icon": "🌲",
  "description": "Tall trees block out most of the light.",
  "connections": [{ "id": "village", "distance": 2 }],
  "encounters": [
    { "id": "forest_wolf", "weight": 3 },
    { "id": "forest_shrine", "weight": 1, "conditions": [{ "type": "flag", "flag": "heard_about_shrine" }] }
  ]
}
```
`connections` are where you can travel from here, once discovered; `distance` is how many Explores it takes (see Travel distances).

### Encounters
```json
[
  {
    "id": "forest_shrine",
    "type": "story",
    "once": true,
    "text": "A moss-covered shrine stands between two oaks.",
    "choices": [
      { "label": "Pray", "text": "You feel lighter.", "effects": [{ "type": "setFlag", "flag": "blessed" }] },
      { "label": "Take the offering", "effects": [{ "type": "giveItem", "item": "silver_coin", "count": 3 }],
        "next": "shrine_curse" },
      { "label": "Use herb", "conditions": [{ "type": "hasItem", "item": "herb" }],
        "effects": [{ "type": "takeItem", "item": "herb" }] }
    ]
  },
  { "id": "elder_greeting", "type": "story", "npc": "elder", "text": "\"Welcome, traveler.\"" },
  { "id": "forest_path_lake", "type": "path", "to": "lake" },
  { "id": "forest_wolf", "type": "battle", "monster": "wolf" }
]
```

**How often discoveries come up:** a *basic* discovery (a `path` encounter with no conditions of its own, on the
encounter or its row) is held back from the normal weighted pick. Instead, each Explore at a location rolls a separate
chance: Explores there since the last discovery ÷ 398 (`DISCOVERY_RAMP` in game.js; `"discoveryRamp"` in game.json
overrides it). That averages about 25 Explores per discovery: rare at first (about 13% within 10 Explores), certain
within 60. Any discovery at a location resets its count (`state.sinceDiscovery`). Discoveries with conditions (a
reputation, a quest, a flag) keep their normal weights, so they turn up as soon as they are unlocked.

**Which basic discovery:** when the chance hits, one of the location's open basic discoveries is picked by kind, not by
its row's weight: a path that **leads onward** (to another explorable location, or to a non-explorable place such as a
city gate that also connects to another explorable one) weighs 2, a **sub-location** weighs 1. So each onward path is
about twice as likely as each sub-location (`ONWARD_DISCOVERY_WEIGHT` in game.js; `"onwardDiscoveryWeight"` in game.json
overrides it).

**Allies in a battle:** a battle encounter can add `"allies": [{ "id": "thornfang_zealot_lieutenant", "count": 1 }]`:
monsters that fight beside the party for that one battle, using their own behaviors (Mutiny in the Ranks in Thornfang's
Cave uses it, with whichever lieutenant you back).

**Waves (sieges):** `"waves": [{ "monsters": ["legion_thrall", "legion_thrall"] }, { "mobTable": "infernal_legion" }]`
adds more enemies after the first ones fall. Each wave is fixed `monsters` or a `mobTable` rolled with threat when the
encounter starts. When the last enemy falls and a wave remains, it joins at once ("— Wave 2 of 3 —"); the party keeps
its HP and buffs and starts the wave with full AP. Wave enemies give XP and loot like the first ones.

**The moon:** the calendar has a moon cycle of 24 game days (8 phases of 3 days: new, waxing crescent, first quarter,
waxing gibbous, full, waning gibbous, last quarter, waning crescent; `calendar.js`). The clock shows the phase. The
condition `{ "type": "moon", "phases": ["full"] }` is true during those phases.

**Blocking encounters:** `"blocking": true` means the encounter must be answered before the party can Explore or travel
on. A non-blocking one (`"blocking": false`) shows **🔍 Explore** and the **Travel** menu beside its own choices, so the
player can walk away in one click (as if they'd picked "Move on"). Left out, an encounter is blocking unless one of the
choices on offer is a plain way out (no effects, no `next`, no TU), like "Move on" or a lone "Continue". So the herb patch,
caches, trainers and rumours are non-blocking, while traps, ambushes and "pay or fight" scenes are blocking.

### Effects (things that happen)
`text`, `setFlag`, `clearFlag`, `discover` (`kind` + `id`), `giveItem`, `takeItem`, `giveXp` (`amount`), `rollLoot` (`table`, `rolls`, `extraRollChance`, `chance`), `addGearSlot` (`slot`, `name`), `addBuff` / `removeBuff` (`buff`, `stacks`), `learnSkill` (`skill`, `levels`), `summonCompanion` (`battles`), `gainPet` (`pet`, `name`), `gainCompanion` (`companion`), `revive` (`hp`), `reputation` (`faction`, `amount`), `addRandomBuff` (`options`: [{ `buff`, `weight`, `stacks`? }], gives one at random), `takeItemOfType` (`itemType` and/or `tag`, e.g. `"tag": "food"`, `count`, `prefer`: cheapest | dearest), `startQuest` (`quest`, starts it with no NPC offer, e.g. at the end of a Story Challenge), `travel`

An encounter with `"oncePerDay": true` can only come up once per real-world day (local time), e.g. a shrine or a camp you can raid daily.

### Conditions (all must be true)
`flag`, `notFlag`, `discovered`, `notDiscovered`, `hasItem`, `lacksItem`, `seen`, `notSeen`, `hasFollower` (`npc`: an NPC travelling with the party, e.g. an escort), `partyLevel` (`min`/`max`: the living PCs' average level, at least 1; **not used to gate content**: design rule, quest chains do the gating; the validator warns),
`chance` (`0.25` = 25%), `quest` (`quest`, `status`: done | active | ready | failed | none | available — available means it could be started now), `hasItemOfType` (`itemType` and/or `tag`, `count`), `notSeenToday` (`encounter`), `reputation` (`faction`, `min`/`max`), `any` (at least one of a list), `not`

## Extending the engine

Each system is a small table of named handlers, so new features slot in without rewiring:

- **New effect** (e.g. `heal`): add it to `effectTypes` in `effects.js`, plus a line in `schemas/common.schema.json`.
- **New condition**: same, in `conditions.js`.
- **Encounters from a Story Challenge:** an outcome's `"next"`, or a `startEncounter` effect in its `onSuccess`/`onFailure`
  effects; either starts when the challenge closes.
- **New encounter type** (shop, trap, puzzle): add a handler to `encounterTypes` in `encounters.js`.
- **New field on a kind**: add it to that kind's list in `src/admin/fields.js` so the editor form shows it
  (until then it's still editable in the editor's JSON view).
- **New content kind** (spells, recipes): just create `content/spells/` (or use **+ New** after adding the first file). It loads automatically as `db.spells`.
  Add a menu panel for it in `PANELS` at the top of `src/ui/render.js`, with a `visible` rule so it stays hidden until discovered,
  and a frame color in `KIND_STYLE` in `src/ui/icons.js`.
- **Save format changes**: bump `SAVE_VERSION` in `state.js` and upgrade old saves in `migrate()`.

Tip: while `npm run dev` is running, open the browser console (F12) and try
`game.startEncounter('forest_wolf')` or `game.state` to test things directly.

## Suggested build order

1. ~~Player stats and combat~~ ✓
2. Experience and leveling (what levels and attributes increase)
3. Equipment slots and gear stats (weapons replace the Basic Attack's damage)
4. Loot tables (weighted random rewards, reusing `weightedPick`)
5. ~~Quests~~ ✓
6. Magic, crafting, NPC shops

## Mobile later

The UI is a single column with a menu, and the buttons are big enough to tap. When you're ready:
- **Quick:** host `dist/` on any static host (GitHub Pages, Netlify) and play in a phone browser,
  or make it installable as a PWA.
- **App stores:** wrap `dist/` with **Capacitor** (https://capacitorjs.com) to build iOS/Android apps.
  Saves use `localStorage`; for app builds you may want to switch `state.js` to Capacitor's storage plugin.

## Greenwood bosses

Bosses are hard to reach, and every one can be fought again, whether you win or lose.

| Boss | How to find it | Again? |
|---|---|---|
| **The Briar Queen** (L5 fae) | Faeday at the Mushroom Ring, offering a Dryad Blossom and 3 Dream Essence | Any Faeday, with a new offering |
| **Grimbark** (L5 treant) | Fell 25 loads of old-growth timber at the Woodcutters' Camp (record `old_growth_felled`); Ashgrove warns you at 20 | Losing leaves **Grimbark's Trail** at the camp. Winning resets the count, so another 25 loads wakes him again |
| **Old Gnasher** (L4 pike) | Cast a **Glowing Lure** (carpentry pattern) at the village pond with Fishing 4+, win the haul challenge, then fight | Every lure is another try; the Jawbone trophy comes with the first catch |
| **The Bone Shepherd** (L6 undead) | **The Oldest Graves** at the Woodland Cemetery, after the Body Road, a Bone Circle or delivery-list clue, and 5+ necromancer clues; Soldays only | Once each Solday (`notDoneToday` / `markToday` key `bone_shepherd`); the first win gives +2 clues and a Hollow Crown lead |
| **Fezzin Crispblade** (L5 duelist) | Random encounter in Thornfang's Cave once you've met the captain | Once a day; you can turn him down |

Engine hooks added for them:
- monster `onDamagedBy` `{ fire: [effects] }` reacts to damage by type (Grimbark is Scorched by fire and can't regenerate that round);
- the `summon` proc effect `{ monster, count, max, text }` (summoned creatures give no loot or XP);
- conditions `hasBuff` `{ buff, target, min }` and `skill` `{ skill, min }`;
- gathering points can carry `effects`.

New buffs are Scorched and Bleeding (Gnasher's Tooth), and there's a new Fish race.

## Quest endings by NPC, and timers

- **`turnIns`** on a quest: `{ "npcId": { "completeText": "…", "rewards": [ … ] } }`. Each listed NPC can complete the
  quest (on top of `completesQuests`), with its own text and rewards instead of the quest's. Used by The Tribute Ledger.
- **Timers:** the `setTimer` effect (`{ "timer": "nestor_protection", "days": 4 }`, game days of 4 real hours) and the
  `timer` condition (`{ "timer": "…" }` while it runs, `"running": false` once it's over). Kept in `state.timers`.
- **Court evidence is gated:** the seven encounters that turn up evidence for the discrediting quests (the seal-cutter,
  the ley conduit, the sigil apprentice, the purge survivor, the miracle rehearsal, the defrocked priest, and searching
  Corvane's desk) only come up once the party has visited the Crier's Press and at least one of the Palace Gates, the
  Magisterium Tower or the Temple Grounds.

## O Holy Night (December 25th)

A story encounter in Greenwood Forest (`o_holy_night` in `content/encounters/forest.json`; weight 1 in the forest's list)
that can only come up on the real-world date of December 25th, by the player's own clock. Its one choice, "Glory to the
Newborn King", gives the whole party **Angelic Blessing** (+5 to every attribute for 24 real hours; `angelic_blessing` in
`content/buffs/core.json`). It uses a new condition, `{ "type": "realDate", "month": 12, "day": 25 }` (leave out `day` for a
whole month).

## Achievements and Talents

**Achievements** (🏆 in the top bar; `content/achievements/*.json`) are goals that are always active. Their progress is worked out from the save, so things the party has already done count. `hidden: true` makes one a secret, shown as ??? until it's earned. Its `rewards` are effects, often `{ "type": "unlockTalent", "talent": … }`. Achievements are checked after every action (`checkAchievements`, achievements.js), and the file header there lists every goal type. All-time win counts are kept in `state.wins`.
- **`category`:** character, combat, story, exploration, crafting or reputation.
- **`zone`** (optional): the zone it belongs to. The Achievements page has a zone filter.
- **`difficulty`:** its rarity, and its points:
  - **common** (5 points): a first step, minutes to an hour.
  - **uncommon** (10): a session or two of ordinary play.
  - **rare** (20): a zone milestone, a storyline or a real grind.
  - **epic** (35): a long grind, a zone's hardest boss, or Champion with a faction.
  - **legendary** (50): an extreme feat, such as everything of a kind or cycles of a whole storyline.
  - Older content's easy, medium and hard are read as common, uncommon and rare.
- **Kill goals** also take `family` (a monster family) and `monsters` (a list).
- **Masterworker** (crafting, rare; title Masterworker): craft a masterwork item. Crafting a true masterwork (a "Masterwork …", not a
  "+1 charge") adds to the record `masterworks_crafted` (skills.js); the goal is that record. Masterworks made before
  the record existed don't count.

**Zone rule:** every new zone comes with 20–30 achievements (`zone` set) and 8–10 talents.

**Titles** (titles.js): short honours shown after the party leader's name, **Ash, Trophy Hunter**.
- **From achievements:** an achievement's `title` field (66 carry one, from Paragon and Kingslayer to Huntmaster and
  Keeper of the Wall). Earning it unlocks the title; saves that already have the achievement get it at once.
- **From Champion standing:** reaching Champion with a faction unlocks "Champion of <faction>" ("Champion of the
  Deepkin"). A faction whose own Champion achievement has a title gives that one instead (Merchant Prince, Hero of the
  Greenwood, Company Man, Hero of the Front, Keeper of the Well). Factions reached are kept in `state.champions`, so a
  title stays earned if the standing falls.
- **Wearing one:** the 🎖️ Title picker on the Achievements screen (`state.title`; None is fine). It shows on the party
  screen, room leaderboards, the auction house (seller and high bidder) and the Trophy Wall's plates.
- **Keeping it honest:** `npm run validate` also writes `server/titles.json` (scripts/titles.mjs), the game's list of
  titles. The auction house server (`setValidTitles`, auction.js) drops any title not on it.
- **New bonus keys** for the wall's rewards (bonuses.js): `bossDamage` (more damage against bosses), `bossGold` (more
  gold from bosses' loot) and `guildDiscount` (off the Adventurers' Guild's prices).

There are 431 achievements:
- **By rarity:** 24 common, 118 uncommon, 177 rare, 83 epic, 29 legendary.
- **By category:** 159 combat, 105 story, 57 exploration, 46 crafting, 39 reputation, 25 character.
- **By zone:** 151 general, and 13–36 in each zone.
- **Built by** `/tmp/ach/build.py`. Its table re-rates the original 104.

**Talents** (✨; `content/talents/*.json`, talents.js) are party-wide bonuses: `bonuses`, `skillBonuses`, `trainedSkillBonuses` and `procs`. Every character and pet in the party gets each talent that is switched on (`syncParty` stamps `member.talents`; they're read by `gearSheet`, `bonusSources` and `skillLevel`).
- **Talent points:** each talent switched on costs points by rarity: common 1, uncommon 2, rare 3, epic 5, legendary 8. The budget starts at 8, grows by 1 for every 500 achievement points, and by 2 for each `talentGrid` reward (the older grid's `{ "rows": 1 }` / `{ "columns": 1 }` count alike). Six achievements give one: The Completionist, The Many Paths, Overachiever, Hero of the Realm, Champion of the People and Hall of Fame. The older `talentSlot` effect gives 2 points too.
- **Themes and resonance:** every talent has one theme, a few have two (`themes`: might, guard, arcana, road, craft, fortune). Active talents of a theme add up: 3, 5 and 7 of them reach resonance tiers, talent entries with `"resonance": { "theme", "count" }` (`talents/resonance.json`, 18 tiers). A tier is never unlocked or chosen; while reached, it counts as an active talent for the party's bonuses.
  - Might: +3% physical power · +5% crit chance · +25% crit damage. Guard: +4 max HP · +5% debuff resistance · 1 less physical damage per hit. Arcana: +4 max MP · +5% spell power · +2 MP regen.
  - Road: +5% Explore counts twice · 10% Explores burn no Light · +10% flee and +5% more Explores counting twice. Craft: +1 to gathering skills · +3% luck · +1 to trained crafting skills. Fortune: +3% XP · +3% luck · +5% XP and +2% luck.
- **The Talents page:** the budget bar, six resonance counters (click one to filter by its theme), filters (All, On, Off, Locked) and a card per talent with its cost, themes and a Switch on / ✔ On button. A newly unlocked talent is switched on at once if the points allow. No changes during a battle.
- **Save data:** `state.talents = { unlocked, active: [ids], growth }`. Older saves' grids convert on first use: the rows and columns they'd added become `growth`, and the talents in the grid stay on while the budget allows (rarest switched off first, listed once on the Talents page as `trimmed`).
- Locked talents show which achievement unlocks them. There are 128 talents: 21 common, 38 uncommon, 37 rare, 22 epic, 10 legendary; by theme 44 Guard, 37 Might, 22 Road, 14 Arcana, 12 Craft, 12 Fortune (13 with two themes).

New conditions: `achievement` and `talent` (`active: true` to require it to be switched on).

**Feats** (🌟 Feats tab on each character; `content/feats/starfield.json`, feats.js): each character's own bonuses, lit as
stars on a shared starfield. Built by `scripts/gen_feats.py` (run it from the repo root).
- **The sky:** 163 stars on 7 rings around the Origin, in six regions (the talent themes: Might, Guard, Arcana, Road,
  Craft, Fortune): 102 minor feats (1 point), 36 notable feats (2 points) and 24 keystones: one per region on ring 4
  (4 points), two per region on ring 7 (6 points), and six between neighbouring regions on ring 6 (6 points, payable
  from either region). Links run between neighbouring rings, along rings, and across region borders on rings 2 and 5.
  The validator checks every star reaches the Origin, and that every star's name is its own.
- **Feats** (`scripts/feat_library.py`): every minor and notable star is a named feat with its own icon and description,
  mostly unusual or conditional: "+1 STR for each enemy at the start of a battle" (`addBuff` with `"perEnemy": true`
  on battle-long buffs, `buffs/feats.json`), "+3 INT in Story Challenges" (`challengeAttributes`), "a 10% chance to
  find a cache when an Explore counts twice" (`onDoubleExplore` / `onExplore` with a loot table, `lootTables/feats.json`),
  "a 5% chance of one more when gathering" (`gatherExtra`), and procs on kills, crits, dodges, half HP and every round.
- **Ranks:** 113 feats level up (`"rank": { "max", "cost" }`): once lit, each rank costs more points and gives the whole
  bonus again (bonuses ×rank; a proc's chance ×rank, or with `"perRank": "amount"` its amounts and buff stacks;
  challenge attributes, explore and gather chances ×rank). Dimming a ranked feat lowers it one rank at a time.
- **Keystones** change how a character fights, each with a drawback: Duelist's Edge, Berserker (frenzy at half HP),
  Executioner (AP and healing on every kill), Thornwall (hits hurt the attacker), Bulwark, Undying (heals and turns to
  Ironskin at half HP), Mana Tide (MP every round), Spellweaver, Elemental Lord (kills burst on every enemy), Quickstep,
  Pathmaster, Ghost Step (AP on every dodge), Motherlode, Master Artisan, Field Alchemist, Silver Tongue, Fortune's
  Favourite, Golden Touch; between regions Juggernaut, Lightwarden (the party heals at every battle's start), Blink,
  Wayfarer's Kit, Treasure Seeker and Gambler.
- **Feat points:** 1 per character level, for any star. Each class has a `featRegion` (one region, or two for classes
  with good crossover: 30 of the 50, such as Paladin Guard/Arcana or Rogue Fortune/Road) and gives 1 point every 3
  class levels; a two-region class alternates, the first region first (level 3, 9…; the second at 6, 12…). **Star-Charts** (6 epic consumables, one per region, `featPoint` effect) give 1 more region
  point each: global drops in `rare_treasures` at the weight of its epics (0.2), with no limit. Region points pay for
  their region's stars first; the rest comes from the generic points.
- **Lighting** a star needs a lit neighbour (the Origin is always lit) and the points. Hovering a star shows a card
  tooltip (its feat, drawback, ranks, and whether it can be lit or how far it is); the tab shows the cheapest path
  to any star and its cost. **Dimming** an outer star costs 10 gold × cost × ring; a full reset is free once per
  character, then 25 gold per point spent. Not during a battle.
- **Companions** pick their own: towards the nearest keystone of their strongest region (`autoLight`, after every action).
- Lit stars' `bonuses`, `procs`, `skillBonuses` and `trainedSkillBonuses` go on the character's sheet beside gear,
  buffs and talents. Save data: `pc.feats = { lit, charts, resets }`.

## Third-person narration and the party leader

The game never says "you". Story text is about the **party leader**: the main character, or any PC in the party chosen with **👑 Make leader** on the Party page at Home or any Sanctuary (`party.js`: `leaderOf`, `setLeader`). The leader is always first in the sidebar.
- Story checks with no `who` (Story Challenge steps default to `"leader"`) are made by the leader.
- Story effects on "the hero" (`ctx.pc`, else the leader) land on the leader.
- Conditions such as `hasBuff` and `equippedTag` look at the leader.
- **The player is the party, not a character.** At Home or any Sanctuary (`canChangeParty`) any PC can be left behind or added back, the original character included (`state.party.mainAtHome`), as long as at least one PC goes. If the leader stays home, the original character leads (when along), else the first PC in the party. If the last companion leaves while the original character is at Home (a contract ends), the original character takes over the party again.

**Narration tokens** (`narration.js`) are filled in for the current leader in every log line (`ctx.log`) and in every text node and tooltip the UI draws (`dom.js` → `setNarrator`). Editable fields and code views keep the raw tokens, so the editor never saves names into content.

| Token | Becomes |
|---|---|
| `{leader}` | the leader's name |
| `{he} {him} {his} {hers} {himself}` | the leader's pronouns (capitalize the token for a capital: `{He}`) |
| `{party}` / `{Party}` | "the party" with several PCs, else the leader's name (singular verb) |
| `{its} {it} {itself}` | the party's pronouns (the leader's when solo) |
| `{they}` `{They}` | the party as a subject ("it", or the leader's "he"/"she" when solo): "until {they} moves on" |
| `{s} {is} {was} {has}` | agreement after a pronoun: `{he} look{s}` → "she looks" / "they look" |

Group actions use `{party}`, one person's actions use `{leader}`. Item, card and buff descriptions say "the wearer" or "the user". NPC dialogue in quotes may still say "you". Gathering-point `text` can use `{leader}`, which becomes whoever gathers.

**Gathering by any PC:** in the story, a gathering button can be used by any PC in the party with the skill and the TU, from that PC's own time. With several, the button lists their names to choose from. Crafting is done from each character's own Skills page.

**Combat rules:**
- A battle is lost when every PC is down, even if a pet or an NPC ally is still standing.
- Dead party members don't count toward threat.
- A card with an `advance` effect (Lunge) can't target a flying enemy unless the user is flying too, like the basic Advance.

## The Kedric Valley (zone `kedric_valley`)

A wide valley of farms, meadows and small woods east of Isaborne, with the **King's Road** running through it. Reached from
the Trade District through **the King's Gate** (`isaborne_kings_gate`). Factions: **King's Guard** (`kings_guard`: patrols
the road; killing travellers in the valley costs reputation with them), **Boar's Teeth Tribes** (`boars_teeth_tribes`:
goblin raiders from the mountains to the north, starts Hated), and the warring elementals of the Scalding Basin, **The
Hissing Tide** (steam) and **The Cinder Court** (fire), both starting Unfriendly.
- **The King's Road** (`kedric_kings_road`, explorable): foraging, herbalism, lumberjacking. Discoveries lead to Derrick's
  Mill, Hollin Dairy Farm, Clover Meadow, Ithnar's Mausoleum and the Scalding Basin.
- **Hollin Dairy Farm**: the **Dairy Herd** gives 2 **Fresh Milk** once a day (help with the milking).
- **Clover Meadow**: the **Giant Beehive**, once a day. Smoke it (a WIS/DEX/AGI challenge) for 2–4 honeycomb and maybe royal
  jelly; scare the bees and three **Massive Bees** (flying, venomous) attack. Or smash it open: fight four, then take more.
- **Ithnar's Mausoleum**: a magically sealed door in the mountainside (study the runes; forcing it hurts). Mining, and ley
  draining (level 2) from the seal's leaking power.
- **Derrick's Mill** (explorable village): fishing in the river. **The Millwheel Inn** (innkeeper Wilf Tunney's food, the
  Guild Register for Home, and **Sergeant Aldric** of the King's Guard: trains warrior and scout, teaches leadership and
  weightlifting); **Brask's Supplies** (Tolly Brask, provisioner); **The Great Mill** (Mirabel Derrick: fishing and cooking);
  **The Wayside Shrine** (Sister Anwen trains cleric; Gammer Rue teaches foraging, herbalism and lumberjacking). The bridge
  here will lead on to future lands.
- **The Blackroot Mire** (explorable, from Derrick's Mill): herbalism and foraging. **The Scalding Basin** (explorable, from
  the road): mining.

**Encounters** (12 per explorable area, prefixed `kr_`, `dm_`, `bm_`, `sb_`): King's Road (stuck cart, pilgrims, the painted
wagons, the great caravan (three fights in a row), goblin raids, bugbear ambush, masked raiders, King's Guard patrol, the ogre
toll, a runaway heifer, a roadside cairn, an abandoned wagon); Derrick's Mill (lost ring, mill rats, market day, toll dispute,
jammed waterwheel, pie contest, Aldric's muster, Gammer Rue's errand, a drunk pilgrim, the fishing contest (Angler's Charm),
a goblin spy, the flood); Blackroot Mire (leeches, wisps, lizardfolk, the sunken statue, drowned dead, crocodile, Old Mother
Sloe the bog witch, the quagmire, the dragon's shadow, poison fog, the way to the Sunken Ruins, kobold cultists); Scalding
Basin (geysers, steam-vs-fire skirmishes, a lava flow, salamanders, scalding wisps, a captive elemental, the Court's and the
Tide's champion trials, sulfur pools, a fallen prospector, an elemental rift, the way to the Parley Stone).

**Places** (all non-explorable): **King's Guard Waypost** (Lieutenant Corra: 1–2 daily patrols), **the Caravanserai**
(Caravan Master Odalys: 1–2 daily caravan contracts and The Lost Silk Caravan; Farid's rotating exotic wares; the Caravan
Departures board starts an escort), **Lookout Rock** (the goblin war camp, once a day; Grukk rematches after the mill is
saved), **the Far Bank** (barricaded: a future zone), **the Dragon's Cave** (Verdigrax the Green, boss, once a day; or rob
her hoard), **the Sunken Ruins** (archaeology; the Drowned Hall's knight, once a day, guards Sunken Seal Fragments), **the
Parley Stone** (lore), **the Hissing Springs** and **the Cinder Throne** (shown at Neutral with that faction; envoys sell
essences, give a daily quest and train the elemental classes).

**Story lines** (`quests/kedric.json`):
- **The framing of the goblins:** masked raiders (or a stash found by tracking an abandoned wagon) start **Masks on the
  Road** (Sergeant Aldric: 3 masks and the stash), then **The Raiders' Den** (Captain Voss, off the King's Road). The
  looted wagon turns up whether or not the party carries masks; its "Follow the tracks" goes once Masks on the Road is done.
- **Caravan season:** Odalys's daily contracts (escort, a crate for Brask, milk and cheese, clearing raiders).
- **The basin war:** fight for one side (skirmishes, the captive, the champion trials, daily quests) to unlock its class at
  Friendly: **Tidecaller** (Hissing Tide; Scalding Mist, Cleansing Steam, Steam Veil) or **Cinderborn** (Cinder Court; Cinder
  Lash, Flame Ward, Kindling). Killing one side's elementals raises the other.
- **The green dragon** (slow on purpose): the cave can only be found on Aldric's follow-up quest.
  1. **The Dragon's Shadow** (a mire encounter) starts **Here Be Dragons**: gather **6 Dragon Signs** (a quest item) and
     take them to **Sergeant Aldric** (the Millwheel Inn, Derrick's Mill). Signs: **following the kobold cultists**
     (repeatable; a Sneak check), **cultists killed in a fight** (8% each: kobold cultists, dragon-priests, trappers,
     dragonguard, wyrmpriests, drake-riders; attacking them gives nothing else), **any creature killed in the Mire** (2%:
     the `extraLoot` of the Blackroot Mire, its dragon cave, sunken ruins, Gloam's hut and the Mire Circle), and **the Silk Caravan's wreck** (once,
     on The Lost Silk Caravan). Signs past the six stay in the pack (the item's `"keepAfterQuest": true`): once the quest is
     done, Aldric's talk choice **Sell him your Dragon Signs** buys them all at 15 gold each (`convertItems` to gold).
  2. Aldric then offers **Where the Dragon Sleeps**: only now can **Track the Dragon** turn up in the mire (weight 5): a
     hard challenge (3 successes before 2 setbacks, difficult PER / CON / AGI / WIS checks). Success opens the Dragon's
     Cave; turn the quest in to Aldric.
  3. **The Lost Silk Caravan** (Odalys): find the wreck (a sign), then defeat Verdigrax once the cave is found.
- **Ithnar's secret:** study the door, then Sister Anwen's **Ithnar's Secret**: a rubbing of the runes, a seal fragment from
  the Drowned Hall, and the Parley Stone. The fragment then opens the door a crack (a second seal waits: a future dungeon).
- **The goblin threat:** catch the goblin spy at the mill, then Aldric's **Smoke on the Mountain** (storm Lookout Rock) and
  **The Defence of Derrick's Mill** (three waves, ending with the ogre warlord Grukk Bonebreaker; the King's Guard Badge).

A battle's `onVictory` can `startEncounter` the next fight (waves); `removeBuff` takes `"party": true`.

`giveItem` accepts a range for `count` (`[2, 4]`).

## Saffron

Won by haggling on **Market Day** (Trade District) or bought from Farouz in the Docks Bazaar (20 gold), who also sells both recipes (they drop from pattern loot too):
- **Saffron Fish Stew** (Cooking 2: 2 Harbour Mackerel, Saffron, Wild Garlic): heals 10–14 and gives **Saffron Warmth** (+4 HP, 20% frost resistance, an hour).
- **Saffron Tonic** (Alchemy 2: Saffron, Honeycomb, Chamomile): heals 4–6 and gives **Saffron Glow** (+3 CHA, +3% luck, half an hour).

## City filler encounters

Small repeatable encounters in each district. Each has a game effect (gold, items, buffs, reputation, a short fight), and none belongs to a quest.
- **Palace District:** The Lost Lapdog (AGI check: 10 gold and Gilded Chamber rep, or a bite), Changing of the Guard (Steady Aim, or a PER check to catch a pickpocket: Guard rep, or lose 10 gold), The Portrait Painter (15 gold for the new Flattered buff, +3 CHA for an hour; or a CHA critique that wins or loses Chamber rep).
- **Trade District:** The Spilled Cart (new Crisp Apple food; Merchants' Guild vs Rookery Urchins rep), Haggling Contest (gold, linen bandages, or a CHA check to broker a deal), The Street Auction (10/25/50-gold sealed lots rolling common gear, curious trinkets or uncommon gear, with a chance of junk).
- **Slums:** Laundry Line Thief (AGI chase for meat pies, or let him go for Rookery rep), The Hedge Witch (3 gold for Lucky, Fortune Favored or, rarely, Unlucky), Stray Dog Pack (give up a food for a few gold, or fight three new Stray Dogs).
- **Docks:** Fish Gutting Race (5-gold DEX race for 15 gold and mackerel; easier with Fishing 3+), The Loose Mooring Line (STR: gold and Guild rep, or Soaked), Gull Thief (only with food in the pack: lose a food, a PER swat for feathers, or fight the new flying Harbour Gull, of the new non-playable Gull race).

## The Isaborne Sewers

**An Empty Street** (`city_empty_street`, weight 1) is an uncommon encounter in all four city districts. Its scene has a **Manhole** room object (`sewer_manhole`) that climbs down into the Sewers (a `travel` effect). The manhole only exists while that encounter is open, so the party has to find an empty street every time.

**The Isaborne Sewers** (`isaborne_sewers`) has one connection: a long smugglers' culvert to the **Sea Caves** (6 explores each way), found by exploring the sewers (`sewers_path_sea_caves`, rare). Otherwise the way out is the **ladder** encounter, which climbs up into a random city district, or a defeat.

**Encounters:**
- rats, slimes and giant roaches;
- **Nestor's smugglers** on a punt (friends of Nestor can greet them for a purse; anyone can ambush them for contraband and City Guard standing);
- a **body dump** (look the other way, stop it, or fish out the sack afterwards);
- **The Brood Mother**, a rare giant cockroach boss (weight 0.4) who summons roaches and enrages when hurt. She's repeatable.

**New content:**
- Races `slime` (resists piercing, weak to fire) and `insect`.
- Monsters: Sewer Slime, Acid Slime, Bloated Slime (splits when hurt) and Sewer Roach.
- Items Slime Gel and Giant Roach Carapace.
- Salvage to forage from the silt.

The **inventory shows each gemstone's socketed bonuses** ("💎 Socketed: +2 STR, +1 weapon damage (weapons)"), the socket colour it fits, and what an uncut stone becomes when cut.

**Sewer storyline encounters** (`encounters/isaborne_sewers.json`):

| Encounter | What happens |
|---|---|
| **The Necromancer's Drain** (after the Necromancer story starts) | Bodies marked for the Hollow Crown come down a chute from the Plague Pits: +1 clue (once), then they rise. |
| **Salt in the Water** (while the Brine Choir is active) | Watch the rite for an omen (once, but the tide rises), or break it up: acolytes and a drowned sailor; the tide falls. |
| **The Dice Man's Vault** | Loot it (Nestor −300, suspicion +25), report it to Brannock (City Guard +150), or leave it. |
| **The Sparrow's Shortcut** | Friends of the Rookery are led up a ladder; strangers are led into rats. |
| **A Lost Patrol** | Two Young Watchmen fight beside the party through a rat ambush, then lead it up to the streets (City Guard +100). |
| **The Chancellor's Courier** | Intercept the satchel (proof of the Chancellor's secret, Chamber suspicion), or sell the story to the Conclave. |
| **Escaped from Krunk's** | Fight an escaped arena dire wolf; return the **Arena Beast Collar** at Krunk's Arena for 5 prize tickets. |
| **The Magisterium Overflow** | Ley-draining point, arcane slimes (shock), or report the leak quietly (Conclave +75, once a day). |
| **The Hermit of the Sump** | Trades oddities for 5 rat tails; asking about the Brood Mother reveals her lair, which unlocks a much commoner Brood Mother encounter. |
| **The Fouled Outflow** (once the Encampment is found, once a day) | A Story Challenge to clear the Encampment's water (Encampment +100); failing stirs up slimes. |
| **A Lost Signet** | Return the **Lost Noble Signet** through Master Vale at the Palace Gates (Gilded Chamber +100, 30 gold) or sell it. Only one turns up at a time. |
| **The Flooded Chapel** | Undead guard Radiant Order relics: Order +150 and the **Drowned Saint's Medallion** trinket (first time), +25 after. |

## Threat (revised)

The threat budget for a random battle (`threat.js`) is:
- the **party's levels**: every **living PC**, plus **half** the levels of every living pet and NPC ally (escorts, called creatures), rounded down;
- times a **difficulty roll** (`rollDifficulty`), with a random share inside its band:
  - **easy**, 50% of fights: 50–95% of the party's levels;
  - **medium**, 35%: 95–105%;
  - **hard**, 15%: 105–150%;
- rounded, **then** the modifiers are added: the encounter's `threatBonus`, the party's gear/buff `threat`, and the Endless Dungeon's depth;
- at least 1.

The Dead don't count. Every random battle opens with its calculation, e.g. "⚖️ Threat 9: an easy fight, 81% of the party's levels 8 (PCs 8) = 6 + encounter 2 + gear 1". The roll replaced the old surges.

**Melee targets, Withdraw and Flee:**
- Advancing on someone sets only the attacker's melee target. The defender can still strike back (melee reach works both ways) but hasn't committed.
- Withdraw steps out of melee (always works); Flee leaves the battle (70% −10% per enemy on them) and needs no melee target of one's own.

## Five new classes

| Class | Levels | Unlock | Trainer | Highlights |
|---|---|---|---|---|
| **Duelist** 🤺 | 5 | Beat Fezzin Crispblade once (record `fezzin_defeats`) | Maestro Ilario, his Fencing Salle off the Palace District (hidden until Fezzin is beaten; beating him opens the path) | En Garde each round with ≤1 enemy on them; Feint; Riposte; Flourish; fire on hit at 5 |
| **Houndmaster** 🐕 | 8 | Own a pet; Grisk's quest **The Handler's Trial** (3 Rat Tails + a Beast Night win) | Grisk the Beast-Handler, Krunk's Arena | `petBonuses` make the pet stronger every level; Sic 'Em, Heel!, Pack Howl |
| **Iron Petal** 🌸 | 4 | Win the Iron Petals' challenge | Sigrun Ironpetal, Krunk's Arena | Shield Wall (needs a shield), Intercept, Iron Skin; battles start Braced at 4 |
| **Gravecaller** 🧟 | ∞ | 5 Necromancer clues | Magister Corvane, Corvane's Hideaway off the Plague Pits (found by exploring the Pits once you have 5 clues) | Grave Drain, Raise the Fallen, Soul Siphon, the dead rise on kills; Radiant Order suspicion +5 per lesson |
| **Shadow** 🌑 | ∞ | Friendly with Nestor; the Dice Man's **The Quiet Pickup** (a stealth Story Challenge in the sewers) | The Hooded Tutor, Rusty Crow back room | Backstab, poisoned blades, Vanish, Light Fingers (steal gold), flee bonus; City Guard −50 per lesson |

**Engine additions:**
- Conditions `meleeAttackers` (`{ min, max }`, the enemies on a combatant; works in proc conditions) and `hasPet`.
- Class `onTrain` effects, run each time a level is trained.
- Class ability `petBonuses` (stats for the owner's pet, set by `syncParty`).
- Card effects `petStrike`, `petHeel` and `withdraw`; proc effect `stealGold`.

**Extra pet slots (very rare):**
- A PC has 1 pet slot. Class abilities with `"petSlots": n` add more; **Houndmaster level 8 (Pack Leader)** gives a second.
- Extra pets live in `pc.extraPets` next to `pc.petId`, and `petIdsOf(pc)` lists them all.
- Every pet in a slot fights, gets the owner's `petBonuses`, earns XP and follows its owner to and from Home. A rider rides only the first mount.
- The character page shows one pet picker per slot. If a slot is lost, the extra pet is let go (it stays with the party, just unassigned).

**Placement rule:** NPCs and room objects live at non-explorable locations (venues), not at explorable ones, unless they belong to a specific encounter there. The validator warns about any explorable location (other than Endless Dungeon floors, whose stairs are functional) that lists NPCs or objects, and about a location-based quest goal (a deliver button) whose text names an NPC who lives somewhere else. Venues (connected both ways, distance 0 and always available unless noted):
- Isaborne Docks → the Shoreline (then Wren's Driftwood Hut, Gull Point Light, Smuggler's Cove).
- Isaborne Palace District → Palace Gates (Courtly Favors board), Fencing Salle (Maestro Ilario; opens after Fezzin is first defeated).
- Isaborne Slums → the Rusty Crow (Rocco), Silk's Back Room (Silk; a Slums discovery, distance 1; empty while she lies low).

**The Pit** (the Slums, `slums_the_pit`; Knuckles Mallory runs it for Nestor). Bouts are **one on one** (`"duel": true`:
the player picks which PC fights; no pets, companions or helpers; a loss knocks the fighter out at 1 HP instead of felling
the party) with **no outside healing** (`"noOutsideHealing": true`: no healing items). One bout of each a day:
- **Novice** (5 → 15 gold, +25 Nestor) and **Bruiser** (20 → 50, +50).
- **Today's champion** (50 → 150, +100), one of five elites picked by the day (`dailyPick`): Brenna Saltjaw (grappler:
  Harbour Hold, Slowed), Quillon the Quick (elf boxer: Hummingbird Jabs), Mother Ogg (huge: Hammer-Fist, Sundered),
  Tobias the Rat (dirty: Gutter Knee, Off Balance), Brother Halvard (dwarf monk: Stone Breath heals and Stone Skin).
  Simulated, a level-5 fighter beats them 48–68% of the time.
- Once all five are beaten, **Iron-Jaw Hesk** joins the pool (one day in six): a level-8 **boss** with the full ×5 boss
  HP (Hesk's Haymaker: heavy, Dazed and Prone; Iron Jaw; Roar…). Pays 300. A long-term goal: simulated one on one, a
  level-8 fighter never wins, level 10 about 10%, level 12 about 27%, level 14 about 63%. (A creature may set its own
  `"hpMultiplier"` to replace its rank's; Hesk doesn't.)
- After Hesk's first fall, a **house rule** applies to **every bout** each day (`"dailyRules"` on each bout, key
  `pit_challenge`, picked by the day; the board shows it): **Bad Water** (no healing works on the fighter), **Chained**
  (−10 AGI), **Toe to Toe** (no ranged attacks), **Silence** (no spells), **Blindfolded** (−15% hit, −6 PER), **The
  Crowd's Pick** (the house fighter +2 damage, +5% crit). Battle rules: `"startBuffs": [{ "buff", "side": "player" |
  "enemy" }]` and `"bannedTags": ["Ranged", "Spell"]` (the party's cards and items with those tags; "Ranged" also stops a
  ranged weapon's basic attack); a daily rule can carry its own `"onVictory"`. Beating Hesk under each of the six (he
  must be the day's champion on a day with that rule) earns **Undisputed** (500 gold): a very long grind by design.
- Isaborne Trade District → Market Square (Hannelore), City Garrison (Wanted Posters); the Guild Hall → the Sword & Stein (Big Mags, Guild Register, Kestrel, Brother Anselm).
- Isaborne Docks → Bait Shack (Barnaby Hook), Warehouse Nine Door.
- Sea Caves → Tunnel Mouth (Smugglers' Tunnel), Weed Curtain (Drowned Grotto gate). From the Sea Caves, the Rusty Crow's back room
  is reached only through the Tunnel Mouth; once the tunnel is followed, the back room also has a one-way route straight
  back to the Sea Caves.
- The Encampment → Central Fire (Hizard, Amira the Far-Trader; Hizard's antivenom is delivered here).
- The Plague Pits → the Sealed Door; Corvane's Hideaway (Magister Corvane; found at 5 clues).
- Greenwood Village → Marta's Cottage (Marta; her tonic is delivered here).

## The Kedric Valley, part 2

### Bosses
Every boss can be fought again, win or lose.

| Boss | How to find it | Again? |
|---|---|---|
| **Ithnar, the Lich-Knight** (L7, undead) | After Ithnar's Secret, break the door's second seal with 3 Sunken Seal Fragments, a Fire Essence and a Steam Essence (an INT/WIS/CON Story Challenge). That opens **Ithnar's Tomb**; wake him at the bier | Solday nights |
| **Mother Gloam** (L6, hag) | Follow the blue light in the Blackroot Mire three times in a row (record `gloam_trail`; losing the trail or ignoring it resets it). That opens **Gloam's Hut** | Moondays (the dark of the moon) |
| **Brokkar the Bridge Troll** (L6, troll) | **The Old Toll Bridge**, found exploring Derrick's Mill. Pay the toll (20 gold: loot from the far side), riddle him (an INT/CHA/WIS challenge for gold; failing starts the fight), or fight | Once a day |
| **The Ashen Matriarch** (L8, salamander) | Friendly with the Hissing Tide: Vashe's **Deep Vent** at the Hissing Springs opens **The Ember Deeps** (−500 Cinder Court) | Once a day while the Tide is Friendly |
| **Grandfather Wheel** (L7, mill spirit) | Grind 20 sacks of grain at the **Great Millstones** (record `mill_sacks_ground`; Mirabel warns from 15). Shutting the sluice gates first (a STR/INT challenge) fights him without his cogs | Another 20 sacks wakes him; a win resets the count |

How each fight works:
- **Ithnar** heals every round unless light damage made him Hallowed that round, and calls a drowned knight at half HP.
  (Hallowed is only for him. The funeral in the refugee camp, the plague saint's shrine in the Pits and the frozen
  bellringer in the Hollow Citadel give **Holy Ward** instead: 15% dark resistance and +1 light damage for 2 battles.)
- **Gloam** hexes with Curse cards, and summons wisps and Vanishes at half HP.
- **Brokkar** regenerates unless fire or poison damage Scorched him that round.
- **The Ashen Matriarch**'s eggs hatch salamanders as the fight goes on.
- **Grandfather Wheel** has heavy physical reduction and spins off cog sprites at half HP.

Each boss has a 35% chance of dropping a unique trinket: Ithnar's Signet, Gloam's Hex-Bag, Brokkar's Toll Chain, Matriarch's Scale or Old Wheel Cog.

New materials: Sack of Grain (sold by Tolly Brask and Bertram Hollin), Sack of Flour and Sunbloom. New race: `troll`.

### Classes
| Class | Levels | Unlock | Trainer |
|---|---|---|---|
| **Wayfarer** 🧭 | 4 | Friendly with the King's Guard and 5 patrols (record `kv_patrols_done`, added by the patrol dailies) | Lieutenant Corra, King's Guard Waypost |
| **Beekeeper** 🐝 | 4 | **The Queen's Favour**: calm the giant hive 3 times on 3 days (a challenge at the hive) | Gammer Rue, Wayside Shrine |
| **Druid of the Mire** 🌿 | no cap | Beat Mother Gloam once, then **The Trial of the Circle** | Old Moss, **The Mire Circle** (opened by Gloam's first defeat); Radiant Order Suspicion +5 per lesson |

What each class gets:
- **Wayfarer:** Hold the Line (brace an ally), +10% exploring and flee chance, a Warden's Strike card, and a Lucky, Braced start to every battle at 4.
- **Beekeeper:** Swarm Cloud, Honeyed Salve, poison resistance, and Call the Swarm (summons a bee swarm).
- **Druid of the Mire:** Bog Bite, Mire Grasp, Mire Mending, Bear Shape and Heron Shape (4-round form buffs), plus `petBonuses` for a familiar.

### Quests
| Quest | Given by | What it involves |
|---|---|---|
| The Miller's Daughter | Mirabel | Find Elsie at the Caravanserai's Camp Tents |
| Cheese for the King | Tolly Brask | Deliver cheese to Orrin Vale at the Palace Gates |
| The Haunted Scarecrow | Bertram Hollin | Burn the scarecrow, or lay its spirit to rest |
| Bertram's Prize Ram | Bertram Hollin | Catch the ram; finishing it unlocks the Sheepdog Pup in his shop |
| The Drowned Bell | Sister Anwen | Raise the bell from the mire, by strength or with Fishing 2 |
| Salts for Both Fires | Read at the Parley Stone | Turn in to either envoy; the one who takes it gives a bigger bonus |
| The Forger's Crate | Odalys | Expose Farid, or take a cut |
| The Kobold Who Wanted to Leave | Sergeant Aldric | Recruit |
| The Troll Toll | Tolly Brask | Defeat Brokkar |
| The Lost Cartographer's Notes | Lieutenant Corra | 4 pages found exploring; the reward opens **one** route you haven't found yet (at random; never the Dragon's Cave) |
| Honey Moon | Gammer Rue | Bugbears at the hive |
| The Last Wagon of Winter | Lieutenant Corra | A road challenge |

### Isaborne tie-ins
- **The Court (The King's Remedy):** a royal courier on the King's Road, once the Palace Gates are discovered, starts the quest. Pick a Sunbloom in the Scalding Basin and hand it to Orrin Vale, Magister Selwyn or Prelate Maudra. That faction gets +300 reputation and the other two +15 Suspicion. Sets flag `kv_king_poison_suspected`.
- **The Necromancer:** grave robbers on the King's Road (once there is at least 1 clue) give a clue whether you fight or follow them; while the Bones of Kings quest is on they come often, and stopping them stops that Rite. The Rites' signs for the Bones of Kings and the Hollow Crown turn up on the King's Road too. Ithnar's first defeat gives the Hollow Crown clue `clue_ithnar_crown`.
- **Nestor:** Brokkar's first defeat drops his toll ledger. Hand it to Aldric (**The Road Tax**: Guard and City Guard reputation, Nestor Suspicion +20) or sell it to the Dice Man (**A Cut of the Road**: Nestor +300, King's Guard −200).
- **The Brine Choir:** a Choir cell in the mire. Fighting it, or singing the counter-verse, gives the Omen `omen_mire_altar` and pushes the Tide back by 10. The counter-verse also lets the party search the Drowned Hall without a fight.

### New recruits (level 0)
- **The Kobold Deserter:** the first kobold party member (the stranger is narrowed to the `kobold` race, which now has names).
- **The Caravan Stowaway:** turns up while a Caravan Guard contract is active. Pay Odalys 40 gold to take them on.
- **The Mill's Night Guard:** after the mill is defended and Grandfather Wheel is beaten. A STR spar at the Great Millstones.

### Pets
| Pet | Comes from |
|---|---|
| Mire Frog | Frog in a Jar (20% from Gloam) |
| Kedric Sheepdog | Bertram, after the Prize Ram |
| Ember Salamander | Egg, 25% from the Matriarch; hatches in 5 days |
| Giant Bee Drone | Sealed Brood Cell, 5% from raiding the hive; hatches in 3 days |
| Greenscale Wyrmling | Egg in Verdigrax's hoard; hatches in 7 days |

Each pet item sets a `pet_<id>` flag when used.

### All pets by zone
| Zone | Pets |
|---|---|
| Greenwood | Pony (Mara's wares), Wolf Pup (forest wolves; Wolf-Pup Whistle), Hound (*Hound's Trust*), Roc Chick (Rocking Egg: the Roc's Nest, Gorgoroth) |
| Kedric Valley | Mire Frog, Kedric Sheepdog, Ember Salamander, Giant Bee Drone, Greenscale Wyrmling (above) |
| Saltreach | Sand Fox (Badlands), Bronze Scarab (Old Solace) |
| Isaborne | **Alley Cat** (a rare slums encounter: feed him, 50%), **Harbour Parrot** (a rare docks encounter: 90 gold), **Clockwork Mouse** (Adept Halcyon Marr, Friendly with the Azure Conclave, 160 gold); Roc Chick (Krunk's beast fights) |
| The Boar's Teeth | **Snow Leopard Cub** (a rare High Snows story challenge), **Yeti Kit** (a rare Rimeholl encounter), **Gnawbone Boarlet** (Mother Nettlebite, Friendly with the Gnawbone, 120 gold) |
| Rare loot (Rare treasures, the 1% global table) | **Wisp** (Bottled Wisp), **Chestling** (Suspicious Coin-Chest, a baby mimic), **Moonmoth** (Moonmoth Cocoon) |

Each new pet has its own card (Hiss, Squawk Insults, Gnaw Straps, Pounce, Snowball, Tusk Charge, Will-Light, Snap Shut,
Moon Dust); new races **cat** (Pounce) and **boar** (Tusk Charge). Pet monsters: `content/monsters/pets.json`.

### Achievements
- Valley Warden
- Dragonbane
- **Seven Crowns of the Kedric** (all seven valley bosses; unlocks the talent Legend of the Kedric)
- The Sealed Tomb
- Valley Menagerie (hidden)
- The Wheels Keep Turning
- Unmasked
- Caravan Master (record `kv_caravan_jobs`, added by the caravan dailies)
- King's Road Regular
- Tide or Cinder
- Both Fires Burn (hidden)

## Spells, scrolls and Scribing

**Spells** are special action cards that cost MP (`"mp"` on the action). There are 24 of them in `content/actions/core.json`; each description starts with "A spell:".
- Attack: Flame Dart, Acid Splash, Stone Spear, Ley Siphon (refunds MP), Gale Blast, Shadow Bolt, Drain Life, Chain Lightning, Hailstorm, Sunburst, Thunderclap, Meteor.
- Defense: Healing Light, Circle of Mending, Purify, Arcane Shield, Frost Armor, Regrowth.
- Utility: Haste, Slow, Enfeeble, Hypnotic Pattern, Inspiring Chorus, Blink.
- New buffs: `arcane_shield`, `frost_armor`, `hasted`, `slowed`, `weakened`.

**Combat MP regeneration:** at the start of each round, everyone with MP regains `max(1, round(mpRegen × COMBAT_MP_REGEN_SHARE))`. The share is 0.5, set in `combat/rules.js`.

**Scrolls** (`scroll_<spell>`, tag `scroll`) are consumables used outside battle.
- Their effect is `{ "type": "learnSpell", "action": "<spell>", "scroll": "<scroll id>" }`.
- Reading one adds the spell permanently to the reader's deck, stored in `pc.spells`. It is also added to a saved custom deck.
- A character can learn up to `MAX_SPELL_COPIES` (2) copies of each spell. A third scroll is kept, not used up. Pets can't read scrolls.
- Scrolls drop rarely from the `spell_scrolls` table, which weights common spells 8, uncommon 4, rare 2 and epic 1. That table sits at low weight inside these tables:
  - curious_trinkets
  - ley sources: tower_ley_nexus, magisterium_ley_well, grotto_ley_seep and mausoleum_ley
  - sunken_ruins_dig, verdigrax_hoard and caravanserai_wares

**Scribing** is a crafting skill (`skills/core.json`).
- Trainers: Ezroth (Greenwood, 15 gold per level) and Magister Selwyn (Isaborne, 20 gold per level), up to level 5. Ezroth also sells parchment, ink and a few patterns, plus 2 rotating scribing patterns.
- Materials:
  - Blank Parchment, sold by Mara and Tolly Brask.
  - Arcane Ink, scribed from arcane dust and mana dew.
  - Blank Runestone, scribed from ley motes and copper ore.
- Patterns: 31 `pattern_*` items.
  - Scrolls: 21 spells. Meteor, Haste and Blink are drop-only.
  - Runes: single-use battle consumables (Fire, Frost, Warding, Mending).
  - Sigils: trinkets (Magus, Warding, Clarity, Embers).
  - Spell scrolls take parchment and ink plus ley-drained or other materials (ley motes, static wisps, ley crystals, spellthread, essences, herbs).
- Patterns drop through `patterns_common`, `patterns_uncommon` and `patterns_rare` by rarity, and through the `patterns_scribing` table (used by Ezroth's shop and the caravanserai).

## Timebending and the Chronomancer

**Timebending** (`skills/core.json`) is a passive skill. Each level gives the character who has it +1 TU a day and +1 to their TU cap.
- How it works: `syncParty` stores the level on the character as `tuBonus`. `time.js` uses `tuMaxOf(pc)` (30 + bonus) and `msPerTuOf(pc)` (a game day ÷ (6 + bonus)), so a game day earns 6 + bonus TU.
- The skill can't be taught by trainers. It comes only from the class and from gear.
- Gear `skillBonuses` always count, for every skill, even for a character who has never trained it (`trainedSkillBonuses` only for trained skills).

**Items** (Timebending +1 each, in different slots, so they stack):
| Item | Slot | Other bonuses | Source |
|---|---|---|---|
| Stilled Hourglass | trinket | +1 WIS | In Grandfather Wheel's spoils (1 in 4 of his 35% roll) |
| Ring of the Long Afternoon | ring | +2 Max MP | In Ithnar's spoils (1 in 4 of his 35% roll) |
| Chronomancer's Mantle | back | +2 INT, +3% dodge | Sold once by Horologist Quillon, 1500 gold |

**The Chronomancer** 🕰️ is a 3-level class.
- Unlock: the **Seven Crowns of the Kedric** achievement (all seven valley bosses).
- Trainer: **Horologist Quillon** in **The Stilled Hour**. That room is hidden behind Ithnar's Tomb and opened by winding a **Stopped Pocketwatch** in the tomb. The watch is a 10% drop from Grandfather Wheel or Ithnar, and only works there.
- Every level gives Timebending +1.
  - Level 1 adds Borrowed Moment (+8 AP for 3 AP and 8 MP) and +3 Max MP.
  - Level 2 adds Stop the Clock (Slowed and Dazed).
  - Level 3 adds Ahead of Time: every battle starts Hasted and 3 AP ahead.
- With all three items and Chronomancer 3, a character earns 12 TU a game day (TU cap 36).

## The game calendar and weather (`src/engine/calendar.js`)

**Time:**
- One game day is 4 real hours, so a game hour is 10 real minutes.
- A year is 12 months of 30 days, then 5 **Dark Days** that belong to no month: 365 days, about 6 game years per real year.
- 1 Hearthmoon 1000, 00:00 began at the start of 1 January 2027 **UTC** (`CALENDAR_EPOCH`), so every player shares the same date and weather. Before that it is the year 999.

**Months:**
| | | | |
|---|---|---|---|
| Hearthmoon ❄️ | Thawmonth ❄️ | Seedtide 🌱 | Blossomrun 🌱 |
| Greenreach 🌱 | Highsun ☀️ | Emberfield ☀️ | Goldharvest ☀️ |
| Reapmoon 🍂 | Leaffall 🍂 | Mistwane 🍂 | Frostfall ❄️ |

The Dark Days count as winter.

**Weeks** have 7 days: Solday, Moonday, Embersday, Tidesday, Stormsday, Faeday, Starsday. They run on through the Dark Days. 1 Hearthmoon 1000 was a Moonday, and a game week starts on Solday.

**Everything daily or weekly now runs on game time:**
- once-a-day choices (`markToday`/`notDoneToday`), `oncePerDay` encounters and `dailyPick` (and `weeklyPick`, the
  same by the game week: `{ "type": "weeklyPick", "key", "of", "is" }`)
- rotating shop stock, NPC daily quests, and `daily`/`weekly` quests (a weekly quest's week comes from its `doneOn` game day)
- faction stats that rise or fall "per day/hour" (Brine Choir tide, court Suspicion)
- ripening items (days are game days) and hired companions' contracts

Faction stats that rise or fade over time (Suspicion, Dread, War Drums, Bloodlust, Drought and the rest) use **real** hours and days, not the game calendar.

`dayKey()` is now a game day (`"1000-01-03"`, or `"1000-D2"` on a Dark Day). `weekKey()` is `"w<day number of that week's Solday>"`. Both are still exported from `time.js`.

**TU:** 6 per game day (one every 40 real minutes), with a default cap of 30 (`TU_MAX`). Timebending adds to both.

**Weather** (`weatherAt(zone, now)`):
- **What it depends on:** the zone, the date and the hour. It is deterministic, the same for everyone, and nothing is saved.
- **How it changes:** in 3-game-hour periods, using smoothly blended noise.
  - A **cloud** value decides sunny, cloudy, or rain/snow.
  - A **storm** value decides how violent the rain or snow is.
  - In cold zones, a **chill** value decides whether it falls as snow.
- **Seasons:** summer is sunnier but stormier, winter is cloudier, and the Dark Days are gloomy.
- **Results:** Sunny ☀️, Cloudy ☁️, Rainy 🌧️ and Thunderstorms ⛈️; cold zones also get Snowing 🌨️ and Blizzard ❄️.
- **Zone climate:** `"climate": "cold"` or `"temperate"` (the default). The Kedric Valley is cold: snow all winter, about half the time in spring and autumn, never in summer. Temperate zones never snow.
- **Indoors:** `"indoors": true` on a location or zone (caves, the sewers, the Endless Dungeon) shows 🏠 Indoors.

**Conditions for calendar and weather events:**
| Condition | Example |
|---|---|
| `weather` | `{ "weather": ["thunderstorms"], "zone"? }` (the weather where the party is) |
| `season` | `{ "seasons": ["winter"] }` |
| `month` | `{ "months": ["hearthmoon", "dark_days"] }` |
| `hour` | `{ "min": 21, "max": 4 }` (wraps past midnight) |
| `timeOfDay` | `{ "times": ["night"] }`: night 21–4, dawn 5–6, morning 7–11, afternoon 12–16, evening 17–20 |
| `darkDays` | `{}` |
| `weekday` | `{ "days": ["solday"] }` (the old keys `"sun"`, `"mon"`… still work and map to the game week) |

Existing weekday content was moved to the game week: the Briar Queen on Faedays, the Bone Shepherd and Ithnar on Soldays, Gloam on Moondays, Tribute Day on Soldays, and the arena theme nights.

**UI:** the weather and the date, hour and weekday sit on the location title bar. On narrow screens they fold into one tappable icon (weather and hour) that opens the details. The game API has `game.clock()`.

**Thunder Spirits** (`kv_thunder_spirits`): only during thunderstorms, on the King's Road, Derrick's Mill, the Blackroot Mire and the Scalding Basin. You can:
- join their dance (an AGI/CON/CHA challenge: Storm Fury for the party, or a shock);
- catch the lightning (needs Ley Draining; Static Wisps);
- fight 3 Thunder Spirits (flying, shock, weak to earth; they drop Static Wisps, Ley Crystals and rarely lightning spell scrolls).

## Zone states (`src/engine/zoneStates.js`)

After major events a zone can change to a new **state** with a different feel. A zone lists its `"states"` (the first is the default). Each state can set:

| Key | What it does |
|---|---|
| `name`, `icon`, `description`, `enterText` | Shown when the zone changes to it |
| `priceFactor` | Every shop in the zone |
| `descriptions: { location: text }` | What a place says on arrival |
| `encounters: { location: [{ id, weight, conditions? }] }` | Added to a place's table |
| `hideEncounters`, `hideNpcs`, `hideObjects` | Gone while in this state |
| `npcs: { location: [...] }`, `objects: { location: [...] }` | Present only in this state |

**Engine pieces:**
- Saved as `state.zoneStates[zone] = { id, since, next?, at? }`. A pending `next`/`at` change applies on its own once that real time has passed (checked on every commit).
- Condition `{ "type": "zoneState", "states": [...], "zone"? }`. It uses the party's zone if none is given.
- Condition `{ "type": "zoneStateDays", "zone"?, "min"?, "max"? }`: game days since the zone's current state began (the Hellscar's Feast of Two Banners runs in a Sealing's first 3 days, the Greening from day 50).
- Effect `{ "type": "setZoneState", "zone", "state", "then"?, "days"? }`. With `then`, the zone moves on to that state `days` game days later.
- Effect `{ "type": "resetStoryline", "flags", "flagPrefixes", "factionStats": ["faction" | "faction.stat"], "quests", "questPrefixes", "records", "items" }` starts a storyline over.
- The location bar's clock badge shows the zone's current state.
- The validator checks every state's references.

### Isaborne's states
| State | How it starts | Feel |
|---|---|---|
| 🕊️ **Fragile Peace** (default) | — | The King lives; the court schemes |
| 💰 **The Gilded Throne** | The Chamber's Empty Throne | Vane as Lord Protector. Checkpoints and tolls, debtors' carts, Thornfang "tax collectors", masked balls. The Conclave and Order contacts and the soup kitchen are gone. Prices ×1.25 |
| 🔷 **The Azure Regency** | The Conclave's Empty Throne | Marrow as Regent. Magic licences, rationed ley wells, secret masses of the outlawed Order. Prices ×1.1 |
| ☀️ **The Radiant Theocracy** | The Order's Empty Throne | Hale as Steward. Inquisitions, free healing for the faithful, book-burnings. Corvane, the Hooded Tutor and the Conclave are gone. Prices ×1.1 |
| 🐀 **Anarchy** | All three factions discredited: Nestor's coup | King Pell reigns and Nestor rules. Brotherhood checkpoints and shakedowns; the Guard's resistance runs from the Rookery (Brannock moves there). Prices ×1.3 |
| 💀 **Enslaved** | The Necromancer's Dread reaches 100: the Siege (in any state) | The Hollow King and the dead: patrols, executions, the Bone Tithe; the living hold the Rookery (Brannock and Mother Brindle). Prices ×1.5 |
| 🌅 **Restoration** | Vessaline's Restoration completed | Celebrations; after 3 game days, back to Fragile Peace. Prices ×0.9 |
| 👑 **Long Live the Monarch** | After a Restoration, Champion with all three court factions: the King's summons in the Throne Room (**Royal Audience**) | The party rules. The Throne object gives daily revenues and petitions (rule on disputes for faction standing), and lets the party abdicate (back to Fragile Peace). Assassins, cheering crowds. Prices ×0.85 |

Peace-only encounters (the Herald, the Sermon, the Dropped Letter, the Salon invitation, being Followed, the Changing of the Guard, Guard patrols) and the court's room objects disappear in the other states.

### The court: secrets, Exposure and The Empty Throne
Each court faction has a new stat, **Exposure (0–3)**, and three secrets with proof items. At **Exposure 2** the faction is **discredited** (flag `discredited_<faction>`, −500 reputation per secret revealed).

| Faction | Secrets and where to find them |
|---|---|
| **Chamber** | Pays the Thornfang (known through `chancellor_secret`, written up at the Press). The arsenal (`chamber_weapons_seen`, written up at the Press). Forged decrees (the Seal-Cutter, Palace District). |
| **Conclave** | Funds Corvane (his desk, at his hideaway). The ley conduit (sewers). The binding sigil (a weeping apprentice, Palace District). |
| **Order** | Calder's purges (a burned survivor, Encampment). Staged miracles (a midnight rehearsal, Palace District). The suppressed Rite of Return (Brother Ilmar, Slums). |

Three ways to use a secret:
- **Print it** at **The Crier's Press**, a new venue off the Trade District: Exposure +1 and +20 Suspicion with the exposed faction.
- **Hand it to a rival** at their **Audience** (Lady Corisande in the Chancellery, or the audience rooms at the Magisterium Tower and Temple Grounds): Exposure +1 for the target, +400 reputation with the receiver, +25 Suspicion with the target.
- **Hand it back** to the faction it's about, at its own Audience: no Exposure, +400 reputation with that faction and −25 Suspicion with it. It completes the evidence quest too.

**The Empty Throne:**
- When two factions are discredited, the third offers **The Empty Throne**: a chain of three quests from its contact
  (Orrin Vale, Magister Selwyn or Prelate Maudra), each sending the party to where the step happens:

  | Faction | 1 (a challenge) | 2 (a fight) | 3 (`throne_<faction>`) |
  |---|---|---|---|
  | Gilded Chamber | The Palace Guard: Captain Hollis at the Palace Gates | Clear the Palace: the Guest Wing, Palace Courtyard | The King's Last Night: the Royal Infirmary |
  | Azure Conclave | Silence the Preachers: an encounter in the Trade District | The Binding Wards: the Cellar Stair, Palace Courtyard | The King's Last Night: the Royal Infirmary |
  | Radiant Order | Rally the Faithful: an encounter in the Slums | Purge the Magisterium: the Wardens' Hall, Magisterium Tower | The King's Last Night: the Royal Infirmary |

  All three are very difficult, as zone-state quests should be: step 1 is an 8-step challenge needing 6 successes
  before 3 setbacks (Difficult to Heroically Difficult checks); step 2's fight is at double threat (`"threatFactor": 2`
  on the encounter, threat.js); and the last night is a 7-step challenge (5 successes before 3 setbacks) at the King's
  bed before the deed itself, tried again another night on a failure: it can be tried once per game day (`oncePerDay`,
  and the Royal Infirmary's choice needs `notSeenToday`; after a try it reads "not again tonight").
  Steps 1 and 2 pay 40 and 50 gold, 150 and 200 reputation; a save with an old one-quest Empty Throne in progress
  starts its chain again from the top.
- Turning it in kills the King and moves the city to that faction's state.
- Discredit all three instead and **Nestor's coup** (`city_nestors_coup`) brings Anarchy.

### Nestor's endgame
- **The King of Rats** (Brannock): needs City Guard Friendly and evidence (the bought West Gate captain, the road tax or the masks).
  1. Arrest the captain at the new **West Gate guardhouse**.
  2. Raid **Nestor's Counting-House** under the Rusty Crow and fight **Nestor, King of Rats** (boss; once a day afterwards).
  3. Rewards: Guard +1500, Nestor −3000.
- **A Seat at the Table** (the Dice Man): needs Nestor Honored.
  1. Pay off the gate captain.
  2. Hold the counting-house against a Guard raid.
  3. Rewards: **Nestor's Signet**, the flag `nestor_lieutenant` (free passage at Anarchy checkpoints), and a daily cut at the counting-house.

### The Necromancer, Act 2: the Rites and Physician-Royal Morcant
**Dread** (a hidden-faction stat, 0–100) rises 2 a (real) day once the Rites begin (the Abomination's death), and **1 a day
faster for each Rite that is done** (`rise.plusPerFlag`: the `rite_*_done` flags; the Rite's event settles Dread at the
old rate first, so no part-day is lost). At **100** the dead take the city: the **Siege of Isaborne** comes, whatever
Rites were stopped and whoever holds the throne. Only killing Morcant ends it (Dread 0, the Rites stop).

**Line A: the Physician.**
- **The Barrow of the First Kings** (Kedric, found from the King's Road) opens only after Act 1 and with **more than 20
  clues**. Its vault's shelf gives **Morcant's Casebook** (guarded by risen kings).
- Using the casebook starts **The Physician's Casebook** (show it to Brindle), then **Before the Whole Court**: accuse
  Morcant at the Royal Infirmary (Palace Gates). *Unmask the Physician* is a 4-step challenge, 3 successes before 2
  setbacks, every step Extremely Difficult but **−2 per clue above 16** (at most −40; a challenge's `difficultyByStat`).
  A failure sets `necro_need_evidence`: no new try until another clue is found. If the King is already dead (another
  ruler), Morcant has left court: searching his empty rooms with the casebook does the same.
- **The Physician's Last Patient:** kill Morcant in his **Sanctum** in the barrow. The chosen investigator (Calder or
  Venn) fights beside the party. With the Hollow Crown's Rite done, a second Risen King fights for him. What's left of
  him can be fought again once a day.

**Line B: the Rites.** Brindle sends the party to Gurrin (**What Comes Next**, with her note), who needs 8 undead killed
and 2 Spectral Essences (**The Dead Remember**) before writing **Gurrin's Reckoning** for Brindle (**The Necromancer's
Plan**, `necro_plan_known`). Then for each Rite Brindle gives two quests once Dread reaches the previous threshold:
**Signs** (find the signs: a clue) and **Stop the Rite**. Both fail when Dread reaches the Rite's threshold first.

| Rite | Done at Dread | Signs | Stopping it | If it's done |
|---|---|---|---|---|
| The Bones of Kings | 20 | An emptied barrow on the King's Road | The grave robbers on the King's Road, or seize the corpse cart in the Slums | Risen kings walk the King's Road |
| The Poisoned Well | 40 | The Encampment's grey water | Hizard's night watch | The Rat Fever |
| The Drowned Host | 60 | Drowned with green stones on the shore | The rite in the shallows | The drowned walk the Docks |
| The Hollow Crown | 80 | Lights in the barrows | Steal the Crown from the barrow vault | A second Risen King in Morcant's last fight |
| The Dead Bell | 90 | The plague bell hauled out of the Pits | Fight the bell-ringers in the Plague Pits | Patrols of the dead in every district |

Each done Rite is a secret event (`necro_rite_*`) that runs until the storyline starts over. Walking away from the
well watch, the drowned host, the bone cart or the bell-ringers adds 2 Dread.

**The investigator's quest** (once per storyline, Act 2): Calder's **Consecrate the Graves** (6 undead, 2 Blessed Water) or Venn's
**Break the Lines** (6 undead, 4 ley motes): **Dread −5**, the only way to lower it. A party that worked alone has none.

**Starting over:** whenever Isaborne goes back to **Fragile Peace** (a zone state's `"onEnter"` effects), Acts 1 and 2
reset: clues and Dread to 0, every `necro_*` quest, the clue and Rite flags, the storyline's items, and the path to the
barrows.

### Lady Vessaline's Restoration
It can start in any ruled state (the Theocracy, Regency, Gilded Throne, Anarchy or Enslaved):
1. **An Honest Priest:** Brother Anselm at the Sword & Stein. Under the Theocracy he has to be smuggled past the zealots.
2. **The King's Rest:**
   - The King's body: the Royal Crypt door tells you where it is in each state, guarded. Under Enslaved, it is the Hollow King himself.
   - The Rite of Return: the Temple Archives, or Brother Ilmar's copy if the party kept it.
   - A Sunbloom.
3. **Long Live the King:** overthrow the ruler at the Throne Room doors (Vane, Marrow, Hale, Nestor and King Pell, or the Hollow King), then raise the King at the Temple altar.

Turning it in:
- The city goes to Restoration, then Fragile Peace 3 game days later; the record `isaborne_restorations` goes up by 1.
- **Everything resets:** Exposure, court Suspicion, Dread, secrets, the Empty Throne, the Rites, Nestor's endings and the Restoration itself, so every storyline can be played again with the same characters. When the city reaches Fragile Peace, the whole Necromancer storyline starts over from the first clue.

### Seasonal states
A zone's `"seasonalStates": [{ "state", "months": [...], "trigger"? }]` come and go with the calendar while the zone is in its default state, and are never saved.
- **Trigger:** `"trigger": { "weather": { "blizzard": 3, "snowing": 1 }, "window": 16, "min": 18 }` holds the state back until the zone's weather passes a threshold during those months.
  - Each 3-game-hour weather period scores by its weather.
  - Once the last `window` periods add up to `min`, the state sets in and lasts to the end of the months.
  - It is worked out from the deterministic weather, once per season.
- Any state the party causes overrides the season and ends it for that season. That is stored as `seasonEndedAt`, and next year's season comes as usual.
- One state per zone.

### The Kedric Valley's states
| State | How it starts | How it ends | Feel |
|---|---|---|---|
| 🌾 **The King's Peace** (default) | — | — | As before |
| 🌨️ **The Long Winter** (seasonal) | A great blizzard between Frostfall and Hearthmoon: 2 game days of snow scoring 18+ (blizzard 3, snowing 1). That happens in about 3 winters in 4, typically in mid-to-late Frostfall; mild winters pass without it | The thaw (Thawmonth), or any state the party causes | No caravans; frost wolves, avalanches, stranded travellers, blizzard spirits (in snow), the frozen mire (loot under the ice). Prices ×1.15 |
| 👺 **The Boar's Teeth Rising** | **War Drums** (Boar's Teeth stat) reach 100 | **The Long Road Back** (Corra): break the siege of Derrick's Mill, burn 2 war camps, kill **Warchief Skarn** (boss) at Lookout Rock | War bands, refugees, the burning farm, siege runs; no caravans, Farid or the dairy herd. Prices ×1.4 |
| 🐉 **The Green Terror** | Verdigrax's **Wrath** reaches 100 | **The Dragon Hunt** (Aldric): bring down **Verdigrax, Terror of the Valley**, a flying boss who takes off again 25% of rounds | Strafing runs, kobold tribute, poison fog spreading, burned caravans. Brask sells **Dragon Harpoons** (a battle item that deals damage and drags a flyer down). Prices ×1.2 |
| 💨 **The Tide Ascendant** / 🔥 **The Cinder Ascendant** | That side's **Ascendancy** reaches 100 | **Fire and Water** (below) | Tide: floods at the mill, scalding fog, steam patrols; Ignar gone. Cinder: wildfires, lava over the road (obsidian), fire patrols; Vashe gone |
| ♨️ **The Concord** | **Fire and Water** done while Friendly with both | Either side's Ascendancy reaching 100 again | Peace in the basin, hot springs (full heal), elemental traders. **Seren of the Stone** at the Parley Stone trains both Tidecaller and Cinderborn; during the Concord neither class needs that faction's friendship |
| 🎭 **Nestor's Road** | Isaborne's Anarchy, or selling the toll ledger to Nestor | **Clear the Road** (Aldric): storm the Brotherhood's tollhouse at the Waypost, defeat **Road-Marshal Crane** (boss); or Isaborne's Restoration | Tolls on the road (Nestor's lieutenants pass free), Brotherhood wagons to rob or guard; Corra is gone. Prices ×1.25 |
| 💀 **The Barrows Wake** | The Necromancer's Dread reaches 60, or the Siege of Isaborne | Morcant's defeat, or Isaborne's Restoration | The dead march on the road, refugees from the city at the mill, corpse-candles in the mire; Ithnar rises any night, not just Soldays. Prices ×1.2 |

**The counters:**
- **War Drums** rise 3 a (real) day once the goblin storyline has begun (the mill defended, or the lookout camp stormed or reported). They go down when you:
  - storm the camp: −20
  - beat Grukk: −30
  - finish a goblin patrol: −10
  - kill a war band during the Rising: −5
- **Wrath** belongs to a new hidden faction, `the_green_dragon`. It rises 2 a (real) day once the party has met Verdigrax. Robbing her hoard adds 15; beating her sets it to 0.
- **Ascendancy** (Tide and Court, each) fades 3 a (real) day. It goes up when you help that side:
  - its daily quest: +10
  - helping it in a skirmish: +5
  - its trial: +15
  - killing the Ashen Matriarch: +40 for the Tide
- **Fire and Water** (read on the Parley Stone; needs Ithnar's tomb open and the basin out of balance, or Friendly with both): rebind 3 Fire and 3 Steam Essence at Ithnar's bier, then tell Sister Anwen. With both sides Friendly it leads to the Concord; otherwise, back to the King's Peace.

## The Auction House (`src/engine/auction.js`, `auctionStore.js`, `auctionClient.js`)
Players sell items to each other at **the Auction House**, off the Trade District. Talk to **Auctioneer Mirelle** to open it.

**The rules:**
- **Selling:** pick an item (or part of a stack) and a starting price. The items leave the inventory at once.
  - Gear keeps its sockets, gems, modifiers and Taint.
  - Quest items and money can't be sold, nor a charged item that's partly used.
  - Up to 10 lots per character at a time.
- **Bidding:** a bid must be at least the starting price, or beat the highest bid by 5% (at least 1 gold). The gold is taken when the bid is placed.
  - Raising your own bid only takes the difference.
  - When someone outbids the party, its gold comes back by mail.
  - A seller can't bid on their own lot.
- **Closing:** a lot closes when **one full real-world day** passes without a new bid (24 hours after the last bid, or after posting if nobody bids).
  - With bids: the highest bidder wins the item, and the seller gets the price less the house's **5% cut**.
  - With no bids: the item goes back to the seller.
  - A lot nobody has bid on can be withdrawn.
- **The Mailbox:** everything the house owes a character (won lots, sale money, refunds, returned items) waits there until it's collected at the Auction House. That's how players who are offline get paid.

**Where the auctions live** (picked when the Auction House first opens):
| Where | Who trades together | Clock |
|---|---|---|
| The game server (`npm run dev`: `scripts/auction-plugin.js`, book in `saves/auction.json`) | Every character on that server | The server's |
| The published playtest (the artifact's shared `db` store) | Everyone playing the playtest. Visitors the platform only lets read (usually anyone from outside the owner's organization) can browse but not trade | Each player's |
| Neither | Only the characters saved in this browser | This browser's |

**Code:**
- **Rules:** all three use the same functions in `auction.js`, working on a "book": `{ listings, mail }`.
- **Player id:** each character gets an auction id, `state.auctionId`.
- **Untrusted data:** items arriving from other players are checked (`checkPackage`) before they go into an inventory. Anything that's no longer in the game, or is malformed, stays in the mailbox.

## The Saltreach (`content/*/saltreach.json`)
A warm, dry frontier south of the Kedric Valley, at levels 7–12. The Guard's barricade at the **Far Bank** of Derrick's Mill opens once **The Defence of Derrick's Mill** is done; then Caravan Master Odalys offers **The First Caravan** down the Sunward Road.

**New engine pieces:**
- **Arid climate** (`"climate": "arid"`):
  - rain is rare (about 3% of the time, and sometimes a storm);
  - **Dust Storm** blows up all year;
  - **Scorching** comes on midday in the hot months (about 40% of summer).
  - Zone climates are now `temperate`, `cold` or `arid`.
- **Zone hazards** (`zone.hazards`, `hazards.js`): on each Explore outdoors in the listed weather, the party gets a debuff, unless it carries the protecting item (one is used up). In the Saltreach, a Scorching day makes the party **Parched** (−3 CON, −2 AGI, −2 WIS, −4 Max HP for an hour) unless it carries a **Waterskin**.
  - Parched is cured by drinking water, mint tea, a prickly pear, a Cooling Flask, the Great Well or the Shrine's pool.
  - A hazard can leave out `weather` (any weather), list `locations` (only there) and take `conditions` (only while
    they pass). The Infernal Depths' heat uses this.
- **Irresistible debuffs:** `"irresistible": true` on a debuff skips the resist roll.
- **Travel discounts:** a buff with `"travelDiscount": { "zones": [...], "amount": 1 }` shortens every route in those zones, never below 1 Explore. A mount pet can carry the same field (`"mount": { "travelDiscount": … }`): it counts while a party member rides it (the Sundered Steppe's steppe horse). **Strider rental** at the Strider Pens: 15 gold a game day, or 8 for friends of the Clans.
- **Item checks and gear pieces:** `hasItem` conditions and `takeItem` effects now count unworn gear pieces of an item ("sunheart#4"). A piece that's taken gives back any gems in it.
- **Glassblowing:** a crafting skill taught by Ishaq at the Cistern Bazaar. 9 patterns: Glass Vial, Sun Goggles, Cooling Flask, Firebottle, Glass Dagger, Clear Lens, Stained-Glass Charm, Prism Focus and Mirror Shield. They're made from Glass Sand, Salt Crystal, Desert Glass and Sunstone.

**Places:**
| Explorable | Venues |
|---|---|
| The Sunward Road (7–8) | The Dust Gate (8 explores from the road; Captain Idris Hale; the way through to Halward's Well: the road and the Well don't connect directly), Sixfingers' Cave (Dagan Sixfingers) |
| Halward's Well (the oasis town) | Cistern Bazaar (Old Tamsin, Ishaq), Thirsty Jackal (Dunya; bounty board), Blue Tent (Consul Farah), Salt House (Factor Brennic Vane), Shrine of the Last Water (Lamplighter Ilyas), Strider Pens (Rakim Dune-Strider), the Great Well (Mother Ysolde; the Council Stone) |
| The Scorchstone Badlands (8–9) | The Bone Spire (Gharrak the Laughing) |
| The Glass Flats (9–10) | The Brine Works (Foreman Durna; war-golem; the deep shaft), the Mirage Market (event) |
| The Kedra Gorge (9–10) | Hollowcliff (Headwoman Oona, Elder Sesh), the Weeping Stair (the Chalk Pilgrim) |
| Old Solace, the Buried City (10–12) | The Seventh Door (the Sphinx), the Sun Vaults (Solithra) |

**Factions:**
- Halward's Well (`well_council`)
- The Saltreach Company
- The Sirocco Clans (start wary)
- The Lamplighters
- The Bonegnaw Packs (hostile)
- The Qasrimari Consulate
- The lizardfolk exiles count as the Encampment.

**Counters** (faction stats):
- **Bloodlust** (gnolls): +3 a (real) day once the gnolls have noticed the party, +10 for each caravan left to them. War camps −15, packs −3, Gharrak −50. At 100 → **The Laughing Horde**.
- **Drought** (the Well): +4 a (real) day once the party has seen the Well, until its fate is decided. At 100 → **The Dry Season**.

**Storylines:**
- **The First Caravan:** Odalys's escort down the Sunward Road.
- **Falling Water → Under the Salt** (Mother Ysolde): the Company's deep shaft broke into a Solari cistern, and the Well is draining into it. At the **Council Stone** the party chooses one of four endings:
  - **Stop the Pumps:** sabotage the pumps and beat the war-golem; the Well is saved.
  - **The Water-Share:** a 4-step negotiation; the Well is saved and everyone gains standing.
  - **The Company's Peace:** break the Clan raiders → **Company Town**.
  - **The Clans Ride:** stop the pumps and beat the war-golem → **The Sirocco Pact**.
- **The Laughing King** (Captain Hale): burn 2 war camps, find the Bone Spire, kill Gharrak (repeatable). He was fleeing "the One Beneath the Dunes", a hook for the deep desert.
- **The Painted Doors → The Chalk Pilgrim** (Elder Sesh): find the chalk marks in the gorge, lay the drowned to rest, show the rubbing to Hizard in Isaborne, and stop the Chalk Pilgrim at the Weeping Stair (repeatable). He is the messenger between the Pale Teacher in the south and Morcant in the north. Afterwards Hizard visits his aunt and leaves a gift.
- **The Sleeper Under the Flats** (Ilyas): find Old Solace, then pass the Sphinx, either with three riddles (6 in the pool, chosen at random) or a fight. At the Sunheart's cradle:
  - **Take the Sunheart** (legendary trinket) → **Glassfire**;
  - or **swear the oath** (Oathkeeper's Lamp).
  - Solithra can be fought again from the cradle.
- **Glassfire:** the hunt leader must carry a **Mirror Shield** to call down Solithra, the Sun Unbound (level 13). Then put the Sunheart back.

**Zone states:**
| State | How it starts | How it ends |
|---|---|---|
| 🛤️ The Long Road (default) | — | — |
| 🏜️ The Dry Season | Drought 100 | **Water Rights** (stop the pumps) |
| 🐾 The Laughing Horde | Bloodlust 100 | **Break the Siege**: 3 assaults, then Gharrak |
| 🏭 Company Town | The Company's Peace, or Isaborne's Gilded Throne | **The Uprising** (Clan prisoners, war-golem), or Isaborne's Restoration (if it came by charter) |
| 🌪️ The Sirocco Pact | The Clans Ride | **The Company Returns** (Consul Farah) |
| 🔥 Glassfire | The Sunheart taken | **Glassfire** quest |

**Events:**
- **The Mirage Market:** random, on hot days; one game day.
- **The Uncovering:** after dust storms; 3 days of tombs and streets in Old Solace.
- **Flash Flood:** rain in the gorge.
- **The Great Strider Race:** every Emberfield; ride or bet.
- **The Locust Swarm:** random; prices ×1.2.
- **Expanded events:** the Far Winds caravans now come through, and the Night of Lanterns reaches Halward's Well and Hollowcliff.

**Classes:**
- **Wind Rider:** Rakim; Sirocco Clans 3,000.
- **Lamplighter:** Ilyas; Lamplighters 3,000.
- **Sunblade:** the Sphinx; all three riddles answered, and The Sleeper Under the Flats done.

**Bosses** (all repeatable):
- Dagan Sixfingers (8)
- the Brine Works War-Golem (9)
- Gharrak (10)
- the Chalk Pilgrim (10)
- the Sphinx (11)
- Solithra (12) and the Sun Unbound (13)

**Recruits** (level 0):
- Clan scout (Clans 3,000)
- Lamplighter acolyte (Lamplighters 3,000)
- Lizardfolk reed-warden (after the Chalk Pilgrim)

**Other:**
- **Pets:** Sand Fox (Badlands) and Bronze Scarab (Old Solace).
- **Achievements:** 15.
- **Links to other zones:** Kedric's Long Winter stalls the caravans; Nestor's Road fills the Sunward Road with smugglers.

### The Saltreach brought up to the guide (`content/*/saltreach_fix.json`, `items/saltreach_gear.json`)
Generated by `/home/claude/gen/sr/build_f1.py` (not committed).
- **Encounters:** every explorable area (the Sunward Road, Halward's Well, the Badlands, the Glass Flats, the Kedra Gorge,
  Old Solace) now has 30+ always-on encounters weighted 15 common (9) / 10 uncommon (3) / 5 rare (1); existing rows
  were re-tiered by their old weights. 74 new ones, including one new fight per wild area on its own table.
- **Monsters:** five new families (Carrion, Basilisks and Rock Lizards, Brine Oozes, Gorge Harpies, Tomb Robbers), six
  each, levels 5–13, one elite each, with crafting drops (Carrion Plume, Basilisk Scale, Brine Gel, Harpy Quill, Tomb Dust).
  Gnolls carry a little gear (`sr_gnoll_spoils`), Company men their kit (`sr_company_kit`).
- **Gear:** 93 zone pieces (100 with the old ones), levels 1–3: 27 common, 31 uncommon, 23 rare, 10 epic, 2 legendary.
  37 have patterns (common and uncommon a few at a time in Ishaq's and Old Tamsin's rotating stock, rare and epic in `sr_zone_patterns`), 43 are in
  shops (many by standing: the Clans, the Consulate, the Company and the Lamplighters now have rewards up to Champion),
  27 in the zone table `sr_zone_gear` (rolled from `saltreach_finds` and caches), the rest from drops and quests.
- **Quests:** 23 one-offs (category "The Saltreach"; two reach the Boar's Teeth and Derrick's Mill, one the Kedric
  caravanserai). Side chains **The Scarab Court** (Ankhet, under Old Solace: hide, guard or trade; a daily gift after)
  and **Two Springs** (Hollowcliff: judge for the Reeds, the Stones, or dig a shared channel; a spring encounter after).
  Hidden line **Halward's Lens**: a rare Cracked Old Lens from glass constructs → Ishaq → the old songs (the blind singer,
  the ferryman) → three hidden glyphs → Halward's Vault under the Great Well and the **Glass Warden** (boss, level 12,
  repeatable at the bier) → **Halward's Lens** (legendary).
- **Talents:** eight (Carrion-Wise, Stone-Steady, Salt-Cured, Wind-Eared, Robbers' Ruin, Well-Travelled, Scarab-Blessed,
  Water-Finder), each from a new achievement.

### The Saltreach: the Spice Road expansion's content for the original zone (`content/*/saltreach_more.json`)
Generated by `/home/claude/gen/sr/build_f2.py`. At the original zone's level (about 9), per the guide's rule for earlier content:
- **Gear:** 10 pieces (`items/saltreach_more_gear.json` plus the **Strider Saddle**, a saddle with rider bonuses).
- **Patterns:** Sand-Glass Lantern (glassblowing, Ishaq's rotating stock), Desert Veil (tailoring, Old Tamsin's rotating stock), Strider Saddle
  (leatherworking, Rakim).
- **Encounters:** 15 (2–3 per area): a salt-smugglers' tip, a sun-blind pilgrim, a lost strider, a debtor at the Jackal,
  a mirage that hides a real cache, Old Grandfather's shed carapace, a lizardfolk wedding, and more.
- **Open side chain: Ishaq's Apprentice.** Smoke on the Glass Flats leads to **the Drowned Cistern** and Tamir, Ishaq's
  runaway apprentice. Four quests: The Runaway Apprentice (Ishaq: find him; talk to Tamir), Not Coming Home (Tamir:
  carry his green glass and his message back to Ishaq), The Long Walk Out (Ishaq: escort him to the cistern), then
  Master and Apprentice (Tamir: his "Settle the quarrel" talk choice). Send him home, back his kiln, or make them
  partners. **Home** (+50 Well Council): Tamir leaves the cistern (`sr_tamir` has `notFlag sr_tamir_home`) for the
  bazaar furnace as `sr_tamir_furnace`, selling clear glass. **Backed:** he gives his Sand-Glass Lantern pattern once
  (flag `sr_tamir_gift`; a talk choice covers saves that chose this before) and sells green glass, the Apprentice's Glass
  Charm included. **Partners** (+20): his cistern shop adds glass vials. Ishaq's and Tamir's greetings and the kiln's
  look follow the ending; the kiln no longer hands out free goods.
- **Hidden side chain: The Sixth Finger.** A Finger-Bone Ring (1% from Dagan's old smugglers) starts it: find the second
  hoodoo, then open the six-fingered lock in **Sixfingers' Old Hideout** for **Sixfingers' Ring** (epic).
- **One-offs (5):** Strider Trouble (Rakim), The Jackal's Tab (Dunya), A Gift for the Bride (Oona; the bowl is sold by
  Ishaq while the quest is active), The Safety Inspection (Durna), Brother Tobiah's Lamp (Ilyas, after his lamp turns up).
- **Rare boss: Old Grandfather** (giant scorpion, level 11): find his shed carapace (a rare Badlands encounter, which
  also reveals the hideout), then set out 3 raw meat at his den in the hideout. Repeatable.

### The Spice Road (`content/*/spice_road.json`), the Saltreach's expansion, around level 14
Generated by `/home/claude/gen/sr/build_f3.py` (modules `f3_world.py`, `f3_monsters.py`, `f3_enc.py`, `f3_quests.py`).
The rest of the expansion is in the sections below (gear and quests, classes and the rest, caravans).
- **Lead-in:** Consul Farah offers **Letters That Never Came** once the party is a Close Ally of the Qasrimari Consulate
  and has finished The Laughing King. Accepting opens Halward's Well → the Spice Road (`openPath`).
- **Areas (5, 30 always-on encounters each at 9/3/1):** the Spice Road, the Singing Dunes, the Bitter Coast, the Tombs
  of the Sun-Kings, and the Gates of Qasrimar (mostly peaceful). Sub-locations: the Caravanserai of Nine Wells and the
  Caravan Ground (sanctuaries), the Last Cistern, the Wandering Camp, the Hollow Dune, the Salt Pans, Ammar's Light, the
  Pale Classroom, the Customs House and the Sun Gate (shut: the writ of passage waits for the Qasrimar zone).
- **Factions:** the Duneborn (start −500; stat **Sand Tide** 0–100), the Gate Wardens of Qasrimar, and the Pale School
  (enemy).
- **Story:** lead-in (2 quests), Act 1 *The Sealed Wells* (Nine Wells, unseal three wells, water chits, Kharsa at the
  Last Cistern; opens Kedra Gorge ↔ Bitter Coast), Act 2 *The One Beneath the Dunes* (the Wandering Camp, guest work,
  three lost verses incl. Old Solace and the Kedra Gorge, the Hollow Dune: sing it to sleep (`sr3_sung_to_sleep`) or kill
  it (`sr3_one_beneath_slain`); opens Singing Dunes ↔ Scorchstone Badlands), Act 3 *The Gates of Qasrimar* (the first
  caravan south, three clues at the gates, the First Student in the Pale Classroom, Idrees's letter home → flag
  `sr3_open_road`, `sr3_markets_open`). Bosses: Kharsa (14), the One Beneath (16), the First Student (16); the first and
  last can be fought again once a day.
- **Sand Tide (zone state `sand_tide`):** the stat rises 2 a day from Act 2 on (flag `sr3_dunes_stirring`); unsealing
  wells and many Duneborn-friendly choices lower it. At 100 (from Long Road, Company Town or Sirocco Pact) the state
  begins; the previous state is remembered in flags, and the repeatable **Still the Sands** (Zaynab) ends it at the
  Hollow Dune, restoring that state and setting the stat to 0.

### The Spice Road's gear, side stories and quests (`content/*/spice_road_more.json`, `items/spice_road_gear.json`)
Generated by `/home/claude/gen/sr/build_f5.py` (`f5_gear.py`, `f5_quests.py`); run after `build_f3.py` and `build_f4.py`.
- **Gear:** 84 pieces at gear level 3–4 (24 common, 28 uncommon, 21 rare, 9 epic, 2 legendary): 41 with patterns (common
  and uncommon ones sold by Zahra, Tariq, Bilal and Layla; rare and epic in `sr3_zone_patterns`), shop pieces gated by
  Duneborn, Gate Warden or Well Council standing, `sr3_zone_gear`, six family drop tables (`sr3_gear_*`, rolled through
  `sr3_gear_drops`), boss drops (Kharsa's Key-Chain, the First Student's Slate, the Scale of the One Beneath) and quest
  rewards. Materials: singing sand, sunglass, wyrm scale, bitter salt and the families' own.
- **Cooking:** four Qasrimari recipes (Caravan Kebabs, Saffron Date Sweets, Salt-Baked Mackerel, Spiced Crab Stew).
- **Open side chains:** *The Ghost Caravan* (Yusra → Idrees; the Lost Caravan's ledger, its ghost guard, the Spear of
  the Sun Gate), *Salt and Steel* (Mira Saltfoot: short weight, corsairs, then break the Company's concession or broker
  a fair price at the Salt Pans), *The Keeper of Ammar's Light* (Nawal: oil, the grey ship, light the lamp; Lamp of the
  Light, flag `sr5_light_lit`).
- **Hidden line: The Ninth Well.** A Bronze Water-Clock (2% from the Embalmed) → the tenth hour at a water-clock in the
  Tombs → the Ninth Well (new sub-location) and the Last Sun-King (boss, 17) → Voice of the Dunes (legendary),
  Sand Tide −30, and a once-a-day drink from the well.
- **One-offs (15):** two reach other zones (Spice for the Capital → Isaborne's Market Square; An Old Partner → the
  Caravanserai on the King's Road, which also raise the King's Road's safety).

### The Spice Road's classes, pets, companions, events and more (`content/*/spice_road_extra.json`)
Generated by `/home/claude/gen/sr/build_f6.py` (`f6.py`); run after `build_f5.py`.
- **Classes:** Sandshaper (5; Zaynab, Duneborn Close Ally after the Hollow Dune), Saffron Duelist (5; Tariq, Qasrimari
  Consulate Champion), Sun-Warden (3; the Shade of the Last Sun-King at the Ninth Well, after the hidden line).
- **Pets:** Riding Camel (mount for 2; bought from Bilal's camel lines, Duneborn Friendly, 300 gold), Wyrmling (after
  killing the One Beneath, fed raw meat), Salt Flamingo (Bitter Coast, crab meat), Glass Beetle (Singing Dunes, sunglass).
- **Companions:** Zaid of the Wandering Camp (Duneborn rider, free at Honored) and Nadira the Saffron Blade (Caravan
  Ground, free at Gate Wardens Honored).
- **Events (random):** the Red Wind, the Singing Night, the Salt Harvest, the Great Caravan (after the Open Road; raises
  Road Safety).
- **Rare bosses (15):** the Salt Queen (find her shed shell on the Bitter Coast, then lay 3 bitter salt on the tideline
  at the Salt Pans) and the Glass Colossus (find its glass footprints in the dunes, then strike it with 2 sunglass).
- **Talents (7) and achievements (23,** titles "of the Spice Road" and "the Caravan Master"; caravan achievements use
  the `caravanRuns` record).
- **The original Saltreach:** 5 new encounters in each of its six areas, once the Spice Road lead-in has started.

### Caravans (`src/engine/caravans.js`, errand type `caravan`)
The land version of ship errands. An off-duty PC leads a caravan between two trading posts on the road to Qasrimar
(Isaborne Trade District, Derrick's Mill, Halward's Well, the Caravanserai of Nine Wells, and the Gates of Qasrimar once
flag `sr3_markets_open` is set), there and back. Caravans open once the party has met **Caravan Master Odalys** (strider
pens, Halward's Well; after the Spice Road lead-in), who teaches the new skill **Caravaneering** (−2% risk and +3% payoff
a level). The **Caravan Board** (strider pens; Isaborne market square) reads out Road Safety (`roadReport` effect).
- **Road Safety** (`state.roadSafety`), 0–100 for each leg (the King's Road, the Sunward Road, the Spice Road): starts at
  25, falls 3 a game day, +3 for every battle won in the leg's areas, and the `roadSafety` effect
  (`{ "type": "roadSafety", "leg": "spice_road", "amount": 20 }`) for story deeds. A hazard zone state (Long Winter or
  Nestor's Road in the Kedric Valley; Dry Season or Laughing Horde in the Saltreach for the Sunward Road; the Sand Tide for
  the Spice Road) takes 25 off while it lasts. With flag `sr3_open_road`, no leg falls below 35. The weakest leg crossed
  sets the risk.
- **Hires:** up to 4 guards (40 gold each: −4% risk) and 4 carters (25 each: +45 gold of payoff, +1.5% risk), paid up
  front; a quarter less when Friendly with the Qasrimari Consulate. Hated by the Duneborn: +5% risk on the Spice Road.
  In the Sirocco Pact state the Pact takes a 15% toll on runs over the Saltreach legs.
- **Payoff** 65–455 gold (`caravanPayoff`: distance and carters, ×1.25 on the Spice Road), about 65% of a sailing run
  (`CARAVAN_SHARE`), since a caravan needs no ship. Risk 5–70% (`caravanRisk`).
- **When it goes wrong:** the cargo is lost (and the leg's safety −5); 20% of the time raiders take the leader captive
  (mishaps.js, the leg's `captors` table), 25% they are stranded at the far post.
- Tests: `tests/caravans.test.mjs`.

## World events (`content/events/*.json`, `src/engine/events.js`)
Smaller than a zone state. An event can span several zones, and it keeps running through zone-state changes unless it says otherwise.

**City Notice Boards** (`city_notice_board`, in the Palace, Trade, Docks and Slums districts of Isaborne) post one of the
city's everyday notices. The ones about the Crown only appear while there is one. The board also uses the
`eventNotices` effect (`{ "type": "eventNotices", "neighbors": true, "horizonDays"?: 45 }`), which posts every world
event in the city's zone and the neighboring zones (those reached by a direct connection; `neighborZones()`) that is
running now (NOW, with days left) or whose season begins within 45 game days (COMING). Random events can't be foreseen,
so they're only posted while running. Each event's optional `"notice"` is the in-world line posted for it. (The
herald's proclamation no longer reads out notices.)

An event's start and end notices only reach a party inside one of its `zones` (no zones = everywhere). Elsewhere it runs silently; its badge shows on arriving in its zone.

```json
{ "id", "name", "icon", "description", "zones": [...], "startText"?, "endText"?,
  "triggers": [
    { "type": "season", "months": [...], "weather"?, "window"?, "min"?, "conditions"? },
    { "type": "conditions", "conditions": [...] },
    { "type": "random", "chance": 0.04, "conditions"?, "modifiers"?: [{ "conditions", "factor" }] },
    { "type": "schedule", "firstDay": 4, "days": 40, "gap": [103, 293] }
  ],
  "days"?, "endConditions"?, "cooldownDays"?, "once"?, "conditions"?,
  "onlyInStates"?: { "zone": [states] }, "notInStates"?: { "zone": [states] },
  "onStart"?, "onEnd"?, "dailyEffects"?, "priceFactor"?,
  "places"?: { "<location>": { "encounters", "hideEncounters", "npcs", "hideNpcs", "objects", "hideObjects", "description" } },
  "connections"?: [{ "from", "to", "distance" }] }
```

**Scheduled (game-wide) events:** a `"schedule"` trigger gives every player the same dates. The first window opens
`firstDay` game days after the calendar epoch and lasts `days`; each next one opens a rolled `gap` (min–max game days,
rolled from the event id, so it's the same for everyone) after the last one closed (`scheduleWindow` in events.js). A
party that fails the event's `"conditions"` still has it running, unseen: no encounters, no badge, no notice. Its
`"endConditions"` end it early for that party only, and it doesn't start for them again until the next window. Notice
boards post scheduled events as COMING within 45 days, like seasonal ones.

**Starting an event:**
- `season`: runs for the listed months, once its weather threshold (if any) has been met that season.
- `conditions`: starts as soon as the conditions pass.
- `random`: rolled once a game day, with `modifiers` multiplying the chance.
- The effect `{ "type": "startEvent", "event" }` starts one directly.

**Ending an event:**
- After `days` game days, or when its season's months are over.
- When its `endConditions` all pass.
- With `{ "type": "endEvent", "event" }`.
- `cooldownDays` blocks a restart for that long.

**While an event runs:**
- `places` adds or hides encounter rows, NPCs and room objects, and adds a line to a location's description.
- `connections` open temporary places, in both directions.
- `dailyEffects` fire once per game day.
- `onlyInStates` / `notInStates` pause it while its zones are in the wrong state, so a party-caused zone state overrides it.
- Condition `{ "type": "event", "event" }` gates rows, choices, shop stock and quests on it. The old `seasonalEvent` / `endSeasonalEvent` still work as aliases.
- Running events show on the clock badge, and their `priceFactor` applies to shops in their zones.

| Event | How it starts | What happens | How it ends |
|---|---|---|---|
| 🐫 **The Bazaar of the Far Winds** | 4% a game day, once the Docks and the Kedric caravanserai are known; half as likely after the party has robbed it | A bazaar tent-market behind the Trade District (Zahirah: eggs, scrolls, saffron, caravanserai wares); her traders at the caravanserai; camel-trains on the King's Road to guard or rob; spice tasting and pickpockets | 5 game days (20-day cooldown), or early if robbed |
| 🏆 **The Grand Tournament** | The first time the party becomes Arena Champion, then every Highsun | The Tournament Bracket at Krunk's Arena: four challenge bouts (Brynhild Oakenshield, Muckmaw the Mountain, Magister Quillon, the Masked Knight); crowds in the Trade District, champions at the Sword & Stein. Winner: the **Tournament Laurel**, 300 gold, and a glimpse behind the Masked Knight's visor | Winning the final, or after 7 game days |
| ☄️ **The Falling Star** | 1% a sunny game day (120-day cooldown) | Three Star-Fall Craters (the Greenwood, the hills above the King's Road, the Blackroot Mire), each with rivals for 2 Starmetal Ore; comet-watchers (**Starlit Mind**); Ezroth sells **Pattern: Sigil of the Stars** | All three claimed, or 7 game days |
| 🐀 **The Rat Fever** | 1.5% a game day once the sewers are known, or straight away when the Necromancer's Rite of the Poisoned Well is done | Fever houses, quarantines and plague-doctor quacks in the Slums, Docks, Greenwood Village and Derrick's Mill; Fever Cures from Mother Brindle; prices ×1.1; Dread +1 a day while the rites are on | **The Cure** (Mother Brindle): 3 feverfew (Gammer Rue), 2 Blessed Water (Father Komen), and kill the Brood Mother |
| 🥚 **The Hatching** | Verdigrax beaten 3 times (the count resets). Not during the Green Terror | Wild Wyrmlings in the mire and on the road, raided farms, a lost hatchling to tame (a Greenscale Wyrmling pet), and the Nesting Grounds, where an egg can be found | Clear the Nesting Grounds (Clutch-Mother Szisk), or 10 game days |
| 🏮 **The Night of Lanterns** | Every year's Dark Days, in every zone | Lanterns for the dead (**Ancestors' Blessing**), friendly ghosts with treasure or a Necromancer clue, a message from a dead soldier, and Lantern Shrines at the Woodland Cemetery and Ithnar's Mausoleum. Under the Enslaved state, lanterns become defiance against the risen patrols; in the Grey Blight they hold the fog back | The end of the Dark Days |
| 🌊 **The Black Tide** | Mistwane, after a run of storms (5 game days) | Brine Choir raids on the Docks, the drowned on the Shoreline, things in the sewer outfalls, a fisherman pulled under, and the **Drowned Grotto** open from the Shoreline, where the **Tide-Caller** (boss, level 10; Tide-Caller's Conch) sings at her altar | The Tide-Caller killed, or after 5 days |
| 👑 **The Crown Jubilee** | Every Blossomrun, only in Fragile Peace or Long Live the Monarch (3 game days; prices −10%) | The parade in the Palace District with an assassin to spot (a story challenge, then hired blades); the first time, a **Jubilee Medal**. Pickpockets and street feasting in the Trade District | After 3 days |
| 🔥 **The Great Fire** | 4% a sunny Emberfield day (60-day cooldown) | Burns the Slums, then the Trade District the next day, then the Encampment: bucket brigades, people trapped in burning houses, looters | Three successful brigades, or after 4 days |
| 🔮 **The Azure Convocation** | Every Seedtide, not under the Radiant Theocracy (5 game days) | At the Magisterium: a duelling bracket (three challenge duels, then the **Archmage Ascendant**, boss, level 12; Ascendant's Orb), daily lectures and scrolls. Wild magic in the Palace District (buffs, or loose constructs) | After 5 days |
| ☀️ **The Pilgrimage of Radiance** | Every Highsun (6 game days) | Pilgrim columns on the King's Road, at Derrick's Mill and in Greenwood Village (blessings, or deathcult ambushes), a relic procession in the Palace District, and the Pilgrims' Reliquary at the Temple Grounds | After 6 days |
| 🍞 **The Bread Riots** | 1.2% a game day (×3 under the Gilded Throne; 60-day cooldown; prices +15%) | A mob at the Guildhall: back the Guild and the Watch, back the hungry, broker a deal, or expose the hoarders' warehouse found on the Docks. Each way shifts reputations differently. (It never changes the city's state: that's the storyline's job) | Any resolution, or after 4 days |
| 🔨 **The Auction of the Age** | 1.5% a game day once the Auction House is known (60-day cooldown) | The Grand Lot at the Auction House (600 gold and a story challenge, once a day; the first win is **the Sunken Emperor's Greaves**, a legendary legs piece; later ones are treasure), smaller lots, collectors to fool, and a heist on the roof to stop | After 4 days |
| 💧 **The Undercity Flood** | Every Thawmonth, once the sewers are known (5 game days) | Slimes and rats up from the sewers into the Slums and the Docks, trapped sewer-workers, and the **Flooded Cistern** off the sewers, where the **Sewer King** (boss, level 8; Crown of the Sewer King) holds court | The Sewer King killed, or after 5 days |
| 🐪 **The Qasrimari State Visit** | 1.2% a game day once Halward's Well and the Palace District are known (90-day cooldown) | The envoy's caravan on the Sunward Road, at Halward's Well and on the King's Road (escort, desert assassins), a gift to find in the Trade District, and a plot against the envoy in the Palace District that the Gilded Chamber would like to succeed. Foiled: Qasrimari spices, saffron and mint tea at Hannelore's stall until the next visit | After 6 days |
| 🪔 **The Festival of Far Fires** | Every Leaffall once Hizard is known (5 game days); hidden while the Black Tide or the Great Fire runs | Food stalls and Hizard's stone game at the Central Fire, stories and dancing in the Encampment, and (at Friendly with the Encampment) a **Reed Gecko** pet | After 5 days |

**Shifting paths:** a state with `"shiftingPaths": [min, max]` adds min to max Explores to every travel distance from a place in the zone. The amount differs for each route and each game day, and paths that are always open aren't affected.

## The Greenwood's states and events
| State | How it starts | How it ends | Feel |
|---|---|---|---|
| 🌳 **The Quiet Wood** (default) | — | — | As before |
| 🪓 **The Clear-Cut** | **Felling** (Greenwood Logging Co. stat: +1 per timber load, +4 per old-growth load, +3 per shift helping a Company crew in the forest, −1 a (real) day) reaches 100: the Greenwood Logging Company buys the forest | **Roots and Saplings** (Foreman Ashgrove): shut the Guild's **logging office** at the camp, then replant with 3 Living Wood. Then **Regrowing** for 3 game days, back to the Quiet Wood | No herbs, Mushroom Ring or forest spirits; displaced wolves, angry treants, a logging road. Prices ×0.95 |
| 🌹 **The Briar Court** | **Enchantment** (a hidden `the_briar_court` stat: +8 per Mushroom Ring offering, +20 per loss to the Briar Queen, −2 a game day) reaches 100 | **Cold Iron** (Father Komen): bind the Ring with warded **Cold-Iron Nails** (Mara sells them in this state), or win the Queen's **riddle-game** | **Shifting paths (+0–3)**; the Briar Queen any night; glamoured chests, fae bargains, a changeling, pixie thieves. Prices ×1.15 |
| 🗡️ **Thornfang Rule** | **Dominion** (Thornfang stat: +2 a game day once the party has crossed them; Bounties −30, the cave captain −40, patrols −3 to −5) reaches 100, or Vane's **Gilded Throne** in Isaborne | **The Long Knives** (the guild captain): rescue kidnapped villagers, burn 2 tribute wagons, kill the Thornfang captain. Fezzin (if beaten before) turns up to help. Isaborne's Restoration also ends it | Checkpoints, daily tribute wagons, kidnappings; Marta's cottage shuttered, no village feast. Prices ×1.3 |
| 🌫️ **The Grey Blight** | The Necromancer's Dread reaches 40 (with the cemetery found), or the Siege of Isaborne | **The Grey Blight** (Father Komen): cleanse 3 blighted groves (Blessed Water, which Komen sells in this state, or a prayer), then lay the Bone Shepherd to rest at **the Blight's Heart** in the cemetery, any night. Morcant's defeat or a Restoration also ends it | Corpse wolves and bone owls, the Body Road, barred doors; no herbs, Ring or spirits. Prices ×1.15 |

**The Greenwood Logging Company (GLC)** is Jacari's company, the faction behind the Clear-Cut and the main power in the Elderwild. In the Greenwood a Company crew (`forest_glc_crew`) pays for a shift hauling logs (1 TU: Felling +3, a few coins, a little GLC standing; the village doesn't mind) or can be talked away from the old trees (a challenge: Felling −2). Its reputation has **home zones**: `"homeZones": ["elderwild"], "awayCap": 999` on the faction lets gains outside the Elderwild take the party only to the top of Neutral (losses always count).

| Event | When | What happens |
|---|---|---|
| 🎪 **The Harvest Faire** (world event) | Goldharvest, while the party is Friendly with Greenwood Village. Any upheaval cancels it | Archery, wrestling, log-rolling, pie-judging, a travelling merchant (Everbloom Seeds, mystery eggs), and harvest garlands (**Harvest Blessing**: +6 Max HP, +2 CON, +5% luck for 4 hours, once a day). Prices ×0.85 |
| 🐺 **The Wolf Winter** | Mistwane and Frostfall, after a wet stretch (2 game days of rain and storms scoring 20+: rain 1, storm 3). About half of autumns | Hungry packs in the forest, sheepfold raids, a **wolf bounty** (3 pelts for 36 gold, at Marta's cottage). Killing **the Hungry Alpha** ends it early; otherwise it ends at Hearthmoon |

## The Boar's Teeth (`content/*/boars_teeth.json`)

The mountains north of the Kedric Valley (levels ~10–17), reached by a goat-track behind Lookout Rock once Sergeant Aldric
gives **Into the Teeth** (after The Defence of Derrick's Mill).

- **The Tithe procession** (`pk_road_tithe_procession`) meets the party on the Warring Ridges, where the Lantern Steps
  begin: following it opens the stair (and `pk_tithe_seen`, which starts The Tithe and the Tithe convoys).
- **Places:** the Tusk Road (and the Cairn Hut), the Warring Ridges (the Tusk Bastion, the Hush Pines, Gnawbone Scree, the
  Lantern Steps), Shieldgate Canyon and **Greyhelm Hold** (Hearth Hall, Deep Forge, Ancestor Shrine, the Deepgate), the High
  Snows (Huntmaster's Lodge, Snow-Wolf Den), the Rimeholl (Whitemane's Throne), the Shattered Glacier, the **Undercroft**
  (the Barrow of the First King), and the **Hollowcrown Citadel**: the Hollowcrown Road, the Greyhelm Wayshrine, and six
  floors climbed in order (Gatehouse, Ossuary Barracks, Hall of Tithes, Ancestor Galleries, Bell Aerie, the Crown).
- **Factions:** the Iron Tusk Legion (stat: Dominion of the Peaks), the Hollow Eye, the Gnawbone, the Pale Lanterns, the
  Greyhelm, and the Hollow Crown (hidden; stat: Hunger).
- **Storylines:** Into the Teeth; Greyhelm's Oath (Shelter, the Deep Forge, the Sealed Deepgate); Pushed Out / The Gnawbone
  Come Home (or the Legion's rival: Orders from the Bastion); The Tithe and The Ledger; The White Hunt (five parts, ending
  with the Glacier Drake); The Hollowcrown Expedition (four parts, with Antiquarian Ottoline and Pell Varrow); The Climb (six
  parts, ending with the Hollow King); The Bound Ancestors (two parts); The Moot of the Peaks. Repeatables: Break the
  Tithe, Wardens' Contract, Den Cull (daily); Break the Legion, The Drake Hunt, The Hollow Heart Grows Back, The King
  Returns (weekly).
- **Recruits** (level-0 strangers, once each): a Greyhelm forge apprentice (a dwarf, in Greyhelm Hold, after Shelter and
  Friendly with the Greyhelm), a Hollow Eye youngster (human or orc, on the Warring Ridges, Hollow Eye 500+) and a freed
  tithe captive (any race, on the Hollowcrown Road, after The Ledger).
- **Classes:** Hunter (Huntmaster Sigrun, after Tracks in the Snow), Rimewarden (Warden Kira, after the Sealed Deepgate),
  Spiritbinder (Ancestor-Speaker Orla, after Voices from the North).
- **The Hollow King:** three phases (at 75%, 50% and 25% HP). Burning **Phylactery Shards** (found in the Undercroft's
  ossuaries) in the Ancestor Shrine counts toward this game week: with none burned he reforms after the fight (no victory);
  with 1–2 he can be beaten; with 3 he's weakened. If the Weeping Choir has been freed, two Greyhelm wardens fight beside
  the party, singing the old war-song (the Greyhelm Host buff).
- **Zone states:** The Tithe Peace (default); The Iron Tusk Ascendant (Dominion 100; ends when the Legate is beaten); The
  Dead March (Hunger 100; also wakes the Kedric Valley's barrows; ends when the Hollow King is beaten); The Whiteout
  (seasonal, deep winter: the open passes close and only the Undercroft's tunnels connect the high places); The Moot of
  the Peaks (after the Moot is held).
- **Weather:** an alpine climate (squalls, Frostbitten, Seek shelter; warm gear protects). Shelters: the Cairn Hut, the
  Huntmaster's Lodge, Greyhelm Hold, the Rimeholl, the Wayshrine and the citadel's floors.

**Events** (`content/events/boars_teeth.json`):

| Event | How it starts | What happens | How it ends |
|---|---|---|---|
| 🏔️ **The Thunder of the Peaks** | Thawmonth–Seedtide, after a snowy stretch (snowing 1, squall 2, blizzard 3; 30 in a 3-day window). About two springs in three | A buried Legion sledge-train on the Tusk Road (dig out the drivers for the Legion, or loot it for the Hollow Eye); Greyhelm miners trapped in an adit on the ridges; starving yeti; more avalanches. **The Avalanche Scar** opens off the High Snows: Old Kingdom terraces (archaeology), fresh ore (starsteel), snow lotus, a frozen Old Kingdom warden, sliding snow | 6 game days |
| 🔨 **The Kindling of the Deep Forge** | Every Highsun, while the party is Friendly with the Greyhelm. Not during the Dead March or the Iron Tusk Ascendant | The Kindling Games in the Hearth Hall (anvil STR, stone-throw DEX, riddles INT, a cook-off: once a day each; a win gives the **Kindling Champion** buff); tribal traders under the forge-truce (Silent Nesh, Old Gristle, Wick) with wares sold nowhere else; the Kindled Forge (**Forge-Kindled**: +10% success, +1% masterwork at blacksmithing, leatherworking and jewelcrafting); Durgan's **Masterwork Commission** (once a Kindling: 3 Frostsilver Bars, 1 Starsteel Ore, 100 gold → a masterwork frostsilver piece). Prices ×0.9 | The end of Highsun |
| 🔔 **The Culling Bell** | 6% a game day while the Hollow King's Hunger is 50+ (×2 at 75+). Not during the Dead March. 15-day cooldown | Culling raids on the Hush Pines, Gnawbone Scree and Lantern Steps (defend each once a day with the tribe's fighters: rep, Hunger −3); Bone Columns on the roads (free captives: rep with every tribe; Snikk asks to be escorted home, **Snikk's Way Home**, daily); culling marks in the Undercroft leading to a phylactery shard. Hunger +2 a day | Beat Bonewing at the Bell Aerie (rep with the tribes, Hunger −10), or after 5 game days, when the King feeds (Hunger +10) |

### Engine features added for it
- **Crafting buffs:** a buff with `"craft": { "<skill>": { "success": 0.1, "masterwork": 0.01 } }` adds to the crafting odds
  (on top of class perks).
- **`giveMasterwork` effect** (`{ "item" }`): gives the masterwork version of an item, as if crafted (next rarity, the
  masterwork rules above).
- **Alpine climate** (`"climate": "alpine"`): weather changes every game hour; snow most of the year; sudden **squalls**.
- **Hazards:** `"wornTag": "warm"` (party members wearing gear with that tag are safe) and `"encounter": "…"` (a choice that
  comes up instead of an ordinary encounter when the hazard strikes, e.g. "Seek shelter!").
- **`seekShelter` effect:** the party goes to the nearest known place in the zone marked `"shelter": true` or `"indoors": true`.
- **Zone state `"closedRoutes"`:** `[["from", "to"], …]` routes closed both ways while the state lasts.
- **Zone state `"onEnter"`:** effects run each time the zone changes to that state (Isaborne's Fragile Peace resets the
  Necromancer storyline).
- **Mazes** (`src/engine/maze.js`): a location's `"maze": { lostChance, findChance, guides: [{ item, less }], skill, perLevel,
  lostText, stillLostText, foundText }`. While Lost, the party can't leave; each Explore may find the way again.
- **`weeklyCount`** effect and condition: a tally that starts again each game week (`{ "key", "amount" }` / `{ "key", "min", "max" }`).
- **`hpBelow` procs:** fire once per battle when HP drops to `"hp"` (a share) or less, for boss phases.

## Rare bosses (`content/monsters/rare_bosses.json`)

Twelve repeatable bosses, not tied to any story, that are hard to find. Each one opens with a story (Fight! or slip away)
then a boss battle (`first` = the boss, `table` = its scaled escort). Each one drops 2 rolls of `rare_treasures`, and has a
35% chance of its own trophy (`<id>_trophy` table). Bloodied, each one gains Storm Fury.

**Summoned:** carry the item while exploring the right place, and a summon encounter comes up (weight 25, `hasItem`). It has a "use it" choice and a "Not yet" choice.

| Boss | Lv | Where | Summon item and where it drops | Trophy |
|---|---|---|---|---|
| Grumblebark the Elder | 5 | Greenwood Forest | Heartwood Acorn: deep forest foraging, Elder Treant 4% | Grumblebark Shield |
| Bloodmane the Wolf-King | 9 | King's Road | Bloodmane's Horn: Frost Wolf / Corpse Wolf 2%, Winter Pack Alpha 25% | Bloodmane Cloak |
| The Abyssal Child | 12 | Sea Caves | Sunken Conch: sea-cave pools and deep-water fishing | Eye of the Abyss |
| The Glass Wyrm | 14 | Glass Flats, hours 11–13 only | Singing Shard: Glass Flats mining | Wyrmglass Crown |
| Gravelmaw the Stone Troll | 15 | Tusk Road | Troll's Knucklebone: Yeti 3%, War Boar 2%, Tusk Road mining | Gravelmaw's Knuckles |

**Timed:** a weight-1 row with `oncePerDay` that exists only under these conditions:

| Boss | Lv | Where | When | Trophy |
|---|---|---|---|---|
| The Pale Hart | 5 | Greenwood Forest | Faeday nights | Antler of the Pale Hart |
| The Drowned Bell-Ringer | 9 | Blackroot Mire | rainy or stormy nights | The Drowned Bell |
| The Harvest Lord | 8 | Derrick's Mill | evenings in Goldharvest and Reapmoon | Harvest Lord's Scythe |
| The Pale King of the Sewers | 11 | Sewers | Moonday, midnight to 3 | Pale King's Hide Boots |
| Captain Saltbones | 11 | Shoreline | rainy or stormy nights | Saltbones' Cutlass |
| Mother of Storms | 13 | Scorchstone Badlands | dust storms | Stormcaller's Bangle |
| Isskara the White Wyrm | 16 | Shattered Glacier | blizzards | Isskara's Fang |

Built by `rarebosses.cjs`. Tested by `/tmp/rarebosses.mjs`, which checks that each boss's conditions come true, that summons need their item and use it up, and that each fight can be won.

## Vermin, Ooze and Insect mob types

- **Vermin** is now just rats and other small rodents. They have +25% poison resistance, drop rat tails and ratskins, give rat skins when skinned and bones when butchered, and count for the "kill vermin" contracts.
- **Ooze** (slimes): +50% poison resistance and +15% bludgeoning resistance. Ooze has no drops of its own and can't be skinned or butchered. Slimes keep their own slime-remains drop and essence collecting.
- **Insect** (bees, roaches, beetles, leeches, the Brood Mother; scorpions too): +10% slashing resistance, −15% bludgeoning resistance.
  - Drops (`insect_scraps`, 50%): an **Insect Wing** or a **Chitin Shard**.
  - Butchering (`insect_parts`): shards and wings.
  - Some monsters have their own butchering table:
    - Bees: `bee_parts`, which adds honeycomb, beeswax and rarely royal jelly.
    - Sewer roaches: `roach_parts`, with a 1-in-30 chance of a Roach Carapace.
    - Scorpions (race): `scorpion_butchering`, which adds the stinger. Scorpions don't drop wings; their own `scorpion_scraps` gives a shard instead.
  - Leeches and the Moonmoth pet opt out.
- **New recipes using them:**
  - Chitin Charm (Jewelcrafting 1)
  - Wingbeat Tonic (Alchemy 2): Hasted in battle
  - Chitin Bracers (Leatherworking 2)
  - Chitin Jerkin (Leatherworking 3)

**Opting out of a mob type's drops:**
- `"typeLoot": false` on a race or monster skips the mob type's `loot` and `extraLoot`.
- A `skillLoot` entry of `false` rules that skill out.
- Lookup order is the monster, then its race, then its mob type; the first one found wins, a table or `false`.

## Isaborne district encounters (`content/encounters/isaborne_districts.json`)

Twelve encounters shared across the city's four districts:

| Encounter | Districts | What it is |
|---|---|---|
| Pistols at Dawn | Palace, Trade (mornings, peaceful court states) | Second a duel (Chamber rep), talk it down (Story Challenge), or bet 10 gold |
| The Falling Scaffold | Palace, Trade | Story Challenge: Radiant Order rep, gold, maybe a Mason's Plumb-Bob Charm; failure hurts |
| The Masquerade | Palace (evenings, peaceful court states) | Unmask a thief (street toughs fight), blackmail them, or slip in for a Masquerade Mask (once) |
| The Bakers' Price War | Trade, Slums | Back a baker (bread or cakes) or broker a truce (Guild rep + a cooking recipe) |
| The Runaway Automaton | Trade, Palace | Fight it (Constructs table, led by the Brass Mannequin) or switch it off (Conclave rep + Rune-Plate) |
| Bad Silver | Trade, Docks | Perception check; report the forger (Guard rep) or raid Nestor's mint (fight, gold) |
| The Fog Bell | Docks (rainy or stormy nights) | Story Challenge: guide a ship in (charm or spices), or fight the wreckers |
| Something in the Hold | Docks | Shore creatures fight led by a Giant Crab, for cargo |
| Arm-Wrestle the Bosun | Docks, Slums (daily) | 5 gold to try, 40 to win |
| The Plague Doctor | Slums, Docks | Two look-alike encounters: a real doctor (cures Rat Fever) and a quack (expose for Rookery rep) |
| Rooftop Chase | Slums, Trade, Docks | A pickpocket takes 10 gold; chase them across the roofs to get it back, with Rookery rep |
| The Night Burial | Slums (nights) | Help a family bury their dead, report them, or fight off the Necromancer's grave robbers |

Built by `isaborne_districts.cjs` and tested by `/tmp/districts.mjs`.

## Equipment tab and Swap screen

The character page's **Equipment** tab is one compact row per slot, so it fits a phone:
- **Each row:** the slot, the item (rarity-coloured), and Use / Swap / Unequip.
- **Item details** (description, level, stats, cards, sockets) are in the item's tooltip: hover, focus or tap.
- **Gems:** tapping or clicking a card opens the item's details window, where gems are inserted, swapped or removed. A card shows its sockets ("💎 1/2 gems"), and gear with sockets also has a **💎 Gems** button.
  This works for every party member's gear, pets included; broken pet gear also shows in the crafting Repairs list.
- **Phone layout:** an empty slot is a single line.
- **Phone sidebar:** the creatures sidebar is split into **👥 Party** and **🏠 Room** (⚔️ in battle), each folded into a
  one-line status bar with a count; tap a bar to open its cards (remembered on that device).
  - Party: whose turn it is (▶), the lowest-HP members (🩸 name %, up to two), 💀 fallen, 🏃 fled, else ❤️ all healthy
    or the party's HP %.
  - Room: in battle, the enemies left (of how many), with 👑 bosses and ⭐ elites by name; otherwise 🧑 people and
    🪧 objects here, then what's on offer: ? quest to finish, ! quest offered, 🎓 class training, 📚 skills taught,
    🛒 wares, 📜 companions for hire, ⏳ a companion waiting to rejoin, 🖐️ something to interact with.
- **Swap** (or **Equip** for an empty slot) opens the **Swap screen** for that slot:
  - It shows what's equipped now, then every piece in the pack that fits.
  - For each piece, it lists the stats that would change if it were equipped, better in green and worse in red: attributes, HP/MP, the basic attack, combat numbers, damage-type stats, deck cards and the slot's encumbrance and arcana.
  - **Dodge** is the same stat as the character sheet's Dodge bonus (the code calls it `evasion`: AGI plus "dodge" bonuses).
  - **In a battle, the character sheet shows the fight's buffs** (Braced, Bleeding…): its numbers, their breakdowns and
    the buff list match the combatant (`game.live(pc)`).
  - **Secondary stats** (Max HP, dodge, luck, crit, damage-type stats…) show only when the gear changes them directly. A piece that only raises CON shows CON, not the Max HP that follows from it. Starting AP, AP per round, weapon damage, spell power, debuff resistance and HP/MP regeneration likewise show only for gear that adds to them directly. The same goes for the shop's Compare.
  - It works these out with `previewEquip()` in `gear.js` (`game.equipPreview(item, slot)`), which applies the same checks as equipping, so a piece that can't be equipped says why.
  - Equipping a two-handed weapon says what goes back to the pack.
  - **🔁 Worn by others:** pieces that fit, worn by any other PC or pet (in the party or not; never companions' gear, which
    the player can't touch, or anyone's own bound gear), each with its wearer, the stat changes and a **Take** button
    (`game.wornElsewhere(slot)`, `game.equipFrom(item, slot, pc, fromKey)`). It moves the piece straight across. What
    this character wore there goes to the giver if it fits the slot it came from (the button says **Swap**), else to
    the pack. Not during a battle.
- **Compare in shops:** every piece of gear a shop sells (special offers too) has a **Compare** button. It opens the
  same comparison inside the shop for everyone in the party who can wear it, characters and pets alike, one after another:
  for each of their slots the piece fits, what's equipped there now and the stats that would change, with Buy at the
  top. Members it fits but who can't wear it now (too heavy, a two-hander's off hand…) are listed at the end with the
  reason. Companions who manage their own gear are left out. A special
  offer is compared with its modifiers: `game.equipPreview(item, slot, pc, def)` takes a piece that isn't in the item
  list yet (`shopCompare` in render.js).
- **Using an item** (from the inventory, or an equipped item's Use), crafting, enchanting, repairing and learning a recipe
  keep the screen open; what happened shows in popups at the top (below). Only an action that moves the game on (a
  battle starts, the party goes somewhere, an encounter begins) goes back to the story (`stayOrStory` in render.js).
- **Action popups** (`src/ui/toasts.js`): when the log isn't on screen (a shop, the inventory, the character sheet, the
  item popup…), each line an action adds to the log also shows in a non-modal popup at the top of the screen. The lines
  still go to the log. Repeats combine into one popup with a count ("×3"), matching lines that differ only in their
  numbers too. A popup stays 4.5 seconds after its last update (longer while hovered) and has ✕ to dismiss; at most 5
  show at once. Errors (a refused buy, an item that can't be used) show the same way.
  A quest's offer and completion speeches (`offerText`, `completeText`) go to the log only, tagged `flavor`; the popups
  show what accepting or turning in did ("New quest: …", "Quest complete: …", the rewards).
  XP shared by the party shows as one popup with the total, "+12 XP (split by party)", instead of one per member;
  the log keeps each member's share.
  Reputation and faction-value changes (Suspicion, Exposure, Dread…) from one action show as one popup, totalled per
  faction: "Reputation: +260 City Guard, +5 Greenwood Village · Suspicion +20 (Nestor's Bandits, 20/100)". A single
  change keeps its own line; rank changes and hostility warnings still get their own popups.
- **Tooltips on touch screens:** tapping a name, link or card opens its tooltip; tapping the same one again closes it
  (Reputation, Inventory, the log, character sheets…), and a third tap opens it again (`tipPlacement.js`, `.tip-closed`).
- **No jumping:** redrawing the same screen keeps its scroll positions, and the popups sit outside the page layout, so
  a button can be clicked again and again in the same place.

## Path discoveries skip ways already known

A path (discovery) encounter only comes up while the way from here to its destination isn't open yet. It gets the
implicit condition `{ "type": "wayUnknown", "to": … }` alongside "not seen yet". So entering the Palace District
through the West Gate (whose road back is always open) means its West Gate discovery no longer turns up. The way is
already on the travel list.

## More Palace District encounters

- **The Royal Physic Garden**: herbalism (chamomile, marigold, kingsbloom, rarely moonpetal).
- **The Old Palace Foundations**: archaeology in a drain trench (coins, beads, signets, rarely a crown fragment).
- **Magister Elowen Hart** (Azure Conclave) teaches the new **Wizard** class to friends of the Conclave (`trainsConditions` Friendly):
  - 10 levels, the Magisterium's school: force, lightning, wards and time. The Mage, Ezroth's class, stays fire and frost.
  - Abilities: Kinetic Blast, +INT, Arcane Shield, Arcane Mastery, Arcing Zap, max MP, Slow, +8% force and shock damage, Blink, Chain Lightning, Haste.
- **Brother-Captain Aldous Varne** (Radiant Order) teaches the new **Paladin** class (10 levels, Friendly with the Order):
  - Abilities: Smite, Holy Vigour/Steadfast Faith (STR/WIS), Lay on Hands (Radiant Mend), Aura of Faith (light damage, dark resistance), Blessed Arms, Divine Favour (battles start Blessed), a second Smite, Sunburst.
- **Asking either one about training** gives an answer that depends on reputation: Friendly, they teach; Neutral, "earn our trust first"; Disliked or worse, an angry refusal; Hated, the NPC attacks.
  - Watching the lecture or the drill is a daily ×0.5 XP.
- **Odile Vantreux**, jeweler to the Gilded Chamber: a rotating stock of six rings, necklaces, trinkets and cut gems a day (`jeweler_wares`), priced by Chamber reputation. Closed during Anarchy and the Necromancer's rule.

- **The Poisoned Cup** (afternoons and evenings, court at peace): a Perception check spots a servant poisoning an old earl's wine. Knock the cup away (+100 Chamber, a purse; the poisoner was paid by the Conclave, the Order or a rival house) or take his bribe and look away.
- **The Royal Menagerie Escape** (court at peace): the royal beasts are loose. Herd them back (Story Challenge: Chamber rep, gold, and a 1-in-5 chance of the **Lion Cub** pet, once) or fight them (wild beasts, led by a Menagerie Lion; the keeper is not pleased).
- **The Portrait Gallery Heist** (nights): stop the gallery thieves (street toughs; +80 Chamber), take a cut, or slip in for a **Stolen Miniature** (a sell-only valuable). Getting caught costs City Guard and Chamber reputation.

Built by `palace_more.cjs` and `palace_three.cjs` and tested by `/tmp/palace_more.mjs` and `/tmp/palace_three.mjs`.

## Deck tab

The character page's **Deck** tab draws each card the way the combat hand does: cost, MP, art, name and type, with
−/+ and "in deck / available" under it. Cards left out of the deck are dimmed. Hovering or tapping a card shows the whole card
and **where it comes from**: class abilities ("Mage · Spellcraft"), gear, spells learned from scrolls, race, or a pet's
nature. This comes from `actionSources()` in `deck.js`, which `game.deckInfo().sources` returns. On a phone, the tooltip
sits along the bottom of the screen.

## The Elderwild (`content/*/elderwild.json`)

The old-growth forest beyond the Greenwood (levels ~8–14, a step above the Kedric Valley), hidden for centuries by fae and
druid confusion magic. The design (factions, states, storylines, the Sleeper Under the Roots) is in the Elderwild zone
proposal doc; it was built in five phases.

**The way in (phase 1).** At **Friendly with the Merchants' Guild**,
Jacari of the Greenwood Logging Company stops the party in the Trade District (`trade_meet_jacari`) and opens his office
(the GLC Office). His chain:
1. **Rumours of Heartwood:** three Heartwood Splinters from rare Greenwood encounters (a lightning-split oak, Old Hob the
   woodcutter, a clearing that goes round).
2. **The Disaffected Druid:** follow the splinters to **Espin's Camp** at the forest's west edge. Espin explains the
   fae–druid confusion magic. Swearing to keep her secret sets `espin_trusted`; selling her out sets `espin_betrayed`
   (+50 gold). Later storylines use both.
3. **The Missing Edge:** Espin shows the **Mushroom Circle** (the spell's anchor); study it.
4. **The Archmage's Escort:** Archmage Velloran Quist joins; hold the circle while she casts (a story challenge, then
   the circle's fae and treant defenders), which opens the path from the Mushroom Circle to **the Verge** and sends
   Jacari away. A GLC crew arrives and takes her back to Isaborne (she leaves the party, so nothing can fail the quest
   after that); Clerk Pemberton at the GLC Office pays and starts Frontier Camp. If the
   Greenwood is in the Briar Court state, the Court ambushes the escort harder and costs 1500 reputation.

**Places:** the Verge (entry), the **GLC Frontier Camp**: a stockade yard (the Heartwood broker, in some Elderwild
states) with four places off it: **Jacari's Tent** (Jacari, his tent), **the Foreman's Tent** (Bram Hollis, the Company
Books), **the Company Store** (Quartermaster Dabney) and **the Visitors' Camp** (Sanctuary: the cookfire, and Home on the
Bunkhouse Roll once Frontier Camp is done; a Home at the old camp moves here), the Elder Groves, the Sawpit Clearing
(work a shift: 1 TU) and the First Heartwood.

**The GLC:** the Greenwood Logging Co. faction has **home zones** (its standing rises past Neutral only in the
Elderwild) and two stats: Felling (the Greenwood) and **Claim** (how much of the Elderwild it holds: Elderwild timber,
Sawpit shifts and Company jobs raise it).

**Threat tables:** Elder beasts, Treant wardens and GLC crews (killing Company people costs GLC standing).
**Recruits** (all level-0 strangers with random names): a Company greenhorn on the Verge (after Frontier Camp), a druid
initiate on the Highland Tors (Enclave 500+), and a wood elf in Alithar (Friendly with Alithar).

**Phase 2: the three native realms.**
- **The Highlands** (from the Verge): the Highland Tors and Windscour Ridge. Venues: **Stonecircle** (Archdruid Oruwen,
  Elder Maudrel, Warden Thessaly's store, the Speaking Stone, the Sapling Nursery), **Espin's Hermitage** (only if
  `espin_trusted`), the **Ward-Stones** and the **Storm-Elk Eyrie**. Faction **The Druidic Enclave** (stat **Ward**,
  0–100, starts 70).
  Quests: *Prove Yourself at the Tors* (3 Storm-Thistle + the Speaking Stone's challenge), then *The Ward-Stones* (wake 3
  dark stones with Ward-Moss).
- **The Briar Realm:** the **Fairy Ring** on the Verge opens at evening and night, or any time at Friendly with the Briar
  Court (the `travel` effect). The Twilight Glades and Moonfern Hollows (time slips cost TU). Venues: the **Thorn Palace**
  (**Vesperine, the Dusk Regent**, the Briar Queen's elder sister; Sir Vesk), the **Goblin Market** (Snickwit), the
  **Mirror Pool** and the **Court of Thorns** (a daily duel).
  Quests: *A Toll in Hours* (3 TU at the Regent's hourglass for a fae gift), then *Thorns at Court* (win a duel; Briar
  Fox).
- **The Deep Elderwild** (from the Elder Groves): the Deepwood (with Old Tusker's tracks and a green shadow overhead) and
  the Canopy Road. Venues: the **Hollow Oak** (a waystation), **Verdigrax's Old Hunting Lodge** and **Alithar's
  Watchposts** (Sentinel Aerith, the Owl-Roost).
- **Alithar** (opened by *Passage at the Watchposts*: 5 beasts, then report to Aerith): the Hall of Speakers (Speaker
  Ilvaran), the Canopy Market (Lithiel's shop at Friendly), the Loremaster's Library and the **Guest-Bower** (Sanctuary;
  Home in its guest-book at Friendly). Faction **Alithar** (starts at −500; stat **Vigil**).
  *The Canopy's Trust*: 4 Moonfern and the Speaker's letter carried to Oruwen.

**Daily work** (a giver's dailies open after their first quest): Bram Hollis (timber, beasts, driving off druids: all
raise Claim), Oruwen (planting saplings, driving back crews: these lower Claim), Vesperine (the riddle, moonfern) and
Aerith (watch duty, turning back crews). Siding with the Company costs standing with the natives, and the reverse.

**Pets:** Briar Fox (*Thorns at Court*), Moss Twiglet (the 10th sapling planted, record `ew_saplings_planted`), Canopy
Owlet (the Owl-Roost at Friendly with Alithar) and Glowcap Moth (a rare night encounter in Moonfern Hollows). The
Storm-Elk Calf is defined; its event comes in phase 3.

**More threat tables:** Briar fae, Enclave druids and Alithar wardens (7 each, 1 elite, 3 unique drops; kills cost the
faction's standing). Druid wardens attack Company friends on the Tors, and sentinels attack them on the Canopy Road.

**Phase 3: the conflict.**
- **Storylines** (each faction's last quest, the traitor reveal, comes with the Sleeper in phase 4):
  - *The Heartwood Rush* (Jacari, at the camp): Survey the Heartwood, Grease the Wheels (pay Pell's debt or blackmail
    him), Accidents Happen (topple a ward-stone: Ward −15), Divide and Conquer (plant the Court's "thorns": War of the
    Wood, the Truce Broken failed, the Court's storyline closed for good) and The Great Felling (cut the First Heartwood:
    8 Heartwood, Claim +25, the Enclave at −3000 and its storyline closed).
  - The Enclave: *Espin's Return* (if `espin_trusted`): argue her case before the circle; **Espin joins as a companion**.
  - The Court: *A Star from the Mirror Pool*; the fairy ring then opens by day too (`ew_court_day_pass`).
  - Alithar: *The Loremaster's Library*: three Mantle Scroll-Cases for Caelith (the Hollow Oak, the Old Hunting Lodge,
    a Deepwood ruin). He is very interested in the binding.
- **The Truce Broken:** once the party has done 3 storyline quests (record `ew_story_steps`), Elder Corwen is found dead at
  the Fairy Ring with fae thorns in the wound. Three clues (the parley ground, Company hobnails on the tors, a payment to
  "M." in the Company books), then tell the circle: the frame-up is exposed. Taking Jacari's money to spread the story,
  planting his evidence, or running out of time (120 explores) starts the **War of the Wood**.
- **The Verdant Pact** (Oruwen, after the mystery or once the war began): the Regent's oath, the Speaker's oath, then swear
  at the Speaking Stone. The Pact takes hold once Claim is below 20.
- **Zone states** (moved by trigger encounters across the zone, weight 40):
  - **Company Country** (Claim 60+; ends below 40, back to the War if it was never ended): stumps and logging roads,
    prices −10%, a Heartwood broker at the camp, displaced beasts, angry treants, druid ambushes for Company friends.
  - **War of the Wood:** druid–fae skirmishes (pick a side or detour), war-bands, a Company profiteer, prices +15%,
    and Alithar's border shut (friends of Alithar are flown over from the Watchposts' Owl-Roost).
  - **The Verdant Pact** (sworn, and Claim below 20; ends at Claim 40): joint patrols, the Company camp besieged, Ward
    +20, Lithiel's shop open to any non-hostile visitor.
- **Suspicion** (every side, `doubleDeal` effect): a job for one side while the party is Liked (500+) by a rival raises
  that rival's Suspicion by 5, then 10, 20, 40… (records `doubleDeal:<faction>`); it fades 2 a real day. Company jobs
  worry the natives; native jobs worry the Company, and in the War of the Wood the other natives too (2, 4, 8…). At 50
  the faction's storyline quests are locked until the party answers it (the Speaking Stone, the Regent's Toll, the
  Speaker's Circle, the Company Books): cut ties with the rivals (their reputation drops to Neutral) or pass a hard trial
  (2 TU).
- **Claim** now drifts back 1 a real day.
- **Events:**
  - The Heartwood Bloom (Seedtide, 5 days: Heartwood Blossoms).
  - The Moot of Leaves (Blossomrun, 3 days, only in the Truce or the Pact: speak for one faction, or for unity).
  - The Wild Hunt (Leaffall, random, 3 days: ride with it for a briar fox or shelter its quarry).
  - The Storm-Elk Run (Thawmonth, 4 days: hunt, or guard the herd for the Storm-Elk Calf).
  - The Timber Rush (random, ×3 with Claim 50+, 6 days: Claim +2 a day; ends early if the wagons burn).
  - Fire in the Canopy (sunny Emberfield days with Claim 40+, 4 days: three bucket lines put it out, or Alithar's
    Vigil rises).
- **Heartwood crafting:** cut Elderwild Heartwood with Lumberjacking 5 in the Groves and the Deepwood (2 TU, Claim +2,
  Enclave −25). Six Carpentry 5 patterns: an epic longbow, staff, shield, legguards and sabatons (the Company
  quartermaster and Snickwit sell them), and the legendary Pauldrons of the Heartwood Crown (with Heartwood Blossoms).

New effects: `failQuest` (`{ "type": "failQuest", "quest", "reason"? }`) and `doubleDeal`
(`{ "type": "doubleDeal", "rivals": [{ "faction", "base" }], "minRep": 500, "stat": "suspicion" }`).

**Phase 4: the Sleeper.**
- **Stirring** (the hidden faction **The Rootbound**, `content/monsters/elderwild_sleeper.json`): 0–100. It rises 2 a real
  day once the Elderwild is open. A secret event, `ew_sleeper_clock`, nudges it each game day: +1 a third of the time in
  Company Country and again while Ward is 30 or less, −1 a third of the time under the Verdant Pact. On starting, the
  clock catches up on a felled First Heartwood (+25) and a toppled ward-stone (+5).
  - Raised by: cutting Heartwood (+1), taking blossoms (+1), toppling a ward-stone (+5), the Great Felling (+25).
  - Lowered by: reporting omens (−4), cleansing rot (−3), restoring ward-stones (−3), the Pact's oath (−5), and
    unmasking traitors (−10 each).
- **Act 1, Whispers (5+):** five one-off omens (a shared dream, rot in a hand's shape, deer walking circles, warm
  Heartwood, roots on the bridges). Report each Sleeper's Omen at the Speaking Stone, the Regent's Toll or the
  Speaker's Circle; all five reported gives a bonus.
- **Act 2, the Rot (25+):** rot sites (cleanse for 1 TU, burn, or take a Rot Sample), Rootbound cells and rot-touched
  beasts. The first cleansing starts **The Grey Rot** (3 cleansings and 6 Rootbound, then tell any leader, Bram
  included), which sets `ew_cult_known`.
- **Act 3, the Unmasking:** the traitors act openly at 50+ (a poisoned stone, a sabotaged parley, the stolen seal-texts).
  Each faction's finale opens once the cult is known (or at 50+):
  - *The Grey Elder* (Oruwen): search Maudrel's hut, then confront her at the Ward-Stones (boss **Maudrel the Grey**,
    Ward +15). It opens after Espin's Return, or after the Ward-Stones if Espin was never trusted.
  - *The Grey Thorn* (Vesperine): watch Sir Vesk duel, then accuse him in her hall (boss **Sir Vesk, the Grey Thorn**).
  - *What Caelith Was Hiding* (Ilvaran): the locked shelf (`ew_heartwood_truth`: Heartwood is the Sleeper's flesh),
    then the Old Hunting Lodge (boss **Caelith the Unbound**). Gives **the Seal-Texts** (quest item, kept for phase 5).
- **Espin the Rootbound:** if Espin was betrayed, she returns on the Highland Tors at 50+ as a boss.
- **Bosses (all repeatable):** the four traitors return as husks (`ew_*_husk`). Rare bosses: **the Grey Stag** (the
  Deepwood at dawn, 25+) and **Old Gnarl, the Elder Treant** (the Groves, in Company Country once the First Heartwood
  is felled).
- **Tables:** The Rootbound (root-thrall, grey husk, rot-priest, sporemind, zealot, mender; Root Hulk elite) and
  Rot-touched beasts (rot-wolf, spore-moths, grey stag, rot boar, husk-bear, rotfeather owl; Hollow Elk elite).
- **New mob type: Aberration** (race `sleeper_spawn`): poison 50% and dark 25% resistance, fire and light −25%. It drops
  Rot Samples and Sleeper's Ichor; butchering also yields Grey Heartwood.
- **Root-Sick** debuff: −2 CON and −2 WIS per stack, from rot and dreams.
- **Grey Ward Charm:** a Scribing 4 pattern (Warden Thessaly sells it).
- **Events:** **the Dreaming Sickness** (Stirring 40+, random, 5 days: sleepwalkers, the sick, visions) and **the Long
  Dusk** (Stirring 60+ or the Court hostile, 6 days: dusk everywhere and fae; a gift in the Regent's offering bowl ends
  it).
- **Classes** (max level 5, each at Friendly with its faction plus its first quest):
  - **Thornwarden** (Warden Thessaly): roots, stoneskin, regrowth, bear shape, a thorned hide.
  - **Glamourweaver** (Vesperine): glamours, feints, moon dust, vanishing.
  - **Canopy Ranger** (Sentinel Aerith): aimed shots, marks, snares, owls, killing shot.
  - **Timberjack** (Bram Hollis): felling blows, powder charges, sunder, felling strikes.

**Phase 5: the Waking Dark, and the cycle.**
- **The Waking Dark** (Stirring 75+, from any political state): grey rot and the Sleeper's spawn everywhere,
  refugees, prices +20%, and **the Root Deep** opens under the Deepwood. Its venues are the three **Root-Hearts**
  (Stone, Thorn and Canopy, boss fights) and **the Sleeper's Hollow**.
- **The Seal Re-bound** (from Oruwen, Vesperine, Ilvaran or Bram):
  1. Win at least two pledges: Friendly with the Enclave, the Court or Alithar, or the Company if Jacari is redeemed.
  2. Break the three Root-Hearts.
  3. Face **the Avatar of Ommoroth** and then **Ommoroth Unbound** (level 16, two battles). The pledged factions'
     champions fight beside the party: Chosen of Oruwen, a Briar Huntsman, a Sentinel Captain, a Company Enforcer.
  - Rewards: the legendary Seal of the Mantle, and +1000 with each faction that pledged.
- **Battle allies can have conditions** (`"allies": [{ "id", "count"?, "conditions"? }]`).
- **Jacari** (*The Sleeper's Hold*, from Bram in the Waking Dark or Rootfall): freeing him needs the Seal-Texts,
  Espin home in the Enclave (`ew_espin_reinstated`) and Claim below 50, then an extremely difficult challenge. If he
  can't be reached, or the party fails, or Rootfall comes first, he becomes **the Hollow Foreman**, a repeatable boss.
- **Rootfall** (Stirring 100 in the Waking Dark): the Avatar roams every area as a world boss; beating it drops
  Stirring to 50 and returns the zone to the Waking Dark. Alithar is besieged, the Company store and the market are
  closed, and Rootbound raid everywhere (prices +40%).
- **The Restored Seal** (Stirring set to 0) comes in three variants:
  - `restored_seal_native`: no Company pledge. The crews go home.
  - `restored_seal_shared`: a Company pledge with Claim below 40. Careful logging under druid eyes.
  - `restored_seal_company`: a Company pledge with Claim 40 or more. The Company leads, and the Heartwood broker
    returns.
  - All three have replanting, careful-logging and feast encounters, and no rot.
- **The cycle** (secret event `ew_seal_cycle`): **40 game days** (about a week) after the seal is restored, the whole
  zone starts over from the Company's arrival, so the party can play it again and back another side.
  - Back to the start: the Uneasy Truce; every storyline, daily, mystery and Sleeper quest, with their flags (found by
    scanning the Elderwild's content) and records; Claim, Ward, Vigil, Suspicion and Stirring; quest items; the opened
    ways to Alithar and the Root Deep. The traitors and Jacari return.
  - Reputations are **kept**: old friends and enemies remember.
  - Kept: the unlock chain (and Espin trusted or betrayed), Frontier Camp, pets, recruits, companions, gear, classes and
    boss tallies. Record `elderwild_cycles` counts the cycles.
  - The Sleeper's clock restarts.
- **Turning Espin's fate** (once per cycle, only after the first reset): if she was trusted, Jacari's *The Price of a
  Secret* sells her hidden ways (`espin_betrayed`; she leaves the party if she was a companion, via the new
  `loseCompanion` effect). If she was betrayed, Espin's own *A Second Chance* at her Greenwood camp (3 Moonfern) wins her
  trust back (`espin_trusted`). Flag `ew_espin_flipped` resets with the cycle.
- **The Greenwood's tables** (wolves, fey, plants, forest beasts, the Thornfang, the restless dead) already run to levels
  12–17, so returning parties still meet a challenge there.

## The Guild Hall's job board waits for Basic Training

The **Job Postings Board** (the Guild Hall's daily errands) only appears once **Basic Training** is done (the room
object's `conditions`). Guild Captain Garrett won't send anyone out on guild business before then.

## XP within the level

A character's `xp` counts within their current level. Going up to level *n* costs `xpForLevel(n)` = 10 × n(n+1)/2
(10, 30, 60, 100…). At each level-up that amount is spent and any extra carries into the next level, so right after
reaching level 1 the bar reads 0 / 30. New games are marked `xpWithinLevel`. `repairState` converts older saves, whose
XP was a running total, once for every PC, companion and pet.

## Hidden toolbar buttons

The 🏆 **Achievements** button appears once the party has earned its first achievement, and the ✨ **Talents** button
once it has unlocked its first talent (`PANELS` in `render.js`). Until then a new player isn't shown empty or locked
screens.

## Gear loadouts and saved decks

`src/engine/loadouts.js`. **Gear loadouts** (a character's Equipment tab): save what they wear under a name, and put the
whole set back on later with **Equip**. Each piece comes from the pack, or off another PC or pet wearing it (not a
companion's own bound gear). Pieces that are gone (sold, salvaged) or won't fit are listed; slots the loadout left empty
are left alone. Each slot on the Equipment tab has an **Include slot in loadout** box (all ticked at first; they switch
to match the loadout chosen in the list). Saving or **💾 Re-save** (the gear worn now, into the chosen loadout) leaves
unticked slots out (`keep` on the loadout), and putting the loadout on leaves those slots as they are. A ticked slot
that's empty when saved is saved **empty** (null): putting the loadout on takes off whatever is in it. On the Deck tab, Re-save saves the deck as it is now. The feature unlocks for the party (`state.unlocks.gearLoadouts`) the first time a PC has something in
15 of their 21 slots (`GEAR_LOADOUT_SLOTS`; an off hand held by a two-handed weapon counts). A gear tooltip lists the
loadouts the piece is in, and whose ("🎒 In loadouts: Tank (Ash), Gathering (Bo)"). A tutorial tip points at each bar
the first time it's on screen. **Saved decks** (the Deck tab): save a deck under a name and
**Load** it again; cards the character no longer has come in at fewer copies, and a deck below the minimum is refused.
Unlocks (`state.unlocks.deckLoadouts`) the first time a PC has 10 or more cards. Up to 8 of each per character (saving
under a taken name replaces it); stored as `pc.gearLoadouts` and `pc.deckLoadouts`. NPC companions and pets don't get them.

## Tutorial tips

A new character gets short tips that dim the screen around the part they explain (`src/ui/tutorial.js`):
- **The main screen** (the log, the location bar, 💬 Talk ("Start here": Guild Captain Garrett's first quest), getting
  around (Explore is free; Travel; Rest), the character and TU, the Menu), the first time the party is out of a battle
  and not in a conversation.
- **Battle** (whose turn and AP, the combatants, basic actions, cards, Auto-battle), at the party's first turn in a fight.
- **Story challenges** (steps, successes and setbacks; the attribute and the odds), the first time one is on screen.
- **A level point** (how to train a class, pointing at the main character), once the main character has a level point
  and no class yet.
- **The character sheet's tabs** (Summary, Equipment, Skills, Feats, Behaviors, Deck), the first time a sheet is opened.
- **Each new screen** in the toolbar or the Menu (Inventory, Quests, Reputation, Party…), when it first becomes available.

Tip texts must match the game: Explore costs no TU (TU pay for resting, gathering, crafting, skill training and
choices that show a cost). "⚖️ Threat …" lines (how a fight was sized) show only in admin mode.

Each tip shows once per character; what's been seen is saved with the character (`state.tutorial`). **Skip all tips**
turns them off. The Menu has **💡 Show tips (from the start)** / **🔕 Turn off tips**. Characters made before tips existed
start with them off. Tip texts are in `TIP_GROUPS` and `PANEL_TIPS` in `tutorial.js`.
