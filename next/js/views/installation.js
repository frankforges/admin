import { h } from "../dom.js";
import { t, ago, date, dateTime, day } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { accessBadge, adminOnly, badge, button, confirm, dialog, empty, facts, field, freshBadge, holderLink, instHref, intentBadge, isAdmin, kindBadge, link, machineId, productOf, reportedVersion, section, select, table, tabs, toast, tp, unconfirmed, versionText, when } from "../ui.js";
import { installationTable } from "./installations.js";
import { capabilityTable, fieldValue } from "./policies.js";
import { licenseHref } from "./license.js";
import { devicePanel } from "./device.js";
import { eraseButton, positionsView } from "./positions.js";
import { privateActions } from "./private.js";

function summary(i, product) {
  const v = i.versions;
  const split = i.licensePerson && i.machinePerson && i.licensePerson.id !== i.machinePerson.id;
  return [
    i.linkState === "pending" && !i.removed && h("div", { class: "notice warn" }, h("b", null, t("inst.pending")), h("p", null, tp(i.suggestion ? "inst.pending.match" : "inst.pending.none")),
      i.suggestion && adminOnly(button(t("inst.link"), async () => {
        const replace = i.suggestion.previousId && h("input", { type: "checkbox", checked: true });
        const done = await dialog(t("inst.link"), [h("p", null, t("inst.pending.match")), replace && h("label", { class: "check" }, replace, t("inst.link.replace", { alias: i.suggestion.previousAlias }))],
          { ok: t("inst.link"), onOk: () => post(`/api/installations/${i.id}/link`, { licenseId: i.suggestion.licenseId, replaces: replace?.checked ? i.suggestion.previousId : null }) });
        if (done) { toast(t("inst.linked")); app.refresh(); }
      }, { kind: "primary" }))),
    i.pause && h("div", { class: "notice" }, h("b", null, t("pause.banner", { time: t("pause.zoned", { time: dateTime(i.pause.until) }) })), h("p", null, link(licenseHref(i.licenseId), t("license.open")))),
    i.sameAlias.length > 0 && h("p", { class: "hint" }, t("inst.sameAlias", { alias: i.alias }), " ", i.sameAlias.map((o, n) => [n > 0 && ", ", link(instHref(o.id), `${productOf(o.productId).name}, ${o.holder?.name ?? t("noHolder")}`)])),
    facts([
      [t("inst.version"), reportedVersion(i)], [t("inst.lastContact"), when(v.lastContact?.at)],
      [t("inst.holder"), [holderLink(i.holder), split && h("small", null, t("inst.holder.split", { license: i.licensePerson.name, machine: i.machinePerson.name })), !app.private && adminOnly(" ", button(t("licenses.assign"), () => app.demo.assignHolder({ licenseId: i.licenseId, licensePerson: i.licensePerson, machineId: i.machine?.id, machinePerson: i.machinePerson }), { kind: "plain" }))]],
      [t("inst.license"), i.licenseId ? link(licenseHref(i.licenseId), i.licenseId) : unconfirmed()],
      !app.private && [t("inst.machine"), machineId(i.machine?.fingerprint)],
      [t("inst.created"), date(i.createdAt)],
    ]),
    ["unlisted", "withdrawn"].includes(i.listing) && h("p", { class: "hint" }, t("inst.listing." + i.listing, { version: v.observed.version })),
    i.sameMachine.length > 0 && section(t("inst.sameMachine"), installationTable(i.sameMachine)),
    i.sameLicense.length > 0 && section(t("inst.sameLicense"), installationTable(i.sameLicense)),
    !app.private && section(t("inst.incidents"), product.telemetry === "none" ? h("p", null, t("inst.incidents.noTelemetry"))
      : i.incidents.length ? [h("p", { class: "quiet" }, t("inst.incidents.help")), h("ul", { class: "plain-list" }, i.incidents.map((g) => h("li", null, link("#/health", g.title), ", ", when(g.last))))] : h("p", null, t("inst.incidents.none"))),
    h("details", null, h("summary", null, t("inst.log")), i.events.length ? table([
      { label: t("inst.v.source"), cell: (e) => tp("source." + e.source) }, { label: t("inst.v.version"), cell: (e) => versionText(e.version) }, { label: t("inst.v.at"), cell: (e) => dateTime(e.at) },
    ], i.events) : empty(t("inst.log.none"))),
  ];
}

