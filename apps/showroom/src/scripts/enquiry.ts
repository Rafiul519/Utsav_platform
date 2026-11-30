// Enquiry form enhancement. The form also works WITHOUT this script: it is a plain post to the intake API,
// which answers with a 303 redirect to /thanks/. This script adds friendly errors, "Sending..." and keeps the form on screen.
const form = document.querySelector<HTMLFormElement>("#enquiry-form");
if (form) {
  const api = form.dataset.api ?? "";
  const templates: Record<string, { name: string; category: string }> = JSON.parse(
    form.dataset.templates ?? "{}",
  );
  const nameEl = form.querySelector<HTMLInputElement>("#n")!;
  const phoneEl = form.querySelector<HTMLInputElement>("#w")!;
  const consentEl = form.querySelector<HTMLInputElement>("#c")!;
  const tplEl = form.querySelector<HTMLInputElement>("#t")!;
  const btn = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const formError = form.querySelector<HTMLElement>("#form-error")!;

  // Pre-select the template from ?template=<slug>.
  const wanted = new URLSearchParams(location.search).get("template") ?? "";
  const chosen = templates[wanted];
  if (chosen) {
    tplEl.value = wanted;
    const box = document.querySelector<HTMLElement>("#chosen");
    if (box) {
      box.hidden = false;
      box.querySelector(".chosen-name")!.textContent = chosen.name;
      box.querySelector(".chosen-cat")!.textContent = chosen.category;
    }
  }

  const digits = (s: string) =>
    s
      .replace(/[\s\-().]/g, "")
      .replace(/^\+/, "")
      .replace(/^91(?=\d{10}$)/, "")
      .replace(/^0(?=\d{10}$)/, "");
  const setError = (id: string, input: HTMLElement | null, msg: string) => {
    const el = document.getElementById(id)!;
    el.textContent = msg;
    el.classList.toggle("show", msg !== "");
    input?.setAttribute("aria-invalid", msg ? "true" : "false");
  };

  function validate(): boolean {
    let ok = true;
    const name = nameEl.value.trim();
    if (name.length < 1 || name.length > 80) {
      setError("n-err", nameEl, "Please enter your name, for example Priya Sharma.");
      ok = false;
    } else setError("n-err", nameEl, "");
    if (!/^[6-9]\d{9}$/.test(digits(phoneEl.value))) {
      setError("w-err", phoneEl, "Please enter all 10 digits, for example 98765 43210.");
      ok = false;
    } else setError("w-err", phoneEl, "");
    if (!consentEl.checked) {
      setError("c-err", consentEl, "Please tick the box so we can contact you on WhatsApp.");
      ok = false;
    } else setError("c-err", consentEl, "");
    return ok;
  }

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    formError.classList.remove("show");
    if (!validate()) {
      form.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      return;
    }
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "Sending...";
    try {
      const token =
        form.querySelector<HTMLInputElement>("[name=cf-turnstile-response]")?.value ?? "";
      const res = await fetch(`${api}/v1/enquiries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nameEl.value.trim(),
          phone: phoneEl.value,
          template: tplEl.value || "general",
          consent: true,
          consentVersion: form.dataset.consentVersion ?? "",
          turnstileToken: token,
          website: form.querySelector<HTMLInputElement>("[name=website]")?.value ?? "",
        }),
      });
      if (res.status === 201) {
        const j = (await res.json()) as { ref: string };
        location.href = `/thanks/?ref=${encodeURIComponent(j.ref)}`;
        return;
      }
      throw new Error(String(res.status));
    } catch {
      // Never clear what the user typed.
      formError.textContent =
        "We could not send this. Your details are still here. Please try again or message us on WhatsApp.";
      formError.classList.add("show");
      btn.disabled = false;
      btn.textContent = label;
      try {
        (window as unknown as { turnstile?: { reset(): void } }).turnstile?.reset();
      } catch {
        /* ignore */
      }
    }
  });
}
