import { h } from "./dom.js";
import { t, day } from "./i18n.js";
import { environment, finishSignIn, get, isPrivate, post, signIn, signOut } from "./api.js";
import { app } from "./state.js";
import { button, confirm, empty, instHref, isAdmin, toast, tp } from "./ui.js";
import { productList, productDetail } from "./views/products.js";
import license from "./views/license.js";
import { privateLicenses } from "./views/private.js";
import inventory from "./views/inventory.js";
import installations from "./views/installations.js";
import positions from "./views/positions.js";
import { readRequests } from "./views/requests.js";
import installation from "./views/installation.js";
import policies from "./views/policies.js";
import activity from "./views/activity.js";

// The demo has more sections, a search box and simulators. The site for GitHub Pages is built without them.
const demo = isPrivate ? null : await import("./demo.js"); app.demo = demo;

const NAV = [["home", "home"], ["products", "products"], ["licenses", "licenses"], ["installations", "installations"], ["positions", "positions"], ["policies", "policies"], ["health", "health"], ["activity", "activity"]];
const ROUTES = {
  ...demo?.routes, products: (a, p) => (a[0] ? productDetail(a, p) : productList(a, p)), licenses: (a, p) => (app.private ? privateLicenses(a, p) : demo.routes.licenses(a, p)), license: license,
  installations: (a, p) => (app.private && [undefined, "managed"].includes(a[0]) ? inventory(a, p) : a[0] ? installation(a, p) : installations(a, p)), positions: positions, policies: policies, activity: activity,
};
const PRIVATE = ["products", "licenses", "installations", "positions", "policies", "activity"];
const shown = (name, boot) => (boot.private ? PRIVATE.includes(name) && (name !== "positions" || boot.operator.role === "admin") : name !== "positions");
const main = h("main", { id: "main", tabindex: "-1" });
let turn = 0, timer = null, shownPath = null;

