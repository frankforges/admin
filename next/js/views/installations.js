import { h } from "../dom.js";
import { t } from "../i18n.js";
import { get } from "../api.js";
import { pairingList } from "./private.js";
import { app } from "../state.js";
import { accessBadge, empty, field, filterBar, freshBadge, holderLink, instHref, link, offerCell, productOf, reportedVersion, select, table, tp, when } from "../ui.js";

export const installationTable = (rows, { holder = true } = {}) => table([
  { label: t("inst.alias"), cell: (i) => link(instHref(i.id), i.alias) },
  { label: t("inst.product"), cell: (i) => productOf(i.productId).name },
  holder && { label: t("inst.holder"), cell: (i) => holderLink(i.holder) },
  { label: t("inst.version"), cell: reportedVersion },
  { label: t("inst.offer"), cell: offerCell },
  { label: t("access"), cell: accessBadge },
  { label: t("inst.last"), cell: (i) => (i.versions.lastContact ? [when(i.versions.lastContact.at), i.freshness !== "recent" && [" ", freshBadge(i)]] : freshBadge(i)) },
].filter(Boolean), rows, { rowClass: (i) => (i.removed ? "muted" : null) });

export default async function installations(_, params) {
  const { installations: all } = await get("/api/installations");
  const set = (key) => (e) => app.setParams({ ...params, [key]: e.target.type === "checkbox" ? (e.target.checked ? "1" : "") : e.target.value });
  const q = (params.q ?? "").toLowerCase();
  const rows = all.filter((i) => (!params.product || i.productId === params.product) && (!params.access || i.access === params.access) && (!params.fresh || i.freshness === params.fresh)
    && (!params.holder || !!i.holder === (params.holder === "with")) && (params.removed || !i.removed)
    && (!q || [i.alias, i.holder?.name, i.versions.observed?.version, i.machine?.fingerprint].some((v) => v?.toLowerCase().includes(q))))
    .sort((a, b) => (b.versions.lastContact?.at ?? "").localeCompare(a.versions.lastContact?.at ?? ""));
  const all_ = ["", t("all")];
  const pick = (id, key, options) => { const s = select([all_, ...options], params[key] ?? "", set(key)); s.id = id; return s; };
  return h("div", null, h("h1", null, t("inst.title")), app.private && await pairingList(), app.private && h("h2", { class: "block" }, t("inst.registered")),
    all.length > 0 && filterBar([
      field(t("search.label"), h("input", { type: "search", id: "inst-q", value: params.q ?? "", onchange: set("q") })),
      field(t("inst.filter.product"), pick("inst-p", "product", app.products.map((p) => [p.id, p.name]))),
      field(t("inst.filter.access"), pick("inst-a", "access", ["active", "paused", "expired", "below_min", "revoked", "unlinked"].map((v) => [v, tp("access." + v)]))),
      field(t("inst.filter.fresh"), pick("inst-f", "fresh", ["recent", "stale", "unconfirmed"].map((v) => [v, t("fresh." + v)]))),
      field(t("inst.filter.holder"), pick("inst-h", "holder", [["with", t("inst.filter.with")], ["without", t("inst.filter.without")]])),
      h("label", { class: "check" }, h("input", { type: "checkbox", id: "inst-r", checked: !!params.removed, onchange: set("removed") }), t("inst.filter.removed")),
    ], params, ["q", "product", "access", "fresh", "holder", "removed"]),
    rows.length ? installationTable(rows) : empty(t(all.length ? "inst.none" : "inst.empty")));
}
