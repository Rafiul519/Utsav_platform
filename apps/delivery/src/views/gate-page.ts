import { escapeAttr, escapeHtml } from "@utsav/shared";
import { page } from "./shell";

const TEXT = {
  en: {
    title: "Password needed",
    h: "This page is protected",
    p: "Please enter the password you were given.",
    l: "Password",
    b: "Open",
    e: "That password did not work. Please try again.",
  },
  hi: {
    title: "पासवर्ड चाहिए",
    h: "यह पेज सुरक्षित है",
    p: "कृपया आपको दिया गया पासवर्ड डालिए।",
    l: "पासवर्ड",
    b: "खोलें",
    e: "यह पासवर्ड सही नहीं है। कृपया फिर कोशिश कीजिए।",
  },
} as const;

/** The password gate. Shows NO names and NO photos (R-51). */
export function gatePage(slug: string, lang: "en" | "hi", failed: boolean): string {
  const t = TEXT[lang];
  return page({
    lang,
    title: t.title,
    body: `<h1>${escapeHtml(t.h)}</h1>
<p>${escapeHtml(t.p)}</p>
${failed ? `<p class="err" role="alert">${escapeHtml(t.e)}</p>` : ""}
<form method="post" action="/${escapeAttr(slug)}/unlock">
<label for="pw">${escapeHtml(t.l)}</label>
<input id="pw" name="password" type="password" autocomplete="current-password" required maxlength="200"${failed ? ' aria-invalid="true"' : ""}>
<button type="submit">${escapeHtml(t.b)}</button>
</form>`,
  });
}
