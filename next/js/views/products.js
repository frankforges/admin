import { h } from "../dom.js";
import { t, day, dateTime, ago } from "../i18n.js";
import { ApiError, get, post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, confirm, empty, instHref, intentBadge, kindBadge, link, offerCell, productOf, publishLine, reportedVersion, section, table, toast, tp, versionRail, versionText, watchPublish, when } from "../ui.js";

const heading = (p) => [p.name, p.fictional ? [" ", badge("off", t("products.fictional"))] : null];
const small = (...x) => h("small", null, x);

function catalogPanel(state) {
  const open = state.mode === "public", readings = state.products.flatMap((p) => p.readings.map((r) => ({ ...r, product: productOf(p.id).name })));
  const none = open && !readings.some((r) => r.readAt), trouble = readings.some((r) => r.error);
  // The private server reads one address per request, so none of them takes too long.
  const readAll = async () => {
    const { products } = await get("/api/catalog"), all = products.flatMap((p) => p.readings.map((r) => post("/api/catalog/refresh", { reading: r.id }).then(() => null, (error) => error)));
    const errors = (await Promise.all(all)).filter(Boolean); if (errors.length && errors.length === all.length) throw errors[0];
  };
  const change = async (mode) => {
    if (mode === "public" && !(await confirm(t("cat.turnOn"), tp("cat.ask"), t("cat.turnOn"), { danger: false }))) return;
    await post("/api/catalog/mode", app.private ? { mode, read: false } : { mode }); if (app.private && mode === "public") await readAll().catch((error) => { if (error.code !== "refresh_wait") throw error; });
    toast(tp(mode === "public" ? "cat.on" : "cat.off")); await app.reload();
  };
  const refresh = async () => {
    await (app.private ? readAll() : post("/api/catalog/refresh")); await app.reload();
    const after = await get("/api/catalog"), bad = after.products.some((p) => p.readings.some((r) => r.error));
    toast(t(bad ? "cat.partial" : "cat.refreshed"), { bad });
  };
  const why = (r) => (r.error.code === "rate_limited" && r.error.params.resetAt ? t("cat.e.rate_limited.until", { time: dateTime(r.error.params.resetAt) }) : t("cat.e." + r.error.code, r.error.params));
  return h("section", { class: "catalog-source", "aria-label": t("cat.title") },
    h("div", { class: "head" }, h("div", null, h("h2", null, t("cat.title"), " ", badge(open ? "ok" : "off", tp(open ? "cat.public" : "cat.demo"))), h("p", null, open ? tp("cat.public.help") : tp("cat.demo.help", { date: day(state.recordedOn) }))),
      h("div", { class: "row-actions" }, adminOnly(open ? [button(t("cat.refresh"), refresh, { kind: "primary" }), button(tp("cat.turnOff"), () => change("demo"))] : button(t("cat.turnOn"), () => change("public"), { kind: "primary" })))),
    none ? h("p", { class: "hint" }, t("cat.none")) : trouble && h("p", { class: "hint" }, t("cat.partial")),
    open && h("details", { open: trouble }, h("summary", null, t("cat.readings")), table([
      { label: t("cat.r.what"), cell: (r) => [h("b", null, r.product), small(t("cat.kind." + r.kind, { file: r.file }))] },
      { label: t("cat.r.address"), cell: (r) => r.urls.map((u) => h("code", { class: "address" }, u)) },
      { label: t("cat.r.state"), cell: (r) => [badge({ ok: "ok", kept: "warn", failed: "bad", unread: "off" }[r.state], t("cat.state." + r.state)), r.triedAt && small(dateTime(r.triedAt)), r.error && small(why(r))] },
      { label: t("cat.r.read"), cell: (r) => (r.readAt ? [dateTime(r.readAt), small(ago(r.readAt)), r.old && badge("warn", t("cat.old"))] : t("cat.never")) },
    ], readings)));
}

