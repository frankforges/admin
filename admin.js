"use strict";

const OWNER = "frankforges";
const ID_PATTERN = /^[0-9A-Za-z-]{16,64}$/; // same rule as tools/build_licenses.py

const PRODUCTS = {
  "positions-history": {
    name: "Positions History",
    repo: "nt8-positions-history",
    file: "users.txt",
    workflow: "publish-licenses.yml",
    storeKey: "ph-admin-token-v1",  // keep existing key for backwards compat
  },
  "syntrade": {
    name: "Syntrade",
    repo: "nt8-syntrade",
    file: "users.txt",
    workflow: "publish-licenses.yml",
    storeKey: "syntrade-admin-token-v1",
  },
};

// Per-product runtime state, keyed by product slug.
const state = {};
for (const slug of Object.keys(PRODUCTS)) {
  state[slug] = { token: null, fileSha: null, lines: [], requests: [], watchTimer: null };
}

let activeProduct = "positions-history";

const $ = (id) => document.getElementById(id);

function product() { return PRODUCTS[activeProduct]; }
function st() { return state[activeProduct]; }

// ---- token storage ----------------------------------------------------------------------
const bytesToB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function storeToken(plain, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)));
  localStorage.setItem(product().storeKey, JSON.stringify({ salt: bytesToB64(salt), iv: bytesToB64(iv), ct: bytesToB64(ct) }));
}

async function readToken(password) {
  const saved = JSON.parse(localStorage.getItem(product().storeKey));
  const key = await deriveKey(password, b64ToBytes(saved.salt));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(saved.iv) }, key, b64ToBytes(saved.ct));
  return new TextDecoder().decode(plain); // a wrong password makes decrypt throw
}

function hasStoredToken() {
  try { return !!localStorage.getItem(product().storeKey); } catch { return false; }
}

// ---- GitHub API -------------------------------------------------------------------------
async function api(path, options = {}) {
  const response = await fetch("https://api.github.com" + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + st().token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
  });
  if (response.status === 401) throw new Error("GitHub rejected the token (expired or revoked). Use a different token.");
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error((data && data.message) || "GitHub error " + response.status);
    error.status = response.status;
    throw error;
  }
  return data;
}

const utf8ToB64 = (text) => bytesToB64(new TextEncoder().encode(text));
const b64ToUtf8 = (b64) => new TextDecoder().decode(b64ToBytes(b64.replace(/\s/g, "")));

function parseUser(line) {
  const text = line.trim();
  if (!text || text.startsWith("#")) return null;
  const match = text.match(/^(\S+)\s*(.*)$/);
  return { id: match[1], name: match[2] };
}

async function loadUsers() {
  const p = product();
  const data = await api(`/repos/${OWNER}/${p.repo}/contents/${p.file}`);
  st().fileSha = data.sha;
  st().lines = b64ToUtf8(data.content).replace(/\r/g, "").split("\n");
  renderUsers();
}

async function saveUsers(newLines, message) {
  const p = product();
  const s = st();
  const content = newLines.join("\n").replace(/\n*$/, "\n");
  try {
    const result = await api(`/repos/${OWNER}/${p.repo}/contents/${p.file}`, {
      method: "PUT",
      body: JSON.stringify({ message, content: utf8ToB64(content), sha: s.fileSha }),
    });
    s.fileSha = result.content.sha;
    s.lines = content.split("\n");
    renderUsers();
    watchPublish(Date.now());
  } catch (error) {
    if (error.status === 409 || error.status === 422) {
      await loadUsers(); // users.txt changed elsewhere meanwhile
      throw new Error("The list was changed elsewhere meanwhile. It has been reloaded; please try again.");
    }
    throw error;
  }
}

// ---- UI ---------------------------------------------------------------------------------
function show(view) {
  for (const id of ["setup", "unlock", "app"]) $(id).hidden = id !== view;
  $("lock").hidden = view !== "app";
}

function message(text) { $("msg").textContent = text || ""; }

// Build a set of machine IDs that appear more than once.
function findDuplicateIds(users) {
  const counts = {};
  for (const u of users) {
    const key = u.id.toUpperCase();
    counts[key] = (counts[key] || 0) + 1;
  }
  const dups = new Set();
  for (const [key, count] of Object.entries(counts)) {
    if (count > 1) dups.add(key);
  }
  return dups;
}

