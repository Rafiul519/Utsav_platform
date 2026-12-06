/**
 * Small helper script for the admin screens, served from /static/admin.js (the CSP allows only our own files).
 * It only makes forms nicer: no page reload on Save/Upload/buttons, live character counters, red marks on the
 * fields that still need an answer, and plain toast messages. Without JavaScript every form still works the
 * old way (full page), so nothing depends on this file.
 * Written without backticks or dollar-brace so it can live inside a template string.
 */
export const ADMIN_JS = String.raw`(function () {
  "use strict";
  var MAX_PHOTO = 15 * 1024 * 1024;
  var PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

  function toast(kind, text) {
    var old = document.getElementById("toast");
    if (old) old.remove();
    var t = document.createElement("div");
    t.id = "toast";
    t.className = "toast " + (kind === "err" ? "err" : "ok");
    t.setAttribute("role", kind === "err" ? "alert" : "status");
    t.textContent = text;
    t.addEventListener("click", function () { t.remove(); });
    document.body.appendChild(t);
    window.setTimeout(function () { if (t.parentNode) t.remove(); }, kind === "err" ? 14000 : 5000);
  }

  function labelOf(field) {
    var l = field.querySelector("label");
    if (!l) return "";
    return l.textContent.replace(/optional/g, "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
  }

  function refreshCounts(root) {
    var cs = root.querySelectorAll("[data-count-for]");
    for (var i = 0; i < cs.length; i++) {
      var inp = document.getElementById(cs[i].getAttribute("data-count-for"));
      if (!inp) continue;
      var max = Number(cs[i].getAttribute("data-max")) || 0;
      cs[i].textContent = inp.value.length + "/" + max;
      cs[i].className = "count" + (max && inp.value.length >= max * 0.9 ? " near" : "");
    }
  }

  function refreshForm(form) {
    var req = form.querySelectorAll("[data-required]");
    var done = 0;
    for (var i = 0; i < req.length; i++) {
      var ok = req[i].value.trim() !== "";
      if (ok) done++;
      req[i].classList.toggle("needs", !ok);
    }
    var p = document.getElementById("req-progress");
    if (p) {
      p.textContent = "Zaroori: " + done + " / " + req.length;
      p.className = "progress" + (done === req.length ? " full" : "");
    }
  }

  function missingLabels(form) {
    var out = [];
    var req = form.querySelectorAll("[data-required]");
    for (var i = 0; i < req.length; i++) {
      if (req[i].value.trim() === "") {
        var f = req[i].closest(".field");
        out.push(f ? labelOf(f) : req[i].name);
      }
    }
    return out;
  }

  function clearInvalid(form) {
    var bad = form.querySelectorAll(".invalid");
    for (var i = 0; i < bad.length; i++) bad[i].classList.remove("invalid");
    var fe = form.querySelectorAll(".fe");
    for (var j = 0; j < fe.length; j++) { fe[j].hidden = true; fe[j].textContent = ""; }
  }

  function markFromMessage(form, msg) {
    var fields = form.querySelectorAll(".field");
    var first = null;
    for (var i = 0; i < fields.length; i++) {
      var name = labelOf(fields[i]);
      if (name && msg.indexOf(name) !== -1) {
        var ctl = fields[i].querySelector("input,select,textarea");
        if (ctl) {
          ctl.classList.add("invalid");
          if (!first) first = ctl;
        }
      }
    }
    if (first) first.focus({ preventScroll: false });
  }

  function init(root) {
    refreshCounts(root);
    var forms = root.querySelectorAll("form.details-form");
    for (var i = 0; i < forms.length; i++) refreshForm(forms[i]);
  }

  document.addEventListener("input", function (ev) {
    var form = ev.target && ev.target.closest ? ev.target.closest("form.details-form") : null;
    if (!form) return;
    ev.target.classList.remove("invalid");
    refreshCounts(form.parentNode);
    refreshForm(form);
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t && t.type === "file") {
      var f = t.files && t.files[0];
      var msg = "";
      if (f && PHOTO_TYPES.indexOf(f.type) === -1) msg = "Ye file photo nahi hai. Sirf JPEG, PNG ya WebP chalega (GIF aur video nahi).";
      else if (f && f.size > MAX_PHOTO) msg = "Ye photo 15 MB se badi hai. Chhoti photo chuno.";
      if (msg) { t.value = ""; toast("err", msg); }
      return;
    }
    var form = t && t.closest ? t.closest("form.details-form") : null;
    if (form) { t.classList.remove("invalid"); refreshForm(form); }
  });

  function key(form) {
    var to = form.querySelector("[name=to]");
    var fk = form.querySelector("[name=field_key]");
    return form.getAttribute("action") + "|" + (to ? to.value : "") + "|" + (fk ? fk.value : "");
  }

  function refreshHidden(newMain) {
    var cur = document.querySelectorAll("main form");
    var fresh = {};
    var nf = newMain.querySelectorAll("form");
    for (var i = 0; i < nf.length; i++) fresh[key(nf[i])] = nf[i];
    for (var j = 0; j < cur.length; j++) {
      var src = fresh[key(cur[j])];
      if (!src) continue;
      var names = ["form_token", "idempotency_key", "version"];
      for (var k = 0; k < names.length; k++) {
        var a = cur[j].querySelector("[name=" + names[k] + "]");
        var b = src.querySelector("[name=" + names[k] + "]");
        if (a && b) a.value = b.value;
      }
    }
  }

  function send(form, submitter) {
    var btn = submitter || form.querySelector("button");
    var label = btn ? btn.textContent : "";
    function done() { if (btn) { btn.disabled = false; btn.textContent = label; } }
    var isDetails = form.classList.contains("details-form");
    var isUpload = form.classList.contains("upload");
    if (isDetails) clearInvalid(form);
    var skipped = isDetails ? missingLabels(form) : [];
    if (btn) { btn.disabled = true; btn.textContent = isUpload ? "Upload ho raha hai..." : "Ho raha hai..."; }

    var body, headers = {};
    if ((form.getAttribute("enctype") || "").indexOf("multipart") === 0) {
      body = new FormData(form);
    } else {
      body = new URLSearchParams(new FormData(form)).toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
    var y = window.scrollY;
    window.fetch(form.getAttribute("action"), { method: "POST", body: body, headers: headers, credentials: "same-origin", redirect: "follow" })
      .then(function (res) {
        var ct = res.headers.get("Content-Type") || "";
        if (ct.indexOf("text/html") === -1) {
          done();
          toast("err", res.status === 403 ? "Ye kaam aap ke role se allowed nahi hai, ya session purana ho gaya. Page reload karo." : "Server ne mana kar diya (code " + res.status + ").");
          return null;
        }
        return res.text().then(function (html) { return { res: res, html: html }; });
      })
      .then(function (r) {
        if (!r) return;
        var doc = new DOMParser().parseFromString(r.html, "text/html");
        var nm = doc.querySelector("main");
        if (!nm) { form.submit(); return; }
        var flash = nm.querySelector(":scope > .ok, :scope > .err");
        var kind = flash && flash.classList.contains("err") ? "err" : "ok";
        var text = flash ? flash.textContent.trim() : "Ho gaya.";
        if (flash) flash.remove();
        if (kind === "err") {
          refreshHidden(nm);
          done();
          toast("err", text);
          if (isDetails) markFromMessage(form, text);
          return;
        }
        var main = document.querySelector("main");
        var kids = [];
        for (var c = 0; c < nm.childNodes.length; c++) kids.push(document.importNode(nm.childNodes[c], true));
        main.replaceChildren.apply(main, kids);
        document.title = doc.title || document.title;
        try { window.history.replaceState(null, "", r.res.url.split("?")[0]); } catch (e) { /* ignore */ }
        init(main);
        window.scrollTo(0, y);
        if (isDetails && skipped.length) text = text + " Abhi baaki: " + skipped.join(", ") + ".";
        toast("ok", text);
      })
      .catch(function () {
        done();
        form.submit();
      });
  }

  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || form.tagName !== "FORM" || !form.closest("main")) return;
    if ((form.getAttribute("method") || "get").toLowerCase() !== "post") return;
    if (form.hasAttribute("data-plain")) return;
    if (!window.fetch || !window.FormData || !window.DOMParser) return;
    ev.preventDefault();
    send(form, ev.submitter);
  });

  function closeMore(except) {
    var open = document.querySelectorAll("details.more[open]");
    for (var i = 0; i < open.length; i++) {
      if (!except || !open[i].contains(except)) open[i].removeAttribute("open");
    }
  }

  document.addEventListener("click", function (ev) { closeMore(ev.target); });

  // "Copy" button: copies the text of the textarea named in data-copy-from.
  document.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("[data-copy-from]") : null;
    if (!b) return;
    var src = document.getElementById(b.getAttribute("data-copy-from"));
    if (!src) return;
    var done = function () { toast("ok", "Copy ho gaya"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(src.value).then(done, function () { src.select(); document.execCommand("copy"); done(); });
    } else {
      src.select();
      document.execCommand("copy");
      done();
    }
  });

  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    var toggle = document.getElementById("nav-toggle");
    if (toggle && toggle.checked) toggle.checked = false;
    closeMore(null);
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { init(document); });
  else init(document);
})();
`;
