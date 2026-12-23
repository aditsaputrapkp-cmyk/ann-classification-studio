"use strict";

const byId = id => document.getElementById(id);
const tabs = [...document.querySelectorAll("[data-model]")];
const drafts = new Map();
const models = new Map();
const modelRoutes = { cdc: "#cdc-diabetes", bean: "#dry-bean" };
const modelDescriptions = {
  cdc: "Klasifikasi data responden berdasarkan indikator kesehatan dan kebiasaan sehari-hari.",
  bean: "Identifikasi varietas kacang kering dari ukuran, bentuk, dan proporsi bijinya.",
};
let config;
let selected = null;
let fields = [];
let groups = [];
let currentGroup = 0;
let resultVersion = 0;
let predicting = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function api(path, data) {
  let response;
  try {
    response = await fetch(path, data === undefined ? undefined : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof data === "string" ? data : JSON.stringify(data),
    });
  } catch {
    throw new Error("Server lokal tidak merespons. Periksa jendela aplikasi.");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Server mengirim respons yang tidak dapat dibaca. Jalankan ulang aplikasi.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Permintaan tidak berhasil.");
  return result;
}

function updateControls() {
  const model = models.get(selected);
  const spec = config[selected];
  const status = byId("model-status");
  status.className = "notice";
  if (model.error) status.classList.add("error");
  else if (model.data?.demo) status.classList.add("demo");
  status.textContent = model.error || (
    model.busy ? "Memeriksa bobot model…" :
    model.data?.demo ? "Bobot demo aktif. Demo selalu menghasilkan kelas yang sama." :
    model.data?.loaded ? "Bobot siap digunakan." :
    "Unggah bobot JSON untuk mengaktifkan prediksi."
  );
  byId("predict").disabled = !model.data?.loaded || model.busy || predicting;
  byId("predict").textContent = predicting ? "Menghitung…" : "Prediksi";
  const file = byId("model-file");
  file.closest(".file-control").hidden = !spec.allowUpload;
  file.disabled = model.busy || !spec.allowUpload;
  byId("file-hint").textContent = spec.filename;
}

async function refreshModel(kind) {
  const model = models.get(kind);
  if (model.busy) return;
  model.busy = true;
  model.error = "";
  if (kind === selected) updateControls();
  try {
    model.data = await api("/api/model/" + kind);
  } catch (error) {
    model.data = null;
    model.error = error.message;
  } finally {
    model.busy = false;
    if (kind === selected) updateControls();
  }
}

function setFormStatus(text = "", error = false) {
  const status = byId("form-status");
  status.textContent = text;
  status.classList.toggle("error", error);
}

function resetResult() {
  resultVersion++;
  predicting = false;
  byId("scores-wrap").hidden = true;
  byId("result").replaceChildren(
    element("p", "Isi data lalu klik Prediksi untuk melihat kelas dan skor model.", "placeholder"),
  );
  setFormStatus();
  updateInputProgress();
  updateControls();
}

function fieldError(field, message = "") {
  field.error.textContent = message;
  field.error.hidden = !message;
  field.input.setAttribute("aria-invalid", String(Boolean(message)));
}

function makeField(name, index, rule) {
  const wrapper = element("div", undefined, "field");
  const label = element("label", rule.label);
  const input = element(rule.options ? "select" : "input");
  input.id = "feature-" + index;
  input.name = name;
  input.required = true;
  label.htmlFor = input.id;
  let control = input;
  if (rule.options) {
    const placeholder = element("option", "Pilih opsi");
    placeholder.value = "";
    placeholder.disabled = true;
    placeholder.selected = true;
    input.append(placeholder);
    rule.options.forEach((text, optionIndex) => {
      const option = element("option", text);
      option.value = String(optionIndex + rule.min);
      input.append(option);
    });
    control = element("div", undefined, "choice-control");
    control.append(input);
  } else {
    input.type = "text";
    input.inputMode = rule.integer ? "numeric" : "decimal";
    input.placeholder = "Masukkan angka";
    input.autocomplete = "off";
  }
  const error = element("small", undefined, "error");
  error.id = input.id + "-error";
  error.hidden = true;
  const descriptionIds = [error.id];
  wrapper.append(label, control);
  if (rule.hint || selected === "bean") {
    const hint = element("small", rule.hint || name);
    hint.id = input.id + "-hint";
    descriptionIds.push(hint.id);
    wrapper.append(hint);
  }
  wrapper.append(error);
  input.setAttribute("aria-describedby", descriptionIds.join(" "));
  return { wrapper, input, error, rule };
}

