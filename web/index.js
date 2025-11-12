/* Subwoofer Visualizer
   - File or microphone input
   - Bass-energy detection via summing low-frequency bins
   - Smooth spring-like animation for cone scale
*/

const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d", { alpha: true });

let audioCtx = null;
let sourceNode = null;
let analyser = null;
let dataArray = null;
let freqArray = null;
let raf = null;
let playing = false;
let smoothing = 0.85; // analyser smoothing time constant

// UI
const choose = document.getElementById("choose");
const fileInput = document.getElementById("file");
const playBtn = document.getElementById("play");
const stopBtn = document.getElementById("stop");
const micBtn = document.getElementById("mic");

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(canvas.clientWidth * dpr);
  canvas.height = Math.floor(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// audio setup
async function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024; // decent resolution
  analyser.smoothingTimeConstant = smoothing;
  const bufferLength = analyser.frequencyBinCount;
  freqArray = new Uint8Array(bufferLength);
  dataArray = new Uint8Array(bufferLength);
}

function connectSource(node) {
  if (sourceNode)
    try {
      sourceNode.disconnect();
    } catch (e) {}
  sourceNode = node;
  sourceNode.connect(analyser);
  // Replace analyser.connect(audioCtx.destination) with this:
  const bassEQ = audioCtx.createBiquadFilter();
  bassEQ.type = "lowshelf";
  bassEQ.frequency.value = 200; // below 200 Hz
  bassEQ.gain.value = 12; // boost amount in dB

  analyser.connect(bassEQ);
  bassEQ.connect(audioCtx.destination);
  playBtn.disabled = false;
  stopBtn.disabled = false;
}

choose.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  await initAudio();
  if (audioCtx.state === "suspended") await audioCtx.resume();

  const arrayBuffer = await f.arrayBuffer();
  const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
  const bufferSrc = audioCtx.createBufferSource();
  bufferSrc.buffer = audioBuffer;
  bufferSrc.loop = true;
  connectSource(bufferSrc);
  bufferSrc.start();
  playing = true;
  startVisual();
});

micBtn.addEventListener("click", async () => {
  await initAudio();
  if (audioCtx.state === "suspended") await audioCtx.resume();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });
    const micSrc = audioCtx.createMediaStreamSource(stream);
    connectSource(micSrc);
    playing = true;
    startVisual();
  } catch (err) {
    alert("Microphone access denied or unavailable.");
  }
});

playBtn.addEventListener("click", async () => {
  if (!audioCtx) return;
  if (audioCtx.state === "suspended") await audioCtx.resume();
  playing = true;
});

stopBtn.addEventListener("click", () => {
  if (!audioCtx) return;
  try {
    sourceNode.disconnect();
  } catch (e) {}
  try {
    analyser.disconnect();
  } catch (e) {}
  playing = false;
  cancelAnimationFrame(raf);
  clearCanvas();
  playBtn.disabled = true;
  stopBtn.disabled = true;
});

// Visual parameters and state
let coneScale = 1.0;
let coneVelocity = 0;
const mass = 0.9;
const stiffness = 0.28;
const damping = 0.14;

function startVisual() {
  if (!analyser) return;
  cancelAnimationFrame(raf);
  analyser.smoothingTimeConstant = smoothing;
  draw();
}

function clearCanvas() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function getBassEnergy() {
  // sum of frequency bins from 20Hz up to ~250Hz
  analyser.getByteFrequencyData(freqArray);
  const nyquist = audioCtx.sampleRate / 2;
  const binCount = freqArray.length;
  const lowHz = 20;
  const highHz = 250;
  const lowIndex = Math.floor((lowHz / nyquist) * binCount);
  const highIndex = Math.min(
    binCount - 1,
    Math.floor((highHz / nyquist) * binCount)
  );
  let sum = 0;
  let count = 0;
  for (let i = lowIndex; i <= highIndex; i++) {
    sum += freqArray[i];
    count++;
  }
  return count ? sum / count / 255 : 0;
}

