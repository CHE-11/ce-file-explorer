---
enabled: true
name: tailwind
description: "Develop and troubleshoot Tailwind CSS projects. Use for utility classes, source detection, theme tokens, variants and missing production styles."
metadata:
  ce-ade-origin: user
---

# Work with Tailwind CSS

Identify the installed major version, CSS entrypoint, build plugin and existing theme definitions. Check the target source file against the project's scanning configuration.

## Trace the change

- Inspect rendered class names and computed styles. Distinguish a missing selector from specificity, cascade layers, a class-merging helper or an inactive breakpoint.
- Map dynamic choices to complete literal classes or an established CSS variable. Reuse theme tokens and match local configuration style. Avoid broad safelists that inflate builds.

## Check the result

Verify generated CSS in the built app and inspect narrow and wide layouts, keyboard focus and supported themes. Check nearby components sharing any changed token.

Use `ce-ade-tasks` for configured runs within the requested scope. For local UI work, follow `browser-verification` in ce-ade. Check the interaction, console errors and rendered result. For explanation-only requests, describe the relevant check and leave the project unchanged.
