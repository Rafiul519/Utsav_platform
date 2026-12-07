(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    var body = document.body;
    var isHi = body.getAttribute("data-lang") === "hi";
    var hasMusic = body.getAttribute("data-music") === "1";
    var trackName = body.getAttribute("data-track") || "nocturne-gold";
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* ---------------- AUDIO ENGINE (WEB AUDIO SYNTHESIZER) ---------------- */
    var audioCtx = null;
    var musicOn = false;
    var sfxOn = true;
    var musicTimer = null;

    function ensureAudio() {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume();
      }
    }

    function playTone(freq, duration, type, gainVal, delay) {
      if (!audioCtx) return;
      var t0 = audioCtx.currentTime + (delay || 0);
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(gainVal || 0.05, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    }

    function playSfx(kind) {
      if (!sfxOn) return;
      ensureAudio();
      if (!audioCtx) return;
      if (kind === "gate") {
        playTone(196, 1.2, "sine", 0.07, 0);
        playTone(293.66, 1.3, "triangle", 0.06, 0.14);
        playTone(392, 1.5, "sine", 0.06, 0.28);
      } else if (kind === "seal") {
        playTone(523.25, 0.35, "triangle", 0.07, 0);
        playTone(659.25, 0.45, "sine", 0.06, 0.1);
      } else if (kind === "pop") {
        playTone(340, 0.12, "sine", 0.08, 0);
        playTone(680, 0.16, "triangle", 0.05, 0.04);
      } else if (kind === "gift") {
        playTone(392, 0.4, "sine", 0.06, 0);
        playTone(493.88, 0.4, "sine", 0.06, 0.12);
        playTone(587.33, 0.6, "triangle", 0.07, 0.24);
      } else if (kind === "star") {
        playTone(880, 0.55, "sine", 0.045, 0);
        playTone(1318.5, 0.65, "sine", 0.035, 0.08);
      } else if (kind === "catch") {
        playTone(659.25, 0.18, "sine", 0.06, 0);
        playTone(987.77, 0.22, "sine", 0.05, 0.06);
      } else if (kind === "hazard") {
        playTone(150, 0.25, "sawtooth", 0.05, 0);
      }
    }

    var scales = {
      "nocturne-gold": [261.63, 329.63, 392.0, 493.88, 523.25, 493.88, 392.0, 329.63],
      "royal-celesta": [293.66, 369.99, 440.0, 587.33, 659.25, 587.33, 440.0, 369.99],
      "velvet-waltz": [220.0, 261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 261.63]
    };

    function startMusic() {
      if (!hasMusic || musicOn) return;
      ensureAudio();
      if (!audioCtx) return;
      musicOn = true;
      updateAudioButtons();
      var notes = scales[trackName] || scales["nocturne-gold"];
      var step = 0;
      musicTimer = window.setInterval(function () {
        if (!musicOn) return;
        var f = notes[step % notes.length];
        playTone(f, 1.35, "sine", 0.028, 0);
        if (step % 4 === 0) playTone(f * 0.5, 1.8, "triangle", 0.022, 0);
        step++;
      }, 780);
    }

    function stopMusic() {
      musicOn = false;
      if (musicTimer) {
        window.clearInterval(musicTimer);
        musicTimer = null;
      }
      updateAudioButtons();
    }

    var btnMusic = document.getElementById("btn-music");
    var btnSfx = document.getElementById("btn-sfx");

    function updateAudioButtons() {
      if (btnMusic) {
        btnMusic.classList.toggle("is-on", musicOn);
        btnMusic.setAttribute("aria-pressed", musicOn ? "true" : "false");
      }
      if (btnSfx) {
        btnSfx.classList.toggle("is-on", sfxOn);
        btnSfx.setAttribute("aria-pressed", sfxOn ? "true" : "false");
      }
    }

    if (btnMusic) {
      btnMusic.addEventListener("click", function () {
        if (musicOn) stopMusic();
        else startMusic();
      });
    }
    if (btnSfx) {
      btnSfx.addEventListener("click", function () {
        sfxOn = !sfxOn;
        updateAudioButtons();
      });
    }

    /* ---------------- AMBIENT GOLDEN DUST ---------------- */
    var dustCanvas = document.getElementById("ambient-dust");
    if (dustCanvas && dustCanvas.getContext && !reducedMotion) {
      var dCtx = dustCanvas.getContext("2d");
      var motes = [];
      var resizeDust = function () {
        dustCanvas.width = window.innerWidth;
        dustCanvas.height = window.innerHeight;
      };
      resizeDust();
      window.addEventListener("resize", resizeDust);
      for (var i = 0; i < 36; i++) {
        motes.push({
          x: Math.random() * dustCanvas.width,
          y: Math.random() * dustCanvas.height,
          r: 0.8 + Math.random() * 1.9,
          vx: (Math.random() - 0.5) * 0.25,
          vy: -0.15 - Math.random() * 0.3,
          a: 0.25 + Math.random() * 0.5
        });
      }
      var tickDust = function () {
        dCtx.clearRect(0, 0, dustCanvas.width, dustCanvas.height);
        for (var j = 0; j < motes.length; j++) {
          var m = motes[j];
          m.x += m.vx;
          m.y += m.vy;
          if (m.y < -6) m.y = dustCanvas.height + 6;
          if (m.x < -6) m.x = dustCanvas.width + 6;
          if (m.x > dustCanvas.width + 6) m.x = -6;
          dCtx.beginPath();
          dCtx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
          dCtx.fillStyle = "rgba(214, 180, 106, " + m.a + ")";
          dCtx.fill();
        }
        window.requestAnimationFrame(tickDust);
      };
      window.requestAnimationFrame(tickDust);
    }

    /* ---------------- SCROLL PROGRESS & REVEAL ---------------- */
    var progFill = document.getElementById("hud-progress-fill");
    window.addEventListener("scroll", function () {
      if (!progFill) return;
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var pct = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
      progFill.style.width = pct.toFixed(1) + "%";
    }, { passive: true });

    var revealEls = document.querySelectorAll("[data-reveal]");
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12 });
      revealEls.forEach(function (el) { io.observe(el); });
    } else {
      revealEls.forEach(function (el) { el.classList.add("is-visible"); });
    }

    /* ---------------- 01. THE GRAND GATE ---------------- */
    var gate = document.getElementById("grand-gate");
    var enterBtn = document.getElementById("btn-enter-gate");
    var envSec = document.getElementById("sec-envelope");
    if (gate && enterBtn) {
      enterBtn.addEventListener("click", function () {
        gate.classList.add("is-open");
        playSfx("gate");
        if (hasMusic && !musicOn) startMusic();
        window.setTimeout(function () {
          if (envSec) envSec.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
        }, 780);
      });
    }

    /* ---------------- 02. SECRET ENVELOPE ---------------- */
    var envelope = document.getElementById("luxury-envelope");
    var waxSeal = document.getElementById("btn-wax-seal");
    if (envelope && waxSeal) {
      waxSeal.addEventListener("click", function () {
        envelope.classList.add("is-open");
        playSfx("seal");
      });
    }

    /* ---------------- 03. LETTER REVEAL ---------------- */
    var paras = document.querySelectorAll(".letter-para");
    var revealLetterBtn = document.getElementById("btn-reveal-letter");
    if (paras.length > 1) {
      for (var pIdx = 1; pIdx < paras.length; pIdx++) {
        paras[pIdx].classList.add("is-dimmed");
      }
      var curPara = 1;
      var letterTimer = window.setInterval(function () {
        if (curPara < paras.length) {
          paras[curPara].classList.remove("is-dimmed");
          curPara++;
        } else {
          window.clearInterval(letterTimer);
        }
      }, 1600);
      if (revealLetterBtn) {
        revealLetterBtn.addEventListener("click", function () {
          window.clearInterval(letterTimer);
          paras.forEach(function (p) { p.classList.remove("is-dimmed"); });
          revealLetterBtn.hidden = true;
        });
      }
    } else if (revealLetterBtn) {
      revealLetterBtn.hidden = true;
    }

    /* ---------------- 04. MAKE A WISH CAKE ---------------- */
    var candles = document.querySelectorAll(".candle");
    var blowBtn = document.getElementById("btn-blow-candles");
    var micBtn = document.getElementById("btn-mic-blow");
    var wishBanner = document.getElementById("wish-banner");
    var litCount = 0;

    function extinguishAll() {
      candles.forEach(function (c) { c.classList.remove("is-lit"); });
      litCount = 0;
      if (blowBtn) blowBtn.disabled = true;
      if (micBtn) micBtn.disabled = true;
      if (wishBanner) {
        wishBanner.textContent = wishBanner.getAttribute("data-wish-done") || "";
        wishBanner.hidden = false;
      }
      playSfx("gift");
      triggerFireworksBurst();
    }

    candles.forEach(function (candle) {
      candle.addEventListener("click", function () {
        if (!candle.classList.contains("is-lit")) {
          candle.classList.add("is-lit");
          litCount++;
          playSfx("star");
          if (litCount > 0) {
            if (blowBtn) blowBtn.disabled = false;
            if (micBtn && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
              micBtn.disabled = false;
            }
            if (wishBanner) {
              wishBanner.textContent = wishBanner.getAttribute("data-wish-prompt") || "";
              wishBanner.hidden = false;
            }
          }
        }
      });
    });

    if (blowBtn) blowBtn.addEventListener("click", extinguishAll);
    if (micBtn) {
      micBtn.addEventListener("click", function () {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          extinguishAll();
          return;
        }
        navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          ensureAudio();
          var src = audioCtx.createMediaStreamSource(stream);
          var analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          var buf = new Uint8Array(analyser.frequencyBinCount);
          var checks = 0;
          var poll = window.setInterval(function () {
            analyser.getByteFrequencyData(buf);
            var sum = 0;
            for (var k = 0; k < buf.length; k++) sum += buf[k];
            var avg = sum / buf.length;
            checks++;
            if (avg > 42 || checks > 45) {
              window.clearInterval(poll);
              stream.getTracks().forEach(function (tr) { tr.stop(); });
              extinguishAll();
            }
          }, 100);
        }).catch(function () {
          extinguishAll();
        });
      });
    }

    /* ---------------- 05. SCRATCH YOUR SURPRISE ---------------- */
    var scratchCanvas = document.getElementById("scratch-canvas");
    if (scratchCanvas && scratchCanvas.getContext) {
      var sCtx = scratchCanvas.getContext("2d");
      var grad = sCtx.createLinearGradient(0, 0, scratchCanvas.width, scratchCanvas.height);
      grad.addColorStop(0, "#9f7b38");
      grad.addColorStop(0.5, "#D6B46A");
      grad.addColorStop(1, "#9f7b38");
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, scratchCanvas.width, scratchCanvas.height);
      sCtx.strokeStyle = "#4A1118";
      sCtx.lineWidth = 3;
      sCtx.strokeRect(12, 12, scratchCanvas.width - 24, scratchCanvas.height - 24);
      sCtx.fillStyle = "#0B090A";
      sCtx.font = "600 20px Georgia, serif";
      sCtx.textAlign = "center";
      sCtx.fillText(isHi ? "यहाँ खुरचें ✦" : "SCRATCH GOLD FOIL ✦", scratchCanvas.width / 2, scratchCanvas.height / 2 + 6);

      var scratching = false;
      var strokes = 0;
      var scratchAt = function (clientX, clientY) {
        var rect = scratchCanvas.getBoundingClientRect();
        var x = ((clientX - rect.left) / rect.width) * scratchCanvas.width;
        var y = ((clientY - rect.top) / rect.height) * scratchCanvas.height;
        sCtx.globalCompositeOperation = "destination-out";
        sCtx.beginPath();
        sCtx.arc(x, y, 26, 0, Math.PI * 2);
        sCtx.fill();
        strokes++;
        if (strokes === 28) {
          scratchCanvas.classList.add("is-cleared");
          playSfx("gift");
        }
      };

      scratchCanvas.addEventListener("pointerdown", function (e) {
        scratching = true;
        scratchAt(e.clientX, e.clientY);
      });
      scratchCanvas.addEventListener("pointermove", function (e) {
        if (scratching) scratchAt(e.clientX, e.clientY);
      });
      window.addEventListener("pointerup", function () { scratching = false; });
    }

    /* ---------------- 06. POP THE BALLOONS ---------------- */
    var balloonBtns = document.querySelectorAll(".balloon-btn");
    balloonBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var idx = btn.getAttribute("data-balloon");
        var msgEl = document.getElementById("balloon-msg-" + idx);
        btn.hidden = true;
        if (msgEl) msgEl.hidden = false;
        playSfx("pop");
      });
    });

    /* ---------------- 07. OPEN YOUR GIFT ---------------- */
    var giftBtn = document.getElementById("btn-open-gift");
    var giftReveal = document.getElementById("gift-reveal");
    if (giftBtn && giftReveal) {
      giftBtn.addEventListener("click", function () {
        giftBtn.classList.add("is-unwrapped");
        giftBtn.setAttribute("aria-expanded", "true");
        giftReveal.hidden = false;
        playSfx("gift");
      });
    }

    /* ---------------- 08. MEMORY LANE LIGHTBOX & RAIL ---------------- */
    var rail = document.getElementById("polaroid-rail");
    var railPrev = document.getElementById("rail-prev");
    var railNext = document.getElementById("rail-next");
    if (rail && railPrev && railNext) {
      railPrev.addEventListener("click", function () { rail.scrollBy({ left: -250, behavior: "smooth" }); });
      railNext.addEventListener("click", function () { rail.scrollBy({ left: 250, behavior: "smooth" }); });
    }

    var lightbox = document.getElementById("lightbox");
    var lbImg = document.getElementById("lightbox-img");
    var lbCap = document.getElementById("lightbox-cap");
    var lbClose = document.getElementById("lightbox-close");
    document.querySelectorAll(".polaroid-card").forEach(function (card) {
      card.addEventListener("click", function () {
        if (!lightbox || !lbImg || !lbCap) return;
        lbImg.src = card.getAttribute("data-zoom-src") || "";
        lbCap.textContent = card.getAttribute("data-zoom-cap") || "";
        lightbox.hidden = false;
      });
    });
    if (lbClose && lightbox) {
      lbClose.addEventListener("click", function () { lightbox.hidden = true; });
      lightbox.addEventListener("click", function (e) {
        if (e.target === lightbox) lightbox.hidden = true;
      });
    }

    /* ---------------- 10. BIRTHDAY QUIZ ---------------- */
    var quizCards = document.querySelectorAll(".quiz-card");
    var quizSummary = document.getElementById("quiz-summary");
    var answeredCount = 0;
    var correctCount = 0;
    quizCards.forEach(function (card) {
      var opts = card.querySelectorAll(".quiz-opt");
      var fb = card.querySelector(".quiz-fb");
      opts.forEach(function (opt) {
        opt.addEventListener("click", function () {
          if (card.classList.contains("is-answered")) return;
          card.classList.add("is-answered");
          answeredCount++;
          var isRight = opt.getAttribute("data-correct") === "1";
          if (isRight) {
            correctCount++;
            opt.classList.add("is-right");
            playSfx("star");
            if (fb) fb.textContent = isHi ? "बिल्कुल सही! शाही अंदाज़।" : "Spot on! True royal intuition.";
          } else {
            opt.classList.add("is-wrong");
            playSfx("hazard");
            opts.forEach(function (o) {
              if (o.getAttribute("data-correct") === "1") o.classList.add("is-right");
            });
            if (fb) fb.textContent = isHi ? "करीब थे! सुनहरा विकल्प सही उत्तर है।" : "So close! The highlighted gold option is the true answer.";
          }
          opts.forEach(function (o) { o.disabled = true; });
          if (answeredCount === quizCards.length && quizSummary) {
            quizSummary.hidden = false;
            quizSummary.textContent = isHi
              ? "आपका स्कोर: " + correctCount + " / " + quizCards.length + " — बर्थडे स्टार के सच्चे प्रशंसक!"
              : "Final Score: " + correctCount + " / " + quizCards.length + " — Certified VIP of Tonight's Celebration!";
          }
        });
      });
    });

    /* ---------------- 11. 6-PIECE INTERACTIVE PUZZLE ---------------- */
    var puzzleBoard = document.getElementById("puzzle-board");
    var puzzleReward = document.getElementById("puzzle-reward");
    if (puzzleBoard) {
      var order = [2, 0, 5, 1, 4, 3];
      var selectedIdx = null;
      var imgUrl = puzzleBoard.getAttribute("data-img") || "";
      var initialChar = puzzleBoard.getAttribute("data-initial") || "U";

      var renderPuzzle = function () {
        puzzleBoard.replaceChildren();
        order.forEach(function (pieceId, slotIdx) {
          var tile = document.createElement("button");
          tile.type = "button";
          tile.className = "puzzle-tile" + (selectedIdx === slotIdx ? " is-selected" : "");
          tile.setAttribute("aria-label", "Tile " + (slotIdx + 1));
          var col = pieceId % 3;
          var row = Math.floor(pieceId / 3);
          if (imgUrl) {
            tile.style.backgroundImage = 'url("' + imgUrl.replace(/"/g, "") + '")';
            tile.style.backgroundSize = "300% 200%";
            tile.style.backgroundPosition = (col * 50) + "% " + (row * 100) + "%";
          } else {
            var c = document.createElement("canvas");
            c.width = 120;
            c.height = 120;
            var ctx = c.getContext("2d");
            if (ctx) {
              ctx.fillStyle = row === 0 ? "#4A1118" : "#260B11";
              ctx.fillRect(0, 0, 120, 120);
              ctx.strokeStyle = "#D6B46A";
              ctx.lineWidth = 4;
              ctx.strokeRect(6, 6, 108, 108);
              ctx.fillStyle = "#D6B46A";
              ctx.font = "bold 44px Georgia, serif";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              var emblems = ["I", "✦", "II", "III", initialChar, "IV"];
              ctx.fillText(emblems[pieceId], 60, 62);
            }
            tile.appendChild(c);
          }

          tile.addEventListener("click", function () {
            if (selectedIdx === null) {
              selectedIdx = slotIdx;
              renderPuzzle();
            } else if (selectedIdx === slotIdx) {
              selectedIdx = null;
              renderPuzzle();
            } else {
              var tmp = order[selectedIdx];
              order[selectedIdx] = order[slotIdx];
              order[slotIdx] = tmp;
              selectedIdx = null;
              playSfx("pop");
              renderPuzzle();
              var solved = order.every(function (val, idx) { return val === idx; });
              if (solved && puzzleReward) {
                puzzleReward.hidden = false;
                playSfx("gift");
              }
            }
          });
          puzzleBoard.appendChild(tile);
        });
      };
      renderPuzzle();
    }

    /* ---------------- 12. THE WISH WALL ---------------- */
    var wishStars = document.querySelectorAll(".wish-star");
    var wishReadout = document.getElementById("wish-readout-text");
    wishStars.forEach(function (star) {
      star.addEventListener("click", function () {
        star.classList.add("is-visited");
        if (wishReadout) wishReadout.textContent = star.getAttribute("data-wish") || "";
        playSfx("star");
      });
    });

    /* ---------------- 13. CATCH THE HEARTS MINI GAME ---------------- */
    var gameCanvas = document.getElementById("game-canvas");
    var gameOverlay = document.getElementById("game-overlay");
    var startGameBtn = document.getElementById("btn-start-game");
    var replayGameBtn = document.getElementById("btn-replay-game");
    var scoreEl = document.getElementById("game-score");
    var timerEl = document.getElementById("game-timer");
    var gameResult = document.getElementById("game-result");
    var finalScoreEl = document.getElementById("game-final-score");
    var diffBtns = document.querySelectorAll(".diff-btn");
    var difficulty = 1;

    diffBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        diffBtns.forEach(function (x) { x.classList.remove("is-active"); });
        b.classList.add("is-active");
        difficulty = parseInt(b.getAttribute("data-diff") || "1", 10);
      });
    });

    if (gameCanvas && gameCanvas.getContext) {
      var gCtx = gameCanvas.getContext("2d");
      var running = false;
      var score = 0;
      var timeLeft = 30;
      var basketX = gameCanvas.width / 2;
      var items = [];
      var secTimer = null;
      var spawnTick = 0;

      var moveBasket = function (clientX) {
        var rect = gameCanvas.getBoundingClientRect();
        var rel = ((clientX - rect.left) / rect.width) * gameCanvas.width;
        basketX = Math.max(44, Math.min(gameCanvas.width - 44, rel));
      };

      gameCanvas.addEventListener("pointermove", function (e) {
        if (running) moveBasket(e.clientX);
      });
      gameCanvas.addEventListener("pointerdown", function (e) {
        if (running) moveBasket(e.clientX);
      });

      var drawHeart = function (ctx, x, y, size, color) {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, size * 0.35);
        ctx.bezierCurveTo(-size, -size * 0.4, -size * 0.5, -size, 0, -size * 0.4);
        ctx.bezierCurveTo(size * 0.5, -size, size, -size * 0.4, 0, size * 0.35);
        ctx.fill();
        ctx.restore();
      };

      var endGame = function () {
        running = false;
        if (secTimer) window.clearInterval(secTimer);
        if (gameOverlay) gameOverlay.hidden = false;
        if (gameResult) gameResult.hidden = false;
        if (finalScoreEl) {
          finalScoreEl.textContent = (isHi ? "अंतिम स्कोर: " : "Final Score: ") + score;
        }
        playSfx("gift");
      };

      var loopGame = function () {
        if (!running) return;
        gCtx.fillStyle = "#0B090A";
        gCtx.fillRect(0, 0, gameCanvas.width, gameCanvas.height);

        spawnTick++;
        var rate = difficulty === 3 ? 22 : difficulty === 2 ? 28 : 36;
        if (spawnTick % rate === 0) {
          items.push({
            x: 28 + Math.random() * (gameCanvas.width - 56),
            y: -16,
            vy: (1.9 + difficulty * 0.75) + Math.random() * 1.1,
            bad: Math.random() < (0.22 + difficulty * 0.06)
          });
        }

        /* Draw golden chalice / catcher */
        gCtx.fillStyle = "#4A1118";
        gCtx.strokeStyle = "#D6B46A";
        gCtx.lineWidth = 2.5;
        gCtx.beginPath();
        gCtx.roundRect(basketX - 42, gameCanvas.height - 34, 84, 18, 9);
        gCtx.fill();
        gCtx.stroke();

        for (var idx = items.length - 1; idx >= 0; idx--) {
          var it = items[idx];
          it.y += it.vy;
          drawHeart(gCtx, it.x, it.y, 16, it.bad ? "#4A1118" : "#D6B46A");
          if (it.bad) {
            gCtx.strokeStyle = "#C5A15A";
            gCtx.lineWidth = 1.4;
            gCtx.beginPath();
            gCtx.moveTo(it.x - 4, it.y - 8);
            gCtx.lineTo(it.x + 3, it.y + 4);
            gCtx.stroke();
          }

          if (it.y >= gameCanvas.height - 40 && it.y <= gameCanvas.height - 14 && Math.abs(it.x - basketX) < 48) {
            if (it.bad) {
              score = Math.max(0, score - 5);
              playSfx("hazard");
            } else {
              score += 10;
              playSfx("catch");
            }
            if (scoreEl) scoreEl.textContent = String(score);
            items.splice(idx, 1);
          } else if (it.y > gameCanvas.height + 20) {
            items.splice(idx, 1);
          }
        }
        window.requestAnimationFrame(loopGame);
      };

      var beginGame = function () {
        score = 0;
        timeLeft = 30;
        items = [];
        running = true;
        if (scoreEl) scoreEl.textContent = "0";
        if (timerEl) timerEl.textContent = "30s";
        if (gameOverlay) gameOverlay.hidden = true;
        if (gameResult) gameResult.hidden = true;
        if (secTimer) window.clearInterval(secTimer);
        secTimer = window.setInterval(function () {
          timeLeft--;
          if (timerEl) timerEl.textContent = timeLeft + "s";
          if (timeLeft <= 0) endGame();
        }, 1000);
        window.requestAnimationFrame(loopGame);
      };

      if (startGameBtn) startGameBtn.addEventListener("click", beginGame);
      if (replayGameBtn) replayGameBtn.addEventListener("click", beginGame);
    }

    /* ---------------- 14. GRAND FINALE FIREWORKS ---------------- */
    var fwCanvas = document.getElementById("fireworks-canvas");
    var sparks = [];
    function triggerFireworksBurst() {
      if (!fwCanvas || reducedMotion) return;
      fwCanvas.width = fwCanvas.offsetWidth || 640;
      fwCanvas.height = fwCanvas.offsetHeight || 420;
      var cx = fwCanvas.width * (0.25 + Math.random() * 0.5);
      var cy = fwCanvas.height * (0.2 + Math.random() * 0.35);
      for (var s = 0; s < 42; s++) {
        var ang = (Math.PI * 2 * s) / 42;
        var spd = 1.4 + Math.random() * 3.2;
        sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 65,
          gold: s % 3 !== 0
        });
      }
    }

    if (fwCanvas && fwCanvas.getContext && !reducedMotion) {
      var fCtx = fwCanvas.getContext("2d");
      var tickFw = function () {
        fCtx.clearRect(0, 0, fwCanvas.width, fwCanvas.height);
        for (var i = sparks.length - 1; i >= 0; i--) {
          var p = sparks[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.035;
          p.life--;
          fCtx.beginPath();
          fCtx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
          fCtx.fillStyle = p.gold
            ? "rgba(214, 180, 106, " + (p.life / 65) + ")"
            : "rgba(245, 235, 221, " + (p.life / 65) + ")";
          fCtx.fill();
          if (p.life <= 0) sparks.splice(i, 1);
        }
        window.requestAnimationFrame(tickFw);
      };
      window.requestAnimationFrame(tickFw);
    }

    var finaleBurstBtn = document.getElementById("btn-finale-burst");
    if (finaleBurstBtn) {
      finaleBurstBtn.addEventListener("click", function () {
        playSfx("gift");
        triggerFireworksBurst();
        window.setTimeout(triggerFireworksBurst, 340);
      });
    }

    var finaleSec = document.getElementById("sec-finale");
    if (finaleSec && "IntersectionObserver" in window) {
      var fObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            triggerFireworksBurst();
            window.setTimeout(triggerFireworksBurst, 450);
            fObs.unobserve(en.target);
          }
        });
      }, { threshold: 0.3 });
      fObs.observe(finaleSec);
    }
  });
})();
