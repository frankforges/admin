import { h } from "./dom.js";
import { t, has, ago, dateTime } from "./i18n.js";
import { post } from "./api.js";
import { app } from "./state.js";

// The private panel has fewer sections: a link to one it lacks is plain text there.
const reachable = (href) => !app.private || /^#\/(products|licenses?|installations|positions|policies|activity)\b/.test(href);
export const link = (href, text, cls) => (reachable(href) ? h("a", { href, class: cls }, text) : h("span", null, text));
export const instHref = (id, tab) => "#/installations/" + id + (tab ? "/" + tab : "");
export const productOf = (id) => app.products.find((p) => p.id === id);
export const when = (value) => (value ? h("time", { datetime: value, title: dateTime(value) }, ago(value)) : unconfirmed());
export const unconfirmed = () => h("span", { class: "quiet" }, t("unconfirmed"));
export const isAdmin = () => app.operator.role === "admin";

// Status = shape + word, never colour alone.
const TONES = { active: "ok", recent: "ok", published: "ok", true: "ok", below_min: "bad", revoked: "bad", failed: "bad", stale: "warn", unlinked: "warn", paused: "warn", expired: "bad", unconfirmed: "off" };
export const badge = (tone, text) => h("span", { class: "badge " + tone }, text);
// The same fact said for the demo or for the private server, when the two differ.
export const tp = (key, params) => t(app.private && has(key + ".private") ? key + ".private" : key, params);
export const licenseBadge = (l) => badge(TONES[l.status], t("license." + l.status));
export const accessBadge = (i) => (i.removed ? badge("off", t("removed." + i.removed)) : badge(TONES[i.access], tp("access." + i.access)));
export const freshBadge = (i) => badge(TONES[i.freshness], t("fresh." + i.freshness));
export const versionText = (v) => (v ? h("span", { class: "version" }, v) : unconfirmed());
export const holderLink = (p) => (p ? link("#/people/" + p.id, p.name) : h("span", { class: "quiet" }, t("noHolder")));

// The version a copy last reported; its channel comes from the catalog and is said only when listed.
export const reportedVersion = (i) => (i.versions.observed ? [versionText(i.versions.observed.version), " ", i.channel ? i.channel === "prerelease" && kindBadge(i.channel) : badge("off", t("inst.channel.unknown"))] : unknownVersion());
export const unknownVersion = () => h("span", { class: "quiet" }, t("inst.version.unknown"));

// What the copy is offered now, and by whom. Never that it showed or installed anything.
export const kindBadge = (kind) => kind && badge(kind === "stable" ? "off" : "warn", t("cat.kind." + kind));
export function offerCell(i) {
  const u = i.update;
  if (u.state === "removed" || !u.offered) return [badge(u.state === "mandatory" ? "bad" : "off", t("update." + u.state))];
  return [versionText(u.offered), " ", u.state === "mandatory" && [badge("bad", t("update.mandatory")), " "], u.kind === "prerelease" && kindBadge(u.kind), h("small", null, u.by === "policy" ? t("update.byPolicy") : t("update.byFile", { file: u.file }))];
}
const INTENT = { applied: "ok", pending: "warn", same: "off", unknown: "off", not_applicable: "off" };
export const intentBadge = (i) => badge(INTENT[i.intent], t("intent." + i.intent));

// Machine IDs are masked everywhere; the full value appears only when someone asks for it.
export const mask = (id) => (id ? id.slice(0, 4) + "…" + id.slice(-4) : "");
export function machineId(id) {
  if (!id) return unconfirmed();
  const code = h("code", null, mask(id));
  const toggle = h("button", { type: "button", class: "plain small", "aria-expanded": "false", "aria-label": t("id.show.label", { id: mask(id) }), onclick: () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open)); code.textContent = open ? id : mask(id);
    toggle.textContent = t(open ? "id.hide" : "id.show"); toggle.setAttribute("aria-label", t(open ? "id.hide.label" : "id.show.label", { id: mask(id) }));
  } }, t("id.show"));
  return h("span", { class: "machine-id" }, code, " ", toggle);
}

