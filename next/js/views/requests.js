// Activation requests: pending, hidden and answered. Hiding only moves a request away from here; it answers nobody.
import { h } from "../dom.js";
import { t, ago, dateTime } from "../i18n.js";
import { get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, confirm, empty, instHref, licenseBadge, link, productOf, tabs, toast } from "../ui.js";
import { licenseHref } from "./license.js";

const count = (q, status) => q.requests.filter((r) => r.status === status).length;
export const showCount = (q) => { const a = document.querySelector('#nav a[data-name="licenses"]'); if (a) { a.querySelector(".count")?.remove(); const n = count(q, "pending"); if (n) a.append(h("span", { class: "count", "aria-label": t("req.count", { n }) }, String(n))); } };
export const licenseTabs = (q, active) => tabs([["licenses", t("licenses.tab.licenses"), "#/licenses"], ["requests", `${t("req.tab")} (${count(q, "pending")})`, "#/licenses/requests"], ["hidden", `${t("req.hidden")} (${count(q, "hidden")})`, "#/licenses/hidden"], ["answered", t("req.answered"), "#/licenses/answered"]], active);

export function requestsView(q, tab) {
  const send = async (r, what, done) => { const reply = await post(`/api/requests/${r.id}/${what}`); toast(t(done)); if (what === "approve") location.hash = licenseHref(reply.licenseId); else app.refresh(); };
  const list = q.requests.filter((r) => (tab === "requests" ? r.status === "pending" : tab === "hidden" ? r.status === "hidden" : ["approved", "rejected"].includes(r.status)));
  const paused = (r) => r.before.some((b) => b.state === "paused"), open = tab !== "answered";
  return [tab === "hidden" && h("p", { class: "lead" }, t("req.hidden.help")), q.near && open && h("p", { class: "hint" }, t("req.near", { open: q.open, max: q.max })),
    list.length ? h("ul", { class: "rows" }, list.map((r) => h("li", { class: tab === "requests" ? "tone-warn" : null },
      h("div", null, h("p", { class: "row-title" }, h("b", null, r.name), ", ", productOf(r.productId).name, " ", !open && badge(r.status === "approved" ? "ok" : "bad", t("req." + r.status))), h("p", null, t("req.meta", { when: ago(r.createdAt), date: dateTime(r.createdAt), version: r.version || "?" }), r.repeats > 0 && " " + t("req.repeats", { n: r.repeats })), r.note && h("p", { class: "note" }, r.note),
        h("p", null, r.installation ? [t("req.proven"), " ", r.installation.known ? link(instHref(r.installation.id), r.installation.short) : r.installation.short, "."] : t("req.unproven")),
        r.before.length > 0 && h("p", null, t("req.before"), " ", r.before.map((b) => [link(licenseHref(b.licenseId), b.alias), " ", licenseBadge({ status: b.state }), " "])), r.previous?.reason === "revoked" && h("p", null, t("req.previous")), open && paused(r) && h("p", { class: "hint" }, t("req.paused")), !open && r.licenseId && h("p", null, link(licenseHref(r.licenseId), t("license.open")))),
      open && h("div", { class: "row-actions" }, adminOnly(button(t("req.approve"), async () => { if (await confirm(t("req.approve"), t(r.before.some((b) => b.state === "revoked") ? "req.approve.new" : "req.approve.ask", { name: r.name }), t("req.approve"), { danger: false })) await send(r, "approve", "req.approve.done"); }, { kind: "primary" }),
        r.status === "pending" ? button(t("req.hide"), () => send(r, "hide", "req.hide.done")) : button(t("req.restore"), () => send(r, "restore", "req.restore.done")), button(t("req.reject"), async () => { if (await confirm(t("req.reject"), t("req.reject.ask", { name: r.name }), t("req.reject"))) await send(r, "reject", "req.reject.done"); })))))) : empty(t("req.none." + tab))];
}
export const readRequests = async () => { const q = await get("/api/requests"); showCount(q); return q; };
