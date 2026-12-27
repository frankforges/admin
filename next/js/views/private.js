// Views that only the private server has: licenses without the demo's requests, and copies waiting for a code.
import { h } from "../dom.js";
import { t, ago, dateTime } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, button, confirm, dialog, empty, field, filterBar, licenseBadge, link, productOf, section, select, table, toast } from "../ui.js";
import { editNickname } from "./device.js";
import { licenseTabs, readRequests, requestsView } from "./requests.js";
import { licenseHref, licenseName, pauseButtons } from "./license.js";

async function createLicense() {
  const { people } = await get("/api/people");
  const product = select(app.products.map((p) => [p.id, p.name])), known = people.length && select([["", t("new.holder.new")], ...people.map((p) => [p.id, p.name])]) || null, holder = h("input", { maxlength: 80, autocomplete: "off" });
  const machine = h("input", { spellcheck: "false", autocomplete: "off" }), label = h("input", { maxlength: 60, autocomplete: "off" }), holderField = field(t("new.holder"), holder, t("new.holder.help"));
  known?.addEventListener("change", () => { holderField.hidden = !!known.value; });
  const done = await dialog(t("new.license"), [h("p", null, t("new.license.help")), field(t("licenses.product"), product), known && field(t("new.holder.known"), known), holderField,
    h("details", null, h("summary", null, t("new.line")), h("p", { class: "quiet" }, t("new.line.help")), field(t("licenses.fingerprint"), machine), field(t("new.line.label"), label))],
    { ok: t("new.license"), onOk: () => post("/api/licenses", { productId: product.value, personId: known?.value || null, holder: holder.value, machineId: machine.value, label: label.value }) });
  if (done) { toast(t("new.license.done")); location.hash = licenseHref(done.licenseId); }
}

export async function privateLicenses([tab = "licenses"], params) {
  const [{ licenses }, q] = await Promise.all([get("/api/licensing"), readRequests()]);
  if (tab !== "licenses") return h("div", null, h("h1", null, t("licenses.tab.licenses")), licenseTabs(q, tab), requestsView(q, tab));
  const set = (key) => (e) => app.setParams({ ...params, [key]: e.target.value });
  const list = licenses.filter((l) => (!params.product || l.productId === params.product) && (!params.status || l.status === params.status));
  const product = select([["", t("all")], ...app.products.map((p) => [p.id, p.name])], params.product ?? "", set("product")), status = select([["", t("all")], ...["active", "paused", "expired", "revoked"].map((s) => [s, t("license." + s)])], params.status ?? "", set("status"));
  product.id = "lic-p"; status.id = "lic-s";
  return h("div", null, h("div", { class: "head" }, h("h1", null, t("licenses.tab.licenses")), adminOnly(button(t("new.license"), createLicense, { kind: "primary" }))), licenseTabs(q, tab),
    licenses.length > 0 && filterBar([field(t("licenses.product"), product), field(t("licenses.status"), status)], params, ["product", "status"]),
    !licenses.length ? empty(t("new.none")) : !list.length ? empty(t("licenses.none")) : table([
      { label: t("licenses.license.one"), cell: (l) => [link(licenseHref(l.id), licenseName(l)), h("small", null, l.id)] }, { label: t("licenses.product"), cell: (l) => productOf(l.productId).name },
      { label: t("licenses.status"), cell: (l) => [licenseBadge(l), l.pause && h("small", null, t("pause.until", { time: dateTime(l.pause.until) }))] },
      { label: t("nav.installations"), cell: (l) => (l.copies.length ? l.copies.map((c, n) => [n > 0 && ", ", link("#/installations/" + c.id, c.alias)]) : h("span", { class: "quiet" }, t("none"))) },
      ...adminOnly({ label: t("licenses.actions"), cls: "actions-cell", cell: (l) => h("div", { class: "row-actions" }, pauseButtons(l)) }),
    ], list));
}

// The license is always chosen by hand. A name never suggests one.
export async function licensePicker(productId, value = "") {
  const usable = (await get("/api/licensing")).licenses.filter((l) => l.productId === productId && ["active", "paused"].includes(l.status));
  return { usable, control: select([["", t("pair.later")], ...usable.map((l) => [l.id, `${licenseName(l)} (${l.id})${l.status === "paused" ? ", " + t("license.paused").toLowerCase() : ""}`])], value) };
}

async function approve(p) {
  const { usable, control: license } = await licensePicker(p.productId), code = h("input", { autocomplete: "off", spellcheck: "false", maxlength: 12, placeholder: "XXXX-XXXX", class: "code" }), alias = h("input", { maxlength: 60, autocomplete: "off" });
  const slot = h("div"), old = () => slot.querySelector("select")?.value || null;
  const show = () => { const copies = usable.find((l) => l.id === license.value)?.copies ?? []; slot.replaceChildren(...(copies.length ? [field(t("pair.replaces"), select([["", t("pair.replaces.none")], ...copies.map((c) => [c.id, c.alias])]), t("pair.replaces.help"))] : [])); };
  license.addEventListener("change", show);
  const done = await dialog(t("pair.approve"), [h("p", null, t("pair.approve.help", { product: productOf(p.productId).name })), field(t("pair.code"), code, t("pair.code.help")), field(t("pair.alias"), alias, t("inst.alias.help")), field(t("inst.license"), license, t(usable.length ? "pair.license.help" : "pair.license.none")), slot],
    { ok: t("pair.approve"), onOk: () => post("/api/pairings/approve", { id: p.id, code: code.value, alias: alias.value, licenseId: license.value || null, replaces: old() }) });
  if (done) { toast(t("pair.approved")); app.refresh(); }
}

export async function pairingList() {
  const { pairings } = await get("/api/pairings");
  return section(t("pair.title"), pairings.length ? h("ul", { class: "rows" }, pairings.map((p) => h("li", { class: "tone-warn" },
    h("div", null, h("p", { class: "row-title" }, h("b", null, productOf(p.productId).name), productOf(p.productId).lines.length > 1 && [", ", t("product.line." + p.line).toLowerCase()]), h("p", null, t("pair.meta", { when: ago(p.createdAt), until: dateTime(p.expiresAt) })), h("p", null, t("pair.key", { key: p.key }))),
    h("div", { class: "row-actions" }, adminOnly(button(t("pair.approve"), () => approve(p), { kind: "primary" }), button(t("pair.reject"), async () => { if (await confirm(t("pair.reject"), t("pair.reject.ask"), t("pair.reject"))) { await post(`/api/pairings/${p.id}/reject`); toast(t("pair.rejected")); app.refresh(); } }))))))
    : empty(t("pair.none")));
}

// Buttons of the installation page.
export function privateActions(i, x) {
  const link = async () => {
    const { control } = await licensePicker(i.productId, i.licenseId ?? ""); control.options[0].textContent = t("link.none");
    if (await dialog(t("link.title"), [h("p", null, t("link.help")), field(t("inst.license"), control)], { onOk: () => post(`/api/installations/${i.id}/link`, { licenseId: control.value || null }) })) { toast(t("link.done")); app.refresh(); }
  };
  return adminOnly(
    button(t("dev.nickname.edit"), () => editNickname(i.id, x)),
    !i.removed && button(t(i.licenseId ? "link.change" : "link.title"), link, { kind: i.licenseId ? "" : "primary" }),
    !i.removed && button(t("identity.revoke"), async () => { if (await confirm(t("identity.revoke"), t("identity.revoke.ask", { alias: i.alias }), t("identity.revoke"))) { await post(`/api/installations/${i.id}/revoke`); toast(t("identity.revoked")); app.refresh(); } }));
}
