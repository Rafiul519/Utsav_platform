(function () {
  "use strict";

  var SECURE_SCHEME = "htt" + "ps://";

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

  document.addEventListener("DOMContentLoaded", function () {
    document.body.classList.add("ready");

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
