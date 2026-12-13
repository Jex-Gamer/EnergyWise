/* Appliance tab: import, analysis rendering, charts. Uses helpers from app.js. */
const APPLIANCE_KEY = "energywise_appliance_csv_backup_v1";
const BASIS_KEY = "energywise_appliance_basis_v1";

function getBasis() { return "annual"; }
function showApplianceMessage(message, isError = false) {
  $("applianceMessage").textContent = message;
  $("applianceMessage").style.color = isError ? "#a33d31" : "#176b68";
}

async function importApplianceCsv(csv) {
  const result = await api("/api/appliances/import", { method: "POST", body: JSON.stringify({ csv }) });
  localStorage.setItem(APPLIANCE_KEY, csv);
  return result;
}
async function loadApplianceCsvFromUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load the appliance sample file.");
  return importApplianceCsv(await response.text());
}
async function restoreAppliances() {
  const saved = localStorage.getItem(APPLIANCE_KEY);
  if (saved) await api("/api/appliances/restore", { method: "POST", body: JSON.stringify({ csv: saved }) });
}
async function clearAppliances() {
  await api("/api/appliances", { method: "DELETE" });
  localStorage.removeItem(APPLIANCE_KEY);
}

const pct = v => (v === null || v === undefined ? "—" : `${fmt(v * 100, 1)}%`);
const STATUS_TEXT = { above: ["Above typical", "flag"], within: ["Within typical", "normal"], below: ["Below typical", "muted"], unknown: ["No reference", "muted"] };

function renderApplianceMetrics(d) {
  const s = d.summary;
  const items = [
    ["Tracked appliance use", fmt(s.tracked_annual_kwh, 0), "kWh per year (listed appliances)"],
    ["Household total", s.household_annual_kwh === null ? "—" : fmt(s.household_annual_kwh, 0), "kWh per year (from your bills)"],
    ["Share explained", pct(s.tracked_share_of_household), "of household use is in your list"],
    ["Tracked cost", s.tracked_annual_cost === null ? "—" : `$${fmt(s.tracked_annual_cost, 0)}`, "per year at your average rate"]
  ];
  $("applianceMetrics").innerHTML = items.map(([l, v, u]) => `<article class="metric"><span>${l}</span><strong>${v}</strong><small>${u}</small></article>`).join("");
}

