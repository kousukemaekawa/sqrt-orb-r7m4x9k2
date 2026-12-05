(() => {
  'use strict';

  // --- DOM Elements ---
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const hud = document.getElementById('hud');
  const timerDisplay = document.getElementById('timerDisplay');
  const timerCard = document.querySelector('.timer-card');
  const scoreDisplay = document.getElementById('scoreDisplay');
  const orbValueDisplay = document.getElementById('orbValueDisplay');
  const boostDisplay = document.getElementById('boostDisplay');
  const baseScoreDisplay = document.getElementById('baseScoreDisplay');
  const leaderboardList = document.getElementById('leaderboardList');
  const boostProgressText = document.getElementById('boostProgressText');
  const boostBarFill = document.getElementById('boostBarFill');

  const startScreen = document.getElementById('startScreen');
  const resultScreen = document.getElementById('resultScreen');
  const resultHeadline = document.getElementById('resultHeadline');
  const finalScoreEl = document.getElementById('finalScore');
  const finalBoostsEl = document.getElementById('finalBoosts');
  const finalOrbEl = document.getElementById('finalOrb');
  const finalLeaderboardEl = document.getElementById('finalLeaderboard');
  const retryBtn = document.getElementById('retryBtn');
  const backToTitleBtn = document.getElementById('backToTitleBtn');
  const resetOrbBtn = document.getElementById('resetOrbBtn');
  const restartGameBtn = document.getElementById('restartGameBtn');

  // --- Constants ---
  const WORLD_W = 2200;
  const WORLD_H = 1500;
  const GAME_DURATION = 60.0; // 1 minute
  const ORB_LIFETIME = 5.0;   // 5 seconds
  const BOOST_THRESHOLD_VAL = 240;
  const BOOST_THRESHOLD_RAD = 57600; // 240^2

  const DIFFICULTIES = {
    easy: { label: 'EASY', maxVal: 100, targetOrbs: 75, initialRadicand: 30 },
    normal: { label: 'NORMAL', maxVal: 300, targetOrbs: 85, initialRadicand: 90 },
    hard: { label: 'HARD', maxVal: 1000, targetOrbs: 95, initialRadicand: 300 },
  };

  function getInitialRadicand() {
    return DIFFICULTIES[currentDifficulty].initialRadicand;
  }

  // --- Math Helpers ---
  function round1(num) {
    return Math.round(num * 10) / 10;
  }

  function isPrime(n) {
    if (!Number.isInteger(n) || n < 2) return false;
    if (n === 2) return true;
    if (n % 2 === 0) return false;
    const limit = Math.floor(Math.sqrt(n));
    for (let i = 3; i <= limit; i += 2) {
      if (n % i === 0) return false;
    }
    return true;
  }

  function isPerfectSquare(n) {
    if (!Number.isInteger(n) || n < 4) return false; // 1は割っても変わらないため通常扱い
    const s = Math.round(Math.sqrt(n));
    return s * s === n;
  }

  function hasSquareFactor(n) {
    // √12 (= 2√3) のように 〇√〇 で表せる数（平方数自体は除く）
    // ただし、いずれかの素因数が3以上の奇数個（3, 5, 7...）含まれるものは除く
    if (!Number.isInteger(n) || n < 12) return false;
    if (isPerfectSquare(n)) return false;
    let temp = n;
    let hasEvenPower = false;
    for (let p = 2; p * p <= temp; p++) {
      if (temp % p === 0) {
        let count = 0;
        while (temp % p === 0) {
          temp /= p;
          count++;
        }
        if (count >= 3 && count % 2 === 1) return false;
        if (count >= 2) hasEvenPower = true;
      }
    }
    return hasEvenPower;
  }

  function classifyNumber(n) {
    if (isPerfectSquare(n)) return 'square';
    if (isPrime(n)) return 'prime';
    if (hasSquareFactor(n)) return 'simplifiable';
    return 'composite';
  }

  function formatSqrt(radicand) {
    // √100 のような数もそのまま √100 として表記する
    const r = round1(radicand);
    if (Number.isInteger(r)) return `√${r}`;
    return `√${r.toFixed(1)}`;
  }

  // --- Game State ---
  let currentDifficulty = 'normal';
  let gameState = 'title'; // 'title' | 'playing' | 'result'
  let timeLeft = GAME_DURATION;
  let lastTimestamp = 0;

  let actors = []; // [player, ...cpus]
  let player = null;
  let orbs = [];
  let floatingTexts = [];
  let particles = [];

  const camera = { x: WORLD_W / 2, y: WORLD_H / 2 };
  const pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2, active: false };

  // --- Resize ---
  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // --- Input ---
  window.addEventListener('mousemove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });

  window.addEventListener('touchstart', (e) => {
    if (e.touches.length > 0) {
      pointer.x = e.touches[0].clientX;
      pointer.y = e.touches[0].clientY;
      pointer.active = true;
    }
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (e.touches.length > 0) {
      pointer.x = e.touches[0].clientX;
      pointer.y = e.touches[0].clientY;
      pointer.active = true;
    }
  }, { passive: true });

  // --- Entity Creators ---
  function createActor(name, isPlayer, color, x, y) {
    return {
      name,
      isPlayer,
      color,
      x,
      y,
      vx: 0,
      vy: 0,
      radicand: getInitialRadicand(),
      bankedBaseScore: 0, // ブースト前の蓄積スコア
      boostCount: 0,
      multiplier: 1,
      radius: 30,
      invulnTimer: 0,
      aiTarget: null,
      aiTimer: 0,
    };
  }

  function getActorBaseScore(actor) {
    // ブーストがかかっていないときのスコア変数
    return actor.bankedBaseScore + Math.sqrt(Math.max(0, actor.radicand));
  }

  function getActorTotalScore(actor) {
    return getActorBaseScore(actor) * actor.multiplier;
  }

  function getOrbRadius(n) {
    // 数の大きさに関わらず、すべて同じ大きさに統一
    return 23;
  }

  function getActorRadius(radicand) {
    // 数の大きさに関わらず、すべて同じ大きさに統一
    return 30;
  }

  function spawnOrb(nearPlayer = false) {
    const maxVal = DIFFICULTIES[currentDifficulty].maxVal;
    const smallRate = currentDifficulty === 'easy' ? 0.55 : currentDifficulty === 'normal' ? 0.25 : 0.12;
    let n;

    // 難易度ごとに序盤で吸収しやすい数（1〜45）の出現率を調整し、難易度の差を明確にする
    if (Math.random() < smallRate) {
      const cap = Math.min(maxVal, 45);
      n = Math.floor(Math.random() * cap) + 1;
    } else {
      n = Math.floor(Math.random() * maxVal) + 1;
    }

    let x, y;
    if (nearPlayer && player) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 160 + Math.random() * 520;
      x = Math.max(50, Math.min(WORLD_W - 50, player.x + Math.cos(angle) * dist));
      y = Math.max(50, Math.min(WORLD_H - 50, player.y + Math.sin(angle) * dist));
    } else {
      x = 60 + Math.random() * (WORLD_W - 120);
      y = 60 + Math.random() * (WORLD_H - 120);
    }

    const angle = Math.random() * Math.PI * 2;
    const speed = 15 + Math.random() * 30;

    orbs.push({
      id: Math.random(),
      n,
      type: classifyNumber(n),
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: getOrbRadius(n),
      life: ORB_LIFETIME,
      maxLife: ORB_LIFETIME,
    });
  }

  function addFloatingText(x, y, text, color) {
    floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1.0,
      maxLife: 1.0,
    });
  }

  function spawnPopParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 40 + Math.random() * 90;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2.5 + Math.random() * 3,
        color,
        life: 0.45,
        maxLife: 0.45,
      });
    }
  }

  // --- Start / Reset ---
  function startGame(diff) {
    currentDifficulty = diff;
    timeLeft = GAME_DURATION;
    orbs = [];
    floatingTexts = [];
    particles = [];

    player = createActor('あなた', true, '#38bdf8', WORLD_W / 2, WORLD_H / 2);
    const cpuColors = ['#a78bfa', '#f472b6', '#fb923c'];
    const cpuNames = ['CPU α', 'CPU β', 'CPU γ'];
    actors = [player];

    for (let i = 0; i < 3; i++) {
      const cx = 300 + Math.random() * (WORLD_W - 600);
      const cy = 250 + Math.random() * (WORLD_H - 500);
      actors.push(createActor(cpuNames[i], false, cpuColors[i], cx, cy));
    }

    const target = DIFFICULTIES[currentDifficulty].targetOrbs;
    for (let i = 0; i < target; i++) {
      spawnOrb(i < 25);
    }

    camera.x = player.x;
    camera.y = player.y;

    startScreen.classList.add('hidden');
    resultScreen.classList.add('hidden');
    hud.classList.remove('hidden');
    timerCard.classList.remove('urgent');
    resetOrbBtn.textContent = `√${getInitialRadicand()}になってもう一回`;
    resetOrbBtn.classList.add('hidden');

    gameState = 'playing';
    lastTimestamp = performance.now();
  }

  // --- Absorption & Math Rules ---
  function applyOrbCollision(actor, orb) {
    const n = orb.n;

    if (orb.type === 'square') {
      // 平方数（ルートを外すと整数 k になる数）とぶつかると、その数 k で割られる
      const k = Math.round(Math.sqrt(n));
      const nextRad = round1(actor.radicand / (k * k));
      actor.radicand = Math.max(0.1, nextRad);
      if (actor.isPlayer) {
        addFloatingText(actor.x, actor.y - actor.radius - 10, `÷${k} (平方数 √${n})`, '#fbbf24');
      }
      spawnPopParticles(orb.x, orb.y, '#fbbf24', 10);
      return true;
    }

    if (orb.type === 'prime') {
      // 素数とぶつかると、根の中身がその素数の分だけ減る
      const nextRad = round1(actor.radicand - n);
      actor.radicand = Math.max(0.1, nextRad);
      if (actor.isPlayer) {
        addFloatingText(actor.x, actor.y - actor.radius - 10, `−${n} (素数 √${n})`, '#fb7185');
      }
      spawnPopParticles(orb.x, orb.y, '#fb7185', 10);
      return true;
    }

    // 通常の合成数（または1）、および 〇√〇 で表せる数（simplifiable：効果2乗）
    if (actor.radicand >= n) {
      const isSimplifiable = orb.type === 'simplifiable';
      const mul = isSimplifiable ? n * n : n;
      const effectColor = isSimplifiable ? '#60a5fa' : '#34d399';
      const labelText = isSimplifiable ? `×${mul} (〇√〇二乗 √${n})` : `×${n}`;

      actor.radicand = round1(actor.radicand * mul);
      if (actor.isPlayer) {
        addFloatingText(actor.x, actor.y - actor.radius - 10, labelText, effectColor);
      }
      spawnPopParticles(orb.x, orb.y, effectColor, isSimplifiable ? 12 : 8);

      // 240超え（根が57600超え）チェック → リセット＆スコア倍率×1.5
      if (actor.radicand > BOOST_THRESHOLD_RAD) {
        actor.bankedBaseScore += BOOST_THRESHOLD_VAL;
        actor.boostCount += 1;
        actor.multiplier *= 1.5;
        actor.radicand = getInitialRadicand();

        if (actor.isPlayer) {
          addFloatingText(actor.x, actor.y - actor.radius - 36, `BOOST! ×1.5 (計×${actor.multiplier.toFixed(2)})`, '#a78bfa');
        }
        spawnPopParticles(actor.x, actor.y, '#a78bfa', 22);
      }
      return true;
    } else {
      // 自分より大きい通常の玉には弾かれる
      const dx = actor.x - orb.x;
      const dy = actor.y - orb.y;
      const dist = Math.hypot(dx, dy) || 1;
      actor.vx += (dx / dist) * 180;
      actor.vy += (dy / dist) * 180;
      if (actor.isPlayer) {
        addFloatingText(actor.x, actor.y - actor.radius - 10, `大きすぎ! (√${n})`, '#94a3b8');
      }
      spawnPopParticles(orb.x, orb.y, '#94a3b8', 8);
      return true;
    }
  }

  // --- Update Loop ---
  function update(dt) {
    if (gameState !== 'playing') return;

    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      endGame();
      return;
    }

    // 1. Player Movement
    if (pointer.active) {
      const worldMouseX = pointer.x - window.innerWidth / 2 + camera.x;
      const worldMouseY = pointer.y - window.innerHeight / 2 + camera.y;
      const dx = worldMouseX - player.x;
      const dy = worldMouseY - player.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 6) {
        const maxSpeed = 300;
        const speed = Math.min(maxSpeed, dist * 3.5);
        player.vx = player.vx * 0.8 + (dx / dist) * speed * 0.2;
        player.vy = player.vy * 0.8 + (dy / dist) * speed * 0.2;
      } else {
        player.vx *= 0.85;
        player.vy *= 0.85;
      }
    }

    // 2. CPU AI Movement
    for (let i = 1; i < actors.length; i++) {
      const cpu = actors[i];

      // CPUも √0.1 以下になったら √30 にリセットしてやり直す
      if (round1(cpu.radicand) <= 0.1) {
        cpu.radicand = getInitialRadicand();
        cpu.aiTarget = null;
        spawnPopParticles(cpu.x, cpu.y, cpu.color, 12);
      }

      cpu.aiTimer -= dt;
      if (cpu.aiTimer <= 0 || !cpu.aiTarget) {
        cpu.aiTimer = 0.4 + Math.random() * 0.4;
        // 近くで吸収できる合成数を探す
        let bestOrb = null;
        let bestDist = Infinity;
        for (const orb of orbs) {
          if ((orb.type === 'composite' || orb.type === 'simplifiable') && cpu.radicand >= orb.n) {
            const d = Math.hypot(orb.x - cpu.x, orb.y - cpu.y);
            if (d < bestDist) {
              bestDist = d;
              bestOrb = orb;
            }
          }
        }
        cpu.aiTarget = bestOrb;
      }

      if (cpu.aiTarget) {
        const dx = cpu.aiTarget.x - cpu.x;
        const dy = cpu.aiTarget.y - cpu.y;
        const dist = Math.hypot(dx, dy) || 1;
        const speed = 210; // プレイヤー速度(300)の 7/10
        cpu.vx = cpu.vx * 0.85 + (dx / dist) * speed * 0.15;
        cpu.vy = cpu.vy * 0.85 + (dy / dist) * speed * 0.15;
      }
    }

    // 3. Move Actors & Keep in Bounds
    for (const actor of actors) {
      if (actor.invulnTimer > 0) {
        actor.invulnTimer = Math.max(0, actor.invulnTimer - dt);
      }
      actor.radius = getActorRadius(actor.radicand);
      actor.x += actor.vx * dt;
      actor.y += actor.vy * dt;

      if (actor.x < actor.radius) { actor.x = actor.radius; actor.vx *= -0.5; }
      if (actor.x > WORLD_W - actor.radius) { actor.x = WORLD_W - actor.radius; actor.vx *= -0.5; }
      if (actor.y < actor.radius) { actor.y = actor.radius; actor.vy *= -0.5; }
      if (actor.y > WORLD_H - actor.radius) { actor.y = WORLD_H - actor.radius; actor.vy *= -0.5; }
    }

    // Smooth camera follow
    camera.x += (player.x - camera.x) * Math.min(1, dt * 8);
    camera.y += (player.y - camera.y) * Math.min(1, dt * 8);

    // 4. Move Orbs & 5-second Lifetime
    for (let i = orbs.length - 1; i >= 0; i--) {
      const orb = orbs[i];
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      if (orb.x < orb.radius || orb.x > WORLD_W - orb.radius) orb.vx *= -1;
      if (orb.y < orb.radius || orb.y > WORLD_H - orb.radius) orb.vy *= -1;

      orb.life -= dt;
      if (orb.life <= 0) {
        // 5秒吸収されなかった玉ははじけて消える（何もなし）
        spawnPopParticles(orb.x, orb.y, 'rgba(148, 163, 184, 0.7)', 5);
        orbs.splice(i, 1);
      }
    }

    // 5. Actor-to-Orb Collisions (自分とCPUのみが玉を吸収できる)
    for (const actor of actors) {
      for (let i = orbs.length - 1; i >= 0; i--) {
        const orb = orbs[i];
        const dist = Math.hypot(actor.x - orb.x, actor.y - orb.y);
        if (dist < actor.radius + orb.radius * 0.8) {
          const consumed = applyOrbCollision(actor, orb);
          if (consumed) {
            orbs.splice(i, 1);
          }
        }
      }
    }

    // 6. Actor-to-Actor Collisions (数比べ：現在の √〇 の大きさで勝負)
    for (let i = 0; i < actors.length; i++) {
      for (let j = i + 1; j < actors.length; j++) {
        const a = actors[i];
        const b = actors[j];
        if (a.invulnTimer > 0 || b.invulnTimer > 0) continue;

        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.hypot(dx, dy);
        if (dist < a.radius + b.radius) {
          if (Math.abs(a.radicand - b.radicand) < 1e-6) continue;

          const strong = a.radicand > b.radicand ? a : b;
          const weak = a.radicand > b.radicand ? b : a;

          // 数比べ：強い方のスコア倍率が1.2倍になり、弱かった方は難易度に応じた初期値に戻される
          strong.multiplier *= 1.2;
          weak.radicand = getInitialRadicand();
          weak.aiTarget = null;

          // 連続衝突防止のクールダウンとノックバック
          strong.invulnTimer = 2.0;
          weak.invulnTimer = 2.0;
          const nx = (dx / (dist || 1));
          const ny = (dy / (dist || 1));
          a.vx += nx * 260;
          a.vy += ny * 260;
          b.vx -= nx * 260;
          b.vy -= ny * 260;

          if (strong.isPlayer) {
            addFloatingText(strong.x, strong.y - strong.radius - 20, `数比べ勝利! ×1.2`, '#fbbf24');
          } else if (weak.isPlayer) {
            addFloatingText(weak.x, weak.y - weak.radius - 20, `数比べ敗北… √${getInitialRadicand()}に戻された`, '#fb7185');
          }
          spawnPopParticles((a.x + b.x) / 2, (a.y + b.y) / 2, '#fbbf24', 18);
        }
      }
    }

    // Maintain orb population
    const targetOrbs = DIFFICULTIES[currentDifficulty].targetOrbs;
    while (orbs.length < targetOrbs) {
      spawnOrb(Math.random() < 0.3);
    }

    // 7. Update Floating Texts & Particles
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 36 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    updateHUD();
  }

  function updateHUD() {
    timerDisplay.textContent = timeLeft.toFixed(1);
    if (timeLeft <= 10) {
      timerCard.classList.add('urgent');
    }

    const base = getActorBaseScore(player);
    const total = getActorTotalScore(player);
    scoreDisplay.textContent = total.toFixed(5);
    orbValueDisplay.textContent = `現在: ${formatSqrt(player.radicand)}`;
    boostDisplay.textContent = `BOOST ×${player.multiplier.toFixed(2)}`;
    baseScoreDisplay.textContent = `素点: ${base.toFixed(5)}`;

    if (round1(player.radicand) <= 0.1) {
      resetOrbBtn.classList.remove('hidden');
    } else {
      resetOrbBtn.classList.add('hidden');
    }

    const currentVal = Math.sqrt(Math.max(0, player.radicand));
    const pct = Math.min(100, (currentVal / BOOST_THRESHOLD_VAL) * 100);
    boostBarFill.style.width = `${pct.toFixed(1)}%`;
    boostProgressText.textContent = `${currentVal.toFixed(2)} / ${BOOST_THRESHOLD_VAL}.00`;

    // Leaderboard
    const sorted = [...actors].sort((a, b) => getActorTotalScore(b) - getActorTotalScore(a));
    leaderboardList.innerHTML = sorted
      .map((a, idx) => {
        const cls = a.isPlayer ? 'is-player' : '';
        return `<li class="${cls}"><span>${idx + 1}. ${a.name}</span><span class="mono">${getActorTotalScore(a).toFixed(2)}</span></li>`;
      })
      .join('');
  }

  function endGame() {
    gameState = 'result';
    hud.classList.add('hidden');
    resultScreen.classList.remove('hidden');

    const sorted = [...actors].sort((a, b) => getActorTotalScore(b) - getActorTotalScore(a));
    const playerRank = sorted.findIndex((a) => a.isPlayer) + 1;

    resultHeadline.textContent = playerRank === 1 ? '🏆 1位 勝利！' : `${playerRank}位 フィニッシュ！`;
    finalScoreEl.textContent = getActorTotalScore(player).toFixed(5);
    finalBoostsEl.textContent = `${player.boostCount}回 (×${player.multiplier.toFixed(2)})`;
    finalOrbEl.textContent = formatSqrt(player.radicand);

    finalLeaderboardEl.innerHTML = sorted
      .map((a, idx) => {
        const cls = a.isPlayer ? 'is-player' : '';
        return `<li class="${cls}">
          <span>${idx + 1}位  ${a.name} (${formatSqrt(a.radicand)})</span>
          <span class="mono">${getActorTotalScore(a).toFixed(5)}</span>
        </li>`;
      })
      .join('');
  }

  // --- Render Loop ---
  function render() {
    const w = window.innerWidth;
    const h = window.innerHeight;

    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 - camera.x, h / 2 - camera.y);

    // 1. Grid Background
    const gridSize = 80;
    const startX = Math.max(0, Math.floor((camera.x - w / 2) / gridSize) * gridSize);
    const endX = Math.min(WORLD_W, camera.x + w / 2 + gridSize);
    const startY = Math.max(0, Math.floor((camera.y - h / 2) / gridSize) * gridSize);
    const endY = Math.min(WORLD_H, camera.y + h / 2 + gridSize);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_H);
    }
    for (let y = startY; y <= endY; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
    }
    ctx.stroke();

    // Arena Border
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);

    // 2. Orbs
    for (const orb of orbs) {
      // Culling
      if (Math.abs(orb.x - camera.x) > w / 2 + 80 || Math.abs(orb.y - camera.y) > h / 2 + 80) continue;

      const lifeRatio = Math.max(0, orb.life / orb.maxLife);
      let fill = '#0f2922';
      let stroke = '#34d399';
      if (orb.type === 'square') {
        fill = '#2c200b';
        stroke = '#fbbf24';
      } else if (orb.type === 'prime') {
        fill = '#2e101b';
        stroke = '#fb7185';
      } else if (orb.type === 'simplifiable') {
        fill = '#0c1e3e';
        stroke = '#3b82f6';
      }

      // 残り1秒で点滅
      ctx.globalAlpha = orb.life < 1.0 ? 0.45 + 0.55 * Math.abs(Math.sin(orb.life * 14)) : 1.0;

      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.stroke();

      // 寿命ゲージ（外周の円弧）
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lifeRatio);
      ctx.lineWidth = 3;
      ctx.strokeStyle = stroke;
      ctx.stroke();

      // 数字テキスト
      ctx.fillStyle = '#f8fafc';
      const orbLabel = `√${orb.n}`;
      const fontSize = Math.max(10, Math.min(14, (orb.radius * 1.55) / orbLabel.length * 1.5));
      ctx.font = `700 ${fontSize}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(orbLabel, orb.x, orb.y);
    }
    ctx.globalAlpha = 1.0;

    // 3. Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;

    // 4. Actors (Player & CPUs)
    for (const actor of actors) {
      ctx.globalAlpha = actor.invulnTimer > 0 ? 0.5 + 0.4 * Math.abs(Math.sin(actor.invulnTimer * 12)) : 1.0;
      // Glow
      ctx.save();
      ctx.shadowColor = actor.color;
      ctx.shadowBlur = actor.isPlayer ? 22 : 12;

      ctx.beginPath();
      ctx.arc(actor.x, actor.y, actor.radius, 0, Math.PI * 2);
      ctx.fillStyle = actor.isPlayer ? 'rgba(14, 116, 144, 0.85)' : 'rgba(30, 41, 59, 0.88)';
      ctx.fill();
      ctx.lineWidth = actor.isPlayer ? 4 : 3;
      ctx.strokeStyle = actor.color;
      ctx.stroke();
      ctx.restore();

      // Label inside orb (√表記)
      ctx.fillStyle = '#ffffff';
      const label = formatSqrt(actor.radicand);
      const fSize = Math.max(10, Math.min(16, (actor.radius * 1.6) / label.length * 1.45));
      ctx.font = `700 ${fSize}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, actor.x, actor.y);

      // Name above orb
      ctx.fillStyle = actor.color;
      ctx.font = `700 12px 'Noto Sans JP', sans-serif`;
      ctx.fillText(actor.name, actor.x, actor.y - actor.radius - 10);
    }
    ctx.globalAlpha = 1.0;

    // 5. Floating Texts
    for (const ft of floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.font = `800 15px 'Noto Sans JP', sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1.0;

    ctx.restore();
  }

  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // --- UI Event Listeners ---
  document.querySelectorAll('.diff-buttons .btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      startGame(btn.dataset.diff);
    });
  });

  retryBtn.addEventListener('click', () => {
    startGame(currentDifficulty);
  });

  backToTitleBtn.addEventListener('click', () => {
    resultScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    gameState = 'title';
  });

  resetOrbBtn.addEventListener('click', () => {
    if (gameState !== 'playing' || !player) return;
    player.radicand = getInitialRadicand();
    resetOrbBtn.classList.add('hidden');
    addFloatingText(player.x, player.y - player.radius - 16, `√${getInitialRadicand()} でリスタート！`, '#38bdf8');
    spawnPopParticles(player.x, player.y, '#38bdf8', 16);
  });

  restartGameBtn.addEventListener('click', () => {
    if (gameState !== 'playing') return;
    startGame(currentDifficulty);
  });

  // Start animation loop
  requestAnimationFrame(loop);
})();
