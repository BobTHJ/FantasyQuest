# Icon style guide

Every icon in FantasyQuest 2026 is a hand-written SVG in `public/images/<kind>/<id>.svg`, linked from its
content entry with `"image": "images/<kind>/<id>.svg"`. The game shows icons at **50×50 px** inside a
colored frame (see `src/ui/icons.js`), so everything here is about reading clearly at that size.

Reference icons (match these): `public/images/monsters/wolf.svg`, `npcs/old_man.svg`,
`items/rusty_sword.svg`, `locations/village.svg`, `buffs/poisoned.svg`.

## The look
- **Painted-flat with shading:** solid shapes shaded with 2–5 linear/radial gradients, a light source at
  the upper left, a soft highlight shape (white, opacity .12–.2) on the lit side and a dark overlay (black,
  opacity .2–.3) on the shadow side.
- **A little texture:** a few thin strokes (1–1.5 px, opacity .5–.8) for fur, wood grain, roof tiles, cloth
  folds, rust spots. Texture supports the silhouette and never clutters it.
- **One clear subject**, centered, filling about 70–85% of the square. Its silhouette must be recognizable as
  a flat shape at 50 px. A soft ground shadow (black ellipse, opacity .3) under things that stand.
- **Background:** the full 100×100 square, never transparent. Characters, creatures, objects and effects
  sit on a dark radial gradient (`cx=.5 cy=.38 r=.8`, three stops, light center to near-black edge) tinted
  to the frame color below. Locations, zones and events are small scenes with a sky gradient instead.
- **No text, letters or numbers**, no logos, no real-world symbols or brands, and nothing resembling a
  copyrighted character or game's art.
- Faces get simple eyes with a 1-px catch-light; humanoids are drawn from the chest up.
- **Portraits** (`content/portraits`) are the player characters' own pictures: one person of that race and gender,
  head and shoulders, facing the viewer, as the description says. Make the three of a race and gender clearly
  different people (hair, build, clothes, age), and keep each race recognizable (ears, tusks, scales, fur, eyes).

## Background tint by kind (dark center → near-black edge)
| Kind | Frame | Background stops |
|---|---|---|
| monsters | red | `#5a3030` `#2e1818` `#140a0a` |
| npcs, companions | gold | `#5c5230` `#2e2916` `#16130a` |
| items | by rarity | neutral `#454952` `#23252b` `#111215`; uncommon+ adds a soft glow behind the subject in the rarity color (`#3fbf5a`, `#3b82f6`, `#a855f7`, `#f7931e`, `#e53935`), opacity .3–.45 |
| actions (cards) | by type | attack `#5a2434`…, defense `#2a4a2c` `#152616` `#0a120b`, utility `#454952` `#23252b` `#111215` |
| buffs | by kind | buff green (as defense), neutral `#5c5230`…, debuff red (as attack) |
| portraits (player characters) | amber | `#5a4320` `#2e2210` `#160f07` |
| classes, races, talents | amber / violet | `#5a4320` `#2e2210` `#160f07` / `#4a3266` `#251933` `#120c19` |
| skills, pets | green | `#2a4a2c` `#152616` `#0a120b` |
| quests, achievements | violet | `#4a3266` `#251933` `#120c19` |
| factions, stances | blue | `#24405e` `#121f2f` `#090f17` |
| objects, encounters | brown-grey | `#4a4036` `#25201b` `#12100d` |

Elites and bosses (`rank`) look more menacing (bigger, scars, glowing eyes); the game adds the special frame.

## What to draw
Draw what the entry **is**, from its name and description; the emoji in `icon` is only a hint. Reusable
things stay generic: a card is the action (a shield slamming forward), not a particular user of it. Monster
families can share a base shape with variations (the scarred wolf is the grey wolf with scars and a torn
ear). Battle cards show the action in motion (motion lines, impact bursts, sparks), buffs and debuffs show
the effect (a glowing aura, a poison drop, a cracked shield).

## File rules
- `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`, no width/height attributes.
- Shapes, paths and gradients only: no `<image>`, `<text>`, `<script>`, `<style>`, `<foreignObject>`,
  filters or external references. Gradient ids may repeat between files (each file stands alone).
- 1–5 KB per file (6 KB at most). Round coordinates to whole numbers or one decimal.
- File name is exactly the entry id. Then run `node scripts/icons.mjs apply` to link it.

## The icon agent
A scheduled task draws the next batch nightly:
`node scripts/icons.mjs queue --random 40 --json` picks 40 entries at random from all those still without an
image. (`--next 40` lists them most-shown first instead: battle cards, starting locations, early monsters, …) `node scripts/icons.mjs stats` shows
progress. Redraw any icon by overwriting its SVG; delete the `image` field to put it back in the queue.
