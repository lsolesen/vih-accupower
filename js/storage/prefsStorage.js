// Stabil localStorage-nøgle så opdateringer ikke nulstiller .acl-kalibrering og indstillinger
const STORAGE_KEY = "accupower_lab_prefs";
const LEGACY_KEYS = [
  "accupower_lab_prefs_v7",
  "accupower_lab_prefs_v6",
  "accupower_lab_prefs_v5",
  "accupower_lab_prefs_v4"
];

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
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      for (const oldKey of LEGACY_KEYS) {
        const legacy = localStorage.getItem(oldKey);
        if (legacy) {
          raw = legacy;
          localStorage.setItem(STORAGE_KEY, legacy);
          break;
        }
      }
    }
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
