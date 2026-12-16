const STORAGE_KEY = "accupower_lab_prefs_v7";

export const DEFAULT_PREFS = {
  sourceMode: "serial",
  baudRate: 57600,
  testType: "imtp",
  athleteName: "Test-Atlet 01",
  bodyWeightKg: 80.0,
  aclUnit: "LBS",
  calScaleFz: 1.0,
  fzSign: 1,
  sampleRateHz: 200,
  filterEnabled: true,
  autoTareEnabled: true,
  strictLadder: true,
  customCalibration: null
};

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch (_) {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(partial) {
  try {
    const current = loadPrefs();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...current, ...partial }));
  } catch (_) {}
}
