import { h } from "../dom.js";
import { t, day, plural } from "../i18n.js";
import { ApiError, get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, dateInput, dialog, empty, field, instHref, isAdmin, isDay, kindBadge, link, productOf, select, table, tabs, toast, tp, versionText } from "../ui.js";

const BUILTIN = { channel: "stable", max_version: "none", pause: "none", notices: 1, manual_search: 1 };

export function fieldValue(name, value) {
  if (name === "channel") return t("value.channel." + value);
  if (name === "max_version") return value === "none" ? t("value.max.none") : value;
  if (name === "pause") return ["none", "indefinite"].includes(value) ? t("value.pause." + value) : t("value.pause.until", { date: day(value) });
  return t(value ? "value.on" : "value.off");
}

// Configured and in effect are different things until a client reads these permissions.
function effect(c, product, control) {
  if (c.enforcement === "server") return control ? t("cap.effect.server") : [t(c.allowed ? "value.allowed" : "value.blocked"), h("small", null, t("cap.effect.server"))];
  if (control) return product.compatibleSince ? t("cap.effect.mixed", { version: product.compatibleSince }) : t("cap.effect.none");
  if (c.applied) return [t(c.allowed ? "value.allowed" : "value.blocked"), h("small", null, t("cap.effect.client"))];
  return [t("cap.effect.default"), h("small", null, t("cap.effect.none"))];
}

export function capabilityTable(list, product, control) {
  return table([
    { label: t("cap.name"), cell: (c) => h("b", null, t("cap." + c.id)) },
    { label: t("cap.state"), cell: (c) => (control ? control(c) : [badge(c.allowed ? "ok" : "off", t(c.allowed ? "value.allowed" : "value.blocked")), h("small", null, t("origin." + c.origin))]) },
    { label: t("cap.effect"), cell: (c) => effect(c, product, control) },
    { label: t("cap.when"), cell: (c) => t("cap.when." + c.applyWhen) },
  ], list);
}

// Levels above the one being edited, nearest first.
function parents(controls, scope, productId) {
  const row = (s, id) => controls.policies.find((p) => p.scope === s && p.scope_id === id);
  return [scope === "license" && ["product", row("product", productId)], scope !== "global" && ["global", row("global", "")]].filter((x) => x && x[1]);
}