// Stays focusable while it works, so focus returns here when a dialog it opened closes.
export function button(text, onclick, { kind = "", disabled = false } = {}) {
  let busy = false;
  return h("button", { type: "button", class: kind, disabled, onclick: async (e) => {
    if (busy) return;
    const target = e.currentTarget;
    busy = true; target.setAttribute("aria-busy", "true");
    try { await onclick(e); } catch (error) { toast(error.message, { bad: true }); } finally { busy = false; target.removeAttribute("aria-busy"); }
  } }, text);
}
export const adminOnly = (...nodes) => (isAdmin() ? nodes : []);

export function toast(text, { bad = false, undo = null } = {}) {
  const box = h("div", { class: "toast" + (bad ? " bad" : "") }, h("span", null, text));
  const close = () => box.remove();
  if (undo) box.append(button(t("undo"), async () => { await post(`/api/changes/${undo}/undo`); close(); toast(t(app.private ? "pol.undone.private" : "pol.undone")); app.refresh(); }));
  box.append(h("button", { type: "button", class: "plain", "aria-label": t("close"), onclick: close }, "✕"));
  document.getElementById("toasts").replaceChildren(box); // one at a time, so they never pile up over the page
  setTimeout(close, undo ? 15000 : 7000);
}

// columns: [{label, cell(row), cls}]. On narrow screens each row becomes a labelled block.
export function table(columns, rows, { caption, rowClass, labelAll = false } = {}) {
  return h("div", { class: "table-wrap" }, h("table", null,
    caption && h("caption", { class: "sr" }, caption),
    h("thead", null, h("tr", null, columns.map((c) => h("th", { scope: "col", class: c.cls }, c.label)))),
    h("tbody", null, rows.map((row) => h("tr", { class: rowClass?.(row) }, columns.map((c, i) => h("td", { "data-label": i || labelAll ? c.label : null, class: c.cls }, h("div", null, c.cell(row)))))))));
}
export const empty = (text, ...actions) => h("div", { class: "empty" }, h("p", null, text), actions);
export const section = (title, ...body) => h("section", { class: "block" }, h("h2", null, title), body);
export const facts = (pairs) => h("dl", { class: "facts" }, pairs.filter(Boolean).map(([k, v]) => h("div", null, h("dt", null, k), h("dd", null, v))));
export const tabs = (items, active) => h("nav", { class: "tabs", "aria-label": t("nav.tabs") }, items.map(([id, label, href]) => h("a", { href, "aria-current": id === active ? "page" : null }, label)));

let fieldId = 0;
export function field(label, control, help) {
  const id = (control.id ||= "f" + ++fieldId);
  if (help) control.setAttribute("aria-describedby", id + "-h");
  return h("div", { class: "field" }, h("label", { for: id }, label), control, help && h("small", { id: id + "-h" }, help));
}
export const select = (options, value, onchange) => h("select", { onchange }, options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)));

// Resolves true/false, or with the result of onOk when it is given.
export function dialog(title, body, { ok = t("save"), danger = false, onOk = async () => true, wide = false } = {}) {
  return new Promise((resolve) => {
    const problem = h("p", { class: "problem", role: "alert" });
    const accept = h("button", { type: "submit", class: danger ? "danger" : "primary" }, ok);
    const box = h("dialog", { class: wide ? "wide" : "", "aria-label": title }, h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); accept.disabled = true; problem.textContent = "";
      try { const value = await onOk(); done(value ?? true); } catch (error) { problem.textContent = error.message; } finally { accept.disabled = false; }
    } }, h("h2", null, title), body, problem,
      h("div", { class: "actions" }, h("button", { type: "button", onclick: () => done(false) }, t("cancel")), accept)));
    const done = (value) => { box.close(); box.remove(); resolve(value); };
    box.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
    document.body.append(box);
    box.showModal();
  });
}
export const confirm = (title, text, ok, { danger = true } = {}) => dialog(title, h("p", null, text), { ok, danger });