function readField(field) {
  const raw = field.input.value.trim();
  const rule = field.rule;
  if (!raw) return { error: rule.options ? "Pilih salah satu opsi." : "Isi nilai ini." };
  const numberText = raw.replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(numberText)) {
    return { error: "Masukkan angka tanpa pemisah ribuan." };
  }
  const value = Number(numberText);
  if (!Number.isFinite(value)) return { error: "Masukkan angka yang valid." };
  const maximum = rule.options ? rule.min + rule.options.length - 1 : rule.max;
  if (value < rule.min || (maximum !== undefined && value > maximum)) {
    return { error: maximum === undefined ? "Nilai minimal " + rule.min + "." : "Gunakan nilai " + rule.min + "–" + maximum + "." };
  }
  if ((rule.options || rule.integer) && !Number.isInteger(value)) return { error: "Masukkan bilangan bulat." };
  return { value };
}

function updateInputProgress() {
  const validFields = new Set(fields.filter(field => !readField(field).error));
  const valid = validFields.size;
  const progress = byId("input-progress");
  progress.max = fields.length;
  progress.value = valid;
  byId("input-count").textContent = `${valid} / ${fields.length} valid`;
  for (const group of groups) {
    const count = group.fields.filter(field => validFields.has(field)).length;
    group.count.textContent = `${count}/${group.fields.length}`;
    group.button.classList.toggle("complete", count === group.fields.length);
  }
  const canAdvance = currentGroup < groups.length - 1 && valid < fields.length;
  byId("next-group").hidden = !canAdvance;
  byId("predict").hidden = canAdvance;
}

function showGroup(index) {
  currentGroup = index;
  groups.forEach((group, position) => {
    group.panel.hidden = position !== index;
    if (position === index) group.button.setAttribute("aria-current", "step");
    else group.button.removeAttribute("aria-current");
  });
  updateInputProgress();
}

function validateFields(items, entries = items.map(readField)) {
  items.forEach((field, index) => fieldError(field, entries[index].error));
  const invalid = items.find((field, index) => entries[index].error);
  if (!invalid) return true;
  showGroup(groups.findIndex(group => group.fields.includes(invalid)));
  setFormStatus("Periksa isian yang ditandai.", true);
  invalid.input.focus();
  return false;
}

function drawFields() {
  const spec = config[selected];
  byId("model-title").textContent = spec.title;
  byId("model-description").textContent = modelDescriptions[selected];
  byId("model-features").textContent = spec.features.length;
  byId("model-classes").textContent = spec.architecture[spec.architecture.length - 1];
  byId("art-cdc").hidden = selected !== "cdc";
  byId("art-bean").hidden = selected !== "bean";
  window.annScene?.setModel(selected);
  byId("form-title").textContent = selected === "cdc" ? "Data responden" : "Pengukuran biji";
  byId("form-description").textContent = selected === "cdc"
    ? "Pilih kategori dan isi nilai asli responden."
    : "Isi pengukuran asli biji. Desimal boleh memakai titik atau koma.";
  byId("architecture").textContent = spec.architecture.join(" → ");
  byId("export-code").textContent = spec.exporter;
  byId("copy-note").textContent = "";
  byId("model-file").value = "";
  tabs.forEach(tab => tab.setAttribute("aria-pressed", String(tab.dataset.model === selected)));
  fields = spec.features.map((name, index) => makeField(name, index, spec.inputs[name]));
  groups = Object.entries(spec.groups).map(([id, title], index) => {
    const panel = element("fieldset");
    panel.id = "input-group-" + id;
    const groupFields = fields.filter(field => field.rule.group === id);
    const grid = element("div", undefined, "field-grid");
    grid.append(...groupFields.map(field => field.wrapper));
    panel.append(element("legend", title), grid);
    const button = element("button");
    button.type = "button";
    button.setAttribute("aria-controls", panel.id);
    const count = element("small");
    button.append(element("span", title), count);
    button.addEventListener("click", () => {
      setFormStatus();
      showGroup(index);
    });
    return { panel, fields: groupFields, button, count };
  });
  byId("input-groups").replaceChildren(...groups.map(group => group.button));
  byId("fields").replaceChildren(...groups.map(group => group.panel));
  drafts.get(selected)?.forEach((value, index) => { fields[index].input.value = value; });
  showGroup(0);
  resetResult();
}

