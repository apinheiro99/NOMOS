/* global document, window, clearTimeout, setTimeout, requestAnimationFrame */
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];

const fixtures = {
  gpt: {
    title: "GPT-only delivery",
    maxActive: "1 Task",
    transition: ["To Do", "In Progress"],
    pills: ["Require Owner", "Assign Role · GPT"],
  },
  "gpt-claude": {
    title: "GPT + Claude delivery",
    maxActive: "1 Task",
    transition: ["To Do", "In Progress"],
    pills: ["Require Owner", "Assign Role · Claude"],
  },
};

const nodeData = {
  todo: { title: "To Do", id: "state.todo", map: "To Do", active: false },
  progress: { title: "In Progress", id: "state.in_progress", map: "In Progress", active: true },
  validation: { title: "Validation", id: "state.validation", map: "GPT Validation", active: true },
  done: { title: "Done", id: "state.done", map: "Done", active: false },
  blocked: { title: "Blocked", id: "state.blocked", map: "Human Decision", active: false },
};

const edges = [
  ["todo", "progress", true],
  ["progress", "validation", true],
  ["validation", "done", true],
  ["progress", "blocked", false],
  ["blocked", "progress", false],
];

let zoom = 1;
let selectedNode = "todo";
let tempNodeCounter = 0;

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 1800);
}

function center(el, stage) {
  const a = el.getBoundingClientRect();
  const b = stage.getBoundingClientRect();
  return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2 };
}

