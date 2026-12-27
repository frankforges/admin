// One license: its state, the temporary pause and where that pause stands outside this panel.
import { h } from "../dom.js";
import { t, ago, dateTime, exact } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, confirm, dateInput, dialog, empty, facts, field, holderLink, licenseBadge, link, machineId, productOf, section, select, table, toast, tp, versionText } from "../ui.js";
import { sentence } from "./activity.js";
import { installationTable } from "./installations.js";

export const licenseHref = (id) => "#/license/" + id;
export const licenseName = (l) => l.person?.name ?? l.machines[0]?.alias ?? l.id;

const zoned = (value) => t("pause.zoned", { time: dateTime(value) });

// Pauses, or moves the end of the pause in force. Nothing is saved until the person has seen the
// exact instants, the machines and the warnings of this product.
export async function pauseDialog(l) {
  const requestId = crypto.randomUUID(), changing = !!l.pause;
  const preset = select([["1h", t("pause.1h")], ["24h", t("pause.24h")], ["7d", t("pause.7d")], ["custom", t("pause.custom")]], "24h"), date = dateInput(), time = h("input", { type: "text", inputmode: "numeric", autocomplete: "off", maxlength: 5, placeholder: t("pause.timeFormat") });
  const note = h("input", { maxlength: 200, autocomplete: "off", value: l.pause?.note ?? "" }), custom = h("div", { class: "split" }, field(t("pause.date"), date), field(t("pause.time"), time)), effect = h("div", { class: "effect", "aria-live": "polite" });
  const choice = () => (preset.value === "custom" ? { date: date.value.trim(), time: time.value.trim() } : { preset: preset.value });
  let seen = null, turn = 0;
  async function look() {
    custom.hidden = preset.value !== "custom";
    const body = choice(), mine = ++turn; seen = null; effect.setAttribute("aria-busy", "true");
    if (body.date === "" || body.time === "") return effect.removeAttribute("aria-busy"), effect.replaceChildren(h("p", { class: "quiet" }, t("pause.fill")));
    try {
      const p = await post(`/api/licenses/${l.id}/pause/preview`, body); if (mine !== turn) return;
      seen = { key: JSON.stringify(body), revision: p.revision };
      effect.replaceChildren(facts([[t(changing ? "pause.started" : "pause.starts"), changing ? zoned(p.startsAt) : t("pause.now")], [t("pause.ends"), h("b", null, zoned(p.until))], changing && [t("pause.before"), zoned(p.before.until)]]),
        h("h3", null, t("pause.affects")), h("p", null, t("pause.scope", { product: productOf(l.productId).name })),
        h("ul", { class: "plain-list" }, p.lines.map((x) => h("li", null, t("pause.line", { alias: x }))), p.installations.map((i) => h("li", null, t("pause.copy", { alias: i.alias }), " ", i.version ? versionText(i.version) : h("span", { class: "quiet" }, t("inst.version.unknown"))))),
        h("ul", { class: "warnings" }, p.warnings.map((w) => h("li", { class: w.startsWith("held") ? "strong" : null }, t("pause.w." + w, { product: productOf(l.productId).name, list: p.shared.join(", "), hours: l.recheckHours ?? productOf(l.productId).recheckHours })))));
    } catch (error) { if (mine === turn) effect.replaceChildren(h("p", { class: "problem" }, error.message)); } finally { if (mine === turn) effect.removeAttribute("aria-busy"); }
  }
  for (const control of [preset, date, time]) control.addEventListener("change", look);
  look();
  const saved = await dialog(t(changing ? "pause.change" : "pause.do"), [field(t("pause.length"), preset), custom, effect, field(t("pause.note"), note, t("pause.note.help"))], { ok: t(changing ? "pause.change" : "pause.do"), wide: true, onOk: async () => {
    const body = choice();
    if (seen?.key !== JSON.stringify(body)) { await look(); throw new Error(t("pause.look")); }
    return post(`/api/licenses/${l.id}/pause`, { ...body, note: note.value, requestId, pauseId: l.pause?.id ?? null, revision: seen.revision });
  } });
  if (saved) { toast(t("pause.saved", { time: zoned(saved.until) })); app.refresh(); }
}

export async function resume(l) {
  if (!(await confirm(t("resume.do"), t("resume.ask", { product: productOf(l.productId).name }), t("resume.do"), { danger: false }))) return;
  await post(`/api/licenses/${l.id}/resume`, { pauseId: l.pause.id }); toast(t("resume.done")); app.refresh();
}
export async function revokeLicense(l) {
  if (!(await confirm(t("licenses.revoke"), t(!app.private ? "licenses.revoke.ask" : productOf(l.productId).held ? "licenses.revoke.held" : "licenses.revoke.ask.private", { alias: licenseName(l), product: productOf(l.productId).name }), t("licenses.revoke")))) return;
  await post(`/api/licenses/${l.id}/revoke`); toast(t("licenses.revoked")); app.refresh();
}
export const pauseButtons = (l) => (l.status === "paused" ? [button(t("resume.do"), () => resume(l), { kind: "primary" }), button(t("pause.change"), () => pauseDialog(l))] : l.status === "active" && button(t("pause.do"), () => pauseDialog(l)));