function updatesForm(controls, scope, scopeId, product) {
  const own = controls.policies.find((p) => p.scope === scope && p.scope_id === (scopeId ?? "")) ?? {};
  const above = parents(controls, scope, product?.id);
  const versions = product ? [...product.versions].sort((a, b) => b.localeCompare(a, "en", { numeric: true })) : [];
  const inherited = (name) => { const hit = above.find(([, r]) => r[name] !== null); return { value: hit ? hit[1][name] : BUILTIN[name], origin: hit ? hit[0] : "builtin" }; };
  const isDate = /^\d{4}-/.test(own.pause ?? "");
  const pick = (name, options, value) => {
    const up = inherited(name);
    return select([["", t("pol.inherit", { value: fieldValue(name, up.value), origin: t("origin." + up.origin) })], ...options], value);
  };
  const text = (v) => (v === null || v === undefined ? "" : String(v));
  const channel = pick("channel", ["stable", "prerelease"].map((v) => [v, fieldValue("channel", v)]), text(own.channel));
  const max = product && pick("max_version", [["none", t("value.max.none")], ...versions.map((v) => [v, v])], text(own.max_version));
  const until = dateInput(isDate ? own.pause : ""), untilField = field(t("pol.date"), until);
  const pause = pick("pause", [["none", t("value.pause.none")], ["indefinite", t("value.pause.indefinite")], ["date", t("value.pause.pick")]], isDate ? "date" : text(own.pause));
  const showDate = () => { untilField.hidden = pause.value !== "date"; }; pause.addEventListener("change", showDate); showDate();
  const flag = (name) => pick(name, [["1", t("value.on")], ["0", t("value.off")]], text(own[name]));
  const notices = flag("notices"), search = flag("manual_search");
  const excludedAbove = above.flatMap(([origin, r]) => (r.excluded ?? []).map((v) => [v, origin]));
  const boxes = versions.map((v) => {
    const up = excludedAbove.find(([x]) => x === v);
    const input = h("input", { type: "checkbox", value: v, checked: !!up || (own.excluded ?? []).includes(v), disabled: !!up });
    return { input, own: !up, node: h("label", { class: "check" }, input, h("span", { class: "version" }, v), up && h("small", null, t("pol.excluded.inherited", { origin: t("origin." + up[1]) }))) };
  });
  const values = () => ({
    channel: channel.value || null, max_version: (max && max.value) || null, pause: pause.value === "date" ? until.value.trim() || "?" : pause.value || null,
    notices: notices.value === "" ? null : Number(notices.value), manual_search: search.value === "" ? null : Number(search.value),
    excluded: boxes.filter((b) => b.own && b.input.checked).map((b) => b.input.value),
  });
  async function review(draft) {
    const body = { scope, scopeId, values: draft }, effect = await post("/api/policies/preview", body);
    if (!effect.changed) return toast(t("error.nothing_changed"));
    const outcome = (o) => (o.offer ? t(o.notices === false ? "out.quiet" : "out.offer", { version: o.offer }) : t(o.known === false ? "out.unknown" : "out.none"));
    const list = (rows, after) => table([
      { label: t("inst.alias"), cell: (r) => [r.alias, h("small", null, [productOf(r.productId).name, r.holder?.name].filter(Boolean).join(", "))] }, { label: t("inst.version"), cell: (r) => versionText(r.version) },
      { label: t("pol.today"), cell: (r) => outcome(r.today) }, { label: after, cell: (r) => h("b", null, outcome(r.after)) },
      { label: t("pol.reason"), cell: (r) => t("upd.result." + r.after.reason, { version: r.after.offer }) },
    ], rows);
    const of = (group) => effect.rows.filter((r) => r.group === group), now = of("applies"), later = of("migration"), same = of("unchanged"), n = effect.counts;
    const saved = await dialog(t("pol.review.title"), [
      h("p", { class: "counts" }, h("b", null, plural("pol.count.applies", n.applies)), " · ", h("b", null, plural("pol.count.migration", n.migration)), " · ", plural("pol.count.unchanged", n.unchanged)),
      now.length > 0 && [h("h3", null, t("pol.group.applies")), list(now, t("pol.after"))],
      later.length > 0 && [h("h3", null, t("pol.group.migration")), h("p", { class: "quiet" }, t("pol.group.migration.help")), list(later, t("pol.hypothetical"))],
      same.length > 0 && h("details", null, h("summary", null, t("pol.group.unchanged", { n: same.length })), list(same, t("pol.hypothetical"))),
      app.catalog.mode === "public" && h("p", { class: "hint" }, tp("upd.projection")), h("p", { class: "hint" }, t(app.private ? "pol.recorded" : "pol.simulated"))], { ok: t(app.private ? "pol.save.private" : "pol.save"), wide: true, onOk: () => post("/api/policies", { ...body, revision: effect.revision }) });
    if (saved) { toast(t(app.private ? "pol.saved.private" : "pol.saved", n), { undo: saved.auditId }); app.refresh(); }
  }
  const inherit = { channel: null, max_version: null, pause: null, notices: null, manual_search: null, excluded: [] };
  return h("form", { class: "policy", novalidate: true, onsubmit: (e) => { e.preventDefault(); if (pause.value === "date" && !isDay(until.value.trim())) { toast(t("error.bad_date"), { bad: true }); return until.focus(); } review(values()).catch((error) => toast(error.message, { bad: true })); } },
    h("fieldset", { disabled: !isAdmin() }, field(t("field.channel"), channel), max ? field(t("field.max_version"), max) : h("p", { class: "quiet" }, t("pol.version.global")),
      versions.length > 0 && h("div", { class: "field", role: "group", "aria-label": t("field.excluded") }, h("span", { class: "label" }, t("field.excluded")), h("div", { class: "checks" }, boxes.map((b) => b.node)), h("small", null, t("pol.excluded.help"))),
      field(t("field.pause"), pause), untilField, field(t("field.notices"), notices), field(t("field.manual_search"), search)),
    adminOnly(h("div", { class: "actions" }, scope !== "global" && Object.keys(own).length > 0 && button(t("pol.reset"), () => review(inherit)), h("button", { type: "submit", class: "primary" }, t("pol.review")))));
}

