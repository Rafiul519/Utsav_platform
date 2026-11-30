import { escapeHtml } from "@utsav/shared";

/** Shared CSS for the gate and unavailable pages. Served from /_p.css because the CSP forbids inline styles. */
export const PAGE_CSS = `
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FBF1F0;color:#6B2A34;font-family:Inter,"Noto Sans Devanagari",system-ui,sans-serif;font-size:16px;line-height:1.8}
main{max-width:420px;padding:32px 24px;text-align:center}
h1{font-family:"Playfair Display","Noto Serif Devanagari",serif;font-weight:500;font-size:26px;color:#4A1118;margin:0 0 12px}
p{margin:0 0 16px}
label{display:block;text-align:left;font-size:14px;margin-bottom:6px;color:#4A1118}
input{width:100%;box-sizing:border-box;height:48px;font-size:16px;padding:0 14px;border:1px solid #F0D5DA;border-radius:12px;background:#fff;color:#4A1118}
input:focus,button:focus{outline:none;border-color:#B83A5A;box-shadow:0 0 0 3px #F8D7DC}
button{margin-top:14px;height:46px;padding:0 28px;border:0;border-radius:999px;background:#4A1118;color:#fff;font-size:15px;cursor:pointer}
.err{color:#B3261E;font-size:14px}
`;

export function page(opts: { lang: "en" | "hi"; title: string; body: string }): string {
  return `<!doctype html>
<html lang="${opts.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(opts.title)}</title>
<link rel="stylesheet" href="/_p.css">
</head>
<body>
<main>
${opts.body}
</main>
</body>
</html>
`;
}