function drawSubwoofer(bass) {
  // canvas coords
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const cx = w / 2;
  const cy = h / 2;
  const minDim = Math.min(w, h);
  const rimRadius = minDim * 0.42;
  const coneBase = rimRadius * 0.82;
  // spring-based scale target
  const target = 1 + bass * 0.35;
  // simple damped spring integration
  const force = (target - coneScale) * stiffness;
  const accel = force / mass;
  coneVelocity = coneVelocity + accel;
  coneVelocity = coneVelocity * (1 - damping);
  coneScale = coneScale + coneVelocity;

  const actualCone = coneBase * coneScale;
  ctx.save();

  // draw subtle glow behind rim based on bass
  if (bass > 0.03) {
    const g = ctx.createRadialGradient(
      cx,
      cy,
      rimRadius * 0.2,
      cx,
      cy,
      rimRadius * 1.2
    );
    g.addColorStop(0, `rgba(0,212,255,${Math.min(bass * 0.9, 0.45)})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    roundRect(
      ctx,
      cx - rimRadius - 20,
      cy - rimRadius - 20,
      (rimRadius + 20) * 2,
      (rimRadius + 20) * 2,
      rimRadius + 20
    );
    ctx.fill();
  }

  // rim (outer frame)
  ctx.beginPath();
  ctx.arc(cx, cy, rimRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#0b0f14";
  ctx.fill();
  // rim inner shadow / bevel
  const rimGrad = ctx.createRadialGradient(
    cx - rimRadius * 0.3,
    cy - rimRadius * 0.3,
    rimRadius * 0.1,
    cx,
    cy,
    rimRadius
  );
  rimGrad.addColorStop(0, "#1f2937");
  rimGrad.addColorStop(0.7, "#0b0f14");
  rimGrad.addColorStop(1, "#05060a");
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, rimRadius * 0.92, 0, Math.PI * 2);
  ctx.fill();

  // suspension (surround)
  const surround = rimRadius * 0.84;
  ctx.beginPath();
  ctx.arc(cx, cy, surround, 0, Math.PI * 2);
  const sGrad = ctx.createLinearGradient(
    cx - surround,
    cy - surround,
    cx + surround,
    cy + surround
  );
  sGrad.addColorStop(0, "#0f1724");
  sGrad.addColorStop(1, "#0b1220");
  ctx.fillStyle = sGrad;
  ctx.fill();

  // cone (main diaphragm)
  const coneGrad = ctx.createRadialGradient(
    cx,
    cy - actualCone * 0.15,
    actualCone * 0.08,
    cx,
    cy,
    actualCone
  );
  coneGrad.addColorStop(0, "#0b1220");
  coneGrad.addColorStop(0.5, "#0f1724");
  coneGrad.addColorStop(1, "#071018");
  ctx.beginPath();
  ctx.arc(cx, cy, actualCone, 0, Math.PI * 2);
  ctx.fillStyle = coneGrad;
  ctx.fill();

  // concentric rings on cone for texture
  ctx.lineWidth = Math.max(1, Math.round(actualCone * 0.015));
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  for (let r = actualCone * 0.2; r < actualCone; r += actualCone * 0.12) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // dust cap (center)
  const capRadius = actualCone * 0.24;
  const capGrad = ctx.createRadialGradient(
    cx - capRadius * 0.3,
    cy - capRadius * 0.3,
    capRadius * 0.1,
    cx,
    cy,
    capRadius
  );
  capGrad.addColorStop(0, "#0b0f14");
  capGrad.addColorStop(1, "#030407");
  ctx.beginPath();
  ctx.arc(cx, cy, capRadius, 0, Math.PI * 2);
  ctx.fillStyle = capGrad;
  ctx.fill();

  // small shiny highlight on dust cap
  ctx.beginPath();
  ctx.arc(
    cx - capRadius * 0.25,
    cy - capRadius * 0.35,
    capRadius * 0.2,
    0,
    Math.PI * 2
  );
  ctx.fillStyle = "rgba(255,255,255,0.035)";
  ctx.fill();

  // subtle bass-driven outer rim pulse
  if (bass > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, rimRadius * 1.03 + bass * 20, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(0,212,255,${Math.min(0.25, bass * 0.9)})`;
    ctx.stroke();
  }

  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw() {
  raf = requestAnimationFrame(draw);
  if (!analyser) return;
  const bass = getBassEnergy();
  drawSubwoofer(bass);

  // optional: draw small frequency arc representing mid-high energy
  // get waveform for small visual feedback
  analyser.getByteTimeDomainData(dataArray);
  // compute mid-high energy (200Hz - 5000Hz)
  const nyquist = audioCtx.sampleRate / 2;
  const binCount = freqArray.length;
  analyser.getByteFrequencyData(freqArray);
  const low2 = Math.floor((250 / nyquist) * binCount);
  const high2 = Math.min(binCount - 1, Math.floor((6000 / nyquist) * binCount));
  let sum = 0,
    cnt = 0;
  for (let i = low2; i <= high2; i++) {
    sum += freqArray[i];
    cnt++;
  }
  const midHigh = cnt ? sum / cnt / 255 : 0;

  // small arc at bottom to visualize energy
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  ctx.save();
  ctx.translate(w / 2, h * 0.88);
  ctx.beginPath();
  const arcR = Math.min(w, h) * 0.08;
  const sweep = Math.min(1, midHigh * 1.2);
  ctx.arc(0, 0, arcR, Math.PI, Math.PI + Math.PI * sweep);
  ctx.lineWidth = Math.max(2, arcR * 0.25);
  ctx.strokeStyle = `rgba(255,255,255,${0.07 + midHigh * 0.28})`;
  ctx.stroke();
  ctx.restore();
}
