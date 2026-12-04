// Birthday Party Surprise: the gift screen, confetti, countdown, wish, gallery and a music-box tune.
// No network calls and no outside files (the page rules block them anyway). The tune is made by the
// browser itself with Web Audio, so there is no music file to upload.
(function () {
  "use strict";
  var root = document.documentElement;
  // Added at once (this file loads in <head>) so the gift screen shows before anything else paints.
  root.classList.add("js");

  var reduce = false;
  try {
    reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (e) {
    reduce = false;
  }

  function $(id) {
    return document.getElementById(id);
  }

  /* ---------- confetti ---------- */
  var COLOURS = ["#ff3d8b", "#ffb400", "#19c3b1", "#6a5cff", "#ff6b4a", "#ffffff", "#f4c95d"];
  var clearTimer = 0;
  function confetti(count) {
    var box = $("confetti");
    if (!box || reduce) return;
    box.textContent = "";
    var frag = document.createDocumentFragment();
    for (var i = 0; i < count; i++) {
      var p = document.createElement("i");
      if (i % 3 === 0) p.className = "r";
      p.style.setProperty("--x", Math.round(Math.random() * 100) + "%");
      p.style.setProperty("--w", 6 + Math.round(Math.random() * 8) + "px");
      p.style.setProperty("--col", COLOURS[i % COLOURS.length]);
      p.style.setProperty("--d", (2.6 + Math.random() * 2.4).toFixed(2) + "s");
      p.style.setProperty("--dl", (Math.random() * 0.9).toFixed(2) + "s");
      p.style.setProperty("--dx", Math.round(Math.random() * 200 - 100) + "px");
      p.style.setProperty("--rot", Math.round(Math.random() * 900 - 450) + "deg");
      frag.appendChild(p);
    }
    box.appendChild(frag);
    window.clearTimeout(clearTimer);
    clearTimer = window.setTimeout(function () {
      box.textContent = "";
    }, 6500);
  }

  /* ---------- music box (Happy Birthday, made with Web Audio) ---------- */
  // [midi note, beats]. 3/4 time, 8 bars.
  var TUNE = [
    [67, 0.75], [67, 0.25], [69, 1], [67, 1], [72, 1], [71, 2],
    [67, 0.75], [67, 0.25], [69, 1], [67, 1], [74, 1], [72, 2],
    [67, 0.75], [67, 0.25], [79, 1], [76, 1], [72, 1], [71, 1], [69, 1],
    [77, 0.75], [77, 0.25], [76, 1], [72, 1], [74, 1], [72, 2]
  ];
  var BEAT = 0.52;
  var ctx = null;
  var playing = false;
  var loopTimer = 0;
  var master = null;

  function audioContext() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  function ding(midi, when, len) {
    var f = 440 * Math.pow(2, (midi - 69) / 12);
    var o1 = ctx.createOscillator();
    var o2 = ctx.createOscillator();
    var g = ctx.createGain();
    o1.type = "sine";
    o2.type = "triangle";
    o1.frequency.value = f;
    o2.frequency.value = f * 2;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.9, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(len, 0.5) + 0.5);
    o1.connect(g);
    o2.connect(g);
    g.connect(master);
    o1.start(when);
    o2.start(when);
    o1.stop(when + len + 1.1);
    o2.stop(when + len + 1.1);
  }

  function playOnce() {
    var t = ctx.currentTime + 0.08;
    for (var i = 0; i < TUNE.length; i++) {
      var len = TUNE[i][1] * BEAT;
      ding(TUNE[i][0], t, len);
      t += len;
    }
    return t - ctx.currentTime;
  }

  function loop() {
    if (!playing || !ctx) return;
    var seconds = playOnce();
    loopTimer = window.setTimeout(loop, (seconds + 2.2) * 1000);
  }

  function setMusic(btn, on) {
    if (on) {
      var c = audioContext();
      if (!c) return;
      if (c.state === "suspended") c.resume();
      if (playing) return;
      playing = true;
      loop();
    } else {
      playing = false;
      window.clearTimeout(loopTimer);
      if (ctx && ctx.state === "running") ctx.suspend();
    }
    if (btn) {
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("aria-label", btn.getAttribute(on ? "data-off" : "data-on") || "");
    }
  }

  /* ---------- countdown ---------- */
  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }
  function startCountdown() {
    var box = $("countdown");
    if (!box) return;
    var target = new Date(box.getAttribute("data-target") || "").getTime();
    if (isNaN(target)) return;
    var date = box.getAttribute("data-date") || "";
    var note = $("count-note");
    var cells = {};
    var list = box.querySelectorAll("[data-u]");
    for (var i = 0; i < list.length; i++) cells[list[i].getAttribute("data-u")] = list[i];

    function today() {
      var n = new Date();
      return n.getFullYear() + "-" + pad2(n.getMonth() + 1) + "-" + pad2(n.getDate());
    }
    function tick() {
      var diff = target - Date.now();
      if (diff <= 0) {
        box.classList.add("done");
        if (note) {
          note.hidden = false;
          note.textContent = box.getAttribute(today() === date ? "data-today" : "data-past") || "";
        }
        return false;
      }
      var s = Math.floor(diff / 1000);
      cells.d.textContent = String(Math.floor(s / 86400));
      cells.h.textContent = pad2(Math.floor((s % 86400) / 3600));
      cells.m.textContent = pad2(Math.floor((s % 3600) / 60));
      cells.s.textContent = pad2(s % 60);
      return true;
    }
    if (tick()) {
      var timer = window.setInterval(function () {
        if (!tick()) window.clearInterval(timer);
      }, 1000);
    }
  }

  /* ---------- everything that needs the page to exist ---------- */
  function ready() {
    var body = document.body;
    var gate = $("gate");
    var openBtn = $("open");
    var musicBtn = $("music");
    var wantMusic = body.getAttribute("data-music") === "1";

    // Scroll reveal.
    var reveals = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(
        function (entries) {
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].isIntersecting) {
              entries[i].target.classList.add("in");
              io.unobserve(entries[i].target);
            }
          }
        },
        { threshold: 0.15 }
      );
      for (var r = 0; r < reveals.length; r++) io.observe(reveals[r]);
    } else {
      for (var q = 0; q < reveals.length; q++) reveals[q].classList.add("in");
    }

    // Gift screen. The tap is also what lets the browser play sound.
    if (gate && openBtn) {
      body.classList.add("locked");
      openBtn.addEventListener("click", function () {
        body.classList.remove("locked");
        body.classList.add("opened");
        confetti(150);
        if (wantMusic && musicBtn) setMusic(musicBtn, true);
        window.setTimeout(function () {
          gate.hidden = true;
        }, 700);
      });
    }

    if (musicBtn) {
      musicBtn.addEventListener("click", function () {
        setMusic(musicBtn, musicBtn.getAttribute("aria-pressed") !== "true");
      });
    }

    // Blow the candles.
    var cake = $("cake");
    var wish = $("wish");
    var wished = $("wished");
    if (cake && wish) {
      wish.addEventListener("click", function () {
        cake.classList.add("blown");
        wish.disabled = true;
        if (wished) {
          wished.hidden = false;
          wished.textContent = cake.getAttribute("data-wished") || "";
        }
        confetti(110);
      });
    }

    // Gallery lightbox.
    var lb = $("lightbox");
    var lbImg = $("lb-img");
    var lbClose = $("lb-close");
    function closeLb() {
      if (lb) lb.hidden = true;
      if (lbImg) lbImg.removeAttribute("src");
    }
    if (lb && lbImg) {
      var pics = document.querySelectorAll(".polaroid");
      for (var k = 0; k < pics.length; k++) {
        pics[k].addEventListener("click", function (ev) {
          var b = ev.currentTarget;
          lbImg.src = b.getAttribute("data-full") || "";
          lbImg.alt = b.getAttribute("data-alt") || "";
          lb.hidden = false;
        });
      }
      lb.addEventListener("click", function (ev) {
        if (ev.target !== lbImg) closeLb();
      });
      if (lbClose) lbClose.addEventListener("click", closeLb);
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") closeLb();
      });
    }

    startCountdown();

    // Stop the tune when the tab is hidden, so it never plays in the background.
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && playing) setMusic(musicBtn, false);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
