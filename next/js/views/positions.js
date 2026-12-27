// Positions of managed installations. One row for each position. The grouped view only changes how the same rows are shown.
// There is no total, average, chart or result anywhere: balances are readings of an account, never added together.
import { h } from "../dom.js";
import { t, ago, exact, exactMs, price } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, confirm, dateInput, dialog, empty, field, isDay, link, instHref, select, table, toast } from "../ui.js";
import { groupByEntry } from "../groups.js";
import { csv, downloadText } from "./inventory.js";

const ENVIRONMENTS = ["live", "simulation", "playback", "unknown"], CATEGORIES = ["personal", "prop_firm", "evaluation", "funded", "unknown"], KEEP = ["i", "view", "w"];
// The text that arrived, with separators. It is never turned into a number.
export const cash = (text, currency) => { const [, sign, whole, rest = ""] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text); return `${sign ? "−" : ""}${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${rest.padEnd(2, "0")} ${currency}`; };

async function classify(a) {
  const label = h("input", { maxlength: 40, value: a.label, autocomplete: "off" }), environment = select([["", t("pos.env.asSaid")], ...ENVIRONMENTS.map((e) => [e, t("pos.env." + e)])], a.environmentBy === "you" ? a.environment : ""), category = select(CATEGORIES.map((c) => [c, t("pos.cat." + c)]), a.category);
  if (await dialog(t("pos.account.edit"), [h("p", null, t("pos.account.help")), field(t("pos.label"), label), field(t("pos.env"), environment), field(t("pos.cat"), category)], { onOk: () => post(`/api/installations/${a.installation}/accounts/${a.account}`, { label: label.value, environment: environment.value, category: category.value }) })) { toast(t("saved")); app.refresh(); }
}

