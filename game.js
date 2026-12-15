/* 스핀볼 퀴즈 — 물리 엔진: Matter.js (https://github.com/liabru/matter-js, MIT) */
(() => {
  'use strict';
  const { Engine, Bodies, Body, Composite, Events } = Matter;
  const $ = (sel) => document.querySelector(sel);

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

  /* ---------- 문제 데이터 ---------- */
  let questions = load();

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(data)) return clean(data);
    } catch (e) { /* 저장된 내용이 없거나 손상됨 */ }
    return SAMPLES.map((x) => ({ ...x }));
  }
  function clean(arr) {
    return arr
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({ q: String(x.q ?? ''), a: String(x.a ?? '') }));
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(questions)); } catch (e) { /* 무시 */ }
  }
  const colorOf = (i, n) => `hsl(${Math.round((i * 360) / Math.max(n, 1))}, 78%, 52%)`;

  /* ---------- 물리 세계 ---------- */
  const W = 520, C = W / 2, R = 225;
  const canvas = $('#drum');
  const ctx = canvas.getContext('2d');
  const dpr = Math.max(window.devicePixelRatio || 1, 2); // 화면을 키워도 선명하게
  canvas.width = W * dpr;
  canvas.height = W * dpr;
  ctx.scale(dpr, dpr);

  const engine = Engine.create();
  engine.gravity.y = 1;

  // 원형 통: 두꺼운 벽 조각을 원 둘레에 배치
  (function buildWalls() {
    const SEG = 48, T = 80;
    const len = 2 * (R + T) * Math.tan(Math.PI / SEG) + 4;
    for (let i = 0; i < SEG; i++) {
      const th = (i / SEG) * Math.PI * 2;
      const d = R + T / 2;
      Composite.add(engine.world, Bodies.rectangle(
        C + Math.cos(th) * d, C + Math.sin(th) * d, len, T,
        { isStatic: true, angle: th + Math.PI / 2, restitution: 0.9, friction: 0 }
      ));
    }
  })();

  /* ---------- 소리 (Web Audio로 직접 합성, 별도 음원 파일 없음) ---------- */
  let actx = null, rumbleGain = null, lastClack = 0;

  function initAudio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      actx = new AC();
      // 구르는 소리: 낮게 걸러 낸 잡음을 계속 돌리고, 음량만 켰다 껐다 함
      const buf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
      const d = buf.getChannelData(0);
      let v = 0;
      for (let i = 0; i < d.length; i++) {
        v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = v * 3.5;
      }
      const src = actx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const lp = actx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 480;
      const lfo = actx.createOscillator();   // 덜컹거리는 느낌
      lfo.frequency.value = 7;
      const lfoGain = actx.createGain();
      lfoGain.gain.value = 160;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);
      rumbleGain = actx.createGain();
      rumbleGain.gain.value = 0;
      src.connect(lp);
      lp.connect(rumbleGain);
      rumbleGain.connect(actx.destination);
      src.start();
      lfo.start();
    } catch (e) { actx = null; }
  }

  function setRumble(on) {
    if (!actx || !rumbleGain) return;
    const t = actx.currentTime;
    rumbleGain.gain.cancelScheduledValues(t);
    rumbleGain.gain.setTargetAtTime(on && prefs.sound ? 0.6 : 0, t, on ? 0.12 : 0.25);
  }

  // 공끼리·공과 벽이 부딪힐 때 나는 "딱" 소리
  function clack(strength) {
    if (!actx || !prefs.sound || actx.state !== 'running') return;
    const now = actx.currentTime;
    if (now - lastClack < 0.035) return;
    lastClack = now;
    const o = actx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1300 + Math.random() * 900, now);
    o.frequency.exponentialRampToValueAtTime(450, now + 0.05);
    const g = actx.createGain();
    g.gain.setValueAtTime(Math.min(0.22, 0.02 + strength * 0.012), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    o.connect(g);
    g.connect(actx.destination);
    o.start(now);
    o.stop(now + 0.08);
  }

  // 공이 뽑혀 나올 때 "뿅" 소리
  function popSound() {
    if (!actx || !prefs.sound) return;
    const now = actx.currentTime;
    const o = actx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(420, now);
    o.frequency.exponentialRampToValueAtTime(1250, now + 0.16);
    const g = actx.createGain();
    g.gain.setValueAtTime(0.3, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    o.connect(g);
    g.connect(actx.destination);
    o.start(now);
    o.stop(now + 0.34);
  }

  Events.on(engine, 'collisionStart', (ev) => {
    if (!actx) return;
    for (const p of ev.pairs) {
      const a = p.bodyA.velocity, b = p.bodyB.velocity;
      const rv = Math.hypot(a.x - b.x, a.y - b.y);
      if (rv > 2.2) clack(rv);
    }
  });

  /* ---------- 게임 상태 ---------- */
  let deck = [];      // 게임에 쓰는 문제 [{q, a, no, color}]
  let balls = [];     // 통 안의 공 [{body, item}]
  let drawn = [];     // 뽑은 공 [{item, status}]  status: null | 'correct' | 'wrong'
  let spinning = false;
  let spinUntil = 0;
  let current = null; // 문제 창에 떠 있는 drawn 항목
  let ballR = 30;
  let dirty = false;  // 편집 후 게임 재구성이 필요한지
  let multiOpen = false;   // 응용형 동시 풀이 창이 열려 있는지
  let startNote = '';      // 새 게임을 시작할 때 보여 준 안내

  // 응용형에서 이미 뽑은 문제 기록: 다시 시작·새로고침을 해도 같은 문제가 또 나오지 않게 함
  const USED_KEY = 'spinball-used-v1';
  let used = new Set();
  try { used = new Set(JSON.parse(localStorage.getItem(USED_KEY)) || []); } catch (e) { /* 무시 */ }
  const saveUsed = () => { try { localStorage.setItem(USED_KEY, JSON.stringify([...used])); } catch (e) { /* 무시 */ } };
  const keyOf = (x) => normalize(x.q) + '§' + normalize(x.a);
  let multiReveals = [];   // 응용형 창의 카드별 정답 보기 함수

  function newGame() {
    balls.forEach((b) => Composite.remove(engine.world, b.body));
    const valid = questions.filter((x) => x.q.trim() !== '');
    deck = valid.map((x, i) => ({ q: x.q.trim(), a: x.a.trim(), no: i + 1, color: colorOf(i, valid.length) }));
    // 공 크기: 처음 크기보다 20% 크게
    ballR = Math.max(13.2, Math.min(40.8, (R * 0.6) / Math.sqrt(Math.max(deck.length, 1))));
    // 응용형: 이미 뽑았던 문제와 내용이 똑같은 중복 문제는 통에 넣지 않음
    let playable = deck;
    startNote = '';
    if (prefs.mode === 'multi') {
      const fresh = (skipUsed) => {
        const seen = new Set();
        return deck.filter((it) => {
          const k = keyOf(it);
          if (seen.has(k) || (skipUsed && used.has(k))) return false;
          seen.add(k);
          return true;
        });
      };
      playable = fresh(true);
      const all = fresh(false);
      if (playable.length === 0 && all.length > 0) {
        used.clear();
        saveUsed();
        playable = all;
        startNote = '모든 문제를 한 번씩 풀었습니다. 모든 공을 다시 넣고 시작합니다.';
      } else if (playable.length < all.length) {
        startNote = '이미 푼 문제 ' + (all.length - playable.length) + '개는 빼고, 아직 안 뽑힌 공 ' + playable.length + '개로 이어서 합니다.';
      }
    }
    balls = playable.map((item) => {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * (R - ballR - 12);
      const body = Bodies.circle(C + Math.cos(ang) * dist, C + Math.sin(ang) * dist, ballR, {
        restitution: 0.88, friction: 0.002, frictionAir: 0.006, density: 0.001,
      });
      Composite.add(engine.world, body);
      return { body, item };
    });
    drawn = [];
    spinning = false;
    current = null;
    dirty = false;
    refreshUI();
    if (startNote) setNotice(startNote);
  }

  function spin() {
    if (spinning || balls.length === 0 || current || multiOpen) return;
    spinning = true;
    spinUntil = performance.now() + 2600;
    initAudio();
    setRumble(true);
    setNotice('두구두구두구…');
    refreshUI();
  }

  function pick() {
    spinning = false;
    setRumble(false);
    popSound();
    const multi = prefs.mode === 'multi';
    // 기본형은 1개, 응용형은 학생 수만큼(남은 공이 모자라면 남은 만큼) 동시에 뽑음
    const count = multi ? Math.min(prefs.players, balls.length) : 1;
    const entries = [];
    for (let p = 0; p < count; p++) {
      const i = Math.floor(Math.random() * balls.length);
      const [ball] = balls.splice(i, 1);
      Composite.remove(engine.world, ball.body);
      entries.push({ item: ball.item, status: null, player: multi ? p : null });
    }
    drawn.push(...entries);
    if (multi) { entries.forEach((e) => used.add(keyOf(e.item))); saveUsed(); }
    setNotice('');
    refreshUI();
    if (multi) openMulti(entries);
    else openQuestion(entries[0]);
  }

  /* ---------- 물리 갱신 + 그리기 ---------- */
  const STEP = 1000 / 60;
  let last = performance.now(), acc = 0;

  function physicsStep(now) {
    if (spinning) {
      for (const { body } of balls) {
        const dx = body.position.x - C, dy = body.position.y - C;
        const d = Math.hypot(dx, dy) || 1;
        const m = body.mass;
        Body.applyForce(body, body.position, {
          x: (-dy / d) * 0.0032 * m + (Math.random() - 0.5) * 0.006 * m - (dx / d) * 0.0012 * m,
          y: (dx / d) * 0.0032 * m + (Math.random() - 0.5) * 0.006 * m - (dy / d) * 0.0012 * m - 0.0008 * m,
        });
      }
    }
    Engine.update(engine, STEP);
    for (const { body } of balls) {
      const v = body.velocity, sp = Math.hypot(v.x, v.y);
      if (sp > 20) Body.setVelocity(body, { x: (v.x / sp) * 20, y: (v.y / sp) * 20 });
      // 혹시 통 밖으로 나가면 가운데로 되돌림
      if (Math.hypot(body.position.x - C, body.position.y - C) > R + 5) {
        Body.setPosition(body, { x: C, y: C });
        Body.setVelocity(body, { x: 0, y: 0 });
      }
    }
    if (spinning && now >= spinUntil) pick();
  }

  function draw() {
    ctx.clearRect(0, 0, W, W);
    // 통
    const g = ctx.createRadialGradient(C - 70, C - 90, 30, C, C, R);
    g.addColorStop(0, 'rgba(255,255,255,0.20)');
    g.addColorStop(1, 'rgba(120,160,255,0.07)');
    ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = '#ffc83d'; ctx.stroke();
    ctx.beginPath(); ctx.arc(C, C, R + 9, 0, Math.PI * 2);
    ctx.lineWidth = 4; ctx.strokeStyle = '#8a6410'; ctx.stroke();

    // 공
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const { body, item } of balls) {
      ctx.save();
      ctx.translate(body.position.x, body.position.y);
      ctx.beginPath(); ctx.arc(0, 0, ballR, 0, Math.PI * 2);
      ctx.fillStyle = item.color; ctx.fill();
      const hl = ctx.createRadialGradient(-ballR * 0.35, -ballR * 0.4, 1, 0, 0, ballR);
      hl.addColorStop(0, 'rgba(255,255,255,0.65)');
      hl.addColorStop(0.45, 'rgba(255,255,255,0)');
      hl.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = hl; ctx.fill();
      ctx.rotate(body.angle);
      ctx.beginPath(); ctx.arc(0, 0, ballR * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fill();
      ctx.fillStyle = '#1b2848';
      ctx.font = `800 ${Math.round(ballR * (item.no > 99 ? 0.55 : 0.75))}px "Malgun Gothic", sans-serif`;
      ctx.fillText(String(item.no), 0, 1);
      ctx.restore();
    }
  }

  function frame(now) {
    acc += Math.min(now - last, 100);
    last = now;
    let n = 0;
    while (acc >= STEP && n < 4) { physicsStep(now); acc -= STEP; n++; }
    if (n === 4) acc = 0;
    draw();
    requestAnimationFrame(frame);
  }

  /* ---------- 화면 갱신 ---------- */
  function setNotice(t) { $('#notice').textContent = t; }

  function refreshUI() {
    $('#sCorrect').textContent = drawn.filter((d) => d.status === 'correct').length;
    $('#sWrong').textContent = drawn.filter((d) => d.status === 'wrong').length;
    $('#sLeft').textContent = balls.length;
    $('#spinBtn').disabled = spinning || balls.length === 0;

    const multi = prefs.mode === 'multi';
    $('#modeBasic').classList.toggle('on', !multi);
    $('#modeMulti').classList.toggle('on', multi);
    $('#playerCtl').classList.toggle('hidden', !multi);
    $('#playerCard').classList.toggle('hidden', !multi);
    $('#refillBtn').classList.toggle('hidden', !multi);
    $('#plCount').textContent = prefs.players;
    $('#guide').textContent = multi
      ? '응용형: ① 학생 수 정하기 → ② [돌리기!] 누르면 학생 수만큼 공이 동시에 나옴 → ③ 각자 자기 문제 풀기'
      : '기본형: ① [돌리기!] 누르기(스페이스바) → ② 나온 공의 문제 풀기 → ③ [확인]으로 정답 확인';
    if (multi) {
      const ps = $('#playerScores');
      ps.textContent = '';
      for (let p = 0; p < prefs.players; p++) {
        const mine = drawn.filter((d) => d.player === p);
        const row = document.createElement('div');
        row.className = 'pscore';
        const name = document.createElement('input');
        name.type = 'text';
        name.maxLength = 12;
        name.value = playerName(p);
        name.title = '눌러서 이름 수정';
        name.setAttribute('aria-label', (p + 1) + '번째 학생 이름');
        name.addEventListener('focus', () => name.select());
        // 입력 중에는 저장만 하고, 입력을 마치면 화면(뽑은 공 목록 등)에 반영
        name.addEventListener('input', () => { prefs.names[p] = name.value; applyPrefs(); });
        name.addEventListener('change', () => refreshUI());
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
        const sc = document.createElement('span');
        sc.textContent = '⭕ ' + mine.filter((d) => d.status === 'correct').length
          + '   ❌ ' + mine.filter((d) => d.status === 'wrong').length;
        row.append(name, sc);
        ps.appendChild(row);
      }
    }

    if (!spinning) {
      if (deck.length === 0) setNotice('문제가 없습니다. [문제 편집]에서 문제를 입력해 주세요.');
      else if (balls.length === 0) setNotice('🎉 모든 공을 뽑았습니다! [다시 시작]을 누르면 새 게임이 시작됩니다.');
      else if (multi && balls.length < prefs.players) setNotice('남은 공이 ' + balls.length + '개라서 다음에는 ' + balls.length + '명만 뽑습니다.');
    }

    const box = $('#history');
    box.textContent = '';
    if (drawn.length === 0) {
      const e = document.createElement('span');
      e.className = 'empty';
      e.textContent = '아직 뽑은 공이 없습니다.';
      box.appendChild(e);
    }
    for (const entry of drawn) {
      const b = document.createElement('button');
      b.className = 'chip' + (entry.status ? ' ' + entry.status : '');
      const mark = entry.status === 'correct' ? ' ⭕' : entry.status === 'wrong' ? ' ❌' : '';
      b.textContent = entry.item.no + '번' + (entry.player != null ? ' · ' + playerName(entry.player) : '') + mark;
      b.addEventListener('click', () => { if (!spinning) openQuestion(entry); });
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
    // 터치 기기에서는 화면 키보드가 튀어나오지 않도록 자동 포커스를 하지 않음
    if (hasAnswer && !matchMedia('(pointer: coarse)').matches) $('#answerInput').focus();
  }

  /* ---------- 터치 입력용 글자판 ---------- */
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function buildTiles(item, box = $('#tiles'), input = $('#answerInput'), compact = false) {
    box.textContent = '';
    const answers = answersOf(item);
    if (answers.length === 0) return;
    const first = answers[0].replace(/\s/g, '');
    let chars;
    if (/^[OX]$/i.test(first)) {
      chars = ['O', 'X']; // O/X 문제
    } else if (/^[0-9.\-]+$/.test(first)) {
      // 숫자 답은 숫자판
      chars = '1234567890'.split('');
      for (const c of '.-') if (first.includes(c)) chars.push(c);
    } else {
      // 정답 글자 + 다른 문제의 정답에서 가져온 헷갈림 글자를 섞음
      const own = [...new Set(first)];
      const pool = [...new Set(deck.filter((d) => d !== item)
        .flatMap((d) => [...(answersOf(d)[0] || '').replace(/[\s0-9]/g, '')]))]
        .filter((c) => !own.includes(c));
      const extra = shuffle(pool).slice(0, Math.max(3, Math.ceil(own.length / 2)));
      chars = shuffle([...own, ...extra]);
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
    add(compact ? '⌫' : '⌫ 한 글자 지우기', 'fn', () => { input.value = [...input.value].slice(0, -1).join(''); });
    add(compact ? '지움' : '모두 지우기', 'fn', () => { input.value = ''; });
  }

  function checkAnswer() {
    if (!current) return;
    const input = normalize($('#answerInput').value);
    if (!input) { setFeedback('정답을 입력해 주세요.', 'info'); return; }
    const ok = answersOf(current.item).some((a) => normalize(a) === input);
    if (ok) {
      current.status = 'correct';
      setFeedback('⭕ 정답입니다!', 'ok');
    } else {
      if (current.status !== 'correct') current.status = 'wrong';
      setFeedback('❌ 아쉬워요, 다시 도전해 보세요!', 'bad');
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
    refreshUI();
  }

  /* ---------- 응용형: 여러 학생 동시 풀이 ---------- */
  const playerName = (p) => String(prefs.names[p] || '').trim() || '학생 ' + (p + 1);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function makeCard(entry) {
    const card = el('div', 'qcard');
    const head = el('div', 'head');
    const ball = el('div', 'miniball', entry.item.no);
    ball.style.background = entry.item.color;
    head.append(ball, el('div', 'who', playerName(entry.player)));

    const line = el('div', 'answer-line');
    const input = el('input');
    input.type = 'text';
    input.placeholder = '정답 입력';
    input.autocomplete = 'off';
    const ok = el('button', 'btn primary', '확인');
    line.append(input, ok);

    const tiles = el('div', 'tiles');
    const fb = el('div', 'feedback');
    const reveal = el('button', 'btn small', '정답 보기');
    const setFb = (t, c) => { fb.textContent = t; fb.className = 'feedback' + (c ? ' ' + c : ''); };
    const mark = () => { card.className = 'qcard' + (entry.status ? ' ' + entry.status : ''); };

    const hasAnswer = answersOf(entry.item).length > 0;
    if (!hasAnswer) {
      input.disabled = ok.disabled = reveal.disabled = true;
      setFb('정답이 등록되지 않은 문제입니다.', 'info');
    } else {
      buildTiles(entry.item, tiles, input, true);
    }

    const check = () => {
      const v = normalize(input.value);
      if (!v) { setFb('정답을 입력해 주세요.', 'info'); return; }
      if (answersOf(entry.item).some((a) => normalize(a) === v)) {
        entry.status = 'correct';
        setFb('⭕ 정답입니다!', 'ok');
      } else {
        if (entry.status !== 'correct') entry.status = 'wrong';
        setFb('❌ 다시 도전해 보세요!', 'bad');
      }
      mark();
      refreshUI();
    };
    const showAnswer = () => {
      if (!hasAnswer) return;
      if (entry.status === null) entry.status = 'wrong';
      setFb('정답: ' + answersOf(entry.item).join(' / '), 'info');
      mark();
      refreshUI();
    };
    ok.addEventListener('click', check);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
    reveal.addEventListener('click', showAnswer);
    multiReveals.push(showAnswer);

    card.append(head, el('div', 'qtext', entry.item.q), line, tiles, fb, reveal);
    return card;
  }

  function openMulti(entries) {
    multiOpen = true;
    multiReveals = [];
    const box = $('#cards');
    box.textContent = '';
    for (const entry of entries) box.appendChild(makeCard(entry));
    $('#overlayM').classList.remove('hidden');
  }

  function closeMulti() {
    $('#overlayM').classList.add('hidden');
    multiOpen = false;
    refreshUI();
  }

  function setMode(mode) {
    if (spinning || mode === prefs.mode) return;
    prefs.mode = mode;
    applyPrefs();
    const restarted = drawn.length > 0;
    newGame();
    if (restarted && !startNote) setNotice((mode === 'multi' ? '응용형' : '기본형') + '으로 바꾸고 새 게임을 시작했습니다.');
  }

  function setPlayers(n) {
    if (spinning) return;
    prefs.players = n;
    applyPrefs();
    refreshUI();
  }

  /* ---------- 문제 편집 ---------- */
  function renderRows() {
    const box = $('#rows');
    box.textContent = '';
    questions.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'row';

      const num = document.createElement('div');
      num.className = 'num';
      num.textContent = i + 1;
      num.style.background = colorOf(i, questions.length);

      const q = document.createElement('textarea');
      q.rows = 1;
      q.placeholder = '문제를 입력하세요';
      q.value = item.q;
      q.addEventListener('input', () => { item.q = q.value; changed(); });

      const a = document.createElement('input');
      a.type = 'text';
      a.className = 'ans';
      a.placeholder = '정답 (여러 개면 | 로 구분)';
      a.value = item.a;
      a.addEventListener('input', () => { item.a = a.value; changed(); });

      const del = document.createElement('button');
      del.className = 'btn danger del';
      del.title = '이 문제 삭제';
      del.textContent = '✕';
      del.addEventListener('click', () => { questions.splice(i, 1); changed(); renderRows(); });

      row.append(num, q, a, del);
      box.appendChild(row);
    });
  }

  function changed() { dirty = true; save(); }

  function addQuestion() {
    questions.push({ q: '', a: '' });
    changed();
    renderRows();
    const areas = document.querySelectorAll('#rows textarea');
    areas[areas.length - 1].focus();
  }

  function exportFile() {
    const blob = new Blob([JSON.stringify(questions, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '스핀볼-문제.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data)) throw new Error('형식 오류');
        questions = clean(data);
        changed();
        renderRows();
      } catch (e) {
        alert('문제 파일을 읽을 수 없습니다. 이 프로그램에서 저장한 JSON 파일인지 확인해 주세요.');
      }
    };
    reader.readAsText(file);
  }

  /* ---------- 한꺼번에 입력 ---------- */
  function bulkAdd() {
    const lines = $('#bulkText').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let n = 0;
    for (const line of lines) {
      const parts = line.split(/\t|\/\//).map((p) => p.trim());
      if (!parts[0]) continue;
      questions.push({ q: parts[0], a: parts.slice(1).filter(Boolean).join('|') });
      n++;
    }
    if (n === 0) { alert('추가할 문제가 없습니다. 한 줄에 "문제 // 정답" 형식으로 적어 주세요.'); return; }
    // 비어 있는 기존 칸은 정리
    questions = questions.filter((x) => x.q.trim() !== '' || x.a.trim() !== '');
    $('#bulkText').value = '';
    changed();
    renderRows();
    alert(n + '개의 문제를 추가했습니다.');
  }

  /* ---------- 문제 인쇄 ---------- */
  function printQuestions(withAnswers, src, title) {
    const list = (src || questions).filter((x) => x.q.trim() !== '');
    if (list.length === 0) { alert('인쇄할 문제가 없습니다.'); return; }
    const area = $('#printArea');
    area.textContent = '';
    const h = document.createElement('h1');
    h.textContent = (title || '퀴즈 문제') + (withAnswers ? ' (정답 포함)' : '');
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

  /* ---------- 화면 크기 · 글자 크기 ---------- */
  const PREF_KEY = 'spinball-prefs-v1';
  const prefs = { stage: 520, qsize: 28, mode: 'basic', players: 4, names: [], sound: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY)) || {}); } catch (e) { /* 무시 */ }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || lo));

  function applyPrefs() {
    prefs.stage = clamp(prefs.stage, 280, 1160);
    prefs.qsize = clamp(prefs.qsize, 16, 96);
    prefs.players = Math.round(clamp(prefs.players, 2, 8));
    if (prefs.mode !== 'multi') prefs.mode = 'basic';
    prefs.sound = prefs.sound !== false;
    $('#soundBtn').textContent = prefs.sound ? '🔊 소리 켜짐' : '🔇 소리 꺼짐';
    prefs.names = (Array.isArray(prefs.names) ? prefs.names : []).slice(0, 8).map((n) => String(n ?? '').slice(0, 12));
    document.documentElement.style.setProperty('--stage', prefs.stage + 'px');
    document.documentElement.style.setProperty('--qsize', prefs.qsize + 'px');
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* 무시 */ }
  }

  function toggleFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }

  /* ---------- 유사 문제 만들기 ---------- */
  let simItems = []; // [{type, q, a, on}]

  function makeSimilar() {
    const types = ['num', 'ox', 'cho', 'mix'].filter((t) => $('#sim_' + t).checked);
    if (types.length === 0) { alert('만들 문제 유형을 하나 이상 골라 주세요.'); return; }
    simItems = SimilarQuiz.generate(questions, types).map((x) => ({ ...x, on: true }));
    renderSim(true);
  }

  function renderSim(justMade) {
    const box = $('#simList');
    box.textContent = '';
    $('#simActions').classList.toggle('hidden', simItems.length === 0);
    if (simItems.length === 0) {
      if (justMade) {
        const p = document.createElement('p');
        p.textContent = '만들 수 있는 유사 문제가 없습니다. 문제와 정답이 입력되어 있는지 확인해 주세요.';
        box.appendChild(p);
      }
      return;
    }
    for (const it of simItems) {
      const row = document.createElement('div');
      row.className = 'simrow';
      const lab = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = it.on;
      cb.addEventListener('change', () => { it.on = cb.checked; });
      lab.appendChild(cb);
      const tag = document.createElement('span');
      tag.className = 'simtag';
      tag.textContent = SimilarQuiz.NAMES[it.type];
      const body = document.createElement('div');
      body.textContent = it.q;
      const ans = document.createElement('small');
      ans.textContent = '정답: ' + it.a.split('|')[0];
      body.appendChild(ans);
      row.append(lab, tag, body);
      box.appendChild(row);
    }
  }

  const simChosen = () => simItems.filter((x) => x.on);

  function addSimilar() {
    const chosen = simChosen();
    if (chosen.length === 0) { alert('추가할 문제를 선택해 주세요.'); return; }
    questions = questions.filter((x) => x.q.trim() !== '' || x.a.trim() !== '');
    questions.push(...chosen.map(({ q, a }) => ({ q, a })));
    simItems = simItems.filter((x) => !x.on);
    changed();
    renderRows();
    renderSim(false);
    alert(chosen.length + '개의 유사 문제를 문제 목록에 추가했습니다.');
  }

  function printSimilar(withAnswers) {
    const chosen = simChosen();
    if (chosen.length === 0) { alert('인쇄할 문제를 선택해 주세요.'); return; }
    printQuestions(withAnswers, chosen, '유사 문제');
  }

  function openSimilar() {
    if (spinning) return;
    showTab('edit');
    $('#simPanel').open = true;
    $('#simPanel').scrollIntoView({ block: 'start' });
  }

  /* ---------- 탭 ---------- */
  function showTab(name) {
    const game = name === 'game';
    $('#viewGame').classList.toggle('hidden', !game);
    $('#viewEdit').classList.toggle('hidden', game);
    $('#tabGame').classList.toggle('on', game);
    $('#tabEdit').classList.toggle('on', !game);
    if (game && dirty) newGame();
    if (!game) renderRows();
  }

  /* ---------- 이벤트 연결 ---------- */
  $('#tabGame').addEventListener('click', () => showTab('game'));
  $('#tabEdit').addEventListener('click', () => { if (!spinning) showTab('edit'); });
  $('#playBtn').addEventListener('click', () => showTab('game'));
  $('#spinBtn').addEventListener('click', spin);
  $('#resetBtn').addEventListener('click', () => {
    if (spinning) return;
    if (drawn.length === 0 || confirm('처음부터 다시 시작할까요? 점수가 초기화됩니다.')) { setNotice(''); newGame(); }
  });
  $('#checkBtn').addEventListener('click', checkAnswer);
  $('#revealBtn').addEventListener('click', revealAnswer);
  $('#closeBtn').addEventListener('click', closeQuestion);
  $('#answerInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') checkAnswer(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) closeQuestion();
    else if (e.key === 'Escape' && multiOpen) closeMulti();
    // 스페이스바로 돌리기 (입력 칸·버튼에 있을 때는 제외)
    const tag = e.target.tagName;
    if (e.code === 'Space' && !current && !multiOpen && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'BUTTON' && tag !== 'SUMMARY'
        && !$('#viewGame').classList.contains('hidden')) {
      e.preventDefault();
      spin();
    }
  });
  $('#stageDown').addEventListener('click', () => { prefs.stage -= 80; applyPrefs(); });
  $('#stageUp').addEventListener('click', () => { prefs.stage += 80; applyPrefs(); });
  $('#fullBtn').addEventListener('click', toggleFullscreen);
  $('#fontDown').addEventListener('click', () => { prefs.qsize -= 6; applyPrefs(); });
  $('#fontUp').addEventListener('click', () => { prefs.qsize += 6; applyPrefs(); });
  $('#printBtn').addEventListener('click', () => printQuestions(false));
  $('#printAnsBtn').addEventListener('click', () => printQuestions(true));
  $('#bulkBtn').addEventListener('click', bulkAdd);
  $('#simMake').addEventListener('click', makeSimilar);
  $('#simAdd').addEventListener('click', addSimilar);
  $('#simPrint').addEventListener('click', () => printSimilar(false));
  $('#simPrintAns').addEventListener('click', () => printSimilar(true));
  $('#gPrint').addEventListener('click', () => printQuestions(false));
  $('#gPrintAns').addEventListener('click', () => printQuestions(true));
  $('#gSimilar').addEventListener('click', openSimilar);
  $('#refillBtn').addEventListener('click', () => {
    if (spinning) return;
    used.clear();
    saveUsed();
    newGame();
    setNotice('모든 공을 다시 넣었습니다.');
  });
  $('#soundBtn').addEventListener('click', () => {
    prefs.sound = !prefs.sound;
    applyPrefs();
    if (prefs.sound) initAudio();
    setRumble(spinning);
  });
  $('#modeBasic').addEventListener('click', () => setMode('basic'));
  $('#modeMulti').addEventListener('click', () => setMode('multi'));
  $('#plDown').addEventListener('click', () => setPlayers(prefs.players - 1));
  $('#plUp').addEventListener('click', () => setPlayers(prefs.players + 1));
  $('#fontDownM').addEventListener('click', () => { prefs.qsize -= 6; applyPrefs(); });
  $('#fontUpM').addEventListener('click', () => { prefs.qsize += 6; applyPrefs(); });
  $('#revealAllBtn').addEventListener('click', () => multiReveals.forEach((f) => f()));
  $('#closeMBtn').addEventListener('click', closeMulti);
  $('#addBtn').addEventListener('click', addQuestion);
  $('#addBtn2').addEventListener('click', addQuestion);
  $('#exportBtn').addEventListener('click', exportFile);
  $('#importBtn').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files[0]) importFile(e.target.files[0]);
    e.target.value = '';
  });
  $('#sampleBtn').addEventListener('click', () => {
    if (confirm('입력한 문제를 모두 지우고 예시 문제로 되돌릴까요?')) {
      questions = SAMPLES.map((x) => ({ ...x }));
      changed();
      renderRows();
    }
  });

  applyPrefs();
  newGame();
  // 다른 게임의 [문제 편집] 버튼으로 들어온 경우 편집 화면부터 보여 줌
  if (location.hash === '#edit') showTab('edit');
  if (location.hash === '#similar') openSimilar();
  requestAnimationFrame(frame);
})();
