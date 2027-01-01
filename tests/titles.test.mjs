// Titles (titles.js) and the expanded Trophy Wall (trophies.js): earning, wearing and showing titles; trophies dropping,
// mounting and counting; the wall's lasting rewards.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { db, ok, done, mk, at2, ROOT, ctxOf, settle } from './lib.mjs';
const T = await import(path.join(ROOT, 'src/engine/titles.js'));
const A = await import(path.join(ROOT, 'src/engine/auction.js'));
const W = await import(path.join(ROOT, 'src/engine/trophies.js'));
const { nemesisMultiplier } = await import(path.join(ROOT, 'src/engine/partySkills.js'));

// ---- Titles ----
const all = T.allTitles(db);
const texts = all.map((t) => t.title);
ok(new Set(texts).size === texts.length, `every title is different (${texts.length})`);
ok(Object.values(db.achievements).filter((a) => a.title).length === 72, '72 achievements carry a title');
ok(texts.includes('Merchant Prince') && !texts.includes("Champion of the Merchant's Guild"), "a faction's own Champion achievement gives its title instead of \"Champion of …\"");
ok(texts.includes('Champion of the Deepkin') && texts.includes('Champion of Verdigrax'), 'other factions get "Champion of …", with "the" where it belongs');
ok(JSON.parse(await readFile(path.join(ROOT, 'server/titles.json'), 'utf8')).join('|') === [...new Set(texts)].sort().join('|'), 'server/titles.json is up to date (npm run validate writes it)');
{ // Patch notes (posted in the forum's Game Updates): numbered 1, 2, 3… with a title and a body that fits a post.
  const notes = JSON.parse(await readFile(path.join(ROOT, 'server/patch_notes.json'), 'utf8'));
  ok(notes.every((r, i) => r.release === i + 1 && r.title && r.title.length <= 100 && r.body && r.body.length <= 6000
    && (!r.date || (/^\d{4}-\d{2}-\d{2}$/.test(r.date) && notes.filter((x) => x.date === r.date).length === 1))),
    `server/patch_notes.json: releases numbered in order from 1, each with a title (≤100) and a body (≤6000) (${notes.length})`); }
{ const ids = JSON.parse(await readFile(path.join(ROOT, 'server/title_ids.json'), 'utf8'));
  ok(all.every((t) => ids[t.id]?.title === t.title && (ids[t.id].achievement ?? ids[t.id].faction) === (t.achievement ?? t.faction)) && Object.keys(ids).length === all.length,
    'server/title_ids.json is up to date (the forum shows worn titles from it)'); }
{
  const g = mk();
  ok(g.titles().length === 0 && g.setTitle('ach:trophy_hunter') !== null, 'an unearned title cannot be worn');
  g.state.achievements = { trophy_hunter: { at: 1 } };
  ok(g.setTitle('ach:trophy_hunter') === null && g.titledName() === 'Ash, Trophy Hunter', 'an earned title shows after the leader\'s name: "Ash, Trophy Hunter"');
  g.setTitle(null); ok(g.titledName() === 'Ash', 'or none');
  g.state.reputation = { deepkin: 20000 }; g.withSave(() => {});
  ok(g.titles().some((t) => t.id === 'champion:deepkin'), 'reaching Champion unlocks "Champion of the Deepkin"');
  g.state.reputation.deepkin = 0; g.withSave(() => {});
  ok(g.titles().some((t) => t.id === 'champion:deepkin'), 'and it stays earned after the standing falls');
  g.setTitle('champion:deepkin');
  g.state.location = 'trade_adventurers_guild';
  const before = JSON.stringify(g.state.log ?? []).length; g.interact('guild_trophy_wall');
  ok(JSON.stringify(g.state.log).slice(before).includes('0 of 36 trophies mounted'), 'the Trophy Wall counts its trophies');
}
{ // the auction house shows titles, and the server takes only real ones
  A.setValidTitles(texts);
  const book = { listings: {}, mail: [] };
  const r = A.postListing(book, { seller: { pid: 'p1', name: 'Ash', title: 'Trophy Hunter' }, item: { id: 'gold_ring', count: 1 }, startPrice: 10 }, Date.now());
  ok(r.listing?.seller.title === 'Trophy Hunter', 'a listing carries the seller\'s title');
  const f = A.postListing(book, { seller: { pid: 'p2', name: 'Bo', title: 'Emperor of Everything' }, item: { id: 'gold_ring', count: 1 }, startPrice: 10 }, Date.now());
  ok(f.listing && f.listing.seller.title === undefined, 'a made-up title is dropped');
  const b = A.placeBid(book, r.listing.id, { pid: 'p3', name: 'Cy', title: 'Champion of the Deepkin' }, 10, 100, Date.now());
  ok(b.listing?.high.title === 'Champion of the Deepkin', 'the high bidder\'s title shows too');
  A.setValidTitles(null);
}

