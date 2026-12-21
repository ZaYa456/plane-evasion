'use strict';

// ---------- Setup ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const titleEl = document.getElementById('title');
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- Settings (saved on this device) ----------
const DEFAULTS = { zoom: 0.6, turn: 2.7, speed: 260, sound: true };
const settings = Object.assign({}, DEFAULTS);
try { Object.assign(settings, JSON.parse(localStorage.getItem('planeEvasionSettings') || '{}')); } catch (e) {}
function saveSettings() {
  try { localStorage.setItem('planeEvasionSettings', JSON.stringify(settings)); } catch (e) {}
}
let VW = 0, VH = 0; // visible world size after zoom

// ---------- Input: left half = turn left, right half = turn right ----------
const touches = new Map(); // pointerId -> -1 (left) or +1 (right)
const keys = { left: false, right: false };
function steerInput() {
  let v = 0;
  for (const s of touches.values()) v += s;
  if (keys.left) v -= 1;
  if (keys.right) v += 1;
  return Math.max(-1, Math.min(1, v));
}
canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  touches.set(e.pointerId, e.clientX < W / 2 ? -1 : 1);
});
const release = e => touches.delete(e.pointerId);
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', release);
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd') keys.right = true;
});
window.addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd') keys.right = false;
});

// ---------- Audio (procedural; starts on first tap) ----------
let audio = null;
function startAudio() {
  if (audio) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ac = new AC();
  const master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);

  // Engine hum: two detuned sawtooth oscillators through a low-pass filter.
  const filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 500;
  const engineGain = ac.createGain(); engineGain.gain.value = 0.12;
  const o1 = ac.createOscillator(), o2 = ac.createOscillator();
  o1.type = 'sawtooth'; o2.type = 'sawtooth';
  o1.frequency.value = 70; o2.frequency.value = 73;
  o1.connect(filter); o2.connect(filter);
  filter.connect(engineGain); engineGain.connect(master);
  o1.start(); o2.start();

  // Wind: looping filtered noise.
  const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = ac.createBufferSource(); noise.buffer = buf; noise.loop = true;
  const nf = ac.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.6;
  const ng = ac.createGain(); ng.gain.value = 0.05;
  noise.connect(nf); nf.connect(ng); ng.connect(master);
  noise.start();

  audio = { ac, master, o1, o2, filter, ng };
}
function updateAudio(turn) {
  if (!audio) return;
  const t = audio.ac.currentTime;
  audio.master.gain.setTargetAtTime(settings.sound ? 0.5 : 0, t, 0.05);
  const f = 70 + Math.abs(turn) * 14; // engine strains slightly in a turn
  audio.o1.frequency.setTargetAtTime(f, t, 0.1);
  audio.o2.frequency.setTargetAtTime(f * 1.04, t, 0.1);
  audio.ng.gain.setTargetAtTime(0.05 + Math.abs(turn) * 0.04, t, 0.1);
}

// ---------- World ----------
const plane = { x: 0, y: 0, heading: -Math.PI / 2, speed: 260, bank: 0, turn: 0 };
const TURN_EASE = 9;     // how quickly the turn input ramps up/down
const trail = [];

// Parallax cloud layers. A smaller "depth" means the layer moves more slowly.
const LAYERS = [
  { depth: 0.25, cell: 420, size: [60, 110], alpha: 0.35, chance: 0.55 },
  { depth: 0.55, cell: 520, size: [90, 160], alpha: 0.6,  chance: 0.5 },
  { depth: 1.35, cell: 700, size: [140, 240], alpha: 0.85, chance: 0.4 }
];

function hash(a, b, c) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function drawCloud(x, y, r, alpha, seed) {
  ctx.fillStyle = 'rgba(255,255,255,' + alpha + ')';
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const ox = (i - 2) * r * 0.45;
    const rr = r * (0.45 + hash(seed, i, 7) * 0.35) * (1 - Math.abs(i - 2) * 0.12);
    const oy = (hash(seed, i, 3) - 0.5) * r * 0.2;
    ctx.moveTo(x + ox + rr, y + oy);
    ctx.arc(x + ox, y + oy, rr, 0, Math.PI * 2);
  }
  ctx.fill();
}

