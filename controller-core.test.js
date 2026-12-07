"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const C = require("./controller-core.js");

test("deadzone removes small radial input and preserves direction beyond it", () => {
  assert.deepEqual(C.applyDeadzone(0.02, -0.02, 0.08), { x: 0, y: 0, magnitude: Math.hypot(.02,.02), active: false });
  const out = C.applyDeadzone(0.6, 0.8, 0.1);
  assert.ok(Math.abs(out.x / out.y - .75) < 1e-12);
  assert.ok(Math.abs(Math.hypot(out.x,out.y)-1) < 1e-12);
  assert.equal(C.applyDeadzone(0, 0, .1).active, false);
});

test("calibration reports mean drift separately from jitter around the mean", () => {
  const data = [{x:.1,y:-.1},{x:.1,y:-.1},{x:.1,y:-.1}];
  const result = C.computeStickStats(data);
  assert.equal(result.samples, 3);
  assert.ok(Math.abs(result.driftPercent-Math.hypot(.1,.1)*100)<1e-10);
  assert.ok(Math.abs(result.jitterPercent) < 1e-10);
  assert.equal(C.computeStickStats([]), null);
});

test("circularity includes radial consistency and angular coverage", () => {
  const ring = Array.from({length:120},(_,i)=>({x:.8*Math.cos(2*Math.PI*i/120),y:-.8*Math.sin(2*Math.PI*i/120)}));
  const result=C.computeCircularity(ring,12);
  assert.ok(result.scorePercent>99.99);
  assert.equal(result.coveragePercent,100);
  assert.equal(C.computeCircularity([{x:0,y:0}],12),null);
});

test("standard and generic button labels stay unambiguous", () => {
  assert.equal(C.buttonName(0,true),"Face sul");
  assert.equal(C.buttonName(6,true),"Gatilho esquerdo");
  assert.equal(C.buttonName(17,false),"Botão 18");
  assert.equal(C.readTrigger({value:.42,pressed:false}),.42);
  assert.equal(C.readTrigger({value:0,pressed:true}),1);
  assert.equal(C.readTrigger(undefined),0);
});

test("simulated controller maps analogs, face buttons, triggers, and D-pad inputs", () => {
  const pad=C.createSimulatedPad({axes:[.2,-.3,.4,-.5],pressed:new Set(["KeyA","KeyJ","KeyQ","ArrowRight"])});
  assert.equal(pad.mapping,"standard");
  assert.equal(pad.axes[0],-1);
  assert.equal(pad.axes[1],-.3);
  assert.equal(pad.axes[2],1);
  assert.equal(pad.buttons[0].pressed,true);
  assert.equal(pad.buttons[6].value,1);
  assert.equal(pad.buttons[15].pressed,true);
  assert.equal(pad.buttons.length,17);
});

test("API timestamp rate counts timestamp changes over the observation window", () => {
  const rows=[{at:0,timestamp:1},{at:200,timestamp:2},{at:400,timestamp:3},{at:600,timestamp:3}];
  assert.equal(C.apiUpdateRate(rows,600,1000), 2000/600);
  assert.equal(C.apiUpdateRate([],0,1000),null);
});

test("API sample age is available only for valid timestamps and timing summaries stay descriptive", () => {
  assert.equal(C.apiDataAge(12,14),null);
  assert.equal(C.apiDataAge(14,0),null);
  assert.equal(C.apiDataAge(110,100),10);
  assert.deepEqual(C.summarizeTimings([12,8,10,20]),{count:4,averageMs:12.5,medianMs:11,p95Ms:20,maxMs:20});
  assert.deepEqual(C.summarizeTimings([]),{count:0,averageMs:null,medianMs:null,p95Ms:null,maxMs:null});
});

