// Puts together, only on screen, positions whose entries were close in time. Every row stays as it is, once.
// It is not evidence of a copy: it says "related by time" and never which one came first on purpose.
export const FAMILIES = { NQ: "NQ", MNQ: "NQ", ES: "ES", MES: "ES", YM: "YM", MYM: "YM", RTY: "RTY", M2K: "RTY", CL: "CL", MCL: "CL", GC: "GC", MGC: "GC" }; // written by hand; anything else only matches itself
export function market(instrument) { const [, root, rest] = /^(\S+)\s*(.*)$/.exec(instrument.trim()) ?? [null, instrument, ""]; return `${Object.hasOwn(FAMILIES, root) ? FAMILIES[root] : root}|${rest}`; } // rest = the expiry: it has to be the same
export const instant = (v) => Date.parse(v.replace(/(\.\d{3})\d+Z$/, "$1Z"));
const holder = (r) => r.installation + ":" + r.account, order = (a, b) => a.ms - b.ms || a.installation.localeCompare(b.installation) || a.id.localeCompare(b.id);

// Returns groups with the earliest entry as anchor, newest group first. Distances are always measured to the anchor, never chained.
export function groupByEntry(rows, seconds = 2) {
  const span = seconds * 1000, all = rows.map((r) => ({ ...r, ms: instant(r.entryAt) })).sort(order), used = new Set(), groups = [];
  // The simulator stamps with the clock of its PC, so between two PCs a second or two means nothing.
  const clocks = (a, b) => a.installation !== b.installation && [a, b].some((r) => ["simulation", "playback"].includes(r.environment));
  const close = (a, b) => a !== b && Math.abs(a.ms - b.ms) <= span && market(a.instrument) === market(b.instrument) && (a.environment === "playback") === (b.environment === "playback") && !(a.session && b.session && a.session !== b.session);
  const near = (a, b) => close(a, b) && !clocks(a, b), others = (r, list = all) => list.filter((x) => !used.has(x) && near(r, x) && holder(x) !== holder(r));
  // Explicit evidence goes first and is said with other words.
  for (const [, list] of Map.groupBy(all.filter((r) => r.copy), (r) => r.copy.group)) if (list.length > 1) { list.forEach((r) => used.add(r)); groups.push({ kind: "copy", doubt: null, rows: list }); }
  // Two entries of one account, close to each other and to somebody else's: nobody can say which one belongs.
  const free = all.filter((r) => !used.has(r)), twins = new Set(free.filter((r) => free.some((x) => holder(x) === holder(r) && near(r, x) && (others(r).length || others(x).length))));
  // The same doubt from the other side: a row close to two entries of one account that are far from each other.
  const between = free.filter((r) => !twins.has(r) && [...Map.groupBy(others(r, free).filter((x) => !twins.has(x)), holder).values()].some((l) => l.length > 1));
  const doubtful = new Set([...twins, ...between]);
  for (const anchor of free) {
    if (used.has(anchor)) continue; used.add(anchor);
    const members = doubtful.has(anchor) ? [] : free.filter((r) => !used.has(r) && !doubtful.has(r) && near(anchor, r)); members.forEach((r) => used.add(r));
    const doubt = members.length ? null : doubtful.has(anchor) || free.some((x) => doubtful.has(x) && near(anchor, x)) ? "two_entries" : free.some((x) => close(anchor, x) && clocks(anchor, x)) ? "clocks" : null;
    groups.push({ kind: members.length ? "time" : "single", doubt, rows: [anchor, ...members] });
  }
  for (const g of groups) { g.spread = Math.max(...g.rows.map((r) => r.ms)) - g.rows[0].ms; g.key = g.rows[0].installation + ":" + g.rows[0].id; g.sides = new Set(g.rows.map((r) => r.side)).size; }
  return groups.sort((a, b) => b.rows[0].ms - a.rows[0].ms || a.key.localeCompare(b.key));
}
