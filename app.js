(() => {
  "use strict";
  const C = window.UCTCore;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const loadDeadzone = () => { try { const n=Number(localStorage.getItem("uct-deadzone")); return n>0&&n<=.3?n:.08; } catch (_) { return .08; } };
  const state = {
    mode: "sim", selectedIndex: null, devices: [], deadzone: loadDeadzone(),
    calibration: { left: null, right: null }, calibrating: null, calibrationSamples: [],
    circleRun: null, delay: { running: false, trials: [], target: 5, timer: null, awaiting: false, cueAt: 0, cue: false },
    arrivalTest: { active:false, target:20, presses:0, samples:[], lastTimestamp:0, connection:"wireless", results:{wireless:null,wired:null}, unsupported:0 },
    apiHistory: [], apiRate: null, appReadHz: 0, frameCount: 0, frameWindowAt: performance.now(),
    lastFrameAt: 0, previousTimestamp: null, previousButtons: [], pressedEdges: [],
    simPressed: new Set(), simButtons: Array(17).fill(0), simAxes: [0, 0, 0, 0],
    buttonPressCount: 0, lastButtonSignature: "", toastTimer: null, vibration: "Indisponível",
    testResult: "Aguardando calibração", reportDate: null
  };

  const PAGES = ["overview", "sticks", "buttons", "delay", "report"];
  const PAGE_NAMES = { overview: "Visão geral", sticks: "Analógicos", buttons: "Botões e gatilhos", delay: "Medidor de delay", report: "Relatório" };
  const STD_KEYS = ["south", "east", "west", "north", "lb", "rb", "lt", "rt", "back", "start", "ls", "rs", "up", "down", "left", "right", "home"];
  const SIM_KEY_HINTS = ["J", "K", "U", "I", "1", "2", "Q", "E", "Backspace", "Enter", "C", "V", "↑", "↓", "←", "→", "H"];
  const safePad = () => {
    if (state.mode === "sim") return simulatedPad();
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    if (state.selectedIndex === null) return pads.find(Boolean) || null;
    return pads.find(p => p && p.index === state.selectedIndex) || null;
  };

  function simulatedPad() {
    return C.createSimulatedPad({axes:state.simAxes,pressed:state.simPressed,buttons:state.simButtons,timestamp:performance.now()});
  }

  function getPads() {
    if (!navigator.getGamepads) return [];
    try { return Array.from(navigator.getGamepads()).filter(Boolean); } catch (_) { return []; }
  }

  function showToast(message, type = "info") {
    const box = $("toast"); box.textContent = message; box.className = `toast show ${type}`;
    clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => { box.className = "toast"; }, 3200);
  }

  function selectPage(page) {
    if (!PAGES.includes(page)) return;
    document.querySelectorAll(".nav-item").forEach(btn => btn.classList.toggle("active", btn.dataset.page === page));
    document.querySelectorAll(".page").forEach(panel => panel.classList.toggle("active", panel.id === `page-${page}`));
    $("page-title").textContent = PAGE_NAMES[page];
    if (page === "report") updateReportPreview();
  }

  function setMode(mode) {
    if (mode === "physical" && !navigator.getGamepads) {
      showToast("Este navegador não disponibiliza acesso a controles. Tente Edge ou Chrome.", "warn"); return;
    }
    if (state.mode !== mode) resetInputMeasurements();
    state.mode = mode;
    if (mode === "physical") {
      const pads = getPads(); state.selectedIndex = pads.length ? pads[0].index : null;
      if (!pads.length) showToast("Conecte o controle e pressione um botão para o navegador reconhecê-lo.");
    } else {
      state.selectedIndex = null;
      showToast("Simulador ativo: WASD e setas movem os analógicos; use J/K/U/I para os botões faciais.");
    }
    $("mode-sim").classList.toggle("selected", mode === "sim");
    $("mode-real").classList.toggle("selected", mode === "physical");
    renderDeviceSelect(); renderConnection(); updateSimPanel(); updateReportPreview();
  }

  function renderDeviceSelect() {
    const select = $("device-select");
    if (state.mode === "sim") {
      select.innerHTML = '<option value="sim">Simulador de controle padrão</option>';
      select.disabled = true; return;
    }
    const pads = getPads(); state.devices = pads;
    const previous = state.selectedIndex;
    if (!pads.some(p => p.index === state.selectedIndex)) state.selectedIndex = pads.length ? pads[0].index : null;
    select.innerHTML = "";
    if (!pads.length) {
      const option = document.createElement("option"); option.value = ""; option.textContent = "Nenhum controle detectado"; select.append(option); select.disabled = true; return;
    }
    pads.forEach((pad, i) => {
      const option = document.createElement("option"); option.value = String(pad.index); option.textContent = `${i + 1}. ${pad.id || "Controle sem identificação"}`;
      option.selected = pad.index === state.selectedIndex; select.append(option);
    });
    select.disabled = false;
    if (previous !== state.selectedIndex && previous !== null) showToast("O controle selecionado foi desconectado; a seleção foi atualizada.", "warn");
  }

  function renderConnection(pad = safePad()) {
    const connected = Boolean(pad && pad.connected !== false);
    if (state.mode === "physical") state.vibration = getVibrationActuator(pad) ? "Disponível" : "Não suportada";
    $("connection-dot").classList.toggle("online", connected);
    $("connection-label").textContent = connected ? (state.mode === "sim" ? "Simulador ativo" : "Controle conectado") : "Aguardando controle";
    $("device-name").textContent = connected ? (pad.id || "Controle detectado") : "Nenhum controle detectado";
    $("device-mode").textContent = connected ? (state.mode === "sim" ? "MODO DE SIMULAÇÃO" : (pad.mapping === "standard" ? "MAPEAMENTO PADRÃO" : "MAPEAMENTO GENÉRICO")) : "CONECTE OU ATIVE O SIMULADOR";
    $("device-meta").textContent = connected ? `${pad.axes.length} eixos · ${pad.buttons.length} botões · ${pad.mapping === "standard" ? "layout padronizado" : "layout do fabricante"}` : "A detecção pode exigir que você pressione um botão uma vez.";
    $("status-caption").textContent = connected ? "Sinal recebido pelo navegador" : "Entrada em espera";
    $("map-type").textContent = connected ? (pad.mapping === "standard" ? "Padrão" : "Genérico") : "—";
    $("button-count").textContent = connected ? pad.buttons.length : "—";
    $("vibration-status").textContent = state.mode === "sim" ? "Simulação" : state.vibration;
    $("vibration-button").disabled = !(state.mode === "physical" && getVibrationActuator(pad));
    $("disconnect-hint").classList.toggle("hidden", connected);
    $("device-select").classList.toggle("hidden", state.mode === "sim");
    $("mode-sim").classList.toggle("selected", state.mode === "sim");
    $("mode-real").classList.toggle("selected", state.mode === "physical");
  }

  function getVibrationActuator(pad) {
    if (!pad) return null;
    return pad.vibrationActuator || (pad.hapticActuators && pad.hapticActuators[0]) || null;
  }

  function currentStick(pad, which) {
    const idx = which === "left" ? 0 : 2;
    const x = Number(pad && pad.axes && pad.axes[idx]) || 0;
    const y = Number(pad && pad.axes && pad.axes[idx + 1]) || 0;
    const filtered = C.applyDeadzone(x, y, state.deadzone);
    return { x, y, dx: filtered.x, dy: filtered.y, magnitude: Math.hypot(x, y), active: filtered.active };
  }

  function drawStick(canvas, stick, calibration) {
    const rect = canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d"); ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, r = Math.min(w, h) * .38;
    ctx.strokeStyle = "rgba(139,151,189,.14)"; ctx.lineWidth = dpr;
    [1, .7, .4].forEach(ratio => { ctx.beginPath(); ctx.arc(cx, cy, r * ratio, 0, Math.PI * 2); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(cx-r,cy); ctx.lineTo(cx+r,cy); ctx.moveTo(cx,cy-r); ctx.lineTo(cx,cy+r); ctx.stroke();
    ctx.strokeStyle = "rgba(137,99,255,.65)"; ctx.beginPath(); ctx.arc(cx, cy, r * state.deadzone, 0, Math.PI * 2); ctx.stroke();
    if (calibration) { ctx.fillStyle = "rgba(255,200,92,.75)"; ctx.beginPath(); ctx.arc(cx + calibration.meanX*r, cy + calibration.meanY*r, 4*dpr, 0, Math.PI*2); ctx.fill(); }
    const x = C.clamp(stick.dx || 0, -1, 1), y = C.clamp(stick.dy || 0, -1, 1);
    const px = cx + x*r, py = cy + y*r;
    ctx.strokeStyle = "rgba(73,217,255,.4)"; ctx.lineWidth = 2*dpr; ctx.beginPath(); ctx.moveTo(cx,cy); ctx.lineTo(px,py); ctx.stroke();
    ctx.shadowBlur = 18*dpr; ctx.shadowColor = "#45e1ff"; ctx.fillStyle = "#70f1ff"; ctx.beginPath(); ctx.arc(px,py,7*dpr,0,Math.PI*2); ctx.fill(); ctx.shadowBlur = 0;
  }

  function renderSticks(pad) {
    const left = currentStick(pad || {axes:[]}, "left"); const right = currentStick(pad || {axes:[]}, "right");
    drawStick($("stick-left-preview"), left, state.calibration.left); drawStick($("stick-right-preview"), right, state.calibration.right);
    drawStick($("stick-left-tool"), left, state.calibration.left); drawStick($("stick-right-tool"), right, state.calibration.right);
    $("left-values-preview").textContent = $("left-values-tool").textContent = `X ${left.x.toFixed(3)}  ·  Y ${left.y.toFixed(3)}`;
    $("right-values-preview").textContent = $("right-values-tool").textContent = `X ${right.x.toFixed(3)}  ·  Y ${right.y.toFixed(3)}`;
    $("left-effective-preview").textContent = `Zona efetiva ${Math.round(Math.hypot(left.dx,left.dy)*100)}%`;
    $("right-effective-preview").textContent = `Zona efetiva ${Math.round(Math.hypot(right.dx,right.dy)*100)}%`;
    $("left-effective-tool").textContent = `Zona efetiva ${Math.round(Math.hypot(left.dx,left.dy)*100)}%`;
    $("right-effective-tool").textContent = `Zona efetiva ${Math.round(Math.hypot(right.dx,right.dy)*100)}%`;
    $("stick-left-live").textContent = `${Math.round(Math.hypot(left.x,left.y)*100)}%`;
    $("stick-right-live").textContent = `${Math.round(Math.hypot(right.x,right.y)*100)}%`;
  }

  function paintMeter(id, value, labelId) {
    if (value === null || !Number.isFinite(Number(value))) { $(id).style.width="0%"; $(labelId).textContent="—"; return; }
    const pct = Math.round(C.clamp(Number(value)||0,0,1)*100);
    $(id).style.width = `${pct}%`; $(labelId).textContent = `${pct}%`;
  }

  function renderButtons(pad) {
    const buttons = pad ? pad.buttons : [];
    const standard = Boolean(pad && pad.mapping === "standard");
    document.querySelectorAll(".controller-map [data-button]").forEach(node => {
      const i = Number(node.dataset.button), b = buttons[i], on = Boolean(b && (b.pressed || C.buttonValue(b) > .5));
      node.classList.toggle("pressed", on);
      node.setAttribute("aria-label", `${C.buttonName(i, standard)}${on ? ", pressionado" : ""}`);
      const hint = node.querySelector("small"); if (hint) hint.textContent = state.mode === "sim" ? (SIM_KEY_HINTS[i] || "") : (standard ? `B${i+1}` : `#${i+1}`);
    });
    const left = standard ? C.readTrigger(buttons[6]) : null;
    const right = standard ? C.readTrigger(buttons[7]) : null;
    paintMeter("trigger-left-bar", left, "trigger-left-value"); paintMeter("trigger-right-bar", right, "trigger-right-value");
    const activeCount = `${buttons.filter(b=>b && (b.pressed || C.buttonValue(b)>.5)).length} ativos`;
    $("buttons-count-live").textContent = activeCount; $("buttons-count-overview").textContent = activeCount;
    $("trigger-left-map-value").textContent = left===null ? "—" : `${Math.round(left*100)}%`; $("trigger-right-map-value").textContent = right===null ? "—" : `${Math.round(right*100)}%`;
    $("controller-map").classList.toggle("generic-layout",Boolean(pad&&!standard));
    const buttonSignature=buttons.map(b=>b?`${C.buttonValue(b).toFixed(2)}:${b.pressed?1:0}`:"-").join("|");
    if (buttonSignature!==state.lastButtonSignature) {
      state.lastButtonSignature=buttonSignature;
      $("raw-buttons").innerHTML=buttons.map((b,i)=>{
        const value=C.buttonValue(b),pressed=Boolean(b&&(b.pressed||value>.5));
        const name=C.buttonName(i,standard);
        return `<span class="raw-button${pressed?" pressed":""}"><i></i><span>${name}</span><b>${Math.round(value*100)}%</b></span>`;
      }).join("")||'<span class="muted">Nenhum botão reportado</span>';
    }
    $("input-layout-note").textContent = !pad ? "Conecte um controle ou use o simulador." : standard ? "Layout padrão mapeado pela API. Gatilhos exibidos apenas quando o navegador reconhece esse layout." : "Layout genérico: o mapa não atribui funções; confira botões e eixos numerados abaixo.";
    const axes = pad ? Array.from(pad.axes) : [];
    const axisHost = $("axis-list");
    if (!pad) axisHost.innerHTML = '<span class="muted">Aguardando dados…</span>';
    else axisHost.innerHTML = axes.map((v,i)=>`<span class="axis-tag">Eixo ${i+1}<b>${Number(v).toFixed(3)}</b></span>`).join("") || '<span class="muted">Nenhum eixo reportado</span>';
  }

  function renderResponsePage() {
    const d = state.delay;
    $("delay-count").textContent = `${d.trials.length} / ${d.target}`;
    const sorted = [...d.trials].sort((a,b)=>a-b);
    const avg = sorted.length ? sorted.reduce((s,n)=>s+n,0)/sorted.length : null;
    const median = sorted.length ? (sorted.length%2 ? sorted[(sorted.length-1)/2] : (sorted[sorted.length/2-1]+sorted[sorted.length/2])/2) : null;
    $("delay-average").textContent = avg===null ? "—" : `${Math.round(avg)} ms`;
    $("delay-median").textContent = median===null ? "—" : `${Math.round(median)} ms`;
    $("delay-best").textContent = sorted.length ? `${Math.round(sorted[0])} ms` : "—";
    $("delay-status").textContent = d.running ? (d.cue ? "AGORA! Pressione um botão" : "Aguarde o estímulo…") : (d.trials.length ? (d.trials.length >= d.target ? "Teste concluído" : "Pronto para continuar") : "Pronto para iniciar");
    $("delay-cue").classList.toggle("cue-on", Boolean(d.cue));
    $("delay-start").textContent = d.running ? "Parar teste" : (d.trials.length ? "Continuar teste" : "Iniciar teste de reação");
    const list = $("delay-results");
    list.innerHTML = d.trials.length ? d.trials.map((ms,i)=>`<li><span>Tentativa ${i+1}</span><b>${Math.round(ms)} ms</b></li>`).join("") : '<li class="empty-row">As tentativas aparecerão aqui.</li>';
  }

  function renderArrivalTest() {
    const t=state.arrivalTest, summary=C.summarizeTimings(t.samples);
    $("arrival-count").textContent=`${t.presses} / ${t.target} pressões`;
    $("arrival-average").textContent=summary.averageMs===null?"—":`${summary.averageMs.toFixed(1)} ms`;
    $("arrival-median").textContent=summary.medianMs===null?"—":`${summary.medianMs.toFixed(1)} ms`;
    $("arrival-p95").textContent=summary.p95Ms===null?"—":`${summary.p95Ms.toFixed(1)} ms`;
    $("arrival-start").textContent=t.active?"Parar medição":"Iniciar medição de 20 pressões";
    $("arrival-connection").disabled=t.active;
    const label=t.connection==="wireless"?"Sem fio":t.connection==="wired"?"Cabo USB":"Outra conexão";
    if(t.active) $("arrival-status").textContent=`Pressione e solte qualquer botão · ${t.samples.length} leitura(s) com timestamp`;
    else if(t.presses>=t.target&&summary.count===0) $("arrival-status").textContent="Este navegador não forneceu timestamps utilizáveis. A latência sem fio não foi medida.";
    else if(t.presses>=t.target) $("arrival-status").textContent=`Medição concluída · conexão marcada: ${label} · ${summary.count} amostras válidas`;
    else if(t.presses>0) $("arrival-status").textContent=`Medição interrompida · conexão marcada: ${label} · ${summary.count} amostras válidas`;
    else $("arrival-status").textContent="Conecte um controle físico e mantenha-o na conexão que quer observar.";
    const wireless=t.results.wireless, wired=t.results.wired;
    const w=wireless&&wireless.medianMs!==null?`${wireless.medianMs.toFixed(1)} ms`:"—";
    const u=wired&&wired.medianMs!==null?`${wired.medianMs.toFixed(1)} ms`:"—";
    $("arrival-compare").textContent=`Amostra API→app (conexão marcada manualmente): sem fio ${w}  ·  cabo USB ${u}`;
  }

  function updateTelemetry() {
    $("app-read-rate").textContent = `${Math.round(state.appReadHz)} Hz`;
    $("api-update-rate").textContent = state.apiRate === null ? "—" : `${Math.round(state.apiRate)} Hz`;
  }

  function recordPadTimestamp(pad, now) {
    const t = pad && Number(pad.timestamp);
    if (!Number.isFinite(t) || t <= 0) return;
    if (t !== state.previousTimestamp) state.apiHistory.push({ at: now, timestamp: t });
    state.previousTimestamp = t;
    state.apiHistory = state.apiHistory.filter(p => now - p.at <= 4000);
    state.apiRate = C.apiUpdateRate(state.apiHistory, now, 2000);
  }

  function pollEdges(pad, now) {
    const buttons = pad ? pad.buttons : [];
    const current = buttons.map(b=>Boolean(b && (b.pressed || C.buttonValue(b) > .5)));
    const edges = [];
    current.forEach((v,i)=>{ if (v && !state.previousButtons[i]) edges.push(i); });
    state.previousButtons = current;
    if (edges.length) state.buttonPressCount += edges.length;
    state.pressedEdges = edges;
    if (state.arrivalTest.active && pad && state.mode === "physical") {
      const t=state.arrivalTest, timestamp=Number(pad.timestamp);
      const timestampChanged=Number.isFinite(timestamp)&&timestamp>0&&timestamp!==t.lastTimestamp;
      if(edges.length) {
        t.presses++;
        if(timestampChanged) {
          const age=C.apiDataAge(now,timestamp);
          if(age!==null) t.samples.push(age); else t.unsupported++;
        } else t.unsupported++;
        if(t.presses>=t.target) {
          t.active=false;
          const summary=C.summarizeTimings(t.samples);
          t.results[t.connection]=summary;
          showToast(summary.count?"Medição de leitura concluída.":"Sem timestamp utilizável; não foi possível calcular a idade da amostra.",summary.count?"success":"warn");
        }
      }
      if(Number.isFinite(timestamp)&&timestamp>0) t.lastTimestamp=timestamp;
      renderArrivalTest();
    }
    if (state.delay.running && state.delay.cue && edges.length) {
      state.delay.trials.push(now - state.delay.cueAt); state.delay.cue = false;
      if (state.delay.trials.length >= state.delay.target) {
        state.delay.running = false; clearTimeout(state.delay.timer); showToast("Teste de reação concluído.", "success");
      } else {
        showToast(`Resposta registrada. ${state.delay.target - state.delay.trials.length} tentativa(s) restante(s).`, "success");
        scheduleNextTrial();
      }
      renderResponsePage();
      renderArrivalTest();
    }
  }

  function calibrationTick(pad) {
    if (!state.calibrating || !pad) return;
    const index = state.calibrating === "left" ? 0 : 2;
    state.calibrationSamples.push({ x: Number(pad.axes[index])||0, y: Number(pad.axes[index+1])||0 });
    const elapsed = performance.now() - state.calibrationStarted;
    $("calibration-progress").style.width = `${Math.min(100,elapsed/3000*100)}%`;
    if (elapsed >= 3000) {
      const stats = C.computeStickStats(state.calibrationSamples);
      state.calibration[state.calibrating] = stats;
      state.calibrating = null; state.calibrationSamples = [];
      $("calibration-progress").style.width = "0%";
      $("calibration-result").textContent = stats ? `Centro observado X ${stats.meanX.toFixed(3)} · Y ${stats.meanY.toFixed(3)} · drift ${stats.driftPercent.toFixed(2)}% · jitter ${stats.jitterPercent.toFixed(2)}% · ${stats.samples} amostras` : "Não foi possível calibrar.";
      const flag = stats && stats.driftPercent > state.deadzone*100 ? "acima da zona morta atual" : "dentro da zona morta atual";
      state.testResult = stats ? `Drift ${stats.driftPercent.toFixed(2)}%, jitter ${stats.jitterPercent.toFixed(2)}% (${flag})` : "Sem amostras";
      showToast("Calibração concluída.", "success"); updateReportPreview();
    }
  }

  function circularityTick(pad, now) {
    if (!state.circleRun || !pad) return;
    const x = Number(pad.axes[0])||0, y = Number(pad.axes[1])||0;
    state.circleRun.samples.push({x,y});
    const remaining = Math.max(0, state.circleRun.endsAt-now);
    $("circle-progress").style.width = `${100 - remaining/10000*100}%`;
    $("circle-countdown").textContent = `${(remaining/1000).toFixed(1)} s`;
    if (now >= state.circleRun.endsAt) {
      const result = C.computeCircularity(state.circleRun.samples, 12);
      state.circleRun = null; $("circle-progress").style.width="0%";
      $("circle-countdown").textContent = "Finalizado";
      $("circularity-score").textContent = result ? (result.coveragePercent<75?"Incompleto":`${Math.round(result.scorePercent)}%`) : "Sem dados";
      $("circularity-coverage").textContent = result ? `${Math.round(result.coveragePercent)}% de cobertura angular · uniformidade radial min/máx` : "Faça voltas completas com o analógico esquerdo.";
      state.circularity = result; updateReportPreview();
      showToast(result ? "Teste de circularidade concluído." : "Mova o analógico durante o teste para registrar dados.", result ? "success" : "warn");
    }
  }

  function tick(now) {
    state.frameCount++;
    const pad = safePad();
    if (now-state.frameWindowAt >= 1000) {
      state.appReadHz = state.frameCount*1000/(now-state.frameWindowAt); state.frameCount=0; state.frameWindowAt=now;
    }
    if (state.mode === "sim") { state.apiRate=null; state.apiHistory=[]; state.previousTimestamp=null; }
    else recordPadTimestamp(pad,now);
    pollEdges(pad,now); calibrationTick(pad); circularityTick(pad,now);
    renderConnection(pad); renderSticks(pad); renderButtons(pad); updateTelemetry();
    if (now-state.lastFrameAt > 500) renderResponsePage();
    state.lastFrameAt=now;
    requestAnimationFrame(tick);
  }

  function startCalibration(which) {
    if (!safePad()) { showToast("Conecte ou ative um controle antes de calibrar.", "warn"); return; }
    state.calibrating=which; state.calibrationStarted=performance.now(); state.calibrationSamples=[];
    $("calibration-result").textContent = `Calibrando analógico ${which === "left" ? "esquerdo" : "direito"}… deixe-o solto.`;
    showToast("Deixe o analógico centralizado e sem tocar por 3 segundos.");
  }

  function startCircleTest() {
    if (!safePad()) { showToast("Conecte ou ative um controle antes do teste.", "warn"); return; }
    state.circleRun={samples:[],endsAt:performance.now()+10000};
    $("circularity-score").textContent="Medindo…"; $("circularity-coverage").textContent="Faça 2–3 voltas completas no limite do analógico esquerdo.";
    showToast("Gire o analógico esquerdo em círculos completos por 10 segundos.");
  }

  function anyButtonHeld(pad) { return Boolean(pad && pad.buttons.some(b=>b && (b.pressed || C.buttonValue(b)>.5))); }
  function scheduleNextTrial() {
    clearTimeout(state.delay.timer); state.delay.cue=false; state.delay.awaiting=true;
    const wait = 900 + Math.random()*1900;
    state.delay.timer=setTimeout(()=>{
      if (!state.delay.running) return;
      const pad=safePad();
      if (!pad || anyButtonHeld(pad)) { scheduleNextTrial(); return; }
      state.delay.awaiting=false; state.delay.cue=true; state.delay.cueAt=performance.now();
      renderResponsePage();
    },wait);
    renderResponsePage();
  }

  function toggleDelayTest() {
    if(!state.delay.running&&state.arrivalTest.active){showToast("Encerre a medição de chegada antes do teste de reação visual.","warn");return;}
    if (state.delay.running) {
      state.delay.running=false; state.delay.cue=false; clearTimeout(state.delay.timer); renderResponsePage(); showToast("Teste interrompido."); return;
    }
    if (!safePad()) { showToast("Conecte ou ative um controle antes do teste.", "warn"); return; }
    if (state.delay.trials.length>=state.delay.target) state.delay.trials=[];
    state.delay.running=true; state.delay.cue=false; scheduleNextTrial();
    showToast("Olhe para o estímulo e pressione qualquer botão do controle o mais rápido possível.");
  }

  function toggleArrivalTest() {
    const t=state.arrivalTest;
    if(t.active) {t.active=false;renderArrivalTest();showToast("Medição de leitura interrompida.");return;}
    if(state.delay.running){showToast("Encerre o teste de reação visual antes da medição de chegada.","warn");return;}
    const pad=safePad();
    if(state.mode!=="physical"||!pad) {showToast("Para medir a atualização recebida, conecte um controle físico e selecione Controle físico.","warn");return;}
    t.connection=$("arrival-connection").value; t.active=true; t.presses=0; t.samples=[]; t.unsupported=0;
    t.lastTimestamp=Number(pad.timestamp)||0;
    renderArrivalTest();
    showToast("Pressione e solte qualquer botão 20 vezes, sem mover os analógicos.");
  }

  async function runVibration() {
    const pad=safePad(), actuator=getVibrationActuator(pad);
    if (!pad || !actuator) { showToast("Este controle ou navegador não oferece vibração via API.", "warn"); return; }
    try {
      let result;
      if (typeof actuator.playEffect === "function") result=await actuator.playEffect("dual-rumble",{duration:450,strongMagnitude:.45,weakMagnitude:.3});
      else if (typeof actuator.pulse === "function") result=await actuator.pulse(.5,450);
      else throw new Error("Método de vibração não disponível");
      state.vibration=result===false?"Não suportada":"Disponível";
      showToast(result===false?"O controle recusou o teste de vibração.":"Comando de vibração enviado.",result===false?"warn":"success");
    } catch (err) { state.vibration="Não suportada"; showToast("O navegador ou driver recusou a vibração deste controle.","warn"); }
  }

  function setDeadzone(raw) {
    state.deadzone=C.clamp(Number(raw)/100,0,.3);
    try { localStorage.setItem("uct-deadzone",String(state.deadzone)); } catch (_) { /* armazenamento opcional */ }
    $("deadzone-value").textContent=`${Math.round(state.deadzone*100)}%`;
  }

  function resetInputMeasurements() {
    clearTimeout(state.delay.timer);
    state.calibration={left:null,right:null}; state.calibrating=null; state.calibrationSamples=[];
    state.circleRun=null; state.circularity=null; state.delay.running=false; state.delay.cue=false;
    state.delay.awaiting=false; state.delay.trials=[]; state.previousButtons=[];
    state.arrivalTest.active=false;state.arrivalTest.presses=0;state.arrivalTest.samples=[];state.arrivalTest.lastTimestamp=0;state.arrivalTest.unsupported=0;state.arrivalTest.results={wireless:null,wired:null};
    state.previousTimestamp=null; state.apiHistory=[]; state.apiRate=null; state.lastButtonSignature="";
    state.testResult="Aguardando calibração"; state.vibration="Indisponível";
    $("calibration-progress").style.width="0%"; $("circle-progress").style.width="0%";
    $("calibration-result").textContent="A calibração de 3 segundos coleta o desvio médio e o jitter enquanto o analógico fica solto.";
    $("circularity-score").textContent="—"; $("circularity-coverage").textContent="Cobertura do arco em 12 setores";
    $("circle-countdown").textContent="Pronto para iniciar"; renderResponsePage(); renderArrivalTest(); updateReportPreview();
  }

  function updateSimPanel() {
    $("sim-panel").classList.toggle("hidden",state.mode!=="sim");
    if (state.mode!=="sim") return;
    state.simAxes=[0,0,0,0];
    ["sim-lx","sim-ly","sim-rx","sim-ry"].forEach(id=>$(id).value=0);
  }

  function escapeHtml(value) { return String(value??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function buildReportData() {
    const pad=safePad();
    const arrivalSummary=C.summarizeTimings(state.arrivalTest.samples);
    const groups=C.buildMetricGroups({appReadHz:state.appReadHz,apiUpdateHz:state.apiRate,reaction:state.delay.trials.length?{
      trials:state.delay.trials.map(Math.round),averageMs:Math.round(state.delay.trials.reduce((a,b)=>a+b,0)/state.delay.trials.length),
      bestMs:Math.round(Math.min(...state.delay.trials)),count:state.delay.trials.length
    }:{trials:[],averageMs:null,bestMs:null,count:0},signalRead:{...arrivalSummary,connectionMarked:state.arrivalTest.connection,connectionLabel:state.arrivalTest.connection==="wireless"?"Sem fio":state.arrivalTest.connection==="wired"?"Cabo USB":"Outra conexão",samples:state.arrivalTest.samples.map(n=>Number(n.toFixed(2))),comparisons:{wirelessMedianMs:state.arrivalTest.results.wireless?.medianMs??null,wiredMedianMs:state.arrivalTest.results.wired?.medianMs??null}}});
    const sticks={};
    ["left","right"].forEach(side=>{const cal=state.calibration[side]; sticks[side]=cal?{
      driftPercent:Number(cal.driftPercent.toFixed(3)),jitterPercent:Number(cal.jitterPercent.toFixed(3)),peakPercent:Number(cal.peakPercent.toFixed(3)),samples:cal.samples
    }:null;});
    return {
      app:"Universal Controller Tester PRO",generatedAt:new Date().toISOString(),mode:state.mode,
      device:pad?{name:pad.id||"Controle detectado",mapping:pad.mapping||"genérico",axes:pad.axes.length,axisValues:Array.from(pad.axes,Number),buttons:pad.buttons.length,pressedButtons:pad.buttons.map((b,i)=>b&&(b.pressed||C.buttonValue(b)>.5)?i+1:null).filter(Boolean)}:null,
      deadzonePercent:Math.round(state.deadzone*100),stickCalibration:sticks,circularity:state.circularity||null,
      updateTelemetry:groups.updateTelemetry,responseTest:groups.responseTest,signalReadTest:groups.signalReadTest,physicalLatencyMeasured:groups.physicalLatencyMeasured,wirelessTransportLatencyMeasured:groups.wirelessTransportLatencyMeasured,
      vibrationSupport:state.mode==="sim"?"Simulação":state.vibration,testNotes:["A zona morta é aplicada apenas à visualização do app; não altera o firmware nem as configurações do controle.","O teste de resposta inclui a reação da pessoa, a tela e a leitura do navegador. Não mede latência física do controle.","A idade da amostra API→app só é calculada quando o navegador fornece timestamp utilizável; não mede o instante do toque nem a transmissão sem fio.","As métricas de atualização indicam o ritmo de leitura do app e as alterações de timestamp expostas pela API; não equivalem ao polling rate do hardware."],
      driftTestSummary:state.testResult
    };
  }

  function updateReportPreview() {
    const d=buildReportData();
    $("report-device").textContent=d.device?d.device.name:"Nenhum dispositivo ativo";
    $("report-summary").textContent=`${d.stickCalibration.left?`Drift E ${d.stickCalibration.left.driftPercent.toFixed(2)}%`:"Drift E —"} · ${d.stickCalibration.right?`Drift D ${d.stickCalibration.right.driftPercent.toFixed(2)}%`:"Drift D —"} · ${d.responseTest.count} tentativa(s) de reação · ${d.signalReadTest.count} amostra(s) API→app`;
    $("report-generated").textContent=`Dados atualizados em ${new Date().toLocaleString("pt-BR")}`;
  }

  function exportReport() {
    const data=buildReportData();
    const rows=[
      ["Relatório de diagnóstico · Universal Controller Tester PRO", ""],
      ["Gerado em",new Date(data.generatedAt).toLocaleString("pt-BR")],
      ["Dispositivo",data.device?.name||"Não conectado"],["Modo",data.mode==="sim"?"Simulador":"Controle conectado"],
      ["Mapeamento",data.device?.mapping||"—"],["Eixos reportados",data.device?.axes??"—"],["Botões reportados",data.device?.buttons??"—"],
      ["Botões ativos (número)",data.device?.pressedButtons.join(", ")||"Nenhum"],
      ["Leituras atuais dos eixos",data.device?.axisValues.map((v,i)=>`E${i+1}: ${Number(v).toFixed(3)}`).join(" · ")||"—"],
      ["Zona morta visual",`${data.deadzonePercent}%`],
      ["Drift analógico esquerdo",data.stickCalibration.left?`${data.stickCalibration.left.driftPercent}%`:"Não medido"],
      ["Jitter analógico esquerdo",data.stickCalibration.left?`${data.stickCalibration.left.jitterPercent}%`:"Não medido"],
      ["Drift analógico direito",data.stickCalibration.right?`${data.stickCalibration.right.driftPercent}%`:"Não medido"],
      ["Jitter analógico direito",data.stickCalibration.right?`${data.stickCalibration.right.jitterPercent}%`:"Não medido"],
      ["Uniformidade radial (proxy)",data.circularity?`${data.circularity.scorePercent.toFixed(1)}% · cobertura ${data.circularity.coveragePercent.toFixed(1)}%`:"Não medida"],
      ["Leitura da interface",data.updateTelemetry.appReadHz===null?"—":`${data.updateTelemetry.appReadHz.toFixed(1)} leituras/s`],
      ["Atualizações reportadas pela API",data.updateTelemetry.apiUpdateHz===null?"Indisponível":`${data.updateTelemetry.apiUpdateHz.toFixed(1)} atualizações/s`],
      ["Tempo médio de resposta visual",data.responseTest.averageMs===null?"Não medido":`${data.responseTest.averageMs} ms`],
      ["Melhor tempo de resposta visual",data.responseTest.bestMs===null?"Não medido":`${data.responseTest.bestMs} ms`],
      ["Idade média da amostra API→app",data.signalReadTest.averageMs===null?"Indisponível":`${data.signalReadTest.averageMs.toFixed(2)} ms`],
      ["Mediana da amostra API→app",data.signalReadTest.medianMs===null?"Indisponível":`${data.signalReadTest.medianMs.toFixed(2)} ms`],
      ["P95 da amostra API→app",data.signalReadTest.p95Ms===null?"Indisponível":`${data.signalReadTest.p95Ms.toFixed(2)} ms`],
      ["Conexão marcada pelo usuário",data.signalReadTest.connectionLabel],["Latência física medida?","Não"],["Latência do transporte sem fio medida?","Não"],["Vibração",data.vibrationSupport],
      ["Observação",data.responseTest.describes],["Observação",data.updateTelemetry.describes],
      ["Observação",data.signalReadTest.describes],["Nota",data.testNotes[0]],["Nota",data.testNotes[1]],["Nota",data.testNotes[2]],["Nota",data.testNotes[3]]
    ];
    data.responseTest.trials.forEach((ms,index)=>rows.push([`Delay · tentativa ${index+1}`,`${ms} ms`]));
    data.signalReadTest.samples.forEach((ms,index)=>rows.push([`Amostra API→app ${index+1}`,`${ms.toFixed(2)} ms`]));
    const escapeCsv=s=>`"${String(s??"").replace(/"/g,'""')}"`;
    const csv="\uFEFF"+rows.map(row=>row.map(escapeCsv).join(";")).join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`relatorio-controle-${new Date().toISOString().slice(0,10)}.csv`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    showToast("Relatório CSV salvo na pasta de downloads.","success");
  }

  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach(btn=>btn.addEventListener("click",()=>selectPage(btn.dataset.page)));
    document.querySelectorAll("[data-goto]").forEach(btn=>btn.addEventListener("click",()=>selectPage(btn.dataset.goto)));
    $("mode-sim").addEventListener("click",()=>setMode("sim"));
    $("mode-real").addEventListener("click",()=>setMode("physical"));
    $("device-select").addEventListener("change",e=>{const next=Number(e.target.value);if(next!==state.selectedIndex)resetInputMeasurements();state.selectedIndex=next;renderConnection();});
    $("rescan").addEventListener("click",()=>{renderDeviceSelect();renderConnection();showToast("Lista de controles atualizada.");});
    $("deadzone").value=Math.round(state.deadzone*100); $("deadzone-value").textContent=`${Math.round(state.deadzone*100)}%`;
    $("deadzone").addEventListener("input",e=>setDeadzone(e.target.value));
    $("calibrate-left").addEventListener("click",()=>startCalibration("left"));
    $("calibrate-right").addEventListener("click",()=>startCalibration("right"));
    $("circle-start").addEventListener("click",startCircleTest);
    $("delay-start").addEventListener("click",toggleDelayTest);
    $("arrival-start").addEventListener("click",toggleArrivalTest);
    $("arrival-connection").addEventListener("change",e=>{state.arrivalTest.connection=e.target.value;renderArrivalTest();});
    $("vibration-button").addEventListener("click",runVibration);
    $("export-report").addEventListener("click",exportReport);
    ["sim-lx","sim-ly","sim-rx","sim-ry"].forEach((id,i)=>$(id).addEventListener("input",e=>{state.simAxes[i]=Number(e.target.value)/100;}));
    document.querySelectorAll(".sim-key").forEach(btn=>{
      const key=btn.dataset.key;
      const down=e=>{e.preventDefault();state.simPressed.add(key);btn.classList.add("pressed");};
      const up=e=>{e.preventDefault();state.simPressed.delete(key);btn.classList.remove("pressed");};
      btn.addEventListener("pointerdown",down); btn.addEventListener("pointerup",up); btn.addEventListener("pointerleave",up); btn.addEventListener("pointercancel",up);
    });
    window.addEventListener("keydown",e=>{
      if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space","Backspace"].includes(e.code)) e.preventDefault();
      if (e.repeat) return; state.simPressed.add(e.code);
    });
    window.addEventListener("keyup",e=>state.simPressed.delete(e.code));
    window.addEventListener("blur",()=>state.simPressed.clear());
    window.addEventListener("gamepadconnected",e=>{
      if (state.mode!=="physical" || state.selectedIndex!==e.gamepad.index) resetInputMeasurements();
      state.mode="physical";state.selectedIndex=e.gamepad.index;renderDeviceSelect();renderConnection(e.gamepad);updateSimPanel();
      $("mode-sim").classList.remove("selected");$("mode-real").classList.add("selected");
      updateReportPreview();
      showToast(`Controle conectado: ${e.gamepad.id||"Gamepad"}`,"success");
    });
    window.addEventListener("gamepaddisconnected",e=>{
      if (state.selectedIndex===e.gamepad.index) {state.selectedIndex=null;resetInputMeasurements();renderDeviceSelect();renderConnection(null);showToast("O controle foi desconectado. Testes em andamento foram interrompidos.","warn");}
    });
  }

  function init() {
    bindEvents(); renderDeviceSelect(); renderConnection(); updateSimPanel(); renderResponsePage(); renderArrivalTest();
    if (!navigator.getGamepads) $("browser-warning").classList.remove("hidden");
    requestAnimationFrame(tick);
  }
  init();
})();

