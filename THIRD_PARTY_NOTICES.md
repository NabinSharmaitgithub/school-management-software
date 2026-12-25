# Third-party notices

The Academix portal (this repository) is proprietary school software; this
file records the open-source components it uses. Full licence texts ship in
`node_modules/<package>/LICENSE` and in `package-lock.json` metadata.

## Fonts (SIL Open Font License 1.1)
- **Inter** — loaded from Google Fonts; OFL 1.1 permits use, embedding and
  redistribution with the licence.
- **Noto Sans Devanagari** — loaded from Google Fonts and embedded into
  generated PDFs at export time; OFL 1.1.

## Icons
- **Lucide** (`lucide-react`) — ISC licence. Copyright Lucide contributors.

## Runtime libraries (permissive licences)
- Next.js, React, React DOM — MIT
- Firebase JavaScript SDK — Apache-2.0
- jsPDF, jspdf-autotable — MIT
- html2canvas — MIT

## Build/test tooling
- Tailwind CSS, PostCSS, Autoprefixer, TypeScript, Vitest, ESLint — MIT
- Transitive packages carry their own licences (mostly MIT/Apache-2.0/ISC;
  build-time data such as caniuse-lite is CC-BY-4.0). Regenerate this list
  from `package-lock.json` before any external distribution.

## Images
- `public/icon-192.png` is the product's own app icon.
- Student/staff photos, identity documents and the school logo are uploaded
  by the school, which is responsible for having the right to use them.
- No stock photography is bundled or hot-linked.