test("update telemetry and visual response remain separate and never claim physical latency", () => {
  const groups=C.buildMetricGroups({appReadHz:60,apiUpdateHz:125,reaction:{averageMs:240,count:5},signalRead:{averageMs:4,count:20}});
  assert.equal(groups.updateTelemetry.appReadHz,60);
  assert.equal(groups.updateTelemetry.apiUpdateHz,125);
  assert.equal(groups.responseTest.averageMs,240);
  assert.equal(groups.signalReadTest.averageMs,4);
  assert.equal(groups.physicalLatencyMeasured,false);
  assert.equal(groups.wirelessTransportLatencyMeasured,false);
  assert.match(groups.responseTest.describes,/reação humana/);
  assert.match(groups.updateTelemetry.describes,/não é polling físico/);
});

test("offline app markup has unique IDs and all static app lookups exist", () => {
  const html=fs.readFileSync(`${__dirname}/index.html`,"utf8");
  const app=fs.readFileSync(`${__dirname}/app.js`,"utf8");
  for (const [,ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    assert.ok(!/^(?:https?:)?\/\//i.test(ref),`unexpected external asset: ${ref}`);
    assert.ok(fs.existsSync(`${__dirname}/${ref}`),`missing local asset: ${ref}`);
  }
  const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,"HTML IDs must be unique");
  const used=Array.from(app.matchAll(/\$\("([^"]+)"\)/g),m=>m[1]);
  const missing=[...new Set(used)].filter(id=>!ids.includes(id));
  assert.deepEqual(missing,[]);
  assert.doesNotMatch(html+fs.readFileSync(`${__dirname}/style.css`,"utf8")+fs.readFileSync(`${__dirname}/details.css`,"utf8"),/https?:\/\//i,"portable app should not request external assets");
});

test("delay meter and report include a visual cue, five trials, and explicit measurement limits", () => {
  const html=fs.readFileSync(`${__dirname}/index.html`,"utf8");
  const app=fs.readFileSync(`${__dirname}/app.js`,"utf8");
  assert.match(html,/id="delay-cue"/);
  assert.match(html,/MÉDIA DE RESPOSTA/);
  assert.match(app,/target: 5/);
  assert.match(app,/não mede latência física do controle/i);
  assert.match(app,/physicalLatencyMeasured:groups\.physicalLatencyMeasured/);
});

test("drift stays visible, generic triggers are not guessed, and wireless latency is not claimed", () => {
  const html=fs.readFileSync(`${__dirname}/index.html`,"utf8");
  const app=fs.readFileSync(`${__dirname}/app.js`,"utf8");
  assert.doesNotMatch(app,/x\s*-\s*calibration\.meanX/);
  assert.match(app,/standard \? C\.readTrigger\(buttons\[6\]\) : null/);
  assert.match(html,/CONEXÃO \(MARCAÇÃO MANUAL\)/);
  assert.match(html,/Não mede o intervalo entre o contato físico no botão e a chegada do pacote de rádio ao PC/);
  assert.match(app,/wirelessTransportLatencyMeasured:groups\.wirelessTransportLatencyMeasured/);
  assert.match(app,/Encerre a medição de chegada antes do teste de reação visual/);
});

test("one gamepad icon is used in the app and shipped as a multi-size Windows icon", () => {
  const html=fs.readFileSync(`${__dirname}/index.html`,"utf8");
  const svg=fs.readFileSync(`${__dirname}/app-icon.svg`,"utf8");
  const ico=fs.readFileSync(`${__dirname}/../Universal Controller Tester PRO.ico`);
  const csproj=fs.readFileSync(`${__dirname}/../../work/launcher/UniversalControllerTesterPRO.csproj`,"utf8");
  assert.match(html,/rel="icon" href="app-icon\.svg"/);
  assert.match(svg,/<svg[^>]*viewBox="0 0 128 128"/);
  assert.equal(ico.readUInt16LE(0),0);
  assert.equal(ico.readUInt16LE(2),1);
  assert.ok(ico.readUInt16LE(4)>=4);
  assert.match(csproj,/<ApplicationIcon>.*Universal Controller Tester PRO\.ico<\/ApplicationIcon>/);
});

