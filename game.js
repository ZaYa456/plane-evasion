'use strict';

// ---------- Setup ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const titleEl = document.getElementById('title');
const crashEl = document.getElementById('crash');
let W = 0, H = 0, DPR = 1, VW = 0, VH = 0;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- Settings ----------
const DEFAULTS = { zoom: 0.4, turn: 4.0, speed: 420, sound: true, difficulty: 'moderate' };
const settings = Object.assign({}, DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem('planeEvasionSettings') || '{}');
  Object.assign(settings, saved);
  // Keep saved values inside the ranges shown by the settings controls.
  settings.zoom = Math.max(0.4, Math.min(1, Number(settings.zoom) || DEFAULTS.zoom));
  settings.turn = Math.max(1.5, Math.min(4, Number(settings.turn) || DEFAULTS.turn));
  settings.speed = Math.max(180, Math.min(420, Number(settings.speed) || DEFAULTS.speed));
  if (!['relaxed', 'moderate', 'intense'].includes(settings.difficulty)) settings.difficulty = 'moderate';
} catch (e) {}
function saveSettings() {
  try { localStorage.setItem('planeEvasionSettings', JSON.stringify(settings)); } catch (e) {}
}

// Difficulty controls spawn frequency and missile speed. The game starts gently in every mode.
const DIFFICULTY = {
  relaxed:  { firstDelay: 3.8, interval: 3.3, minInterval: 1.8, missileSpeed: 0.88, homingChance: 0.35 },
  moderate: { firstDelay: 3.0, interval: 2.7, minInterval: 1.15, missileSpeed: 1.00, homingChance: 0.48 },
  intense:  { firstDelay: 2.4, interval: 2.15, minInterval: 0.78, missileSpeed: 1.12, homingChance: 0.58 }
};

// ---------- Input ----------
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
  if (running && !panelEl.classList.contains('open')) touches.set(e.pointerId, e.clientX < W / 2 ? -1 : 1);
});
const release = e => touches.delete(e.pointerId);
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', release);
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') keys.left = true;
  if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') keys.right = true;
  if (!running && !panelEl.classList.contains('open') && e.key !== 'Escape') begin();
});
window.addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') keys.left = false;
  if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') keys.right = false;
});

// ---------- Procedural audio ----------
let audio = null;
function startAudio() {
  if (!settings.sound) return;
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ac = new AC();
      const master = ac.createGain(); master.gain.value = 0.5;
      master.connect(ac.destination);
      const filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 500;
      const engineGain = ac.createGain(); engineGain.gain.value = 0.12;
      const o1 = ac.createOscillator(), o2 = ac.createOscillator();
      o1.type = 'sawtooth'; o2.type = 'sawtooth'; o1.frequency.value = 70; o2.frequency.value = 73;
      o1.connect(filter); o2.connect(filter); filter.connect(engineGain); engineGain.connect(master);
      o1.start(); o2.start();
      const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const noise = ac.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const nf = ac.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.6;
      const ng = ac.createGain(); ng.gain.value = 0.05;
      noise.connect(nf); nf.connect(ng); ng.connect(master); noise.start();
      audio = { ac, master, o1, o2, ng };
      ac.onstatechange = () => {
        // Some mobile browsers leave a newly-created context suspended until
        // another trusted user gesture. The gesture handlers below retry resume().
        if (ac.state === 'running') updateAudio(plane.turn);
      };
    } catch (e) { audio = null; return; }
  }
  // Call resume synchronously while handling the user's trusted gesture.
  if (audio && audio.ac.state !== 'running') {
    try { audio.ac.resume().catch(() => {}); } catch (e) {}
  }
}
function unlockAudioFromGesture() {
  if (settings.sound && (!audio || audio.ac.state !== 'running')) startAudio();
}
// Capture the first interaction before the Start control handles it. Retrying on
// pointer release/click covers mobile browsers that reject resume() on pointerdown.
document.addEventListener('pointerdown', unlockAudioFromGesture, true);
document.addEventListener('pointerup', unlockAudioFromGesture, true);
document.addEventListener('click', unlockAudioFromGesture, true);
document.addEventListener('keydown', unlockAudioFromGesture, true);
function updateAudio(turn) {
  if (!audio) return;
  const t = audio.ac.currentTime;
  audio.master.gain.setTargetAtTime(settings.sound && audio.ac.state === 'running' ? 0.5 : 0, t, 0.05);
  const f = 70 + Math.abs(turn) * 14;
  audio.o1.frequency.setTargetAtTime(f, t, 0.1);
  audio.o2.frequency.setTargetAtTime(f * 1.04, t, 0.1);
  audio.ng.gain.setTargetAtTime(0.05 + Math.abs(turn) * 0.04, t, 0.1);
}
function playTone(freq, duration, volume, type = 'sine') {
  if (!audio || !settings.sound || audio.ac.state !== 'running') return;
  const osc = audio.ac.createOscillator(), gain = audio.ac.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, audio.ac.currentTime);
  gain.gain.setValueAtTime(volume, audio.ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.ac.currentTime + duration);
  osc.connect(gain); gain.connect(audio.master); osc.start(); osc.stop(audio.ac.currentTime + duration);
}

