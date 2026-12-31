## Problem and result

State the problem or goal, and what changed for the player or developer. Keep
the PR title in Conventional Commit form (`type(scope): concrete result`);
squash merges use the title and this description as the commit message.

## Checks

- [ ] `sh languages/tools/build.sh`
- [ ] `node languages/tools/conformance.mjs`
- [ ] Verified in desktop and phone browsers where UI or WebGL changed (note any untested browsers or devices)