// Plain text on purpose: the native date control follows the language of the browser.
export const dateInput = (value = "") => h("input", { type: "text", inputmode: "numeric", autocomplete: "off", maxlength: 10, placeholder: t("date.format"), value });
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().startsWith(v);

// Filters live in the address, so Back and reload keep them.
export function filterBar(fields, params, keys) {
  const active = keys.some((k) => params[k]);
  return h("div", { class: "filters" }, fields, active && h("button", { type: "button", class: "plain", onclick: () => app.setParams({}) }, t("clear")));
}

// The version track: every release of a line in order, what each marker points at, and which
// installations sit on it. A version stays on the track while somebody runs it, listed or not.
// compact (Home) keeps only the versions somebody runs or is offered.
export function versionRail(product, installations, { compact = false } = {}) {
  const tracks = product.lines.map((line) => {
    const releases = product.releases.filter((r) => r.line === line), gone = (product.withdrawn ?? []).filter((r) => r.line === line);
    const feed = product.feeds.find((f) => f.line === line);
    const here = installations.filter((i) => i.productId === product.id && !i.removed && i.versions.observed && i.line === line);
    const versions = [...new Set([...releases, ...gone].map((r) => r.version).concat(here.map((i) => i.versions.observed.version)))]
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const below = (v) => feed.minVerified && v.localeCompare(feed.min, "en", { numeric: true }) < 0;
    const stops = versions.map((v) => {
      const r = releases.find((x) => x.version === v), sitting = here.filter((i) => i.versions.observed.version === v);
      if (compact && !sitting.length && v !== feed.offered) return null;
      const mark = (on, key, strong) => on && h(strong ? "b" : "span", null, t(key));
      return h("li", { class: "stop" + (v === feed.offered ? " offered" : "") + (below(v) ? " below" : "") + (r?.announced === false ? " manual" : "") + (r ? "" : " absent") },
        h("span", { class: "version" }, v),
        h("span", { class: "marks" }, [mark(v === feed.offered, "rail.offered", true), mark(r?.kind === "prerelease", "rail.pre"), mark(r?.latest, "rail.latest"), mark(v === feed.min, feed.minVerified ? "rail.min" : "rail.min.unverified"),
          mark(r?.announced === false && r.kind === "stable", "rail.manual"), mark(!r, gone.some((x) => x.version === v) ? "rail.withdrawn" : "rail.unlisted")]),
        h("span", { class: "sitting" }, sitting.map((i) => link(instHref(i.id), i.holder && here.some((o) => o !== i && o.alias === i.alias) ? `${i.alias}, ${i.holder.name}` : i.alias, "chip" + (i.freshness === "stale" ? " stale" : "")))));
    }).filter(Boolean);
    return [product.lines.length > 1 && h("h3", null, t("product.line." + line), !feed.offered && [" ", badge("warn", t("rail.unread"))]), !feed.offered && product.lines.length === 1 && h("p", null, badge("warn", t("rail.unread"))),
      stops.length > 0 && h("ol", { "aria-label": t("rail.label", { product: product.name }) }, stops)];
  });
  return h("div", { class: "rail" + (compact ? " compact" : "") }, tracks);
}

export const publishLine = (p) => {
  if (!p) return unconfirmed();
  const tone = { queued: "warn", running: "warn", published: "ok", failed: "bad" }[p.state];
  return h("span", { class: "publish" }, badge(tone, t("publish." + p.state)), " ", when(p.at));
};
// After a change the simulated workflow takes a few seconds; refresh until it settles.
export function watchPublish(states) {
  if (Object.values(states).some((p) => ["queued", "running"].includes(p?.state))) app.later(1500);
}