// Where an offered version comes from and how far to trust it. Signature, age and stability never merge.
function reliability(c, l, state) {
  if (c.source === "invented") return [badge("off", t("cat.offer.sample"))];
  const o = l.offer, read = o.readAt && small(h("time", { datetime: o.readAt, title: dateTime(o.readAt) }, t("cat.offer.readAt", { when: ago(o.readAt) })));
  // A failed attempt never sits next to "verified": it says which older reading is on screen.
  if (o.error && l.offered) return [badge("warn", t("cat.offer.kept")), small(t("cat.offer.kept.help", { when: dateTime(o.readAt) })), o.state === "mismatch" && small(t("cat.check." + o.check))];
  const tone = { verified: "ok", signed: "warn", mismatch: "bad", unread: "warn", recorded: "off" }[o.state];
  return [badge(tone, t("cat.offer." + o.state)), small(o.state === "mismatch" ? t("cat.check." + o.check) : t(`cat.offer.${o.state}.help`, { date: day(state.recordedOn) })), read,
    o.readAt && Date.now() - Date.parse(o.readAt) > 86400000 && badge("warn", t("cat.old"))];
}
const kindOf = (c, l) => l.offeredKind ?? (c.versions.find((v) => v.version === l.offered)?.publication === "withdrawn" ? "withdrawn" : "unlisted");

// The first thing to read: what is offered today, one row per line.
export function offersToday(state, products = app.products) {
  const rows = products.flatMap((p) => { const c = state.products.find((x) => x.id === p.id); return c.lines.map((l) => ({ p, c, l })); });
  return table([
    { label: t("offer.product"), cell: ({ p, l }) => [link("#/products/" + p.id, p.name), p.fictional && [" ", badge("off", t("products.fictional"))], p.lines.length > 1 && small(t("product.line." + l.line))] },
    { label: t("offer.version"), cell: ({ c, l }) => [l.offered ? [h("b", null, versionText(l.offered)), " ", kindBadge(kindOf(c, l))] : t("cat.noOffer"), small(t("offer.file", { file: l.file }))] },
    { label: t("offer.source"), cell: ({ c, l }) => reliability(c, l, state) },
    { label: t("offer.assessment"), cell: ({ l }) => (l.assessment ? [t("ver.a." + l.assessment.status), small(t("ver.a.asOf", { text: t(`ver.a.${l.assessment.status}.help`), date: day(l.assessment.asOf) }))] : h("span", { class: "quiet" }, t("offer.assessment.none"))) },
  ], rows, { rowClass: ({ c, l }) => (l.offered && kindOf(c, l) !== "stable" ? "attention" : null) });
}

// One row per version line: what is published, what is offered and what a sample installation runs.
function lineTable(state, p) {
  const c = state.products.find((x) => x.id === p.id), none = () => h("span", { class: "quiet" }, t("cat.noneInLine"));
  const dated = (r) => (r ? [versionText(r.version), small(day(r.publishedAt.slice(0, 10)))] : c.read ? none() : badge("warn", t("cat.offer.unread")));
  return [table([
    p.lines.length > 1 && { label: t("product.line"), cell: (l) => h("b", null, t("product.line." + l.line)) },
    { label: t("cat.stable"), cell: (l) => dated(l.latestStable) }, { label: t("cat.pre"), cell: (l) => dated(l.latestPrerelease) }, { label: t("cat.latest"), cell: (l) => dated(l.githubLatest) },
    { label: t("ver.offer"), cell: (l) => [versionText(l.offered), " ", reliability(c, l, state), small(l.file)] },
    { label: t("cat.min"), cell: (l) => [versionText(l.min), small(!l.minVerified ? t("cat.min.local", { date: day(l.minAsOf) }) : t("cat.min.sample"))] },
    { label: tp("cat.observed"), cell: (l) => (l.observed ? [versionText(l.observed.version), small(link(instHref(l.observed.id), l.observed.alias), ", ", ago(l.observed.at))] : t("ver.running.none")) },
  ].filter(Boolean), c.lines, { labelAll: true }),
  c.latestUnlisted && h("p", { class: "hint" }, t("cat.latestUnlisted", { tag: c.latestUnlisted })), c.unrecognized.length > 0 && h("p", { class: "hint" }, t("cat.unrecognized", { list: c.unrecognized.join(", ") }))];
}

