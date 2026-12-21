'use strict';

// Plane Evasion - Phase 4
// Keeps the original controls and visual style while adding state-safe audio,
// speed-relative missiles, longer lifetimes, missile collisions and chain reactions.

const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const titleEl = $('title'), crashEl = $('crash'), panelEl = $('settings');
let W=0,H=0,DPR=1,VW=0,VH=0;
function resize(){DPR=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;canvas.width=W*DPR;canvas.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0)}
addEventListener('resize',resize);resize();

const DEFAULTS={zoom:.4,turn:4,speed:420,sound:true,difficulty:'moderate',missileSpeed:100,missileFrequency:'normal'};
const settings={...DEFAULTS};
try{Object.assign(settings,JSON.parse(localStorage.getItem('planeEvasionSettings')||'{}'))}catch(e){}
settings.zoom=clamp(Number(settings.zoom)||.4,.4,1);settings.turn=clamp(Number(settings.turn)||4,1.5,4);settings.speed=clamp(Number(settings.speed)||420,180,420);
settings.missileSpeed=clamp(Number(settings.missileSpeed)||100,80,150);
if(!['relaxed','moderate','intense'].includes(settings.difficulty))settings.difficulty='moderate';
if(!['low','normal','high'].includes(settings.missileFrequency))settings.missileFrequency='normal';
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function saveSettings(){try{localStorage.setItem('planeEvasionSettings',JSON.stringify(settings))}catch(e){}}

const DIFFICULTY={
 relaxed:{firstDelay:4.2,interval:3.6,minInterval:2.0,speed:0.88,homing:.32},
 moderate:{firstDelay:3.2,interval:2.8,minInterval:1.25,speed:1,homing:.46},
 intense:{firstDelay:2.5,interval:2.15,minInterval:.82,speed:1.12,homing:.58}
};
const FREQUENCY={low:1.35,normal:1,high:.72};

// Input: hold either screen half, or use A/D and arrow keys.
const touches=new Map(),keys={left:false,right:false};
function steerInput(){let v=0;for(const s of touches.values())v+=s;if(keys.left)v--;if(keys.right)v++;return clamp(v,-1,1)}
canvas.addEventListener('pointerdown',e=>{e.preventDefault();if(running&&!panelEl.classList.contains('open'))touches.set(e.pointerId,e.clientX<W/2?-1:1)});
const release=e=>touches.delete(e.pointerId);canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('pointerleave',release);
addEventListener('keydown',e=>{const k=e.key.toLowerCase();if(k==='arrowleft'||k==='a')keys.left=true;if(k==='arrowright'||k==='d')keys.right=true;if(!running&&!panelEl.classList.contains('open')&&k!=='escape')begin()});
addEventListener('keyup',e=>{const k=e.key.toLowerCase();if(k==='arrowleft'||k==='a')keys.left=false;if(k==='arrowright'||k==='d')keys.right=false});

// Audio is explicitly tied to the flight state. Settings and crash always silence it.
let audio=null,audioWanted=false;
function createAudio(){if(audio)return audio;const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;try{
 const ac=new AC(),master=ac.createGain();master.gain.value=0;master.connect(ac.destination);
 const filter=ac.createBiquadFilter();filter.type='lowpass';filter.frequency.value=500;
 const engineGain=ac.createGain();engineGain.gain.value=.12;
 const o1=ac.createOscillator(),o2=ac.createOscillator();o1.type=o2.type='sawtooth';o1.frequency.value=70;o2.frequency.value=73;o1.connect(filter);o2.connect(filter);filter.connect(engineGain);engineGain.connect(master);o1.start();o2.start();
 const buf=ac.createBuffer(1,ac.sampleRate,ac.sampleRate),data=buf.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
 const noise=ac.createBufferSource();noise.buffer=buf;noise.loop=true;const nf=ac.createBiquadFilter();nf.type='bandpass';nf.frequency.value=900;nf.Q.value=.6;const ng=ac.createGain();ng.gain.value=.05;noise.connect(nf);nf.connect(ng);ng.connect(master);noise.start();
 audio={ac,master,o1,o2,ng};return audio;
 }catch(e){audio=null;return null}}