// ---------- World and plane ----------
const plane = { x: 0, y: 0, heading: -Math.PI / 2, bank: 0, turn: 0 };
const TURN_EASE = 9;
let trail = [], trailTimer = 0;
let missiles = [], particles = [], spawnTimer = 0, elapsed = 0;
let running = false, crashed = false, last = performance.now(), shake = 0, dangerFlash = 0;
let bestTime = 0;
try { bestTime = Number(localStorage.getItem('planeEvasionBest') || 0) || 0; } catch (e) {}

const LAYERS = [
  { depth: 0.25, cell: 420, size: [60, 110], alpha: 0.35, chance: 0.55 },
  { depth: 0.55, cell: 520, size: [90, 160], alpha: 0.6, chance: 0.5 },
  { depth: 1.35, cell: 700, size: [140, 240], alpha: 0.85, chance: 0.4 }
];
function hash(a, b, c) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function drawCloud(x, y, r, alpha, seed) {
  ctx.fillStyle = 'rgba(255,255,255,' + alpha + ')'; ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const ox = (i - 2) * r * 0.45;
    const rr = r * (0.45 + hash(seed, i, 7) * 0.35) * (1 - Math.abs(i - 2) * 0.12);
    const oy = (hash(seed, i, 3) - 0.5) * r * 0.2;
    ctx.moveTo(x + ox + rr, y + oy); ctx.arc(x + ox, y + oy, rr, 0, Math.PI * 2);
  }
  ctx.fill();
}
function drawClouds(layerIndex, camX, camY) {
  const L = LAYERS[layerIndex], cx = camX * L.depth, cy = camY * L.depth;
  const x0 = Math.floor((cx - VW / 2 - L.size[1]) / L.cell), x1 = Math.floor((cx + VW / 2 + L.size[1]) / L.cell);
  const y0 = Math.floor((cy - VH / 2 - L.size[1]) / L.cell), y1 = Math.floor((cy + VH / 2 + L.size[1]) / L.cell);
  for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
    if (hash(gx, gy, layerIndex + 1) > L.chance) continue;
    const px = (gx + hash(gx, gy, 11)) * L.cell, py = (gy + hash(gx, gy, 13)) * L.cell;
    const r = L.size[0] + hash(gx, gy, 17) * (L.size[1] - L.size[0]);
    drawCloud(px - cx + W / 2, py - cy + H / 2, r, L.alpha, gx * 31 + gy * 17);
  }
}
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2f7fd1'); g.addColorStop(1, '#8cc8f0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function planePath() {
  ctx.beginPath(); ctx.moveTo(0, -34); ctx.quadraticCurveTo(7, -22, 6, -4);
  ctx.lineTo(40, 10); ctx.lineTo(40, 18); ctx.lineTo(6, 12); ctx.lineTo(5, 26);
  ctx.lineTo(18, 32); ctx.lineTo(18, 38); ctx.lineTo(0, 34); ctx.lineTo(-18, 38);
  ctx.lineTo(-18, 32); ctx.lineTo(-5, 26); ctx.lineTo(-6, 12); ctx.lineTo(-40, 18);
  ctx.lineTo(-40, 10); ctx.lineTo(-6, -4); ctx.quadraticCurveTo(-7, -22, 0, -34); ctx.closePath();
}
function drawPlane(bank) {
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(plane.heading + Math.PI / 2);
  const sx = 1 - Math.abs(bank) * 0.18;
  ctx.save(); ctx.translate(16, 22); ctx.scale(sx, 1); ctx.fillStyle = 'rgba(20,50,90,0.18)'; planePath(); ctx.fill(); ctx.restore();
  ctx.scale(sx, 1); planePath(); ctx.fillStyle = '#f4f6f8'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#34506e'; ctx.stroke();
  ctx.fillStyle = '#2d6fb0'; ctx.beginPath(); ctx.ellipse(0, -14, 4, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9483b'; ctx.fillRect(-38, 0, 14, 6); ctx.fillRect(24, 0, 14, 6);
  ctx.restore();
}
function drawTrail(camX, camY) {
  for (const p of trail) {
    ctx.fillStyle = 'rgba(255,255,255,' + (p.life * 0.55) + ')'; ctx.beginPath();
    ctx.arc(p.x - camX + W / 2, p.y - camY + H / 2, 3 + (1 - p.life) * 7, 0, Math.PI * 2); ctx.fill();
  }
}
function drawSpeedStreaks(camX, camY) {
  const dx = Math.cos(plane.heading), dy = Math.sin(plane.heading);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2;
  for (let i = 0; i < 10; i++) {
    const px = W / 2 - VW / 2 + ((hash(i, 1, 5) * VW * 1.4 - camX * 1.8) % (VW * 1.4) + VW * 1.4) % (VW * 1.4) - VW * 0.2;
    const py = H / 2 - VH / 2 + ((hash(i, 2, 5) * VH * 1.4 - camY * 1.8) % (VH * 1.4) + VH * 1.4) % (VH * 1.4) - VH * 0.2;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - dx * 40, py - dy * 40); ctx.stroke();
  }
}