export async function positionsView(installations, params, { several = false } = {}) {
  const ids = installations.map((i) => i.id), nameOf = new Map(installations.map((i) => [i.id, i.name])), filters = Object.fromEntries(["account", "environment", "category", "from", "to", "session"].filter((k) => params[k]).map((k) => [k, params[k]]));
  const query = (offset = 0) => "/api/positions?" + new URLSearchParams({ installations: ids.join(","), ...filters, offset }), data = await get(query()), of = new Map(data.accounts.map((a) => [a.installation + ":" + a.account, a])), accountName = (a) => a?.label || a?.account || "?";
  if (!data.sync.some((s) => s.receivedAt)) return [empty(t("pos.never"), h("p", { class: "quiet" }, t("pos.never.help")))];
  const grouped = params.view === "entry", seconds = ["0.5", "1", "2", "5", "10"].includes(params.w) ? Number(params.w) : 2, change = (more) => app.setParams({ ...params, ...more });

  const chosen = select([["", t("pos.account.all")], ...data.accounts.map((a) => [a.installation + ":" + a.account, (several ? nameOf.get(a.installation) + ", " : "") + accountName(a)])], params.account ?? ""), environment = select([["", t("all")], ...ENVIRONMENTS.map((e) => [e, t("pos.env." + e)])], params.environment ?? ""), category = select([["", t("all")], ...CATEGORIES.map((c) => [c, t("pos.cat." + c)])], params.category ?? "");
  const from = dateInput(params.from), to = dateInput(params.to), session = data.sessions.length > 0 && select([["", t("all")], ...data.sessions.map((s) => [s, s])], params.session ?? "");
  const form = h("form", { class: "filters", novalidate: true, onsubmit: (e) => { e.preventDefault(); const wrong = [from, to].find((x) => x.value.trim() && !isDay(x.value.trim())); for (const x of [from, to]) x.setAttribute("aria-invalid", String(x === wrong)); if (wrong) { toast(t("error.bad_date"), { bad: true }); return wrong.focus(); } change({ account: chosen.value, environment: environment.value, category: category.value, from: from.value.trim(), to: to.value.trim(), session: session ? session.value : "" }); } },
    field(t("pos.account"), chosen), field(t("pos.env"), environment), field(t("pos.cat"), category), field(t("ops.from"), from), field(t("ops.to"), to), session && field(t("ops.session"), session), h("button", { type: "submit", class: "primary" }, t("ops.apply")), Object.keys(filters).length > 0 && h("button", { type: "button", class: "plain", onclick: () => app.setParams(Object.fromEntries(KEEP.map((k) => [k, params[k]]))) }, t("clear")));

  // One account: its latest reading. Several: a line for each account and currency, and never a total.
  const shown = data.accounts.filter((a) => (!params.account || a.installation + ":" + a.account === params.account) && (!params.environment || a.environment === params.environment) && (!params.category || a.category === params.category));
  const reading = (b) => [h("span", { class: "cash" }, cash(b.cash, b.currency)), h("small", null, t("pos.read", { time: exact(b.observedAt), when: ago(b.observedAt) }), b.old && [" ", badge("warn", t("pos.old"))])];
  const accountFacts = (a) => [t("pos.env." + a.environment), a.environmentBy && t("pos.env.by." + a.environmentBy), a.category !== "unknown" && t("pos.cat." + a.category), a.provider].filter(Boolean).join(", ");
  const balances = shown.length === 1 ? h("section", { class: "balance" }, h("div", null, h("h2", null, accountName(shown[0])), h("p", { class: "quiet" }, accountFacts(shown[0])), adminOnly(button(t("pos.account.edit"), () => classify(shown[0]), { kind: "plain" }))), h("div", null, h("p", { class: "quiet" }, t("pos.latest")), shown[0].balances.length ? shown[0].balances.map((b) => h("p", null, reading(b))) : h("p", null, t("pos.cash.unknown"))))
    : shown.length > 1 && h("details", { class: "balances", open: shown.length <= (innerWidth < 760 ? 2 : 6) }, h("summary", null, t("pos.latest.many")), table([several && { label: t("inv.computer"), cell: (a) => nameOf.get(a.installation) }, { label: t("pos.account"), cell: (a) => [accountName(a), a.label && h("small", null, a.account)] }, { label: t("pos.kind"), cell: accountFacts }, { label: t("pos.latest"), cell: (a) => (a.balances.length ? a.balances.map((b) => h("div", null, reading(b))) : t("pos.cash.unknown")) }, ...adminOnly({ label: t("licenses.actions"), cell: (a) => button(t("pos.edit"), () => classify(a), { kind: "plain" }) })].filter(Boolean), shown, { caption: t("pos.latest.many"), labelAll: true }));

  const after = (r) => (r.after ? [h("span", { class: "cash" }, cash(r.after.cash, r.after.currency)), h("small", null, r.after.quality === "clear" ? t("pos.after.at", { time: exact(r.after.observedAt) }) : [badge("warn", t("pos.uncertain")), " ", r.after.reasons.map((x) => t("pos.reason." + x)).join(" ")])] : h("span", { title: t(r.state === "open" ? "pos.after.open" : "pos.after.none"), "aria-label": t(r.state === "open" ? "pos.after.open" : "pos.after.none") }, "–"));
  const columns = [several && { label: t("inv.computer"), cell: (r) => { const [alias, copy] = nameOf.get(r.installation).split(/, (?=[^,]*$)/); return [link(instHref(r.installation, "positions"), copy ?? alias), copy && h("small", null, alias)]; } }, { label: t("pos.account"), cell: (r) => { const a = of.get(r.installation + ":" + r.account); return [accountName(a), h("small", null, t("pos.env." + r.environment))]; } }, { label: t("ops.instrument"), cell: (r) => r.instrument }, { label: t("ops.direction"), cell: (r) => t("ops." + r.side) },
    { label: t("ops.qty"), cls: "num", cell: (r) => [String(r.quantity), r.state === "open" && r.openQuantity < r.quantity && h("small", null, t("pos.stillOpen", { n: r.openQuantity }))] }, { label: t("ops.entry"), cell: (r) => [exactMs(r.entryAt), h("small", null, price(r.entryPrice)), r.doubt && h("p", { class: "doubt" }, badge("warn", t("pos.doubt")), " ", t("pos.doubt." + r.doubt))] }, { label: t("ops.exit"), cell: (r) => (r.state === "open" ? [h("b", null, t("ops.open")), r.exitAt && h("small", null, t("pos.partial", { time: exactMs(r.exitAt), price: price(r.exitPrice) }))] : [exactMs(r.exitAt), h("small", null, price(r.exitPrice))]) }, { label: t("pos.after"), cell: after }].filter(Boolean);
  const grid = (rows) => h("div", { class: "ops" }, table(columns, rows, { caption: t("pos.title"), labelAll: true }));
  function group(g) {
    const first = g.rows[0], markets = [...new Set(g.rows.map((r) => r.instrument))].join(", ");
    return h("details", { class: "entry-group" }, h("summary", null, h("b", null, markets), " ", h("span", null, exactMs(first.entryAt)), " ", badge(g.kind === "copy" ? "ok" : "off", t("pos.kind." + g.kind)), g.sides > 1 && [" ", badge("warn", t("pos.sides"))], h("small", null, g.rows.map((r) => `${accountName(of.get(r.installation + ":" + r.account))}: ${t("ops." + r.side)} ${r.quantity} ${r.instrument.split(" ")[0]}`).join("; ") + ". " + t("pos.spread", { s: (g.spread / 1000).toFixed(3) }))), grid(g.rows));
  }
  // Rows that stay alone share one table; a doubt is said in its own row.
  function groupedView(groups) {
    const out = []; let run = [];
    const flush = () => { if (run.length) out.push(h("div", { class: "entry-group" }, grid(run))); run = []; };
    for (const g of groups) if (g.kind === "single") run.push({ ...g.rows[0], doubt: g.doubt }); else { flush(); out.push(group(g)); }
    flush(); return out;
  }
  const windowPick = select([["0.5", t("pos.w", { s: "0.5" })], ["1", t("pos.w", { s: "1" })], ["2", t("pos.w", { s: "2" })], ["5", t("pos.w", { s: "5" })], ["10", t("pos.w", { s: "10" })]], String(seconds), (e) => change({ w: e.target.value })); windowPick.id = "pos-w";
  const view = h("div", { class: "view-pick" }, h("div", { class: "switch", role: "group", "aria-label": t("pos.view") }, h("button", { type: "button", id: "pos-flat", "aria-pressed": String(!grouped), onclick: () => change({ view: "" }) }, t("pos.view.flat")), h("button", { type: "button", id: "pos-group", "aria-pressed": String(grouped), onclick: () => change({ view: "entry" }) }, t("pos.view.entry"))), grouped && field(t("pos.window"), windowPick), adminOnly(button(t("pos.export"), exportAll)));
  const holder = h("div", { class: "positions" }); let { next, rows } = data;
  const paint = () => holder.replaceChildren(...(!rows.length ? [empty(t("pos.none"))] : grouped ? groupedView(groupByEntry(rows, seconds)) : [grid(rows)]), ...(next === null ? [] : [grouped && h("p", { class: "quiet" }, t("pos.edge")), button(t("more"), async () => { const page = await get(query(next)); const have = new Set(rows.map((r) => r.installation + r.id)); rows = [...rows, ...page.rows.filter((r) => !have.has(r.installation + r.id))]; next = page.next; paint(); })].filter(Boolean)));
  async function exportAll() {
    const all = [...data.rows]; for (let at = data.next; at !== null;) { const page = await get(query(at)); all.push(...page.rows); at = page.next; }
    downloadText("positions.csv", csv([["installation", "position", "account", "account label", "environment", "instrument", "side", "quantity", "open quantity", "state", "entry UTC", "entry price", "exit UTC", "exit price", "session", "cash after close", "currency", "cash read UTC", "cash quality"], ...all.map((r) => [r.installation, r.id, r.account, of.get(r.installation + ":" + r.account)?.label, r.environment, r.instrument, r.side, r.quantity, r.openQuantity, r.state, r.entryAt, r.entryPrice, r.exitAt, r.exitPrice, r.session, r.after?.cash, r.after?.currency, r.after?.observedAt, r.after ? [r.after.quality, ...r.after.reasons].join(" ") : ""])]));
  }
  paint();
  const lost = data.sync.filter((s) => s.lost > 0);
  return [h("p", { class: "quiet" }, data.sync.map((s) => s.receivedAt && t("pos.sync", { name: nameOf.get(s.installation), when: ago(s.receivedAt) })).filter(Boolean).join(" ")), lost.length > 0 && h("p", { class: "hint" }, t("pos.lost", { names: lost.map((s) => nameOf.get(s.installation)).join(", ") })), balances, form, view, h("p", { class: "quiet" }, t(grouped ? "pos.entry.help" : "pos.flat.help")), holder];
}
export const eraseButton = (i) => button(t("pos.erase"), async () => { if (await confirm(t("pos.erase"), t("pos.erase.ask"), t("pos.erase"))) { await post(`/api/installations/${i.id}/positions/erase`); toast(t("pos.erased")); app.refresh(); } });

