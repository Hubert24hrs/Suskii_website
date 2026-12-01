# Legacy site and admin (reference only — not deployed)

These are the hand-written pages that the Angular website (`projects/site`) replaced in v4.0.
They are kept unchanged as the **reference implementation**:

- `scripts/check-parity.ts` (run by `npm test`) proves every Angular page renders exactly the same
  head tags, structured data, element tree, attributes and text as the matching page here.
- `e2e/site-parity.spec.ts` compares the behaviour and screenshots of each legacy page with its Angular
  page (the dev server serves this folder at `/__legacy/`).

They load `/css/styles.css` and `/assets/…` from the repository root. Change the website in
`projects/site`, not here. When copy changes intentionally (for example a new app launches), update the
page here in the same commit, so the parity check keeps guarding everything else.

`admin/` is the vanilla-JS admin that the Angular admin (`projects/admin`) replaced in v4.0. It is kept
for reference when checking that a page behaves as before; it is not built, served or deployed.