function where() {
  const [path, query] = (location.hash.replace(/^#\/?/, "") || "home").split("?");
  let [name, ...args] = path.split("/").map(decodeURIComponent);
  if (app.private && ![...PRIVATE, "license"].includes(name)) [name, args] = ["installations", []];
  return { path, name, args, params: Object.fromEntries(new URLSearchParams(query)) };
}

async function render() {
  const mine = ++turn, { path, name, args, params } = where(), moved = path !== shownPath;
  clearTimeout(timer);
  for (const a of document.querySelectorAll("#nav a")) {
    const own = a.dataset.name === name || (a.dataset.name === "licenses" && ["people", "license"].includes(name));
    if (own) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  const waiting = setTimeout(() => { if (mine === turn && moved) main.replaceChildren(h("p", { class: "loading", role: "status" }, t("loading"))); }, 250);
  let content;
  try { content = await (ROUTES[name] ?? demo?.routes.home ?? installations)(args, params); }
  catch (error) {
    if (!error.code) console.error(error);
    if (app.private && error.status === 401) return door("no_identity"); // the session ended
    content = h("div", { class: "failure", role: "alert" }, h("h1", null, t("error.title")), h("p", null, error.message), error.status !== 404 && button(t("retry"), () => render(), { kind: "primary" }));
  }
  clearTimeout(waiting);
  if (mine !== turn) return; // another navigation won
  const y = scrollY, focused = document.activeElement?.id, inside = main.contains(document.activeElement) && document.activeElement !== main;
  main.replaceChildren(content);
  document.title = (main.querySelector("h1")?.textContent ?? t("app.name")) + " | " + t("app.name");
  if (moved) { shownPath = path; scrollTo(0, 0); if (document.body.dataset.ready) main.focus({ preventScroll: true }); }
  else { scrollTo(0, y); const back = focused && document.getElementById(focused); if (back) back.focus({ preventScroll: true }); else if (inside && !document.activeElement?.closest("dialog, #toasts")) main.focus({ preventScroll: true }); }
  document.body.dataset.ready = "1";
}

// The private panel shows nothing before signing in, and never inside another page.
function door(problem) {
  document.getElementById("root").replaceChildren(h("main", { class: "locked" }, h("h1", null, t("app.name")), problem && h("p", { class: "hint", role: "alert" }, t("error." + problem)), h("p", null, t("door.text")), environment === "staging" && h("p", null, t("door.staging")),
    h("div", { class: "row-actions" }, button(t("door.signIn"), signIn, { kind: "primary" }))));
  document.title = t("app.name");
}

async function start() {
  const root = document.getElementById("root");
  let boot;
  if (isPrivate) {
    if (window.top !== window.self) return;
    const problem = await finishSignIn();
    try { boot = await get("/api/bootstrap"); } catch (error) { return door(problem ?? (error.code === "no_identity" ? null : error.code)); }
  } else
  try { boot = await get("/api/bootstrap"); }
  catch (error) { root.replaceChildren(h("div", { class: "locked" }, h("h1", null, t("app.name")), empty(error.message, button(t("retry"), start, { kind: "primary" })))); return; }
  app.private = !!boot.private;
  const strip = h("div", { class: "strip" });
  const describe = (b) => {
    Object.assign(app, { products: b.products, catalog: b.catalog, private: !!b.private });
    if (app.private) return strip.replaceChildren(h("p", null, h("strong", null, t(b.environment === "staging" ? "strip.staging" : "strip.private")), " ", h("span", null, t(b.catalog.problem ? "strip.public.problem" : b.catalog.mode === "public" ? "strip.private.public" : "strip.private.note", { date: day(b.catalog.recordedOn) }))), h("span", { class: "strip-tools" }, h("a", { href: "#/products" }, t("strip.catalog")), button(t("strip.signOut"), signOut, { kind: "plain" })));
    const open = b.catalog.mode === "public";
    strip.classList.toggle("public", open);
    strip.replaceChildren(h("p", null, h("strong", null, t(open ? "strip.public" : "strip.demo")), " ", h("span", null, t(b.catalog.problem ? "strip.public.problem" : open ? "strip.public.note" : "strip.demo.note", { date: day(b.catalog.recordedOn) }))), h("span", { class: "strip-tools" }, h("a", { href: "#/products" }, t("strip.catalog")), demo?.demoTools()));
  };
  Object.assign(app, { async reload() { describe(await get("/api/bootstrap")); await render(); }, operator: boot.operator, operators: boot.operators, refresh: render,
    later(ms) { clearTimeout(timer); timer = setTimeout(() => { if (!document.querySelector("dialog[open]")) render(); else app.later(ms); }, ms); },
    setParams(params) { const clean = Object.entries(params).filter(([, v]) => v); location.hash = "#/" + where().path + (clean.length ? "?" + new URLSearchParams(clean) : ""); } });
  const nav = h("nav", { id: "nav", "aria-label": t("nav.label") }, NAV.filter(([name]) => shown(name, boot)).map(([name, key]) => h("a", { href: "#/" + name, "data-name": name }, tp("nav." + key))));
  const toggle = h("button", { type: "button", class: "menu-toggle", "aria-expanded": "false", "aria-controls": "nav", onclick: () => open(nav.dataset.open !== "1") }, t("nav.menu"));
  const open = (yes) => { nav.dataset.open = yes ? "1" : ""; toggle.setAttribute("aria-expanded", String(yes)); };
  root.replaceChildren(
    h("a", { class: "skip", href: "#main", onclick: (e) => { e.preventDefault(); main.focus(); } }, t("nav.skip")),
    strip,
    h("header", { class: "top" }, h("a", { class: "brand", href: boot.private ? "#/installations" : "#/home" }, t("app.name")), toggle, demo?.searchBox(), h("span", { class: "who" }, app.operator.name, boot.private && ` (${t("role." + app.operator.role)})`)),
    h("div", { class: "shell" }, nav, main));
  describe(boot);
  addEventListener("hashchange", () => { open(false); render(); });
  nav.addEventListener("keydown", (e) => { if (e.key === "Escape" && nav.dataset.open === "1") { open(false); toggle.focus(); } });
  await render();
  if (app.private) readRequests().catch(() => {}); // only for the number in the menu
}
start();
