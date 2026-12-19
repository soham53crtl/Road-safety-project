const map = L.map("map").setView([26.9124, 75.7873], 14);
L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  {
    attribution: "Tiles &copy; Esri",
    maxZoom: 16
  }
).addTo(map);

let curves = [];
let markers = [];
let vehicleMarker = null;
let approachLine = null;
let timer = null;

const ctx = document.getElementById("speedChart").getContext("2d");
const speedChart = new Chart(ctx, {
  type: "line",
  data: {
    labels: [],
    datasets: [
      {
        label: "Vehicle Speed (km/h)",
        data: [],
        borderColor: "#38bdf8",
        backgroundColor: "rgba(56,189,248,0.15)",
        tension: 0.2,
        fill: true
      },
      {
        label: "Safe Speed (km/h)",
        data: [],
        borderColor: "#f59e0b",
        borderDash: [6, 4],
        tension: 0.2,
        fill: false
      }
    ]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      x: { ticks: { color: "#94a3b8" }, grid: { color: "#1e293b" } },
      y: { beginAtZero: true, max: 120, ticks: { color: "#94a3b8" }, grid: { color: "#1e293b" } }
    },
    plugins: {
      legend: { labels: { color: "#e2e8f0" } }
    }
  }
});

if (location.pathname.indexOf("/demo") === 0) { document.getElementById("apiUrl").value = location.origin; }
const api = () => document.getElementById("apiUrl").value.replace(/\/$/, "");

document.getElementById("startSpeed").oninput = (e) => {
  document.getElementById("speedLabel").textContent = `${e.target.value} km/h`;
};

document.getElementById("startDist").oninput = (e) => {
  document.getElementById("distLabel").textContent = `${e.target.value} m`;
};

function curveColor(r) {
  if (r < 60) return "#ef4444";
  if (r < 120) return "#f59e0b";
  if (r < 220) return "#38bdf8";
  return "#22c55e";
}

function projectBehind(c, distM) {
  const rad = (c.heading * Math.PI) / 180;
  const cosLat = Math.cos((c.lat * Math.PI) / 180);
  return [
    c.lat - (distM / 111320) * Math.cos(rad),
    c.lon - (distM / (111320 * cosLat)) * Math.sin(rad)
  ];
}

function placeVehiclePreview() {
  const idx = document.getElementById("curveSelect").value;
  if (idx === "" || !curves[idx]) return;
  const c = curves[idx];
  const d = Number(document.getElementById("startDist").value);
  const pos = projectBehind(c, d);

  if (vehicleMarker) map.removeLayer(vehicleMarker);
  if (approachLine) map.removeLayer(approachLine);

  approachLine = L.polyline([pos, [c.lat, c.lon]], {
    color: "#38bdf8",
    weight: 3,
    dashArray: "6,6"
  }).addTo(map);

  vehicleMarker = L.circleMarker(pos, {
    radius: 8,
    color: "#fff",
    fillColor: "#38bdf8",
    fillOpacity: 1,
    weight: 2
  }).addTo(map);

  map.panTo([c.lat, c.lon]);
  document.getElementById("mRadius").textContent = `${c.radius_m} m`;
}

document.getElementById("curveSelect").onchange = placeVehiclePreview;

