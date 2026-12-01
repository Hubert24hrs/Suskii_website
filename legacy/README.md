# Legacy static site (reference only — not deployed)

These are the hand-written pages that the Angular website (`projects/site`) replaced in v4.0.
They are kept unchanged as the **reference implementation**:

- `scripts/check-parity.ts` (run by `npm test`) proves every Angular page renders exactly the same
  head tags, structured data, element tree, attributes and text as the matching page here.
- `e2e/visual-parity.spec.ts` compares screenshots of each legacy page with its Angular page.

They load `/css/styles.css` and `/assets/…` from the repository root. Change the website in
`projects/site`, not here. When copy changes intentionally (for example a new app launches), update the
page here in the same commit, so the parity check keeps guarding everything else.