function functionsForm(controls, scope, scopeId, product) {
  if (scope === "global") return empty(t("cap.global"));
  const list = controls.capabilities[product.id];
  if (!list.length) return empty(t("cap.none"));
  const rule = (s, id, cap) => controls.rules.find((r) => r.scope === s && r.scope_id === id && r.product_id === product.id && r.capability_id === cap);
  return [h("p", { class: "lead" }, t("cap.note")), capabilityTable(list.map((c) => ({ id: c.id, enforcement: c.enforcement, applyWhen: c.apply_when, def: !!c.default_allowed })), product, (c) => {
    const own = rule(scope, scopeId, c.id), up = scope === "license" ? rule("product", product.id, c.id) : null, base = up ? !!up.allowed : c.def;
    const control = select([["", t("cap.inherit", { value: t(base ? "value.allowed" : "value.blocked").toLowerCase() })], ["1", t("cap.allow")], ["0", t("cap.block")]], own ? String(own.allowed) : "", async () => {
      try { const { auditId } = await post("/api/capabilities", { scope, scopeId, capabilityId: c.id, allowed: control.value === "" ? null : control.value === "1" }); toast(t("cap.saved"), { undo: auditId }); }
      catch (error) { toast(error.message, { bad: true }); }
      app.refresh();
    });
    control.id = "cap-" + c.id; control.disabled = !isAdmin(); control.setAttribute("aria-label", t("cap." + c.id));
    return control;
  })];
}

export default async function policies([scope = "global", scopeId, tab]) {
  if (scope === "global") tab = scopeId;
  const [controls, licensing] = await Promise.all([get("/api/controls"), get("/api/licensing")]);
  const license = scope === "license" ? licensing.licenses.find((l) => l.id === scopeId) : null;
  const product = scope === "global" ? null : productOf(license?.productId ?? scopeId);
  if ((scope !== "global" && !product) || (scope === "license" && !license)) throw new ApiError("not_found", {}, 404);
  const functions = tab === "features" && !app.private, base = "#/policies/" + [scope, scope !== "global" && scopeId].filter(Boolean).join("/"), tail = functions ? "/features" : "";
  const customized = (l) => controls.policies.some((p) => p.scope === "license" && p.scope_id === l.id) || controls.rules.some((r) => r.scope === "license" && r.scope_id === l.id);
  const name = (l) => (l.machines[0]?.alias ?? l.copies?.[0]?.alias ?? l.id) + (l.person ? `, ${l.person.name}` : "");
  const picker = select([["", t("pol.license.choose")], ...app.products.flatMap((p) => licensing.licenses.filter((l) => l.productId === p.id && ["active", "paused"].includes(l.status)).map((l) => [l.id, `${p.name}: ${name(l)}${customized(l) ? ` (${t("pol.custom")})` : ""}`]))], scope === "license" ? scopeId : "", (e) => { if (e.target.value) location.hash = `#/policies/license/${e.target.value}${tail}`; });
  picker.id = "pol-license";
  const item = (s, id, label) => h("a", { href: "#/policies/" + [s, id].filter(Boolean).join("/") + tail, "aria-current": s === scope && (s === "global" || id === scopeId) ? "true" : null }, label);
  return h("div", null, h("h1", null, t("pol.title")), h("div", { class: "policy-layout" },
    h("nav", { class: "scopes", "aria-label": t("pol.scope") }, item("global", "", t("pol.global")), app.products.map((p) => item("product", p.id, p.name)), field(t("pol.license.pick"), picker)),
    h("div", null, h("h2", null, scope === "global" ? t("pol.global") : scope === "product" ? product.name : name(license)),
      h("p", { class: "quiet" }, scope === "global" ? t("pol.global.help") : product.compatibleSince ? t("product.compat", { version: product.compatibleSince }) : t("product.compat.none")),
      product && h("p", null, h("b", null, t("pol.offer")), " ", product.feeds.map((f, n) => { const r = product.releases.find((x) => x.version === f.offered && x.line === f.line); return [n > 0 && ", ", product.lines.length > 1 && t("product.line." + f.line) + " ", versionText(f.offered), r?.kind === "prerelease" && [" ", kindBadge(r.kind)]]; })),
      license && h("p", null, product.name, ": ", license.machines.map((m, n) => [n > 0 && ", ", m.installationId ? link(instHref(m.installationId), m.alias) : m.alias])),
      !app.private && tabs([["updates", t("pol.tab.updates"), base], ["functions", t("pol.tab.functions"), base + "/features"]], functions ? "functions" : "updates"),
      functions ? functionsForm(controls, scope, scopeId, product) : updatesForm(controls, scope, scopeId, product))));
}