// Several computers together, only the ones that proved their license.
export default async function positions(_, params) {
  const data = await get("/api/inventory"), list = data.products.flatMap((p) => p.groups.flatMap((g) => g.installations.filter((i) => i.proof).map((i) => ({ id: i.id, name: `${g.alias}, ${i.nickname || i.short}` })))), chosen = (params.i ?? "").split(",").filter((id) => list.some((x) => x.id === id));
  const head = h("h1", null, t("pos.title")); if (!list.length) return h("div", null, head, empty(t("pos.noManaged"), link("#/installations/managed", t("man.tab"))));
  const pick = h("details", { class: "pick", open: !chosen.length }, h("summary", null, t("pos.computers")), h("div", { class: "checks" }, list.map((x) => h("label", { class: "check" }, h("input", { type: "checkbox", id: "pick-" + x.id, checked: chosen.includes(x.id), value: x.id }), x.name))), button(t("pos.show"), () => { const ids = [...pick.querySelectorAll("input:checked")].map((e) => e.value); if (!ids.length) throw new Error(t("man.choose")); app.setParams({ ...params, i: ids.slice(0, 50).join(","), account: "" }); }, { kind: "primary" }));
  return h("div", null, head, pick, chosen.length > 0 && await positionsView(list.filter((x) => chosen.includes(x.id)), params, { several: true }));
}