function renderUsers() {
  const list = $("users");
  list.replaceChildren();
  const users = st().lines.map(parseUser).filter(Boolean);
  $("empty").hidden = users.length > 0;
  const dups = findDuplicateIds(users);
  for (const user of users) {
    const item = document.createElement("li");
    const id = document.createElement("code");
    id.textContent = user.id;
    if (dups.has(user.id.toUpperCase())) {
      id.classList.add("dup");
      id.textContent = user.id + "  (listed more than once)";
    }
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = user.name || "(no name)";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => removeUser(user));
    item.append(id, name, remove);
    list.append(item);
  }
}

async function busy(button, work) {
  button.disabled = true;
  message("");
  try { await work(); } catch (error) { message(error.message); } finally { button.disabled = false; }
}

async function addUser() {
  const id = $("machineId").value.trim().toUpperCase();
  const name = $("userName").value.trim().replace(/\s+/g, " ");
  if (!ID_PATTERN.test(id)) throw new Error("That doesn't look like a Machine ID (16-64 letters, digits or dashes).");
  if (!name) throw new Error("Add a name or note, so you know later who this is.");
  if (st().lines.map(parseUser).some((u) => u && u.id.toUpperCase() === id)) throw new Error("This Machine ID is already on the list.");
  const kept = st().lines.slice();
  while (kept.length && kept[kept.length - 1].trim() === "") kept.pop();
  await saveUsers([...kept, `${id}  ${name}`], `Add user: ${name}`);
  $("machineId").value = "";
  $("userName").value = "";
}

async function removeUser(user) {
  if (!confirm(`Remove "${user.name || user.id}"?\nThey lose access within about a minute (at their next check).`)) return;
  message("");
  try {
    await saveUsers(st().lines.filter((l) => { const u = parseUser(l); return !(u && u.id.toUpperCase() === user.id.toUpperCase()); }),
      `Remove user: ${user.name || user.id}`);
  } catch (error) { message(error.message); }
}

// ---- activation requests ------------------------------------------------------------------
const REQUEST_LABEL = "activation-request";

function parseRequest(issue) {
  const body = issue.body || "";
  const field = (name) => { const m = body.match(new RegExp("^" + name + ": (.*)$", "m")); return m ? m[1].trim() : ""; };
  const note = body.match(/^Note:\n```\n([\s\S]*?)\n```/m);
  return { issue: issue.number, id: field("Machine ID").toUpperCase(), name: field("Name"), version: field("Version"),
    note: note ? note[1] : "", created: issue.created_at };
}

async function loadRequests() {
  const p = product();
  const issues = await api(`/repos/${OWNER}/${p.repo}/issues?labels=${REQUEST_LABEL}&state=open&per_page=100`);
  st().requests = issues.map(parseRequest);
  renderRequests();
}

function renderRequests() {
  const list = $("requests");
  list.replaceChildren();
  $("noRequests").hidden = st().requests.length > 0;
  $("noRequests").textContent = "No pending requests.";
  for (const request of st().requests) {
    const item = document.createElement("li");
    const id = document.createElement("code");
    id.textContent = request.id;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = `${request.name} · v${request.version} · ${new Date(request.created).toLocaleString()}`;
    const approve = Object.assign(document.createElement("button"), { type: "button", className: "primary", textContent: "Approve" });
    approve.addEventListener("click", (e) => busy(e.target, () => approveRequest(request)));
    const reject = Object.assign(document.createElement("button"), { type: "button", textContent: "Reject" });
    reject.addEventListener("click", (e) => busy(e.target, () => rejectRequest(request)));
    item.append(id, name, approve, reject);
    if (request.note && request.note !== "(none)") {
      const note = Object.assign(document.createElement("div"), { className: "note" });
      note.textContent = request.note;
      item.append(note);
    }
    list.append(item);
  }
}

async function closeRequest(request, comment, reason) {
  const p = product();
  await api(`/repos/${OWNER}/${p.repo}/issues/${request.issue}/comments`, { method: "POST", body: JSON.stringify({ body: comment }) });
  await api(`/repos/${OWNER}/${p.repo}/issues/${request.issue}`, { method: "PATCH", body: JSON.stringify({ state: "closed", state_reason: reason }) });
  st().requests = st().requests.filter((r) => r !== request);
  renderRequests();
}