function updates(i, product) {
  const e = i.evaluation, u = i.update, seen = i.versions.observed, version = seen?.version;
  const yes = (on, text) => badge(on ? "ok" : "off", text ?? t(on ? "yes" : "no"));
  const offer = u.state === "removed" ? t("upd.offer.removed") : u.by === "policy" ? t(u.offered ? "upd.offer.policy" : "upd.offer.policy.none", { version: u.offered })
    : u.offered ? t("upd.offer.manifest", { file: u.file, version: u.offered }) : u.state === "unknown" ? t("upd.result." + u.reason) : t("upd.offer.none", { file: u.file });
  const min = i.minimum, policyHelp = { applied: "upd.applied.help", pending: "upd.pending.help", same: "upd.same.help", unknown: "upd.unknown.help", not_applicable: "upd.na.help" }[i.intent];
  return [
    app.catalog.mode === "public" && !product.fictional && h("p", { class: "hint" }, tp("upd.projection")),
    h("div", { class: "three" },
      section(t("upd.offer"), h("p", { class: "headline" }, u.offered && u.state !== "removed" ? [versionText(u.offered), " ", kindBadge(u.kind)] : t("update." + u.state)), h("p", null, offer), u.offered && u.state !== "removed" && h("p", { class: "quiet" }, t("upd.offer.unseen"))),
      section(t("upd.reported"), h("p", { class: "headline" }, reportedVersion(i)), h("p", null, seen ? t("upd.reported.help", { when: ago(i.versions.lastContact.at) }) : t("upd.reported.none"))),
      section(t("upd.policy"), h("p", { class: "headline" }, intentBadge(i)), h("p", null, t("upd.result." + e.reason, { version: e.offer })), h("p", { class: "quiet" }, t(policyHelp)),
        e.manualOnly && h("p", { class: "hint" }, t("upd.manualOnly", { version: e.manualOnly })), e.runningExcluded && h("p", { class: "hint" }, t("upd.excluded.running", { version })))),
    facts([
      [t("upd.minimum"), [min.state === "below" ? badge("bad", t("update.mandatory")) : min.state === "below_unverified" ? badge("off", t("unconfirmed")) : null, h("small", null, t("minimum." + (min.state === "met" && !min.verified ? "met.unverified" : min.state), { version: min.version, date: min.asOf && day(min.asOf) }))]],
      [t("upd.license"), [i.removed || i.access !== "below_min" ? accessBadge(i) : yes(true, tp("access.active")), h("small", null, t("upd.license.help"))]],
      [t("upd.download"), [yes(i.listing === "listed", t(i.listing === "listed" ? "upd.download.yes" : i.listing === "unlisted" || i.listing === "withdrawn" ? "upd.download.no" : "unconfirmed")), h("small", null, t("upd.download.help"))]]]),
    section(t("upd.effective"), table([
      { label: t("field.name"), cell: (r) => t("field." + r[0]) }, { label: t("field.value"), cell: (r) => r[1] }, { label: t("field.origin"), cell: (r) => t("origin." + r[2]) },
    ], [...["channel", "max_version", "pause", "notices", "manual_search"].map((f) => [f, fieldValue(f, i.policy[f].value), i.policy[f].origin]), ...i.policy.excluded.map((x) => ["excluded", versionText(x.version), x.origin])]),
    i.licenseId && adminOnly(link("#/policies/license/" + i.licenseId, t("upd.edit"), "button"))),
  ];
}

function functions(i, product) {
  return [h("p", { class: "lead" }, t("cap.note")), i.capabilities.length ? capabilityTable(i.capabilities, product) : empty(t("cap.none")), i.licenseId && adminOnly(link(`#/policies/license/${i.licenseId}/features`, t("upd.edit"), "button"))];
}

export default async function installation([id, tab = "summary"], params) {
  const i = await get("/api/installations/" + encodeURIComponent(id)), x = app.private ? await get(`/api/installations/${encodeURIComponent(id)}/extra`) : null, product = productOf(i.productId);
  const items = [["summary", t("inst.tab.summary"), instHref(id)], ["updates", t("inst.tab.updates"), instHref(id, "updates")], !app.private && ["features", t("inst.tab.functions"), instHref(id, "features")],
    app.private && isAdmin() && ["positions", t("pos.title"), instHref(id, "positions")], product.modules.includes("operations") && ["operations", t("inst.tab.operations"), instHref(id, "operations")], isAdmin() && !app.private && ["simulator", t("inst.tab.simulator"), instHref(id, "simulator")]].filter(Boolean);
  const body = { ...(x && { summary: (...a) => [devicePanel(i, x), summary(...a)], positions: async () => [...await positionsView([{ id: i.id, name: i.alias }], params), h("div", { class: "row-actions block" }, eraseButton(i))] }), updates: updates, features: functions, simulator: app.demo?.simulator, operations: app.demo && ((x) => app.demo.operations(x, params)) }[tab] ?? (x ? (...a) => [devicePanel(i, x), summary(...a)] : summary);
  return h("div", null, link("#/installations", t("nav.installations"), "crumb"),
    h("div", { class: "head" }, h("div", null, h("h1", null, x ? x.license?.alias ?? x.short : i.alias), h("p", { class: "sub" }, x && (x.license || x.nickname) && h("span", null, [x.license && x.short, x.nickname].filter(Boolean).join(", ")), link("#/products/" + product.id, product.name), " ", versionText(i.versions.observed?.version), " ", accessBadge(i), " ", !i.removed && freshBadge(i))),
      h("div", { class: "row-actions" }, app.private ? privateActions(i, x) : adminOnly(
        button(t("inst.rename"), async () => { const input = h("input", { value: i.alias, maxlength: 60 }); if (await dialog(t("inst.rename"), field(t("licenses.alias"), input, t("inst.alias.help")), { onOk: () => post(`/api/installations/${id}/rename`, { alias: input.value }) })) { toast(t("inst.renamed")); app.refresh(); } }),
        i.removed === "archived" ? button(t("inst.restore"), async () => { await post(`/api/installations/${id}/restore`); toast(t("inst.restored")); app.refresh(); })
          : !i.removedAt && button(t("inst.archive"), async () => { if (await confirm(t("inst.archive"), t("inst.archive.ask"), t("inst.archive"))) { await post(`/api/installations/${id}/archive`); toast(t("inst.archived")); app.refresh(); } })))),
    tabs(items, tab), await body(i, product));
}
