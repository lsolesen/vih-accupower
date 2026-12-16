import { AccuPowerEngine } from "./engine/AccuPowerEngine.js";
import { DEFAULT_CALIBRATION, parseAclText } from "./engine/calibration.js";
import { TEST_SPECS } from "./engine/biomechanics.js";
import { ForceChart } from "./ui/forceChart.js";
import { CopView } from "./ui/copView.js";
import { renderMetrics, appendTrialRow } from "./ui/metricsPanel.js";
import { HostBridge } from "./hostBridge.js";
import { loadPrefs, savePrefs } from "./storage/prefsStorage.js";
import { saveTrialToDb, listTrialsFromDb, clearTrialsInDb } from "./storage/trialsDb.js";

const prefs = loadPrefs();

const serialDiagBar = document.getElementById("serialDiagBar");
const diagChunksEl = document.getElementById("diagChunks");
const diagSamplesEl = document.getElementById("diagSamples");
const diagHzEl = document.getElementById("diagHz");
const diagLastRawEl = document.getElementById("diagLastRaw");

const engine = new AccuPowerEngine((diag) => {
  diagChunksEl.textContent = `${diag.chunkCount} chunks`;
  diagSamplesEl.textContent = `${diag.sampleCount} frames`;
  if (diag.measuredHz > 0) diagHzEl.textContent = `${diag.measuredHz} Hz`;
  if (diag.lastRaw) diagLastRawEl.textContent = diag.lastRaw;
});

const hostBridge = new HostBridge();
const forceChart = new ForceChart(document.getElementById("forceCanvas"));
const copView = new CopView(document.getElementById("copCanvas"));

const sourceSelect = document.getElementById("sourceSelect");
const baudField = document.getElementById("baudField");
const baudSelect = document.getElementById("baudSelect");
const replayFileInput = document.getElementById("replayFileInput");
const connectBtn = document.getElementById("connectBtn");
const connectBtnLabel = document.getElementById("connectBtnLabel");
const pokeBtn = document.getElementById("pokeBtn");
const installPwaBtn = document.getElementById("installPwaBtn");
const connStatus = document.getElementById("connStatus");
const simPanel = document.getElementById("simPanel");

const statusStrip = document.getElementById("statusStrip");
const stripBadge = document.getElementById("stripBadge");
const stripMessage = document.getElementById("stripMessage");
const stripCounter = document.getElementById("stripCounter");
const stripProgressFill = document.getElementById("stripProgressFill");

// Trappestige-knapper (A -> B -> K)
const zeroBtn = document.getElementById("zeroBtn");
const zeroBtnTitle = document.getElementById("zeroBtnTitle");
const zeroBtnSub = document.getElementById("zeroBtnSub");
const zeroCheck = document.getElementById("zeroCheck");

const weighBtn = document.getElementById("weighBtn");
const weighBtnTitle = document.getElementById("weighBtnTitle");
const weighBtnSub = document.getElementById("weighBtnSub");
const weighCheck = document.getElementById("weighCheck");

const armTestBtn = document.getElementById("armTestBtn");
const armBtnLabel = document.getElementById("armBtnLabel");
const armBtnSub = document.getElementById("armBtnSub");
const strictLadderToggle = document.getElementById("strictLadderToggle");

const tabLiveBtn = document.getElementById("tabLiveBtn");
const tabAnalysisBtn = document.getElementById("tabAnalysisBtn");

const settingsModal = document.getElementById("settingsModal");
const calBadge = document.getElementById("calBadge");
const calMetaText = document.getElementById("calMetaText");
const aclFileInput = document.getElementById("aclFileInput");
const aclUnitSelect = document.getElementById("aclUnitSelect");
const calScaleFzInput = document.getElementById("calScaleFz");
const invertFzSelect = document.getElementById("invertFzSelect");

const athleteNameInput = document.getElementById("athleteName");
const bodyWeightKgInput = document.getElementById("bodyWeightKg");

const activeTestTitle = document.getElementById("activeTestTitle");
const activeTestDesc = document.getElementById("activeTestDesc");
const liveFzEl = document.getElementById("liveFz");
const liveKgEl = document.getElementById("liveKg");
const liveFxEl = document.getElementById("liveFx");
const liveFyEl = document.getElementById("liveFy");
const copCoordsEl = document.getElementById("copCoords");

