// Installations of the private panel: product, then license, then one row for each computer. Nothing here waits for an approval.
import { h } from "../dom.js";
import { t, plural } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, confirm, dialog, empty, field, filterBar, instHref, licenseBadge, link, section, select, table, tabs, toast, versionText, when } from "../ui.js";
import { licenseHref } from "./license.js";
import { pairingList } from "./private.js";

const save = async (path, body, done) => { await post(path, body); toast(t(done)); app.refresh(); };
export const downloadText = (name, text) => { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
export const csv = (rows) => "\uFEFF" + rows.map((r) => r.map((v) => { const s = String(v ?? ""), safe = /^[=+@\t\r]|^-(?!\d)/.test(s) ? "'" + s : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; }).join(",")).join("\r\n") + "\r\n";

const operationsBadge = (i) => (i.operations === "on" ? badge("ok", t("inv.ops.on")) : i.operations === "held" ? badge("warn", t("inv.ops.held")) : null);
export const copyRow = (i) => h("li", { class: i.removed ? "muted" : null },
  h("div", { class: "copy-name" }, link(instHref(i.id), i.short), i.nickname && h("span", { class: "nick" }, i.nickname)),
  h("div", null, versionText(i.version)), h("div", null, i.lastReceived ? when(i.lastReceived) : t("unconfirmed"), i.stale && [" ", badge("warn", t("fresh.stale"))]),
  h("div", { class: "marks" }, operationsBadge(i), i.paused && badge("warn", t("inv.paused")), i.match === "suggested" && badge("off", t("inv.suggested")), i.doubt && badge("bad", t("inv.doubt")), i.removed && badge("off", t("removed." + i.removed)), i.quarantine && badge("warn", t("inv.q." + i.quarantine)), i.match === "ambiguous" && badge("warn", t("inv.ambiguous")), i.match === "unmatched" && badge("off", t("inv.unmatched"))));
const copies = (list) => h("ul", { class: "copies" }, list.map(copyRow));

function licenseGroup(g) {
  return h("section", { class: "lic" }, h("header", null, h("h3", null, g.licenseId ? link(licenseHref(g.licenseId), g.alias) : g.alias), g.status && g.status !== "active" && licenseBadge(g), g.managed && badge("off", t("inv.managed")), g.individual && badge("off", t("inv.individual")), g.sameAlias && h("small", null, t("inv.sameAlias"), g.licenseId && " " + g.licenseId)), copies(g.installations));
}

export default async function inventory([tab], params) {
  const data = await get("/api/inventory"), q = (params.q ?? "").toLowerCase(), set = (key) => (e) => app.setParams({ ...params, [key]: e.target.value });
  const hit = (i, alias = "") => !q || [i.short, i.id, i.nickname, i.version, alias, ...(i.aliases ?? [])].some((v) => v?.toLowerCase().includes(q));
  const head = h("div", { class: "head" }, h("h1", null, t("inst.title"))), nav = tabs([["list", t("nav.installations"), "#/installations"], ["managed", t("man.tab"), "#/installations/managed"]], tab === "managed" ? "managed" : "list");
  if (tab === "managed") return h("div", null, head, nav, managedView(data));
  const products = data.products.filter((p) => !params.product || p.id === params.product), any = data.products.some((p) => p.groups.some((g) => g.installations.length) || p.unmatched.length || p.quarantine.length || p.ended.length);
  const pick = select([["", t("all")], ...data.products.map((p) => [p.id, p.name])], params.product ?? "", set("product")); pick.id = "inv-p";
  const odd = data.anomalies.key_conflict || data.anomalies.no_room;
  return h("div", null, head, nav, odd && h("p", { class: "hint" }, data.anomalies.no_room ? t("inv.noRoom") : t("inv.conflicts")),
    data.waiting > 0 && h("details", { open: true }, h("summary", null, t("inv.old")), h("p", { class: "quiet" }, t("inv.old.help")), await pairingList()),
    any ? filterBar([field(t("search.label"), h("input", { type: "search", id: "inv-q", value: params.q ?? "", onchange: set("q") })), field(t("inst.filter.product"), pick)], params, ["q", "product"]) : empty(t("inv.none"), h("p", { class: "quiet" }, t("inv.none.help"))),
    products.map((p) => {
      const groups = p.groups.map((g) => ({ ...g, installations: g.installations.filter((i) => hit(i, g.alias)) })).filter((g) => g.installations.length), silent = p.groups.filter((g) => !g.installations.length && (!q || g.alias.toLowerCase().includes(q)) && p.groups.find((x) => x.key === g.key).installations.length === 0), rest = ["unmatched", "quarantine", "ended"].map((k) => [k, p[k].filter((i) => hit(i))]);
      if (!groups.length && !silent.length && rest.every(([, l]) => !l.length)) return null;
      return section(p.name, groups.map(licenseGroup), rest.map(([k, list]) => list.length > 0 && (k === "ended" ? h("details", null, h("summary", null, t("inv.ended")), copies(list)) : h("section", { class: "lic" }, h("header", null, h("h3", null, t("inv.group." + k)), h("small", null, t(`inv.group.${k}.help`))), copies(list)))),
        silent.length > 0 && h("details", null, h("summary", null, t("inv.silent")), h("ul", { class: "plain-list" }, silent.map((g) => h("li", null, g.licenseId ? link(licenseHref(g.licenseId), g.alias) : g.alias, " ", g.status && g.status !== "active" && licenseBadge(g))))));
    }));
}

// ---- managed computers ----
function managedView(data) {
  const all = data.products.flatMap((p) => p.groups.map((g) => ({ ...g, product: p.name }))).filter((g) => g.licenseId), usable = all.filter((g) => g.status === "active");
  const waiting = usable.flatMap((g) => g.installations.filter((i) => !i.proof && !i.doubt && i.automatic).map((i) => ({ ...i, alias: g.alias, managed: g.managed })));
  const box = (id, on, label, name) => h("label", { class: "check" }, h("input", { type: "checkbox", id, checked: on, onchange: (e) => save("/api/managed/settings", { [name]: e.target.checked }, "saved").catch((error) => { toast(error.message, { bad: true }); app.refresh(); }) }), label);
  const chosen = new Set(), tick = (value, label) => h("input", { type: "checkbox", "aria-label": label, onchange: (e) => (e.target.checked ? chosen.add(value) : chosen.delete(value)) }), some = () => (chosen.size ? [...chosen] : null) ?? (() => { throw new Error(t("man.choose")); })();
  const review = new Set(), look = (i) => h("input", { type: "checkbox", "aria-label": `${i.alias}, ${i.short}`, checked: true, onchange: (e) => (e.target.checked ? review.add(i.id) : review.delete(i.id)) }); waiting.forEach((i) => review.add(i.id));
  return [h("p", { class: "lead" }, t("man.lead")),
    ...adminOnly(section(t("man.settings"), box("man-default", data.managedDefault, t("man.default"), "managedDefault"), box("man-held", data.held, t("man.held"), "operationsHeld"))),
    section(t("man.licenses"), h("p", { class: "quiet" }, t("man.licenses.help")), usable.length ? [table([...adminOnly({ label: t("man.pick"), cell: (g) => tick(g.licenseId, g.alias) }), { label: t("licenses.license.one"), cell: (g) => [link(licenseHref(g.licenseId), g.alias), h("small", null, g.licenseId)] }, { label: t("licenses.product"), cell: (g) => g.product }, { label: t("man.state"), cell: (g) => (g.managed ? badge("ok", t("inv.managed")) : badge("off", t("man.not"))) }, { label: t("man.tickets"), cell: (g) => (g.tickets ? plural("man.tickets.n", g.tickets) : t("none")) }], usable),
      h("div", { class: "row-actions" }, adminOnly(button(t("man.on"), async () => { const licenseIds = some(); if (await confirm(t("man.on"), t("man.on.ask"), t("man.on"), { danger: false })) await save("/api/managed", { licenseIds, managed: true, revision: data.revision }, "saved"); }, { kind: "primary" }), button(t("man.off"), async () => { const licenseIds = some(); if (await confirm(t("man.off"), t("man.off.ask"), t("man.off"))) await save("/api/managed", { licenseIds, managed: false, revision: data.revision }, "saved"); }), button(t("man.make"), () => makeTickets(some()))))] : empty(t("new.none"))),
    section(t("man.review"), h("p", { class: "quiet" }, t("man.review.help")), waiting.length ? [table([...adminOnly({ label: t("man.pick"), cell: look }), { label: t("inv.computer"), cell: (i) => [link(instHref(i.id), i.short), i.nickname && h("small", null, i.nickname)] }, { label: t("licenses.license.one"), cell: (i) => i.alias }, { label: t("inst.version"), cell: (i) => versionText(i.version) }, { label: t("inst.last"), cell: (i) => when(i.lastReceived) }], waiting),
      h("div", { class: "row-actions" }, adminOnly(button(t("man.confirm"), async () => { if (!review.size) throw new Error(t("man.choose")); if (await confirm(t("man.confirm"), t("man.confirm.ask"), t("man.confirm"), { danger: false })) await save("/api/managed/review", { installationIds: [...review], revision: data.revision }, "man.confirmed"); }, { kind: "primary" })))] : empty(t("man.review.none")))];
}
async function makeTickets(licenseIds) {
  const each = h("input", { type: "number", min: 1, max: 20, value: "1" }), made = await dialog(t("man.make"), [h("p", null, t("man.make.help")), field(t("man.each"), each)], { ok: t("man.make"), onOk: () => post("/api/managed/tickets", { licenseIds, each: Number(each.value) }) }); if (!made) return;
  const file = csv([["license", "alias", "ticket"], ...made.tickets.map((x) => [x.licenseId, x.alias, x.ticket])]);
  await dialog(t("man.made"), [h("p", null, t("man.made.help"))], { ok: t("man.download"), onOk: () => downloadText("enrollment-tickets.csv", file) }); app.refresh();
}