function resumeAudioFromGesture(){if(!settings.sound||!running||panelEl.classList.contains('open')||crashed)return;const a=createAudio();if(!a)return;audioWanted=true;if(a.ac.state!=='running')a.ac.resume().then(()=>{if(audioWanted&&running&&!panelEl.classList.contains('open')&&!crashed)updateAudio(plane.turn)}).catch(()=>{});else updateAudio(plane.turn)}
function silenceAudio(){audioWanted=false;if(!audio)return;try{audio.master.gain.cancelScheduledValues(audio.ac.currentTime);audio.master.gain.setValueAtTime(0,audio.ac.currentTime);if(audio.ac.state==='running')audio.ac.suspend().catch(()=>{})}catch(e){}}
function updateAudio(turn){if(!audio||!audioWanted||!running||!settings.sound||audio.ac.state!=='running')return;const t=audio.ac.currentTime;audio.master.gain.setTargetAtTime(.5,t,.06);const f=70+Math.abs(turn)*14;audio.o1.frequency.setTargetAtTime(f,t,.1);audio.o2.frequency.setTargetAtTime(f*1.04,t,.1);audio.ng.gain.setTargetAtTime(.05+Math.abs(turn)*.04,t,.1)}
function playTone(freq,duration,volume,type='sine'){if(!audio||!audioWanted||!settings.sound||!running||audio.ac.state!=='running')return;try{const o=audio.ac.createOscillator(),g=audio.ac.createGain(),t=audio.ac.currentTime;o.type=type;o.frequency.setValueAtTime(freq,t);g.gain.setValueAtTime(volume,t);g.gain.exponentialRampToValueAtTime(.001,t+duration);o.connect(g);g.connect(audio.master);o.start(t);o.stop(t+duration)}catch(e){}}
// Capture trusted gestures so mobile browsers can unlock Web Audio on Start.
document.addEventListener('pointerdown',()=>{if(!running&&!panelEl.classList.contains('open')&&settings.sound&&!crashed){const a=createAudio();if(a&&a.ac.state!=='running')a.ac.resume().catch(()=>{})}},true);
document.addEventListener('click',()=>{if(running)resumeAudioFromGesture()},true);
document.addEventListener('keydown',()=>{if(running)resumeAudioFromGesture()},true);

const plane={x:0,y:0,heading:-Math.PI/2,bank:0,turn:0};
let trail=[],trailTimer=0,missiles=[],particles=[],explosions=[],spawnTimer=0,elapsed=0;
let running=false,crashed=false,last=performance.now(),shake=0,dangerFlash=0,bestTime=0;
try{bestTime=Number(localStorage.getItem('planeEvasionBest')||0)||0}catch(e){}
const TURN_EASE=9,CHAIN_RADIUS=65;