const qualityBox = document.getElementById("qualityBox");
const metricsGrid = document.getElementById("metricsGrid");
const lastTrialBadge = document.getElementById("lastTrialBadge");
const trialsBody = document.getElementById("trialsBody");
const trialCountLabel = document.getElementById("trialCountLabel");
const clearTrialsBtn = document.getElementById("clearTrialsBtn");

const exportJsonBtn = document.getElementById("exportJsonBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const sendToHostBtn = document.getElementById("sendToHostBtn");

let trials = [];
let latestTrial = null;
let latestRing = [];
let isLiveCapturing = false;
let viewMode = "live";
let pendingReplayJson = null;
let deferredInstallPrompt = null;

// Trappestige-tilstand
let stepZeroDone = false;
let stepWeighDone = false;
let isWeighingNow = false;
let lastZeroAt = 0;
let lastZeroWasAuto = false;
const DRIFT_WARN_MS = 10 * 60 * 1000; // 10 minutter

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("SW:", err));
  });
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  installPwaBtn.style.display = "inline-flex";
});

installPwaBtn.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installPwaBtn.style.display = "none";
});

function openSettings() { settingsModal.style.display = "grid"; }
function closeSettings() { settingsModal.style.display = "none"; }
document.getElementById("openSettingsBtn").addEventListener("click", openSettings);
document.getElementById("closeSettingsBtn").addEventListener("click", closeSettings);
document.getElementById("doneSettingsBtn").addEventListener("click", closeSettings);
settingsModal.addEventListener("click", (e) => { if (e.target === settingsModal) closeSettings(); });

function setViewMode(mode) {
  viewMode = mode;
  tabLiveBtn.classList.toggle("active", mode === "live");
  tabAnalysisBtn.classList.toggle("active", mode === "analysis");
}

tabLiveBtn.addEventListener("click", () => setViewMode("live"));
tabAnalysisBtn.addEventListener("click", () => { if (latestTrial) setViewMode("analysis"); });

