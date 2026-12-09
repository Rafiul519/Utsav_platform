(function () {
  "use strict";
  var doc = document;
  var root = doc.documentElement;
  doc.body.classList.remove("no-js");
  var body = doc.body;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var site = body.getAttribute("data-site") || "x";
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  var T = {};
  $$("#i18n [data-k]").forEach(function (n) { T[n.getAttribute("data-k")] = n.textContent; });

  function store(k, v) {
    var key = "nyf:" + site + ":" + k;
    try {
      if (v === undefined) { var r = window.localStorage.getItem(key); return r === null ? null : JSON.parse(r); }
      window.localStorage.setItem(key, JSON.stringify(v));
    } catch (e) { return null; }
    return null;
  }
  function mk(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function rand(n) { return Math.floor(Math.random() * n); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function flashNow() {
    if (reduce) return;
    var f = mk("div", "flash fx go");
    f.setAttribute("aria-hidden", "true");
    body.appendChild(f);
    window.setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 700);
  }

  /* ================= intro ================= */
  var intro = $("#intro");
  var app = $("#app");
  var timers = [];
  function later(fn, ms) { timers.push(window.setTimeout(fn, reduce ? Math.min(ms, 50) : ms)); }
  function stage(name) {
    $$(".stage", intro).forEach(function (s) { s.hidden = s.getAttribute("data-stage") !== name; });
  }
  var envBtn = $("#env-btn");
  envBtn.addEventListener("click", function () {
    envBtn.classList.add("open");
    envBtn.disabled = true;
    later(function () { stage("letter"); }, 1700);
  });
  $("#letter-btn").addEventListener("click", function () {
    stage("count");
    var num = $("#count-num");
    var word = $("#count-word");
    num.textContent = "3";
    later(function () { num.textContent = "2"; }, 800);
    later(function () { num.textContent = "1"; }, 1600);
    later(function () {
      num.textContent = "";
      word.textContent = word.getAttribute("data-word") || "";
      var f = $("#flash");
      f.classList.remove("go");
      void f.offsetWidth;
      f.classList.add("go");
    }, 2400);
    later(function () { word.textContent = ""; stage("title"); }, 2900);
  });
  $("#develop-btn").addEventListener("click", startApp);
  $("#skip-btn").addEventListener("click", startApp);

  /* ================= navigation ================= */
  var frames = $$(".frame");
  var total = frames.length;
  var cur = 0;
  var started = false;
  var enter = {};
  var leave = {};
  var resets = [];
  var navBtns = $$(".navb");

  function startApp() {
    timers.forEach(function (t) { window.clearTimeout(t); });
    timers = [];
    intro.hidden = true;
    app.hidden = false;
    started = true;
    go(0);
  }
  function go(i) {
    if (i < 0 || i >= total) return;
    var oldKey = frames[cur] ? frames[cur].getAttribute("data-key") : "";
    if (leave[oldKey]) leave[oldKey]();
    cur = i;
    frames.forEach(function (f, n) { f.hidden = n !== i; });
    var label = T.frameWord || "FRAME";
    var c = pad(i + 1) + " / " + pad(total);
    $("#hud-count").textContent = (frames[i].querySelector(".flabel").textContent.split(" ")[0] || label) + " " + c;
    $("#bar-count").textContent = c;
    $("#prev-btn").disabled = i === 0;
    $("#next-btn").disabled = i === total - 1;
    navBtns.forEach(function (b) {
      if (Number(b.getAttribute("data-go")) === i) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    });
    closeSheet();
    window.scrollTo(0, 0);
    var key = frames[i].getAttribute("data-key");
    if (enter[key]) enter[key]();
  }
  $("#prev-btn").addEventListener("click", function () { go(cur - 1); });
  $("#next-btn").addEventListener("click", function () { go(cur + 1); });
  navBtns.forEach(function (b) {
    b.addEventListener("click", function () { go(Number(b.getAttribute("data-go"))); });
  });
  var sheet = $("#sheet-pop");
  var sheetBtn = $("#sheet-btn");
  function closeSheet() { sheet.hidden = true; sheetBtn.setAttribute("aria-expanded", "false"); }
  sheetBtn.addEventListener("click", function () { sheet.hidden = false; sheetBtn.setAttribute("aria-expanded", "true"); });
  $("#sheet-close").addEventListener("click", closeSheet);

  var lb = $("#lightbox");
  // swipe between frames (not while playing, drawing or typing)
  var sx = 0, sy = 0, swipeOk = false;
  var main = $("#main");
  main.addEventListener("touchstart", function (e) {
    var t = e.target;
    swipeOk = !(t.closest && t.closest("canvas,input,textarea,.scratch,.game,.ballot,.exam"));
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  main.addEventListener("touchend", function (e) {
    if (!swipeOk || !lb.hidden || !started) return;
    var dx = e.changedTouches[0].clientX - sx;
    var dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50) go(cur + (dx < 0 ? 1 : -1));
  }, { passive: true });
  doc.addEventListener("keydown", function (e) {
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (!lb.hidden) {
      if (e.key === "Escape") closeLb();
      else if (e.key === "ArrowLeft") stepLb(-1);
      else if (e.key === "ArrowRight") stepLb(1);
      return;
    }
    if (!sheet.hidden && e.key === "Escape") { closeSheet(); return; }
    if (!started || frames[cur].getAttribute("data-key") === "game") return;
    if (e.key === "ArrowRight") go(cur + 1);
    else if (e.key === "ArrowLeft") go(cur - 1);
  });

  /* ================= 01 lightbox ================= */
  var shots = $$("#roll .shot");
  var lbIdx = 0, lbFrom = null;
  function showLb() {
    var s = shots[lbIdx];
    var img = $("#lb-img");
    img.src = s.getAttribute("data-full");
    img.alt = s.getAttribute("data-alt") || "";
    $("#lb-cap").textContent = s.getAttribute("data-cap") || "";
    $("#lb-date").textContent = s.getAttribute("data-date") || "";
  }
  function openLb(i) { lbIdx = i; lbFrom = shots[i]; showLb(); lb.hidden = false; $("#lb-close").focus(); }
  function closeLb() { lb.hidden = true; $("#lb-img").removeAttribute("src"); if (lbFrom) lbFrom.focus(); }
  function stepLb(d) { lbIdx = (lbIdx + d + shots.length) % shots.length; showLb(); }
  shots.forEach(function (s, i) { s.addEventListener("click", function () { openLb(i); }); });
  $("#lb-close").addEventListener("click", closeLb);
  $("#lb-prev").addEventListener("click", function () { stepLb(-1); });
  $("#lb-next").addEventListener("click", function () { stepLb(1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLb(); });

  /* ================= 02 guess ================= */
  (function () {
    var data = $$("#guess-data li");
    if (!data.length) return;
    var names = $$("#guess-names li").map(function (n) { return n.textContent; });
    var i = 0, score = 0, first = true, done = false;
    var photo = $("#guess-photo"), chips = $("#guess-chips"), fb = $("#guess-fb");
    var nextB = $("#guess-next"), scoreEl = $("#guess-score"), q = $("#guess-q");
    function paint() {
      clear(photo); clear(chips);
      photo.className = "guess-photo";
      fb.textContent = ""; nextB.hidden = true; first = true; done = false;
      q.hidden = false;
      var d = data[i];
      var img = doc.createElement("img");
      img.src = d.getAttribute("data-src");
      img.width = Number(d.getAttribute("data-w")) || 400;
      img.height = Number(d.getAttribute("data-h")) || 400;
      img.alt = "";
      photo.appendChild(img);
      names.forEach(function (n) {
        var b = mk("button", "chip", n);
        b.type = "button";
        b.addEventListener("click", function () { pick(b, n); });
        chips.appendChild(b);
      });
      scoreEl.textContent = T.score + ": " + score + " / " + data.length + "  (" + (i + 1) + "/" + data.length + ")";
    }
    function pick(b, n) {
      if (done) return;
      var d = data[i];
      if (n === d.getAttribute("data-who")) {
        done = true;
        if (first) score++;
        b.classList.add("ok");
        photo.classList.add("rev");
        fb.textContent = T.right + " " + (d.getAttribute("data-roast") || "");
        $$(".chip", chips).forEach(function (c) { c.disabled = true; });
        nextB.hidden = false;
        nextB.textContent = i === data.length - 1 ? T.gdone : (nextB.getAttribute("data-label") || nextB.textContent);
        scoreEl.textContent = T.score + ": " + score + " / " + data.length;
      } else {
        first = false;
        b.classList.add("bad");
        b.disabled = true;
        fb.textContent = T.wrong;
      }
    }
    nextB.setAttribute("data-label", nextB.textContent);
    nextB.addEventListener("click", function () {
      if (i < data.length - 1) { i++; nextB.textContent = nextB.getAttribute("data-label"); paint(); return; }
      if (nextB.getAttribute("data-end") === "1") { reset(); return; }
      clear(photo); clear(chips); q.hidden = true;
      fb.textContent = T.gdone + " " + T.score + ": " + score + " / " + data.length;
      scoreEl.textContent = "";
      nextB.textContent = T.greplay;
      nextB.setAttribute("data-end", "1");
    });
    function reset() { i = 0; score = 0; nextB.setAttribute("data-end", "0"); nextB.textContent = nextB.getAttribute("data-label"); paint(); }
    resets.push(reset);
    paint();
  })();

  /* ================= 03 evidence ================= */
  $$("#evidence .ev").forEach(function (b) {
    b.addEventListener("click", function () {
      b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
    });
  });

  /* ================= 04 most likely ================= */
  (function () {
    var stageEl = $("#likely-stage");
    var qs = $$("#likely-q li");
    var names = $$("#likely-names li").map(function (n) { return n.textContent; });
    var i = 0, picks = [];
    function paint() {
      clear(stageEl);
      if (i >= qs.length) {
        stageEl.appendChild(mk("p", "mono", T.lsum));
        var ul = mk("ul", "tally");
        var counts = {};
        picks.forEach(function (p, n) {
          var li = mk("li");
          li.appendChild(mk("span", "", qs[n].getAttribute("data-q")));
          li.appendChild(mk("b", "", p));
          ul.appendChild(li);
          counts[p] = (counts[p] || 0) + 1;
        });
        stageEl.appendChild(ul);
        var top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
        stageEl.appendChild(mk("p", "q", T.lres + ": " + top + " (" + counts[top] + " " + T.lvotes + ")"));
        var again = mk("button", "btn", T.lreplay);
        again.type = "button";
        again.addEventListener("click", reset);
        stageEl.appendChild(again);
        return;
      }
      stageEl.appendChild(mk("p", "mono", (i + 1) + " / " + qs.length));
      stageEl.appendChild(mk("p", "q", qs[i].getAttribute("data-q")));
      var wrap = mk("div", "chips");
      var joke = mk("p", "mono");
      names.forEach(function (n) {
        var b = mk("button", "chip", n);
        b.type = "button";
        b.addEventListener("click", function () {
          picks[i] = n;
          $$(".chip", wrap).forEach(function (c) { c.disabled = true; });
          b.classList.add("ok");
          joke.textContent = qs[i].getAttribute("data-j") || "";
          var nx = mk("button", "btn", i === qs.length - 1 ? T.qfinish : T.qnext);
          nx.type = "button";
          nx.addEventListener("click", function () { i++; paint(); });
          stageEl.appendChild(nx);
        });
        wrap.appendChild(b);
      });
      stageEl.appendChild(wrap);
      stageEl.appendChild(joke);
    }
    function reset() { i = 0; picks = []; paint(); }
    resets.push(reset);
    paint();
  })();

  /* ================= 05 awards / 08 open when ================= */
  function toggler(sel) {
    $$(sel).forEach(function (b) {
      b.addEventListener("click", function () {
        b.setAttribute("aria-expanded", b.getAttribute("aria-expanded") === "true" ? "false" : "true");
      });
    });
    resets.push(function () { $$(sel).forEach(function (b) { b.setAttribute("aria-expanded", "false"); }); });
  }
  toggler("#certs .cert");
  toggler("#envs .env");

  /* ================= 06 quiz ================= */
  (function () {
    var rows = $$("#quiz-data li");
    var stageEl = $("#quiz-stage");
    if (!rows.length || !stageEl) return;
    var i = 0, score = 0;
    function opts(n) {
      var r = rows[n];
      var list = [{ t: r.getAttribute("data-r"), ok: true }];
      r.getAttribute("data-w").split("|").forEach(function (w) { if (w) list.push({ t: w, ok: false }); });
      var k = n % list.length;
      return list.slice(k).concat(list.slice(0, k));
    }
    function paint() {
      clear(stageEl);
      if (i >= rows.length) {
        var ratio = score / rows.length;
        var tier = ratio < 0.3 ? 0 : ratio < 0.6 ? 1 : ratio < 0.9 ? 2 : 3;
        stageEl.appendChild(mk("p", "mono", T.qscore + ": " + score + " / " + rows.length));
        stageEl.appendChild(mk("span", "stampbig", T["qt" + tier]));
        var again = mk("button", "btn", T.qreplay);
        again.type = "button";
        again.addEventListener("click", reset);
        stageEl.appendChild(mk("p"));
        stageEl.appendChild(again);
        return;
      }
      stageEl.appendChild(mk("p", "mono", (i + 1) + " / " + rows.length + "  -  " + T.qscore + ": " + score));
      stageEl.appendChild(mk("p", "q", rows[i].getAttribute("data-q")));
      var fb = mk("p", "fb");
      fb.setAttribute("aria-live", "polite");
      var all = [];
      opts(i).forEach(function (o) {
        var b = mk("button", "opt", o.t);
        b.type = "button";
        b.addEventListener("click", function () {
          all.forEach(function (x) { x.disabled = true; });
          if (o.ok) { score++; b.classList.add("ok"); fb.textContent = T.qright; }
          else {
            b.classList.add("bad");
            all.forEach(function (x) { if (x.getAttribute("data-ok") === "1") x.classList.add("ok"); });
            fb.textContent = T.qwrong + ": " + rows[i].getAttribute("data-r");
          }
          var nx = mk("button", "btn", i === rows.length - 1 ? T.qfinish : T.qnext);
          nx.type = "button";
          nx.addEventListener("click", function () { i++; paint(); });
          stageEl.appendChild(nx);
        });
        if (o.ok) b.setAttribute("data-ok", "1");
        all.push(b);
        stageEl.appendChild(b);
      });
      stageEl.appendChild(fb);
    }
    function reset() { i = 0; score = 0; paint(); }
    resets.push(reset);
    paint();
  })();

  /* ================= 07 predictions ================= */
  (function () {
    var preds = $$("#pred-data li").map(function (n) { return n.textContent; });
    var names = $$("#pred-names li").map(function (n) { return n.textContent; });
    var btn = $("#pred-btn");
    var rc = $("#pred-receipt");
    var last = -1;
    var first = btn.textContent;
    btn.addEventListener("click", function () {
      var n = rand(preds.length);
      if (n === last && preds.length > 1) n = (n + 1) % preds.length;
      last = n;
      var who = names[rand(names.length)] || "";
      var text = preds[n].replace(/\{n\}|\{name\}/g, who);
      clear(rc);
      rc.appendChild(mk("b", "", T.phead));
      rc.appendChild(mk("span", "", text));
      rc.appendChild(mk("em", "", T.pfoot));
      rc.hidden = true;
      void rc.offsetWidth;
      rc.hidden = false;
      btn.textContent = T.pagain;
    });
    resets.push(function () { rc.hidden = true; clear(rc); btn.textContent = first; last = -1; });
  })();

  /* ================= 09 scratch ================= */
  (function () {
    var cv = $("#scratch-cv");
    if (!cv) return;
    var ctx = cv.getContext("2d");
    var down = false, moves = 0, revealed = false, ready = false;
    function cover() {
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#77766D";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = "rgba(233,225,210,.18)";
      for (var y = 0; y < cv.height; y += 6) ctx.fillRect(0, y, cv.width, 2);
      ctx.fillStyle = "#101216";
      ctx.font = "700 20px ui-monospace, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.fillText(cv.getAttribute("aria-label") || "", cv.width / 2, cv.height / 2 + 6);
      cv.style.opacity = "1";
      cv.hidden = false;
      revealed = false;
      ready = true;
    }
    function pos(e) {
      var r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
    }
    function scratch(e) {
      var p = pos(e);
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      ctx.fill();
      moves++;
      if (moves % 10 === 0) check();
    }
    function check() {
      var d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      var clearCount = 0, n = 0;
      for (var k = 3; k < d.length; k += 64) { n++; if (d[k] === 0) clearCount++; }
      if (clearCount / n > 0.5) reveal();
    }
    function reveal() {
      if (revealed) return;
      revealed = true;
      cv.style.opacity = "0";
      window.setTimeout(function () { cv.hidden = true; }, reduce ? 0 : 400);
      $("#scratch-btn").textContent = T.scdone;
    }
    cv.addEventListener("pointerdown", function (e) { down = true; try { cv.setPointerCapture(e.pointerId); } catch (x) {} scratch(e); });
    cv.addEventListener("pointermove", function (e) { if (down) scratch(e); });
    cv.addEventListener("pointerup", function () { down = false; check(); });
    cv.addEventListener("pointercancel", function () { down = false; });
    $("#scratch-btn").addEventListener("click", reveal);
    var label = $("#scratch-btn").textContent;
    cv.style.transition = reduce ? "none" : "opacity .4s";
    enter.scratch = function () { if (!ready) cover(); };
    resets.push(function () { $("#scratch-btn").textContent = label; cover(); });
  })();

  /* ================= 10 bucket list ================= */
  (function () {
    var boxes = $$("#bucket input");
    var saved = store("bucket") || [];
    var cnt = $("#bucket-count"), all = $("#bucket-done");
    function sync() {
      var n = boxes.filter(function (b) { return b.checked; }).length;
      cnt.textContent = n + " / " + boxes.length + " " + T.bdone;
      all.hidden = n !== boxes.length || boxes.length === 0;
    }
    boxes.forEach(function (b, i) {
      b.checked = saved[i] === true;
      b.addEventListener("change", function () {
        store("bucket", boxes.map(function (x) { return x.checked; }));
        sync();
      });
    });
    sync();
  })();

  /* ================= 11 message booth (this device only) ================= */
  (function () {
    var nameEl = $("#booth-name"), msgEl = $("#booth-msg"), fb = $("#booth-fb");
    var list = $("#booth-list"), none = $("#booth-none");
    var msgs = store("booth") || [];
    var draft = store("draft") || {};
    if (!Array.isArray(msgs)) msgs = [];
    nameEl.value = typeof draft.n === "string" ? draft.n : "";
    msgEl.value = typeof draft.m === "string" ? draft.m : "";
    function saveDraft() { store("draft", { n: nameEl.value, m: msgEl.value }); }
    nameEl.addEventListener("input", saveDraft);
    msgEl.addEventListener("input", saveDraft);
    function paint() {
      clear(list);
      none.hidden = msgs.length > 0;
      msgs.forEach(function (m, i) {
        var li = mk("li");
        var t = mk("span");
        t.appendChild(mk("b", "", (m.n || T.banon) + ": "));
        t.appendChild(doc.createTextNode(m.m));
        li.appendChild(t);
        var del = mk("button", "", T.bdel);
        del.type = "button";
        del.addEventListener("click", function () { msgs.splice(i, 1); store("booth", msgs); paint(); });
        li.appendChild(del);
        list.appendChild(li);
      });
    }
    $("#booth-save").addEventListener("click", function () {
      var m = msgEl.value.trim();
      if (!m) { fb.textContent = T.bempty; msgEl.focus(); return; }
      msgs.unshift({ n: nameEl.value.trim().slice(0, 40), m: m.slice(0, 240) });
      msgs = msgs.slice(0, 30);
      store("booth", msgs);
      msgEl.value = "";
      saveDraft();
      fb.textContent = T.bsaved;
      paint();
    });
    paint();
  })();

  /* ================= 12 catch the chaos ================= */
  (function () {
    var cv = $("#game-cv");
    if (!cv) return;
    var g = cv.getContext("2d");
    var W = cv.width, H = cv.height;
    var lines = $$("#game-lines li").map(function (n) { return n.textContent; });
    var scoreEl = $("#game-score"), timeEl = $("#game-time"), fb = $("#game-fb"), btn = $("#game-btn");
    var running = false, raf = 0, items = [], score = 0, start = 0, lastT = 0, spawnAt = 0, px = W / 2, shake = 0;
    var PW = 64, PH = 14;
    function draw() {
      g.clearRect(0, 0, W, H);
      g.fillStyle = "#0b0c0f";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#26394A";
      for (var y = 0; y < H; y += 24) { g.fillRect(4, y + 4, 6, 12); g.fillRect(W - 10, y + 4, 6, 12); }
      items.forEach(function (it) {
        if (it.k === "roll") { g.fillStyle = "#D2B989"; g.fillRect(it.x - 9, it.y - 12, 18, 24); g.fillStyle = "#101216"; g.fillRect(it.x - 4, it.y - 6, 8, 12); }
        else if (it.k === "star") { g.fillStyle = "#E9E1D2"; g.font = "700 26px sans-serif"; g.textAlign = "center"; g.fillText("*", it.x, it.y + 12); }
        else { g.fillStyle = "#A64236"; g.fillRect(it.x - 12, it.y - 9, 24, 18); g.fillStyle = "#E9E1D2"; g.font = "700 14px sans-serif"; g.textAlign = "center"; g.fillText("X", it.x, it.y + 5); }
      });
      g.fillStyle = shake > 0 ? "#A64236" : "#E9E1D2";
      g.fillRect(px - PW / 2, H - 34, PW, PH);
    }
    function end() {
      running = false;
      window.cancelAnimationFrame(raf);
      var tier = score < 10 ? 0 : score < 25 ? 1 : 2;
      fb.textContent = T.gover + ": " + (lines[tier] || "{score}").replace(/\{score\}/g, String(score));
      btn.textContent = T.gagain;
      btn.disabled = false;
    }
    function frame(now) {
      if (!running) return;
      var dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      var el = (now - start) / 1000;
      var left = Math.max(0, 30 - el);
      timeEl.textContent = String(Math.ceil(left));
      if (left <= 0) { draw(); end(); return; }
      if (el > spawnAt) {
        spawnAt = el + Math.max(0.3, 0.7 - el * 0.012);
        var r = Math.random();
        items.push({ k: r < 0.55 ? "roll" : r < 0.75 ? "star" : "bad", x: 20 + rand(W - 40), y: -16, v: 110 + rand(90) + el * 3 });
      }
      items.forEach(function (it) { it.y += it.v * dt; });
      items = items.filter(function (it) {
        if (it.y > H - 40 && it.y < H - 20 && Math.abs(it.x - px) < PW / 2 + 8) {
          if (it.k === "roll") score += 1;
          else if (it.k === "star") score += 3;
          else { score = Math.max(0, score - 3); shake = 0.25; }
          scoreEl.textContent = String(score);
          return false;
        }
        return it.y < H + 20;
      });
      if (shake > 0) shake -= dt;
      draw();
      raf = window.requestAnimationFrame(frame);
    }
    function begin() {
      items = []; score = 0; shake = 0; spawnAt = 0.3; px = W / 2;
      scoreEl.textContent = "0"; timeEl.textContent = "30"; fb.textContent = "";
      btn.disabled = true; running = true;
      start = window.performance.now(); lastT = start;
      raf = window.requestAnimationFrame(frame);
    }
    function move(e) {
      var r = cv.getBoundingClientRect();
      px = Math.max(PW / 2, Math.min(W - PW / 2, (e.clientX - r.left) * (W / r.width)));
      if (!running) draw();
    }
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerdown", move);
    doc.addEventListener("keydown", function (e) {
      if (frames[cur].getAttribute("data-key") !== "game") return;
      if (e.key === "ArrowLeft") px = Math.max(PW / 2, px - 24);
      else if (e.key === "ArrowRight") px = Math.min(W - PW / 2, px + 24);
    });
    btn.addEventListener("click", begin);
    leave.game = function () { if (running) { running = false; window.cancelAnimationFrame(raf); btn.disabled = false; btn.textContent = T.gstart; } };
    enter.game = function () { draw(); };
    resets.push(function () { leave.game(); scoreEl.textContent = "0"; timeEl.textContent = "30"; fb.textContent = ""; btn.textContent = T.gstart; items = []; draw(); });
    draw();
  })();

  /* ================= 13 mixtape ================= */
  (function () {
    var box = $(".cassette");
    var nowEl = $("#mix-now");
    var playBtns = $$("#tracks button");
    var muteBtn = $("#mix-mute"), stopBtn = $("#mix-stop");
    var current = "", muted = false;
    function lib() { return window.UtsavMusic; }
    function stopAll() {
      if (lib()) lib().stop();
      current = "";
      box.classList.remove("run");
      nowEl.textContent = T.msidea;
      playBtns.forEach(function (b) { b.textContent = T.mplay; });
    }
    playBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-id");
        if (current === id) { stopAll(); return; }
        if (muted || !lib()) return;
        stopAll();
        lib().play(id);
        current = id;
        box.classList.add("run");
        b.textContent = T.mstop;
        nowEl.textContent = T.mnow + ": " + b.getAttribute("data-name");
      });
    });
    stopBtn.addEventListener("click", stopAll);
    muteBtn.addEventListener("click", function () {
      muted = !muted;
      muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
      muteBtn.textContent = muted ? T.munmute : T.mmute;
      if (muted) stopAll();
      playBtns.forEach(function (b) { b.disabled = muted; });
    });
    leave.mixtape = stopAll;
    resets.push(stopAll);
  })();

  /* ================= 14 last frame ================= */
  (function () {
    var btn = $("#last-btn");
    var line = $("#last-line");
    if (!btn) { var l2 = $(".last-line"); if (l2) l2.classList.add("show"); return; }
    function dev() { btn.classList.add("dev"); if (line) line.classList.add("show"); }
    btn.addEventListener("click", dev);
    resets.push(function () { btn.classList.remove("dev"); if (line) line.classList.remove("show"); });
  })();

  /* ================= 15 finale ================= */
  (function () {
    var fin = $("#finale");
    var at = fin.getAttribute("data-at");
    var target = at ? new Date(at).getTime() : NaN;
    var happy = $("#fin-happy"), clock = $("#fin-clock"), kicker = $("#fin-kicker");
    var tick = 0, shown = false;
    function show(withFlash) {
      if (!shown && withFlash) flashNow();
      shown = true;
      happy.hidden = false; clock.hidden = true; kicker.hidden = true;
    }
    function update() {
      if (isNaN(target)) { show(false); return; }
      var ms = target - Date.now();
      if (ms <= 0) { show(!shown); return; }
      var s = Math.floor(ms / 1000);
      $("#fin-d").textContent = String(Math.floor(s / 86400));
      $("#fin-h").textContent = pad(Math.floor((s % 86400) / 3600));
      $("#fin-m").textContent = pad(Math.floor((s % 3600) / 60));
      $("#fin-s").textContent = pad(s % 60);
    }
    enter.finale = function () { window.clearInterval(tick); update(); tick = window.setInterval(update, 1000); };
    leave.finale = function () { window.clearInterval(tick); };
    $("#fin-early").addEventListener("click", function () { show(true); });
    $("#fin-replay").addEventListener("click", function () {
      shown = false; happy.hidden = true; clock.hidden = false; kicker.hidden = false;
      resets.forEach(function (r) { r(); });
      go(0);
    });
  })();
})();