function setValues(values) {
  fields.forEach((field, index) => {
    field.input.value = values ? String(values[index]) : "";
    fieldError(field);
  });
  resetResult();
}

function showResult(prediction) {
  const percent = value => value.toLocaleString("id-ID", { style: "percent", maximumFractionDigits: 2 });
  const label = prediction.classes[prediction.predicted];
  const cdcLabel = label === "1" ? "Prediabetes atau diabetes" : "Tanpa diabetes";
  const probabilities = prediction.probabilities;
  const title = selected === "cdc" ? cdcLabel : label;
  const messages = [element("strong", title, "result-label")];
  const scores = element("ul", undefined, "score-bars");
  scores.setAttribute("aria-label", "Skor model tiap kelas");
  const classOrder = prediction.classes.map((_, index) => index);
  if (selected === "bean") classOrder.sort((a, b) => probabilities[b] - probabilities[a]);
  for (const index of classOrder) {
    const row = element("li", undefined, "score-row");
    const chosen = index === prediction.predicted;
    const name = selected === "cdc" ? "Kelas " + prediction.classes[index] : prediction.classes[index];
    const meter = element("progress", undefined, "result-meter");
    meter.max = 1;
    meter.value = probabilities[index];
    meter.setAttribute("aria-hidden", "true");
    row.classList.toggle("chosen", chosen);
    row.append(element("span", name, "score-name"), meter, element("span", percent(probabilities[index]), "score-value"));
    scores.append(row);
  }
  messages.push(scores);
  if (selected === "cdc") {
    messages.push(element("p", `Ambang kelas 1 ${percent(prediction.threshold)}`, "result-note"));
  }
  if (models.get(selected).data?.demo) {
    messages.push(element("p", "Hasil dari bobot demo.", "result-note"));
  }
  if (prediction.actual !== null) {
    const match = prediction.actual === label ? "Sesuai dengan prediksi." : "Berbeda dari prediksi.";
    messages.push(element("p", `Label contoh uji ${prediction.actual}. ${match}`, "result-note"));
  }
  if (selected === "cdc") {
    messages.push(element("p", "Klasifikasi berdasarkan data survei BRFSS 2015.", "result-note"));
  }
  byId("result").replaceChildren(...messages);
  byId("scores").replaceChildren(...prediction.classes.map((name, index) => {
    const row = element("tr");
    row.classList.toggle("chosen", index === prediction.predicted);
    row.append(
      element("td", name),
      element("td", prediction.logits[index].toLocaleString("id-ID", { maximumFractionDigits: 4 })),
      element("td", percent(probabilities[index])),
    );
    return row;
  }));
  byId("scores-wrap").hidden = false;
  const bounds = byId("result-title").getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
    byId("result-title").scrollIntoView({ block: "start" });
  }
}