// Opdater visuel trappestige (A -> B -> K)
function updateLadderUi(workflowState = engine.workflowState) {
  const strict = strictLadderToggle.checked;

  // Trin A: Nulstil (inkl. 10-minutters drift-tjek)
  const driftWarn = stepZeroDone && lastZeroAt > 0 && (Date.now() - lastZeroAt >= DRIFT_WARN_MS);
  zeroBtn.disabled = !engine.isConnected;
  zeroBtn.classList.remove("step-next", "step-done", "step-warn", "step-locked");
  if (!engine.isConnected) {
    zeroBtn.classList.add("step-locked");
    zeroBtnTitle.textContent = "Nulstil tom plade (Tare)";
    zeroBtnSub.textContent = "Forbind kraftplatform først";
    zeroCheck.textContent = "";
  } else if (driftWarn) {
    zeroBtn.classList.add("step-warn");
    zeroBtnTitle.textContent = "Nulstil igen (> 10 min)";
    zeroBtnSub.textContent = "Mulig drift — tryk A på tom plade";
    zeroCheck.textContent = "!";
  } else if (stepZeroDone) {
    zeroBtn.classList.add("step-done");
    const minsAgo = lastZeroAt > 0 ? Math.floor((Date.now() - lastZeroAt) / 60000) : 0;
    zeroBtnTitle.textContent = lastZeroWasAuto ? "Auto-nulstillet (tom plade)" : "Plade nulstillet (Tare)";
    zeroBtnSub.textContent = minsAgo > 0 ? `For ${minsAgo} min siden • A = nulstil` : "Klar • A = ny nulstilling";
    zeroCheck.textContent = "✓";
  } else {
    zeroBtn.classList.add("step-next");
    zeroBtnTitle.textContent = "Nulstil tom plade (Tare)";
    zeroBtnSub.textContent = "Sørg for at pladen er tom";
    zeroCheck.textContent = "";
  }

  // Trin B: Vej atlet
  const canWeigh = engine.isConnected && (!strict || stepZeroDone);
  weighBtn.disabled = !canWeigh;
  weighBtn.classList.remove("step-next", "step-done", "step-busy", "step-locked");
  if (!canWeigh) {
    weighBtn.classList.add("step-locked");
    weighBtnTitle.textContent = "Vej atlet stille (2 sek)";
    weighBtnSub.textContent = "Gennemfør trin A først";
    weighCheck.textContent = "";
  } else if (isWeighingNow) {
    weighBtn.classList.add("step-busy");
    weighBtnTitle.textContent = "Vejer atlet (stå stille)...";
    weighBtnSub.textContent = "Måler 2 sekunders gennemsnit";
    weighCheck.textContent = "…";
  } else if (stepWeighDone) {
    weighBtn.classList.add("step-done");
    weighBtnTitle.textContent = `Vejet: ${Number(bodyWeightKgInput.value).toFixed(1)} kg`;
    weighBtnSub.textContent = "Klik B for at veje igen";
    weighCheck.textContent = "✓";
  } else {
    weighBtn.classList.add("step-next");
    weighBtnTitle.textContent = "Vej atlet stille (2 sek)";
    weighBtnSub.textContent = "Træd op og stå stille";
    weighCheck.textContent = "";
  }

  // Trin K: Klar til test
  const canArm = engine.isConnected && (!strict || (stepZeroDone && stepWeighDone));
  armTestBtn.disabled = !canArm;
  armTestBtn.classList.remove("btn-arm-idle", "btn-arm-armed", "btn-arm-capturing", "step-next", "step-locked");

  if (!canArm) {
    armTestBtn.classList.add("step-locked");
    armBtnLabel.textContent = "Klar til test";
    armBtnSub.textContent = "Gennemfør trin A og B først";
  } else if (workflowState === "armed") {
    armTestBtn.classList.add("btn-arm-armed");
    armBtnLabel.textContent = "Venter på løft... (K = Annullér)";
    armBtnSub.textContent = "Træk eller hop når du er klar";
  } else if (workflowState === "capturing") {
    armTestBtn.classList.add("btn-arm-capturing");
    armBtnLabel.textContent = "Optager... (K = Stop)";
    armBtnSub.textContent = "Fuld kraft indtil slut";
  } else {
    armTestBtn.classList.add("btn-arm-idle", "step-next");
    armBtnLabel.textContent = "Klar til test";
    armBtnSub.textContent = "Tryk K — auto-trigger klar";
  }
}

function updateConnectButtonUi(active, modeLabel = "") {
  if (active) {
    connectBtn.classList.remove("btn-primary");
    connectBtn.classList.add("btn-connected");
    connectBtnLabel.textContent =
      engine.mode === "serial"
        ? "Kraftplatform aktiv (Afbryd)"
        : engine.mode === "sim"
        ? "Simulator aktiv"
        : "Afspiller .json";
    connStatus.textContent = modeLabel || "Forbundet";
    connStatus.className = engine.mode === "sim" ? "status-pill status-sim" : "status-pill status-live";
  } else {
    connectBtn.classList.remove("btn-connected");
    connectBtn.classList.add("btn-primary");
    connectBtnLabel.textContent =
      sourceSelect.value === "serial"
        ? "Forbind kraftplatform"
        : sourceSelect.value === "sim"
        ? "Start simulator"
        : "Vælg .json-fil";
    connStatus.textContent = modeLabel || "Ikke forbundet";
    connStatus.className = "status-pill status-sim";
  }
  updateLadderUi();
}

function renderCalibrationInfo(cal, isCustom) {
  calBadge.textContent = isCustom ? `SN ${cal.sn} (Overskrevet)` : `SN ${cal.sn} (Standard)`;
  calMetaText.textContent = `${cal.sourceName} • ${cal.model} (${cal.widthIn}"×${cal.lengthIn}") • Z-offset: ${cal.zOffsetIn.toFixed(2)}" • Al visning i N og kg.`;
}

