import { h } from "../dom.js";
import { t, dateTime } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, empty, field, filterBar, instHref, link, productOf, select, toast } from "../ui.js";

export function sentence(e, plain = false) {
  const d = e.detail, scope = ["global", "product", "license"].includes(e.entity) && t("act.scope." + e.entity, { product: productOf(e.productId)?.name });
  const until = d.until && dateTime(d.until);
  const text = t("act." + e.action, { ...d, until, scope, kind: d.kind && t("act.kind." + d.kind), capability: d.capabilityId && t("cap." + d.capabilityId), after: e.action === "capability.changed" ? t("act.cap." + d.after) : d.after });
  const href = e.entity === "license" && !e.action.startsWith("policy") && e.action !== "capability.changed" ? "#/license/" + e.entityId : e.entity === "installation" ? instHref(e.entityId) : e.entity === "person" && e.action === "person.saved" ? "#/people/" + e.entityId
    : e.action.startsWith("policy") ? "#/policies/" + [e.entity, e.entityId].filter(Boolean).join("/") : null;
  return href && !plain ? link(href, text) : text;
}

export default async function activity(_, params) {
  const { entries } = await get("/api/audit");
  const rows = entries.filter((e) => !params.type || e.action.startsWith(params.type + "."));
  const pick = select([["", t("all")], ...["request", "license", "person", "installation", "policy", "capability", "operations"].map((g) => [g, t("act.group." + g)])], params.type ?? "", (e) => app.setParams({ type: e.target.value }));
  pick.id = "act-type";
  const name = (id) => (id === "system" ? t("act.system") : app.operators.find((o) => o.id === id)?.name ?? id);
  return h("div", null, h("h1", null, t("act.title")), filterBar([field(t("act.filter"), pick)], params, ["type"]),
    rows.length ? h("ul", { class: "rows" }, rows.map((e) => h("li", null, h("div", null, sentence(e), h("p", null, t("act.by", { actor: name(e.actor), when: dateTime(e.at) }))),
      h("div", { class: "row-actions" }, e.undoneAt ? badge("off", t("act.undone")) : e.canUndo && adminOnly(button(t("undo"), async () => { await post(`/api/changes/${e.id}/undo`); toast(t(app.private ? "pol.undone.private" : "pol.undone")); app.refresh(); })))))) : empty(t("act.none")));
}
