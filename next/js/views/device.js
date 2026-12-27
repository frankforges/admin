// What the private panel adds to the page of one installation: its license, proof, positions and own access.
import { h } from "../dom.js";
import { t, ago, dateTime, exact } from "../i18n.js";
import { post } from "../api.js";
import { app } from "../state.js";
import { adminOnly, badge, button, confirm, dateInput, dialog, facts, field, link, section, select, toast } from "../ui.js";
import { licenseHref } from "./license.js";

const act = async (path, body, done) => { await post(path, body); toast(t(done)); app.refresh(); };
export async function editNickname(id, x) {
  const input = h("input", { value: x.nickname, maxlength: 60, autocomplete: "off" });
  if (await dialog(t("dev.nickname"), field(t("dev.nickname"), input, t("dev.nickname.help")), { onOk: () => post(`/api/installations/${id}/nickname`, { nickname: input.value }) })) { toast(t("saved")); app.refresh(); }
}
async function pause(id, a) {
  const preset = select([["1h", t("pause.1h")], ["24h", t("pause.24h")], ["7d", t("pause.7d")], ["custom", t("pause.custom")]], "24h"), date = dateInput(), time = h("input", { type: "text", inputmode: "numeric", autocomplete: "off", maxlength: 5, placeholder: t("pause.timeFormat") }), custom = h("div", { class: "split", hidden: true }, field(t("pause.date"), date), field(t("pause.time"), time)), requestId = crypto.randomUUID();
  preset.addEventListener("change", () => { custom.hidden = preset.value !== "custom"; });
  const title = t(a.pause ? "dev.pause.change" : "dev.pause"), done = await dialog(title, [h("p", null, t("dev.pause.help")), field(t("pause.length"), preset), custom], { ok: title, onOk: () => post(`/api/installations/${id}/pause`, { ...(preset.value === "custom" ? { date: date.value.trim(), time: time.value.trim() } : { preset: preset.value }), requestId, pauseId: a.pause?.id ?? null }) });
  if (done) { toast(t("dev.pause.saved", { time: t("pause.zoned", { time: dateTime(done.until) }) })); app.refresh(); }
}
const TONE = { published: "ok", waiting: "warn", migration: "warn", whole_license: "off", no_proof: "off" };

export function devicePanel(i, x) {
  const a = x.access, can = a.individual && a.grant && !["migration", "no_proof"].includes(a.state), id = i.id;
  return [
    x.doubt && h("div", { class: "notice" }, h("b", null, t("dev.doubt")), h("p", null, t("dev.doubt.help", { when: dateTime(x.doubt.at) })), adminOnly(button(t("dev.trust"), async () => { if (await confirm(t("dev.trust"), t("dev.trust.ask"), t("dev.trust"), { danger: false })) await act(`/api/installations/${id}/trust`, {}, "saved"); }))),
    x.quarantine && h("div", { class: "notice" }, h("b", null, t("inv.q." + x.quarantine)), h("p", null, t("dev.quarantine.help")), adminOnly(button(t("dev.trust"), () => act(`/api/installations/${id}/trust`, {}, "saved")))),
    facts([[t("dev.nickname"), x.nickname || h("span", { class: "quiet" }, t("none"))],
      [t("licenses.license.one"), x.license ? [link(licenseHref(x.license.id), x.license.alias), h("small", null, t(a.grant ? "dev.proof." + a.grant.proof : "dev.proof.manual"))] : x.match === "suggested" ? [x.suggestions[0].alias, h("small", null, t("dev.match.suggested"))] : [badge(x.match === "ambiguous" ? "warn" : "off", t("inv." + x.match)), h("small", null, x.match === "ambiguous" ? t("dev.match.ambiguous", { names: x.suggestions.map((s) => s.alias).join(", ") }) : t("dev.match.unmatched"))]],
      [t("dev.positions"), [badge({ on: "ok", held: "warn", off: "off" }[x.operations.state], t("dev.ops." + x.operations.state)), h("small", null, t(`dev.ops.${x.operations.state}.help`))]]]),
    a.pause && h("div", { class: "notice" }, h("b", null, t("dev.paused", { time: t("pause.zoned", { time: dateTime(a.pause.until) }) })), h("p", null, t("dev.paused.help", { when: ago(a.pause.until) }))),
    section(t("dev.access"), h("p", { class: "headline" }, badge(TONE[a.state], t("dev.state." + a.state))), h("p", null, a.ended && a.state !== "no_proof" ? t("dev.ended") : t(`dev.state.${a.state}.help`, { version: a.since ?? "" })), a.error && h("p", { class: "problem" }, t("dev.publish.failed")), a.confirmedAt && a.individual && h("p", { class: "quiet" }, t("stand.list.at", { time: exact(a.confirmedAt) })),
      can && h("div", { class: "row-actions" }, adminOnly(button(t(a.pause ? "dev.pause.change" : "dev.pause"), () => pause(id, a)), a.pause && button(t("resume.do"), async () => { if (await confirm(t("resume.do"), t("dev.resume.ask"), t("resume.do"), { danger: false })) await act(`/api/installations/${id}/resume`, { pauseId: a.pause.id }, "dev.resumed"); }, { kind: "primary" }),
        button(t("dev.end"), async () => { if (await confirm(t("dev.end"), t("dev.end.ask"), t("dev.end"))) await act(`/api/installations/${id}/end-access`, {}, "dev.end.done"); })))),
  ];
}