// ---- Trophies ----
const wall = db.objects.guild_trophy_wall;
const trophies = W.wallTrophies(wall);
ok(trophies.length === 36 && wall.trophyWall, 'the Trophy Wall takes 36 trophies');
const fresh = Object.values(db.items).filter((i) => i.type === 'trophy');
ok(fresh.length === 32, '32 new trophy items');
for (const it of fresh) {
  const drops = Object.values(db.monsters).filter((m) => (m.extraLoot ?? []).some((x) => x.table === `trophy_drop_${it.id}` && x.chance === 0.125));
  ok(drops.length >= 1, `${it.name}: a 1-in-8 drop from ${drops.map((m) => m.name).join(', ') || 'nothing'}`);
  ok(A.tradeable(db, it.id), `${it.name}: can be traded`);
  ok(db.zones[it.trophyZone], `${it.name}: fills ${it.trophyZone}'s hook`);
}
{
  const g = at2('trade_adventurers_guild');
  g.state.achievements = { trophy_hunter: { at: 1 } }; g.setTitle('ach:trophy_hunter');
  const rep0 = g.state.reputation?.adventurers_guild ?? 0; const gold0 = g.state.inventory.gold ?? 0;
  g.state.inventory.isskara_skull = 1; g.interact('guild_trophy_wall');
  const k = g.state.scene.choices.findIndex((c) => /Isskara/.test(c.label)); g.choose(k);
  ok(g.state.flags.trophy_isskara_skull && !g.state.inventory.isskara_skull, 'mounting takes the trophy and sets its flag');
  ok((g.state.reputation.adventurers_guild - rep0) >= 400 && (g.state.inventory.gold - gold0) === 250, "a Boar's Teeth trophy pays +400 Guild reputation and 250 gold");
  ok(g.state.trophyPlates.isskara_skull.name === 'Ash, Trophy Hunter', 'the brass plate names the leader with the title worn');
  g.state.scene = null; g.interact('guild_trophy_wall');
  ok(!g.state.scene?.choices?.some((c) => /Isskara/.test(c.label)), 'each trophy is mounted once');
  for (const t of trophies.slice(0, 10)) g.state.flags[`trophy_${t}`] = true; g.withSave(() => {});
  ok(g.state.achievements.trophy_10 && g.state.talents?.unlocked?.big_game_hunters, '10 trophies: Big-Game Hunter, and the Big-Game Hunters talent');
  ok(W.trophyWallText(db, g.state, wall).includes('Empty hooks, labelled:'), 'the wall names the zones of its empty hooks');
  for (const t of trophies) g.state.flags[`trophy_${t}`] = true; g.withSave(() => {});
  ok(g.state.achievements.trophy_all && JSON.stringify(g.state).includes('guildmasters_medal'), 'a full wall: Keeper of the Wall, and the Guildmaster\'s Medal');
}

// ---- The wall's lasting rewards ----
ok(Math.abs(nemesisMultiplier({ derived: { bossDamage: 0.05 } }, { rank: 'boss' }) - 1.05) < 1e-9 && nemesisMultiplier({ derived: { bossDamage: 0.05 } }, { rank: 'normal' }) === 1, 'bossDamage: +5% against bosses only');
{
  const { priceFactor } = await import(path.join(ROOT, 'src/engine/shop.js'));
  const { applyEffects } = await import(path.join(ROOT, 'src/engine/effects.js'));
  const npc = db.npcs.guildmaster_halvard;
  const a = mk(); const b = mk(); b.withSave((ctx) => applyEffects(ctx, [{ type: 'unlockTalent', talent: 'masters_of_the_hunt' }]));
  const fa = priceFactor(db, a.state, npc), fb = priceFactor(db, b.state, npc);
  ok(Math.abs(fb / fa - 0.9) < 1e-9, `Masters of the Hunt: 10% off at the Adventurers' Guild (×${fa.toFixed(2)} → ×${fb.toFixed(2)})`);
  const other = Object.values(db.npcs).find((n) => n.shop && n.faction && n.faction !== 'adventurers_guild');
  ok(priceFactor(db, a.state, other) === priceFactor(db, b.state, other), 'and nowhere else');
}
done();