function applySavedPrefsToUi() {
  sourceSelect.value = prefs.sourceMode;
  baudSelect.value = String(prefs.baudRate);
  athleteNameInput.value = prefs.athleteName;
  bodyWeightKgInput.value = String(prefs.bodyWeightKg);
  aclUnitSelect.value = prefs.aclUnit || "LBS";
  calScaleFzInput.value = String(prefs.calScaleFz);
  invertFzSelect.value = String(prefs.fzSign || 1);
  strictLadderToggle.checked = prefs.strictLadder !== false;
  document.getElementById("sampleRateInput").value = String(prefs.sampleRateHz);
  document.getElementById("filterEnabled").checked = Boolean(prefs.filterEnabled);
  document.getElementById("autoTareEnabled").checked = prefs.autoTareEnabled !== false;

  const activeCal = prefs.customCalibration || DEFAULT_CALIBRATION;
  engine.setCalibration(activeCal);
  renderCalibrationInfo(activeCal, Boolean(prefs.customCalibration));

  engine.setCalOptions({
    aclUnit: prefs.aclUnit || "LBS",
    fineScale: prefs.calScaleFz || 1,
    fzSign: prefs.fzSign || 1
  });
  engine.setAthleteName(prefs.athleteName);
  engine.setBodyWeightKg(prefs.bodyWeightKg);
  engine.setSampleRateHz(prefs.sampleRateHz);
  engine.setFilterEnabled(prefs.filterEnabled);
  engine.setAutoTareEnabled(prefs.autoTareEnabled !== false);
  selectTestInUi(prefs.testType);
}

function selectTestInUi(testId) {
  const spec = TEST_SPECS[testId] || TEST_SPECS.imtp;
  document.querySelectorAll("#testSelector .test-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.test === spec.id);
  });
  engine.setTestType(spec.id);
  activeTestTitle.textContent = spec.title;
  activeTestDesc.textContent = spec.desc;
  savePrefs({ testType: spec.id });
  updateLadderUi();
}

function syncSourceUi() {
  const mode = sourceSelect.value;
  baudField.style.display = mode === "serial" ? "flex" : "none";
  pokeBtn.style.display = mode === "serial" ? "inline-flex" : "none";
  simPanel.style.display = mode === "sim" ? "block" : "none";
  serialDiagBar.style.display = mode === "serial" || mode === "replay" ? "flex" : "none";
}

document.getElementById("chooseReplayBtn")?.addEventListener("click", () => {
  sourceSelect.value = "replay";
  savePrefs({ sourceMode: "replay" });
  syncSourceUi();
  replayFileInput.click();
});

sourceSelect.addEventListener("change", async () => {
  savePrefs({ sourceMode: sourceSelect.value });
  syncSourceUi();
  await engine.disconnectAll();
  stepZeroDone = false;
  stepWeighDone = false;
  isWeighingNow = false;
  if (sourceSelect.value === "sim") {
    const res = await engine.setMode("sim");
    updateConnectButtonUi(true, res.label);
  } else if (sourceSelect.value === "replay") {
    updateConnectButtonUi(false, "Vælg .json-fil");
    replayFileInput.click();
  } else {
    updateConnectButtonUi(false, "Klar til COM-forbindelse");
  }
});

baudSelect.addEventListener("change", () => savePrefs({ baudRate: Number(baudSelect.value) }));

replayFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    pendingReplayJson = JSON.parse(await file.text());
    const res = await engine.setMode("replay", Number(baudSelect.value), pendingReplayJson);
    stepZeroDone = false;
    stepWeighDone = false;
    updateConnectButtonUi(true, res.label);
  } catch (err) {
    connStatus.textContent = `Filfejl: ${err.message}`;
    connStatus.className = "status-pill status-err";
  }
});

connectBtn.addEventListener("click", async () => {
  const mode = sourceSelect.value;
  if (engine.isConnected && engine.mode === "serial" && mode === "serial") {
    await engine.disconnectAll();
    stepZeroDone = false;
    stepWeighDone = false;
    updateConnectButtonUi(false, "COM afbrudt");
    return;
  }
  try {
    const res = await engine.setMode(mode, Number(baudSelect.value), pendingReplayJson);
    stepZeroDone = false;
    stepWeighDone = false;
    updateConnectButtonUi(true, res.label);
    setViewMode("live");
  } catch (err) {
    updateConnectButtonUi(false);
    connStatus.textContent = err.message || "Kunne ikke forbinde";
    connStatus.className = "status-pill status-err";
  }
});

