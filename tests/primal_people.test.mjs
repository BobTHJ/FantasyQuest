// The Primal Reach's people and things: classes, pets, companions, the Kindred race, gear, achievements, talents.
import { db, ok, done, at2, ctxOf, settle, inv } from './lib.mjs';
const { gearStats } = await import('../src/engine/gearLevel.js');

// Classes: capped, gated, taught
for (const [id, max, trainer] of [['pr_leyweaver', 10, 'pr_corvin_aldane'], ['pr_banner_templar', 10, 'pr_seraphine_hale'], ['pr_riftblade', 5, 'pr_cassia_moray'], ['pr_confluence_adept', 5, 'pr_elder_thessaly'], ['pr_sealwarden', 3, 'pr_ellandra_vey']]) {
  const c = db.classes[id];
  ok(c?.maxLevel === max && c.conditions?.length, `${id}: ${max} levels, gated`);
  ok(c.abilities.some((a) => a.level === max), `${id}: a signature at level ${max}`);
  ok(db.npcs[trainer]?.trains?.includes(id), `${id}: taught by ${trainer}`);
}
// Pets: five, each with a way to get it
const pets = Object.keys(db.pets).filter((p) => p.startsWith('pr_'));
ok(pets.length === 5, `${pets.length} pets`);
const text = JSON.stringify([db.quests, db.npcs, db.encounters, db.items]);
for (const p of pets) ok(text.includes(`"pet":"${p}"`), `${p} can be gained`);
ok(db.pets.pr_stone_strider.mount?.capacity === 2, 'the stone-strider is a mount for two');
// Companions and recruits
for (const c of ['pr_tavi_sevenfold', 'pr_aldous_venn', 'pr_wren']) ok(db.companions[c] && Object.values(db.locations).some((l) => l.tavern?.companions?.includes(c)), `companion ${c} can be met`);
ok(db.encounters.pr_rc_breach_survivor?.stranger && db.encounters.pr_rc_kindred_wanderer?.stranger, 'two recruits');
// The Kindred race: seven bloodlines, unlocked at Kindred Champion
const kin = Object.values(db.races).filter((r) => r.id.startsWith('kindred_'));
ok(kin.length === 7 && kin.every((r) => r.unlock?.faction === 'kindred_confluence' && r.unlock.rank === 'champion'), 'seven Kindred bloodlines, unlocked at Kindred Champion');
// Gear: 100+ pieces of zone gear, gear level 6–8, the rarity mix
const gearIds = Object.values(db.items).filter((i) => i.type === 'gear' && (i.id.startsWith('pr_') || ['crown_of_the_cinder_tyrant', 'rimeheart_aegis', 'stormheart_lance', 'mantle_of_the_howling_sky', 'gauntlets_of_the_mountain', 'dawnforged_halo', 'eclipse_fang',
  'ignaroks_ashen_mantle', 'kelvharas_sparkcrown', 'zephyrines_cloudstep', 'hrimnas_rimeplate', 'umbraels_bargain', 'tholgrums_rootmaul', 'aurelions_sunblade', 'the_unmaker', 'heart_of_the_reach', 'ellandras_seal'].includes(i.id)));
ok(gearIds.length >= 100, `${gearIds.length} pieces of Primal Reach gear`);
const bad = gearIds.filter((i) => { const L = gearStats(db, i).level; return L < 6 || L > 8; });
ok(!bad.length, `all at gear level 6–8${bad.length ? `: ${bad.map((i) => i.id).join(', ')}` : ''}`);
const by = {}; for (const i of gearIds) by[i.rarity] = (by[i.rarity] ?? 0) + 1;
const share = (r) => (by[r] ?? 0) / gearIds.length;
ok(share('common') >= 0.24 && share('uncommon') >= 0.29 && share('rare') >= 0.22 && share('epic') >= 0.1 && share('epic') <= 0.17 && share('legendary') <= 0.05, `rarity mix ${JSON.stringify(by)}`);
// Achievements and talents
const ach = Object.values(db.achievements).filter((a) => a.zone === 'primal_reach');
ok(ach.length >= 20 && ach.length <= 30, `${ach.length} achievements`);
const tal = Object.keys(db.talents).filter((t) => t.startsWith('pr_t_'));
ok(tal.length >= 8 && tal.length <= 10, `${tal.length} talents`);
for (const t of tal) ok(ach.some((a) => JSON.stringify(a.rewards).includes(`"${t}"`)), `talent ${t} is earned by an achievement`);
// One-off quests
const oo = Object.keys(db.quests).filter((q) => q.startsWith('pr_oo_'));
ok(oo.length >= 24, `${oo.length} one-off quests`);
// Rare bosses: each needs an unlock
for (const [enc, boss] of [['pr_cinderback_fight', 'pr_old_cinderback'], ['pr_rime_wyrm_fight', 'pr_rime_wyrm'], ['pr_chimera_fight', 'pr_chimera'], ['pr_fsl_warden_fight', 'pr_warden_of_the_seal']]) {
  ok(db.encounters[enc]?.first === boss && db.monsters[boss]?.rank === 'boss', `${boss} is fought at ${enc}`);
  ok(!Object.values(db.locations).some((l) => (l.encounters ?? []).some((r) => r.id === enc && !r.conditions?.length)), `${enc} is never an always-on encounter`);
}
// Old Cinderback: the eggshell, then five salamander scales at the Forge Vent
{
  const g = at2('pr_cinder_forge'); const s = g.state; s.visits = { ...(s.visits ?? {}), pr_cinder_forge: 1 };
  g.interact('pr_forge_vent');
  ok(!g.state.scene.choices.some((c) => c.label.includes('Cinderback') && !c.disabled), 'no Cinderback without the eggshell');
  s.inventory.pr_slag_eggshell = 1; s.inventory.pr_salamander_scale = 5; g.state.scene = null;
  g.interact('pr_forge_vent');
  const k = g.state.scene.choices.findIndex((c) => c.label.includes('Cinderback'));
  ok(k >= 0 && !g.state.scene.choices[k].disabled, 'with eggshell and scales, the vent can be banked');
  g.choose(k);
  ok(g.state.battle && inv(g, 'pr_salamander_scale') === 0, 'Old Cinderback wakes, and the scales are spent');
}
// Events
ok(db.events.pr_confluence_storm?.triggers[0].conditions?.[0]?.flag === 'pr_unbound_beaten', 'the Confluence Storm comes only after the Unbound first falls');
ok(db.events.pr_sevenfeast?.triggers[0].type === 'season', 'the Sevenfeast is yearly');
done();