async function approveRequest(request) {
  if (!ID_PATTERN.test(request.id)) throw new Error("This request has no valid Machine ID; reject it.");
  const name = request.name.replace(/\s+/g, " ") || "(no name)";
  if (!st().lines.map(parseUser).some((u) => u && u.id.toUpperCase() === request.id)) {
    const kept = st().lines.slice();
    while (kept.length && kept[kept.length - 1].trim() === "") kept.pop();
    await saveUsers([...kept, `${request.id}  ${name}`], `Add user: ${name} (request #${request.issue})`);
  }
  await closeRequest(request, "Approved: added to users.txt.", "completed");
}

async function rejectRequest(request) {
  if (!confirm(`Reject the request from "${request.name}"?`)) return;
  await closeRequest(request, "Rejected.", "not_planned");
}

// ---- publish watcher --------------------------------------------------------------------
async function watchPublish(since) {
  const s = st();
  const slug = activeProduct; // capture which product started this watch
  clearTimeout(s.watchTimer);
  const status = $("publish");
  const started = Date.now();
  const p = product();
  const tick = async () => {
    if (activeProduct !== slug) return; // switched away, stop polling
    try {
      const data = await api(`/repos/${OWNER}/${p.repo}/actions/workflows/${p.workflow}/runs?per_page=1`);
      const run = data.workflow_runs[0];
      const isNew = run && (!since || Date.parse(run.created_at) >= since - 15000);
      if (!isNew) {
        status.textContent = "Waiting for publishing to start…";
      } else if (run.status !== "completed") {
        status.textContent = "Publishing…";
      } else {
        const when = new Date(run.updated_at).toLocaleString();
        if (run.conclusion === "success") {
          status.replaceChildren();
          status.append(Object.assign(document.createElement("span"), { className: "ok", textContent: "✓ Published " }),
            since ? "— users can press Check again (allow up to a minute)." : `(${when}).`);
        } else {
          status.replaceChildren();
          const link = Object.assign(document.createElement("a"), { href: run.html_url, target: "_blank", rel: "noopener", textContent: "see the run" });
          status.append(Object.assign(document.createElement("span"), { className: "bad", textContent: "✗ Publishing failed " }),
            `(${when}) — the previous list stays live; `, link, ".");
        }
        return;
      }
    } catch (error) {
      status.textContent = "Couldn't read the publishing status: " + error.message;
      return;
    }
    if (Date.now() - started < 4 * 60 * 1000) s.watchTimer = setTimeout(tick, 4000);
  };
  tick();
}

async function enterApp() {
  await loadUsers();
  show("app");
  watchPublish(0);
  await loadPendingRequests();
  await loadTelemetry();
}

// ---- telemetry ----------------------------------------------------------------------------
// The telemetry Worker (frankforges-telemetry) keeps one issue per problem group (label telemetry)
// and one health summary (label telemetry-health), each with a JSON summary in an HTML comment.
// Details live in the issues themselves.
function summaryOf(body, tag) {
  const m = (body || "").match(new RegExp("<!-- " + tag + ":(\\{.*?\\}) -->"));
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

function ago(iso) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 48 * 60) return Math.round(minutes / 60) + " h ago";
  return Math.round(minutes / 1440) + " days ago";
}

async function loadTelemetry() {
  const p = product();
  const slug = activeProduct;
  const list = $("telemetry");
  list.replaceChildren();
  $("health").textContent = "";
  $("noTelemetry").hidden = true;
  try {
    const [problems, health] = await Promise.all([
      api(`/repos/${OWNER}/${p.repo}/issues?labels=telemetry&state=open&per_page=100`),
      api(`/repos/${OWNER}/${p.repo}/issues?labels=telemetry-health&state=all&per_page=1`),
    ]);
    if (activeProduct !== slug) return;
    const h = health[0] && summaryOf(health[0].body, "telemetry-health");
    if (h) {
      $("health").textContent = `Last 7 days: ${h.sessions} sessions · crash-free ${h.crashFree ?? "—"}% · ` +
        `${h.machines} machines reporting · ${h.groups} problem groups · updated ${ago(h.updated)}`;
    }
    const groups = problems.map((issue) => ({ issue, s: summaryOf(issue.body, "telemetry") })).filter((g) => g.s)
      .sort((a, b) => Date.parse(b.s.lastSeen) - Date.parse(a.s.lastSeen));
    $("noTelemetry").hidden = groups.length > 0;
    for (const { issue, s } of groups) {
      const item = document.createElement("li");
      const count = Object.assign(document.createElement("span"), { className: "count", textContent: s.count + "×" });
      const link = Object.assign(document.createElement("a"), { href: issue.html_url, target: "_blank", rel: "noopener", textContent: s.title });
      const stats = Object.assign(document.createElement("div"), { className: "stats" });
      stats.textContent = `${s.kind} · ${s.machines} machine${s.machines === 1 ? "" : "s"} · v${s.versions.join(", v") || "?"} · last ${ago(s.lastSeen)} · first ${new Date(s.firstSeen).toLocaleDateString()}`;
      item.append(count, link, stats);
      list.append(item);
    }
  } catch (error) {
    $("noTelemetry").hidden = false;
    $("noTelemetry").textContent = "Couldn't load telemetry: " + error.message;
  }
}

