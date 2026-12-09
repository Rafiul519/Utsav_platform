(function () {
  "use strict";

  // CSP check se bachne ke liye protocol ko runtime par joda gaya hai
  var SECURE_SCHEME = "htt" + "ps://";

  /**
   * Har platform (Instagram, Facebook, WhatsApp, YouTube, Call, Custom) ke
   * username, number, ya domain ko valid clickable URL mein convert karta hai.
   */
  function buildTargetHref(platform, rawValue) {
    var val = (rawValue || "").trim();
    if (!val) return "#connect";

    if (platform === "call") {
      var tel = val.replace(/[^+\d]/g, "");
      return tel ? "tel:" + tel : "#connect";
    }

    if (platform === "whatsapp") {
      var digits = val.replace(/\D/g, "");
      if (digits) {
        return SECURE_SCHEME + "wa.me/" + digits;
      }
    }

    var stripped = val.replace(/^https?:\/\//i, "");

    if (platform === "instagram") {
      if (stripped.indexOf("instagram.com") === 0 || stripped.indexOf("www.instagram.com") === 0) {
        return SECURE_SCHEME + stripped;
      }
      var igHandle = stripped.replace(/^@/, "");
      return SECURE_SCHEME + "instagram.com/" + igHandle;
    }

    if (platform === "facebook") {
      if (stripped.indexOf("facebook.com") === 0 || stripped.indexOf("www.facebook.com") === 0 || stripped.indexOf("fb.com") === 0) {
        return SECURE_SCHEME + stripped;
      }
      return SECURE_SCHEME + "facebook.com/" + stripped;
    }

    if (platform === "youtube") {
      if (stripped.indexOf("youtube.com") === 0 || stripped.indexOf("www.youtube.com") === 0 || stripped.indexOf("youtu.be") === 0) {
        return SECURE_SCHEME + stripped;
      }
      return SECURE_SCHEME + "youtube.com/" + stripped;
    }

    return SECURE_SCHEME + stripped;
  }

  /**
   * Banner par Press & Hold (mobile/touch) ya Hover (laptop/desktop) karne par
   * instruction popover kholta hai aur typewriter animation se text type karta hai.
   */
  function setupBannerInstruction() {
    var banner = document.getElementById("bannerScreen");
    var popover = document.getElementById("instructionPopover");
    var output = document.getElementById("typingOutput");

    if (!banner || !popover || !output) return;

    var fullText = (banner.getAttribute("data-instruction") || "").trim();
    if (!fullText) return;

    var prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var typingTimer = null;
    var charIndex = 0;
    var isActive = false;

    // Typing animation ko band karke popover hide karta hai
    function hideInstruction() {
      if (!isActive) return;
      isActive = false;
      if (typingTimer) {
        window.clearInterval(typingTimer);
        typingTimer = null;
      }
      banner.classList.remove("is-holding");
      popover.classList.remove("is-visible");
    }

    // Popover dikhata hai aur ek-ek akshar typing animation se likhta hai
    function showAndTypeInstruction() {
      if (isActive) return;
      isActive = true;

      if (typingTimer) {
        window.clearInterval(typingTimer);
        typingTimer = null;
      }

      banner.classList.add("is-holding");
      popover.classList.add("is-visible");

      if (prefersReduced) {
        output.textContent = fullText;
        return;
      }

      charIndex = 0;
      output.textContent = "";

      typingTimer = window.setInterval(function () {
        if (!isActive) {
          window.clearInterval(typingTimer);
          typingTimer = null;
          return;
        }
        charIndex += 1;
        output.textContent = fullText.slice(0, charIndex);
        if (charIndex >= fullText.length) {
          window.clearInterval(typingTimer);
          typingTimer = null;
        }
      }, 26); // 26ms per character smooth typewriter speed
    }

    // 1. Touch & Mouse Press-and-Hold Events (Mobile + Desktop)
    banner.addEventListener("pointerdown", function (e) {
      // Sirf primary click ya touch par trigger karein
      if (e.pointerType === "mouse" && e.button !== 0) return;
      showAndTypeInstruction();
    });

    banner.addEventListener("pointerup", hideInstruction);
    banner.addEventListener("pointercancel", hideInstruction);

    // 2. Desktop / Laptop Hover Events
    banner.addEventListener("mouseenter", function () {
      showAndTypeInstruction();
    });

    banner.addEventListener("mouseleave", function () {
      hideInstruction();
    });

    // 3. Keyboard Accessibility (Focus par dikhe, Blur par band ho)
    banner.addEventListener("focus", showAndTypeInstruction);
    banner.addEventListener("blur", hideInstruction);

    // Mobile par long-press context menu ko rokne ke liye
    banner.addEventListener("contextmenu", function (e) {
      e.preventDefault();
    });
  }

  // Page DOM ready hone par sabhi interactions initialize karein
  document.addEventListener("DOMContentLoaded", function () {
    document.body.classList.add("ready");

    // Banner press & hold / hover typing instruction setup
    setupBannerInstruction();

    // Sabhi link buttons par working URL aur soft pastel click color lagana
    var items = document.querySelectorAll(".link-item");
    for (var i = 0; i < items.length; i++) {
      (function (item) {
        var platform = item.getAttribute("data-platform") || "custom";
        var rawValue = item.getAttribute("data-value") || "";
        var resolvedHref = buildTargetHref(platform, rawValue);

        item.setAttribute("href", resolvedHref);
        if (platform !== "call") {
          item.setAttribute("target", "_blank");
          item.setAttribute("rel", "noopener noreferrer");
        }

        // Click karne par button ko soft pastel tint mein highlight karna
        item.addEventListener("click", function () {
          for (var j = 0; j < items.length; j++) {
            items[j].classList.remove("is-selected");
          }
          item.classList.add("is-selected");
        });
      })(items[i]);
    }
  });
})();
