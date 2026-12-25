(function () {
  'use strict';
  var cv = document.getElementById('pitch');
  var ctx = cv.getContext('2d');
  var W = 400, H = 600;

  // goal frame (logical coords)
  var G = { x: 58, y: 92, w: 284, h: 152 };
  var SPOT = { x: 200, y: 470 };

  // Western digits: unambiguous on every phone and font
  function ar(n) { return String(n); }

  var el = {
    myScore: document.getElementById('myScore'),
    oppScore: document.getElementById('oppScore'),
    myDots: document.getElementById('myDots'),
    oppDots: document.getElementById('oppDots'),
    commentary: document.getElementById('commentary'),
    hint: document.getElementById('hint'),
    best: document.getElementById('bestLine'),
    startOverlay: document.getElementById('startOverlay'),
    endOverlay: document.getElementById('endOverlay'),
    endTitle: document.getElementById('endTitle'),
    endScore: document.getElementById('endScore'),
    endText: document.getElementById('endText'),
    endBest: document.getElementById('endBest')
  };

  var LINES = {
    goal: ['هدف رائع!', 'تسديدة في الشباك!', 'المرمى يهتز… هدف!', 'كرة في الزاوية، هدف جميل!', 'الحارس لم يرَ الكرة، هدف!'],
    save: ['صدها الحارس!', 'الحارس يتصدى ببراعة!', 'تسديدة في متناول الحارس!', 'الحارس يطير ويبعدها!'],
    wide: ['فوق العارضة!', 'خارج المرمى… تسديدة بعيدة!', 'بجوار القائم بقليل!', 'الكرة تعلو المرمى!'],
    oppGoal: ['هدف للخصم.', 'الخصم يسجل بهدوء.', 'الكرة في شباكنا… هدف للخصم.'],
    oppMiss: ['الخصم يهدرها!', 'خارج المرمى… فرصة ضائعة للخصم!', 'الحارس يتصدى لتسديدة الخصم!']
  };

  var S = {
    phase: 'idle',           // idle | aim | flight | over
    turn: 'me',              // me | opp
    my: 0, opp: 0,
    myKicks: [], oppKicks: [],
    round: 1, sudden: false,
    shot: null,              // active shot
    keeper: { x: 200, y: 196, tx: 200, ty: 196, t: 1 },
    ball: { x: SPOT.x, y: SPOT.y, r: 7, t: 0, tx: SPOT.x, ty: SPOT.y, byMe: true },
    flash: null
  };

  function rnd(a) { return a[Math.floor(Math.random() * a.length)]; }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  // ---------- commentator voice (Mazen's recordings) ----------
  var SFX = {
    preshot: 'preshot.mp3', save: 'save.mp3', wide: 'wide.mp3', post: 'post.mp3',
    win: 'win.mp3', goal: ['goal-a.mp3', 'goal-b.mp3']
  };
  var AC = null, BUF = {}, LOADING = {}, SOURCES = [], PLAY_UNTIL = 0, FALLBACK = {};
  function initAudio() {
    if (AC) { if (AC.state === 'suspended' && AC.resume) AC.resume(); return; }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try { AC = new Ctx(); } catch (e) { AC = null; return; }
    if (AC.state === 'suspended' && AC.resume) AC.resume();
    Object.keys(SFX).forEach(function (k) {
      var v = SFX[k];
      (Array.isArray(v) ? v : [v]).forEach(loadBuf);
    });
  }
  function loadBuf(url) {
    if (!AC || BUF[url] || LOADING[url]) return;
    LOADING[url] = 1;
    fetch(url).then(function (r) { if (!r.ok) throw new Error('http'); return r.arrayBuffer(); })
      .then(function (ab) { return new Promise(function (res, rej) { AC.decodeAudioData(ab, res, rej); }); })
      .then(function (b) { BUF[url] = b; })
      .catch(function () { BUF[url] = null; });
  }
  function playFallback(url) {
    try {
      var a = FALLBACK[url] || (FALLBACK[url] = new Audio(url));
      a.currentTime = 0;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () {});
      return true;
    } catch (e) { return false; }
  }
  function playClip(key, force) {
    var v = SFX[key];
    if (!v) return false;
    var url = Array.isArray(v) ? v[Math.floor(Math.random() * v.length)] : v;
    if (!force && Date.now() < PLAY_UNTIL) return false;
    if (!AC) return playFallback(url);
    var b = BUF[url];
    if (!b) { loadBuf(url); return false; }
    try {
      var src = AC.createBufferSource();
      src.buffer = b; src.connect(AC.destination); src.start(0);
      SOURCES.push(src);
      PLAY_UNTIL = Date.now() + b.duration * 1000 - 120;
      src.onended = function () { var i = SOURCES.indexOf(src); if (i >= 0) SOURCES.splice(i, 1); };
      return true;
    } catch (e) { return false; }
  }
  function stopAudio() {
    SOURCES.forEach(function (s) { try { s.stop(0); } catch (e) {} });
    SOURCES = []; PLAY_UNTIL = 0;
  }
  function sayClip(text, key, force) {
    el.commentary.textContent = text;
    if (key && playClip(key, force)) return;
    say(text);
  }

  // ---------- commentary ----------
  var voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    var vs = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < vs.length; i++) { if ((vs[i].lang || '').toLowerCase().indexOf('ar') === 0) return vs[i]; }
    return null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = function () { voice = pickVoice(); };
  }
  function say(text, speakIt) {
    el.commentary.textContent = text;
    el.commentary.style.opacity = '1';
    if (speakIt === false) return;
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'ar-SA'; u.rate = 1.02; u.pitch = 1.05; u.volume = 1;
      var v = voice || pickVoice();
      if (v) u.voice = v;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  // ---------- drawing ----------
  function drawPitch() {
    // sky / stadium
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0d4f41'); g.addColorStop(.45, '#0a3b31'); g.addColorStop(1, '#08322a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // crowd band
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    for (var i = 0; i < 46; i++) {
      var x = (i * 37) % W, y = 18 + ((i * 53) % 52);
      ctx.beginPath(); ctx.arc(x, y, 2.1, 0, 7); ctx.fill();
    }

    // grass perspective
    var gr = ctx.createLinearGradient(0, G.y - 10, 0, H);
    gr.addColorStop(0, '#1a9a78'); gr.addColorStop(.55, '#16886b'); gr.addColorStop(1, '#0f6e58');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(30, G.y - 6); ctx.lineTo(W - 30, G.y - 6);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

    // mowing stripes (perspective bands)
    ctx.save(); ctx.globalAlpha = .07; ctx.fillStyle = '#ffffff';
    for (var s = 0; s < 8; s++) {
      if (s % 2) continue;
      var y0 = G.y + (H - G.y) * (s / 8), y1 = G.y + (H - G.y) * ((s + 1) / 8);
      var w0 = 30 + (W - 60) * (1 - (s / 8) * 0.75), w1 = 30 + (W - 60) * (1 - ((s + 1) / 8) * 0.75);
      ctx.beginPath();
      ctx.moveTo((W - w0) / 2, y0); ctx.lineTo((W + w0) / 2, y0);
      ctx.lineTo((W + w1) / 2, y1); ctx.lineTo((W - w1) / 2, y1);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // penalty area lines
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(16, G.y + G.h + 104); ctx.lineTo(W - 16, G.y + G.h + 104);
    ctx.moveTo(16, G.y + G.h + 104); ctx.lineTo(-6, H);
    ctx.moveTo(W - 16, G.y + G.h + 104); ctx.lineTo(W + 6, H);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(SPOT.x, SPOT.y, 46, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    // spot
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath(); ctx.ellipse(SPOT.x, SPOT.y + 8, 9, 3.4, 0, 0, 7); ctx.fill();

    // goal net
    ctx.save();
    ctx.fillStyle = 'rgba(6,32,27,.55)';
    ctx.fillRect(G.x, G.y, G.w, G.h);
    ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 1;
    for (var nx = G.x; nx <= G.x + G.w; nx += 15) {
      ctx.beginPath(); ctx.moveTo(nx, G.y); ctx.lineTo(nx, G.y + G.h); ctx.stroke();
    }
    for (var ny = G.y; ny <= G.y + G.h; ny += 15) {
      ctx.beginPath(); ctx.moveTo(G.x, ny); ctx.lineTo(G.x + G.w, ny); ctx.stroke();
    }
    ctx.restore();

    // posts
    ctx.strokeStyle = '#f4fffb'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(G.x, G.y + G.h); ctx.lineTo(G.x, G.y); ctx.lineTo(G.x + G.w, G.y); ctx.lineTo(G.x + G.w, G.y + G.h);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(G.x + 4, G.y + G.h); ctx.lineTo(G.x + 4, G.y + 4); ctx.lineTo(G.x + G.w - 4, G.y + 4); ctx.lineTo(G.x + G.w - 4, G.y + G.h); ctx.stroke();
  }

  function drawKeeper() {
    var k = S.keeper;
    var x = k.x + (k.tx - k.x) * k.t;
    var y = k.y + (k.ty - k.y) * k.t;
    var lean = Math.max(-1, Math.min(1, (x - 200) / 110));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lean * 0.55);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.ellipse(0, 52, 22, 5, 0, 0, 7); ctx.fill();
    // arms
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, 6); ctx.lineTo(-30, -12); ctx.moveTo(8, 6); ctx.lineTo(30, -12); ctx.stroke();
    // gloves
    ctx.fillStyle = '#f7f7f7';
    ctx.beginPath(); ctx.arc(-32, -14, 5.6, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(32, -14, 5.6, 0, 7); ctx.fill();
    // body
    ctx.fillStyle = '#1fc7a2';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-13, -6, 26, 42, 9) : ctx.rect(-13, -6, 26, 42);
    ctx.fill();
    // shorts
    ctx.fillStyle = '#0b3d33';
    ctx.fillRect(-13, 26, 26, 12);
    // legs
    ctx.strokeStyle = '#0b3d33'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-6, 38); ctx.lineTo(-8, 52); ctx.moveTo(6, 38); ctx.lineTo(8, 52); ctx.stroke();
    // head
    ctx.fillStyle = '#e9c9a3';
    ctx.beginPath(); ctx.arc(0, -16, 8.5, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawBall() {
    var b = S.ball;
    var t = b.t;
    var x = SPOT.x + (b.tx - SPOT.x) * t;
    var y = SPOT.y + (b.ty - SPOT.y) * t - Math.sin(Math.PI * t) * 46;
    var r = 7 + 9 * t;
    b.dx = x; b.dy = y; b.dr = r;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.ellipse(x, SPOT.y + 10 + (b.ty - SPOT.y) * t * .18, r * .9, r * .32, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    var g = ctx.createRadialGradient(x - r * .35, y - r * .35, r * .2, x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d7e2df');
    ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = '#22343a';
    ctx.beginPath(); ctx.arc(x, y, r * .34, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawAim() {
    if (S.phase !== 'aim' || S.turn !== 'me' || !S.aim) return;
    var a = S.aim;
    ctx.save();
    ctx.strokeStyle = 'rgba(22,214,178,.85)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(a.x, a.y, 16, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a.x - 22, a.y); ctx.lineTo(a.x - 8, a.y);
    ctx.moveTo(a.x + 8, a.y); ctx.lineTo(a.x + 22, a.y);
    ctx.moveTo(a.x, a.y - 22); ctx.lineTo(a.x, a.y - 8);
    ctx.moveTo(a.x, a.y + 8); ctx.lineTo(a.x, a.y + 22); ctx.stroke();
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawPitch();
    drawKeeper();
    if (S.phase !== 'over' && S.ball.t > 0) drawBall();
    else { ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(SPOT.x, SPOT.y + 8, 8, 3, 0, 0, 7); ctx.fill(); drawBall(); ctx.restore(); }
    drawAim();
  }

  window.render = render;
  window.__S = S;
  window.__start = start;
  window.__ar = ar;
  window.__shootAt = function (x, y) { playerShoot(x, y); };
  window.__audio = function () {
    return { ctx: !!AC, state: AC ? AC.state : null, loaded: Object.keys(BUF).filter(function (k) { return !!BUF[k]; }),
      failed: Object.keys(BUF).filter(function (k) { return BUF[k] === null; }), playing: SOURCES.length, until: PLAY_UNTIL };
  };
  window.__state = function () {
    return { phase: S.phase, turn: S.turn, my: S.my, opp: S.opp, round: S.round, sudden: S.sudden,
      myKicks: S.myKicks.slice(), oppKicks: S.oppKicks.slice() };
  };

  // ---------- HUD ----------
  function dots(container, kicks, count, isNow) {
    container.innerHTML = '';
    for (var i = 0; i < count; i++) {
      var d = document.createElement('div');
      d.className = 'dot';
      if (kicks[i] === 'goal') d.className += ' goal', d.textContent = '✓';
      else if (kicks[i] === 'miss') d.className += ' miss', d.textContent = '✕';
      if (isNow && i === kicks.length) d.className += ' now';
      container.appendChild(d);
    }
  }
  function hud() {
    el.myScore.textContent = ar(S.my);
    el.oppScore.textContent = ar(S.opp);
    var total = S.sudden ? Math.max(5, S.round) : 5;
    dots(el.myDots, S.myKicks, total, S.turn === 'me' && S.phase === 'aim');
    dots(el.oppDots, S.oppKicks, total, S.turn === 'opp');
    var b = load('rk_best', { goals: 0, wins: 0, played: 0 });
    el.best.textContent = b.played ? 'أفضل نتيجة: ' + ar(b.goals) + ' أهداف · مرات التأهل: ' + ar(b.wins) : '';
  }

  // ---------- shot resolution ----------
  function keeperDive() {
    var cols = [0, 1, 2];
    var col = cols[Math.floor(Math.random() * 3)];
    var high = Math.random() < 0.5;
    var kx = G.x + G.w * (0.19 + col * 0.31);
    var ky = G.y + G.h * (high ? 0.34 : 0.74);
    S.keeper.tx = kx; S.keeper.ty = ky; S.keeper.t = 0;
    return { x: kx, y: ky };
  }

  function resolve(tx, ty) {
    var inGoal = tx > G.x + 7 && tx < G.x + G.w - 7 && ty > G.y + 7 && ty < G.y + G.h - 3;
    var nearFrame = !inGoal && (Math.abs(tx - G.x) < 16 || Math.abs(tx - (G.x + G.w)) < 16 || Math.abs(ty - G.y) < 14);
    var kp = keeperDive();
    if (!inGoal) return { out: 'miss', post: nearFrame, keeper: kp };
    var d = Math.hypot(tx - kp.x, ty - kp.y);
    return { out: d < 58 ? 'save' : 'goal', keeper: kp };
  }

  function playerShoot(tx, ty) {
    if (S.phase !== 'aim' || S.turn !== 'me') return false;
    stopAudio();
    S.phase = 'flight';
    S.aim = null;
    var r = resolve(tx, ty);
    S.ball.tx = tx; S.ball.ty = ty; S.ball.t = 0;
    S.pending = r;
    animateFlight(function () { settle(r, true); });
    return true;
  }

  function animateFlight(done) {
    var start = performance.now();
    var dur = 620;
    S.keeper.t = 0;
    (function step(now) {
      var p = Math.min(1, (now - start) / dur);
      S.ball.t = p;
      S.keeper.t = Math.min(1, p * 1.25);
      render();
      if (p < 1) requestAnimationFrame(step); else { S.keeper.t = 1; render(); setTimeout(done, 220); }
    })(performance.now());
  }

  function animateRest(nx, ny, dur) {
    var sx = S.ball.tx, sy = S.ball.ty, t0 = performance.now();
    S.ball.t = 1;
    (function step(now) {
      var p = Math.min(1, (now - t0) / dur);
      S.ball.tx = sx + (nx - sx) * p;
      S.ball.ty = sy + (ny - sy) * p;
      render();
      if (p < 1) requestAnimationFrame(step);
    })(performance.now());
  }

  function settle(r, byMe) {
    var outcome = r.out === 'goal' ? 'goal' : 'miss';
    var decisive = false;
    if (byMe) { S.myKicks.push(outcome); if (outcome === 'goal') S.my++; }
    else { S.oppKicks.push(outcome); if (outcome === 'goal') S.opp++; }

    if (r.out === 'save') animateRest(S.keeper.tx + 26, G.y + G.h + 34, 320);
    else if (r.out === 'miss') animateRest(S.ball.tx, Math.min(H - 20, S.ball.ty + 26), 320);

    if (byMe) {
      if (outcome === 'goal') sayClip('هدف جميل… أروع من أهداف الدون!', 'goal');
      else if (r.out === 'save') sayClip('صدّها الحارس ببراعة!', 'save');
      else if (r.post) sayClip('تصطدم بالعارضة!', 'post');
      else sayClip('تسديدة خارج الشباك!', 'wide');
    } else {
      say(outcome === 'goal' ? rnd(LINES.oppGoal) : rnd(LINES.oppMiss));
    }
    hud();

    // early decision / finish
    var res = checkEnd();
    if (res) { setTimeout(function () { finish(res); }, 1150); return; }

    setTimeout(nextTurn, 1150);
  }

  function remaining(kicks, total) { return Math.max(0, total - kicks); }

  function checkEnd() {
    var total = 5;
    if (!S.sudden) {
      var myLeft = remaining(S.myKicks.length, total);
      var oppLeft = remaining(S.oppKicks.length, total);
      if (S.my > S.opp + oppLeft) return 'win';
      if (S.opp > S.my + myLeft) return 'lose';
      if (S.myKicks.length >= total && S.oppKicks.length >= total) {
        if (S.my === S.opp) { S.sudden = true; S.round = 6; return null; }
        return S.my > S.opp ? 'win' : 'lose';
      }
      return null;
    }
    // sudden death: one kick each per round
    if (S.myKicks.length === S.oppKicks.length && S.myKicks.length >= 5) {
      if (S.my !== S.opp) return S.my > S.opp ? 'win' : 'lose';
    }
    return null;
  }

  function nextTurn() {
    S.ball.t = 0; S.ball.tx = SPOT.x; S.ball.ty = SPOT.y; render();
    if (S.sudden) S.round = Math.max(5, Math.min(S.myKicks.length, S.oppKicks.length)) + 1;
    // alternate: me first in each round
    if (S.myKicks.length <= S.oppKicks.length) { S.turn = 'me'; S.phase = 'aim'; hud(); sayClip('يا رب كورة في الزاوية', 'preshot'); }
    else { S.turn = 'opp'; S.phase = 'flight'; hud(); say('الخصم يستعد للتسديد…', false); setTimeout(oppShoot, 900); }
  }

  function oppShoot() {
    var tx = G.x + 18 + Math.random() * (G.w - 36);
    var ty = G.y + 14 + Math.random() * (G.h - 20);
    // opponent is a bit erratic: 18% off target
    if (Math.random() < 0.18) { tx = G.x + (Math.random() < .5 ? -26 : G.w + 26); }
    var r = resolve(tx, ty);
    S.ball.tx = Math.max(-40, Math.min(W + 40, tx)); S.ball.ty = Math.max(30, Math.min(H, ty)); S.ball.t = 0;
    S.pending = r;
    animateFlight(function () { settle(r, false); });
  }

  function finish(res) {
    S.phase = 'over';
    var b = load('rk_best', { goals: 0, wins: 0, played: 0 });
    b.played = (b.played || 0) + 1;
    if (S.my > (b.goals || 0)) b.goals = S.my;
    if (res === 'win') b.wins = (b.wins || 0) + 1;
    save('rk_best', b);

    el.endTitle.textContent = res === 'win' ? 'تأهلت!' : 'خرجت من البطولة';
    el.endScore.textContent = 'أنت ' + ar(S.my) + ' — الخصم ' + ar(S.opp);
    el.endText.textContent = res === 'win'
      ? 'أحسنت! فزت بركلات الترجيح وتأهلت إلى الدور التالي.'
      : 'خسارة قاسية… لكن المحاولة القادمة أقرب.';
    el.endBest.textContent = 'أفضل نتيجة: ' + ar(b.goals) + ' أهداف · مرات التأهل: ' + ar(b.wins);
    el.endOverlay.classList.remove('hidden');
    if (res === 'win') sayClip('شيل شيل الكاس… تأهلنا!', 'win', true);
    else say('صافرة النهاية… خرجنا من البطولة.', true);
    hud();
  }

  // ---------- start / input ----------
  function start() {
    initAudio();
    stopAudio();
    S.phase = 'aim'; S.turn = 'me'; S.my = 0; S.opp = 0;
    S.myKicks = []; S.oppKicks = []; S.round = 1; S.sudden = false; S.aim = null;
    S.keeper.x = 200; S.keeper.y = G.y + G.h - 8; S.keeper.tx = 200; S.keeper.ty = G.y + G.h - 8; S.keeper.t = 1;
    S.ball.t = 0; S.ball.tx = SPOT.x; S.ball.ty = SPOT.y;
    el.startOverlay.classList.add('hidden');
    el.endOverlay.classList.add('hidden');
    hud(); render();
    say('تبدأ ركلات الترجيح… دورك أولًا', false);
    setTimeout(function () { if (S.phase === 'aim' && S.turn === 'me') sayClip('يا رب كورة في الزاوية', 'preshot'); }, 700);
  }

  function toLogical(ev) {
    var r = cv.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  }

  var down = null;
  cv.addEventListener('pointerdown', function (ev) {
    if (S.phase !== 'aim') return;
    down = toLogical(ev); S.aim = down; render();
  });
  cv.addEventListener('pointermove', function (ev) {
    if (!down || S.phase !== 'aim') return;
    var p = toLogical(ev);
    S.aim = p; render();
  });
  cv.addEventListener('pointerup', function (ev) {
    if (!down || S.phase !== 'aim') return;
    var up = toLogical(ev);
    var dx = up.x - down.x, dy = up.y - down.y;
    var dist = Math.hypot(dx, dy);
    var tx, ty;
    if (dist < 18) { tx = up.x; ty = up.y; }
    else {
      var k = 1.9;
      tx = down.x + dx * k;
      ty = Math.min(G.y + G.h - 6, Math.max(G.y + 8, down.y + dy * 1.5));
      if (dy > -20) ty = G.y + G.h * 0.55;
    }
    down = null;
    playerShoot(tx, ty);
  });

  document.addEventListener('pointerdown', function once() {
    initAudio();
    document.removeEventListener('pointerdown', once);
  });
  document.getElementById('startBtn').addEventListener('click', start);
  document.getElementById('againBtn').addEventListener('click', start);

  hud(); render();
  setInterval(function () { if (S.phase === 'aim' && S.turn === 'me') render(); }, 900);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