// Four separate facts. None of them is allowed to stand in for another.
function standing(l) {
  const o = l.outside, tone = { removed: "ok", listed: "ok", waiting: "warn", held: "warn", failed: "bad", no_lines: "off" }[o.state];
  return h("div", { class: "three four" },
    section(t("stand.wanted"), h("p", { class: "headline" }, licenseBadge(l)), h("p", null, l.pause ? t("stand.wanted.paused", { time: zoned(l.pause.until) }) : tp("stand.wanted." + l.status))),
    section(t("stand.list"), h("p", { class: "headline" }, badge(tone, t("stand.list." + (o.state === "waiting" ? o.wanted : o.state)))), h("p", null, t(`stand.list.${o.state}.help`)), o.at ? h("p", { class: "quiet" }, t("stand.list.at", { time: exact(o.at) })) : o.state !== "no_lines" && h("p", { class: "quiet" }, t("stand.list.never"))),
    section(t("stand.check"), h("p", { class: "headline" }, o.nextCheckBy ? (Date.parse(o.nextCheckBy) > Date.now() ? t("stand.check.by", { time: dateTime(o.nextCheckBy) }) : t("stand.check.past")) : t("inst.version.unknown")), h("p", null, t("stand.check.help"))),
    section(t("stand.client"), h("p", { class: "headline" }, badge("off", t("inst.version.unknown"))), h("p", null, t("stand.client.help"))));
}

export default async function license([id]) {
  const l = await get("/api/licenses/" + encodeURIComponent(id)), product = productOf(l.productId);
  if (l.pause) app.later(Math.min(60000, Math.max(1000, Date.parse(l.pause.until) - Date.now() + 500)));
  else if (["waiting", "failed"].includes(l.outside.state)) app.later(5000);
  return h("div", null, link("#/licenses", tp("nav.licenses"), "crumb"),
    h("div", { class: "head" }, h("div", null, h("h1", null, licenseName(l)), h("p", { class: "sub" }, link("#/products/" + product.id, product.name), " ", licenseBadge(l))),
      h("div", { class: "row-actions" }, adminOnly(pauseButtons(l), ["active", "paused"].includes(l.status) && button(t("licenses.revoke"), () => revokeLicense(l))))),
    l.pause && h("div", { class: "notice" }, h("b", null, t("pause.banner", { time: zoned(l.pause.until) })), h("p", null, t("pause.banner.help", { when: ago(l.pause.until) })), l.pause.note && h("p", null, t("pause.reason", { note: l.pause.note }))),
    standing(l),
    facts([[t("licenses.holder"), holderLink(l.person)], [t("license.expires"), l.expiresAt ? zoned(l.expiresAt) : t("license.expires.never")], [t("license.id"), h("code", null, l.id)], [t("upd.policy.short"), link("#/policies/license/" + l.id, t("license.policy"))]]),
    section(t("nav.installations"), h("p", { class: "quiet" }, t("license.copies.help")), l.installations.length ? installationTable(l.installations, { holder: false }) : empty(t("license.copies.none"))),
    app.private && ["active", "paused"].includes(l.status) && section(t("ind.title"), h("p", null, t(l.individual ? "ind.on" : "ind.off")), l.status === "active" && adminOnly(button(t(l.individual ? "ind.stop" : "ind.start"), async () => { if (await confirm(t(l.individual ? "ind.stop" : "ind.start"), t(l.individual ? "ind.stop.ask" : "ind.start.ask"), t(l.individual ? "ind.stop" : "ind.start"), { danger: !!l.individual })) { await post(`/api/licenses/${l.id}/individual`, { individual: !l.individual, revision: l.revision }); toast(t("saved")); app.refresh(); } }))),
    section(t("license.lines"), h("p", { class: "quiet" }, t("license.lines.help")), l.machines.length ? table([{ label: t("licenses.alias"), cell: (m) => h("b", null, m.alias) }, { label: t(app.private ? "license.hash" : "licenses.fingerprint"), cell: (m) => machineId(m.fingerprint) }], l.machines) : empty(t("license.lines.none"))),
    section(t("license.history"), l.history.length ? h("ul", { class: "log" }, l.history.map((e) => h("li", null, sentence(e, true), " ", h("small", null, t("act.by", { actor: actorName(e.actor), when: dateTime(e.at) }))))) : empty(t("license.history.none"))));
}
export const actorName = (id) => (id === "system" ? t("act.system") : app.operators.find((o) => o.id === id)?.name ?? id);
