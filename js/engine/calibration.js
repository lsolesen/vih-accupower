export const LBS_TO_NEWTON = 4.4482216153;
export const INCH_TO_CM = 2.54;

export const DEFAULT_CALIBRATION = {
  sourceName: "D1464_2.acl (Standard)",
  sn: "1464",
  model: "Accupower",
  date: "10/1/2015",
  lengthIn: 40,
  widthIn: 30,
  xOffsetIn: 0.0,
  yOffsetIn: 0.0,
  zOffsetIn: 3.783522,
  matrix: [
    [0.2240168, 0.0256470, -0.0048516, -0.2337521, -0.0285317, 0.0052418, 0.2293110, 0.0342289, -0.0131344, -0.2251379, -0.0485276, 0.0138498],
    [0.0319664, 0.2186186, -0.0315226, 0.0235251, 0.2203652, -0.0230928, -0.0344538, -0.2421868, -0.0281103, -0.0397470, -0.2367586, -0.0121062],
    [0.0000000, 0.0000000, -1.0502809, 0.0000000, 0.0000000, -1.0298457, 0.0000000, 0.0000000, -1.0027768, 0.0000000, 0.0000000, -0.9894770],
    [0.0000000, 0.0000000, -16.9724639, 0.0000000, 0.0000000, -16.4991305, 0.0000000, 0.0000000, 16.5403518, 0.0000000, 0.0000000, 16.1973292],
    [0.0000000, 0.0000000, 13.2599379, 0.0000000, 0.0000000, -12.8949408, 0.0000000, 0.0000000, 12.7471886, 0.0000000, 0.0000000, -12.4109436],
    [-2.8679043, 2.7860740, -0.0422520, 2.9925369, -2.8083329, -0.0414299, 2.9356815, -3.0864263, -0.0403409, -2.8822569, 3.0172503, -0.0398059]
  ]
};

export function parseAclText(text, fileName = "Brugerdefineret .acl") {
  const lines = String(text || "").split(/\r?\n/);
  const cal = {
    sourceName: fileName,
    sn: "Ukendt",
    model: "AccuPower",
    date: "",
    lengthIn: 40,
    widthIn: 30,
    xOffsetIn: 0,
    yOffsetIn: 0,
    zOffsetIn: 0,
    matrix: new Array(6).fill(null)
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || !line.includes(":")) continue;
    const colonIdx = line.indexOf(":");
    const key = line.slice(0, colonIdx).trim().toUpperCase();
    const val = line.slice(colonIdx + 1).trim();

    if (key === "SN") cal.sn = val;
    else if (key === "MN") cal.model = val;
    else if (key === "DATE") cal.date = val;
    else if (key === "LENGTH") cal.lengthIn = Number(val) || 40;
    else if (key === "WIDTH") cal.widthIn = Number(val) || 30;
    else if (key === "XOFFSET") cal.xOffsetIn = Number(val) || 0;
    else if (key === "YOFFSET") cal.yOffsetIn = Number(val) || 0;
    else if (key === "ZOFFSET") cal.zOffsetIn = Number(val) || 0;
    else if (key.startsWith("COEFFROW")) {
      const rowNum = parseInt(key.replace("COEFFROW", ""), 10);
      if (rowNum >= 1 && rowNum <= 6) {
        const nums = val.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n));
        if (nums.length >= 12) cal.matrix[rowNum - 1] = nums.slice(0, 12);
      }
    }
  }

  if (cal.matrix.some((row) => !row || row.length !== 12)) {
    throw new Error("Ugyldig .acl-fil: forventede COEFFROW1 til COEFFROW6 med 12 tal i hver række.");
  }
  return cal;
}

export function applyCalibrationMatrix(deltaCounts, calibration, options = {}) {
  const cal = calibration || DEFAULT_CALIBRATION;
  const unitFactor = options.aclUnit === "LBS" ? LBS_TO_NEWTON : 1.0;
  const fineScale = Number(options.fineScale) || 1.0;
  const fzSign = Number(options.fzSign) === -1 ? -1 : 1;

  const rawOut = [0, 0, 0, 0, 0, 0];
  for (let r = 0; r < 6; r++) {
    const row = cal.matrix[r];
    let sum = 0;
    for (let c = 0; c < 12; c++) sum += row[c] * (deltaCounts[c] || 0);
    rawOut[r] = sum;
  }

  const [fxRaw, fyRaw, fzRaw, mxRaw, myRaw] = rawOut;
  const scaleToN = unitFactor * fineScale;
  const fx = fxRaw * scaleToN;
  const fy = fyRaw * scaleToN;
  const fz = fzRaw * scaleToN * fzSign;

  let copX = 0;
  let copY = 0;
  if (Math.abs(fz) > 30 && Math.abs(fzRaw) > 1e-6) {
    const copXIn = -((myRaw + fxRaw * (cal.zOffsetIn || 0)) / fzRaw) + (cal.xOffsetIn || 0);
    const copYIn = ((mxRaw - fyRaw * (cal.zOffsetIn || 0)) / fzRaw) + (cal.yOffsetIn || 0);
    copX = copXIn * INCH_TO_CM;
    copY = copYIn * INCH_TO_CM;
  }

  return { fx, fy, fz, copX, copY };
}
