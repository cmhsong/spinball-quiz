/* 유사 문제 만들기 — 입력된 문제와 정답을 바탕으로 비슷한 문제를 규칙에 따라 만든다 (인터넷·AI 불필요) */
window.SimilarQuiz = (() => {
  'use strict';
  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const isHangul = (c) => c >= '가' && c <= '힣';
  const norm = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s.,!?'"]/g, '');
  const rand = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
  const firstAnswer = (a) => (String(a).split('|')[0] || '').trim();
  // 이미 유사 문제로 만들어진 문제는 다시 재료로 쓰지 않음
  const isDerived = (q) => /^\[O\/X\]|초성 힌트:|로 시작하는 \d+글자\)|글자를 바르게 늘어놓아/.test(q);

  // 원래 수와 자릿수가 같은 다른 수
  function similarNumber(n) {
    const digits = String(Math.abs(n)).length;
    const lo = digits === 1 ? 2 : Math.pow(10, digits - 1);
    const hi = Math.pow(10, digits) - 1;
    for (let i = 0; i < 20; i++) {
      const v = rand(lo, hi);
      if (v !== n) return v;
    }
    return n + 1;
  }

  const OPS = {
    '+': (a, b) => a + b,
    '-': (a, b) => a - b, '−': (a, b) => a - b,
    '×': (a, b) => a * b, 'x': (a, b) => a * b, 'X': (a, b) => a * b, '*': (a, b) => a * b,
    '÷': (a, b) => a / b, '/': (a, b) => a / b,
  };

  // 1) 숫자 바꾸기: "3 × 7 = ?" → "6 × 4 = ?"
  function makeNumber(item) {
    const m = item.q.match(/(\d+)\s*([+\-−×xX*÷\/])\s*(\d+)/);
    if (!m) return null;
    const a = Number(m[1]), op = m[2], b = Number(m[3]);
    const ans = firstAnswer(item.a);
    const am = ans.match(/^(-?\d+(?:\.\d+)?)(.*)$/);
    if (!am || Number(am[1]) !== OPS[op](a, b)) return null; // 단순 계산 문제가 아니면 건드리지 않음
    let na, nb;
    if (op === '÷' || op === '/') {
      nb = similarNumber(b);
      na = nb * similarNumber(a / b);
    } else {
      na = similarNumber(a);
      nb = similarNumber(b);
      if ((op === '-' || op === '−') && na < nb) [na, nb] = [nb, na];
    }
    const value = OPS[op](na, nb);
    const unit = am[2].trim();
    return {
      type: 'num',
      q: item.q.replace(m[0], na + ' ' + op + ' ' + nb),
      a: unit ? value + '|' + value + unit : String(value),
    };
  }

  // 2) O/X 문제: 맞는 답 또는 다른 문제의 답을 붙여 참·거짓을 묻는다
  function makeOX(item, all) {
    const ans = firstAnswer(item.a);
    if (!ans) return null;
    const isNum = (x) => /^[\d.\-]/.test(x);
    let others = all.map((x) => firstAnswer(x.a)).filter((x) => x && norm(x) !== norm(ans));
    // 가능하면 같은 종류(숫자끼리, 글자끼리)의 답을 틀린 보기로 사용
    const sameKind = others.filter((x) => isNum(x) === isNum(ans));
    if (sameKind.length > 0) others = sameKind;
    const truth = others.length === 0 || Math.random() < 0.5;
    const shown = truth ? ans : others[rand(0, others.length - 1)];
    return { type: 'ox', q: '[O/X] ' + item.q + ' → 정답은 "' + shown + '"이다.', a: truth ? 'O|ㅇ|0' : 'X' };
  }

  // 3) 초성(첫 글자) 힌트 문제
  function makeCho(item) {
    const ans = firstAnswer(item.a);
    const chars = [...ans];
    if (chars.some(isHangul)) {
      const hint = chars.map((c) => (isHangul(c) ? CHO[Math.floor((c.charCodeAt(0) - 0xac00) / 588)] : c)).join('');
      return { type: 'cho', q: item.q + ' (초성 힌트: ' + hint + ')', a: item.a };
    }
    const plain = ans.replace(/\s/g, '');
    if (plain.length >= 2 && /[a-z]/i.test(plain)) {
      return { type: 'cho', q: item.q + ' (힌트: ' + [...plain][0] + '로 시작하는 ' + [...plain].length + '글자)', a: item.a };
    }
    return null;
  }

  // 4) 글자 섞기: 정답 글자를 섞어 보여 주고 바르게 늘어놓게 한다
  function makeMix(item) {
    const ans = firstAnswer(item.a);
    const chars = [...ans.replace(/\s/g, '')];
    if (chars.length < 2 || /^[\d.\-]+$/.test(chars.join('')) || new Set(chars).size < 2) return null;
    let mixed = chars;
    for (let i = 0; i < 20 && mixed.join('') === chars.join(''); i++) {
      mixed = chars.slice();
      for (let k = mixed.length - 1; k > 0; k--) {
        const j = rand(0, k);
        [mixed[k], mixed[j]] = [mixed[j], mixed[k]];
      }
    }
    return { type: 'mix', q: '글자를 바르게 늘어놓아 답을 만드세요: [ ' + mixed.join(' ') + ' ] (힌트: ' + item.q + ')', a: item.a };
  }

  const MAKERS = { num: makeNumber, ox: makeOX, cho: makeCho, mix: makeMix };

  function generate(questions, types) {
    const src = questions
      .map((x) => ({ q: String(x.q || '').trim(), a: String(x.a || '').trim() }))
      .filter((x) => x.q && !isDerived(x.q));
    const out = [];
    for (const item of src) {
      for (const t of types) {
        const made = MAKERS[t] && MAKERS[t](item, src);
        if (made) out.push(made);
      }
    }
    return out;
  }

  return { generate, NAMES: { num: '숫자 바꾸기', ox: 'O/X', cho: '초성 힌트', mix: '글자 섞기' } };
})();