pokeBtn.addEventListener("click", () => engine.sendSerialStartByte());

document.getElementById("uploadAclBtn").addEventListener("click", () => aclFileInput.click());
aclFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = parseAclText(await file.text(), file.name);
    engine.setCalibration(parsed);
    savePrefs({ customCalibration: parsed });
    renderCalibrationInfo(parsed, true);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("resetAclBtn").addEventListener("click", () => {
  engine.setCalibration(DEFAULT_CALIBRATION);
  savePrefs({ customCalibration: null });
  renderCalibrationInfo(DEFAULT_CALIBRATION, false);
});

aclUnitSelect.addEventListener("change", () => {
  engine.setCalOptions({ aclUnit: aclUnitSelect.value });
  savePrefs({ aclUnit: aclUnitSelect.value });
});
calScaleFzInput.addEventListener("change", () => {
  const fineScale = Number(calScaleFzInput.value) || 1;
  engine.setCalOptions({ fineScale });
  savePrefs({ calScaleFz: fineScale });
});
invertFzSelect.addEventListener("change", () => {
  const fzSign = Number(invertFzSelect.value) === -1 ? -1 : 1;
  engine.setCalOptions({ fzSign });
  savePrefs({ fzSign });
});

strictLadderToggle.addEventListener("change", () => {
  savePrefs({ strictLadder: strictLadderToggle.checked });
  updateLadderUi();
});

document.querySelectorAll("#testSelector .test-btn").forEach((btn) => {
  btn.addEventListener("click", () => selectTestInUi(btn.dataset.test));
});

athleteNameInput.addEventListener("input", () => {
  engine.setAthleteName(athleteNameInput.value);
  savePrefs({ athleteName: athleteNameInput.value });
  // Ny atlet -> nulstil både Trin A (Tare) og Trin B (Vejning)
  stepZeroDone = false;
  stepWeighDone = false;
  lastZeroAt = 0;
  lastZeroWasAuto = false;
  statusStrip.className = "status-strip strip-idle";
  stripBadge.textContent = "NY ATLET";
  stripMessage.textContent = "Ny atlet valgt — tryk A (Nulstil tom plade) og B (Vej atlet stille).";
  stripCounter.textContent = "";
  stripProgressFill.style.width = "0%";
  updateLadderUi();
});

bodyWeightKgInput.addEventListener("change", () => {
  const kg = Number(bodyWeightKgInput.value) || 80;
  engine.setBodyWeightKg(kg);
  savePrefs({ bodyWeightKg: kg });
});

function triggerZero() {
  if (zeroBtn.disabled) return;
  setViewMode("live");
  engine.zeroDevice();
  stepZeroDone = true;
  lastZeroAt = Date.now();
  lastZeroWasAuto = false;
  updateLadderUi();
}

function triggerWeigh() {
  if (weighBtn.disabled) return;
  setViewMode("live");
  isWeighingNow = true;
  engine.weighQuiet(2);
  updateLadderUi("weighing");
}

function triggerArm() {
  if (armTestBtn.disabled) return;
  setViewMode("live");
  engine.toggleArmTest();
}

zeroBtn.addEventListener("click", triggerZero);
weighBtn.addEventListener("click", triggerWeigh);
armTestBtn.addEventListener("click", triggerArm);
document.getElementById("snapLastBtn").addEventListener("click", () => engine.captureLastSeconds(5));

// Genvejstaster: A (nulstil), B (vej), K (klar til test)
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (settingsModal.style.display !== "none") return;
  const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;

  const key = e.key.toLowerCase();
  if (key === "a") {
    e.preventDefault();
    triggerZero();
  } else if (key === "b") {
    e.preventDefault();
    triggerWeigh();
  } else if (key === "k") {
    e.preventDefault();
    triggerArm();
  }
});

document.querySelectorAll("[data-sim]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setViewMode("live");
    engine.triggerSimScenario(btn.dataset.sim);
  });
});

document.getElementById("showFz").addEventListener("change", (e) => forceChart.setVisibility({ fz: e.target.checked }));
document.getElementById("showFx").addEventListener("change", (e) => forceChart.setVisibility({ fx: e.target.checked }));
document.getElementById("showFy").addEventListener("change", (e) => forceChart.setVisibility({ fy: e.target.checked }));

