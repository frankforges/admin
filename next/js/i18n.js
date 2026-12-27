import texts from "../i18n/en.js";

const locale = "en-GB"; // day before month, 24-hour clock; month names keep dates unambiguous
const ZONE = "America/Bogota";

export const has = (key) => key in texts;
export function t(key, params = {}) {
  if (!(key in texts)) { console.warn("Missing text", key); return key; }
  return texts[key].replace(/\{(\w+)\}/g, (_, name) => params[name] ?? "");
}
// Picks key.one or key.many by n.
export const plural = (key, n) => t(key + (n === 1 ? ".one" : ".many"), { n });

const formats = {
  date: new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" }),
  dateTime: new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  exact: new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
};
const format = (kind) => (value) => (value ? formats[kind].format(new Date(value)) : "");
export const date = format("date"), dateTime = format("dateTime"), exact = format("exact");
// Execution times keep the digits that arrived, up to milliseconds.
export const exactMs = (value) => { const f = /\.(\d{1,3})/.exec(value ?? "")?.[1]; return exact(value) + (f && Number(f) ? "." + f.padEnd(3, "0") : ""); };
export const day = (iso) => formats.date.format(new Date(iso + "T12:00:00Z")); // a plain YYYY-MM-DD

const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
export function ago(value) {
  const minutes = Math.round((Date.parse(value) - Date.now()) / 60000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  if (Math.abs(minutes) < 48 * 60) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}
export const price = (n) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: false }).format(n);
