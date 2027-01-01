# Project rules

Use ASD-STE100 Simplified Technical English.

Before a code change, read the related code. Reuse the report format, policy validation, and geometry checks. Add a new primitive only when it makes the current task simpler or more correct.

Use sentence-case sans-serif text in interfaces. Use monospace only for code, commands, JSON, and identifiers. Do not add all-caps labels or decorative status text.

Before you finish a UI change:

1. Use the approved fonts, text sizes, and layout primitives.
2. Mark component stacks with `data-ui-stack`, action groups with `data-ui-actions`, button containers with `data-ui-container`, changing values with `data-ui-number`, and concentric surfaces with the radius attributes described in README.md. Existing button containers can also be checked with the policy's `controlContainers` selectors.
3. Run the checker on each changed route and relevant interface state. A nonzero exit code means the check has not passed.
4. Fix the interface. Do not change the policy, add exceptions, or remove contract attributes just to make a check pass. A design-policy change needs a user request.
5. Run `npm test` after you change the checker.

Keep elements and text within the horizontal viewport. Fixed elements and open dialogs must also fit vertically. Allow long text to wrap or use a local scroll region. Do not hide overflow to conceal a layout error.

Keep normal text contrast at or above 4.5:1 and large text contrast at or above 3:1. Unresolved contrast findings require review; they are not passes. Check placeholders and color changes on hover and focus.

The checker cannot prove visual quality, correct wording, or test coverage. State which routes and states you checked.

## CI on GitHub or the Mac mini

- The full CI system for this repository must run on GitHub and on Gavin's Mac mini. There must be no gaps: every workflow, job, check, and platform target must run on either host with the same result.
- Do not add a CI job, step, check, secret, or dependency that only one host can run. When you change CI, prove it runs on both hosts, or report which host you could not test.
- GitHub runs the CI of each pull request and each push to `main`. Its standard runners are free because this repository is public. Do not use larger runners, which cost money.
- To run the full CI on the Mac mini, commit your change and use `~/mini-ci/ci-host forgejo --repo gholtzap/lintapple`. To run it there for each pull request again, add `gholtzap/lintapple` to `~/mini-ci/forgejo/bridge.json`.
- Keep each CI run on GitHub below 100 seconds. If a test file becomes slow, copy the `Test usage` durations from the CI logs to `scripts/test-timings.json`. The runner uses them to divide the tests between the computers.
- If a GitHub billing problem or spending limit stops CI, switch this repository's CI to the Mac mini. If GitHub Actions cannot run at all, push to the git server hosted on the Mac mini and run the full CI there. Never skip or bypass CI because of a billing problem.