document.getElementById("sampleRateInput").addEventListener("change", (e) => {
  const val = Number(e.target.value) || 200;
  engine.setSampleRateHz(val);
  savePrefs({ sampleRateHz: val });
});
document.getElementById("filterEnabled").addEventListener("change", (e) => {
  engine.setFilterEnabled(e.target.checked);
  savePrefs({ filterEnabled: e.target.checked });
});

document.getElementById("autoTareEnabled").addEventListener("change", (e) => {
  engine.setAutoTareEnabled(e.target.checked);
  savePrefs({ autoTareEnabled: e.target.checked });
});

clearTrialsBtn.addEventListener("click", async () => {
  await clearTrialsInDb();
  trials = [];
  latestTrial = null;
  trialsBody.innerHTML = `<tr class="empty-row"><td colspan="7">Ingen gemte forsøg endnu.</td></tr>`;
  trialCountLabel.textContent = "0 forsøg";
  tabAnalysisBtn.disabled = true;
  exportJsonBtn.disabled = true;
  exportCsvBtn.disabled = true;
  sendToHostBtn.disabled = true;
  setViewMode("live");
});

exportJsonBtn.addEventListener("click", () => {
  if (!latestTrial) return;
  downloadFile(JSON.stringify(latestTrial, null, 2), `${latestTrial.testType}_${Date.now()}.json`, "application/json");
});

exportCsvBtn.addEventListener("click", () => {
  if (!latestTrial) return;
  const rows = ["t_ms,fx_n,fy_n,fz_n,load_kg,cop_x_cm,cop_y_cm"];
  for (const s of latestTrial.samples) {
    rows.push(`${s.t.toFixed(2)},${(s.fx || 0).toFixed(3)},${(s.fy || 0).toFixed(3)},${s.fz.toFixed(3)},${(s.fz / 9.81).toFixed(3)},${s.copX.toFixed(3)},${s.copY.toFixed(3)}`);
  }
  downloadFile(rows.join("\n"), `${latestTrial.testType}_${Date.now()}.csv`, "text/csv;charset=utf-8");
});

sendToHostBtn.addEventListener("click", () => {
  if (!latestTrial) return;
  hostBridge.sendTrialResult(latestTrial);
  stripBadge.textContent = "SENDT";
  stripMessage.textContent = "Resultat afleveret direkte til hovedprogrammet.";
});

hostBridge.onHostCommand = (cfg) => {
  if (cfg.testType && TEST_SPECS[cfg.testType]) selectTestInUi(cfg.testType);
  if (cfg.athleteName) {
    athleteNameInput.value = cfg.athleteName;
    engine.setAthleteName(cfg.athleteName);
    savePrefs({ athleteName: cfg.athleteName });
  }
  if (cfg.bodyWeightKg) {
    bodyWeightKgInput.value = cfg.bodyWeightKg;
    engine.setBodyWeightKg(cfg.bodyWeightKg);
    savePrefs({ bodyWeightKg: Number(cfg.bodyWeightKg) });
  }
  if (cfg.autoArm) engine.armTest();
};

engine.on("sample", ({ sample, ringBuffer, isCapturing }) => {
  latestRing = ringBuffer;
  isLiveCapturing = isCapturing;
  liveFzEl.textContent = `${Math.round(sample.fz)} N`;
  liveKgEl.textContent = `${(sample.fz / 9.81).toFixed(1)} kg`;
  liveFxEl.textContent = `${Math.round(sample.fx)} N`;
  liveFyEl.textContent = `${Math.round(sample.fy)} N`;
  copView.setState(sample.copX, sample.copY, sample.fx, sample.fy);
  copCoordsEl.textContent = `X: ${sample.copX.toFixed(1)} | Y: ${sample.copY.toFixed(1)} cm`;
});

