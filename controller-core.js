(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.UCTCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  function applyDeadzone(x, y, deadzone) {
    x = Number.isFinite(x) ? x : 0;
    y = Number.isFinite(y) ? y : 0;
    const d = clamp(Number(deadzone) || 0, 0, 0.95);
    const magnitude = Math.hypot(x, y);
    if (magnitude <= d || magnitude === 0) return { x: 0, y: 0, magnitude, active: false };
    const scaledMagnitude = Math.min(1, (magnitude - d) / (1 - d));
    const scale = scaledMagnitude / magnitude;
    return { x: x * scale, y: y * scale, magnitude, active: true };
  }

  function computeStickStats(samples) {
    const valid = (samples || []).filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
    if (!valid.length) return null;
    const meanX = valid.reduce((sum, s) => sum + s.x, 0) / valid.length;
    const meanY = valid.reduce((sum, s) => sum + s.y, 0) / valid.length;
    const jitter = Math.sqrt(valid.reduce((sum, s) => sum + ((s.x - meanX) ** 2) + ((s.y - meanY) ** 2), 0) / valid.length);
    const peak = Math.max(...valid.map(s => Math.hypot(s.x, s.y)));
    return {
      samples: valid.length,
      meanX,
      meanY,
      driftPercent: Math.hypot(meanX, meanY) * 100,
      jitterPercent: jitter * 100,
      peakPercent: peak * 100
    };
  }

  function computeCircularity(samples, sectorCount) {
    const bins = Number.isInteger(sectorCount) && sectorCount > 0 ? sectorCount : 12;
    const usable = (samples || []).map(s => ({ x: s.x, y: s.y, r: Math.hypot(s.x, s.y) }))
      .filter(s => Number.isFinite(s.r) && s.r >= 0.12);
    if (usable.length < 8) return null;
    const radii = usable.map(s => s.r);
    const minRadius = Math.min(...radii);
    const maxRadius = Math.max(...radii);
    const sectors = new Set(usable.map(s => {
      const angle = (Math.atan2(-s.y, s.x) + Math.PI * 2) % (Math.PI * 2);
      return Math.floor(angle / (Math.PI * 2) * bins) % bins;
    }));
    return {
      scorePercent: maxRadius ? minRadius / maxRadius * 100 : 0,
      coveragePercent: sectors.size / bins * 100,
      minRadiusPercent: minRadius * 100,
      maxRadiusPercent: maxRadius * 100,
      samples: usable.length,
      coveredSectors: sectors.size,
      totalSectors: bins
    };
  }

  const STANDARD_BUTTONS = [
    "Face sul", "Face leste", "Face oeste", "Face norte",
    "Ombro esquerdo", "Ombro direito", "Gatilho esquerdo", "Gatilho direito",
    "Voltar", "Menu", "Clique analógico esquerdo", "Clique analógico direito",
    "Direcional cima", "Direcional baixo", "Direcional esquerda", "Direcional direita", "Botão central"
  ];

  function buttonName(index, standard) {
    if (standard && index >= 0 && index < STANDARD_BUTTONS.length) return STANDARD_BUTTONS[index];
    return `Botão ${index + 1}`;
  }

  function buttonValue(button) {
    if (typeof button === "number") return clamp(button, 0, 1);
    return clamp(Number(button && button.value) || (button && button.pressed ? 1 : 0), 0, 1);
  }

  function readTrigger(button) {
    return buttonValue(button);
  }

  function apiDataAge(now, timestamp) {
    if (!Number.isFinite(now) || !Number.isFinite(timestamp) || timestamp <= 0 || now < timestamp) return null;
    const age = now - timestamp;
    return age <= 10000 ? age : null;
  }

  function summarizeTimings(samples) {
    const sorted = (samples || []).filter(Number.isFinite).sort((a,b)=>a-b);
    if (!sorted.length) return { count:0,averageMs:null,medianMs:null,p95Ms:null,maxMs:null };
    const median = sorted.length%2 ? sorted[(sorted.length-1)/2] : (sorted[sorted.length/2-1]+sorted[sorted.length/2])/2;
    return {
      count:sorted.length,
      averageMs:sorted.reduce((sum,n)=>sum+n,0)/sorted.length,
      medianMs:median,
      p95Ms:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)],
      maxMs:sorted[sorted.length-1]
    };
  }

  function createSimulatedPad({ axes = [0, 0, 0, 0], pressed = [], buttons = Array(17).fill(0), timestamp = 0 } = {}) {
    const keys = pressed instanceof Set ? pressed : new Set(pressed);
    const outAxes = [0,1,2,3].map(i => clamp(Number(axes[i]) || 0, -1, 1));
    if (keys.has("KeyA")) outAxes[0] = -1;
    if (keys.has("KeyD")) outAxes[0] = 1;
    if (keys.has("KeyW")) outAxes[1] = -1;
    if (keys.has("KeyS")) outAxes[1] = 1;
    if (keys.has("ArrowLeft")) outAxes[2] = -1;
    if (keys.has("ArrowRight")) outAxes[2] = 1;
    if (keys.has("ArrowUp")) outAxes[3] = -1;
    if (keys.has("ArrowDown")) outAxes[3] = 1;
    const outButtons = Array.from({ length: 17 }, (_, i) => {
      const value = clamp(Number(buttons[i]) || 0, 0, 1);
      return { value, pressed: value >= 0.5, touched: value > 0 };
    });
    const keyMap = { KeyJ:0, KeyK:1, KeyU:2, KeyI:3, Digit1:4, Digit2:5, KeyQ:6, KeyE:7, Backspace:8, Enter:9, KeyC:10, KeyV:11, ArrowUp:12, ArrowDown:13, ArrowLeft:14, ArrowRight:15, KeyH:16 };
    Object.entries(keyMap).forEach(([key, index]) => {
      if (keys.has(key)) outButtons[index] = { value: 1, pressed: true, touched: true };
    });
    return { id:"Simulador de controle padrão · Universal Tester", index:-1, mapping:"standard", axes:outAxes, buttons:outButtons, connected:true, timestamp, vibrationActuator:null, hapticActuators:[] };
  }

  function apiUpdateRate(history, now, windowMs) {
    const span = Number(windowMs) > 0 ? Number(windowMs) : 2000;
    const fresh = (history || []).filter(item => Number.isFinite(item.at) && Number.isFinite(item.timestamp) && now - item.at <= span);
    if (fresh.length < 2) return null;
    let changes = 0;
    for (let i = 1; i < fresh.length; i++) {
      if (fresh[i].timestamp !== fresh[i - 1].timestamp) changes++;
    }
    const elapsed = Math.max(1, fresh[fresh.length - 1].at - fresh[0].at);
    return changes * 1000 / elapsed;
  }

  function buildMetricGroups({ appReadHz = null, apiUpdateHz = null, reaction = null, signalRead = null } = {}) {
    return {
      updateTelemetry: {
        appReadHz: Number.isFinite(appReadHz) ? appReadHz : null,
        apiUpdateHz: Number.isFinite(apiUpdateHz) ? apiUpdateHz : null,
        describes: "Leituras da interface e alterações reportadas pela API do navegador; não é polling físico."
      },
      responseTest: {
        ...reaction,
        describes: "Tempo entre o estímulo visual e a leitura de um botão; inclui reação humana, tela e navegador."
      },
      signalReadTest: {
        ...signalRead,
        describes: "Idade da amostra Gamepad API quando lida pelo app, depois que o timestamp informa uma atualização do estado; não mede o instante do toque nem o transporte sem fio."
      },
      physicalLatencyMeasured: false,
      wirelessTransportLatencyMeasured: false
    };
  }

  return {
    clamp,
    applyDeadzone,
    computeStickStats,
    computeCircularity,
    buttonName,
    buttonValue,
    readTrigger,
    apiDataAge,
    summarizeTimings,
    createSimulatedPad,
    apiUpdateRate,
    buildMetricGroups,
    STANDARD_BUTTONS
  };
});