function drawEdges() {
  const stage = $("#graphStage");
  const svg = $("#graphLines");
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#59636f"></path></marker><marker id="arrowActive" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#d6a84a"></path></marker></defs>`;
  for (const [from, to, active] of edges) {
    const a = $(`[data-node="${from}"]`);
    const b = $(`[data-node="${to}"]`);
    if (!a || !b) continue;
    const p1 = center(a, stage);
    const p2 = center(b, stage);
    const dx = Math.max(42, Math.abs(p2.x - p1.x) * .38);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`);
    path.setAttribute("marker-end", active ? "url(#arrowActive)" : "url(#arrow)");
    if (active) path.classList.add("active");
    svg.append(path);
  }
}

function selectNode(id) {
  if (!nodeData[id]) return;
  selectedNode = id;
  $$(".state-node").forEach((el) => el.classList.toggle("selected", el.dataset.node === id));
  const data = nodeData[id];
  $("#inspectorTitle").textContent = data.title;
  $("#stateName").value = data.title;
  $("#stateId").value = data.id;
  $("#mappingSelect").value = data.map;
  $("#activeStateToggle").checked = data.active;
}

function addStateAt(x, y) {
  tempNodeCounter += 1;
  const id = `draft${tempNodeCounter}`;
  nodeData[id] = { title: `Draft State ${tempNodeCounter}`, id: `state.draft_${tempNodeCounter}`, map: "To Do", active: false };
  const node = document.createElement("button");
  node.className = "state-node";
  node.dataset.node = id;
  node.style.left = `${Math.max(12, Math.min(88, x))}%`;
  node.style.top = `${Math.max(12, Math.min(88, y))}%`;
  node.innerHTML = `<span class="node-kicker">DRAFT</span><span class="node-title">${nodeData[id].title}</span><span class="node-map">Unmapped</span><span class="node-port left"></span><span class="node-port right"></span>`;
  $("#graphViewport").append(node);
  wireNode(node);
  selectNode(id);
  drawEdges();
  toast("Draft state added — no backend write performed");
}

function wireNode(node) {
  node.addEventListener("click", () => selectNode(node.dataset.node));
}

function renderSimulation() {
  const ci = $("#ciToggle").checked;
  const owner = $("#ownerToggle").checked;
  const transition = $("#simTransition").value;
  const pass = owner && (transition !== "approve" || ci);
  const steps = [
    [true, "Fresh read", `Observed Taiga state: ${$("#simState").value}`],
    [true, "SelectionPolicy", "Current item is eligible under FIRST / max_active_tasks=1"],
    [owner, "Guard · RequireOwner", owner ? "Owner is resolvable" : "No owner resolved"],
    [transition !== "approve" || ci, "Guard · RequireCIPass", transition !== "approve" ? "Not required for this edge" : (ci ? "CI is passing" : "CI is failing")],
    [pass, "Decision", pass ? "PASS — transition may execute" : "DENY — no external write"],
  ];
  $("#simulationResult").innerHTML = `<div class="result-head"><div><div class="eyebrow">Decision</div><div class="${pass ? "decision-pass" : "decision-deny"}">${pass ? "PASS" : "DENY"}</div></div><span class="status-badge ${pass ? "success" : ""}">${pass ? "Deterministic" : "Fail closed"}</span></div><div class="trace">${steps.map(([ok, name, detail]) => `<div class="trace-step ${ok ? "pass" : "fail"}"><i>${ok ? "✓" : "×"}</i><div><strong>${name}</strong><br>${detail}</div></div>`).join("")}</div>`;
  appendAudit(pass ? "Simulation PASS" : "Simulation DENY", `Transition ${$("#simTransition option:checked").textContent}`);
}

function appendAudit(title, detail) {
  const list = $("#auditList");
  const row = document.createElement("article");
  row.className = "audit-row";
  row.innerHTML = `<time>${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time><div><strong>${title}</strong><p>${detail}</p></div><span class="status-badge">Prototype</span>`;
  list.prepend(row);
}

function switchView(view) {
  $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  $("#workflowView").hidden = view !== "workflow";
  $("#inspector").hidden = view !== "workflow";
  for (const name of ["connectors", "versions", "audit"]) $(`#${name}View`).hidden = view !== name;
}


function applyUiState(state) {
  const panel = $("#stageState");
  const title = $("#stageStateTitle");
  const copy = $("#stageStateCopy");
  panel.className = `stage-state ${state}`;
  if (state === "normal") { panel.hidden = true; return; }
  panel.hidden = false;
  const states = {
    loading: ["Loading workflow", "Reading workflow configuration and connector capabilities…"],
    empty: ["No workflow yet", "Create the first State or apply a versioned project template."],
    error: ["Workflow unavailable", "The prototype keeps the failure explicit instead of showing stale configuration."],
  };
  [title.textContent, copy.textContent] = states[state];
}

function applyFixture(key) {
  const f = fixtures[key];
  $(".workspace-header h1").textContent = f.title;
  const meta = $$(".workspace-meta strong");
  if (meta[2]) meta[2].textContent = f.maxActive;
  $("#transitionCard .pill-row").innerHTML = f.pills.map((p, i) => `<span class="mini-pill ${i === 0 ? "guard" : "effect"}">${p}</span>`).join("");
  toast(`Fixture loaded: ${key === "gpt" ? "GPT-only" : "GPT + Claude"}`);
}

$$(".state-node").forEach(wireNode);
$$(".nav-item").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
$$(".draggable").forEach((el) => el.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", JSON.stringify(el.dataset))));

const stage = $("#graphStage");
stage.addEventListener("dragover", (e) => { e.preventDefault(); stage.classList.add("drag-over"); });
stage.addEventListener("dragleave", () => stage.classList.remove("drag-over"));
stage.addEventListener("drop", (e) => {
  e.preventDefault(); stage.classList.remove("drag-over");
  let data; try { data = JSON.parse(e.dataTransfer.getData("text/plain")); } catch { toast("Unsupported toolbox payload"); return; }
  if (data.tool === "state") {
    const r = stage.getBoundingClientRect();
    addStateAt(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100);
  } else toast(`${data.guard || data.effect || "Pill"} selected — attach it to a Transition in the inspector`);
});

$("#zoomIn").addEventListener("click", () => { zoom = Math.min(1.3, zoom + .1); $("#graphViewport").style.transform = `scale(${zoom})`; $("#zoomLabel").textContent = `${Math.round(zoom * 100)}%`; drawEdges(); });
$("#zoomOut").addEventListener("click", () => { zoom = Math.max(.7, zoom - .1); $("#graphViewport").style.transform = `scale(${zoom})`; $("#zoomLabel").textContent = `${Math.round(zoom * 100)}%`; drawEdges(); });
$("#fitBtn").addEventListener("click", () => { zoom = 1; $("#graphViewport").style.transform = "scale(1)"; $("#zoomLabel").textContent = "100%"; drawEdges(); });
$("#simulateTopBtn").addEventListener("click", () => { $("#simulationDrawer").classList.add("open"); $("#simulationDrawer").scrollIntoView({ behavior: "smooth", block: "nearest" }); });
$("#closeSimulation").addEventListener("click", () => $("#simulationDrawer").classList.remove("open"));
$("#runSimulation").addEventListener("click", renderSimulation);
$("#fixtureSelect").addEventListener("change", (e) => applyFixture(e.target.value));
$("#uiStateSelect").addEventListener("change", (e) => applyUiState(e.target.value));
$("#activateBtn").addEventListener("click", () => toast("Prototype only — activation is intentionally mocked"));
$("#selectTransition").addEventListener("click", () => { $("#inspectorTitle").textContent = "To Do → In Progress"; toast("Transition inspector selected"); });
$("#stateName").addEventListener("input", (e) => { const d = nodeData[selectedNode]; if (!d) return; d.title = e.target.value; const n = $(`[data-node="${selectedNode}"] .node-title`); if (n) n.textContent = d.title; $("#inspectorTitle").textContent = d.title; });
$("#mappingSelect").addEventListener("change", (e) => { const d = nodeData[selectedNode]; if (!d) return; d.map = e.target.value; const n = $(`[data-node="${selectedNode}"] .node-map`); if (n) n.textContent = `Taiga · ${d.map}`; });
$("#activeStateToggle").addEventListener("change", (e) => { if (nodeData[selectedNode]) nodeData[selectedNode].active = e.target.checked; });

window.addEventListener("resize", drawEdges);
requestAnimationFrame(() => { drawEdges(); selectNode("todo"); applyFixture("gpt"); applyUiState("normal"); appendAudit("Prototype loaded", "Executable UX fixture initialized"); });