const versionTable = (c) => table([
  { label: t("ver.version"), cell: (v) => versionText(v.version) },
  { label: t("ver.publication"), cell: (v) => [t("ver.pub." + v.publication), v.latest && [", ", t("rail.latest")], v.publishedAt && v.publication !== "withdrawn" && small(day(v.publishedAt.slice(0, 10))), v.lastListedAt && small(t("ver.pub.withdrawn.help", { when: dateTime(v.lastListedAt) }))] },
  { label: t("ver.offer"), cell: (v) => (v.offered ? h("b", null, t("ver.offered")) : h("span", { class: "quiet" }, t("ver.notOffered"))) },
  { label: tp("ver.running"), cell: (v) => (v.running.length ? v.running.map((i, n) => [n > 0 && ", ", link(instHref(i.id), v.running.some((o) => o !== i && o.alias === i.alias) && i.holder ? `${i.alias} (${i.holder.name})` : i.alias)]) : h("span", { class: "quiet" }, t("ver.running.none"))) },
  c.versions.some((v) => v.assessment) && { label: t("ver.assessment"), cell: (v) => v.assessment && [t("ver.a." + v.assessment.status), small(t("ver.a.asOf", { text: t(`ver.a.${v.assessment.status}.help`), date: day(v.assessment.asOf) }))] },
].filter(Boolean), c.versions);

export async function productList() {
  const [{ installations }, state] = await Promise.all([get("/api/installations"), get("/api/catalog")]);
  return h("div", null, h("h1", null, t("products.title")), section(t("home.offers"), h("p", { class: "quiet" }, t("home.offers.note")), offersToday(state)), catalogPanel(state), app.products.map((p) => h("section", { class: "block" },
    h("div", { class: "head" }, h("div", null, h("h2", null, heading(p)), h("p", { class: "quiet" }, p.summary)), link("#/products/" + p.id, t("products.open"), "button")),
    versionRail(p, installations), h("details", null, h("summary", null, t("product.details")), lineTable(state, p)))));
}

export async function productDetail([id]) {
  const p = productOf(id);
  if (!p) throw new ApiError("not_found", {}, 404);
  const [{ installations }, licensing, state] = await Promise.all([get("/api/installations"), get("/api/licensing"), get("/api/catalog")]);
  watchPublish({ [p.id]: licensing.publish[p.id] });
  const mine = installations.filter((i) => i.productId === p.id && !i.removed);
  const urgency = { mandatory: 0, available: 1, unknown: 2, none: 3 };
  const copies = table([
    { label: t("inst.alias"), cell: (i) => [link(instHref(i.id, "updates"), i.alias), small(i.holder?.name ?? t("noHolder"))] },
    { label: t("upd.reported"), cell: (i) => [reportedVersion(i), i.versions.lastContact && small(t("inst.lastContact"), " ", when(i.versions.lastContact.at))] },
    { label: t("upd.offer"), cell: offerCell },
    { label: t("upd.policy"), cell: (i) => [intentBadge(i), small(t("upd.result." + i.evaluation.reason, { version: i.evaluation.offer }))] },
  ], mine.toSorted((a, b) => urgency[a.update.state] - urgency[b.update.state]));
  const mineState = state.products.find((x) => x.id === p.id);
  const job = licensing.publish[p.id];
  return h("div", null, link("#/products", t("nav.products"), "crumb"), h("h1", null, heading(p)), h("p", { class: "lead" }, p.summary),
    section(t("home.offers"), offersToday(state, [p]), h("p", { class: "quiet" }, p.compatibleSince ? t("product.compat", { version: p.compatibleSince }) : t("product.compat.none"))),
    section(t("product.versions"), versionRail(p, installations),
      h("details", null, h("summary", null, t("product.details")), lineTable(state, p)),
      h("details", null, h("summary", null, t("ver.title")), h("p", { class: "quiet" }, t("ver.help")), versionTable(mineState))),
    section(tp("product.installations"), h("p", { class: "quiet" }, t("product.installations.help")), mine.length ? copies : empty(t("product.installations.none"))),
    !app.private && section(t("product.publish"), h("p", null, publishLine(job)),
      job && h("details", null, h("summary", null, t("product.publish.see")), job.files.map((f) => [h("h3", null, f.name), h("pre", { tabindex: "0" }, f.text)])),
      adminOnly(button(t("product.publish.now"), async () => { await post("/api/publish/" + p.id); toast(t("publish.queued")); app.refresh(); }))));
}