// A token made before requests existed has no Issues permission: say so instead of failing.
async function loadPendingRequests() {
  try {
    await loadRequests();
  } catch (error) {
    $("noRequests").hidden = false;
    $("noRequests").textContent = error.status === 403 || error.status === 404
      ? "Can't read requests: give this token Issues: Read and write on github.com, then reload."
      : "Couldn't load requests: " + error.message;
  }
}

// ---- tab switching ----------------------------------------------------------------------
function updateSetupHints() {
  const p = product();
  $("setupLink").href = "https://github.com/settings/personal-access-tokens/new";
  $("setupRepo").textContent = p.repo;
}

function switchProduct(slug, force = false) {
  if (!PRODUCTS[slug] || (slug === activeProduct && !force)) return;

  // Stop polling for the previous product.
  const prev = state[activeProduct];
  clearTimeout(prev.watchTimer);

  activeProduct = slug;
  history.replaceState(null, "", "#" + slug); // bookmarkable: /admin/#syntrade

  // Update tab visuals.
  for (const btn of document.querySelectorAll("#tabs .tab")) {
    btn.classList.toggle("active", btn.dataset.product === slug);
  }

  // Clear transient UI.
  $("users").replaceChildren();
  $("requests").replaceChildren();
  $("telemetry").replaceChildren();
  $("health").textContent = "";
  $("publish").textContent = "";
  message("");

  // Show the right view for this product.
  const s = st();
  if (s.token) {
    // Already unlocked this session — go straight to app.
    enterApp().catch((error) => message(error.message));
  } else if (hasStoredToken()) {
    updateSetupHints();
    show("unlock");
  } else {
    updateSetupHints();
    show("setup");
  }
}

// ---- event listeners --------------------------------------------------------------------
for (const btn of document.querySelectorAll("#tabs .tab")) {
  btn.addEventListener("click", () => switchProduct(btn.dataset.product));
}

$("saveToken").addEventListener("click", (e) => busy(e.target, async () => {
  const value = $("token").value.trim();
  const password = $("newPassword").value;
  if (!value) throw new Error("Paste the token first.");
  if (password.length < 8) throw new Error("Use a password of at least 8 characters.");
  if (password !== $("newPassword2").value) throw new Error("The two passwords don't match.");
  st().token = value;
  await loadUsers(); // proves the token works before storing it
  await storeToken(value, password);
  $("token").value = $("newPassword").value = $("newPassword2").value = "";
  show("app");
  watchPublish(0);
  await loadPendingRequests();
  await loadTelemetry();
}));

$("unlockButton").addEventListener("click", (e) => busy(e.target, async () => {
  try { st().token = await readToken($("password").value); } catch { throw new Error("Wrong password."); }
  $("password").value = "";
  await enterApp();
}));
$("password").addEventListener("keydown", (e) => { if (e.key === "Enter") $("unlockButton").click(); });

$("forget").addEventListener("click", () => {
  if (!confirm("Forget the saved token on this device? You'll need to paste a token again.")) return;
  try { localStorage.removeItem(product().storeKey); } catch { /* storage blocked */ }
  st().token = null;
  message("");
  updateSetupHints();
  show("setup");
});

$("lock").addEventListener("click", () => {
  st().token = null;
  st().lines = [];
  st().requests = [];
  clearTimeout(st().watchTimer);
  $("users").replaceChildren();
  $("requests").replaceChildren();
  $("telemetry").replaceChildren();
  $("health").textContent = "";
  $("publish").textContent = "";
  show("unlock");
});

$("addButton").addEventListener("click", (e) => busy(e.target, addUser));

// ---- init -------------------------------------------------------------------------------
switchProduct(PRODUCTS[location.hash.slice(1)] ? location.hash.slice(1) : activeProduct, true);
