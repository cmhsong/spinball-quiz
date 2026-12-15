/* 과녁 맞추기 · 다트 던지기 퀴즈 — 물리 엔진: Matter.js (https://github.com/liabru/matter-js, MIT) */
(() => {
  'use strict';
  const GAME = document.body.dataset.game === 'dart' ? 'dart' : 'target';
  const IS_DART = GAME === 'dart';
  const $ = (sel) => document.querySelector(sel);

  /* ---------- 문제 데이터 (스핀볼과 같은 저장소를 함께 씀) ---------- */
  const STORAGE_KEY = 'spinball-questions-v1';
  const SAMPLES = [
    { q: '대한민국의 수도는 어디일까요?', a: '서울' },
    { q: '물의 화학식은 무엇일까요?', a: 'H2O' },
    { q: '3 × 7 = ?', a: '21' },
    { q: '태양계에서 가장 큰 행성은?', a: '목성' },
    { q: '훈민정음을 창제한 왕은 누구일까요?', a: '세종대왕|세종' },
    { q: '"사과"를 영어로 하면?', a: 'apple' },
    { q: '삼각형 내각의 합은 몇 도일까요?', a: '180|180도' },
    { q: '1년은 몇 개월일까요?', a: '12|12개월' },
  ];
  function loadQuestions() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(data)) {
        return data.filter((x) => x && typeof x === 'object')
          .map((x) => ({ q: String(x.q ?? ''), a: String(x.a ?? '') }));
      }
    } catch (e) { /* 저장된 내용이 없거나 손상됨 */ }
    return SAMPLES.map((x) => ({ ...x }));
  }
  const colorOf = (i, n) => `hsl(${Math.round((i * 360) / Math.max(n, 1))}, 78%, 52%)`;

  /* ---------- 설정 (화면 크기 · 글자 크기 · 소리 · 속도) ---------- */
  const PREF_KEY = 'spinball-prefs-v1';
  const prefs = { stage: 520, qsize: 28, sound: true, speed: 1 };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY)) || {}); } catch (e) { /* 무시 */ }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || lo));
  const SPEED_NAMES = ['느리게', '보통', '빠르게'];

  function applyPrefs() {
    prefs.stage = clamp(prefs.stage, 280, 1160);
    prefs.qsize = clamp(prefs.qsize, 16, 96);
    prefs.sound = prefs.sound !== false;
    prefs.speed = [0, 1, 2].includes(prefs.speed) ? prefs.speed : 1;
    document.documentElement.style.setProperty('--stage', prefs.stage + 'px');
    document.documentElement.style.setProperty('--qsize', prefs.qsize + 'px');
    $('#soundBtn').textContent = prefs.sound ? '🔊 소리 켜짐' : '🔇 소리 꺼짐';
    $('#speedBtn').textContent = SPEED_NAMES[prefs.speed];
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* 무시 */ }
  }

  /* ---------- 소리 (Web Audio로 직접 합성) ---------- */
  let actx = null;
  function initAudio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { actx = new AC(); } catch (e) { actx = null; }
  }
  function tone(f1, f2, dur, type, vol, delay) {
    if (!actx || !prefs.sound) return;
    const t = actx.currentTime + (delay || 0);
    const o = actx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = actx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    if (!actx || !prefs.sound) return;
    const t = actx.currentTime;
    const buf = actx.createBuffer(1, Math.ceil(actx.sampleRate * dur), actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = actx.createBufferSource();
    src.buffer = buf;
    const f = actx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = actx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(actx.destination);
    src.start(t);
  }
  const sfx = {
    shot: () => { noise(0.13, 0.5, 1700); tone(190, 60, 0.12, 'square', 0.12); },
    hit: () => { tone(880, 1320, 0.2, 'triangle', 0.25, 0.05); },
    miss: () => { tone(170, 90, 0.16, 'sine', 0.2, 0.04); },
    whoosh: () => { noise(0.22, 0.22, 3200); },
    thunk: () => { tone(230, 110, 0.09, 'square', 0.22); noise(0.05, 0.3, 900); },
    correct: () => { tone(660, 660, 0.12, 'triangle', 0.22); tone(990, 990, 0.25, 'triangle', 0.22, 0.12); },
    wrong: () => { tone(210, 140, 0.28, 'sawtooth', 0.12); },
  };

  /* ---------- 캔버스 ---------- */
  const W = 520, C = W / 2;
  const canvas = $('#board');
  const ctx = canvas.getContext('2d');
  const dpr = Math.max(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = W * dpr;
  ctx.scale(dpr, dpr);
  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * W) / r.height };
  };

  /* ---------- 게임 상태 ---------- */
  let deck = [];        // [{q, a, no, color}]
  let done = new Set(); // 이미 뽑힌 문제
  let drawn = [];       // [{item, status}]
  let current = null;   // 문제 창에 떠 있는 항목
  let busy = false;     // 명중 연출 중
  let particles = [];
  let marks = [];       // 총알 자국 · 꽂힌 다트
  let pointer = null;   // 마우스 위치 (과녁 맞추기 조준점)
  const remaining = () => deck.filter((it) => !done.has(it));

  /* ---------- 과녁 맞추기: 떠다니는 과녁 ---------- */
  const { Engine, Bodies, Body, Composite } = Matter;
  const engine = Engine.create();
  engine.gravity.x = 0;
  engine.gravity.y = 0;
  let targets = []; // [{body, item}]
  let targetR = 40;
  if (!IS_DART) {
    const T = 120, opt = { isStatic: true, restitution: 1, friction: 0 };
    Composite.add(engine.world, [
      Bodies.rectangle(C, -T / 2, W + 2 * T, T, opt),
      Bodies.rectangle(C, W + T / 2, W + 2 * T, T, opt),
      Bodies.rectangle(-T / 2, C, T, W + 2 * T, opt),
      Bodies.rectangle(W + T / 2, C, T, W + 2 * T, opt),
    ]);
  }
  const TARGET_SPEED = [1.2, 2.3, 3.8];

  function buildTargets() {
    targets.forEach((t) => Composite.remove(engine.world, t.body));
    targetR = Math.max(20, Math.min(50, 150 / Math.sqrt(Math.max(deck.length, 1))));
    targets = deck.map((item) => {
      const m = targetR + 6;
      const body = Bodies.circle(m + Math.random() * (W - 2 * m), m + Math.random() * (W - 2 * m), targetR, {
        restitution: 1, friction: 0, frictionAir: 0, frictionStatic: 0, inertia: Infinity,
      });
      const a = Math.random() * Math.PI * 2;
      Body.setVelocity(body, { x: Math.cos(a) * 2, y: Math.sin(a) * 2 });
      Composite.add(engine.world, body);
      return { body, item };
    });
  }

  function stepTargets() {
    const sp = TARGET_SPEED[prefs.speed];
    Engine.update(engine, 1000 / 60);
    for (const { body } of targets) {
      let { x, y } = body.velocity;
      let v = Math.hypot(x, y);
      if (v < 0.05) { const a = Math.random() * Math.PI * 2; x = Math.cos(a); y = Math.sin(a); v = 1; }
      Body.setVelocity(body, { x: (x / v) * sp, y: (y / v) * sp });
      const p = body.position;
      if (p.x < 0 || p.x > W || p.y < 0 || p.y > W) Body.setPosition(body, { x: C, y: C });
    }
  }

  function burst(x, y, color) {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 5;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, color: i % 3 ? color : '#fff' });
    }
  }

  function shoot(x, y) {
    if (busy || current || deck.length === 0) return;
    initAudio();
    sfx.shot();
    let hit = null;
    for (let i = targets.length - 1; i >= 0; i--) {
      const p = targets[i].body.position;
      if (Math.hypot(p.x - x, p.y - y) <= targetR) { hit = i; break; }
    }
    if (hit === null) {
      marks.push({ x, y, life: 1 });
      if (targets.length > 0) { sfx.miss(); setNotice('빗나갔어요! 다시 조준해 보세요.'); }
      return;
    }
    const [t] = targets.splice(hit, 1);
    Composite.remove(engine.world, t.body);
    sfx.hit();
    burst(t.body.position.x, t.body.position.y, t.item.color);
    reveal(t.item, '🎯 ' + t.item.no + '번 과녁 명중!');
  }

  /* ---------- 다트 던지기 ---------- */
  const RB = 215, BULL = 26;
  const AIM_SPEED = [0.55, 1, 1.7];
  let aimT = 0;         // 조준점이 움직인 시간(초)
  let boardRot = 0;     // 다트판이 돌아간 각도(라디안)
  const ROT_SPEED = [0.25, 0.5, 0.9]; // 초당 회전 각도
  let flight = null;    // 날아가는 다트 {x, y, start}
  const FLIGHT_MS = 300;

  function aimPoint() {
    const A = RB * 0.8;
    return { x: C + A * Math.sin(aimT * 1.7), y: C + A * Math.sin(aimT * 2.3 + 1) };
  }

  function throwDart() {
    if (!IS_DART || busy || current || flight || remaining().length === 0) return;
    initAudio();
    sfx.whoosh();
    const p = aimPoint();
    flight = { x: p.x + (Math.random() - 0.5) * 10, y: p.y + (Math.random() - 0.5) * 10, start: performance.now() };
    // 화면 갱신 속도와 상관없이 정해진 시간 뒤에 꽂히도록 타이머로 처리
    setTimeout(() => { if (flight) landDart(); }, FLIGHT_MS);
    refreshUI();
  }

  function landDart() {
    const { x, y } = flight;
    flight = null;
    sfx.thunk();
    const rest = remaining();
    const d = Math.hypot(x - C, y - C);
    // 판에 꽂힌 다트는 판과 함께 돌도록 꽂힌 순간의 판 각도를 기억
    marks.push({ x, y, rot0: boardRot, onBoard: d <= RB });
    if (d > RB) {
      setNotice('과녁 밖으로 나갔어요! 다시 던져 보세요.');
      refreshUI();
      return;
    }
    let item, msg;
    if (d <= BULL) {
      item = rest[Math.floor(Math.random() * rest.length)];
      msg = '🎯 정중앙 명중! 행운의 문제 ' + item.no + '번!';
    } else {
      const step = (Math.PI * 2) / rest.length;
      const ang = ((Math.atan2(y - C, x - C) + Math.PI / 2 - boardRot) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      item = rest[Math.min(rest.length - 1, Math.floor(ang / step))];
      msg = '🎯 ' + item.no + '번 칸 명중!';
    }
    sfx.hit();
    burst(x, y, item.color);
    reveal(item, msg);
  }

  // 맞힌 번호를 확인할 시간(5초)을 준 뒤 문제 창을 띄움
  const REVEAL_MS = 5000;
  let pending = null; // 확인 시간 동안 보여 줄 {item, until}
  const secondsLeft = () => Math.max(1, Math.ceil((pending.until - performance.now()) / 1000));

  function reveal(item, msg) {
    busy = true;
    const entry = { item, status: null };
    pending = { item, until: performance.now() + REVEAL_MS };
    const show = () => { if (pending) setNotice(msg + ' ' + secondsLeft() + '초 뒤에 문제가 나옵니다.'); };
    show();
    const timer = setInterval(show, 250);
    refreshUI();
    setTimeout(() => {
      clearInterval(timer);
      setNotice(msg);
      pending = null;
      busy = false;
      done.add(item);
      drawn.push(entry);
      if (IS_DART) marks = [];
      refreshUI();
      openQuestion(entry);
    }, REVEAL_MS);
  }

  /* ---------- 그리기 ---------- */
  function numberLabel(x, y, r, text, color) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.fillStyle = color || '#1b2848';
    ctx.font = `800 ${Math.round(r * (String(text).length > 2 ? 0.95 : 1.25))}px "Malgun Gothic", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(text), x, y + 1);
  }

  function drawTargetGame() {
    // 배경
    const g = ctx.createLinearGradient(0, 0, 0, W);
    g.addColorStop(0, '#1d3a6e'); g.addColorStop(1, '#14264d');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(0, 0, W, W, 22); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, W, W, 22); ctx.clip();

    for (const m of marks) {
      ctx.globalAlpha = Math.max(m.life, 0);
      ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#0a1226'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const { body, item } of targets) {
      const { x, y } = body.position, r = targetR;
      ctx.beginPath(); ctx.arc(x, y + 3, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fill();
      const rings = [[1, item.color], [0.8, '#fff'], [0.6, '#e5394b'], [0.4, '#fff']];
      for (const [k, col] of rings) {
        ctx.beginPath(); ctx.arc(x, y, r * k, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
      }
      ctx.fillStyle = '#1b2848';
      ctx.font = `800 ${Math.round(r * (item.no > 99 ? 0.4 : 0.52))}px "Malgun Gothic", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(item.no), x, y + 1);
    }
    drawParticles();

    if (deck.length > 0 && targets.length === 0 && !busy) centerText('모든 과녁을 맞혔습니다!');
    if (pointer && !current && !pending) crosshair(pointer.x, pointer.y, '#ffc83d');
    drawPending();
    ctx.restore();
  }

  function drawDartGame() {
    ctx.clearRect(0, 0, W, W);
    const rest = remaining();
    // 바깥 테
    ctx.beginPath(); ctx.arc(C, C, RB + 22, 0, Math.PI * 2);
    ctx.fillStyle = '#0c1428'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = '#ffc83d'; ctx.stroke();

    const n = rest.length;
    if (n === 0) {
      ctx.beginPath(); ctx.arc(C, C, RB, 0, Math.PI * 2);
      ctx.fillStyle = '#243458'; ctx.fill();
    }
    const step = (Math.PI * 2) / Math.max(n, 1);
    rest.forEach((item, i) => {
      const a0 = -Math.PI / 2 + boardRot + i * step, a1 = a0 + step;
      ctx.beginPath(); ctx.moveTo(C, C); ctx.arc(C, C, RB, a0, a1); ctx.closePath();
      ctx.fillStyle = item.color; ctx.fill();
      // 다트판 느낌의 안쪽 띠
      ctx.beginPath(); ctx.arc(C, C, RB * 0.5, a0, a1); ctx.arc(C, C, RB * 0.42, a1, a0, true); ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fill();
      ctx.beginPath(); ctx.arc(C, C, RB, a0, a1); ctx.arc(C, C, RB * 0.92, a1, a0, true); ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fill();
      if (n > 1) {
        ctx.beginPath(); ctx.moveTo(C, C); ctx.lineTo(C + Math.cos(a0) * RB, C + Math.sin(a0) * RB);
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
      }
    });
    rest.forEach((item, i) => {
      const mid = -Math.PI / 2 + boardRot + (i + 0.5) * step;
      const lr = Math.max(9, Math.min(24, (RB * 0.72 * step) / 2.6));
      numberLabel(C + Math.cos(mid) * RB * 0.72, C + Math.sin(mid) * RB * 0.72, lr, item.no);
    });
    // 정중앙
    if (n > 0) {
      ctx.beginPath(); ctx.arc(C, C, BULL, 0, Math.PI * 2);
      ctx.fillStyle = '#e5394b'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#ffc83d'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 22px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', C, C + 1);
    } else if (deck.length > 0 && !busy) {
      centerText('모든 문제를 풀었습니다!');
    }

    for (const m of marks) {
      if (!m.onBoard) { dart(m.x, m.y, 1); continue; }
      const da = boardRot - m.rot0, dx = m.x - C, dy = m.y - C;
      dart(C + dx * Math.cos(da) - dy * Math.sin(da), C + dx * Math.sin(da) + dy * Math.cos(da), 1);
    }
    drawParticles();

    if (flight) {
      const k = Math.min((performance.now() - flight.start) / FLIGHT_MS, 1), e = 1 - (1 - k) * (1 - k);
      dart(C + (flight.x - C) * e, W + 30 + (flight.y - W - 30) * e, 3.2 - 2.2 * e);
    } else if (n > 0 && !busy && !current) {
      const p = aimPoint();
      crosshair(p.x, p.y, '#fff');
    }
    drawPending();
  }

  const DART_SCALE = 1.3 * 1.2; // 다트 크기: 처음보다 30% 키운 뒤 다시 20% 더 크게
  function dart(x, y, s) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(s * DART_SCALE, s * DART_SCALE);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(13, 13);
    ctx.lineWidth = 4; ctx.strokeStyle = '#d9dde8'; ctx.lineCap = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, 13); ctx.lineTo(24, 16); ctx.lineTo(21, 21); ctx.lineTo(16, 24); ctx.closePath();
    ctx.fillStyle = '#ffc83d'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#111'; ctx.fill();
    ctx.restore();
  }

  function crosshair(x, y, color) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 4;
    ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 24, y); ctx.lineTo(x - 7, y); ctx.moveTo(x + 7, y); ctx.lineTo(x + 24, y);
    ctx.moveTo(x, y - 24); ctx.lineTo(x, y - 7); ctx.moveTo(x, y + 7); ctx.lineTo(x, y + 24);
    ctx.stroke();
    ctx.restore();
  }

  // 확인 시간 동안 맞힌 번호를 크게 보여 줌
  function drawPending() {
    if (!pending) return;
    const { item } = pending;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(C, C, 82, 0, Math.PI * 2);
    ctx.fillStyle = item.color; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 7; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 6;
    ctx.font = `900 ${item.no > 99 ? 58 : 80}px "Malgun Gothic", sans-serif`;
    ctx.fillText(item.no + '번', C, C + 3);
    ctx.shadowBlur = 0;
    const label = secondsLeft() + '초 뒤에 문제가 나옵니다';
    ctx.font = '800 20px "Malgun Gothic", sans-serif';
    const w = ctx.measureText(label).width + 36;
    ctx.beginPath(); ctx.roundRect(C - w / 2, C + 100, w, 40, 20);
    ctx.fillStyle = 'rgba(10,18,38,.88)'; ctx.fill();
    ctx.fillStyle = '#ffc83d';
    ctx.fillText(label, C, C + 121);
    ctx.restore();
  }

  function centerText(text) {
    ctx.fillStyle = '#fff'; ctx.font = '800 26px "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🎉 ' + text, C, C);
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- 진행 ---------- */
  const STEP = 1000 / 60;
  let last = performance.now(), acc = 0;

  function tick() {
    if (IS_DART) {
      if (!current && !busy) boardRot = (boardRot + (STEP / 1000) * ROT_SPEED[prefs.speed]) % (Math.PI * 2);
      if (!flight && !busy && !current) {
        aimT += (STEP / 1000) * AIM_SPEED[prefs.speed];
      }
    } else {
      if (!current) stepTargets();
      for (const m of marks) m.life -= 0.012;
      marks = marks.filter((m) => m.life > 0);
    }
    for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 0.03; }
    particles = particles.filter((p) => p.life > 0);
  }

  function frame(now) {
    acc += Math.min(now - last, 100);
    last = now;
    let n = 0;
    while (acc >= STEP && n < 4) { tick(); acc -= STEP; n++; }
    if (n === 4) acc = 0;
    if (IS_DART) drawDartGame(); else drawTargetGame();
    requestAnimationFrame(frame);
  }

  function newGame() {
    const valid = loadQuestions().filter((x) => x.q.trim() !== '');
    deck = valid.map((x, i) => ({ q: x.q.trim(), a: x.a.trim(), no: i + 1, color: colorOf(i, valid.length) }));
    done = new Set();
    drawn = [];
    current = null;
    busy = false;
    flight = null;
    particles = [];
    marks = [];
    if (!IS_DART) buildTargets();
    setNotice('');
    refreshUI();
  }

  /* ---------- 화면 갱신 ---------- */
  function setNotice(t) { $('#notice').textContent = t; }

  function refreshUI() {
    const left = remaining().length;
    $('#sCorrect').textContent = drawn.filter((d) => d.status === 'correct').length;
    $('#sWrong').textContent = drawn.filter((d) => d.status === 'wrong').length;
    $('#sLeft').textContent = left;
    $('#throwBtn').disabled = left === 0 || !!flight || busy;
    if (deck.length === 0) setNotice('문제가 없습니다. [문제 편집]에서 문제를 입력해 주세요.');
    else if (left === 0 && !busy && !current) setNotice('🎉 모든 문제를 풀었습니다! [다시 시작]을 누르면 새 게임이 시작됩니다.');

    const box = $('#history');
    box.textContent = '';
    if (drawn.length === 0) {
      const e = document.createElement('span');
      e.className = 'empty';
      e.textContent = '아직 맞힌 문제가 없습니다.';
      box.appendChild(e);
    }
    for (const entry of drawn) {
      const b = document.createElement('button');
      b.className = 'chip' + (entry.status ? ' ' + entry.status : '');
      const mark = entry.status === 'correct' ? ' ⭕' : entry.status === 'wrong' ? ' ❌' : '';
      b.textContent = entry.item.no + '번' + mark;
      b.addEventListener('click', () => { if (!busy && !flight) openQuestion(entry); });
      box.appendChild(b);
    }
  }

  /* ---------- 문제 창 ---------- */
  const normalize = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s.,!?'"]/g, '');
  const answersOf = (item) => item.a.split('|').map((s) => s.trim()).filter(Boolean);

  function setFeedback(text, cls) {
    const f = $('#feedback');
    f.textContent = text;
    f.className = 'feedback' + (cls ? ' ' + cls : '');
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // 터치 입력용 글자판
  function buildTiles(item) {
    const box = $('#tiles'), input = $('#answerInput');
    box.textContent = '';
    const answers = answersOf(item);
    if (answers.length === 0) return;
    const first = answers[0].replace(/\s/g, '');
    let chars;
    if (/^[OX]$/i.test(first)) {
      chars = ['O', 'X']; // O/X 문제
    } else if (/^[0-9.\-]+$/.test(first)) {
      chars = '1234567890'.split('');
      for (const c of '.-') if (first.includes(c)) chars.push(c);
    } else {
      const own = [...new Set(first)];
      const pool = [...new Set(deck.filter((d) => d !== item)
        .flatMap((d) => [...(answersOf(d)[0] || '').replace(/[\s0-9]/g, '')]))]
        .filter((c) => !own.includes(c));
      chars = shuffle([...own, ...shuffle(pool).slice(0, Math.max(3, Math.ceil(own.length / 2)))]);
    }
    const add = (label, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile' + (cls ? ' ' + cls : '');
      b.textContent = label;
      b.addEventListener('click', fn);
      box.appendChild(b);
    };
    for (const c of chars) add(c, '', () => { input.value += c; });
    add('⌫ 한 글자 지우기', 'fn', () => { input.value = [...input.value].slice(0, -1).join(''); });
    add('모두 지우기', 'fn', () => { input.value = ''; });
  }

  function openQuestion(entry) {
    current = entry;
    const ball = $('#bigBall');
    ball.textContent = entry.item.no;
    ball.style.background = entry.item.color;
    $('#qText').textContent = entry.item.q;
    $('#answerInput').value = '';
    const hasAnswer = answersOf(entry.item).length > 0;
    $('#answerInput').disabled = !hasAnswer;
    $('#checkBtn').disabled = !hasAnswer;
    $('#revealBtn').disabled = !hasAnswer;
    buildTiles(entry.item);
    if (!hasAnswer) setFeedback('이 문제에는 정답이 등록되어 있지 않습니다.', 'info');
    else if (entry.status === 'correct') setFeedback('⭕ 이미 맞힌 문제입니다.', 'ok');
    else setFeedback('');
    $('#overlay').classList.remove('hidden');
    if (hasAnswer && !matchMedia('(pointer: coarse)').matches) $('#answerInput').focus();
  }

  function checkAnswer() {
    if (!current) return;
    const input = normalize($('#answerInput').value);
    if (!input) { setFeedback('정답을 입력해 주세요.', 'info'); return; }
    if (answersOf(current.item).some((a) => normalize(a) === input)) {
      current.status = 'correct';
      setFeedback('⭕ 정답입니다!', 'ok');
      sfx.correct();
    } else {
      if (current.status !== 'correct') current.status = 'wrong';
      setFeedback('❌ 아쉬워요, 다시 도전해 보세요!', 'bad');
      sfx.wrong();
      $('#answerInput').select();
    }
    refreshUI();
  }

  function revealAnswer() {
    if (!current) return;
    if (current.status === null) current.status = 'wrong';
    setFeedback('정답: ' + answersOf(current.item).join(' / '), 'info');
    refreshUI();
  }

  function closeQuestion() {
    $('#overlay').classList.add('hidden');
    current = null;
    if (remaining().length > 0) setNotice('');
    refreshUI();
  }

  /* ---------- 문제 인쇄 ---------- */
  function printQuestions(withAnswers) {
    const list = loadQuestions().filter((x) => x.q.trim() !== '');
    if (list.length === 0) { alert('인쇄할 문제가 없습니다.'); return; }
    const area = $('#printArea');
    area.textContent = '';
    const h = document.createElement('h1');
    h.textContent = '퀴즈 문제' + (withAnswers ? ' (정답 포함)' : '');
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = withAnswers ? '총 ' + list.length + '문제' : '학년 ___ 반 ___ 번호 ___ 이름 ____________   (총 ' + list.length + '문제)';
    const ol = document.createElement('ol');
    for (const x of list) {
      const li = document.createElement('li');
      li.textContent = x.q.trim();
      const s = document.createElement('span');
      if (withAnswers) {
        s.className = 'pa';
        s.textContent = '정답: ' + (x.a.split('|').map((t) => t.trim()).filter(Boolean).join(' / ') || '(없음)');
      } else {
        s.className = 'blank';
      }
      li.appendChild(s);
      ol.appendChild(li);
    }
    area.append(h, meta, ol);
    window.print();
  }

  /* ---------- 이벤트 연결 ---------- */
  $('#gPrint').addEventListener('click', () => printQuestions(false));
  $('#gPrintAns').addEventListener('click', () => printQuestions(true));
  canvas.addEventListener('pointerdown', (e) => {
    if (IS_DART) throwDart();
    else { const p = toCanvas(e); shoot(p.x, p.y); }
  });
  canvas.addEventListener('pointermove', (e) => { pointer = e.pointerType === 'mouse' ? toCanvas(e) : null; });
  canvas.addEventListener('pointerleave', () => { pointer = null; });
  $('#throwBtn').addEventListener('click', throwDart);
  $('#resetBtn').addEventListener('click', () => { if (!busy && !flight) newGame(); });
  $('#checkBtn').addEventListener('click', checkAnswer);
  $('#revealBtn').addEventListener('click', revealAnswer);
  $('#closeBtn').addEventListener('click', closeQuestion);
  $('#answerInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') checkAnswer(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) closeQuestion();
    const tag = e.target.tagName;
    if (IS_DART && e.code === 'Space' && !current && tag !== 'INPUT' && tag !== 'BUTTON') {
      e.preventDefault();
      throwDart();
    }
  });
  $('#stageDown').addEventListener('click', () => { prefs.stage -= 80; applyPrefs(); });
  $('#stageUp').addEventListener('click', () => { prefs.stage += 80; applyPrefs(); });
  $('#fullBtn').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  });
  $('#soundBtn').addEventListener('click', () => { prefs.sound = !prefs.sound; applyPrefs(); if (prefs.sound) initAudio(); });
  $('#speedBtn').addEventListener('click', () => { prefs.speed = (prefs.speed + 1) % 3; applyPrefs(); });
  $('#fontDown').addEventListener('click', () => { prefs.qsize -= 6; applyPrefs(); });
  $('#fontUp').addEventListener('click', () => { prefs.qsize += 6; applyPrefs(); });

  /* ---------- 게임별 문구 ---------- */
  $('#title').textContent = IS_DART ? '다트 던지기 퀴즈' : '과녁 맞추기 퀴즈';
  $('#leftLabel').textContent = IS_DART ? '남은 칸' : '남은 과녁';
  $('#speedLabel').textContent = IS_DART ? '회전·조준 속도' : '과녁 속도';
  $('#throwBtn').classList.toggle('hidden', !IS_DART);
  $('#guide').textContent = IS_DART
    ? '① 돌아가는 다트판과 움직이는 조준점을 보고 [던지기!] 누르기(스페이스바·화면 터치) → ② 다트가 꽂힌 칸의 문제 풀기 → ③ [확인]으로 정답 확인'
    : '① 움직이는 과녁을 터치(클릭)해서 맞히기 → ② 맞힌 과녁의 문제 풀기 → ③ [확인]으로 정답 확인';
  $(IS_DART ? '#navDart' : '#navTarget').classList.add('on');

  applyPrefs();
  newGame();
  requestAnimationFrame(frame);
})();
