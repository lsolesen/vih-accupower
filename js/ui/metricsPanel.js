export function renderMetrics(container, badgeEl, qualityBoxEl, trial) {
  if (!trial) return;
  badgeEl.textContent = `${trial.testLabel} • ${trial.timestamp}`;

  const q = trial.quality || { status: "ok", issues: [] };
  qualityBoxEl.className = `quality-box quality-${q.status}`;
  if (q.status === "ok" || !q.issues.length) {
    qualityBoxEl.innerHTML = "<strong>✓ Skarpt forsøg — ingen fejl registreret</strong> (rolig baseline, ingen mod-dip og ren kraftretning).";
  } else {
    const title = q.status === "error"
      ? "<strong>⚠ Løftet har kritiske fejl — bør tages om:</strong>"
      : "<strong>ℹ Bemærkninger til løftets kvalitet:</strong>";
    const items = q.issues.map((i) => `<li>${escapeHtml(i.text)}</li>`).join("");
    qualityBoxEl.innerHTML = `${title}<ul class="quality-list">${items}</ul>`;
  }

  const m = trial.metrics || {};
  let tiles = [];

  if (trial.testType === "imtp") {
    tiles = [
      {
        label: "Peak Force (Netto / Brutto)",
        value: `${Math.round(m.peakForceNetN)} N`,
        sub: `Brutto: ${Math.round(m.peakForceGrossN)} N • Rel: ${m.relativePeakNKg} N/kg`
      },
      {
        label: "RFD 0–100 ms",
        value: `${m.rfd100Ns} N/s`,
        sub: `${m.pctPeak100}% af Peak • Impuls: ${m.impulse100Ns} N·s`
      },
      {
        label: "RFD 0–200 ms",
        value: `${m.rfd200Ns} N/s`,
        sub: `${m.pctPeak200}% af Peak • Impuls: ${m.impulse200Ns} N·s`
      },
      {
        label: "RFD 0–250 ms",
        value: `${m.rfd250Ns} N/s`,
        sub: `${m.pctPeak250}% af Peak • Impuls: ${m.impulse250Ns} N·s`
      },
      {
        label: "Total Net-impuls til Peak",
        value: `${m.totalImpulseToPeakNs} N·s`,
        sub: `Tid til Peak: ${m.timeToPeakMs} ms`
      },
      {
        label: "Horisontal vektor (Fx/Fy)",
        value: `${m.peakHorizN} N`,
        sub: `Baseline-støj (SD): ${m.baselineSdN} N`
      }
    ];
  } else {
    tiles = [
      {
        label: trial.primaryMetricLabel,
        value: trial.primaryMetricFormatted,
        sub: trial.testType === "drop_jump" ? `GCT: ${m.gctMs} ms • Højde: ${m.jumpHeightCm} cm` : `Svævetid: ${m.flightTimeMs} ms`
      },
      {
        label: "Peak Effekt",
        value: `${m.peakPowerW} W`,
        sub: `Relativ: ${m.relativePowerWKg} W/kg`
      },
      {
        label: "Netto Afsæts-impuls",
        value: `${m.netTakeoffImpulseNs} N·s`,
        sub: `Peak Brutto: ${Math.round(m.peakForceGrossN)} N (${m.relativePeakNKg} N/kg)`
      },
      {
        label: "RFD 0–100 / 200 / 250 ms",
        value: `${m.rfd100Ns} / ${m.rfd200Ns} / ${m.rfd250Ns}`,
        sub: `Enhed: N/s`
      },
      {
        label: "Impuls 0–100 / 200 / 250 ms",
        value: `${m.impulse100Ns} / ${m.impulse200Ns} / ${m.impulse250Ns}`,
        sub: `Enhed: N·s`
      },
      {
        label: "Horisontal vektor (Peak)",
        value: `${m.peakHorizN} N`,
        sub: `Fx/Fy forskydning ved afsæt`
      }
    ];
  }

  container.innerHTML = tiles
    .map(
      (t) => `
      <div class="metric-tile">
        <span class="metric-label">${escapeHtml(t.label)}</span>
        <span class="metric-value">${escapeHtml(t.value)}</span>
        <span class="metric-sub">${escapeHtml(t.sub)}</span>
      </div>
    `
    )
    .join("");
}

export function appendTrialRow(tbody, countLabelEl, trial, totalCount, onSelectTrial) {
  const emptyRow = tbody.querySelector(".empty-row");
  if (emptyRow) emptyRow.remove();

  const qStatus = trial.quality?.status || "ok";
  const qBadge =
    qStatus === "error"
      ? `<span class="q-pill q-pill-error">Fejl</span>`
      : qStatus === "warn"
      ? `<span class="q-pill q-pill-warn">Obs</span>`
      : `<span class="q-pill q-pill-ok">Skarp</span>`;

  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td>${trial.timestamp}</td>
    <td class="text-col">${escapeHtml(trial.athleteName)}</td>
    <td class="text-col">${escapeHtml(trial.testLabel)}</td>
    <td>${escapeHtml(trial.primaryMetricFormatted)}</td>
    <td>${escapeHtml(trial.secondaryMetricFormatted)}</td>
    <td class="text-col">${qBadge}</td>
    <td class="text-col"><button class="btn btn-sm btn-ghost view-trial-btn" type="button">Analyse</button></td>
  `;
  tr.querySelector(".view-trial-btn").addEventListener("click", () => onSelectTrial(trial));
  tbody.prepend(tr);
  countLabelEl.textContent = `${totalCount} forsøg`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