async function loadCurves() {
  try {
    const res = await fetch(`${api()}/curves`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    curves = await res.json();

    markers.forEach((m) => map.removeLayer(m));
    markers = [];

    const sel = document.getElementById("curveSelect");
    sel.innerHTML = "";

    curves.forEach((c, i) => {
      const opt = document.createElement("option");
      opt.value = i;
      opt.textContent = `${c.id} (R=${c.radius_m}m, hdg=${c.heading}°)`;
      sel.appendChild(opt);

      const m = L.circleMarker([c.lat, c.lon], {
        radius: 6,
        color: curveColor(c.radius_m),
        fillColor: curveColor(c.radius_m),
        fillOpacity: 0.75
      })
        .addTo(map)
        .bindTooltip(`${c.id} | R=${c.radius_m}m`);

      m.on("click", () => {
        sel.value = i;
        placeVehiclePreview();
      });
      markers.push(m);
    });

    if (curves.length > 0) {
      map.setView([curves[0].lat, curves[0].lon], 15);
      placeVehiclePreview();
      document.getElementById("reason").textContent =
        `Loaded ${curves.length} curves. Pick a curve and click Start Auto-Slow.`;
    } else {
      document.getElementById("reason").textContent =
        "Server returned 0 curves. Run test_50_curves.py once to load curves_real.json.";
    }
  } catch (err) {
    document.getElementById("reason").textContent =
      `Could not reach ${api()}/curves (${err.message}). Make sure uvicorn is running.`;
  }
}

document.getElementById("loadBtn").onclick = loadCurves;

function stopSim() {
  if (timer) clearInterval(timer);
  timer = null;
}

document.getElementById("stopBtn").onclick = stopSim;

document.getElementById("startBtn").onclick = async () => {
  stopSim();
  const idx = document.getElementById("curveSelect").value;
  if (idx === "" || !curves[idx]) {
    document.getElementById("reason").textContent = "Load and select a curve first.";
    return;
  }

  const c = curves[idx];
  const vehicleType = document.getElementById("vehicle").value;
  const condition = document.getElementById("condition").value;
  let speed = Number(document.getElementById("startSpeed").value);
  let dist = Number(document.getElementById("startDist").value);
  const deviceId = `html_demo_${vehicleType}_${Date.now()}`;
  let t = 0;

  speedChart.data.labels = [];
  speedChart.data.datasets[0].data = [];
  speedChart.data.datasets[1].data = [];
  speedChart.update();

  const step = async () => {
    const pos = projectBehind(c, dist);
    if (vehicleMarker) vehicleMarker.setLatLng(pos);
    if (approachLine) approachLine.setLatLngs([pos, [c.lat, c.lon]]);

    const body = {
      device_id: deviceId,
      vehicle_type: vehicleType,
      ts: Math.floor(Date.now() / 1000) + t,
      lat: Number(pos[0].toFixed(6)),
      lon: Number(pos[1].toFixed(6)),
      heading: c.heading,
      speed_kmh: Number(speed.toFixed(1)),
      gps_accuracy_m: 5,
      brake_pressed: false,
      throttle_pct: 80,
      override: false,
      condition: condition
    };

    try {
      const resp = await fetch(`${api()}/speed/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await resp.json();

      const led = data.led || "off";
      const ledBar = document.getElementById("ledBar");
      ledBar.className = `led-bar led-${led}`;
      document.getElementById("levelText").textContent = data.level_name || "CLEAR";
      document.getElementById("ledText").textContent = `LED: ${led.toUpperCase()}`;
      document.getElementById("mSpeed").textContent = `${speed.toFixed(1)} km/h`;
      document.getElementById("mSafe").textContent =
        data.safe_speed_kmh != null ? `${data.safe_speed_kmh} km/h` : "—";
      document.getElementById("mDist").textContent =
        data.distance_m != null ? `${data.distance_m} m` : `${dist.toFixed(1)} m`;
      document.getElementById("mRadius").textContent =
        data.curve_radius_m != null ? `${data.curve_radius_m} m` : `${c.radius_m} m`;
      document.getElementById("mAction").textContent = data.action || "none";
      document.getElementById("mBrake").textContent = data.brake_light ? "ON" : "OFF";
      document.getElementById("reason").textContent = data.reason || "";

      speedChart.data.labels.push(`${t}s`);
      speedChart.data.datasets[0].data.push(Number(speed.toFixed(1)));
      speedChart.data.datasets[1].data.push(data.safe_speed_kmh);
      speedChart.update();

      if (data.speed_cap_kmh != null && data.speed_cap_kmh < speed) {
        speed = data.speed_cap_kmh;
      }
      dist -= speed / 3.6;
      t += 1;

      if (dist <= 5 || t > 30) stopSim();
    } catch (err) {
      document.getElementById("reason").textContent = `API error: ${err.message}`;
      stopSim();
    }
  };

  await step();
  timer = setInterval(step, 800);
};

// Auto-load curves on open
loadCurves();

// ---- SOS connection: send a crash alert for the simulated vehicle ----
document.getElementById("sosBtn").onclick = async () => {
  let lat = null, lon = null;
  if (vehicleMarker) { const p = vehicleMarker.getLatLng(); lat = p.lat; lon = p.lng; }
  else if (curves.length) { lat = curves[0].lat; lon = curves[0].lon; }
  const speed = parseFloat(document.getElementById("mSpeed").textContent);
  const veh = document.getElementById("vehicle").value;
  const out = document.getElementById("reason");
  try {
    const r = await fetch(`${api()}/sos`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_id: "sim-" + veh, trigger: "crash", vehicle_type: veh, lat, lon,
                             speed_kmh: isNaN(speed) ? null : speed, message: "Simulated crash from speed demo" })
    });
    const j = await r.json();
    out.textContent = `SOS sent (ID ${j.id}). Open the SOS Dashboard to see the alert.` +
      (j.nearest_police ? ` Nearest police: ${j.nearest_police.name}, ${j.nearest_police.distance_km} km.` : "");
  } catch (e) {
    out.textContent = `Could not send SOS: ${e.message}. Is the backend running?`;
  }
};
