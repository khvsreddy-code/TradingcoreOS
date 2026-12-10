# Reviewed UI visual baselines

Browser evidence captures landing, dashboard, live terminal layouts, and CoreSpirit authoring at fixed desktop and mobile viewports. Each artifact manifest records the route, commit, capture time, user agent, viewport, and device pixel ratio.

Place reviewed PNGs here using the names emitted by `verify-ui-browser-regression.mjs`, for example:

- `landing-desktop--1440x1000.png`
- `landing-mobile--390x844.png`
- `terminal-8-desktop--1440x1000.png`

The browser workflow compares each capture against a matching PNG with agent-browser's pixel diff and saves the diff image with the evidence. It allows a 1.5% mismatch by default; tune this with the `TCO_UI_MAX_MISMATCH_PERCENT` repository variable. CI requires reviewed baselines by default. Set `TCO_UI_REQUIRE_BASELINES=false` only while deliberately collecting first-pass candidates; that is an explicit temporary exception. The verifier captures every configured route, writes its manifest and diff artifacts, then fails with the complete missing/mismatch list so reviewers can assess the whole set.

To create candidates, run the UI evidence workflow and review its screenshots before adding them. Do not promote candidate screenshots automatically from CI. Capture baselines with the same production build, browser, viewport, and device scale used by the evidence workflow.