// Deterministic cloud fields.
const LAYERS=[{depth:.25,cell:420,size:[60,110],alpha:.35,chance:.55},{depth:.55,cell:520,size:[90,160],alpha:.6,chance:.5},{depth:1.35,cell:700,size:[140,240],alpha:.85,chance:.4}];
function hash(a,b,c){let h=(a*374761393+b*668265263+c*2147483647)|0;h=(h^(h>>>13))*1274126177|0;return((h^(h>>>16))>>>0)/4294967296}
function drawCloud(x,y,r,alpha,seed){ctx.fillStyle=`rgba(255,255,255,${alpha})`;ctx.beginPath();for(let i=0;i<5;i++){const ox=(i-2)*r*.45,rr=r*(.45+hash(seed,i,7)*.35)*(1-Math.abs(i-2)*.12),oy=(hash(seed,i,3)-.5)*r*.2;ctx.moveTo(x+ox+rr,y+oy);ctx.arc(x+ox,y+oy,rr,0,Math.PI*2)}ctx.fill()}
function drawClouds(index,cx,cy){const L=LAYERS[index],x=cx*L.depth,y=cy*L.depth,x0=Math.floor((x-VW/2-L.size[1])/L.cell),x1=Math.floor((x+VW/2+L.size[1])/L.cell),y0=Math.floor((y-VH/2-L.size[1])/L.cell),y1=Math.floor((y+VH/2+L.size[1])/L.cell);for(let gx=x0;gx<=x1;gx++)for(let gy=y0;gy<=y1;gy++){if(hash(gx,gy,index+1)>L.chance)continue;const px=(gx+hash(gx,gy,11))*L.cell,py=(gy+hash(gx,gy,13))*L.cell,r=L.size[0]+hash(gx,gy,17)*(L.size[1]-L.size[0]);drawCloud(px-x+W/2,py-y+H/2,r,L.alpha,gx*31+gy*17)}}
function drawSky(){const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#2f7fd1');g.addColorStop(1,'#8cc8f0');ctx.fillStyle=g;ctx.fillRect(0,0,W,H)}
function planePath(){ctx.beginPath();ctx.moveTo(0,-34);ctx.quadraticCurveTo(7,-22,6,-4);ctx.lineTo(40,10);ctx.lineTo(40,18);ctx.lineTo(6,12);ctx.lineTo(5,26);ctx.lineTo(18,32);ctx.lineTo(18,38);ctx.lineTo(0,34);ctx.lineTo(-18,38);ctx.lineTo(-18,32);ctx.lineTo(-5,26);ctx.lineTo(-6,12);ctx.lineTo(-40,18);ctx.lineTo(-40,10);ctx.lineTo(-6,-4);ctx.quadraticCurveTo(-7,-22,0,-34);ctx.closePath()}
function drawPlane(){ctx.save();ctx.translate(W/2,H/2);ctx.rotate(plane.heading+Math.PI/2);const sx=1-Math.abs(plane.bank)*.18;ctx.save();ctx.translate(16,22);ctx.scale(sx,1);ctx.fillStyle='rgba(20,50,90,.18)';planePath();ctx.fill();ctx.restore();ctx.scale(sx,1);planePath();ctx.fillStyle='#f4f6f8';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#34506e';ctx.stroke();ctx.fillStyle='#2d6fb0';ctx.beginPath();ctx.ellipse(0,-14,4,9,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#d9483b';ctx.fillRect(-38,0,14,6);ctx.fillRect(24,0,14,6);ctx.restore()}
function drawTrail(cx,cy){for(const p of trail){ctx.fillStyle=`rgba(255,255,255,${p.life*.55})`;ctx.beginPath();ctx.arc(p.x-cx+W/2,p.y-cy+H/2,3+(1-p.life)*7,0,Math.PI*2);ctx.fill()}}
function drawStreaks(cx,cy){const dx=Math.cos(plane.heading),dy=Math.sin(plane.heading);ctx.strokeStyle='rgba(255,255,255,.22)';ctx.lineWidth=2;for(let i=0;i<10;i++){const px=W/2-VW/2+((hash(i,1,5)*VW*1.4-cx*1.8)%(VW*1.4)+VW*1.4)%(VW*1.4)-VW*.2,py=H/2-VH/2+((hash(i,2,5)*VH*1.4-cy*1.8)%(VH*1.4)+VH*1.4)%(VH*1.4)-VH*.2;ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px-dx*40,py-dy*40);ctx.stroke()}}

// Missile speeds are relative to plane speed, then adjusted by difficulty and player multiplier.
function spawnMissile(){const cfg=DIFFICULTY[settings.difficulty],angle=Math.random()*Math.PI*2,r=Math.max(VW,VH)*(.62+Math.random()*.24),x=plane.x+Math.cos(angle)*r,y=plane.y+Math.sin(angle)*r,to=Math.atan2(plane.y-y,plane.x-x),homing=Math.random()<cfg.homing;
 const relative=(homing?.88:1.08)*(settings.missileSpeed/100)*cfg.speed*(1+Math.min(elapsed/150,.25));
 missiles.push({x,y,heading:to+(Math.random()-.5)*(homing?.5:.12),speed:settings.speed*relative,type:homing?'homing':'rocket',age:0,life:homing?15:12,lockDelay:homing?1.1:0,turnRate:homing?1.05+Math.min(elapsed/180,.25):0,trail:[],wobble:Math.random()*Math.PI*2,radius:9});
 playTone(homing?520:680,.16,.035,'triangle')}
function addParticles(x,y,count,power){for(let i=0;i<count;i++){const a=Math.random()*Math.PI*2,s=(.25+Math.random())*power;particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:.55+Math.random()*.8,maxLife:1.35,size:2+Math.random()*5,smoke:Math.random()<.55})}}
function triggerExplosion(x,y,scale=1){explosions.push({x,y,age:0,life:.62,radius:CHAIN_RADIUS*scale,scale,chainChecked:false});addParticles(x,y,Math.round(24*scale),170*scale);playTone(115,.22,.055,'sawtooth')}
// Explosions are processed as a queue. Each missile can be consumed only once,
// preventing repeat triggers and ensuring chain reactions terminate safely.
function processChainReactions(){for(let eIndex=0;eIndex<explosions.length;eIndex++){const ex=explosions[eIndex];if(ex.chainChecked)continue;ex.chainChecked=true;for(let i=missiles.length-1;i>=0;i--){const m=missiles[i];if(Math.hypot(m.x-ex.x,m.y-ex.y)<=ex.radius+m.radius){missiles.splice(i,1);triggerExplosion(m.x,m.y,.72)}}}}
function updateMissiles(dt){const cfg=DIFFICULTY[settings.difficulty];spawnTimer-=dt;if(spawnTimer<=0){spawnMissile();const ramp=Math.min(elapsed/100,1),freq=FREQUENCY[settings.missileFrequency];spawnTimer=Math.max(cfg.minInterval,cfg.interval-ramp*.8)*freq*(.82+Math.random()*.36)}
 let closest=Infinity;
 for(let i=missiles.length-1;i>=0;i--){const m=missiles[i];m.age+=dt;m.life-=dt;if(m.type==='homing'&&m.age>m.lockDelay){const desired=Math.atan2(plane.y-m.y,plane.x-m.x),diff=Math.atan2(Math.sin(desired-m.heading),Math.cos(desired-m.heading));m.heading+=clamp(diff,-m.turnRate*dt,m.turnRate*dt)}
 m.trail.push({x:m.x,y:m.y,life:1});if(m.trail.length>13)m.trail.shift();for(const p of m.trail)p.life-=dt*2.5;m.x+=Math.cos(m.heading)*m.speed*dt;m.y+=Math.sin(m.heading)*m.speed*dt;
 const dx=m.x-plane.x,dy=m.y-plane.y,d=Math.hypot(dx,dy);closest=Math.min(closest,d);if(d<23){crash();return}
 const far=Math.max(VW,VH)*1.7;if(m.life<=0||Math.abs(dx)>far||Math.abs(dy)>far){missiles.splice(i,1);triggerExplosion(m.x,m.y,.55)}}
 // Direct missile-to-missile impacts. Both missiles are removed before effects are queued.
 for(let i=missiles.length-1;i>=0;i--){const a=missiles[i];if(!a)continue;for(let j=i-1;j>=0;j--){const b=missiles[j];if(Math.hypot(a.x-b.x,a.y-b.y)<a.radius+b.radius+2){missiles.splice(i,1);missiles.splice(j,1);triggerExplosion(a.x,a.y,.85);triggerExplosion(b.x,b.y,.85);break}}}
 processChainReactions();if(closest<150)dangerFlash=Math.max(dangerFlash,(1-closest/150)*.42);dangerFlash=Math.max(0,dangerFlash-dt*1.8)}