engine.on("status", ({ state, progress = 0, badge = "KLAR", message = "", counter = "", measuredKg }) => {
  if (state === "zeroed") {
    stepZeroDone = true;
    lastZeroAt = Date.now();
    lastZeroWasAuto = false;
  }
  if (state === "weighing") {
    isWeighingNow = true;
  } else {
    isWeighingNow = false;
  }
  if (typeof measuredKg === "number") {
    stepWeighDone = true;
    bodyWeightKgInput.value = measuredKg.toFixed(1);
    savePrefs({ bodyWeightKg: measuredKg });
  }

  const stripCls = state === "zeroed" || state === "weighed" ? "done" : state || "idle";
  statusStrip.className = `status-strip strip-${stripCls}`;
  stripBadge.textContent = badge;
  stripMessage.textContent = message;
  stripCounter.textContent = counter;
  stripProgressFill.style.width = `${Math.max(0, Math.min(100, progress))}%`;
  updateLadderUi(state);
});


engine.on("autotare", ({ at, driftN }) => {
  stepZeroDone = true;
  lastZeroAt = at;
  lastZeroWasAuto = true;
  updateLadderUi();
  if (engine.workflowState === "idle") {
    stripBadge.textContent = "AUTO-TARE";
    stripMessage.textContent = `Blød auto-nulstilling på tom plade (${driftN >= 0 ? "+" : ""}${driftN} N drift korrigeret).`;
  }
});

// Tjek hvert 15. sekund om der er gået 10 minutter siden sidste nulstilling
setInterval(() => {
  if (stepZeroDone && lastZeroAt > 0) {
    updateLadderUi();
  }
}, 15000);

engine.on("trial", async (trial) => {
  latestTrial = trial;
  trials.push(trial);
  tabAnalysisBtn.disabled = false;
  exportJsonBtn.disabled = false;
  exportCsvBtn.disabled = false;
  sendToHostBtn.disabled = false;

  renderMetrics(metricsGrid, lastTrialBadge, qualityBox, trial);
  appendTrialRow(trialsBody, trialCountLabel, trial, trials.length, (selected) => {
    latestTrial = selected;
    renderMetrics(metricsGrid, lastTrialBadge, qualityBox, selected);
    setViewMode("analysis");
  });

  setViewMode("analysis");

  try {
    await saveTrialToDb(trial);
  } catch (err) {
    console.warn("IndexedDB:", err);
  }
});

async function hydrateStoredTrials() {
  try {
    const saved = await listTrialsFromDb();
    if (!saved.length) return;
    trials = saved;
    latestTrial = saved[saved.length - 1];
    tabAnalysisBtn.disabled = false;
    exportJsonBtn.disabled = false;
    exportCsvBtn.disabled = false;
    sendToHostBtn.disabled = false;
    renderMetrics(metricsGrid, lastTrialBadge, qualityBox, latestTrial);
    for (let i = 0; i < saved.length; i++) {
      appendTrialRow(trialsBody, trialCountLabel, saved[i], i + 1, (selected) => {
        latestTrial = selected;
        renderMetrics(metricsGrid, lastTrialBadge, qualityBox, selected);
        setViewMode("analysis");
      });
    }
  } catch (err) {
    console.warn("IndexedDB:", err);
  }
}

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function animateUi() {
  try {
    if (viewMode === "analysis" && latestTrial) {
      forceChart.updateData(latestTrial.samples, latestTrial.bodyWeightN, false, latestTrial.markers || null);
    } else {
      forceChart.updateData(latestRing, engine.bodyWeightKg * 9.81, isLiveCapturing, null);
    }
    forceChart.render();
    copView.render();
  } catch (err) {
    console.error("Tegnefejl:", err);
  }
  requestAnimationFrame(animateUi);
}

applySavedPrefsToUi();
syncSourceUi();
hydrateStoredTrials();
if (prefs.sourceMode === "sim") {
  engine.setMode("sim").then((res) => updateConnectButtonUi(true, res.label));
} else if (prefs.sourceMode === "serial") {
  updateConnectButtonUi(false, "Klar til kraftplatform");
  engine.tryAutoConnectSerial(prefs.baudRate).then((res) => {
    if (res.ok) {
      updateConnectButtonUi(true, res.label);
    }
  });
} else {
  updateConnectButtonUi(false, "Vælg .json i indstillinger");
}
requestAnimationFrame(animateUi);
