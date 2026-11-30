// Shows the reference from ?ref=E-1042. Without JavaScript the page still reads correctly (no reference shown).
const ref = new URLSearchParams(location.search).get("ref") ?? "";
const slot = document.getElementById("ref-slot");
if (slot && /^E-\d{3,8}$/.test(ref)) {
  slot.textContent = ref;
  document.getElementById("ref-line")?.removeAttribute("hidden");
}
