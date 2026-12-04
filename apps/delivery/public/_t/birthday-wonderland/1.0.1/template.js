

(function () {
  "use strict";

  var audioCtx = null;
  var isPlaying = false;
  var melodyTimer = null;

  var NOTES = [
    [261.63, 280], [261.63, 280], [293.66, 560], [261.63, 560], [349.23, 560], [329.63, 900],
    [261.63, 280], [261.63, 280], [293.66, 560], [261.63, 560], [392.00, 560], [349.23, 900],
    [261.63, 280], [261.63, 280], [523.25, 560], [440.00, 560], [349.23, 560], [329.63, 560], [293.66, 850],
    [466.16, 280], [466.16, 280], [440.00, 560], [349.23, 560], [392.00, 560], [349.23, 1000]
  ];

  function playNote(freq, dur) {
    if (!audioCtx || !isPlaying) return;
    var osc = audioCtx.createOscillator();
    var gain = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.07, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur / 1000);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur / 1000);
  }

  function startMusic() {
    if (isPlaying) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    isPlaying = true;
    var i = 0;
    function loop() {
      if (!isPlaying) return;
      var n = NOTES[i];
      playNote(n[0], n[1]);
      i = (i + 1) % NOTES.length;
      melodyTimer = window.setTimeout(loop, n[1] + 55);
    }
    loop();
  }

  function stopMusic() {
    isPlaying = false;
    if (melodyTimer) {
      window.clearTimeout(melodyTimer);
      melodyTimer = null;
    }
  }

  // Canvas Fireworks & Confetti Engine
  function fireBurst(count) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var canvas = document.getElementById("fx-canvas");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    var colors = ["#ffd166", "#ff6b9d", "#4cc9f0", "#ffffff", "#f15bb5"];
    var particles = [];
    for (var b = 0; b < 3; b++) {
      var cx = canvas.width * (0.25 + b * 0.25);
      var cy = canvas.height * (0.25 + (b % 2) * 0.15);
      for (var i = 0; i < count; i++) {
        var angle = (Math.PI * 2 * i) / count;
        var speed = 2 + Math.random() * 5;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 65,
          color: colors[i % colors.length]
        });
      }
    }

    function frame() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      var alive = false;
      for (var j = 0; j < particles.length; j++) {
        var p = particles[j];
        if (p.life > 0) {
          alive = true;
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.08;
          p.life -= 1;
          ctx.globalAlpha = Math.max(0, p.life / 65);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (alive) {
        window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    window.requestAnimationFrame(frame);
  }

  // Scratch Card
  function initScratchCard() {
    var canvas = document.getElementById("scratch-canvas");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    var grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, "#ffd166");
    grad.addColorStop(1, "#c58b1f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var scratching = false;
    function scratch(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var x = ((clientX - rect.left) / rect.width) * canvas.width;
      var y = ((clientY - rect.top) / rect.height) * canvas.height;
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.fill();
    }

    canvas.addEventListener("pointerdown", function (e) {
      scratching = true;
      scratch(e.clientX, e.clientY);
    });
    window.addEventListener("pointerup", function () {
      scratching = false;
    });
    canvas.addEventListener("pointermove", function (e) {
      if (scratching) scratch(e.clientX, e.clientY);
    });
  }

  // 3x3 Sliding Puzzle
  function initPuzzle() {
    var grid = document.getElementById("puzzle-grid");
    var status = document.getElementById("puzzle-status");
    if (!grid) return;
    var tiles = [1, 2, 3, 4, 5, 6, 7, 0, 8];

    function renderGrid() {
      grid.replaceChildren();
      var solved = true;
      for (var i = 0; i < 9; i++) {
        if (i < 8 && tiles[i] !== i + 1) solved = false;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = tiles[i] === 0 ? "puz-tile empty" : "puz-tile";
        btn.textContent = tiles[i] === 0 ? "" : String(tiles[i]);
        btn.setAttribute("data-idx", String(i));
        grid.appendChild(btn);
      }
      if (solved && status) {
        status.textContent = status.getAttribute("data-win") || "Solved!";
      }
    }

    grid.addEventListener("click", function (e) {
      var target = e.target;
      if (!target || !target.getAttribute) return;
      var idxStr = target.getAttribute("data-idx");
      if (idxStr === null) return;
      var idx = Number(idxStr);
      var emptyIdx = tiles.indexOf(0);
      var r1 = Math.floor(idx / 3), c1 = idx % 3;
      var r2 = Math.floor(emptyIdx / 3), c2 = emptyIdx % 3;
      if (Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1) {
        tiles[emptyIdx] = tiles[idx];
        tiles[idx] = 0;
        renderGrid();
      }
    });

    renderGrid();
  }

  document.addEventListener("DOMContentLoaded", function () {
    // 0. Grand Reveal & Music
    var revealScreen = document.getElementById("reveal-screen");
    var startBtn = document.getElementById("start-btn");
    var musicBtn = document.getElementById("music-btn");
    var hasMusic = document.body.getAttribute("data-music") === "1";

    function syncMusicLabel() {
      if (!musicBtn) return;
      musicBtn.textContent = isPlaying
        ? (musicBtn.getAttribute("data-on") || "Music: On")
        : (musicBtn.getAttribute("data-off") || "Music: Off");
    }

    if (startBtn && revealScreen) {
      startBtn.addEventListener("click", function () {
        revealScreen.classList.add("opened");
        fireBurst(30);
        if (hasMusic) {
          startMusic();
          syncMusicLabel();
        }
      });
    }

    if (musicBtn) {
      musicBtn.addEventListener("click", function () {
        if (isPlaying) stopMusic();
        else startMusic();
        syncMusicLabel();
      });
    }

    // 1. Candles Blow Out
    var candles = document.querySelectorAll(".candle");
    var cakeStatus = document.getElementById("cake-status");
    candles.forEach(function (c) {
      c.addEventListener("click", function () {
        c.classList.add("blown");
        var remaining = document.querySelectorAll(".candle:not(.blown)").length;
        if (remaining === 0 && cakeStatus) {
          cakeStatus.textContent = cakeStatus.getAttribute("data-done") || "Wish Made!";
          fireBurst(24);
        }
      });
    });

    // 2. Personal Letter
    var env = document.getElementById("envelope-box");
    if (env) {
      env.addEventListener("click", function () {
        env.classList.toggle("open");
      });
    }

    // 4. Scratch Card
    initScratchCard();

    // 5. Gift Box
    var gift = document.getElementById("gift-box");
    if (gift) {
      gift.addEventListener("click", function () {
        if (!gift.classList.contains("unboxed")) {
          gift.classList.add("unboxed");
          fireBurst(24);
        }
      });
    }

    // 6. Fun Zone Tabs
    var tabBtns = document.querySelectorAll(".tab-btn");
    tabBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        tabBtns.forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        var tabName = btn.getAttribute("data-tab");
        document.querySelectorAll(".tab-pane").forEach(function (pane) {
          pane.classList.toggle("active", pane.id === "pane-" + tabName);
        });
      });
    });

    // Quiz
    var quizBtn = document.getElementById("quiz-btn");
    var quizAns = document.getElementById("quiz-ans");
    if (quizBtn && quizAns) {
      quizBtn.addEventListener("click", function () {
        quizAns.classList.remove("hidden");
      });
    }

    // Puzzle
    initPuzzle();

    // Spin Wheel
    var wheel = document.getElementById("spin-wheel");
    var spinBtn = document.getElementById("spin-btn");
    var wheelResult = document.getElementById("wheel-result");
    var currentDeg = 0;
    if (wheel && spinBtn) {
      var items = (wheel.getAttribute("data-items") || "").split("|");
      spinBtn.addEventListener("click", function () {
        var extra = 720 + Math.floor(Math.random() * 360);
        currentDeg += extra;
        wheel.style.setProperty("transform", "rotate(" + currentDeg + "deg)");
        var pick = items[Math.floor(Math.random() * items.length)] || "";
        window.setTimeout(function () {
          if (wheelResult) wheelResult.textContent = pick;
        }, 3000);
      });
    }

    // 7. Wish Garden
    var starNodes = document.querySelectorAll(".star-node");
    var wishDisplay = document.getElementById("star-wish-display");
    if (starNodes.length > 0) starNodes[0].classList.add("active");
    starNodes.forEach(function (star) {
      star.addEventListener("click", function () {
        starNodes.forEach(function (s) { s.classList.remove("active"); });
        star.classList.add("active");
        if (wishDisplay) {
          wishDisplay.textContent = star.getAttribute("data-wish") || "";
        }
      });
    });

    // 8. Photo Booth
    var boothFrame = document.getElementById("booth-frame");
    var boothProp = document.getElementById("booth-prop");
    document.querySelectorAll(".chip-btn").forEach(function (chip) {
      chip.addEventListener("click", function () {
        document.querySelectorAll(".chip-btn").forEach(function (c) { c.classList.remove("active"); });
        chip.classList.add("active");
        if (boothFrame) {
          boothFrame.className = "booth-frame " + (chip.getAttribute("data-frame") || "frame-gold");
        }
      });
    });
    document.querySelectorAll(".prop-btn").forEach(function (pBtn) {
      pBtn.addEventListener("click", function () {
        document.querySelectorAll(".prop-btn").forEach(function (p) { p.classList.remove("active"); });
        pBtn.classList.add("active");
        if (boothProp) {
          boothProp.textContent = pBtn.getAttribute("data-prop") || "👑";
        }
      });
    });

    // 9. Final Fireworks
    var fwBtn = document.getElementById("fireworks-btn");
    if (fwBtn) {
      fwBtn.addEventListener("click", function () {
        fireBurst(45);
      });
    }
  });
})();