function drawMissile(m,cx,cy){for(const p of m.trail){const a=Math.max(0,p.life)*(m.type==='homing'?.22:.3);ctx.fillStyle=`rgba(75,75,75,${a})`;ctx.beginPath();ctx.arc(p.x-cx+W/2,p.y-cy+H/2,2.5+(1-p.life)*2,0,Math.PI*2);ctx.fill()}const sx=m.x-cx+W/2,sy=m.y-cy+H/2;ctx.save();ctx.translate(sx,sy);ctx.rotate(m.heading);ctx.fillStyle='rgba(255,130,35,.8)';ctx.beginPath();ctx.moveTo(-10,-3);ctx.lineTo(-22-Math.random()*5,0);ctx.lineTo(-10,3);ctx.fill();ctx.fillStyle=m.type==='homing'?'#d9e0e5':'#e8e3d6';ctx.beginPath();ctx.moveTo(13,0);ctx.lineTo(5,-4);ctx.lineTo(-10,-3);ctx.lineTo(-13,0);ctx.lineTo(-10,3);ctx.lineTo(5,4);ctx.closePath();ctx.fill();ctx.strokeStyle='#526273';ctx.lineWidth=1.2;ctx.stroke();ctx.fillStyle='#8c9aa7';ctx.beginPath();ctx.moveTo(-5,-3);ctx.lineTo(-12,-8);ctx.lineTo(-9,-2);ctx.moveTo(-5,3);ctx.lineTo(-12,8);ctx.lineTo(-9,2);ctx.fill();ctx.restore()}
function drawWarnings(cx,cy){for(const m of missiles){const x=W/2+(m.x-cx)*settings.zoom,y=H/2+(m.y-cy)*settings.zoom;if(x>28&&x<W-28&&y>28&&y<H-28)continue;const dx=x-W/2,dy=y-H/2,s=Math.min((W/2-24)/Math.max(Math.abs(dx),.001),(H/2-24)/Math.max(Math.abs(dy),.001)),ax=W/2+dx*s,ay=H/2+dy*s;ctx.save();ctx.translate(ax,ay);ctx.rotate(Math.atan2(dy,dx));ctx.fillStyle=m.type==='homing'?'#ffcf55':'#ff765e';ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(-8,-7);ctx.lineTo(-5,0);ctx.lineTo(-8,7);ctx.closePath();ctx.fill();ctx.restore()}}
function updateParticles(dt){for(let i=particles.length-1;i>=0;i--){const p=particles[i];p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.985;p.vy*=.985;if(p.life<=0)particles.splice(i,1)}for(let i=explosions.length-1;i>=0;i--){explosions[i].age+=dt;if(explosions[i].age>=explosions[i].life)explosions.splice(i,1)}}
function drawParticles(cx,cy){for(const p of particles){const a=Math.max(0,p.life/p.maxLife);ctx.fillStyle=p.smoke?`rgba(75,80,85,${a*.5})`:`rgba(255,150,55,${a})`;ctx.beginPath();ctx.arc(p.x-cx+W/2,p.y-cy+H/2,p.size*(1.2-a*.25),0,Math.PI*2);ctx.fill()}for(const e of explosions){const t=e.age/e.life,r=(8+t*e.radius*.75)*e.scale;ctx.fillStyle=`rgba(255,235,160,${(1-t)*.8})`;ctx.beginPath();ctx.arc(e.x-cx+W/2,e.y-cy+H/2,r*.55,0,Math.PI*2);ctx.fill();ctx.strokeStyle=`rgba(255,115,35,${1-t})`;ctx.lineWidth=4*(1-t)+1;ctx.beginPath();ctx.arc(e.x-cx+W/2,e.y-cy+H/2,r,0,Math.PI*2);ctx.stroke()}}