function drawClouds(layerIndex, camX, camY) {
  const L = LAYERS[layerIndex];
  const cx = camX * L.depth, cy = camY * L.depth;
  const x0 = Math.floor((cx - VW / 2 - L.size[1]) / L.cell);
  const x1 = Math.floor((cx + VW / 2 + L.size[1]) / L.cell);
  const y0 = Math.floor((cy - VH / 2 - L.size[1]) / L.cell);
  const y1 = Math.floor((cy + VH / 2 + L.size[1]) / L.cell);
  for (let gx = x0; gx <= x1; gx++) {
    for (let gy = y0; gy <= y1; gy++) {
      if (hash(gx, gy, layerIndex + 1) > L.chance) continue;
      const px = (gx + hash(gx, gy, 11)) * L.cell;
      const py = (gy + hash(gx, gy, 13)) * L.cell;
      const r = L.size[0] + hash(gx, gy, 17) * (L.size[1] - L.size[0]);
      drawCloud(px - cx + W / 2, py - cy + H / 2, r, L.alpha, gx * 31 + gy * 17);
    }
  }
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2f7fd1');
  g.addColorStop(1, '#8cc8f0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawPlane(bank) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(plane.heading + Math.PI / 2);
  const sx = 1 - Math.abs(bank) * 0.18; // wings foreshorten as the plane banks
  // shadow
  ctx.save();
  ctx.translate(16, 22); ctx.scale(sx, 1); ctx.fillStyle = 'rgba(20,50,90,0.18)';
  planePath(); ctx.fill();
  ctx.restore();
  ctx.scale(sx, 1);
  planePath();
  ctx.fillStyle = '#f4f6f8'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#34506e'; ctx.stroke();
  // cockpit
  ctx.fillStyle = '#2d6fb0';
  ctx.beginPath(); ctx.ellipse(0, -14, 4, 9, 0, 0, Math.PI * 2); ctx.fill();
  // wing stripe
  ctx.fillStyle = '#d9483b';
  ctx.fillRect(-38, 0, 14, 6); ctx.fillRect(24, 0, 14, 6);
  ctx.restore();
}
function planePath() {
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.quadraticCurveTo(7, -22, 6, -4);
  ctx.lineTo(40, 10);
  ctx.lineTo(40, 18);
  ctx.lineTo(6, 12);
  ctx.lineTo(5, 26);
  ctx.lineTo(18, 32);
  ctx.lineTo(18, 38);
  ctx.lineTo(0, 34);
  ctx.lineTo(-18, 38);
  ctx.lineTo(-18, 32);
  ctx.lineTo(-5, 26);
  ctx.lineTo(-6, 12);
  ctx.lineTo(-40, 18);
  ctx.lineTo(-40, 10);
  ctx.lineTo(-6, -4);
  ctx.quadraticCurveTo(-7, -22, 0, -34);
  ctx.closePath();
}

function drawTrail(camX, camY) {
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const k = p.life; // 1 -> 0
    ctx.fillStyle = 'rgba(255,255,255,' + (k * 0.55) + ')';
    ctx.beginPath();
    ctx.arc(p.x - camX + W / 2, p.y - camY + H / 2, 3 + (1 - k) * 7, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSpeedStreaks(camX, camY) {
  // Thin streaks on the nearest layer opposite the flight direction.
  const dx = Math.cos(plane.heading), dy = Math.sin(plane.heading);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2;
  for (let i = 0; i < 10; i++) {
    const seed = Math.floor(performance.now() / 1000) * 10 + i;
    const px = W / 2 - VW / 2 + ((hash(i, 1, 5) * VW * 1.4 - camX * 1.8) % (VW * 1.4) + VW * 1.4) % (VW * 1.4) - VW * 0.2;
    const py = H / 2 - VH / 2 + ((hash(i, 2, 5) * VH * 1.4 - camY * 1.8) % (VH * 1.4) + VH * 1.4) % (VH * 1.4) - VH * 0.2;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - dx * 40, py - dy * 40); ctx.stroke();
  }
}

// ---------- Game loop ----------
let running = false;
let last = performance.now();
let trailTimer = 0;

function update(dt) {
  // Smooth turn input so steering feels weighted, not twitchy.
  const target = steerInput();
  plane.turn += (target - plane.turn) * Math.min(1, TURN_EASE * dt);
  plane.heading += plane.turn * settings.turn * dt;
  plane.bank += (plane.turn - plane.bank) * Math.min(1, 8 * dt);

  plane.x += Math.cos(plane.heading) * settings.speed * dt;
  plane.y += Math.sin(plane.heading) * settings.speed * dt;

  trailTimer += dt;
  if (trailTimer > 0.03) {
    trailTimer = 0;
    // Emit from the tail of the plane.
    const tx = plane.x - Math.cos(plane.heading) * 30;
    const ty = plane.y - Math.sin(plane.heading) * 30;
    trail.push({ x: tx, y: ty, life: 1 });
  }
  for (let i = trail.length - 1; i >= 0; i--) {
    trail[i].life -= dt * 0.9;
    if (trail[i].life <= 0) trail.splice(i, 1);
  }
  updateAudio(plane.turn);
}

function render() {
  // Camera is locked on the plane, which stays in the middle of the screen.
  const camX = plane.x, camY = plane.y;
  VW = W / settings.zoom; VH = H / settings.zoom;
  drawSky();
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(settings.zoom, settings.zoom); ctx.translate(-W / 2, -H / 2);
  drawClouds(0, camX, camY);
  drawClouds(1, camX, camY);
  drawTrail(camX, camY);
  drawPlane(plane.bank);
  drawSpeedStreaks(camX, camY);
  drawClouds(2, camX, camY); // near clouds pass over the plane for depth
  ctx.restore();
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05); // clamp to survive tab switches
  last = now;
  if (running) update(dt);
  render();
  requestAnimationFrame(frame);
}

// Start on first tap (also unlocks mobile audio).
function begin() {
  startAudio();
  if (audio && audio.ac.state === 'suspended') audio.ac.resume();
  running = true;
  titleEl.classList.add('hidden');
}
titleEl.addEventListener('pointerdown', begin);
window.addEventListener('keydown', () => { if (!running) begin(); });

requestAnimationFrame(frame);

// ---------- Settings panel ----------
const $ = id => document.getElementById(id);
const panelEl = $('settings');
const fields = {
  zoom: v => Math.round(v * 100) + '%',
  turn: v => v.toFixed(1),
  speed: v => Math.round(v)
};
function syncPanel() {
  for (const k in fields) {
    $(k).value = settings[k];
    $(k + 'V').textContent = fields[k](settings[k]);
  }
  $('sound').checked = settings.sound;
}
for (const k in fields) {
  $(k).addEventListener('input', () => {
    settings[k] = parseFloat($(k).value);
    $(k + 'V').textContent = fields[k](settings[k]);
    saveSettings();
  });
}
$('sound').addEventListener('change', () => { settings.sound = $('sound').checked; saveSettings(); });
let wasRunning = false;
function openSettings(e) {
  e.stopPropagation();
  touches.clear();
  wasRunning = running; running = false;
  if (audio) audio.ac.suspend();
  syncPanel();
  panelEl.classList.add('open');
}
function closeSettings() {
  panelEl.classList.remove('open');
  running = wasRunning;
  last = performance.now();
  if (audio && running) audio.ac.resume();
}
$('gear').addEventListener('pointerdown', openSettings);
$('close').addEventListener('click', closeSettings);