function renderApplianceCharts(d) {
  const rows = d.appliances;
  const labels = rows.map(r => (r.quantity > 1 ? `${r.appliance} ×${r.quantity}` : r.appliance));
  const typLow = rows.map(r => (r.typical ? r.typical.low * r.quantity : null));
  const typHigh = rows.map(r => (r.typical ? r.typical.high * r.quantity : null));
  drawChart("applianceChart", {
    type: "bar",
    data: {
      labels,
      datasets: [
        { type: "bar", label: "Your rated kWh/year", data: rows.map(r => r.annual_kwh), borderWidth: 1 },
        { type: "line", label: "Typical low", data: typLow, showLine: false, pointStyle: "triangle", pointRadius: 7, borderWidth: 2 },
        { type: "line", label: "Typical high", data: typHigh, showLine: false, pointStyle: "rectRot", pointRadius: 7, borderWidth: 2 }
      ]
    },
    options: commonOptions("kWh per year")
  });

  const b = d.breakdown;
  if (b) {
    const slices = [...rows.map(r => [r.appliance, r.annual_kwh]), ["Other always-on load (not listed)", b.other_baseload_kwh], ["Weather-driven load (heating/cooling)", b.seasonal_kwh]].filter(([, v]) => v > 0);
    drawChart("breakdownChart", {
      type: "doughnut",
      data: { labels: slices.map(s => s[0]), datasets: [{ data: slices.map(s => Math.round(s[1])), borderWidth: 1 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => `${c.label}: ${fmt(c.parsed, 0)} kWh/yr` } } } }
    });
  } else {
    const slices = rows.map(r => [r.appliance, r.annual_kwh]);
    drawChart("breakdownChart", {
      type: "doughnut",
      data: { labels: slices.map(s => s[0]), datasets: [{ data: slices.map(s => Math.round(s[1])), borderWidth: 1 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
    });
  }
}

const kwhText = v => `${fmt(v, 0)} kWh`;
function statusChip(r) {
  if (r.status === "above") return `<span class="chip-s bad">Higher than typical</span>`;
  if (r.status === "within") return `<span class="chip-s ok">Normal</span>`;
  if (r.status === "below") return `<span class="chip-s muted">Lower than typical</span>`;
  return `<span class="chip-s muted">No reference</span>`;
}
function renderAudit(a) {
  const max = Math.max(...a.inventory.map(r => r.annual_kwh), 1);
  // 1. inventory
  $("auditInventory").innerHTML = `<p class="subtext">${a.inventory.length} appliances, using about <b>${kwhText(a.totals.annual_kwh)}</b> a year, which costs about <b>${money(a.totals.annual_cost)}</b>.</p>` + a.inventory.map(r => `<div class="inv-row"><div class="inv-name"><b>${escapeHtml(r.appliance)}</b><small>${r.quantity > 1 ? `${r.quantity} units · ` : ""}${r.typical ? `typical ${r.typical.low}–${r.typical.high} kWh a year` : "no typical range known"}</small></div><div class="inv-bar"><i style="width:${(r.annual_kwh / max) * 100}%"></i></div><div class="inv-num"><b>${money(r.annual_cost)}</b><small>${kwhText(r.annual_kwh)}</small></div>${statusChip(r)}</div>`).join("");
  // 2. active vs standby
  const t = a.totals;
  $("auditStandby").innerHTML = `<p class="subtext">Roughly <b>${kwhText(t.standby_kwh)}</b> a year (about <b>${money(t.standby_cost)}</b>) is estimated to be standby: power used while the appliance is plugged in but not in use.</p><div class="legend-mini"><span class="lg-active">Active use</span><span class="lg-standby">Standby (estimated)</span></div>` +
    a.inventory.map(r => `<div class="sb-row"><span class="sb-name">${escapeHtml(r.appliance)}</span><div class="sb-bar"><i class="act" style="width:${(r.active_kwh / max) * 100}%"></i><i class="stb" style="width:${(r.standby_kwh / max) * 100}%"></i></div><span class="sb-num">${r.standby_kwh > 0 ? `${kwhText(r.standby_kwh)} standby` : "runs constantly"}</span></div>`).join("") + `<p class="hint">${escapeHtml(a.notes.standby)}</p>`;
  // 3. schedule
  $("auditSchedule").innerHTML = a.schedule.map(g => `<article class="sched ${g.key}"><h3>${escapeHtml(g.label)}</h3><p class="sched-big"><b>${money(g.cost)}</b> <small>a year · ${fmt(g.share * 100, 0)}% of listed use</small></p><p class="sched-note">${escapeHtml(g.note)}</p><ul>${g.items.map(i => `<li>${escapeHtml(i.appliance)} <span>${kwhText(i.kwh)}</span></li>`).join("")}</ul></article>`).join("");
  // 4. necessary vs avoidable
  const total = Math.max(t.necessary_kwh + t.avoidable_kwh, 1), avoidShare = (t.avoidable_kwh / total) * 100;
  const sources = a.inventory.filter(r => r.avoidable_kwh >= 1).sort((x, y) => y.avoidable_kwh - x.avoidable_kwh).map(r => {
    const parts = []; if (r.standby_kwh >= 1) parts.push(`${kwhText(r.standby_kwh)} standby`); if (r.over_typical_kwh >= 1) parts.push(`${kwhText(r.over_typical_kwh)} above typical`);
    return `<li><span><b>${escapeHtml(r.appliance)}</b> <small>${parts.join(" + ")}</small></span><b>${money(r.avoidable_cost)} a year</b></li>`;
  }).join("");
  $("auditNecessary").innerHTML = `<div class="nv-boxes"><div class="nv-box ok"><span>Necessary use</span><strong>${money(t.necessary_cost)}</strong><small>${kwhText(t.necessary_kwh)} a year</small></div><div class="nv-box warn"><span>Potentially avoidable</span><strong>${money(t.avoidable_cost)}</strong><small>${kwhText(t.avoidable_kwh)} a year · ${fmt(avoidShare, 0)}%</small></div></div><div class="nv-bar"><i class="ok" style="width:${100 - avoidShare}%"></i><i class="warn" style="width:${avoidShare}%"></i></div>${sources ? `<h4 class="nv-title">Where the avoidable part comes from</h4><ul class="nv-list">${sources}</ul>` : ""}<p class="hint">${escapeHtml(a.notes.avoidable)}</p>`;
}

async function refreshAppliances() {
  try {
    const data = await api(`/api/appliances?basis=${getBasis()}`);
    const cardData = await api("/api/cards", { method: "POST", body: JSON.stringify({ scope: "appliances", profile: getProfile() }) });
    $("applianceEmpty").hidden = true;
    $("applianceResults").hidden = false;
    renderAudit(cardData.audit); renderCardGrid($("applianceCards"), cardData.cards, "appliances");
    if (window.EnergyAI) window.EnergyAI.notifyData("appliances", `${data.applianceCount}|${data.summary.tracked_annual_kwh}|${data.household?.annual_kwh ?? ""}|${JSON.stringify(getProfile())}`);
  } catch (error) {
    $("applianceResults").hidden = true;
    $("applianceEmpty").hidden = false;
  }
}

$("applianceImportButton").addEventListener("click", async () => {
  const file = $("applianceFile").files[0];
  if (!file) return showApplianceMessage("Choose your appliance CSV file first.", true);
  try {
    const result = await importApplianceCsv(await file.text());
    showApplianceMessage(result.message);
    await refreshAppliances();
  } catch (error) { showApplianceMessage(error.message, true); }
});
