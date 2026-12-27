import { t, has } from "./i18n.js";

// The build for GitHub Pages writes the address of the private API here. The demo has none and talks to itself.
const API = document.querySelector('meta[name="ff-api"]')?.content ?? "";
export const isPrivate = !!API, environment = document.querySelector('meta[name="ff-env"]')?.content ?? null;
// Only in the memory of this page: every Pages site of one owner shares its browser storage.
let token = null;

export class ApiError extends Error {
  constructor(code, params, status) { super(has("error." + code) ? t("error." + code, params) : t("error.internal")); this.code = code; this.status = status; }
}

async function call(method, path, body) {
  let response;
  try {
    response = await fetch(API + path, { method, credentials: isPrivate ? "omit" : "same-origin", headers: { ...(method === "POST" ? { "Content-Type": "application/json" } : {}), ...(isPrivate ? token && { Authorization: "Bearer " + token } : method === "POST" && { "X-FF-Console": "1" }) }, body: body && JSON.stringify(body) });
  } catch { throw new ApiError(isPrivate ? "unreachable" : "offline"); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.code ?? "internal", data.params, response.status);
  return data;
}
export const get = (path) => call("GET", path);
export const post = (path, body = {}) => call("POST", path, body);

// ---- sign-in with GitHub, private panel only ----
const KEY = "ff-sign-in", url64 = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function signIn() {
  const verifier = url64(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = url64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  sessionStorage.setItem(KEY, JSON.stringify({ verifier, back: location.hash })); // useless without the code that comes back
  location.assign(API + "/auth/start?challenge=" + challenge);
}
// Coming back from GitHub. Returns an error code, or null.
export async function finishSignIn() {
  const answer = /^#(code|error)=([\w-]+)$/.exec(location.hash); if (!answer) return null;
  const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "{}"); sessionStorage.removeItem(KEY);
  history.replaceState(null, "", location.pathname + (saved.back || "")); // the code does not stay in the address or the history
  if (answer[1] === "error") return answer[2];
  try { token = (await post("/auth/session", { code: answer[2], verifier: saved.verifier })).token; return null; } catch (error) { return error.code; }
}
export async function signOut() { try { await post("/auth/sign-out"); } finally { token = null; location.replace(location.pathname); } }