function showRoute(moveFocus = false) {
  if (!config) return;
  const kind = Object.keys(modelRoutes).find(key => modelRoutes[key] === location.hash);
  byId("landing").hidden = Boolean(kind);
  byId("workspace").hidden = !kind;
  byId("model-nav").hidden = !kind;
  document.body.dataset.theme = kind || "home";
  if (kind) {
    if (kind !== selected) {
      if (selected) drafts.set(selected, fields.map(field => field.input.value));
      selected = kind;
      drawFields();
    }
    document.title = config[kind].title + " | Klasifikasi ANN";
    refreshModel(kind);
  } else {
    document.title = "Klasifikasi ANN";
  }
  if (moveFocus) {
    window.scrollTo(0, 0);
    byId(kind ? "model-title" : "landing-title").focus({ preventScroll: true });
  }
}
window.addEventListener("hashchange", () => showRoute(true));
for (const tab of tabs) {
  tab.addEventListener("click", () => { location.hash = modelRoutes[tab.dataset.model]; });
}

byId("fill").addEventListener("click", () => {
  setValues(models.get(selected).data?.example?.values ?? config[selected].example);
});
byId("clear").addEventListener("click", () => {
  setValues();
  showGroup(0);
  groups[0].fields[0].input.focus();
});
byId("next-group").addEventListener("click", () => {
  if (!validateFields(groups[currentGroup].fields)) return;
  setFormStatus();
  showGroup(currentGroup + 1);
  groups[currentGroup].fields[0].input.focus();
});
byId("fields").addEventListener("input", event => {
  const field = fields.find(item => item.input === event.target);
  if (field?.input.getAttribute("aria-invalid") === "true") fieldError(field, readField(field).error);
  resetResult();
});
byId("model-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  const kind = selected;
  const model = models.get(kind);
  model.busy = true;
  model.error = "";
  resetResult();
  try {
    if (file.size > 1_000_000) throw new Error("Ukuran file melebihi 1 MB.");
    model.data = await api("/api/model/" + kind, await file.text());
  } catch (error) {
    model.error = error.message + (model.data?.loaded ? " Bobot sebelumnya tetap tersedia." : "");
  } finally {
    model.busy = false;
    if (kind === selected) updateControls();
  }
});
byId("form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!byId("next-group").hidden) {
    byId("next-group").click();
    return;
  }
  const kind = selected;
  const model = models.get(kind);
  if (!model.data?.loaded || model.busy || predicting) return;
  const entries = fields.map(readField);
  if (!validateFields(fields, entries)) return;
  resetResult();
  const version = resultVersion;
  predicting = true;
  updateControls();
  try {
    const prediction = await api("/api/predict/" + kind, { values: entries.map(entry => entry.value) });
    if (kind === selected && version === resultVersion) showResult(prediction);
  } catch (error) {
    if (kind === selected && version === resultVersion) setFormStatus(error.message, true);
  } finally {
    if (kind === selected && version === resultVersion) {
      predicting = false;
      updateControls();
    }
  }
});
byId("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(config[selected].exporter);
    byId("copy-note").textContent = "Kode disalin.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(byId("export-code"));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    byId("copy-note").textContent = "Tekan Ctrl+C untuk menyalin kode yang dipilih.";
  }
});

const backgroundToggle = byId("background-toggle");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function setBackgroundMotion(playing) {
  document.body.dataset.backgroundMotion = playing ? "on" : "off";
  backgroundToggle.textContent = playing ? "Jeda latar" : "Gerakkan latar";
}

backgroundToggle.addEventListener("click", () => {
  setBackgroundMotion(document.body.dataset.backgroundMotion === "off");
});
reducedMotion.addEventListener("change", event => setBackgroundMotion(!event.matches));
setBackgroundMotion(!reducedMotion.matches);
backgroundToggle.hidden = false;

async function start() {
  try {
    config = await api("/api/config");
    for (const kind of Object.keys(config)) models.set(kind, { data: null, busy: false, error: "" });
    tabs.forEach(tab => { tab.disabled = false; });
    byId("startup").hidden = true;
    showRoute();
  } catch (error) {
    byId("startup").textContent = error.message;
    byId("startup").classList.add("error");
  }
}
start();