// ---------- Missile system ----------
function spawnMissile() {
  const cfg = DIFFICULTY[settings.difficulty];
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.max(VW, VH) * (0.62 + Math.random() * 0.24);
  const x = plane.x + Math.cos(angle) * radius, y = plane.y + Math.sin(angle) * radius;
  const toPlane = Math.atan2(plane.y - y, plane.x - x);
  const homing = Math.random() < cfg.homingChance;
  const speed = (homing ? 300 : 390) * cfg.missileSpeed * (1 + Math.min(elapsed / 150, 0.25));
  missiles.push({ x, y, heading: toPlane + (Math.random() - 0.5) * (homing ? 0.5 : 0.12), speed,
    type: homing ? 'homing' : 'rocket', age: 0, life: homing ? 8.5 : 7.5,
    lockDelay: homing ? 0.9 : 0, turnRate: homing ? 1.05 + Math.min(elapsed / 180, 0.25) : 0,
    trail: [], wobble: Math.random() * Math.PI * 2 });
  if (settings.sound) playTone(homing ? 520 : 680, 0.16, 0.035, 'triangle');
}
function addExplosion(x, y, count, power) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.25 + Math.random()) * power;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.55 + Math.random() * 0.8,
      maxLife: 1.35, size: 2 + Math.random() * 5, smoke: Math.random() < 0.55 });
  }
}
function updateMissiles(dt) {
  const cfg = DIFFICULTY[settings.difficulty];
  let closestDistance = Infinity;
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnMissile();
    const ramp = Math.min(elapsed / 100, 1);
    spawnTimer = Math.max(cfg.minInterval, cfg.interval - ramp * 0.8) * (0.82 + Math.random() * 0.36);
  }
  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i]; m.age += dt; m.life -= dt;
    if (m.type === 'homing' && m.age > m.lockDelay) {
      const desired = Math.atan2(plane.y - m.y, plane.x - m.x);
      let diff = Math.atan2(Math.sin(desired - m.heading), Math.cos(desired - m.heading));
      m.heading += Math.max(-m.turnRate * dt, Math.min(m.turnRate * dt, diff));
    }
    // A small, smooth exhaust trail makes direction and speed readable.
    m.trail.push({ x: m.x, y: m.y, life: 1 });
    if (m.trail.length > 13) m.trail.shift();
    for (const p of m.trail) p.life -= dt * 2.5;
    m.x += Math.cos(m.heading) * m.speed * dt;
    m.y += Math.sin(m.heading) * m.speed * dt;
    const dx = m.x - plane.x, dy = m.y - plane.y;
    const distance = Math.hypot(dx, dy);
    if (distance < closestDistance) closestDistance = distance;
    if (distance < 23) { crash(); return; }
    const far = Math.max(VW, VH) * 1.7;
    if (m.life <= 0 || Math.abs(dx) > far || Math.abs(dy) > far) missiles.splice(i, 1);
  }
  // A short red pulse signals missiles that are dangerously close without
  // obscuring the aircraft or remaining permanently on screen.
  if (closestDistance < 150) dangerFlash = Math.max(dangerFlash, (1 - closestDistance / 150) * 0.42);
  dangerFlash = Math.max(0, dangerFlash - dt * 1.8);
}
function drawMissile(m, camX, camY) {
  const sx = m.x - camX + W / 2, sy = m.y - camY + H / 2;
  for (const p of m.trail) {
    const a = Math.max(0, p.life) * (m.type === 'homing' ? 0.22 : 0.3);
    ctx.fillStyle = 'rgba(75,75,75,' + a + ')'; ctx.beginPath();
    ctx.arc(p.x - camX + W / 2, p.y - camY + H / 2, 2.5 + (1 - p.life) * 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(m.heading);
  // Exhaust flame, then a compact metal-bodied rocket. No crosshair/cross-shaped markers.
  ctx.fillStyle = 'rgba(255,130,35,0.8)'; ctx.beginPath(); ctx.moveTo(-10, -3); ctx.lineTo(-22 - Math.random() * 5, 0); ctx.lineTo(-10, 3); ctx.fill();
  ctx.fillStyle = m.type === 'homing' ? '#d9e0e5' : '#e8e3d6';
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(5, -4); ctx.lineTo(-10, -3); ctx.lineTo(-13, 0); ctx.lineTo(-10, 3); ctx.lineTo(5, 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#526273'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = '#8c9aa7'; ctx.beginPath(); ctx.moveTo(-5, -3); ctx.lineTo(-12, -8); ctx.lineTo(-9, -2); ctx.moveTo(-5, 3); ctx.lineTo(-12, 8); ctx.lineTo(-9, 2); ctx.fill();
  ctx.restore();
}
function drawWarnings(camX, camY) {
  for (const m of missiles) {
    const x = W / 2 + (m.x - camX) * settings.zoom;
    const y = H / 2 + (m.y - camY) * settings.zoom;
    if (x > 28 && x < W - 28 && y > 28 && y < H - 28) continue;
    const dx = x - W / 2, dy = y - H / 2;
    const scale = Math.min((W / 2 - 24) / Math.max(Math.abs(dx), 0.001), (H / 2 - 24) / Math.max(Math.abs(dy), 0.001));
    const ax = W / 2 + dx * scale, ay = H / 2 + dy * scale;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = m.type === 'homing' ? '#ffcf55' : '#ff765e';
    ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -7); ctx.lineTo(-5, 0); ctx.lineTo(-8, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.985; p.vy *= 0.985;
    if (p.life <= 0) particles.splice(i, 1);
  }
}
function drawParticles(camX, camY) {
  for (const p of particles) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.smoke ? 'rgba(75,80,85,' + (a * 0.5) + ')' : 'rgba(255,150,55,' + a + ')';
    ctx.beginPath(); ctx.arc(p.x - camX + W / 2, p.y - camY + H / 2, p.size * (1.2 - a * 0.25), 0, Math.PI * 2); ctx.fill();
  }
}

// ---------- Game state ----------
function formatTime(seconds) {
  const s = Math.floor(seconds); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function updateHud() {
  document.getElementById('time').textContent = 'TIME ' + formatTime(elapsed);
  document.getElementById('best').textContent = 'BEST ' + formatTime(bestTime);
}
function resetGame() {
  plane.x = 0; plane.y = 0; plane.heading = -Math.PI / 2; plane.bank = 0; plane.turn = 0;
  trail = []; trailTimer = 0; missiles = []; particles = []; elapsed = 0; spawnTimer = DIFFICULTY[settings.difficulty].firstDelay;
  shake = 0; dangerFlash = 0; crashed = false; updateHud();
}
function crash() {
  if (crashed) return;
  crashed = true; running = false; touches.clear();
  addExplosion(plane.x, plane.y, 70, 260);
  shake = 18;
  if (elapsed > bestTime) {
    bestTime = elapsed;
    try { localStorage.setItem('planeEvasionBest', String(bestTime)); } catch (e) {}
  }
  updateHud();
  document.getElementById('finalScore').textContent = 'Survived: ' + formatTime(elapsed) + '  ·  Best: ' + formatTime(bestTime);
  playTone(95, 0.8, 0.25, 'sawtooth');
  setTimeout(() => crashEl.classList.remove('hidden'), 450);
}
function begin() {
  if (panelEl.classList.contains('open')) return;
  // The document-level gesture handler normally unlocks audio first; retry here
  // as a fallback for keyboard activation and browsers with unusual event ordering.
  startAudio();
  crashEl.classList.add('hidden'); titleEl.classList.add('hidden');
  if (crashed) resetGame();
  running = true; last = performance.now();
}
titleEl.addEventListener('pointerdown', e => { e.preventDefault(); begin(); });
document.getElementById('restart').addEventListener('click', begin);

function update(dt) {
  elapsed += dt;
  const target = steerInput();
  plane.turn += (target - plane.turn) * Math.min(1, TURN_EASE * dt);
  plane.heading += plane.turn * settings.turn * dt;
  plane.bank += (plane.turn - plane.bank) * Math.min(1, 8 * dt);
  plane.x += Math.cos(plane.heading) * settings.speed * dt;
  plane.y += Math.sin(plane.heading) * settings.speed * dt;
  trailTimer += dt;
  if (trailTimer > 0.03) {
    trailTimer = 0;
    trail.push({ x: plane.x - Math.cos(plane.heading) * 30, y: plane.y - Math.sin(plane.heading) * 30, life: 1 });
  }
  for (let i = trail.length - 1; i >= 0; i--) { trail[i].life -= dt * 0.9; if (trail[i].life <= 0) trail.splice(i, 1); }
  updateMissiles(dt); updateParticles(dt); updateAudio(plane.turn); updateHud();
}
function render() {
  const camX = plane.x, camY = plane.y;
  VW = W / settings.zoom; VH = H / settings.zoom;
  drawSky();
  ctx.save();
  if (shake > 0) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.88; if (shake < 0.3) shake = 0; }
  ctx.translate(W / 2, H / 2); ctx.scale(settings.zoom, settings.zoom); ctx.translate(-W / 2, -H / 2);
  drawClouds(0, camX, camY); drawClouds(1, camX, camY); drawTrail(camX, camY);
  for (const m of missiles) drawMissile(m, camX, camY);
  drawPlane(plane.bank); drawSpeedStreaks(camX, camY); drawClouds(2, camX, camY); drawParticles(camX, camY);
  ctx.restore();
  // Warning arrows remain screen-aligned and readable outside the world zoom transform.
  drawWarnings(camX, camY);
  if (dangerFlash > 0) {
    ctx.fillStyle = 'rgba(220, 25, 35,' + dangerFlash + ')';
    ctx.fillRect(0, 0, W, H);
  }
}
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (running) update(dt); else if (particles.length) updateParticles(dt);
  render(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- Settings panel ----------
const $ = id => document.getElementById(id);
const panelEl = $('settings');
const fields = { zoom: v => Math.round(v * 100) + '%', turn: v => v.toFixed(1), speed: v => Math.round(v) };
function syncPanel() {
  for (const k in fields) { $(k).value = settings[k]; $(k + 'V').textContent = fields[k](settings[k]); }
  $('sound').checked = settings.sound; $('difficulty').value = settings.difficulty;
}
for (const k in fields) {
  $(k).addEventListener('input', () => { settings[k] = parseFloat($(k).value); $(k + 'V').textContent = fields[k](settings[k]); saveSettings(); });
}
$('sound').addEventListener('change', () => {
  settings.sound = $('sound').checked; saveSettings();
  if (settings.sound) startAudio();
  if (audio) audio.master.gain.setTargetAtTime(settings.sound ? 0.5 : 0, audio.ac.currentTime, 0.05);
});
$('difficulty').addEventListener('change', () => {
  settings.difficulty = $('difficulty').value; saveSettings();
  if (running) spawnTimer = Math.min(spawnTimer, DIFFICULTY[settings.difficulty].firstDelay);
});
let wasRunning = false;
function openSettings(e) {
  e.preventDefault(); e.stopPropagation(); touches.clear();
  wasRunning = running; running = false;
  if (audio && audio.ac.state === 'running') audio.ac.suspend();
  syncPanel(); panelEl.classList.add('open');
}
function closeSettings() {
  panelEl.classList.remove('open'); running = wasRunning && !crashed;
  last = performance.now();
  if (audio && settings.sound && audio.ac.state !== 'running') audio.ac.resume().catch(() => {});
}
$('gear').addEventListener('pointerdown', openSettings);
$('close').addEventListener('click', closeSettings);
