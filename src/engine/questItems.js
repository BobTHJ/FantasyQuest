// Quest items: items of type "quest" belong to one or more quests.
//
// An item's quests are
//   - the ones it names: "quests": ["hs_true_flame"] (for items a quest uses only through encounters or room objects),
//   - the one it starts: "startsQuest": "expose_thornfang_payments" (see below),
//   - and every quest that mentions it in its goals, conditions, onAccept effects or rewards (except a reward that gives it).
// A quest item with no quest at all shows under 📦 Other in the inventory (and the validator warns).
//
// "startsQuest": "<quest id>" on an item: the moment the party has the item, that quest starts by itself (if it isn't
// already active, and it's repeatable or was never done). Used for evidence, letters and lost things that send the party
// somewhere: the quest ends when the item is handed in.
//
// When a quest is turned in (completeQuest, before its rewards), its quest items leave the inventory, unless another of
// their quests can still use them: one that is active, not yet done, or repeatable (the Thornfang Patch stays for the
// next turn-in), or the item has "keepAfterQuest": true (the Dragon Signs Sergeant Aldric buys afterwards). A quest with "autoComplete": true completes by itself as soon as its goals are done (no NPC to see).


let cache = null;
let cacheDb = null;

/** { itemId: Set(questIds) } for every item mentioned by a quest (cached per db). */
function questsByItem(db) {
  if (cache && cacheDb === db) return cache;
  cache = {};
  cacheDb = db;
  const add = (item, quest) => { if (item && db.items?.[item]) (cache[item] ??= new Set()).add(quest); };
  const scan = (node, quest, giving = false) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) scan(n, quest, giving); return; }
    const gives = giving && node.type === 'giveItem';
    if (!gives && typeof node.item === 'string') add(node.item, quest);
    for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object') scan(v, quest, giving);
  };
  for (const [qid, q] of Object.entries(db.quests ?? {})) {
    scan(q.goals, qid); scan(q.conditions, qid); scan(q.onAccept, qid);
    scan(q.rewards, qid, true); // a reward that GIVES an item doesn't make it this quest's item
  }
  for (const [iid, item] of Object.entries(db.items ?? {})) {
    for (const q of item.quests ?? []) if (db.quests?.[q]) add(iid, q);
    if (item.startsQuest && db.quests?.[item.startsQuest]) add(iid, item.startsQuest);
  }
  return cache;
}

/** The quests an item belongs to (ids). Gear pieces ("ring#1") use their base item. */
export function itemQuests(db, itemId) {
  const base = String(itemId).split('#')[0];
  return [...(questsByItem(db)[base] ?? [])];
}

const repeats = (q) => q?.repeatable && q.repeatable !== 'never';

/**
 * After quest `questId` is turned in: drop its quest items that no other open quest of theirs can use. Logs each one.
 * Call before the quest's rewards, so an item the rewards hand out isn't taken straight back.
 */
export function dropFinishedQuestItems(ctx, questId) {
  const { db, state } = ctx;
  for (const id of Object.keys(state.inventory ?? {})) {
    const item = db.items?.[id];
    if (item?.type !== 'quest' || !(state.inventory[id] > 0)) continue;
    const qs = itemQuests(db, id);
    if (!qs.includes(questId)) continue;
    // an item with "keepAfterQuest": true stays (someone buys the extras afterwards, like Aldric's Dragon Signs)
    if (item.keepAfterQuest) continue;
    // a goal with "keep": true hands the item back: something after this quest still needs it (a door, a later step)
    if ((db.quests?.[questId]?.goals ?? []).some((g) => g.keep && g.item === id)) continue;
    const stillUseful = qs.some((q) => {
      if (repeats(db.quests?.[q])) return true;
      if (q === questId) return false;
      const st = state.quests?.[q]?.status;
      return st !== 'done' && st !== 'failed';
    });
    if (stillUseful) continue;
    const n = state.inventory[id];
    delete state.inventory[id];
    ctx.log(`{Party} hands over ${item.name ?? id}${n > 1 ? ` ×${n}` : ''}: it's no longer needed.`, 'system', { kind: 'items', id });
  }
}

/**
 * Items that start a quest when the party has them, and quests that complete by themselves. Called on every commit.
 * acceptQuest / completeQuest are passed in (quests.js imports this module).
 */
export function checkQuestItems(ctx, { acceptQuest, completeQuest, isReady }) {
  const { db, state } = ctx;
  for (const [id, n] of Object.entries(state.inventory ?? {})) {
    const qid = n > 0 ? db.items?.[id]?.startsQuest : null;
    const quest = qid && db.quests?.[qid];
    if (!quest) continue;
    const st = state.quests?.[qid]?.status;
    if (st === 'active' || (st === 'done' && !repeats(quest))) continue;
    acceptQuest(ctx, qid); // not available yet (its conditions): tried again on the next commit
  }
  for (const [qid, qs] of Object.entries(state.quests ?? {})) {
    if (qs?.status !== 'active' || !db.quests?.[qid]?.autoComplete) continue;
    if (isReady(db, state, qid)) completeQuest(ctx, qid, null);
  }
}