function formatTime(n){const s=Math.floor(n);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
function updateHud(){$('time').textContent='TIME '+formatTime(elapsed);$('best').textContent='BEST '+formatTime(bestTime)}
function resetGame(){plane.x=plane.y=0;plane.heading=-Math.PI/2;plane.bank=plane.turn=0;trail=[];trailTimer=0;missiles=[];particles=[];explosions=[];elapsed=0;spawnTimer=DIFFICULTY[settings.difficulty].firstDelay;shake=dangerFlash=0;crashed=false;updateHud()}
function crash(){if(crashed)return;crashed=true;running=false;touches.clear();silenceAudio();addParticles(plane.x,plane.y,70,260);triggerExplosion(plane.x,plane.y,1.5);silenceAudio();shake=18;if(elapsed>bestTime){bestTime=elapsed;try{localStorage.setItem('planeEvasionBest',String(bestTime))}catch(e){}}updateHud();$('finalScore').textContent='Survived: '+formatTime(elapsed)+'  ·  Best: '+formatTime(bestTime);setTimeout(()=>crashEl.classList.remove('hidden'),450)}
function begin(){if(panelEl.classList.contains('open'))return;crashEl.classList.add('hidden');titleEl.classList.add('hidden');if(crashed)resetGame();running=true;last=performance.now();resumeAudioFromGesture()}
titleEl.addEventListener('pointerdown',e=>{e.preventDefault();begin()});$('restart').addEventListener('click',begin);
function update(dt){elapsed+=dt;const target=steerInput();plane.turn+=(target-plane.turn)*Math.min(1,TURN_EASE*dt);plane.heading+=plane.turn*settings.turn*dt;plane.bank+=(plane.turn-plane.bank)*Math.min(1,8*dt);plane.x+=Math.cos(plane.heading)*settings.speed*dt;plane.y+=Math.sin(plane.heading)*settings.speed*dt;trailTimer+=dt;if(trailTimer>.03){trailTimer=0;trail.push({x:plane.x-Math.cos(plane.heading)*30,y:plane.y-Math.sin(plane.heading)*30,life:1})}for(let i=trail.length-1;i>=0;i--){trail[i].life-=dt*.9;if(trail[i].life<=0)trail.splice(i,1)}updateMissiles(dt);updateParticles(dt);updateAudio(plane.turn);updateHud()}
function render(){const cx=plane.x,cy=plane.y;VW=W/settings.zoom;VH=H/settings.zoom;drawSky();ctx.save();if(shake>0){ctx.translate((Math.random()-.5)*shake,(Math.random()-.5)*shake);shake*=.88;if(shake<.3)shake=0}ctx.translate(W/2,H/2);ctx.scale(settings.zoom,settings.zoom);ctx.translate(-W/2,-H/2);drawClouds(0,cx,cy);drawClouds(1,cx,cy);drawTrail(cx,cy);for(const m of missiles)drawMissile(m,cx,cy);drawPlane();drawStreaks(cx,cy);drawClouds(2,cx,cy);drawParticles(cx,cy);ctx.restore();drawWarnings(cx,cy);if(dangerFlash>0){ctx.fillStyle=`rgba(220,25,35,${dangerFlash})`;ctx.fillRect(0,0,W,H)}}
function frame(now){const dt=Math.min((now-last)/1000,.05);last=now;if(running)update(dt);else if(particles.length||explosions.length)updateParticles(dt);render();requestAnimationFrame(frame)}requestAnimationFrame(frame);

// Settings UI and pause/resume lifecycle.
const fields={zoom:v=>Math.round(v*100)+'%',turn:v=>v.toFixed(1),speed:v=>Math.round(v),missileSpeed:v=>Math.round(v)+'%'};
function syncPanel(){for(const k in fields){$(k).value=settings[k];$(k+'V').textContent=fields[k](settings[k])}$('sound').checked=settings.sound;$('difficulty').value=settings.difficulty;$('missileFrequency').value=settings.missileFrequency}
for(const k of Object.keys(fields))$(k).addEventListener('input',()=>{settings[k]=parseFloat($(k).value);$(k+'V').textContent=fields[k](settings[k]);saveSettings()});
$('sound').addEventListener('change',()=>{settings.sound=$('sound').checked;saveSettings();if(!settings.sound)silenceAudio();else if(running)resumeAudioFromGesture()});
$('difficulty').addEventListener('change',()=>{settings.difficulty=$('difficulty').value;saveSettings();if(running)spawnTimer=Math.min(spawnTimer,DIFFICULTY[settings.difficulty].firstDelay)});
$('missileFrequency').addEventListener('change',()=>{settings.missileFrequency=$('missileFrequency').value;saveSettings()});
let wasRunning=false;
function openSettings(e){e.preventDefault();e.stopPropagation();touches.clear();wasRunning=running;running=false;silenceAudio();syncPanel();panelEl.classList.add('open')}
function closeSettings(){panelEl.classList.remove('open');running=wasRunning&&!crashed;last=performance.now();if(running)resumeAudioFromGesture()}
$('gear').addEventListener('pointerdown',openSettings);$('close').addEventListener('click',closeSettings);
